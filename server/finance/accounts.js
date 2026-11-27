import crypto from 'node:crypto';
import { AppError, bad, forbidden, newId, nowIso } from './ledger.js';
import { US_STATES } from './config.js';
import { evaluateGeoEligibility, lookupGeoFromCoords } from './geo.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_PASSWORD_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`;
const NONCE_TTL_MS = 10 * 60 * 1000;
const OAUTH_TICKET_TTL_MS = 15 * 60 * 1000;
// Two tabs restoring a session at the same moment both present the same refresh cookie; tolerate that briefly.
const REFRESH_REUSE_LEEWAY_MS = 60 * 1000;

/** Password slot for Google-only accounts: not an scrypt hash, so no password can ever verify against it. */
const unusablePasswordHash = (provider) => `oauth$${provider}$${crypto.randomBytes(16).toString('hex')}`;

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  const exp = Buffer.from(keyHex, 'hex');
  return exp.length === key.length && crypto.timingSafeEqual(exp, key);
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const ROLE_RANK = { PLAYER: 0, SUPPORT: 1, FINANCE: 2, ADMIN: 3 };

/** Accounts, sessions, RBAC and jurisdiction/age/KYC gating. */
export class Accounts {
  constructor({ db, ledger, audit, config }) {
    Object.assign(this, { db, ledger, audit, config });
  }

  // ---- registration / login ------------------------------------------------
  /** Validates age + state of residence for any new player (password or Google). */
  _validatePlayerProfile({ dob, state }) {
    const st = String(state || '').toUpperCase();
    if (!US_STATES.includes(st)) throw bad('INVALID_STATE', 'A valid US state of residence is required.');
    const restrictedState = this.config.compliance.blockedStates.includes(st);
    const age = ageFromDob(dob);
    if (age === null) throw bad('INVALID_DOB', 'Date of birth must be YYYY-MM-DD.');
    if (age < this.config.compliance.minAge) throw forbidden('UNDERAGE', `You must be at least ${this.config.compliance.minAge}.`);
    return { st, restrictedState };
  }

  /** Atomically creates a PLAYER, wallet, welcome GC and (optionally) a linked federated identity. */
  _createPlayer({ email, passwordHash, name, dob, state, identity = null }, ip = null, auditAction = 'USER_REGISTERED') {
    const { st, restrictedState } = this._validatePlayerProfile({ dob, state });
    const id = newId('usr');
    const hash = typeof passwordHash === 'function' ? passwordHash() : passwordHash;
    const now = nowIso();
    try {
      this.db.tx(() => {
        this.db.run(
          'INSERT INTO users (id,email,password_hash,name,role,dob,state,created_at) VALUES (?,?,?,?,?,?,?,?)',
          id, email, hash, String(name || email.split('@')[0]).slice(0, 60), 'PLAYER', dob, st, now
        );
        if (identity) {
          this.db.run(
            'INSERT INTO user_identities (provider,subject,user_id,email,created_at,last_login_at) VALUES (?,?,?,?,?,?)',
            identity.provider, identity.subject, id, identity.email || email, now, now
          );
        }
        this.ledger.createWallet(id);
        if (this.config.compliance.welcomeGc > 0) {
          this.ledger.post({ userId: id, type: 'WELCOME_GC', currency: 'GC', amount: this.config.compliance.welcomeGc, idempotencyKey: `welcome:${id}`, refType: 'user', refId: id });
        }
      });
    } catch (e) {
      if (/UNIQUE/.test(String(e.message))) throw new AppError(409, 'EMAIL_TAKEN', 'Registration could not be completed.');
      throw e;
    }
    this.audit.record({ actorId: id, actorRole: 'PLAYER', action: auditAction, targetType: 'user', targetId: id, ip, details: { state: st, scRestrictedState: restrictedState, ...(identity ? { provider: identity.provider } : {}) } });
    return id;
  }

  register({ email, password, name, dob, state }, ip = null) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) throw bad('INVALID_EMAIL', 'A valid email is required.');
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
      throw bad('WEAK_PASSWORD', 'Password must be 10-200 characters.');
    }
    const id = this._createPlayer({ email: cleanEmail, passwordHash: () => hashPassword(password), name, dob, state }, ip);
    return { user: this.publicUser(this.getUser(id)), canClaimDaily: this.canClaimDaily(id), ...this.createSession(id, ip) };
  }

  /** Creates a staff/admin account. Called ONLY from the CLI script, never from an HTTP route. */
  createStaff({ email, password, name, role }) {
    if (!['SUPPORT', 'FINANCE', 'ADMIN'].includes(role)) throw new Error('Invalid staff role');
    if (!password || password.length < 14) throw new Error('Staff passwords need 14+ characters');
    const id = newId('usr');
    this.db.tx(() => {
      this.db.run(
        "INSERT INTO users (id,email,password_hash,name,role,kyc_status,created_at) VALUES (?,?,?,?,?,'verified',?)",
        id, email.trim().toLowerCase(), hashPassword(password), name || email, role, nowIso()
      );
      this.ledger.createWallet(id);
    });
    this.audit.record({ actorId: 'CLI', action: 'STAFF_CREATED', targetType: 'user', targetId: id, details: { role } });
    return id;
  }

  _throttleKey(k) { return sha256(`login:${k}`); }
  _checkThrottle(key) {
    const t = this.db.get('SELECT * FROM auth_throttle WHERE key = ?', key);
    if (t?.locked_until && t.locked_until > nowIso()) throw new AppError(429, 'LOCKED', 'Too many failed attempts. Try again later.');
  }
  _fail(key) {
    this.db.run(
      `INSERT INTO auth_throttle (key,fails,locked_until) VALUES (?,1,NULL)
       ON CONFLICT(key) DO UPDATE SET fails = fails + 1,
         locked_until = CASE WHEN fails + 1 >= 5 THEN ? ELSE NULL END`,
      key, new Date(Date.now() + 15 * 60 * 1000).toISOString()
    );
  }

  login({ email, password, linkTicket = null }, ip = null) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    // Throttle per account AND per IP so one attacker cannot lock out a victim from everywhere.
    const keys = [this._throttleKey(`${cleanEmail}|${ip || ''}`), this._throttleKey(`ip:${ip || ''}`)];
    keys.forEach((k) => this._checkThrottle(k));
    const user = this.db.get('SELECT * FROM users WHERE email = ?', cleanEmail);
    // Always burn a single hash verification to keep timing uniform for unknown emails.
    const ok = verifyPassword(String(password || ''), user?.password_hash || DUMMY_PASSWORD_HASH) && Boolean(user);
    if (!ok) {
      keys.forEach((k) => this._fail(k));
      throw new AppError(401, 'BAD_CREDENTIALS', 'Invalid email or password.');
    }
    if (user.status === 'closed') throw forbidden('ACCOUNT_CLOSED', 'Account closed.');
    this.db.run('DELETE FROM auth_throttle WHERE key = ?', keys[0]);
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'LOGIN', targetType: 'user', targetId: user.id, ip });
    const googleLinked = linkTicket ? this._redeemLinkTicket(linkTicket, user, ip) : false;
    return {
      user: this.publicUser(this.getUser(user.id)),
      canClaimDaily: this.canClaimDaily(user.id),
      ...(linkTicket ? { googleLinked } : {}),
      ...this.createSession(user.id, ip, user.role !== 'PLAYER'),
    };
  }

  // ---- Sign in with Google ---------------------------------------------------
  /** Issues a single-use nonce that the browser binds into the Google ID token (prevents token replay). */
  issueAuthNonce(purpose = 'google') {
    const nonce = crypto.randomBytes(24).toString('base64url');
    const now = nowIso();
    this.db.run('DELETE FROM auth_nonces WHERE expires_at < ?', now);
    this.db.run(
      'INSERT INTO auth_nonces (nonce_hash,purpose,created_at,expires_at) VALUES (?,?,?,?)',
      sha256(nonce), purpose, now, new Date(Date.now() + NONCE_TTL_MS).toISOString()
    );
    return { nonce, expiresAt: new Date(Date.now() + NONCE_TTL_MS).toISOString() };
  }

  /** Atomically consumes a nonce; returns true exactly once for a valid, unexpired nonce. */
  consumeAuthNonce(nonce, purpose = 'google') {
    if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 128) return false;
    const r = this.db.run('DELETE FROM auth_nonces WHERE nonce_hash = ? AND purpose = ? AND expires_at > ?', sha256(nonce), purpose, nowIso());
    return r.changes === 1;
  }

  _issueOAuthTicket(purpose, { provider, subject, email, name }) {
    const ticket = `dct_${crypto.randomBytes(32).toString('hex')}`;
    const now = nowIso();
    const expiresAt = new Date(Date.now() + OAUTH_TICKET_TTL_MS).toISOString();
    this.db.run('DELETE FROM oauth_tickets WHERE expires_at < ?', now);
    this.db.run(
      'INSERT INTO oauth_tickets (ticket_hash,purpose,provider,subject,email,name,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)',
      sha256(ticket), purpose, provider, subject, email, name ? String(name).slice(0, 60) : null, now, expiresAt
    );
    return { ticket, expiresAt };
  }

  _consumeOAuthTicket(ticket, purpose) {
    if (typeof ticket !== 'string' || !ticket.startsWith('dct_') || ticket.length > 100) return null;
    const h = sha256(ticket);
    return this.db.tx(() => {
      const row = this.db.get('SELECT * FROM oauth_tickets WHERE ticket_hash = ? AND purpose = ?', h, purpose);
      if (!row) return null;
      this.db.run('DELETE FROM oauth_tickets WHERE ticket_hash = ?', h);
      return row.expires_at > nowIso() ? row : null;
    });
  }

  _linkIdentity(user, { provider, subject, email }, ip, via) {
    const existing = this.db.get('SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?', provider, subject);
    if (existing && existing.user_id !== user.id) throw new AppError(409, 'IDENTITY_IN_USE', 'That Google account is already linked to a different player account.');
    const mine = this.db.get('SELECT subject FROM user_identities WHERE user_id = ? AND provider = ?', user.id, provider);
    if (mine && mine.subject !== subject) throw new AppError(409, 'IDENTITY_CONFLICT', 'A different Google account is already linked to this player account.');
    if (!existing) {
      const now = nowIso();
      this.db.run(
        'INSERT INTO user_identities (provider,subject,user_id,email,created_at,last_login_at) VALUES (?,?,?,?,?,?)',
        provider, subject, user.id, email, now, now
      );
      this.audit.record({ actorId: user.id, actorRole: user.role, action: 'IDENTITY_LINKED', targetType: 'user', targetId: user.id, ip, details: { provider, via } });
    }
  }

  _redeemLinkTicket(linkTicket, user, ip) {
    const t = this._consumeOAuthTicket(linkTicket, 'link');
    if (!t || user.role !== 'PLAYER' || t.email !== user.email) return false;
    try {
      this._linkIdentity(user, { provider: t.provider, subject: t.subject, email: t.email }, ip, 'password_login');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Resolves VERIFIED Google claims to a player session, a profile-completion ticket (new players must still
   * supply DOB + state for age/jurisdiction compliance) or a password-link ticket (existing email whose ownership
   * Google is not authoritative for). Staff accounts can never use social login.
   */
  googleSignIn(claims, ip = null) {
    const subject = String(claims.sub);
    const email = String(claims.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw bad('INVALID_EMAIL', 'Your Google account must have a valid email address.');
    let identity = this.db.get('SELECT * FROM user_identities WHERE provider = ? AND subject = ?', 'google', subject);
    let user = identity ? this.getUser(identity.user_id) : null;

    if (!user) {
      const existing = this.db.get('SELECT * FROM users WHERE email = ?', email);
      if (existing) {
        if (existing.role !== 'PLAYER') throw forbidden('STAFF_PASSWORD_REQUIRED', 'Staff accounts must sign in with email and password.');
        // Google is only authoritative for Gmail addresses and Google Workspace domains (`hd` claim).
        const authoritative = /@(gmail|googlemail)\.com$/.test(email) || (typeof claims.hd === 'string' && claims.hd.length > 0 && email.endsWith(`@${String(claims.hd).toLowerCase()}`));
        if (!authoritative) {
          const { ticket, expiresAt } = this._issueOAuthTicket('link', { provider: 'google', subject, email, name: claims.name });
          return { needsLink: true, linkTicket: ticket, linkTicketExpiresAt: expiresAt, email };
        }
        this._linkIdentity(existing, { provider: 'google', subject, email }, ip, 'verified_email');
        user = existing;
      } else {
        const { ticket, expiresAt } = this._issueOAuthTicket('signup', { provider: 'google', subject, email, name: claims.name });
        return { needsProfile: true, signupTicket: ticket, signupTicketExpiresAt: expiresAt, profile: { email, name: claims.name ? String(claims.name).slice(0, 60) : '' } };
      }
    }

    if (user.status === 'closed') throw forbidden('ACCOUNT_CLOSED', 'Account closed.');
    if (user.role !== 'PLAYER') throw forbidden('STAFF_PASSWORD_REQUIRED', 'Staff accounts must sign in with email and password.');
    this.db.run('UPDATE user_identities SET last_login_at = ?, email = ? WHERE provider = ? AND subject = ?', nowIso(), email, 'google', subject);
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'LOGIN', targetType: 'user', targetId: user.id, ip, details: { method: 'google' } });
    return { user: this.publicUser(this.getUser(user.id)), canClaimDaily: this.canClaimDaily(user.id), ...this.createSession(user.id, ip) };
  }

  /** Second step for brand-new Google players: age + state + terms, then the account is created atomically. */
  completeGoogleSignup({ signupTicket, dob, state, name, acceptTerms } = {}, ip = null) {
    if (acceptTerms !== true) throw bad('TERMS_REQUIRED', 'Please confirm you are 18+ and accept the Terms of Service and Privacy Policy.');
    this._validatePlayerProfile({ dob, state }); // fail fast without burning the ticket
    const t = this._consumeOAuthTicket(signupTicket, 'signup');
    if (!t) throw new AppError(401, 'SIGNUP_TICKET_INVALID', 'Your Google sign-up expired. Please choose "Continue with Google" again.');
    const id = this._createPlayer(
      {
        email: t.email,
        passwordHash: () => unusablePasswordHash(t.provider),
        name: String(name || '').trim() || t.name,
        dob,
        state,
        identity: { provider: t.provider, subject: t.subject, email: t.email },
      },
      ip,
      'USER_REGISTERED_GOOGLE'
    );
    return { user: this.publicUser(this.getUser(id)), canClaimDaily: this.canClaimDaily(id), ...this.createSession(id, ip) };
  }

  /** Step-up for Google-only players: a fresh Google credential for the SAME linked Google account. */
  stepUpWithGoogle(session, user, claims) {
    const ident = this.db.get('SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?', 'google', String(claims.sub));
    if (!ident || ident.user_id !== user.id) throw new AppError(401, 'BAD_CREDENTIALS', 'That Google account is not linked to this player account.');
    if (Date.now() / 1000 - Number(claims.iat) > this.config.admin.stepUpWindowMinutes * 60) {
      throw new AppError(401, 'REAUTH_STALE', 'Please confirm with Google again.');
    }
    this.db.run('UPDATE sessions SET last_step_up_at = ? WHERE token_hash = ?', nowIso(), session.token_hash);
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'STEP_UP', targetType: 'user', targetId: user.id, details: { method: 'google' } });
    return { stepUpUntil: new Date(Date.now() + this.config.admin.stepUpWindowMinutes * 60e3).toISOString() };
  }

  // ---- persistent sessions (rotating refresh tokens) -------------------------
  _refreshCfg() {
    const s = this.config.session || {};
    return { ttlMs: (s.refreshTtlDays ?? 30) * 86400e3, absoluteMs: (s.refreshAbsoluteDays ?? 90) * 86400e3 };
  }

  /** Issues a refresh token (players only). Only its SHA-256 hash is stored. */
  issueRefreshToken(userId, { ip = null, userAgent = null, familyId = null, familyCreatedAt = null } = {}) {
    const user = this.getUser(userId);
    if (!user || user.role !== 'PLAYER' || user.status === 'closed') return null;
    const { ttlMs, absoluteMs } = this._refreshCfg();
    const token = `dcr_${crypto.randomBytes(32).toString('hex')}`;
    const now = nowIso();
    const famCreated = familyCreatedAt || now;
    const expiresMs = Math.min(Date.now() + ttlMs, Date.parse(famCreated) + absoluteMs);
    const expiresAt = new Date(expiresMs).toISOString();
    this.db.run(
      `INSERT INTO refresh_tokens (token_hash,family_id,family_created_at,user_id,created_at,expires_at,ip,user_agent)
       VALUES (?,?,?,?,?,?,?,?)`,
      sha256(token), familyId || newId('rtf'), famCreated, userId, now, expiresAt, ip, userAgent ? String(userAgent).slice(0, 200) : null
    );
    return { refreshToken: token, refreshExpiresAt: expiresAt };
  }

  /**
   * Rotates a refresh token and mints a new access session. Presenting an already-rotated token outside a short
   * concurrency leeway (two tabs refreshing at once) is treated as theft: the whole token family is revoked.
   */
  rotateRefreshToken(token, { ip = null, userAgent = null } = {}) {
    const fail = (code = 'REFRESH_INVALID') => new AppError(401, code, 'Your saved sign-in has expired. Please sign in again.');
    if (typeof token !== 'string' || !/^dcr_[0-9a-f]{64}$/.test(token)) throw fail();
    const h = sha256(token);
    const outcome = this.db.tx(() => {
      const row = this.db.get('SELECT * FROM refresh_tokens WHERE token_hash = ?', h);
      if (!row) return { error: 'REFRESH_INVALID' };
      const now = nowIso();
      if (row.revoked_at) {
        const benign = row.rotated_at && row.replaced_by_hash && Date.now() - Date.parse(row.rotated_at) < REFRESH_REUSE_LEEWAY_MS;
        if (!benign) {
          this.db.run('UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE family_id = ?', now, row.family_id);
          return { error: 'REFRESH_REUSED', reuse: row };
        }
        const user = this.getUser(row.user_id);
        if (!user || user.status === 'closed' || user.role !== 'PLAYER') return { error: 'REFRESH_INVALID' };
        return { user, next: null };
      }
      if (row.expires_at <= now) return { error: 'REFRESH_EXPIRED' };
      const user = this.getUser(row.user_id);
      if (!user || user.status === 'closed' || user.role !== 'PLAYER') {
        this.db.run('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL', now, row.family_id);
        return { error: 'REFRESH_INVALID' };
      }
      const next = this.issueRefreshToken(user.id, { ip, userAgent, familyId: row.family_id, familyCreatedAt: row.family_created_at });
      this.db.run(
        'UPDATE refresh_tokens SET revoked_at = ?, rotated_at = ?, replaced_by_hash = ? WHERE token_hash = ?',
        now, now, next ? sha256(next.refreshToken) : null, h
      );
      return { user, next };
    });
    if (outcome.error) {
      if (outcome.reuse) {
        this.audit.record({ actorId: outcome.reuse.user_id, actorRole: 'PLAYER', action: 'REFRESH_TOKEN_REUSE_DETECTED', targetType: 'user', targetId: outcome.reuse.user_id, ip, details: { family: outcome.reuse.family_id } });
      }
      throw fail(outcome.error);
    }
    const { user, next } = outcome;
    return {
      user: this.publicUser(user),
      canClaimDaily: this.canClaimDaily(user.id),
      ...this.createSession(user.id, ip),
      refresh: next,
    };
  }

  /** Revokes the whole refresh-token family that `token` belongs to (sign-out on this device). */
  revokeRefreshToken(token) {
    if (typeof token !== 'string' || !/^dcr_[0-9a-f]{64}$/.test(token)) return;
    const row = this.db.get('SELECT family_id FROM refresh_tokens WHERE token_hash = ?', sha256(token));
    if (row) this.db.run('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL', nowIso(), row.family_id);
  }

  /** Housekeeping for expired auth artifacts (called by the Durable Object alarm). */
  purgeExpiredAuthArtifacts() {
    const now = nowIso();
    const stale = new Date(Date.now() - 7 * 86400e3).toISOString();
    this.db.run('DELETE FROM auth_nonces WHERE expires_at < ?', now);
    this.db.run('DELETE FROM oauth_tickets WHERE expires_at < ?', now);
    this.db.run('DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', now, stale);
  }

  createSession(userId, ip = null, staff = false) {
    const token = `dcs_${crypto.randomBytes(32).toString('hex')}`;
    const ttl = staff ? 2 * 3600e3 : 12 * 3600e3;
    const expiresAt = new Date(Date.now() + ttl).toISOString();
    this.db.run('INSERT INTO sessions (token_hash,user_id,created_at,expires_at,ip) VALUES (?,?,?,?,?)', sha256(token), userId, nowIso(), expiresAt, ip);
    return { token, expiresAt };
  }

  logout(token) {
    if (token) this.db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  }

  /** Resolves a bearer token to {user, session}; throws 401 otherwise. Optional role gate. */
  authenticate(token, minRole = null) {
    if (!token || typeof token !== 'string') throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required.');
    const s = this.db.get('SELECT * FROM sessions WHERE token_hash = ?', sha256(token));
    if (!s || s.expires_at < nowIso()) throw new AppError(401, 'AUTH_REQUIRED', 'Session invalid or expired.');
    const user = this.getUser(s.user_id);
    if (!user || user.status === 'closed') throw new AppError(401, 'AUTH_REQUIRED', 'Session invalid.');
    if (minRole && ROLE_RANK[user.role] < ROLE_RANK[minRole]) throw forbidden('FORBIDDEN', 'Insufficient privileges.');
    return { user, session: s };
  }

  /** Password re-entry for sensitive actions. */
  stepUp(token, password) {
    const { user, session } = this.authenticate(token);
    const keys = [this._throttleKey(`stepup:${user.id}`)];
    this._checkThrottle(keys[0]);
    if (!verifyPassword(String(password || ''), user.password_hash)) {
      this._fail(keys[0]);
      throw new AppError(401, 'BAD_CREDENTIALS', 'Password incorrect.');
    }
    this.db.run('UPDATE sessions SET last_step_up_at = ? WHERE token_hash = ?', nowIso(), session.token_hash);
    return { stepUpUntil: new Date(Date.now() + this.config.admin.stepUpWindowMinutes * 60e3).toISOString() };
  }

  requireStepUp(session) {
    const fresh = session.last_step_up_at &&
      Date.now() - Date.parse(session.last_step_up_at) < this.config.admin.stepUpWindowMinutes * 60e3;
    if (!fresh) throw new AppError(401, 'STEP_UP_REQUIRED', 'Re-enter your password to continue.');
  }

  getUser(id) { return this.db.get('SELECT * FROM users WHERE id = ?', id); }

  publicUser(u) {
    const google = this.db.get('SELECT 1 AS x FROM user_identities WHERE user_id = ? AND provider = ?', u.id, 'google');
    return {
      id: u.id, email: u.email, name: u.name, role: u.role, state: u.state, kycStatus: u.kyc_status, status: u.status,
      hasPassword: String(u.password_hash || '').startsWith('scrypt$'),
      googleLinked: Boolean(google),
    };
  }

  // ---- geo sensor & compliance gates ---------------------------------------
  getSessionGeo(sessionTokenHash) {
    if (!sessionTokenHash) return null;
    const row = this.db.get('SELECT * FROM geo_checks WHERE session_token_hash = ?', sessionTokenHash);
    if (!row) return null;
    return {
      country: row.country || null,
      state: row.state || null,
      inUs: Boolean(row.in_us),
      source: row.source || 'device_gps',
      blocked: Boolean(row.blocked),
      updatedAt: row.updated_at,
    };
  }

  verifyGeoCoordinates({ session = null, user = null, lat, lng, accuracy = null, edgeGeo = null, ip = null }) {
    const lookup = lookupGeoFromCoords(lat, lng);
    if (!lookup.valid) throw bad('INVALID_COORDS', 'Valid latitude and longitude are required.');
    const blockedFlag = (Boolean(lookup.state && this.config.compliance.blockedStates.includes(lookup.state)) || !lookup.inUs) ? 1 : 0;
    const deviceGeo = {
      country: lookup.country,
      state: lookup.state,
      inUs: Boolean(lookup.inUs),
      source: 'device_gps',
      blocked: Boolean(blockedFlag),
    };
    if (session?.token_hash && user?.id) {
      this.db.run(
        `INSERT INTO geo_checks (session_token_hash, user_id, country, state, in_us, source, lat, lng, accuracy, blocked, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(session_token_hash) DO UPDATE SET
           country = excluded.country, state = excluded.state, in_us = excluded.in_us,
           lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy,
           blocked = excluded.blocked, updated_at = excluded.updated_at`,
        session.token_hash, user.id, lookup.country, lookup.state, lookup.inUs ? 1 : 0, 'device_gps',
        Number(lat), Number(lng), accuracy != null && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
        blockedFlag, nowIso()
      );
      if (blockedFlag) {
        this.audit.record({
          actorId: user.id,
          actorRole: user.role,
          action: 'GEO_SENSOR_RESTRICTED',
          targetType: 'user',
          targetId: user.id,
          ip,
          details: { state: lookup.state, country: lookup.country, inUs: lookup.inUs },
        });
      }
    }
    const status = this.getJurisdictionStatus(user, { edgeGeo, deviceGeo });
    return {
      deviceGeo,
      geo: status,
      status,
      scAllowed: Boolean(status.scAllowed),
    };
  }

  getJurisdictionStatus(user = null, geo = null) {
    const edgeGeo = geo && ('edgeGeo' in geo || 'deviceGeo' in geo) ? (geo.edgeGeo || null) : geo;
    const deviceGeo = geo && ('edgeGeo' in geo || 'deviceGeo' in geo) ? (geo.deviceGeo || null) : null;
    return evaluateGeoEligibility({
      user,
      edgeGeo,
      deviceGeo,
      blockedStates: this.config.compliance.blockedStates,
      entertainmentOnly: Boolean(this.config.store?.entertainmentOnly),
      scPlayEnabled: Boolean(this.config.game?.scPlayEnabled),
    });
  }

  assertCanPlay(user, { currency = 'GC', geo = null } = {}) {
    if (user.status !== 'active') throw forbidden('ACCOUNT_RESTRICTED', 'Account is restricted.');
    if (user.self_excluded_until && user.self_excluded_until > nowIso()) throw forbidden('SELF_EXCLUDED', 'Self-exclusion is active.');
    if (currency === 'SC') {
      this.assertCanPlaySc(user, geo);
    }
  }

  assertCanPlaySc(user, geo = null) {
    if (user.status !== 'active') throw forbidden('ACCOUNT_RESTRICTED', 'Account is restricted.');
    if (user.self_excluded_until && user.self_excluded_until > nowIso()) throw forbidden('SELF_EXCLUDED', 'Self-exclusion is active.');
    const edgeGeo = geo && ('edgeGeo' in geo || 'deviceGeo' in geo) ? (geo.edgeGeo || null) : geo;
    const deviceGeo = geo && ('edgeGeo' in geo || 'deviceGeo' in geo) ? (geo.deviceGeo || null) : null;
    const status = evaluateGeoEligibility({
      user,
      edgeGeo,
      deviceGeo,
      blockedStates: this.config.compliance.blockedStates,
      entertainmentOnly: false,
      scPlayEnabled: true,
    });
    if (!status.scAllowed) {
      throw forbidden(
        'RESTRICTED_JURISDICTION',
        status.message || 'Sweeps Coin (SC) mode is not available in your jurisdiction. Gold Coins (GC) social play remains open.'
      );
    }
  }

  assertCanPurchase(user, geo = null) {
    this.assertCanPlay(user, { currency: 'GC', geo });
    if (!this.config.store?.entertainmentOnly) {
      this.assertCanPlaySc(user, geo);
    }
  }

  assertCanRedeem(user, geo = null) {
    this.assertCanPlaySc(user, geo);
    if (user.kyc_status !== 'verified') throw forbidden('KYC_REQUIRED', 'Identity verification is required before redeeming.');
    const ageH = (Date.now() - Date.parse(user.created_at)) / 3600e3;
    if (ageH < this.config.redemptions.minAccountAgeHours) throw forbidden('ACCOUNT_TOO_NEW', 'Account is too new to redeem.');
  }

  /** Lets a player update their state of residence to an eligible US state (audit-logged). */
  updateState(user, state, ip = null) {
    const st = String(state || '').trim().toUpperCase();
    if (!US_STATES.includes(st)) throw bad('INVALID_STATE', 'A valid US state of residence is required.');
    if (this.config.compliance.blockedStates.includes(st)) {
      throw forbidden('RESTRICTED_JURISDICTION', `Sorry, this service is not available in ${st}. Please pick a different eligible US state.`);
    }
    const prev = user.state || null;
    const resetKyc = user.kyc_status === 'verified' && Boolean(prev) && prev !== st;
    if (resetKyc) {
      this.db.run("UPDATE users SET state = ?, kyc_status = 'none' WHERE id = ?", st, user.id);
    } else {
      this.db.run('UPDATE users SET state = ? WHERE id = ?', st, user.id);
    }
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'STATE_UPDATED',
      targetType: 'user',
      targetId: user.id,
      ip,
      details: { from: prev, to: st, kycReset: resetKyc },
    });
    return { user: this.publicUser(this.getUser(user.id)) };
  }

  selfExclude(userId, days) {
    const d = Math.min(Math.max(1, days | 0), 3650);
    const until = new Date(Date.now() + d * 86400e3).toISOString();
    this.db.run('UPDATE users SET self_excluded_until = ? WHERE id = ?', until, userId);
    this.audit.record({ actorId: userId, actorRole: 'PLAYER', action: 'SELF_EXCLUDE', targetType: 'user', targetId: userId, details: { until } });
    return { until };
  }

  /** Whether the user can claim today's UTC free daily entry. */
  canClaimDaily(userId) {
    const period = nowIso().slice(0, 10);
    const existing = this.db.get(
      'SELECT 1 x FROM promo_claims WHERE user_id = ? AND promo_id = ? AND period_key = ?',
      userId, 'amoe_daily', period
    );
    return !existing;
  }

  /** Returns the configured daily reward amounts for the player's current jurisdiction. */
  dailyRewardInfo(user = null, geo = null) {
    const c = this.config.compliance;
    const scAllowed = user ? this.getJurisdictionStatus(user, geo).scAllowed : !this.config.store?.entertainmentOnly;
    return {
      gc: c.amoeDailyGc,
      sc: scAllowed ? c.amoeDailySc / 100 : 0,
      scAllowed: Boolean(scAllowed),
    };
  }

  /** Free Alternative Method of Entry - daily, no purchase necessary. Restricted states receive GC only. */
  claimDaily(user, { geo = null } = {}) {
    this.assertCanPlay(user, { currency: 'GC', geo });
    const c = this.config.compliance;
    const scAllowed = this.getJurisdictionStatus(user, geo).scAllowed;
    const scCents = scAllowed ? c.amoeDailySc : 0;
    const now = nowIso();
    const period = now.slice(0, 10);
    const yesterday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
    return this.db.tx(() => {
      const r = this.db.run('INSERT OR IGNORE INTO promo_claims (user_id,promo_id,period_key,created_at) VALUES (?,?,?,?)', user.id, 'amoe_daily', period, now);
      if (r.changes !== 1) throw new AppError(409, 'ALREADY_CLAIMED', 'Daily free entry already claimed.');
      const key = `amoe:${user.id}:${period}`;
      if (c.amoeDailyGc > 0) this.ledger.post({ userId: user.id, type: 'AMOE_GC', currency: 'GC', amount: c.amoeDailyGc, idempotencyKey: `${key}:GC`, refType: 'promo', refId: 'amoe_daily' });
      if (scCents > 0) this.ledger.post({ userId: user.id, type: 'AMOE_SC', currency: 'SC', amount: scCents, unplayedDelta: scCents, idempotencyKey: `${key}:SC`, refType: 'promo', refId: 'amoe_daily' });
      const gs = this.db.get('SELECT daily_streak, last_daily_date FROM player_game_state WHERE user_id = ?', user.id);
      const nextStreak = gs && gs.last_daily_date === yesterday ? (gs.daily_streak || 0) + 1 : 1;
      this.db.run(
        `INSERT INTO player_game_state (user_id, daily_streak, last_daily_date, updated_at) VALUES (?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET daily_streak = excluded.daily_streak, last_daily_date = excluded.last_daily_date, updated_at = excluded.updated_at`,
        user.id, nextStreak, period, now
      );
      return { gc: c.amoeDailyGc, sc: scCents / 100, scAllowed, streakDays: nextStreak };
    });
  }

  balance(userId) {
    const w = this.ledger.getWallet(userId);
    return {
      gc: w.gc,
      sc: w.sc / 100,
      scOnHold: w.sc_hold / 100,
      scUnplayed: w.sc_unplayed / 100,
      scRedeemable: Math.max(0, w.sc - w.sc_unplayed) / 100,
    };
  }
}

export function ageFromDob(dob) {
  if (typeof dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dob) return null;
  const n = new Date();
  let age = n.getUTCFullYear() - d.getUTCFullYear();
  if (n.getUTCMonth() < d.getUTCMonth() || (n.getUTCMonth() === d.getUTCMonth() && n.getUTCDate() < d.getUTCDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}
