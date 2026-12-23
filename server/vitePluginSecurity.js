import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiRouter } from './apiRouter.js';
import { createFinance } from './finance/index.js';

function loadEnvFiles() {
  const out = {};
  for (const filename of ['.env', '.env.local']) {
    try {
      const envPath = path.resolve(process.cwd(), filename);
      if (!fs.existsSync(envPath)) continue;
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const idx = line.indexOf('=');
        if (idx > 0) {
          const key = line.slice(0, idx).trim();
          let val = line.slice(idx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (key === 'NODE_ENV') continue;
          out[key] = val;
          if (!process.env[key] || filename === '.env.local') {
            process.env[key] = val;
          }
        }
      }
    } catch {
      // ignore missing/unreadable env file
    }
  }
  return out;
}

/**
 * Vite Dev Server Middleware Plugin
 * Directly mounts the DC Enterprises Server-Authoritative Security Engine into Vite
 */
export function securityApiPlugin() {
  const fileEnv = loadEnvFiles();
  let router = null; // created lazily and ONLY for the dev server (never during `vite build`)

  return {
    name: 'security-api-plugin',
    configureServer(server) {
      // Dev API: local SQLite file, sweepstakes & SC play enabled by default (override via .env / .env.local).
      const finance = createFinance({
        env: {
          DC_STORE_MODE: fileEnv.DC_STORE_MODE || process.env.DC_STORE_MODE || 'sweepstakes',
          DC_SC_PLAY_ENABLED: fileEnv.DC_SC_PLAY_ENABLED || process.env.DC_SC_PLAY_ENABLED || 'true',
          ...process.env,
          ...fileEnv,
          NODE_ENV: 'development',
        },
        dbFile: './data/dev.db',
      });
      router = new ApiRouter({ finance });
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || '';
        if (url.startsWith('/api/')) {
          const urlObj = new URL(url, 'http://localhost');
          const pathname = urlObj.pathname;

          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              // DEV-ONLY visual bonus round inspector endpoint (never exists in production builds or worker.js)
              if (req.method === 'POST' && pathname === '/api/dev/preview-bonus') {
                const payload = body ? JSON.parse(body) : {};
                let token = null;
                let user = null;
                const authHdr = String(req.headers.authorization || '');
                if (authHdr.toLowerCase().startsWith('bearer ')) {
                  const bearer = authHdr.slice(7).trim();
                  try {
                    const authed = finance.accounts.authenticate(bearer);
                    user = authed.user;
                    token = bearer;
                  } catch {
                    // Fall through to dev preview account
                  }
                }
                if (!user) {
                  const devEmail = 'dev-inspector@oopsiwon.local';
                  const devPass = 'DevInspector!2026#Preview';
                  let loginRes;
                  try {
                    loginRes = finance.accounts.login({ email: devEmail, password: devPass }, req.socket.remoteAddress);
                  } catch {
                    loginRes = finance.accounts.register(
                      { email: devEmail, password: devPass, name: 'Bonus Inspector', dob: '1990-01-01', state: 'TX' },
                      req.socket.remoteAddress
                    );
                  }
                  user = loginRes.user;
                  token = loginRes.token;
                }

                const requested = String(payload.type || 'free_spins').toLowerCase();
                const currency = payload.currency === 'SC' ? 'SC' : 'GC';
                const lines = Number(payload.lines || 15);
                const lineBet = Number(payload.lineBet || 1);
                const betUnits = Math.max(1, Math.round(Number(payload.bet || lines * lineBet)));
                const bId = `bon_dev_${crypto.randomBytes(6).toString('hex')}`;
                const spinId = `spin_dev_${crypto.randomBytes(6).toString('hex')}`;
                const now = new Date().toISOString();

                const MAP = {
                  free_spins: { dbType: 'free_spins', cfg: { initialSpins: 8, startingMultiplier: 2, triggerReason: 'DEV PREVIEW • CELESTIAL FREE SPINS' } },
                  blacklight_turbo: { dbType: 'free_spins', cfg: { initialSpins: 5, startingMultiplier: 3, directMode: 'blacklight_turbo', triggerReason: 'DEV PREVIEW • UV BLACKLIGHT TURBO' } },
                  celestial_overload: { dbType: 'guardian_climax', cfg: { directMode: 'celestial_overload', triggerReason: 'DEV PREVIEW • WRATH OF THE GODS' } },
                  guardian_climax: { dbType: 'guardian_climax', cfg: { initialSpins: 8, blacklightSpins: 10, triggerReason: 'DEV PREVIEW • GUARDIAN CLIMAX HUB' } },
                  vault: { dbType: 'bonus_chamber', cfg: { defaultGame: 'vault', initialPicks: 3, wheelSpins: 1, flightsCount: 1, startingMultiplier: 1, triggerReason: 'DEV PREVIEW • PHARAOH VAULT' } },
                  wheel: { dbType: 'bonus_chamber', cfg: { defaultGame: 'wheel', initialPicks: 3, wheelSpins: 2, flightsCount: 1, startingMultiplier: 1, triggerReason: 'DEV PREVIEW • SOLAR CHAKRA WHEEL' } },
                  holdspin: { dbType: 'bonus_chamber', cfg: { defaultGame: 'holdspin', initialPicks: 3, wheelSpins: 1, flightsCount: 1, startingMultiplier: 1, triggerReason: 'DEV PREVIEW • SCARAB HOLD & SPIN' } },
                  ascension: { dbType: 'bonus_chamber', cfg: { defaultGame: 'ascension', initialPicks: 3, wheelSpins: 1, flightsCount: 2, startingMultiplier: 1, triggerReason: 'DEV PREVIEW • TEMPLE OF ASCENSION' } },
                  doors: { dbType: 'bonus_chamber', cfg: { defaultGame: 'doors', initialPicks: 3, wheelSpins: 2, flightsCount: 2, startingMultiplier: 1, triggerReason: 'DEV PREVIEW • DOORS OF ETERNITY' } },
                };
                const spec = MAP[requested] || MAP.free_spins;
                finance.db.run(
                  `INSERT INTO bonus_sessions (id,user_id,spin_id,currency,type,lines,line_bet,bet_units,status,payout_units,config_json,created_at)
                   VALUES (?,?,?,?,?,?,?,?,'open',0,?,?)`,
                  bId, user.id, spinId, currency, spec.dbType, lines, String(lineBet), betUnits, JSON.stringify(spec.cfg), now
                );
                const balance = finance.accounts.balance(user.id);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(
                  JSON.stringify({
                    success: true,
                    token,
                    user,
                    balance,
                    bonusSession: {
                      sessionId: bId,
                      type: requested,
                      dbType: spec.dbType,
                      currency,
                      bet: betUnits,
                      lines,
                      lineBet,
                      ...spec.cfg,
                    },
                  })
                );
                return;
              }

              const response = await router.handleRequest(req.method, pathname + urlObj.search, req.headers, body, {}, { ip: req.socket.remoteAddress });
              res.statusCode = response.status;
              for (const [k, v] of Object.entries(response.headers)) {
                res.setHeader(k, v);
              }
              if (response.body !== null) {
                res.end(JSON.stringify(response.body));
              } else {
                res.end();
              }
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: err.message }));
            }
          });
        } else {
          next();
        }
      });
    },
  };
}
