import crypto from 'node:crypto';
import { AppError, bad, forbidden, nowIso } from './ledger.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = "EgyptSlots — Pharaoh's Chakra Dynasty";
const ALG_ES256 = -7;
const ALG_RS256 = -257;

function bytesToB64Url(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) {
    throw bad('INVALID_WEBAUTHN_ENCODING', 'Invalid Base64URL WebAuthn payload.');
  }
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256Bytes(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/**
 * Converts an ASN.1 DER ECDSA signature (as returned by WebAuthn ES256 authenticators)
 * into IEEE P1363 raw 64-byte (r || s) format expected by WebCrypto `crypto.subtle.verify`.
 */
function derToP1363(derBytes, coordLen = 32) {
  if (derBytes.length === coordLen * 2) return derBytes; // already raw P1363
  let offset = 0;
  if (derBytes[offset++] !== 0x30) throw bad('INVALID_SIGNATURE', 'Malformed ECDSA signature.');
  let seqLen = derBytes[offset++];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    offset += lenBytes;
  }
  if (derBytes[offset++] !== 0x02) throw bad('INVALID_SIGNATURE', 'Malformed ECDSA r.');
  const rLen = derBytes[offset++];
  const r = derBytes.slice(offset, offset + rLen);
  offset += rLen;
  if (derBytes[offset++] !== 0x02) throw bad('INVALID_SIGNATURE', 'Malformed ECDSA s.');
  const sLen = derBytes[offset++];
  const s = derBytes.slice(offset, offset + sLen);

  const out = new Uint8Array(coordLen * 2);
  const rTrim = r.length > coordLen ? r.slice(r.length - coordLen) : r;
  const sTrim = s.length > coordLen ? s.slice(s.length - coordLen) : s;
  out.set(rTrim, coordLen - rTrim.length);
  out.set(sTrim, coordLen * 2 - sTrim.length);
  return out;
}

async function importSpkiKey(spkiB64Url, alg) {
  const spki = b64UrlToBytes(spkiB64Url);
  if (alg === ALG_RS256) {
    return crypto.subtle.importKey(
      'spki',
      spki,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
  }
  return crypto.subtle.importKey(
    'spki',
    spki,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
}

function resolveRpId({ config, origin, host }) {
  if (config?.webauthn?.rpId) return String(config.webauthn.rpId).trim().toLowerCase();
  const candidates = [];
  if (origin) {
    try { candidates.push(new URL(origin).hostname); } catch {}
  }
  if (host) {
    candidates.push(String(host).split(':')[0]);
  }
  for (const h of candidates) {
    const clean = String(h || '').trim().toLowerCase();
    if (clean && /^[a-z0-9.-]+$/.test(clean)) return clean;
  }
  return config?.isProd ? 'oopsiwon.com' : 'localhost';
}

function originMatchesRpId(originStr, rpId) {
  if (!originStr) return false;
  try {
    const u = new URL(originStr);
    const host = u.hostname.toLowerCase();
    const isSecure = u.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1';
    if (!isSecure) return false;
    return host === rpId || host.endsWith(`.${rpId}`);
  } catch {
    return false;
  }
}

/**
 * Pure WebCrypto WebAuthn / Passkeys Service (Node 20+ and Cloudflare Workers/DO compatible).
 * Follows Modern Web Guidance standards:
 *   - Predefined `rpId` always included in both registration & authentication options
 *   - Discoverable login options omit non-empty `allowCredentials` (supports Immediate UI + Conditional UI)
 *   - Persists `expected_uv` & `conditional` flags server-side on every challenge
 *   - Relaxes UP check ONLY on server-flagged `conditional` creations (post-login promotion)
 *   - Returns HTTP 404 (`PASSKEY_NOT_FOUND`) when credential ID is unrecognized so the client
 *     can synchronize password managers via `PublicKeyCredential.signalUnknownCredential()`.
 */
export class PasskeyAuthService {
  constructor({ db, accounts, audit, config }) {
    Object.assign(this, { db, accounts, audit, config });
  }

  _randomChallenge() {
    return bytesToB64Url(crypto.randomBytes(32));
  }

  _pruneExpiredChallenges() {
    this.db.run('DELETE FROM webauthn_challenges WHERE expires_at <= ?', nowIso());
  }

  createLoginOptions({ origin = null, host = null } = {}) {
    const rpId = resolveRpId({ config: this.config, origin, host });
    const challenge = this._randomChallenge();
    const now = Date.now();
    const expectedUv = 'preferred';
    this.db.tx(() => {
      this._pruneExpiredChallenges();
      this.db.run(
        `INSERT INTO webauthn_challenges (challenge, user_id, purpose, rp_id, expected_uv, conditional, created_at, expires_at)
         VALUES (?,NULL,'login',?,?,0,?,?)`,
        challenge, rpId, expectedUv, new Date(now).toISOString(), new Date(now + CHALLENGE_TTL_MS).toISOString()
      );
    });
    return {
      challenge,
      rpId,
      timeout: 60000,
      userVerification: expectedUv,
    };
  }

  createRegisterOptions(user, { origin = null, host = null, conditional = false } = {}) {
    if (!user || user.role !== 'PLAYER') {
      throw forbidden('PLAYER_ONLY', 'Passkey registration is available for player accounts.');
    }
    const rpId = resolveRpId({ config: this.config, origin, host });
    const challenge = this._randomChallenge();
    const now = Date.now();
    const existing = this.db.all('SELECT credential_id, transports_json FROM user_passkeys WHERE user_id = ?', user.id);

    this.db.tx(() => {
      this._pruneExpiredChallenges();
      this.db.run(
        `INSERT INTO webauthn_challenges (challenge, user_id, purpose, rp_id, expected_uv, conditional, created_at, expires_at)
         VALUES (?,?,'register',?,'preferred',?,?,?)`,
        challenge,
        user.id,
        rpId,
        conditional ? 1 : 0,
        new Date(now).toISOString(),
        new Date(now + CHALLENGE_TTL_MS).toISOString()
      );
    });

    return {
      challenge,
      rp: { id: rpId, name: RP_NAME },
      user: {
        id: bytesToB64Url(new TextEncoder().encode(user.id)),
        name: user.email,
        displayName: user.name || user.email,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: ALG_ES256 },
        { type: 'public-key', alg: ALG_RS256 },
      ],
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'preferred',
      },
      excludeCredentials: existing.map((row) => ({
        id: row.credential_id,
        type: 'public-key',
        transports: JSON.parse(row.transports_json || '[]'),
      })),
    };
  }

  async verifyRegisterAttestation(user, payload = {}, { ip = null } = {}) {
    if (!user || user.role !== 'PLAYER') {
      throw forbidden('PLAYER_ONLY', 'Passkey registration is available for player accounts.');
    }
    const credId = String(payload?.id || '').trim();
    const resp = payload?.response;
    if (!credId || !resp?.clientDataJSON || !resp?.authenticatorData || !resp?.publicKey) {
      throw bad('INVALID_PASSKEY_PAYLOAD', 'Passkey registration payload is incomplete.');
    }

    const clientDataBytes = b64UrlToBytes(resp.clientDataJSON);
    let clientData;
    try {
      clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
    } catch {
      throw bad('INVALID_CLIENT_DATA', 'Malformed WebAuthn clientDataJSON.');
    }
    if (clientData.type !== 'webauthn.create' || typeof clientData.challenge !== 'string') {
      throw bad('INVALID_CLIENT_DATA', 'Unexpected WebAuthn ceremony type.');
    }

    const chRow = this.db.tx(() => {
      const row = this.db.get(
        `SELECT * FROM webauthn_challenges WHERE challenge = ? AND purpose = 'register' AND user_id = ?`,
        clientData.challenge,
        user.id
      );
      if (row) this.db.run('DELETE FROM webauthn_challenges WHERE challenge = ?', clientData.challenge);
      return row;
    });
    if (!chRow || chRow.expires_at <= nowIso()) {
      throw new AppError(401, 'PASSKEY_CHALLENGE_EXPIRED', 'Passkey registration expired. Please try again.');
    }
    if (!originMatchesRpId(clientData.origin, chRow.rp_id)) {
      throw new AppError(401, 'PASSKEY_ORIGIN_MISMATCH', 'Origin does not match relying party ID.');
    }

    const authData = b64UrlToBytes(resp.authenticatorData);
    if (authData.length < 37) throw bad('INVALID_AUTH_DATA', 'Authenticator data too short.');
    const expectedRpHash = await sha256Bytes(chRow.rp_id);
    if (!equalBytes(authData.slice(0, 32), expectedRpHash)) {
      throw new AppError(401, 'RP_ID_MISMATCH', 'Authenticator RP ID hash mismatch.');
    }
    const flags = authData[32];
    const up = Boolean(flags & 0x01);
    const isConditional = Boolean(chRow.conditional);
    // Strict UP check for explicit registrations; relaxed ONLY for server-flagged conditional-create
    if (!isConditional && !up) {
      throw new AppError(401, 'USER_PRESENCE_REQUIRED', 'User presence verification is required.');
    }

    const signCount =
      ((authData[33] << 24) | (authData[34] << 16) | (authData[35] << 8) | authData[36]) >>> 0;
    const alg = Number(resp.publicKeyAlgorithm) === ALG_RS256 ? ALG_RS256 : ALG_ES256;

    // Validate the SPKI public key actually imports into WebCrypto before storing
    try {
      await importSpkiKey(resp.publicKey, alg);
    } catch {
      throw bad('INVALID_PUBLIC_KEY', 'Unsupported or malformed passkey public key.');
    }

    const transports = Array.isArray(resp.transports)
      ? resp.transports.map((t) => String(t).slice(0, 32)).slice(0, 8)
      : [];
    const label = String(payload.label || (isConditional ? 'Synced Passkey' : 'Device Passkey')).trim().slice(0, 60) || 'Device Passkey';
    const now = nowIso();

    this.db.tx(() => {
      const existing = this.db.get('SELECT user_id FROM user_passkeys WHERE credential_id = ?', credId);
      if (existing && existing.user_id !== user.id) {
        throw new AppError(409, 'PASSKEY_ALREADY_BOUND', 'This passkey is already bound to another account.');
      }
      this.db.run(
        `INSERT INTO user_passkeys (credential_id, user_id, public_key_spki, alg, sign_count, transports_json, label, created_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(credential_id) DO UPDATE SET last_used_at = excluded.created_at`,
        credId, user.id, resp.publicKey, alg, signCount, JSON.stringify(transports), label, now
      );
      this.audit?.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'PASSKEY_REGISTERED',
        targetType: 'passkey',
        targetId: credId.slice(0, 32),
        ip,
        details: { alg, conditional: isConditional, label },
      });
    });

    return { registered: true, credentialId: credId, label, conditional: isConditional };
  }

  async verifyLoginAssertion(payload = {}, { ip = null } = {}) {
    const credId = String(payload?.id || '').trim();
    const resp = payload?.response;
    if (!credId || !resp?.clientDataJSON || !resp?.authenticatorData || !resp?.signature) {
      throw bad('INVALID_PASSKEY_PAYLOAD', 'Passkey assertion payload is incomplete.');
    }

    const clientDataBytes = b64UrlToBytes(resp.clientDataJSON);
    let clientData;
    try {
      clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
    } catch {
      throw bad('INVALID_CLIENT_DATA', 'Malformed WebAuthn clientDataJSON.');
    }
    if (clientData.type !== 'webauthn.get' || typeof clientData.challenge !== 'string') {
      throw bad('INVALID_CLIENT_DATA', 'Unexpected WebAuthn login ceremony type.');
    }

    const chRow = this.db.tx(() => {
      const row = this.db.get(
        `SELECT * FROM webauthn_challenges WHERE challenge = ? AND purpose = 'login'`,
        clientData.challenge
      );
      if (row) this.db.run('DELETE FROM webauthn_challenges WHERE challenge = ?', clientData.challenge);
      return row;
    });
    if (!chRow || chRow.expires_at <= nowIso()) {
      throw new AppError(401, 'PASSKEY_CHALLENGE_EXPIRED', 'Passkey sign-in expired. Please try again.');
    }
    if (!originMatchesRpId(clientData.origin, chRow.rp_id)) {
      throw new AppError(401, 'PASSKEY_ORIGIN_MISMATCH', 'Origin does not match relying party ID.');
    }

    // Explicit HTTP 404 when credential is unknown so the client can call signalUnknownCredential()
    const pkRow = this.db.get('SELECT * FROM user_passkeys WHERE credential_id = ?', credId);
    if (!pkRow) {
      throw new AppError(404, 'PASSKEY_NOT_FOUND', 'Passkey credential is not recognized. Please sign in with Google or email.');
    }

    const authData = b64UrlToBytes(resp.authenticatorData);
    if (authData.length < 37) throw bad('INVALID_AUTH_DATA', 'Authenticator data too short.');
    const expectedRpHash = await sha256Bytes(chRow.rp_id);
    if (!equalBytes(authData.slice(0, 32), expectedRpHash)) {
      throw new AppError(401, 'RP_ID_MISMATCH', 'Authenticator RP ID hash mismatch.');
    }

    const flags = authData[32];
    const up = Boolean(flags & 0x01);
    const uv = Boolean(flags & 0x04);
    if (!up) throw new AppError(401, 'USER_PRESENCE_REQUIRED', 'User presence check failed.');
    if (chRow.expected_uv === 'required' && !uv) {
      throw new AppError(401, 'USER_VERIFICATION_REQUIRED', 'Biometric or PIN verification is required.');
    }

    const clientDataHash = await sha256Bytes(clientDataBytes);
    const signedData = concatBytes(authData, clientDataHash);
    const rawSig = b64UrlToBytes(resp.signature);
    const cryptoKey = await importSpkiKey(pkRow.public_key_spki, pkRow.alg);

    const verified =
      pkRow.alg === ALG_RS256
        ? await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, cryptoKey, rawSig, signedData)
        : await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, derToP1363(rawSig, 32), signedData);

    if (!verified) {
      throw new AppError(401, 'INVALID_PASSKEY_SIGNATURE', 'Passkey signature verification failed.');
    }

    const newCount =
      ((authData[33] << 24) | (authData[34] << 16) | (authData[35] << 8) | authData[36]) >>> 0;
    if (pkRow.sign_count > 0 && newCount > 0 && newCount <= pkRow.sign_count) {
      throw new AppError(401, 'PASSKEY_CLONE_SUSPECTED', 'Passkey counter anomaly detected.');
    }

    const user = this.accounts.getUser(pkRow.user_id);
    if (!user || user.status === 'closed' || user.status === 'frozen') {
      throw forbidden('ACCOUNT_UNAVAILABLE', 'This account cannot sign in right now.');
    }
    if (user.role !== 'PLAYER') {
      throw forbidden('STAFF_PASSWORD_REQUIRED', 'Staff accounts must sign in with password.');
    }

    const now = nowIso();
    this.db.run(
      'UPDATE user_passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?',
      Math.max(pkRow.sign_count, newCount), now, credId
    );
    const { token, expiresAt } = this.accounts.issuePlayerSession(user, ip, 'passkey');
    return {
      token,
      expiresAt,
      user: this.accounts.publicUser(user),
      balance: this.accounts.balance(user.id),
      authMethod: 'passkey',
    };
  }

  listPasskeys(userId) {
    return this.db
      .all(
        'SELECT credential_id, label, alg, transports_json, created_at, last_used_at FROM user_passkeys WHERE user_id = ? ORDER BY created_at DESC',
        userId
      )
      .map((r) => ({
        credentialId: r.credential_id,
        label: r.label,
        alg: r.alg,
        transports: JSON.parse(r.transports_json || '[]'),
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
      }));
  }

  deletePasskey(user, credentialId) {
    const res = this.db.run(
      'DELETE FROM user_passkeys WHERE user_id = ? AND credential_id = ?',
      user.id,
      String(credentialId || '')
    );
    return { deleted: res.changes > 0 };
  }
}
