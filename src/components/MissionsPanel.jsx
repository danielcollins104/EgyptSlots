import React, { useState } from 'react';
import { MISSIONS_CONFIG } from '../retention/missions.js';

const GOLD = '#ffd24a';
const EMERALD = '#10b981';
const CYAN = '#38bdf8';
const AMETHYST = '#c084fc';
const PANEL_BG = 'rgba(12, 8, 26, 0.97)';

const BADGE_COLORS = {
  BRONZE: { bg: 'rgba(217, 119, 6, 0.22)', border: '#f59e0b', text: '#fcd34d' },
  GOLD:   { bg: 'rgba(250, 204, 21, 0.24)', border: '#fde047', text: '#fef08a' },
  APEX:   { bg: 'rgba(192, 132, 252, 0.25)', border: '#c084fc', text: '#f5d0fe' },
};

const AURA_LABELS = {
  sovereign_obsidian: 'Obsidian Sovereign Aura',
  pharaoh_solar_crown: 'Solar Crown Aura',
  celestial_eclipse: 'Celestial Eclipse Aura',
};

/**
 * MissionsPanel — 4-Tab Royal Trials, Weekly Grand Decrees & Pharaoh's Royal Pass Hub.
 * Touch-ergonomic (48px+ targets), responsive on Desktop, iOS & Android.
 */
export default function MissionsPanel({ api, vipProg = null, initialTab = 'daily', onClose = null }) {
  const [tab, setTab] = useState(initialTab || 'daily'); // 'daily' | 'story' | 'weekly' | 'pass' | 'dynasty'
  if (!api) return null;
  const {
    view,
    claim,
    claimTrio,
    claimWeekly,
    claimStoryStep,
    claimPassTier,
    upgradeRoyalPass,
    buyAnkhShield,
    unlockCosmetic,
    claimOverflowChest,
    claiming,
    statusMessage,
    comebackDue,
    dismissComeback,
  } = api;

  const royalPass = view.royalPass || {
    seasonName: "PHARAOH'S AWAKENING",
    passXp: 0,
    currentTier: 0,
    maxTier: 10,
    nextTierXp: 100,
    isPremium: false,
    premiumCostGc: 15000,
    ankhShields: 2,
    ankhShieldCostGc: 2500,
    maxAnkhShields: 10,
    tiers: [],
  };

  const dailyReadyCount =
    (view.list || []).filter((m) => m.claimable || (m.complete && !m.claimed)).length + (view.trioReady ? 1 : 0);
  const storyReadyCount = (view.story || []).reduce(
    (sum, q) => sum + (q.steps || []).filter((s) => s.claimable).length,
    0
  );
  const weeklyReadyCount = (view.weekly || []).filter((w) => w.claimable).length;
  const passReadyCount =
    (royalPass.tiers || []).reduce(
      (sum, t) => sum + (t.freeClaimable ? 1 : 0) + (t.premiumClaimable ? 1 : 0),
      0
    ) + Number(royalPass.overflowClaimable || 0);

  const rewardPills = (r) => {
    if (!r) return null;
    const parts = [];
    if (r.gc > 0) parts.push(`+${r.gc.toLocaleString()} GC`);
    if (r.sc > 0) parts.push(`+$${r.sc.toFixed(2)} SC`);
    if (r.shards > 0) parts.push(`+${r.shards} Shards`);
    if (r.passXp > 0) parts.push(`+${r.passXp} XP`);
    if (r.shields > 0) parts.push(`+${r.shields} 🛡️`);
    if (r.aura) parts.push(`✨ ${AURA_LABELS[r.aura] || r.aura}`);
    return parts.join(' • ');
  };

  const renderDailyTab = () => (
    <div>
      {(view.list || []).map((m) => {
        const activeTierId = m.activeTierId || m.id;
        const activeTarget = m.target || 1;
        const pct = Math.min(100, Math.round(((m.progress || 0) / activeTarget) * 100));
        const badgeStyle = BADGE_COLORS[m.badge] || BADGE_COLORS.BRONZE;
        const activeReward = m.activeReward || m.reward;
        const canClaim = Boolean(m.claimable || (m.complete && !m.claimed));

        return (
          <div
            key={m.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '10px 12px',
              border: `1px solid ${m.claimed ? EMERALD : canClaim ? GOLD : 'rgba(255,210,74,0.32)'}`,
              borderRadius: 12,
              marginBottom: 9,
              background: m.claimed
                ? 'rgba(16,185,129,0.10)'
                : canClaim
                ? 'rgba(255,210,74,0.09)'
                : 'rgba(255,255,255,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 900,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: badgeStyle.bg,
                    border: `1px solid ${badgeStyle.border}`,
                    color: badgeStyle.text,
                    letterSpacing: 0.6,
                  }}
                >
                  TIER {m.tier || 1}/{m.maxTier || 3} • {m.badge || 'BRONZE'}
                </span>
                <span style={{ color: GOLD, fontWeight: 800, fontSize: 13 }}>
                  {m.activeTitle || m.title}
                </span>
                {m.claimed && <span style={{ color: EMERALD, fontSize: 11, fontWeight: 800 }}>✓ ALL TIERS CLEARED</span>}
              </div>

              {/* 3-Tier Chain Pips */}
              {Array.isArray(m.tiers) && (
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {m.tiers.map((t) => (
                    <span
                      key={t.id}
                      title={`${t.title} (${t.progress}/${t.target})`}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        fontSize: 10,
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: t.claimed ? EMERALD : t.complete ? GOLD : 'rgba(255,255,255,0.08)',
                        color: t.claimed || t.complete ? '#090714' : '#9a8fb8',
                        border: `1px solid ${t.claimed ? EMERALD : t.complete ? GOLD : 'rgba(255,255,255,0.18)'}`,
                      }}
                    >
                      {t.claimed ? '✓' : t.tier}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div style={{ color: '#d5cbb6', fontSize: 11.5 }}>{m.activeDesc || m.desc}</div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <div style={{ height: 7, borderRadius: 4, background: 'rgba(255,255,255,0.09)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${pct}%`,
                      height: '100%',
                      borderRadius: 4,
                      background: m.complete ? `linear-gradient(90deg, ${EMERALD}, #34d399)` : `linear-gradient(90deg, #f59e0b, ${GOLD})`,
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
                <div style={{ color: '#bfb5d6', fontSize: 10.5, marginTop: 4 }}>
                  <strong style={{ color: '#fff' }}>{m.progress}/{activeTarget}</strong> • {rewardPills(activeReward)}
                </div>
              </div>

              {canClaim && (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => claim(activeTierId)}
                  style={{
                    minHeight: 44,
                    minWidth: 78,
                    background: 'linear-gradient(180deg, #ffe08a, #d4a017)',
                    color: '#231a05',
                    border: 'none',
                    borderRadius: 9,
                    padding: '8px 14px',
                    fontWeight: 900,
                    fontSize: 12,
                    cursor: 'pointer',
                    letterSpacing: 0.6,
                    flexShrink: 0,
                  }}
                >
                  CLAIM
                </button>
              )}
            </div>
          </div>
        );
      })}

      {view.trioReady && (
        <button
          type="button"
          disabled={claiming}
          onClick={claimTrio}
          style={{
            width: '100%',
            minHeight: 48,
            marginTop: 4,
            padding: '10px 12px',
            borderRadius: 11,
            border: 'none',
            background: 'linear-gradient(180deg, #34d399, #059669)',
            color: '#022c22',
            fontWeight: 900,
            fontSize: 12.5,
            letterSpacing: 0.4,
            cursor: 'pointer',
          }}
        >
          👑 CLAIM TRIUMVIRATE BONUS: {rewardPills(view.trioReward || MISSIONS_CONFIG.trioReward)}
        </button>
      )}
      {view.trioClaimed && (
        <div style={{ color: EMERALD, textAlign: 'center', fontSize: 12, fontWeight: 700, marginTop: 6 }}>
          👑 TIER I TRIUMVIRATE CLAIMED — PUSH TIER II &amp; III FOR APEX PASS XP &amp; ANKH SHIELDS!
        </div>
      )}
    </div>
  );

  const renderStoryTab = () => (
    <div>
      <div style={{ color: '#c4b5fd', fontSize: 11.5, marginBottom: 10, lineHeight: 1.4 }}>
        Persistent multi-day campaigns. Complete each Trial&apos;s 3 steps <strong>in exact order</strong> to earn massive Royal Pass XP, Shards, and Ankh Shields.
      </div>
      {(view.story || []).map((q) => (
        <div
          key={q.id}
          style={{
            border: `1px solid ${q.allCompleted ? EMERALD : 'rgba(192,132,252,0.4)'}`,
            borderRadius: 12,
            padding: '10px 12px',
            marginBottom: 10,
            background: q.allCompleted ? 'rgba(16,185,129,0.09)' : 'rgba(124,58,237,0.08)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div>
              <div style={{ color: GOLD, fontWeight: 900, fontSize: 13 }}>⚔️ {q.title}</div>
              <div style={{ color: '#b8aed0', fontSize: 10.5 }}>{q.subtitle}</div>
            </div>
            <span style={{ color: q.allCompleted ? EMERALD : AMETHYST, fontWeight: 800, fontSize: 11 }}>
              {q.completedCount}/{q.steps.length} STEPS
            </span>
          </div>

          {q.steps.map((s) => {
            const pct = Math.min(100, Math.round((s.progress / s.target) * 100));
            return (
              <div
                key={s.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: 9,
                  marginTop: 6,
                  opacity: s.unlocked ? 1 : 0.55,
                  background: s.claimed
                    ? 'rgba(16,185,129,0.12)'
                    : s.claimable
                    ? 'rgba(255,210,74,0.12)'
                    : 'rgba(0,0,0,0.28)',
                  border: `1px solid ${s.claimed ? EMERALD : s.claimable ? GOLD : 'rgba(255,255,255,0.10)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: s.claimed ? EMERALD : '#fff3c4' }}>
                    {s.claimed ? '✓' : s.unlocked ? `STEP ${s.step}:` : `🔒 STEP ${s.step}:`} {s.title}
                  </div>
                  <div style={{ fontSize: 11, color: '#c9bfa8', margin: '2px 0 4px' }}>{s.desc}</div>
                  {s.unlocked && !s.claimed && (
                    <div style={{ height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.1)', overflow: 'hidden', marginBottom: 3 }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: s.complete ? EMERALD : CYAN }} />
                    </div>
                  )}
                  <div style={{ fontSize: 10.5, color: '#bfb5d6' }}>
                    {s.unlocked ? `${s.progress}/${s.target} • ` : ''}{rewardPills(s.reward)}
                  </div>
                </div>
                {s.claimable && (
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={() => claimStoryStep(s.id)}
                    style={{
                      minHeight: 44,
                      background: 'linear-gradient(180deg, #ffe08a, #d4a017)',
                      color: '#231a05',
                      border: 'none',
                      borderRadius: 8,
                      padding: '8px 12px',
                      fontWeight: 900,
                      fontSize: 11.5,
                      cursor: 'pointer',
                    }}
                  >
                    CLAIM
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  const renderWeeklyTab = () => (
    <div>
      <div style={{ color: '#fde68a', fontSize: 11.5, marginBottom: 10 }}>
        7-Day Hardcore Grand Decrees ({view.weekKey || 'THIS WEEK'}). Built for sustained mastery &amp; massive Royal Pass leaps.
      </div>
      {(view.weekly || []).map((w) => {
        const pct = Math.min(100, Math.round((w.progress / w.target) * 100));
        return (
          <div
            key={w.id}
            style={{
              padding: '11px 12px',
              borderRadius: 12,
              marginBottom: 9,
              border: `1px solid ${w.claimed ? EMERALD : w.claimable ? GOLD : 'rgba(56,189,248,0.38)'}`,
              background: w.claimed ? 'rgba(16,185,129,0.1)' : 'rgba(14,165,233,0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ color: GOLD, fontWeight: 900, fontSize: 13 }}>
                🏆 {w.title} {w.claimed && <span style={{ color: EMERALD }}>✓ CLAIMED</span>}
              </div>
              <div style={{ color: '#d5cbb6', fontSize: 11.5, margin: '2px 0 6px' }}>{w.desc}</div>
              <div style={{ height: 7, borderRadius: 4, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, height: '100%', background: w.complete ? EMERALD : CYAN, transition: 'width 0.35s ease' }} />
              </div>
              <div style={{ color: '#cbd5e1', fontSize: 10.5, marginTop: 4 }}>
                <strong>{w.progress}/{w.target}</strong> • {rewardPills(w.reward)}
              </div>
            </div>
            {w.claimable && (
              <button
                type="button"
                disabled={claiming}
                onClick={() => claimWeekly(w.id)}
                style={{
                  minHeight: 46,
                  background: 'linear-gradient(180deg, #38bdf8, #0284c7)',
                  color: '#031525',
                  border: 'none',
                  borderRadius: 9,
                  padding: '8px 14px',
                  fontWeight: 900,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                CLAIM
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderRoyalPassTab = () => {
    const xpPct = Math.min(100, Math.round((royalPass.passXp / Math.max(1, royalPass.nextTierXp)) * 100));
    return (
      <div>
        {/* Season Banner + Ankh Shield Vault */}
        <div
          style={{
            padding: '11px 12px',
            borderRadius: 12,
            marginBottom: 10,
            background: 'linear-gradient(135deg, rgba(245,158,11,0.20), rgba(124,58,237,0.22))',
            border: `1px solid ${royalPass.isPremium ? GOLD : 'rgba(255,210,74,0.45)'}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <div style={{ color: GOLD, fontWeight: 900, fontSize: 13 }}>👑 {royalPass.seasonName}</div>
              <div style={{ color: '#e2d9f3', fontSize: 11 }}>
                Tier {royalPass.currentTier}/{royalPass.maxTier} • <strong>{royalPass.passXp}</strong> / {royalPass.nextTierXp} Pass XP
              </div>
            </div>
            <div
              style={{
                padding: '5px 10px',
                borderRadius: 9,
                background: 'rgba(0,0,0,0.45)',
                border: '1px solid rgba(56,189,248,0.5)',
                textAlign: 'center',
              }}
            >
              <div style={{ color: CYAN, fontWeight: 900, fontSize: 13 }}>🛡️ {royalPass.ankhShields}/{royalPass.maxAnkhShields}</div>
              <div style={{ color: '#94a3b8', fontSize: 9.5 }}>ANKH SHIELDS</div>
            </div>
          </div>

          <div style={{ height: 7, borderRadius: 4, background: 'rgba(0,0,0,0.45)', overflow: 'hidden', margin: '8px 0' }}>
            <div style={{ width: `${xpPct}%`, height: '100%', background: 'linear-gradient(90deg, #f59e0b, #fde047, #c084fc)' }} />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!royalPass.isPremium ? (
              <button
                type="button"
                disabled={claiming}
                onClick={upgradeRoyalPass}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(180deg, #fde047, #d97706)',
                  color: '#231a05',
                  fontWeight: 900,
                  fontSize: 12,
                  cursor: 'pointer',
                  padding: '8px 10px',
                }}
              >
                👑 UNLOCK ROYAL PASS ({royalPass.premiumCostGc.toLocaleString()} GC)
                <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.9 }}>+2 🛡️ +100 XP + Exclusive Auras (GC Only)</div>
              </button>
            ) : (
              <div
                style={{
                  flex: 1,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 10,
                  background: 'rgba(16,185,129,0.16)',
                  border: `1px solid ${EMERALD}`,
                  color: EMERALD,
                  fontWeight: 900,
                  fontSize: 12,
                }}
              >
                ✓ ROYAL PASS PREMIUM ACTIVE
              </div>
            )}

            <button
              type="button"
              disabled={claiming || royalPass.ankhShields >= royalPass.maxAnkhShields}
              onClick={buyAnkhShield}
              style={{
                minHeight: 46,
                borderRadius: 10,
                border: '1px solid rgba(56,189,248,0.55)',
                background: 'rgba(14,165,233,0.18)',
                color: '#e0f2fe',
                fontWeight: 800,
                fontSize: 11.5,
                cursor: 'pointer',
                padding: '6px 12px',
              }}
            >
              🛡️ +1 SHIELD
              <div style={{ fontSize: 10, color: '#7dd3fc' }}>{royalPass.ankhShieldCostGc.toLocaleString()} GC</div>
            </button>
          </div>
        </div>

        {/* Repeatable Seasonal Overflow Chests (After Tier 15) */}
        {(royalPass.currentTier >= royalPass.maxTier || (royalPass.overflowClaimable || 0) > 0) && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 11,
              marginBottom: 10,
              background: 'linear-gradient(135deg, rgba(16,185,129,0.16), rgba(251,191,36,0.14))',
              border: `1px solid ${(royalPass.overflowClaimable || 0) > 0 ? GOLD : EMERALD}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div>
              <div style={{ color: GOLD, fontWeight: 900, fontSize: 12 }}>
                🎁 SEASONAL OVERFLOW CHESTS ({royalPass.overflowClaimed || 0} Claimed)
              </div>
              <div style={{ color: '#cbd5e1', fontSize: 10.5, marginTop: 2 }}>
                Every +{(royalPass.overflowXpStep || 2000).toLocaleString()} XP past Tier {royalPass.maxTier} earns{' '}
                <strong>+{(royalPass.overflowReward?.gc || 6000).toLocaleString()} GC</strong> &amp;{' '}
                <strong>+{royalPass.overflowReward?.shards || 45} Shards</strong>!
              </div>
            </div>
            {(royalPass.overflowClaimable || 0) > 0 && claimOverflowChest && (
              <button
                type="button"
                disabled={claiming}
                onClick={claimOverflowChest}
                style={{
                  minHeight: 42,
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: GOLD,
                  color: '#231a05',
                  fontWeight: 900,
                  fontSize: 11,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                CLAIM ({royalPass.overflowClaimable})
              </button>
            )}
          </div>
        )}

        {/* 15-Tier Free + Premium Track */}
        {(royalPass.tiers || []).map((t) => (
          <div
            key={t.tier}
            style={{
              display: 'grid',
              gridTemplateColumns: '48px 1fr 1fr',
              gap: 6,
              alignItems: 'center',
              padding: '7px 8px',
              marginBottom: 6,
              borderRadius: 10,
              border: `1px solid ${t.unlocked ? 'rgba(255,210,74,0.42)' : 'rgba(255,255,255,0.1)'}`,
              background: t.unlocked ? 'rgba(255,210,74,0.06)' : 'rgba(255,255,255,0.02)',
              opacity: t.unlocked ? 1 : 0.65,
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: t.unlocked ? GOLD : '#94a3b8', fontWeight: 900, fontSize: 13 }}>T{t.tier}</div>
              <div style={{ color: '#94a3b8', fontSize: 9.5 }}>{t.xpRequired} XP</div>
            </div>

            {/* Free Track Cell */}
            <div
              style={{
                padding: '6px 8px',
                borderRadius: 8,
                background: t.freeClaimed ? 'rgba(16,185,129,0.12)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${t.freeClaimable ? EMERALD : 'rgba(255,255,255,0.1)'}`,
              }}
            >
              <div style={{ fontSize: 9.5, color: '#94a3b8', fontWeight: 700 }}>FREE TRACK</div>
              <div style={{ fontSize: 10.5, color: '#f8fafc', margin: '2px 0' }}>{rewardPills(t.free)}</div>
              {t.freeClaimable ? (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => claimPassTier(t.tier, 'free')}
                  style={{
                    width: '100%',
                    minHeight: 34,
                    background: EMERALD,
                    color: '#022c22',
                    border: 'none',
                    borderRadius: 6,
                    fontWeight: 900,
                    fontSize: 10.5,
                    cursor: 'pointer',
                  }}
                >
                  CLAIM FREE
                </button>
              ) : t.freeClaimed ? (
                <div style={{ fontSize: 10, color: EMERALD, fontWeight: 800 }}>✓ CLAIMED</div>
              ) : null}
            </div>

            {/* Royal Premium Track Cell */}
            <div
              style={{
                padding: '6px 8px',
                borderRadius: 8,
                background: t.premiumClaimed
                  ? 'rgba(16,185,129,0.12)'
                  : royalPass.isPremium
                  ? 'rgba(245,158,11,0.12)'
                  : 'rgba(124,58,237,0.08)',
                border: `1px solid ${t.premiumClaimable ? GOLD : 'rgba(255,210,74,0.22)'}`,
              }}
            >
              <div style={{ fontSize: 9.5, color: GOLD, fontWeight: 800 }}>
                {royalPass.isPremium ? '👑 ROYAL' : '🔒 ROYAL'}
              </div>
              <div style={{ fontSize: 10.5, color: '#fef08a', margin: '2px 0' }}>{rewardPills(t.premium)}</div>
              {t.premiumClaimable ? (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => claimPassTier(t.tier, 'premium')}
                  style={{
                    width: '100%',
                    minHeight: 34,
                    background: GOLD,
                    color: '#231a05',
                    border: 'none',
                    borderRadius: 6,
                    fontWeight: 900,
                    fontSize: 10.5,
                    cursor: 'pointer',
                  }}
                >
                  CLAIM ROYAL
                </button>
              ) : t.premiumClaimed ? (
                <div style={{ fontSize: 10, color: EMERALD, fontWeight: 800 }}>✓ CLAIMED</div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderDynastyTab = () => {
    const dynasty = view.dynasty || { currentTier: null, tiers: [], cosmetics: [], relicPrestigeRank: 0 };
    const curLevel = Number(vipProg?.level || dynasty.currentTier?.minLevel || 1);
    const curTier =
      (dynasty.tiers || []).slice().reverse().find((t) => curLevel >= t.minLevel) ||
      dynasty.currentTier ||
      { tier: 1, name: 'BRONZE INITIATE', dailyGcMultiplier: 1.0, passXpBonusPct: 0, safetyNetBoostGc: 500, relicForgeCost: 100 };

    return (
      <div>
        {/* Active Dynasty Tier Summary */}
        <div
          style={{
            padding: '11px 12px',
            borderRadius: 12,
            marginBottom: 10,
            background: 'linear-gradient(135deg, rgba(251,191,36,0.16), rgba(16,185,129,0.14))',
            border: `1px solid ${curTier.accent || GOLD}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <div style={{ color: curTier.accent || GOLD, fontWeight: 900, fontSize: 13 }}>
                {curTier.badgeIcon || '👑'} TIER {curTier.tier} • {curTier.name} (LV.{curLevel})
              </div>
              <div style={{ color: '#e2d9f3', fontSize: 10.5, marginTop: 2 }}>
                Daily Claim: <strong>{curTier.dailyGcMultiplier}× GC</strong> • Pass XP: <strong>+{curTier.passXpBonusPct}%</strong> • Safety Net: <strong>+{curTier.safetyNetBoostGc} GC</strong> • Forge: <strong>{curTier.relicForgeCost} Shards</strong>
              </div>
            </div>
            {dynasty.relicPrestigeRank > 0 && (
              <span style={{ color: GOLD, fontWeight: 900, fontSize: 12 }}>★{dynasty.relicPrestigeRank}</span>
            )}
          </div>
          {vipProg && (
            <div style={{ marginTop: 7 }}>
              <div style={{ height: 6, borderRadius: 4, background: 'rgba(0,0,0,0.45)', overflow: 'hidden' }}>
                <div style={{ width: `${vipProg.progressPct || 0}%`, height: '100%', background: curTier.accent || GOLD }} />
              </div>
              <div style={{ color: '#bfb5d6', fontSize: 10, marginTop: 3 }}>
                {Number(vipProg.xp || 0).toLocaleString()} XP • {vipProg.progressPct || 0}% to Lv.{curLevel + 1}
                {vipProg.nextTierName ? ` • Next Tier: ${vipProg.nextTierName} (Lv.${vipProg.nextTierMinLevel})` : ' • MAX DYNASTY TIER'}
              </div>
            </div>
          )}
        </div>

        {/* Optional Royal Cosmetic Boutique (GC-Only, Zero Pay-to-Win) */}
        <div style={{ color: GOLD, fontWeight: 900, fontSize: 12, marginBottom: 6, letterSpacing: 0.5 }}>
          ✨ ROYAL COSMETIC BOUTIQUE (GC ONLY • PURE PRESTIGE)
        </div>
        {(dynasty.cosmetics || []).map((c) => {
          const unlockedByTier = curTier.tier >= c.minDynastyTier;
          return (
            <div
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 10,
                marginBottom: 6,
                background: c.owned ? 'rgba(16,185,129,0.10)' : 'rgba(255,255,255,0.03)',
                border: `1px solid ${c.owned ? EMERALD : unlockedByTier ? 'rgba(255,210,74,0.35)' : 'rgba(255,255,255,0.10)'}`,
                opacity: c.owned || unlockedByTier ? 1 : 0.65,
              }}
            >
              <div style={{ flex: 1 }}>
                <div style={{ color: c.owned ? EMERALD : '#fff3c4', fontWeight: 800, fontSize: 12 }}>
                  {c.icon} {c.name} <span style={{ fontSize: 10, color: '#94a3b8' }}>• Tier {c.minDynastyTier}+</span>
                </div>
                <div style={{ color: '#c9bfa8', fontSize: 10.5 }}>{c.desc}</div>
              </div>
              {c.owned ? (
                <span style={{ color: EMERALD, fontWeight: 900, fontSize: 11 }}>✓ OWNED</span>
              ) : (
                <button
                  type="button"
                  disabled={claiming || !unlockedByTier || !unlockCosmetic}
                  onClick={() => unlockCosmetic?.(c.id)}
                  style={{
                    minHeight: 38,
                    padding: '6px 10px',
                    borderRadius: 8,
                    border: 'none',
                    background: unlockedByTier ? 'linear-gradient(180deg, #ffe08a, #d4a017)' : 'rgba(255,255,255,0.08)',
                    color: unlockedByTier ? '#231a05' : '#94a3b8',
                    fontWeight: 900,
                    fontSize: 10.5,
                    cursor: unlockedByTier ? 'pointer' : 'not-allowed',
                    flexShrink: 0,
                  }}
                >
                  {unlockedByTier ? `${c.costGc.toLocaleString()} GC` : `🔒 T${c.minDynastyTier}`}
                </button>
              )}
            </div>
          );
        })}

        {/* 7-Tier Dynasty Roadmap */}
        <div style={{ color: CYAN, fontWeight: 900, fontSize: 12, margin: '10px 0 6px', letterSpacing: 0.5 }}>
          🏛️ 7-TIER DYNASTY PROGRESSION ROADMAP
        </div>
        {(dynasty.tiers || []).map((t) => {
          const reached = curLevel >= t.minLevel;
          return (
            <div
              key={t.id}
              style={{
                padding: '7px 10px',
                borderRadius: 9,
                marginBottom: 5,
                border: `1px solid ${reached ? t.accent : 'rgba(255,255,255,0.1)'}`,
                background: reached ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.22)',
                opacity: reached ? 1 : 0.72,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 800, color: t.accent }}>
                <span>{t.badgeIcon} T{t.tier} {t.name} (Lv.{t.minLevel}+)</span>
                <span>{t.dailyGcMultiplier}× Daily • +{t.passXpBonusPct}% XP</span>
              </div>
              <div style={{ color: '#cbd5e1', fontSize: 10, marginTop: 2 }}>
                Unlocks: {(t.unlockableFeatures || []).join(' • ')}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const tabBtn = (id, label, count) => {
    const active = tab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setTab(id)}
        style={{
          flex: 1,
          minHeight: 44,
          padding: '6px 6px',
          borderRadius: 9,
          border: `1px solid ${active ? GOLD : 'rgba(255,255,255,0.12)'}`,
          background: active ? 'linear-gradient(180deg, rgba(255,210,74,0.26), rgba(217,119,6,0.18))' : 'rgba(255,255,255,0.04)',
          color: active ? GOLD : '#cbd5e1',
          fontWeight: 900,
          fontSize: 11,
          cursor: 'pointer',
          position: 'relative',
          letterSpacing: 0.3,
        }}
      >
        {label}
        {count > 0 && (
          <span
            style={{
              marginLeft: 4,
              padding: '1px 5px',
              borderRadius: 999,
              background: EMERALD,
              color: '#022c22',
              fontSize: 10,
              fontWeight: 900,
            }}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      style={{
        background: PANEL_BG,
        border: '1px solid rgba(255,210,74,0.48)',
        borderRadius: 16,
        padding: '14px 14px 12px',
        maxWidth: 540,
        width: '100%',
        maxHeight: '86vh',
        display: 'flex',
        flexDirection: 'column',
        backdropFilter: 'blur(10px)',
        boxShadow: '0 24px 60px rgba(0,0,0,0.82), 0 0 32px rgba(255,210,74,0.22)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <div>
          <div style={{ color: GOLD, fontWeight: 900, fontSize: 15, letterSpacing: 1 }}>
            📜 DAILY ROYAL DECREES &amp; TRIALS
          </div>
          <div style={{ color: '#a79cc4', fontSize: 11, marginTop: 2 }}>
            🛡️ {royalPass.ankhShields} Shields • Pass Tier {royalPass.currentTier}/{royalPass.maxTier} • SC cap left: ${(view.scRemainingToday || 0).toFixed(2)}
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Daily Missions"
            style={{
              background: 'rgba(255,255,255,0.08)',
              color: '#e8ddc4',
              border: '1px solid rgba(255,210,74,0.35)',
              borderRadius: 10,
              width: 44,
              height: 44,
              fontWeight: 800,
              fontSize: 16,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        )}
      </div>

      {/* Navigation Tabs */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 10 }}>
        {tabBtn('daily', '📜 DAILY', dailyReadyCount)}
        {tabBtn('story', '⚔️ TRIALS', storyReadyCount)}
        {tabBtn('weekly', '🏆 WEEKLY', weeklyReadyCount)}
        {tabBtn('pass', '👑 PASS', passReadyCount)}
        {tabBtn('dynasty', '💎 DYNASTY', 0)}
      </div>

      {comebackDue && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            marginBottom: 10,
            borderRadius: 10,
            background: 'linear-gradient(135deg, rgba(255,210,74,0.18), rgba(16,185,129,0.14))',
            border: '1px solid rgba(255,210,74,0.55)',
          }}
        >
          <div style={{ color: '#fff3c4', fontSize: 11, lineHeight: 1.35 }}>
            <strong style={{ color: GOLD }}>👑 WELCOME BACK, PHARAOH!</strong> Escalating 3-Tier Decrees, Story Trials &amp; Royal Pass await!
          </div>
          {dismissComeback && (
            <button
              type="button"
              onClick={dismissComeback}
              style={{
                background: 'rgba(0,0,0,0.35)',
                color: GOLD,
                border: '1px solid rgba(255,210,74,0.4)',
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              OK
            </button>
          )}
        </div>
      )}

      {statusMessage && (
        <div
          style={{
            padding: '7px 10px',
            marginBottom: 8,
            borderRadius: 9,
            background: 'rgba(56,189,248,0.14)',
            border: '1px solid rgba(56,189,248,0.45)',
            color: '#e0f2fe',
            fontSize: 11.5,
            fontWeight: 700,
          }}
        >
          {statusMessage}
        </div>
      )}

      {/* Scrollable Tab Content */}
      <div style={{ overflowY: 'auto', paddingRight: 2, flex: 1 }}>
        {tab === 'daily' && renderDailyTab()}
        {tab === 'story' && renderStoryTab()}
        {tab === 'weekly' && renderWeeklyTab()}
        {tab === 'pass' && renderRoyalPassTab()}
        {tab === 'dynasty' && renderDynastyTab()}
      </div>
    </div>
  );
}
