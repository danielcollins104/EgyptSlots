import crypto from 'node:crypto';
import { AppError, bad, forbidden, newId, nowIso } from './ledger.js';
import { US_STATES } from './config.js';
import { evaluateGeoEligibility, lookupGeoFromCoords } from './geo.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_PASSWORD_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`;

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
  register({ email, password, name, dob, state }, ip = null) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) throw bad('INVALID_EMAIL', 'A valid email is required.');
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
      throw bad('WEAK_PASSWORD', 'Password must be 10-200 characters.');
    }
    const st = String(state || '').toUpperCase();
    if (!US_STATES.includes(st)) throw bad('INVALID_STATE', 'A valid US state of residence is required.');
    const restrictedState = this.config.compliance.blockedStates.includes(st);
    const age = ageFromDob(dob);
    if (age === null) throw bad('INVALID_DOB', 'Date of birth must be YYYY-MM-DD.');
    if (age < this.config.compliance.minAge) throw forbidden('UNDERAGE', `You must be at least ${this.config.compliance.minAge}.`);

    const id = newId('usr');
    const hash = hashPassword(password);
    try {
      this.db.tx(() => {
        this.db.run(
          'INSERT INTO users (id,email,password_hash,name,role,dob,state,created_at) VALUES (?,?,?,?,?,?,?,?)',
          id, cleanEmail, hash, String(name || cleanEmail.split('@')[0]).slice(0, 60), 'PLAYER', dob, st, nowIso()
        );
        this.ledger.createWallet(id);
        if (this.config.compliance.welcomeGc > 0) {
          this.ledger.post({ userId: id, type: 'WELCOME_GC', currency: 'GC', amount: this.config.compliance.welcomeGc, idempotencyKey: `welcome:${id}`, refType: 'user', refId: id });
        }
      });
    } catch (e) {
      if (/UNIQUE/.test(String(e.message))) throw new AppError(409, 'EMAIL_TAKEN', 'Registration could not be completed.');
      throw e;
    }
    this.audit.record({ actorId: id, actorRole: 'PLAYER', action: 'USER_REGISTERED', targetType: 'user', targetId: id, ip, details: { state: st, scRestrictedState: restrictedState } });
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

  login({ email, password }, ip = null) {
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
    return { user: this.publicUser(user), canClaimDaily: this.canClaimDaily(user.id), ...this.createSession(user.id, ip, user.role !== 'PLAYER') };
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
    return { id: u.id, email: u.email, name: u.name, role: u.role, state: u.state, kycStatus: u.kyc_status, status: u.status };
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
