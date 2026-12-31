import React, { useState, useEffect } from 'react';
import { X, Trophy, Grid, Layers, ShieldCheck, RefreshCw, CheckCircle2, Crown } from 'lucide-react';
import { SYMBOLS, PAYLINES, CASINO_BRAND, THEME_COPY, getSymbols } from '../config/slotConfig';
import { JACKPOT_TIERS, analyzeJackpotConfig, formatJackpotUnits } from '../config/jackpotConfig';
import { api } from '../services/cashierApi';
import PsdGoldNumber from './PsdGoldNumber';
import NeonKeyedImage from './NeonKeyedImage';
import DcLogoPlaque from './DcLogoPlaque';

const CLIENT_SEED_KEY = 'dc_client_seed_v1';
function loadClientSeed() {
  try {
    const v = sessionStorage.getItem(CLIENT_SEED_KEY);
    if (v && /^[A-Za-z0-9_-]{1,64}$/.test(v)) return v;
    const fresh = 'pharaoh_' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem(CLIENT_SEED_KEY, fresh);
    return fresh;
  } catch {
    return 'pharaoh_seed';
  }
}

const VALID_PAYTABLE_TABS = new Set(['symbols', 'paylines', 'psd', 'jackpots', 'fairness']);
function normalizePaytableTab(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (VALID_PAYTABLE_TABS.has(t)) return t;
  // 'bonuses' guide is featured at the top of the 'symbols' tab
  return 'symbols';
}

export default function PaytableModal({
  isOpen,
  onClose,
  level = 1,
  currencyMode = 'GC',
  currentBet = 375,
  livePools = null,
  initialTab = 'symbols',
}) {
  const [tab, setTab] = useState(() => normalizePaytableTab(initialTab));
  const [jackpotHistory, setJackpotHistory] = useState({ announcements: [], myWins: [] });
  const [pfState, setPfState] = useState({
    serverSeedHash: 'Sign in to view your committed server seed SHA-256 hash',
    clientSeed: loadClientSeed(),
    nonce: 0,
    epoch: 1,
    previousServerSeed: null,
    previousServerSeedHash: null,
  });
  const [clientSeedInput, setClientSeedInput] = useState(() => loadClientSeed());
  const [spinReceipts, setSpinReceipts] = useState([]);
  const [verifiedMap, setVerifiedMap] = useState({});
  const [seedFeedback, setSeedFeedback] = useState('');
  const activeSymbols = getSymbols(currencyMode);

  useEffect(() => {
    if (!isOpen) return;
    setTab(normalizePaytableTab(initialTab));
    const cSeed = loadClientSeed();
    setClientSeedInput(cSeed);
    setSeedFeedback('');
    setVerifiedMap({});
    let alive = true;
    api.jackpotHistory(15)
      .then((res) => {
        if (!alive) return;
        setJackpotHistory({
          announcements: Array.isArray(res?.announcements) ? res.announcements : [],
          myWins: Array.isArray(res?.myWins) ? res.myWins : [],
        });
      })
      .catch(() => {});
    if (!api.hasSession()) {
      setPfState({
        serverSeedHash: 'Sign in to view your server seed SHA-256 commitment',
        clientSeed: cSeed,
        nonce: 0,
        epoch: 1,
        previousServerSeed: null,
        previousServerSeedHash: null,
      });
      setSpinReceipts([]);
      return () => { alive = false; };
    }
    Promise.all([api.seed(), api.spinHistory()])
      .then(([seedRes, histRes]) => {
        if (!alive) return;
        const c = seedRes?.commitment || {};
        setPfState((prev) => ({
          ...prev,
          serverSeedHash: c.serverSeedHash || prev.serverSeedHash,
          nonce: Math.max(0, (c.nextNonce || 1) - 1),
          epoch: c.epoch || 1,
          clientSeed: cSeed,
        }));
        setSpinReceipts(
          (histRes?.spins || []).map((s) => ({
            id: s.spinId,
            nonce: s.nonce,
            epoch: s.epoch,
            currencyMode: s.currency,
            betAmount: s.bet,
            winAmount: s.win,
            stops: s.stops || [],
            clientSeed: s.clientSeed,
            serverSeedHash: s.serverSeedHash,
          }))
        );
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleSaveClientSeed = () => {
    const clean = String(clientSeedInput || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'pharaoh_seed';
    try { sessionStorage.setItem(CLIENT_SEED_KEY, clean); } catch {}
    setClientSeedInput(clean);
    setPfState((prev) => ({ ...prev, clientSeed: clean }));
    setSeedFeedback('Client seed saved! All subsequent server spins will include your custom client seed.');
  };

  const handleRotateServerSeed = async () => {
    if (!api.hasSession()) {
      setSeedFeedback('Sign in first to rotate and reveal your committed server seed.');
      return;
    }
    try {
      const rot = await api.rotateSeed();
      setPfState((prev) => ({
        ...prev,
        serverSeedHash: rot.next?.serverSeedHash || prev.serverSeedHash,
        epoch: rot.next?.epoch || prev.epoch + 1,
        nonce: 0,
        previousServerSeed: rot.revealed?.serverSeed || null,
        previousServerSeedHash: rot.revealed?.serverSeedHash || null,
      }));
      setSeedFeedback(
        `Server seed rotated! Previous Server Seed revealed (${String(rot?.revealed?.serverSeed || '').slice(0, 16)}…) matching SHA-256 commitment ${String(rot?.revealed?.serverSeedHash || '').slice(0, 16)}…`
      );
    } catch (e) {
      setSeedFeedback(e?.message || 'Unable to rotate server seed.');
    }
  };

  const handleVerifyReceipt = async (receipt) => {
    if (!api.hasSession()) return;
    try {
      const res = await api.verifySpin(receipt.id);
      const v = res?.verification || {};
      setVerifiedMap((prev) => ({
        ...prev,
        [receipt.id]: {
          verified: Boolean(v.verifiable && v.valid),
          reason: v.reason || null,
          recomputedStops: v.recomputed?.stops || [],
          recordedStops: receipt.stops || [],
          computedHash: v.serverSeedHash || receipt.serverSeedHash,
        },
      }));
    } catch (e) {
      setVerifiedMap((prev) => ({
        ...prev,
        [receipt.id]: { verified: false, reason: e?.message || 'Verification failed.' },
      }));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="paytable-modal" onClick={(e) => e.stopPropagation()}>
        <div className="paytable-header">
          <div>
            <div className="paytable-casino-tag">
              {CASINO_BRAND.casinoFullTitle} • BY {String(CASINO_BRAND?.creatorName || 'DC Enterprises').toUpperCase()}
            </div>
            <h2 className="paytable-title">{THEME_COPY.paytableHeading}</h2>
          </div>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={22} />
          </button>
        </div>

        <div className="paytable-tabs">
          <button
            className={`paytable-tab ${tab === 'symbols' ? 'active' : ''}`}
            onClick={() => setTab('symbols')}
          >
            <Trophy size={16} /> Symbol Payouts (Level {level})
          </button>
          <button
            className={`paytable-tab ${tab === 'paylines' ? 'active' : ''}`}
            onClick={() => setTab('paylines')}
          >
            <Grid size={16} /> {CASINO_BRAND.baseLines} Laser Paylines
          </button>
          <button
            className={`paytable-tab ${tab === 'psd' ? 'active' : ''}`}
            onClick={() => setTab('psd')}
          >
            <Layers size={16} /> Theme &amp; Engine Assets
          </button>
          <button
            className={`paytable-tab ${tab === 'jackpots' ? 'active' : ''}`}
            onClick={() => setTab('jackpots')}
          >
            <Crown size={16} /> Jackpots &amp; Rules
          </button>
          <button
            className={`paytable-tab ${tab === 'fairness' ? 'active' : ''}`}
            onClick={() => setTab('fairness')}
          >
            <ShieldCheck size={16} /> RTP, Math &amp; Provably Fair
          </button>
        </div>

        <div className="paytable-body">
          {tab === 'symbols' && (
            <>
              <div
                style={{
                  marginBottom: 16,
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1px solid rgba(255, 215, 0, 0.42)',
                  background: 'rgba(20, 10, 42, 0.72)',
                }}
              >
                <h3 style={{ margin: '0 0 8px', color: '#ffd978', fontSize: '0.95rem', letterSpacing: '0.06em' }}>
                  ✨ HOW TO UNLOCK EVERY BONUS GAME
                </h3>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 8,
                    fontSize: '0.8rem',
                    color: '#efe4c8',
                    lineHeight: 1.45,
                  }}
                >
                  <div><strong style={{ color: '#ffd978' }}>🌟 Solar Free Spins:</strong> 3+ Bonus Scatters anywhere</div>
                  <div><strong style={{ color: '#f97316' }}>⚡ Wrath of the Gods:</strong> 3+ Bastet Lotus Relics on a winning spin</div>
                  <div><strong style={{ color: '#a855f7' }}>💎 3D Royal Vault:</strong> 3+ Anubis Scepter Relics on a winning spin</div>
                  <div><strong style={{ color: '#38bdf8' }}>🎡 3D Fortune Wheel:</strong> 3+ Royal Wilds on a winning spin</div>
                  <div><strong style={{ color: '#10b981' }}>🪙 Hold &amp; Win Respins:</strong> 4+ Scarab or Collar payline match</div>
                  <div><strong style={{ color: '#f43f5e' }}>☀️ Ascension of Ra:</strong> 4+ Eye of Horus or Ankh payline match</div>
                  <div><strong style={{ color: '#fde047' }}>👑 Guardian Apex Choice:</strong> Charge both Anubis &amp; Bastet to 4/4</div>
                  <div><strong style={{ color: '#fbbf24' }}>🏛️ 4-Chamber Portal Tour:</strong> Fill the 36/36 Collector Meter</div>
                </div>
              </div>
              <div className="paytable-symbols-grid">
              {activeSymbols.map((sym) => (
                <div key={sym.id} className={`paytable-card tier-${sym.tier}`}>
                  <div className="paytable-symbol-preview">
                    {sym.is3DRoyal ? (
                      <div
                        style={{
                          width: 72,
                          height: 72,
                          borderRadius: 14,
                          border: '3px solid #f59e0b',
                          background: `radial-gradient(circle at 40% 35%, ${sym.tileBgStart}, ${sym.tileBgEnd})`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow:
                            'inset 0 0 10px rgba(0,0,0,0.8), 0 6px 14px rgba(0,0,0,0.7)',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "'Cinzel Decorative', 'Amarante', serif",
                            fontSize: '3.1rem',
                            fontWeight: 900,
                            color: sym.gemPrimary,
                            WebkitTextStroke: '2.5px #fde047',
                            transform: `rotate(${sym.tiltDeg}deg) scale(1.18)`,
                            textShadow: '3px 6px 8px rgba(0,0,0,0.9)',
                          }}
                        >
                          {sym.letter}
                        </span>
                      </div>
                    ) : sym.isGeneratedNeon ? (
                      <NeonKeyedImage
                        src={sym.image}
                        alt={sym.name}
                        className="paytable-sym-img"
                        threshold={28}
                        feather={40}
                      />
                    ) : (
                      <img
                        src={sym.image}
                        alt={sym.name}
                        className="paytable-sym-img"
                        style={sym.neonFilter ? { filter: sym.neonFilter } : undefined}
                      />
                    )}
                  </div>
                  <div className="paytable-symbol-info">
                    <div className="paytable-sym-name" style={{ color: sym.accentColor }}>
                      {sym.name}
                    </div>
                    <p className="paytable-sym-desc">{sym.description}</p>
                    <div className="paytable-Multipliers">
                      <div>
                        <span>5×</span>
                        <strong>{sym.payouts[5] * level} Coins</strong>
                      </div>
                      <div>
                        <span>4×</span>
                        <strong>{sym.payouts[4] * level} Coins</strong>
                      </div>
                      <div>
                        <span>3×</span>
                        <strong>{sym.payouts[3] * level} Coins</strong>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            </>
          )}

          {tab === 'paylines' && (
            <div className="paylines-grid">
              {PAYLINES.map((line) => (
                <div key={line.id} className="payline-card">
                  <div className="payline-card-head">
                    <span
                      className="payline-badge"
                      style={{ backgroundColor: line.color }}
                    >
                      Line #{line.id}
                    </span>
                    <span className="payline-name">{line.name}</span>
                  </div>
                  <div className="payline-mini-grid">
                    {[0, 1, 2].map((r) =>
                      [0, 1, 2, 3, 4].map((c) => {
                        const active = line.rows[c] === r;
                        return (
                          <div
                            key={`${r}-${c}`}
                            className={`payline-cell ${active ? 'active' : ''}`}
                            style={
                              active
                                ? {
                                    backgroundColor: line.color,
                                    boxShadow: `0 0 10px ${line.color}`,
                                  }
                                : undefined
                            }
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'psd' && (
            <div className="psd-showcase-section">
              <p className="psd-showcase-intro">{THEME_COPY.paytableAssetIntro}</p>
              <div className="psd-sample-row">
                <div className="psd-sample-box">
                  <h4>{CASINO_BRAND.casinoName} Crest Logo</h4>
                  <DcLogoPlaque className="paytable-dc-logo-preview" />
                </div>
                <div className="psd-sample-box">
                  <h4>3D Engraved Gold Numbers</h4>
                  <div className="neon-psd-digits">
                    <PsdGoldNumber value="0123456789.," height={48} gap={0} />
                  </div>
                </div>
                <div className="psd-sample-box">
                  <h4>Bottom Cabinet Controls</h4>
                  <div className="psd-controls-mini neon-ui-filter">
                    <img src="/assets/psd/btn_autoplay.png" alt="Autoplay" height={44} />
                    <img src="/assets/psd/btn_spin_base.png" alt="Spin" height={58} />
                    <img src="/assets/psd/btn_max_bet.png" alt="Max Bet" height={44} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'jackpots' && (() => {
            const betUnits = currencyMode === 'SC' ? Math.max(25, Math.round((Number(currentBet) || 3.75) * 100)) : Math.max(25, Math.round(Number(currentBet) || 375));
            const summary = analyzeJackpotConfig(JACKPOT_TIERS, { currency: currencyMode, betUnits });
            const liveById = new Map(Array.isArray(livePools) ? livePools.map((p) => [p.id, p]) : []);
            return (
              <div className="pf-fairness-section">
                <div className="pf-math-disclosure-card">
                  <div className="pf-section-head">
                    <h3>👑 Official 4-Tier Jackpot Rules &amp; Live Probabilities</h3>
                    <span className="pf-audit-badge">4.00% Jackpot RTP • Memoryless RNG</span>
                  </div>
                  <p className="pf-section-desc">
                    Every valid spin ({currencyMode === 'SC' ? '$0.25 SC+' : '25 GC+'}) qualifies for all 4 jackpot tiers via an independent, provably-fair <strong>HMAC-SHA256</strong> draw (cursor <code>9001</code>). <strong>MINI (20×)</strong> and <strong>MINOR (50×)</strong> are fixed bet-multiplier jackpots. <strong>MAJOR</strong> and <strong>GRAND</strong> are live server-authoritative progressive pools funded by <strong>0.40%</strong> and <strong>0.45%</strong> of every qualifying spin, with odds scaling strictly proportionally to your wager so theoretical RTP (<strong>4.00%</strong>) is identical at every bet level.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 12 }}>
                    {summary.tiers.map((t) => {
                      const live = liveById.get(t.id);
                      const liveText = t.type === 'fixed'
                        ? formatJackpotUnits(t.seedUnits, currencyMode)
                        : live?.currentUnits != null
                          ? formatJackpotUnits(live.currentUnits, currencyMode)
                          : formatJackpotUnits(t.seedUnits, currencyMode);
                      const tierMeta = JACKPOT_TIERS.find((x) => x.id === t.id);
                      return (
                        <div
                          key={t.id}
                          style={{
                            padding: '12px 14px',
                            borderRadius: 12,
                            border: `1px solid ${tierMeta?.color || '#fbbf24'}66`,
                            background: 'rgba(15, 23, 42, 0.78)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <strong style={{ color: tierMeta?.color || '#fbbf24', fontSize: '0.95rem' }}>{t.label}</strong>
                            <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: 6, background: 'rgba(255,255,255,0.08)', color: '#e2e8f0' }}>
                              {t.type === 'progressive' ? `PROG +${(t.contributionRate * 100).toFixed(2)}%` : 'FIXED MULT'}
                            </span>
                          </div>
                          <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', marginBottom: 6 }}>{liveText}</div>
                          <div style={{ fontSize: '0.76rem', color: '#cbd5e1', lineHeight: 1.5 }}>
                            <div>Odds at Current Bet: <strong>1 in {Math.round(t.expectedSpins).toLocaleString()}</strong> ({(t.probabilityPerSpin * 100).toFixed(5)}%)</div>
                            <div>Seed / Expected Payout: <strong>{formatJackpotUnits(t.seedUnits, currencyMode)}</strong> / <strong>{formatJackpotUnits(t.expectedPayoutUnits, currencyMode)}</strong></div>
                            <div>RTP Contribution: <strong>{(t.totalRtp * 100).toFixed(2)}%</strong>{t.capUnits && t.type === 'progressive' ? ` • Cap: ${formatJackpotUnits(t.capUnits, currencyMode)}` : ''}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ marginTop: 14, overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem', color: '#e2e8f0' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid rgba(255,215,0,0.28)', color: '#fde047', textAlign: 'right' }}>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>Tier (at Current Bet)</th>
                          <th style={{ padding: '6px 8px' }}>100 Spins</th>
                          <th style={{ padding: '6px 8px' }}>500 Spins</th>
                          <th style={{ padding: '6px 8px' }}>1,000 Spins</th>
                          <th style={{ padding: '6px 8px' }}>5,000 Spins</th>
                          <th style={{ padding: '6px 8px' }}>10,000 Spins</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.tiers.map((t) => (
                          <tr key={`hz-${t.id}`} style={{ borderBottom: '1px solid rgba(148,163,184,0.14)', textAlign: 'right' }}>
                            <td style={{ textAlign: 'left', padding: '6px 8px', fontWeight: 700 }}>{t.name}</td>
                            {[100, 500, 1000, 5000, 10000].map((n) => (
                              <td key={n} style={{ padding: '6px 8px', fontVariantNumeric: 'tabular-nums' }}>
                                {((t.hitProbabilities?.[n] || 0) * 100).toFixed(2)}%
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="pf-section-desc" style={{ marginTop: 12, fontSize: '0.78rem', opacity: 0.9 }}>
                    <strong>Expected vs. Guaranteed Frequency Disclosure:</strong> Each spin is statistically independent and memoryless. Past spins never change future odds, and no jackpot ever becomes &ldquo;due.&rdquo; Even after playing the expected number of spins (<em>1/p</em>), the probability of having hit at least once is approximately <strong>63.2%</strong> — never 100%. Progressive cap overflows route 100% into the tier&apos;s player overflow reservoir and roll forward on top of the fresh house-funded seed on the next hit.
                  </p>
                </div>

                {jackpotHistory.myWins.length > 0 && (
                  <div className="pf-verifier-card">
                    <div className="pf-section-head">
                      <h3>🧾 My Verified Jackpot Prize Confirmations</h3>
                      <span className="pf-audit-badge">{jackpotHistory.myWins.length} Personal Receipts</span>
                    </div>
                    <div className="pf-receipts-list">
                      {jackpotHistory.myWins.slice(0, 15).map((w) => (
                        <div key={`my-${w.id}`} className="pf-receipt-item">
                          <div className="pf-receipt-main">
                            <div>
                              <strong>{w.tierLabel} ({String(w.type || '').toUpperCase()})</strong>
                              <div className="pf-receipt-meta">
                                Confirmation: <code>{w.confirmationCode}</code> • Spin: <code>{w.spinId}</code> • Epoch #{w.epoch} / Nonce #{w.nonce}
                              </div>
                              <div className="pf-receipt-meta">
                                Bet: {w.currency === 'SC' ? `$${Number(w.bet).toFixed(2)} SC` : `${Math.round(w.bet).toLocaleString()} GC`}
                                {w.type === 'progressive' && (
                                  <>
                                    {' '}• Seed: {w.currency === 'SC' ? `$${Number(w.seedAmount).toFixed(2)}` : `${Math.round(w.seedAmount).toLocaleString()} GC`} + Progressive: {w.currency === 'SC' ? `$${Number(w.progressiveAmount).toFixed(2)}` : `${Math.round(w.progressiveAmount).toLocaleString()} GC`}
                                  </>
                                )}
                                {' '}• {new Date(w.createdAt).toLocaleString()}
                              </div>
                            </div>
                            <div className="pf-receipt-actions">
                              <span className="pf-receipt-win">
                                {w.currency === 'SC' ? `$${Number(w.payout).toFixed(2)} SC` : `${Math.round(w.payout).toLocaleString()} GC`}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pf-verifier-card">
                  <div className="pf-section-head">
                    <h3>🏆 Recent Verified Jackpot Winners</h3>
                    <span className="pf-audit-badge">{jackpotHistory.announcements.length} Verified Awards</span>
                  </div>
                  {jackpotHistory.announcements.length === 0 ? (
                    <p className="pf-section-desc">
                      No jackpots have been struck yet on this server instance. Every verified jackpot award publishes a privacy-masked announcement and immutable confirmation receipt (<code>JP-XXXX-XXXX</code>) here.
                    </p>
                  ) : (
                    <div className="pf-receipts-list">
                      {jackpotHistory.announcements.slice(0, 10).map((w) => (
                        <div key={w.id} className="pf-receipt-item">
                          <div className="pf-receipt-main">
                            <div>
                              <strong>{w.tierLabel} ({w.type.toUpperCase()})</strong> — {w.winnerAlias}
                              <div className="pf-receipt-meta">
                                Receipt: <code>{w.confirmationCode}</code> • {new Date(w.createdAt).toLocaleString()}
                              </div>
                            </div>
                            <div className="pf-receipt-actions">
                              <span className="pf-receipt-win">
                                {w.currency === 'SC' ? `$${Number(w.payout).toFixed(2)} SC` : `${Math.round(w.payout).toLocaleString()} GC`}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {tab === 'fairness' && (
            <div className="pf-fairness-section">
              {/* 1. Certified Mathematical & RTP Disclosure */}
              <div className="pf-math-disclosure-card">
                <div className="pf-section-head">
                  <h3>📊 Certified Slot Mathematics &amp; RTP Disclosure</h3>
                  <span className="pf-audit-badge">10M-Spin Monte Carlo Verified</span>
                </div>
                <p className="pf-section-desc">
                  All outcomes on <strong>{CASINO_BRAND.gameTitle}</strong> are governed by physical 108-stop weighted virtual reel strips (5×3 grid, up to 15 paylines) using cryptographic <strong>HMAC-SHA256</strong> entropy. Gold Coins (GC) and Sweeps Coins (SC) use the exact same mathematical reel weights.
                </p>
                <div className="pf-math-metrics-grid">
                  <div className="pf-math-metric-box">
                    <span>Realized Theoretical RTP</span>
                    <strong>84.00%</strong>
                    <small>Base + Cascades + Bonuses + 4.0% Jackpots</small>
                  </div>
                  <div className="pf-math-metric-box">
                    <span>Overall Hit Frequency</span>
                    <strong>23.0%</strong>
                    <small>~1 in 4.3 Spins Wins Net-Positive</small>
                  </div>
                  <div className="pf-math-metric-box">
                    <span>Volatility Index</span>
                    <strong>Medium</strong>
                    <small>Balanced Session &amp; Bonus Pacing</small>
                  </div>
                  <div className="pf-math-metric-box">
                    <span>Combined Bonus Trigger</span>
                    <strong>~1 in 34</strong>
                    <small>8 Distinct Interactive Bonus Games</small>
                  </div>
                  <div className="pf-math-metric-box">
                    <span>SC Rollover Requirement</span>
                    <strong>1× Playthrough</strong>
                    <small>1 SC = $1.00 USD (+5% Gift Card)</small>
                  </div>
                  <div className="pf-math-metric-box">
                    <span>Ethical Win Classification</span>
                    <strong>Non-Deceptive LDW</strong>
                    <small>Sub-bet returns muted &amp; labeled</small>
                  </div>
                </div>
              </div>

              {/* 2. Provably Fair Seed Commitment & Client Seed Customization */}
              <div className="pf-seed-manager-card">
                <div className="pf-section-head">
                  <h3>🔐 Provably Fair Cryptographic Commitment (HMAC-SHA256)</h3>
                  <span className="pf-audit-badge">Nonce #{pfState.nonce}</span>
                </div>
                <p className="pf-section-desc">
                  Before every spin, the server commits to a SHA-256 hash of the active <strong>Server Seed</strong>. Combined with your customizable <strong>Client Seed</strong> and incrementing <strong>Nonce</strong>, each reel stop is deterministically derived via <code>HMAC_SHA256(serverSeed, &quot;clientSeed:nonce:reelIndex&quot;)</code>.
                </p>

                {seedFeedback && (
                  <div className="pf-feedback-banner">
                    <CheckCircle2 size={16} />
                    <span>{seedFeedback}</span>
                  </div>
                )}

                <div className="pf-seed-fields-grid">
                  <div className="pf-seed-field">
                    <label>Active Server Seed SHA-256 Commitment Hash</label>
                    <input type="text" readOnly value={pfState.serverSeedHash} className="pf-seed-input readonly" />
                  </div>
                  <div className="pf-seed-field">
                    <label>Your Custom Client Seed (Editable Anytime)</label>
                    <div className="pf-seed-input-row">
                      <input
                        type="text"
                        value={clientSeedInput}
                        onChange={(e) => setClientSeedInput(e.target.value)}
                        className="pf-seed-input"
                        placeholder="Enter custom client seed..."
                      />
                      <button type="button" className="pf-action-btn" onClick={handleSaveClientSeed}>
                        Save Seed
                      </button>
                      <button type="button" className="pf-action-btn secondary" onClick={handleRotateServerSeed}>
                        <RefreshCw size={14} /> Rotate &amp; Reveal Seed
                      </button>
                    </div>
                  </div>
                </div>

                {pfState.previousServerSeed && (
                  <div className="pf-revealed-seed-box">
                    <div>
                      <strong>Previously Revealed Server Seed (Unblinded):</strong>{' '}
                      <code>{pfState.previousServerSeed}</code>
                    </div>
                    <div>
                      <strong>Matching SHA-256 Commitment Hash:</strong>{' '}
                      <code>{pfState.previousServerSeedHash}</code>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Interactive Spin Outcome Verifier */}
              <div className="pf-verifier-card">
                <div className="pf-section-head">
                  <h3>✅ Interactive Spin Outcome Verifier</h3>
                  <span className="pf-audit-badge">{spinReceipts.length} Recorded Spins</span>
                </div>
                {spinReceipts.length === 0 ? (
                  <p className="pf-section-desc">
                    Spin the reels once to generate your first signed cryptographic receipt, then click <strong>Verify HMAC-SHA256</strong> here to independently recompute the 5 physical reel stops.
                  </p>
                ) : (
                  <div className="pf-receipts-list">
                    {spinReceipts.slice(0, 10).map((r) => {
                      const vResult = verifiedMap[r.id];
                      return (
                        <div key={r.id} className="pf-receipt-item">
                          <div className="pf-receipt-main">
                            <div>
                              <strong>
                                Spin #{r.nonce} ({r.currencyMode === 'SC' ? `$${Number(r.betAmount).toFixed(2)} SC` : `${Number(r.betAmount).toLocaleString()} GC`})
                              </strong>
                              <div className="pf-receipt-meta">
                                Stops: <code>[{(r.stops || []).join(', ')}]</code> • Client Seed: <code>{r.clientSeed}</code> • Commit:{' '}
                                <code>{String(r.serverSeedHash || '').slice(0, 14)}…</code>
                              </div>
                            </div>
                            <div className="pf-receipt-actions">
                              <span className="pf-receipt-win">
                                {r.winAmount > 0
                                  ? r.currencyMode === 'SC'
                                    ? `+$${Number(r.winAmount).toFixed(2)} SC`
                                    : `+${Number(r.winAmount).toLocaleString()} GC`
                                  : '0 Win'}
                              </span>
                              <button
                                type="button"
                                className="pf-verify-btn"
                                onClick={() => handleVerifyReceipt(r)}
                              >
                                Verify HMAC-SHA256
                              </button>
                            </div>
                          </div>
                          {vResult && (
                            <div className={`pf-verify-result ${vResult.verified ? 'valid' : 'invalid'}`}>
                              <div>
                                <strong>
                                  {vResult.verified
                                    ? '✅ 100% CRYPTOGRAPHIC MATCH VERIFIED'
                                    : vResult.reason || '⚠️ Verification Mismatch'}
                                </strong>
                              </div>
                              <div>
                                Recomputed Reel Stops: <code>[{vResult.recomputedStops?.join(', ')}]</code> === Recorded Stops:{' '}
                                <code>[{vResult.recordedStops?.join(', ')}]</code>
                              </div>
                              <div>
                                SHA-256(ServerSeed): <code>{vResult.computedHash}</code>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
