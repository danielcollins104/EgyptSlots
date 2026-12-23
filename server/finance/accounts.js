import crypto from 'node:crypto';
import { AppError, bad, forbidden, newId, nowIso } from './ledger.js';
import { US_STATES, minAgeForState } from './config.js';
import { evaluateGeoEligibility, lookupGeoFromCoords } from './geo.js';
import { computeDailyClaimOutcome } from '../../src/config/economyConfig.js';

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
    const requiredAge = minAgeForState(st, this.config.compliance.minAge);
    if (age < requiredAge) {
      throw forbidden('UNDERAGE', `You must be at least ${requiredAge} years old in ${st}.`);
    }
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

  /** Issues a session for an already-verified player credential (e.g., WebAuthn passkey). */
  issuePlayerSession(user, ip = null, method = 'passkey') {
    if (!user || user.status === 'closed') throw forbidden('ACCOUNT_CLOSED', 'Account closed.');
    if (user.role !== 'PLAYER') throw forbidden('STAFF_PASSWORD_REQUIRED', 'Staff accounts must sign in with email and password.');
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'LOGIN', targetType: 'user', targetId: user.id, ip, details: { method } });
    return this.createSession(user.id, ip);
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
    const comp = this.getComplianceStatus(user.id);
    if (comp.ofacStatus === 'flagged') {
      throw forbidden('OFAC_BLOCKED', 'Account is flagged pending sanctions compliance review.');
    }
    if (this.config.compliance?.requireOfacForRedemption && comp.ofacStatus !== 'cleared') {
      throw forbidden('OFAC_REQUIRED', 'OFAC sanctions screening clearance is required before prize redemption.');
    }
    if (this.config.compliance?.requireW9ForRedemption && comp.w9Status !== 'verified') {
      throw forbidden('W9_REQUIRED', 'IRS Form W-9 must be submitted and verified before your first Sweeps Coin redemption.');
    }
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
    const age = ageFromDob(user.dob);
    const requiredAge = minAgeForState(st, this.config.compliance.minAge);
    if (age !== null && age < requiredAge) {
      throw forbidden('UNDERAGE', `You must be at least ${requiredAge} years old in ${st}.`);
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

  /** Returns the configured daily reward amounts for the player's current jurisdiction & Dynasty streak. */
  dailyRewardInfo(user = null, geo = null) {
    const c = this.config.compliance;
    const scAllowed = user ? this.getJurisdictionStatus(user, geo).scAllowed : !this.config.store?.entertainmentOnly;
    let gcPreview = c.amoeDailyGc;
    let nextStreakPreview = 1;
    let cycleDay = 1;
    let vipMult = 1.0;
    if (user?.id) {
      const gs = this.db.get('SELECT daily_streak, last_daily_date, vip_level FROM player_game_state WHERE user_id = ?', user.id);
      if (gs) {
        const period = nowIso().slice(0, 10);
        const gapDays = gs.last_daily_date
          ? Math.max(0, Math.round((Date.parse(`${period}T00:00:00Z`) - Date.parse(`${gs.last_daily_date}T00:00:00Z`)) / 86400e3))
          : null;
        const preview = computeDailyClaimOutcome({
          baseGc: c.amoeDailyGc,
          prevStreak: gs.daily_streak || 0,
          gapDays: gapDays === 0 ? 1 : gapDays,
          vipLevel: gs.vip_level || 1,
        });
        gcPreview = preview.gc;
        nextStreakPreview = preview.nextStreak;
        cycleDay = preview.cycleDay;
        vipMult = preview.vipMult;
      }
    }
    return {
      gc: gcPreview,
      baseGc: c.amoeDailyGc,
      sc: scAllowed ? c.amoeDailySc / 100 : 0,
      scAllowed: Boolean(scAllowed),
      nextStreak: nextStreakPreview,
      cycleDay,
      vipMultiplier: vipMult,
    };
  }

  /**
   * Free Alternative Method of Entry - daily, no purchase necessary.
   * Uses non-punitive Dynasty Streak economics:
   *  - Day 1 awards exact base `amoeDailyGc` (2,000 GC) + `amoeDailySc` (1.00 SC where eligible).
   *  - Days 2–7 escalate smoothly (1.15× → 2.50×) × Dynasty Tier daily multiplier.
   *  - Missing 1 day (48h Solar Grace) preserves streak automatically; longer absences gently step back
   *    with a Welcome Back GC bonus instead of punishing the player with a brutal reset.
   * Restricted states receive GC only.
   */
  claimDaily(user, { geo = null } = {}) {
    this.assertCanPlay(user, { currency: 'GC', geo });
    const c = this.config.compliance;
    const scAllowed = this.getJurisdictionStatus(user, geo).scAllowed;
    const scCents = scAllowed ? c.amoeDailySc : 0;
    const now = nowIso();
    const period = now.slice(0, 10);
    return this.db.tx(() => {
      const r = this.db.run('INSERT OR IGNORE INTO promo_claims (user_id,promo_id,period_key,created_at) VALUES (?,?,?,?)', user.id, 'amoe_daily', period, now);
      if (r.changes !== 1) throw new AppError(409, 'ALREADY_CLAIMED', 'Daily free entry already claimed.');
      const gs = this.db.get('SELECT daily_streak, last_daily_date, vip_level FROM player_game_state WHERE user_id = ?', user.id);
      const gapDays = gs?.last_daily_date
        ? Math.max(1, Math.round((Date.parse(`${period}T00:00:00Z`) - Date.parse(`${gs.last_daily_date}T00:00:00Z`)) / 86400e3))
        : null;
      const outcome = computeDailyClaimOutcome({
        baseGc: c.amoeDailyGc,
        prevStreak: gs?.daily_streak || 0,
        gapDays,
        vipLevel: gs?.vip_level || 1,
      });
      const key = `amoe:${user.id}:${period}`;
      if (outcome.gc > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'AMOE_GC',
          currency: 'GC',
          amount: outcome.gc,
          idempotencyKey: `${key}:GC`,
          refType: 'promo',
          refId: 'amoe_daily',
          metadata: {
            streakDays: outcome.nextStreak,
            cycleDay: outcome.cycleDay,
            streakMult: outcome.streakMult,
            vipMult: outcome.vipMult,
            graceApplied: outcome.graceApplied,
            welcomeBackGc: outcome.welcomeBackGc,
          },
        });
      }
      if (scCents > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'AMOE_SC',
          currency: 'SC',
          amount: scCents,
          unplayedDelta: scCents,
          idempotencyKey: `${key}:SC`,
          refType: 'promo',
          refId: 'amoe_daily',
        });
      }
      this.db.run(
        `INSERT INTO player_game_state (user_id, daily_streak, last_daily_date, updated_at) VALUES (?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET daily_streak = excluded.daily_streak, last_daily_date = excluded.last_daily_date, updated_at = excluded.updated_at`,
        user.id, outcome.nextStreak, period, now
      );
      // Award Daily Claim Pass XP into player_progression if initialized
      if (outcome.passXp > 0) {
        this.db.run(
          'UPDATE player_progression SET pass_xp = pass_xp + ?, updated_at = ? WHERE user_id = ?',
          outcome.passXp, now, user.id
        );
      }
      return {
        gc: outcome.gc,
        sc: scCents / 100,
        scAllowed,
        streakDays: outcome.nextStreak,
        cycleDay: outcome.cycleDay,
        streakMult: outcome.streakMult,
        vipMult: outcome.vipMult,
        graceApplied: outcome.graceApplied,
        gentleStepBack: outcome.gentleStepBack,
        welcomeBackGc: outcome.welcomeBackGc,
        passXp: outcome.passXp,
      };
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

  // ---- Responsible Gambling (Server-Enforced Deposit/Loss Limits & Reminders) ----
  getRgLimits(userId) {
    let row = this.db.get('SELECT * FROM user_rg_limits WHERE user_id = ?', userId);
    const now = nowIso();
    if (row && row.pending_increase_json && row.pending_increase_effective_at && row.pending_increase_effective_at <= now) {
      const pending = JSON.parse(row.pending_increase_json);
      this.db.run(
        `UPDATE user_rg_limits
         SET daily_deposit_limit_cents = ?, weekly_deposit_limit_cents = ?,
             daily_loss_limit_gc = ?, daily_loss_limit_sc_cents = ?,
             pending_increase_json = NULL, pending_increase_effective_at = NULL, updated_at = ?
         WHERE user_id = ?`,
        pending.dailyDepositLimitCents ?? row.daily_deposit_limit_cents,
        pending.weeklyDepositLimitCents ?? row.weekly_deposit_limit_cents,
        pending.dailyLossLimitGc ?? row.daily_loss_limit_gc,
        pending.dailyLossLimitScCents ?? row.daily_loss_limit_sc_cents,
        now,
        userId
      );
      row = this.db.get('SELECT * FROM user_rg_limits WHERE user_id = ?', userId);
    }
    const since24h = new Date(Date.now() - 86400e3).toISOString();
    const since7d = new Date(Date.now() - 7 * 86400e3).toISOString();
    const dep24 = this.db.get(
      "SELECT COALESCE(SUM(amount_usd_cents),0) s FROM payment_intents WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','succeeded','review')",
      userId, since24h
    )?.s || 0;
    const onramp24 = this.db.get(
      "SELECT COALESCE(SUM(fiat_usd_cents),0) s FROM onramp_orders WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','completed','review')",
      userId, since24h
    )?.s || 0;
    const dep7d = this.db.get(
      "SELECT COALESCE(SUM(amount_usd_cents),0) s FROM payment_intents WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','succeeded','review')",
      userId, since7d
    )?.s || 0;
    const onramp7d = this.db.get(
      "SELECT COALESCE(SUM(fiat_usd_cents),0) s FROM onramp_orders WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','completed','review')",
      userId, since7d
    )?.s || 0;
    return {
      dailyDepositLimitUsd: row?.daily_deposit_limit_cents != null ? row.daily_deposit_limit_cents / 100 : null,
      weeklyDepositLimitUsd: row?.weekly_deposit_limit_cents != null ? row.weekly_deposit_limit_cents / 100 : null,
      dailyLossLimitGc: row?.daily_loss_limit_gc ?? null,
      dailyLossLimitSc: row?.daily_loss_limit_sc_cents != null ? row.daily_loss_limit_sc_cents / 100 : null,
      sessionReminderMins: row?.session_reminder_mins ?? 60,
      pendingIncrease: row?.pending_increase_json ? JSON.parse(row.pending_increase_json) : null,
      pendingIncreaseEffectiveAt: row?.pending_increase_effective_at || null,
      spent24hUsd: (dep24 + onramp24) / 100,
      spent7dUsd: (dep7d + onramp7d) / 100,
      updatedAt: row?.updated_at || null,
    };
  }

  setRgLimits(userId, body = {}, ip = null) {
    const cur = this.db.get('SELECT * FROM user_rg_limits WHERE user_id = ?', userId);
    const toCentsOrNull = (v) => {
      if (v === null || v === '' || v === undefined) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1000000) throw bad('INVALID_LIMIT', 'Limit must be a non-negative number.');
      return Math.round(n * 100);
    };
    const toIntOrNull = (v) => {
      if (v === null || v === '' || v === undefined) return null;
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n < 0 || n > 1e11) throw bad('INVALID_LIMIT', 'Limit must be a non-negative integer.');
      return n;
    };

    const nextDailyDep = body.dailyDepositLimitUsd !== undefined ? toCentsOrNull(body.dailyDepositLimitUsd) : (cur?.daily_deposit_limit_cents ?? null);
    const nextWeeklyDep = body.weeklyDepositLimitUsd !== undefined ? toCentsOrNull(body.weeklyDepositLimitUsd) : (cur?.weekly_deposit_limit_cents ?? null);
    const nextDailyLossGc = body.dailyLossLimitGc !== undefined ? toIntOrNull(body.dailyLossLimitGc) : (cur?.daily_loss_limit_gc ?? null);
    const nextDailyLossSc = body.dailyLossLimitSc !== undefined ? toCentsOrNull(body.dailyLossLimitSc) : (cur?.daily_loss_limit_sc_cents ?? null);
    const nextReminder = body.sessionReminderMins !== undefined
      ? Math.max(10, Math.min(240, Math.floor(Number(body.sessionReminderMins) || 60)))
      : (cur?.session_reminder_mins ?? 60);

    const isRelaxing = (oldV, newV) => oldV !== null && (newV === null || newV > oldV);
    const needsCooling =
      cur &&
      (isRelaxing(cur.daily_deposit_limit_cents, nextDailyDep) ||
        isRelaxing(cur.weekly_deposit_limit_cents, nextWeeklyDep) ||
        isRelaxing(cur.daily_loss_limit_gc, nextDailyLossGc) ||
        isRelaxing(cur.daily_loss_limit_sc_cents, nextDailyLossSc));

    const now = nowIso();
    if (needsCooling) {
      // Decreasing limits applies immediately; relaxing/raising limits requires a 24h cooling-off window.
      const effectiveAt = new Date(Date.now() + 24 * 3600e3).toISOString();
      const pending = {
        dailyDepositLimitCents: nextDailyDep,
        weeklyDepositLimitCents: nextWeeklyDep,
        dailyLossLimitGc: nextDailyLossGc,
        dailyLossLimitScCents: nextDailyLossSc,
      };
      this.db.run(
        `UPDATE user_rg_limits
         SET session_reminder_mins = ?, pending_increase_json = ?, pending_increase_effective_at = ?, updated_at = ?
         WHERE user_id = ?`,
        nextReminder, JSON.stringify(pending), effectiveAt, now, userId
      );
      this.audit.record({ actorId: userId, actorRole: 'PLAYER', action: 'RG_LIMIT_INCREASE_PENDING', targetType: 'user', targetId: userId, ip, details: { pending, effectiveAt } });
    } else {
      this.db.run(
        `INSERT INTO user_rg_limits
           (user_id, daily_deposit_limit_cents, weekly_deposit_limit_cents, daily_loss_limit_gc, daily_loss_limit_sc_cents, session_reminder_mins, pending_increase_json, pending_increase_effective_at, updated_at)
         VALUES (?,?,?,?,?,?,NULL,NULL,?)
         ON CONFLICT(user_id) DO UPDATE SET
           daily_deposit_limit_cents = excluded.daily_deposit_limit_cents,
           weekly_deposit_limit_cents = excluded.weekly_deposit_limit_cents,
           daily_loss_limit_gc = excluded.daily_loss_limit_gc,
           daily_loss_limit_sc_cents = excluded.daily_loss_limit_sc_cents,
           session_reminder_mins = excluded.session_reminder_mins,
           pending_increase_json = NULL,
           pending_increase_effective_at = NULL,
           updated_at = excluded.updated_at`,
        userId, nextDailyDep, nextWeeklyDep, nextDailyLossGc, nextDailyLossSc, nextReminder, now
      );
      this.audit.record({ actorId: userId, actorRole: 'PLAYER', action: 'RG_LIMITS_UPDATED', targetType: 'user', targetId: userId, ip, details: { nextDailyDep, nextWeeklyDep, nextDailyLossGc, nextDailyLossSc, nextReminder } });
    }
    return this.getRgLimits(userId);
  }

  assertWithinDepositLimits(userId, amountUsdCents) {
    const limits = this.getRgLimits(userId);
    const amtUsd = Number(amountUsdCents || 0) / 100;
    if (limits.dailyDepositLimitUsd !== null && limits.spent24hUsd + amtUsd > limits.dailyDepositLimitUsd + 1e-6) {
      throw forbidden('RG_DAILY_DEPOSIT_LIMIT', `Purchase exceeds your Responsible Gaming daily deposit limit ($${limits.dailyDepositLimitUsd.toFixed(2)}).`);
    }
    if (limits.weeklyDepositLimitUsd !== null && limits.spent7dUsd + amtUsd > limits.weeklyDepositLimitUsd + 1e-6) {
      throw forbidden('RG_WEEKLY_DEPOSIT_LIMIT', `Purchase exceeds your Responsible Gaming weekly deposit limit ($${limits.weeklyDepositLimitUsd.toFixed(2)}).`);
    }
  }

  assertWithinLossLimits(userId, currency, betUnits) {
    const row = this.db.get('SELECT daily_loss_limit_gc, daily_loss_limit_sc_cents FROM user_rg_limits WHERE user_id = ?', userId);
    if (!row) return;
    const limitUnits = currency === 'SC' ? row.daily_loss_limit_sc_cents : row.daily_loss_limit_gc;
    if (limitUnits === null || limitUnits === undefined) return;
    const since24h = new Date(Date.now() - 86400e3).toISOString();
    const net = this.db.get(
      `SELECT COALESCE(SUM(amount), 0) s FROM ledger
       WHERE user_id = ? AND currency = ? AND bucket = 'AVAILABLE'
         AND type IN ('GAME_BET','GAME_WIN','BONUS_WIN') AND created_at >= ?`,
      userId, currency, since24h
    )?.s || 0;
    const currentNetLoss = Math.max(0, -net);
    if (currentNetLoss + betUnits > limitUnits) {
      const displayLimit = currency === 'SC' ? `${(limitUnits / 100).toFixed(2)} SC` : `${limitUnits.toLocaleString()} GC`;
      throw forbidden('RG_DAILY_LOSS_LIMIT', `Spin blocked: your Responsible Gaming 24-hour loss limit (${displayLimit}) has been reached.`);
    }
  }

  // ---- Tax Reporting (IRS Form W-9 / 1099-MISC $600+) & OFAC Sanctions Screening ----
  getComplianceStatus(userId) {
    const row = this.db.get('SELECT * FROM user_compliance_tax WHERE user_id = ?', userId);
    const yearStart = `${new Date().getUTCFullYear()}-01-01T00:00:00.000Z`;
    const ytdRedeemedCents = this.db.get(
      "SELECT COALESCE(SUM(amount_sc_cents), 0) s FROM redemptions WHERE user_id = ? AND status = 'completed' AND updated_at >= ?",
      userId, yearStart
    )?.s || 0;
    const thresholdCents = this.config.compliance?.taxReportThresholdUsdCents || 60000;
    return {
      w9Status: row?.w9_status || 'none',
      w9LegalName: row?.w9_legal_name || null,
      w9TaxClassification: row?.w9_tax_classification || null,
      w9TinLast4: row?.w9_tin_last4 || null,
      w9State: row?.w9_state || null,
      w9BackupWithholding: Boolean(row?.w9_backup_withholding),
      w9SubmittedAt: row?.w9_submitted_at || null,
      w9VerifiedAt: row?.w9_verified_at || null,
      ofacStatus: row?.ofac_status || 'pending',
      ofacCheckedAt: row?.ofac_checked_at || null,
      ytdRedeemedUsd: ytdRedeemedCents / 100,
      form1099Required: ytdRedeemedCents >= thresholdCents,
      form1099ThresholdUsd: thresholdCents / 100,
      w9RequiredForRedemption: Boolean(this.config.compliance?.requireW9ForRedemption),
      ofacRequiredForRedemption: Boolean(this.config.compliance?.requireOfacForRedemption),
    };
  }

  submitW9(user, { legalName, taxClassification = 'individual', tin, address, state, certify = false }, ip = null) {
    if (!certify) throw bad('CERTIFICATION_REQUIRED', 'You must certify under penalties of perjury that your W-9 information is accurate.');
    const cleanName = String(legalName || '').trim();
    if (cleanName.length < 2 || cleanName.length > 120) throw bad('INVALID_LEGAL_NAME', 'Full legal name is required.');
    const cleanAddr = String(address || '').trim();
    if (cleanAddr.length < 8 || cleanAddr.length > 240) throw bad('INVALID_ADDRESS', 'Current U.S. mailing address is required.');
    const st = String(state || user.state || '').trim().toUpperCase();
    if (!US_STATES.includes(st)) throw bad('INVALID_STATE', 'A valid U.S. state is required.');
    const digits = String(tin || '').replace(/\D/g, '');
    if (digits.length !== 9) throw bad('INVALID_TIN', 'A valid 9-digit SSN or EIN is required for IRS Form W-9.');
    const allowedClass = ['individual', 'sole_proprietor', 'llc', 'c_corp', 's_corp', 'partnership', 'trust'];
    const cls = allowedClass.includes(String(taxClassification).toLowerCase()) ? String(taxClassification).toLowerCase() : 'individual';

    // Store ONLY masked last-4 digits and salted HMAC-SHA256 hash — NEVER plaintext TIN.
    const last4 = digits.slice(-4);
    const secret = this.config.ledgerSecret || 'w9-hash-salt';
    const tinHash = crypto.createHmac('sha256', secret).update(`w9:${user.id}:${digits}`).digest('hex');
    const now = nowIso();

    this.db.run(
      `INSERT INTO user_compliance_tax
         (user_id, w9_status, w9_legal_name, w9_tax_classification, w9_tin_last4, w9_tin_hash, w9_address, w9_state, w9_submitted_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         w9_status = 'submitted',
         w9_legal_name = excluded.w9_legal_name,
         w9_tax_classification = excluded.w9_tax_classification,
         w9_tin_last4 = excluded.w9_tin_last4,
         w9_tin_hash = excluded.w9_tin_hash,
         w9_address = excluded.w9_address,
         w9_state = excluded.w9_state,
         w9_submitted_at = excluded.w9_submitted_at,
         updated_at = excluded.updated_at`,
      user.id, 'submitted', cleanName, cls, last4, tinHash, cleanAddr, st, now, now
    );
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'W9_SUBMITTED',
      targetType: 'user',
      targetId: user.id,
      ip,
      details: { legalName: cleanName, taxClassification: cls, tinLast4: last4, state: st },
    });
    return this.getComplianceStatus(user.id);
  }

  setW9Status(actor, targetUserId, { status, backupWithholding = false }, ip = null) {
    if (!['verified', 'rejected', 'submitted', 'none'].includes(status)) throw bad('INVALID_STATUS', 'Invalid W-9 status.');
    const target = this.getUser(targetUserId);
    if (!target) throw bad('USER_NOT_FOUND', 'User not found.');
    const now = nowIso();
    const bw = backupWithholding ? 1 : 0;
    this.db.run(
      `INSERT INTO user_compliance_tax (user_id, w9_status, w9_backup_withholding, w9_verified_at, w9_verified_by, updated_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         w9_status = excluded.w9_status,
         w9_backup_withholding = excluded.w9_backup_withholding,
         w9_verified_at = CASE WHEN excluded.w9_status = 'verified' THEN excluded.w9_verified_at ELSE w9_verified_at END,
         w9_verified_by = excluded.w9_verified_by,
         updated_at = excluded.updated_at`,
      targetUserId, status, bw, status === 'verified' ? now : null, actor.id, now
    );
    this.audit.record({ actorId: actor.id, actorRole: actor.role, action: 'ADMIN_W9_STATUS', targetType: 'user', targetId: targetUserId, ip, details: { status, backupWithholding: Boolean(bw) } });
    return this.getComplianceStatus(targetUserId);
  }

  setOfacStatus(actor, targetUserId, { status, notes = '' }, ip = null) {
    if (!['pending', 'cleared', 'flagged'].includes(status)) throw bad('INVALID_STATUS', 'Invalid OFAC status.');
    const target = this.getUser(targetUserId);
    if (!target) throw bad('USER_NOT_FOUND', 'User not found.');
    const now = nowIso();
    this.db.run(
      `INSERT INTO user_compliance_tax (user_id, ofac_status, ofac_checked_at, ofac_checked_by, ofac_notes, updated_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         ofac_status = excluded.ofac_status,
         ofac_checked_at = excluded.ofac_checked_at,
         ofac_checked_by = excluded.ofac_checked_by,
         ofac_notes = excluded.ofac_notes,
         updated_at = excluded.updated_at`,
      targetUserId, status, now, actor.id, String(notes || '').slice(0, 300), now
    );
    this.audit.record({ actorId: actor.id, actorRole: actor.role, action: 'ADMIN_OFAC_STATUS', targetType: 'user', targetId: targetUserId, ip, details: { status, notes: String(notes || '').slice(0, 120) } });
    return this.getComplianceStatus(targetUserId);
  }

  generate1099Report(year = new Date().getUTCFullYear()) {
    const y = Math.max(2024, Math.min(2100, Number(year) || new Date().getUTCFullYear()));
    const from = `${y}-01-01T00:00:00.000Z`;
    const to = `${y + 1}-01-01T00:00:00.000Z`;
    const thresholdCents = this.config.compliance?.taxReportThresholdUsdCents || 60000;
    const rows = this.db.all(
      `SELECT u.id AS user_id, u.email, u.name, u.state,
              COALESCE(SUM(r.amount_sc_cents), 0) AS total_sc_cents,
              COUNT(r.id) AS redemption_count,
              t.w9_status, t.w9_legal_name, t.w9_tin_last4, t.w9_tax_classification,
              t.w9_address, t.w9_state, t.w9_backup_withholding
       FROM redemptions r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN user_compliance_tax t ON t.user_id = u.id
       WHERE r.status = 'completed' AND r.updated_at >= ? AND r.updated_at < ?
       GROUP BY u.id
       HAVING total_sc_cents >= ?
       ORDER BY total_sc_cents DESC`,
      from, to, thresholdCents
    );
    return {
      taxYear: y,
      formType: 'IRS Form 1099-MISC',
      thresholdUsd: thresholdCents / 100,
      reportablePayees: rows.map((r) => ({
        userId: r.user_id,
        email: r.email,
        legalName: r.w9_legal_name || r.name,
        state: r.w9_state || r.state,
        tinLast4: r.w9_tin_last4 || null,
        w9Status: r.w9_status || 'none',
        backupWithholdingRequired: Boolean(r.w9_backup_withholding),
        backupWithholdingUsd: r.w9_backup_withholding ? Number(((r.total_sc_cents * 0.24) / 100).toFixed(2)) : 0,
        totalPrizesUsd: Number((r.total_sc_cents / 100).toFixed(2)),
        redemptionCount: r.redemption_count,
      })),
    };
  }

  // ---- Data Privacy Rights (CCPA/CPRA & Virginia CDPA) ----
  exportPlayerData(user, ip = null) {
    const id = newId('prv');
    const now = nowIso();
    this.db.run(
      `INSERT INTO privacy_requests (id, user_id, jurisdiction, request_type, status, details, created_at, resolved_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      id, user.id, user.state || 'US', 'export', 'completed', 'Self-service CCPA/CPRA & VCDPA JSON export', now, now
    );
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'PRIVACY_DATA_EXPORT', targetType: 'user', targetId: user.id, ip, details: { requestId: id } });
    return {
      requestId: id,
      exportedAt: now,
      frameworks: ['CCPA/CPRA', 'Virginia CDPA'],
      profile: this.publicUser(this.getUser(user.id)),
      balance: this.balance(user.id),
      rgLimits: this.getRgLimits(user.id),
      compliance: this.getComplianceStatus(user.id),
      ledgerEntries: this.ledger.history(user.id, 250),
      privacyRequests: this.listPrivacyRequests(user.id),
    };
  }

  submitPrivacyRequest(user, { requestType, details = '' }, ip = null) {
    const allowed = ['delete', 'correct', 'opt_out'];
    const rt = String(requestType || '').toLowerCase();
    if (!allowed.includes(rt)) throw bad('INVALID_REQUEST_TYPE', 'Privacy request type must be delete, correct, or opt_out.');
    const id = newId('prv');
    const now = nowIso();
    this.db.run(
      `INSERT INTO privacy_requests (id, user_id, jurisdiction, request_type, status, details, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      id, user.id, user.state || 'US', rt, 'open', String(details || '').slice(0, 500), now
    );
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'PRIVACY_REQUEST_SUBMITTED', targetType: 'user', targetId: user.id, ip, details: { requestId: id, requestType: rt } });
    return this.db.get('SELECT * FROM privacy_requests WHERE id = ?', id);
  }

  listPrivacyRequests(userId) {
    return this.db.all('SELECT id, jurisdiction, request_type, status, details, created_at, resolved_at FROM privacy_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', userId);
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
