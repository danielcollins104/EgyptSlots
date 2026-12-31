import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Gift,
  Trophy,
  Gem,
  Calendar,
  Users,
  User,
  MessageSquareHeart,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  Send,
  Flag,
  Palette,
  Bell,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { audioManager } from '../audio/AudioManager';
import {
  ACHIEVEMENT_CATEGORIES,
  MONETIZATION_PILLARS,
  SAFE_COMMUNITY_CHEERS,
} from '../config/retentionEcosystemConfig';

const CSS = `
.dh-overlay{position:fixed;inset:0;z-index:9200;background:rgba(4,2,14,.88);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:max(10px,env(safe-area-inset-top)) 10px max(10px,env(safe-area-inset-bottom))}
.dh-panel{width:min(1060px,100%);max-height:92vh;background:linear-gradient(165deg,#130c28,#0a0618);color:#f3efe6;border:1px solid var(--cabinet-theme-border,rgba(255,210,74,.42));border-radius:18px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.75);font-family:system-ui,-apple-system,sans-serif}
.dh-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(255,210,74,.22);background:rgba(255,210,74,.05)}
.dh-title{margin:0;font-size:1.08rem;color:var(--cabinet-theme-accent,#ffd24a);letter-spacing:.03em;display:flex;align-items:center;gap:8px}
.dh-sub{font-size:.76rem;color:#c9bfd9;margin-top:2px}
.dh-close{min-width:48px;min-height:48px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.dh-tabs{display:flex;gap:6px;padding:10px 12px;overflow-x:auto;border-bottom:1px solid rgba(255,255,255,.1);scrollbar-width:thin}
.dh-tab{min-height:48px;padding:0 13px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#d7cee8;font-weight:700;font-size:.82rem;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex-shrink:0}
.dh-tab.on{background:linear-gradient(135deg,var(--cabinet-theme-accent,#ffd24a),#f59e0b);color:#1a1003;border-color:transparent}
.dh-body{padding:14px 16px;overflow-y:auto;flex:1}
.dh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
.dh-card{background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:13px;display:flex;flex-direction:column;gap:8px}
.dh-card.hi{border-color:var(--cabinet-theme-accent,#ffd24a);background:rgba(255,210,74,.07)}
.dh-card.done{border-color:#10b981;background:rgba(16,185,129,.08)}
.dh-btn{min-height:48px;padding:0 16px;border-radius:11px;border:none;background:linear-gradient(180deg,#ffe08a,#d4a017);color:#1c1202;font-weight:800;font-size:.84rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.dh-btn:disabled{opacity:.48;cursor:not-allowed}
.dh-btn.sec{background:rgba(255,255,255,.09);color:#f3efe6;border:1px solid rgba(255,255,255,.18)}
.dh-btn.em{background:linear-gradient(180deg,#34d399,#059669);color:#03261b}
.dh-btn.sm{min-height:44px;padding:0 12px;font-size:.78rem}
.dh-in{min-height:48px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.35);color:#fff;font-size:.88rem;width:100%;box-sizing:border-box}
.dh-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:.71rem;font-weight:800;background:rgba(255,255,255,.1);color:#e9e2f5}
.dh-pill.free{background:rgba(16,185,129,.22);color:#6ee7b7;border:1px solid rgba(16,185,129,.5)}
.dh-pill.gold{background:rgba(255,210,74,.2);color:#fde68a;border:1px solid rgba(255,210,74,.5)}
.dh-bar{height:8px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden}
.dh-bar>i{display:block;height:100%;background:linear-gradient(90deg,#f59e0b,var(--cabinet-theme-accent,#ffd24a));transition:width .25s ease}
.dh-banner{padding:10px 13px;border-radius:11px;margin-bottom:12px;font-size:.84rem;display:flex;justify-content:space-between;align-items:center;gap:10px}
.dh-banner.ok{background:rgba(16,185,129,.16);border:1px solid #10b981;color:#a7f3d0}
.dh-banner.err{background:rgba(239,68,68,.16);border:1px solid #f87171;color:#fecaca}
.dh-banner.info{background:rgba(56,189,248,.13);border:1px solid rgba(56,189,248,.45);color:#bae6fd}
.dh-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.dh-muted{color:#b8aed0;font-size:.79rem;line-height:1.4}
.dh-switch{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04);min-height:48px}
@media (prefers-reduced-motion: reduce){.dh-bar>i{transition:none}}
`;

const TABS = [
  { id: 'rewards', label: 'Rewards', icon: Gift },
  { id: 'achievements', label: 'Achievements', icon: Trophy },
  { id: 'collections', label: 'Relic Album', icon: Gem },
  { id: 'events', label: 'Events', icon: Calendar },
  { id: 'social', label: 'Social & Lounge', icon: Users },
  { id: 'profile', label: 'Profile & Themes', icon: User },
  { id: 'feedback', label: 'Feedback & Value', icon: MessageSquareHeart },
];

export default function DestinationHubModal({
  isOpen,
  initialTab = 'rewards',
  currentUser,
  onClose,
  onRequireAuth,
  onBalanceSync,
  onThemeApplied,
  onOpenOnboarding,
  onOpenResponsibleGaming,
}) {
  const [tab, setTab] = useState(initialTab || 'rewards');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  const [rewardsData, setRewardsData] = useState(null);
  const [achievementsData, setAchievementsData] = useState(null);
  const [achFilter, setAchFilter] = useState('all');
  const [collectionsData, setCollectionsData] = useState(null);
  const [eventsData, setEventsData] = useState([]);
  const [eventBoards, setEventBoards] = useState({});
  const [friendsData, setFriendsData] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loungeData, setLoungeData] = useState({ messages: [], safeCheers: SAFE_COMMUNITY_CHEERS });
  const [profileData, setProfileData] = useState(null);
  const [lifecycleData, setLifecycleData] = useState(null);

  // Interactive inputs
  const [promoCode, setPromoCode] = useState('');
  const [friendSearch, setFriendSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [giftTarget, setGiftTarget] = useState('');
  const [giftItem, setGiftItem] = useState('gift_golden_scarab_charm');
  const [giftNote, setGiftNote] = useState('');
  const [chatText, setChatText] = useState('');
  const [aliasInput, setAliasInput] = useState('');
  const [mottoInput, setMottoInput] = useState('');
  const [fbRating, setFbRating] = useState(5);
  const [fbCategory, setFbCategory] = useState('overall');
  const [fbComment, setFbComment] = useState('');

  useEffect(() => {
    if (isOpen && initialTab) setTab(initialTab);
  }, [isOpen, initialTab]);

  const flash = (type, text) => setBanner({ type, text });
  const errMsg = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

  const loadTab = useCallback(async (targetTab = tab) => {
    setLoading(true);
    try {
      const authed = Boolean(currentUser && api.hasSession());
      if (targetTab === 'rewards' && authed) {
        const [r, lc] = await Promise.all([api.getRewardCenter(), api.getLifecycle()]);
        setRewardsData(r.rewards);
        setLifecycleData(lc.lifecycle);
      } else if (targetTab === 'achievements' && authed) {
        setAchievementsData(await api.getAchievements());
      } else if (targetTab === 'collections' && authed) {
        const res = await api.getCollections();
        setCollectionsData(res.collections);
      } else if (targetTab === 'events') {
        const res = await api.getEvents();
        setEventsData(res.events || []);
      } else if (targetTab === 'social') {
        const [lb, msg] = await Promise.all([api.getCommunityLeaderboard(), api.getCommunityMessages()]);
        setLeaderboard(lb.standings || []);
        setLoungeData(msg);
        if (authed) {
          setFriendsData(await api.getFriends());
        }
      } else if (targetTab === 'profile' && authed) {
        const [p, lc] = await Promise.all([api.getProfile(), api.getLifecycle()]);
        setProfileData(p.profile);
        setAliasInput(p.profile?.displayAlias || '');
        setMottoInput(p.profile?.motto || '');
        setLifecycleData(lc.lifecycle);
        if (p.profile?.equippedThemePalette && onThemeApplied) {
          onThemeApplied(p.profile.equippedTheme, p.profile.equippedThemePalette);
        }
      } else if (targetTab === 'feedback' && authed) {
        const lc = await api.getLifecycle();
        setLifecycleData(lc.lifecycle);
      }
    } catch (e) {
      flash('err', errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [tab, currentUser, onThemeApplied]);

  useEffect(() => {
    if (!isOpen) return;
    setBanner(null);
    loadTab(tab);
  }, [isOpen, tab, currentUser, loadTab]);

  if (!isOpen) return null;

  const authed = Boolean(currentUser && api.hasSession());

  const runAction = async (fn, okText, playSuccess = true) => {
    if (!authed) {
      onRequireAuth?.('header_click');
      return;
    }
    setBusy(true);
    try {
      const res = await fn();
      if (res?.balance && onBalanceSync) onBalanceSync(res.balance);
      if (playSuccess) audioManager.sfx?.play?.('uiClick');
      flash('ok', okText);
      await loadTab(tab);
      return res;
    } catch (e) {
      flash('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadBoard = async (eventId) => {
    try {
      const res = await api.getEventLeaderboard(eventId);
      setEventBoards((prev) => ({ ...prev, [eventId]: res.standings || [] }));
    } catch (e) {
      flash('err', errMsg(e));
    }
  };

  const renderAuthGate = (featureLabel) => (
    <div className="dh-card hi" style={{ maxWidth: 520, margin: '20px auto', textAlign: 'center', alignItems: 'center' }}>
      <Sparkles size={28} color="#ffd24a" />
      <h3 style={{ margin: 0 }}>Sign In to Sync {featureLabel}</h3>
      <p className="dh-muted">
        Create a free account in seconds to save your levels, achievements, Relic Album, events, and friends across mobile and desktop — zero purchase ever required.
      </p>
      <button type="button" className="dh-btn" onClick={() => onRequireAuth?.('header_click')}>
        Sign In / Create Free Account
      </button>
    </div>
  );

  return (
    <div className="dh-overlay" role="dialog" aria-modal="true" aria-label="Rolling with the Dough Retention Hub" onClick={onClose}>
      <style>{CSS}</style>
      <div className="dh-panel" onClick={(e) => e.stopPropagation()}>
        <div className="dh-head">
          <div>
            <h2 className="dh-title">
              <Sparkles size={18} />
              ROLLING WITH THE DOUGH • PLAYER HUB
            </h2>
            <div className="dh-sub">
              {lifecycleData?.stageMeta
                ? `${lifecycleData.stageMeta.badge} ${lifecycleData.stageMeta.label} • ${lifecycleData.activeDaysCount} lifetime active day${lifecycleData.activeDaysCount === 1 ? '' : 's'}`
                : 'Progression, Centralized Rewards, Collections, Live Events & Community'}
            </div>
          </div>
          <div className="dh-row">
            {onOpenOnboarding && (
              <button type="button" className="dh-btn sec sm" onClick={() => { onClose(); onOpenOnboarding(); }}>
                🧭 Quick Tour
              </button>
            )}
            <button type="button" className="dh-close" aria-label="Close Player Hub" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="dh-tabs" role="tablist">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`dh-tab ${tab === t.id ? 'on' : ''}`}
                onClick={() => {
                  audioManager.sfx?.play?.('uiClick');
                  setBanner(null);
                  setTab(t.id);
                }}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="dh-body">
          {banner && (
            <div className={`dh-banner ${banner.type}`} role="status">
              <span>{banner.text}</span>
              <button type="button" className="dh-btn sec sm" onClick={() => setBanner(null)}>Dismiss</button>
            </div>
          )}

          {loading && <p className="dh-muted">Loading server-verified data...</p>}

          {/* 1. CENTRALIZED REWARDS */}
          {!loading && tab === 'rewards' && (!authed ? renderAuthGate('Rewards') : rewardsData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {lifecycleData?.stageMeta && (
                <div className="dh-banner info">
                  <div>
                    <strong>{lifecycleData.stageMeta.badge} {lifecycleData.stageMeta.label}:</strong>{' '}
                    {lifecycleData.stageMeta.summary}
                  </div>
                </div>
              )}

              <div className="dh-grid">
                {/* Daily Activity Check-In */}
                <div className={`dh-card ${rewardsData.daily.claimable ? 'hi' : 'done'}`}>
                  <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                    <strong>☀️ Daily Temple Check-In</strong>
                    <span className="dh-pill gold">{rewardsData.daily.tierName}</span>
                  </div>
                  <div className="dh-muted">{rewardsData.daily.ruleSummary}</div>
                  <div style={{ fontWeight: 800, color: '#ffd24a' }}>
                    +{rewardsData.daily.gcAmount.toLocaleString()} GC • +{rewardsData.daily.xpAmount} XP • +{rewardsData.daily.shardsAmount} Shards
                  </div>
                  <button
                    type="button"
                    className="dh-btn"
                    disabled={busy || !rewardsData.daily.claimable}
                    onClick={() => runAction(() => api.claimDailyCheckin(), 'Daily Check-In claimed! Progress credited atomically.')}
                  >
                    {rewardsData.daily.claimed ? '✓ Claimed Today' : 'Claim Daily Gift'}
                  </button>
                </div>

                {/* Weekly Participation Reward */}
                <div className={`dh-card ${rewardsData.weekly.eligible ? 'hi' : rewardsData.weekly.claimed ? 'done' : ''}`}>
                  <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                    <strong>📅 Weekly Participation Chest</strong>
                    <span className="dh-pill free">Non-Wagering Friendly</span>
                  </div>
                  <div className="dh-muted">{rewardsData.weekly.ruleSummary}</div>
                  <div className="dh-bar"><i style={{ width: `${Math.min(100, rewardsData.weekly.participationPoints)}%` }} /></div>
                  <div className="dh-muted">
                    <strong>{rewardsData.weekly.participationPoints}/{rewardsData.weekly.targetPoints} pts</strong>
                    {' '}({rewardsData.weekly.breakdown.dailyClaimsThisWeek} visits · {rewardsData.weekly.breakdown.eventsThisWeek} events · {rewardsData.weekly.breakdown.socialThisWeek} cheers · {rewardsData.weekly.breakdown.spinsThisWeek} spins)
                  </div>
                  <div style={{ fontWeight: 800, color: '#6ee7b7' }}>
                    +{rewardsData.weekly.gcAmount.toLocaleString()} GC • +{rewardsData.weekly.xpAmount} XP • +{rewardsData.weekly.shardsAmount} Shards
                  </div>
                  <button
                    type="button"
                    className="dh-btn em"
                    disabled={busy || !rewardsData.weekly.eligible}
                    onClick={() => runAction(() => api.claimWeeklyActivity(), 'Weekly Participation Chest claimed!')}
                  >
                    {rewardsData.weekly.claimed ? '✓ Claimed This Week' : rewardsData.weekly.eligible ? 'Claim Weekly Chest' : 'Keep Participating'}
                  </button>
                </div>

                {/* Welcome Back Gift */}
                {rewardsData.welcomeBack?.eligible && (
                  <div className="dh-card hi">
                    <strong>🌅 Welcome Back Gift</strong>
                    <div className="dh-muted">{rewardsData.welcomeBack.ruleSummary}</div>
                    <div style={{ fontWeight: 800, color: '#ffd24a' }}>
                      +{rewardsData.welcomeBack.gcAmount.toLocaleString()} GC • +{rewardsData.welcomeBack.xpAmount} XP • +{rewardsData.welcomeBack.shardsAmount} Shards
                    </div>
                    <button
                      type="button"
                      className="dh-btn"
                      disabled={busy}
                      onClick={() => runAction(() => api.claimWelcomeBack(), 'Welcome Back gift credited!')}
                    >
                      Claim Welcome Back Gift
                    </button>
                  </div>
                )}

                {/* Promo Code Redemption */}
                <div className="dh-card">
                  <strong>🎟️ Redeem Promotional Code</strong>
                  <div className="dh-muted">Try <code>WELCOME2026</code> or <code>ROLLINGDOUGH</code> (1× per account, server-validated).</div>
                  <div className="dh-row">
                    <input
                      className="dh-in"
                      style={{ flex: 1 }}
                      placeholder="Enter promo code"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    />
                    <button
                      type="button"
                      className="dh-btn"
                      disabled={busy || !promoCode.trim()}
                      onClick={() =>
                        runAction(async () => {
                          const r = await api.redeemPromoCode(promoCode.trim());
                          setPromoCode('');
                          return r;
                        }, `Promo code ${promoCode.trim()} redeemed!`)
                      }
                    >
                      Redeem
                    </button>
                  </div>
                </div>
              </div>

              {/* Transparent Recent Reward Audit History */}
              <div className="dh-card">
                <strong>📜 Recent Verified Reward Grants ({(rewardsData.recentGrants || []).length})</strong>
                {(rewardsData.recentGrants || []).length === 0 ? (
                  <div className="dh-muted">Claim any daily, weekly, achievement, collection, event, or promo reward to see its verified receipt here.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {rewardsData.recentGrants.slice(0, 8).map((g) => (
                      <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '.8rem', borderBottom: '1px solid rgba(255,255,255,.07)', paddingBottom: 6 }}>
                        <span><strong>[{String(g.reward_type).toUpperCase()}]</strong> {g.rule_summary}</span>
                        <span style={{ color: '#ffd24a', whiteSpace: 'nowrap' }}>
                          {g.gc_amount > 0 ? `+${g.gc_amount.toLocaleString()} GC ` : ''}
                          {g.xp_amount > 0 ? `+${g.xp_amount} XP` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* 2. ACHIEVEMENTS */}
          {!loading && tab === 'achievements' && (!authed ? renderAuthGate('Achievements') : achievementsData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="dh-row">
                <button type="button" className={`dh-btn sm ${achFilter === 'all' ? '' : 'sec'}`} onClick={() => setAchFilter('all')}>
                  All ({achievementsData.summary.completed}/{achievementsData.summary.total})
                </button>
                {ACHIEVEMENT_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`dh-btn sm ${achFilter === c.id ? '' : 'sec'}`}
                    onClick={() => setAchFilter(c.id)}
                  >
                    {c.icon} {c.label}
                  </button>
                ))}
              </div>
              <div className="dh-grid">
                {(achievementsData.achievements || [])
                  .filter((a) => achFilter === 'all' || a.category === achFilter)
                  .map((a) => {
                    const pct = Math.min(100, Math.round((a.progress / Math.max(1, a.target)) * 100));
                    return (
                      <div key={a.id} className={`dh-card ${a.claimable ? 'hi' : a.claimed ? 'done' : ''}`}>
                        <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                          <strong>{a.icon} {a.title}</strong>
                          {a.nonWagering && <span className="dh-pill free">No Wager Needed</span>}
                        </div>
                        <div className="dh-muted">{a.description}</div>
                        <div className="dh-bar"><i style={{ width: `${pct}%` }} /></div>
                        <div className="dh-row" style={{ justifyContent: 'space-between', fontSize: '.78rem' }}>
                          <span>{a.progress} / {a.target}</span>
                          <span style={{ color: '#ffd24a' }}>
                            +{a.reward.gc.toLocaleString()} GC · +{a.reward.xp} XP
                            {a.reward.cosmeticId ? ' · ✨ Cosmetic' : ''}
                          </span>
                        </div>
                        {a.claimable && (
                          <button
                            type="button"
                            className="dh-btn"
                            disabled={busy}
                            onClick={() => runAction(() => api.claimAchievement(a.id), `Achievement "${a.title}" claimed!`)}
                          >
                            <CheckCircle2 size={15} /> Claim Reward
                          </button>
                        )}
                        {a.claimed && <span style={{ color: '#6ee7b7', fontSize: '.78rem', fontWeight: 800 }}>✓ Claimed</span>}
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}

          {/* 3. SERVER-SYNCED COLLECTIONS (RELIC ALBUM) */}
          {!loading && tab === 'collections' && (!authed ? renderAuthGate('your Server-Synced Relic Album') : collectionsData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="dh-card hi">
                <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <strong>🏺 {collectionsData.title} ({collectionsData.totalOwned}/{collectionsData.totalRelics} Collected)</strong>
                    <div className="dh-muted">Permanent server-synced album. Earn Sacred Shards on every spin and forge any missing relic with 100% duplicate protection.</div>
                  </div>
                  <div className="dh-pill gold">💎 {collectionsData.shards} Shards (Forge: {collectionsData.forgeCost})</div>
                </div>
                {collectionsData.albumClaimable && (
                  <button
                    type="button"
                    className="dh-btn em"
                    disabled={busy}
                    onClick={() => runAction(() => api.claimCollectionReward('full_album'), 'Grand Relic Album Mastery claimed!')}
                  >
                    🌟 Claim Full Album Mastery (+{collectionsData.albumReward.gc.toLocaleString()} GC + Theme)
                  </button>
                )}
              </div>

              {(collectionsData.sets || []).map((set) => (
                <div key={set.id} className={`dh-card ${set.claimable ? 'hi' : set.claimed ? 'done' : ''}`}>
                  <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong style={{ color: set.accent }}>{set.title} ({set.ownedCount}/{set.totalCount})</strong>
                      <div className="dh-muted">{set.subtitle}</div>
                    </div>
                    {set.claimable && (
                      <button
                        type="button"
                        className="dh-btn sm"
                        disabled={busy}
                        onClick={() => runAction(() => api.claimCollectionReward(set.id), `${set.title} completion reward claimed!`)}
                      >
                        Claim +{set.reward.gc.toLocaleString()} GC
                      </button>
                    )}
                    {set.claimed && <span className="dh-pill free">✓ Set Claimed</span>}
                  </div>
                  <div className="dh-grid">
                    {set.items.map((item) => (
                      <div key={item.id} className={`dh-card ${item.owned ? 'done' : ''}`} style={{ padding: 10 }}>
                        <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                          <strong style={{ fontSize: '.84rem' }}>{item.owned ? '✓ ' : '🔒 '}{item.name}</strong>
                          <span className="dh-pill">{item.rarity}</span>
                        </div>
                        <div className="dh-muted">{item.hint}</div>
                        {!item.owned && (
                          <button
                            type="button"
                            className="dh-btn sec sm"
                            disabled={busy || collectionsData.shards < collectionsData.forgeCost}
                            onClick={() => runAction(() => api.forgeServerRelic(item.id), `Forged ${item.name}!`)}
                          >
                            Forge ({collectionsData.forgeCost} Shards)
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}

          {/* 4. MODULAR LIVE EVENTS */}
          {!loading && tab === 'events' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {eventsData.map((ev) => (
                <div key={ev.id} className={`dh-card ${ev.joined ? 'hi' : ''}`}>
                  <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <span className="dh-pill gold" style={{ marginRight: 8 }}>{String(ev.type).toUpperCase()}</span>
                      <strong>{ev.title}</strong>
                      <div className="dh-muted">{ev.subtitle}</div>
                    </div>
                    {!ev.joined ? (
                      <button
                        type="button"
                        className="dh-btn sm"
                        disabled={busy}
                        onClick={() => runAction(() => api.joinEvent(ev.id), `Joined ${ev.title}!`)}
                      >
                        {ev.type === 'tournament' ? 'Opt In' : 'Join Event'}
                      </button>
                    ) : (
                      <span className="dh-pill free">✓ Joined · {ev.score} pts</span>
                    )}
                  </div>
                  <div className="dh-muted">{ev.description}</div>

                  {ev.type === 'community' && ev.communityGoal > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="dh-bar"><i style={{ width: `${ev.communityPct}%` }} /></div>
                      <div className="dh-row" style={{ justifyContent: 'space-between', fontSize: '.8rem' }}>
                        <span>Shared Community Energy: <strong>{ev.communityProgress} / {ev.communityGoal}</strong> ({ev.communityPct}%)</span>
                        <span>Your Contribution: <strong>{ev.contribution}</strong></span>
                      </div>
                      <div className="dh-row">
                        <button
                          type="button"
                          className="dh-btn sec sm"
                          disabled={busy}
                          onClick={() => runAction(() => api.contributeCommunityEvent(ev.id), 'Added +25 Community Energy (daily check-in)!')}
                        >
                          🏛️ Daily Check-In (+25 Energy · No Wager)
                        </button>
                        {ev.communityClaimable && (
                          <button
                            type="button"
                            className="dh-btn em sm"
                            disabled={busy}
                            onClick={() => runAction(() => api.claimEventCommunityReward(ev.id), 'Shared Community Reward claimed!')}
                          >
                            Claim Community Chest (+{ev.reward?.gc?.toLocaleString()} GC)
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(ev.milestones || []).length > 0 && (
                    <div className="dh-grid">
                      {ev.milestones.map((m) => (
                        <div key={m.id} className={`dh-card ${m.claimable ? 'hi' : m.claimed ? 'done' : ''}`} style={{ padding: 10 }}>
                          <strong style={{ fontSize: '.82rem' }}>{m.label}</strong>
                          <div className="dh-bar"><i style={{ width: `${Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100))}%` }} /></div>
                          <div className="dh-muted">{m.progress}/{m.target} pts · +{m.rewardGc.toLocaleString()} GC · +{m.rewardXp} XP</div>
                          {m.claimable && (
                            <button
                              type="button"
                              className="dh-btn sm"
                              disabled={busy}
                              onClick={() => runAction(() => api.claimEventMilestone(ev.id, m.id), `Claimed ${m.label}!`)}
                            >
                              Claim
                            </button>
                          )}
                          {m.claimed && <span style={{ color: '#6ee7b7', fontSize: '.75rem', fontWeight: 800 }}>✓ Claimed</span>}
                        </div>
                      ))}
                    </div>
                  )}

                  {(ev.type === 'tournament' || ev.type === 'weekend') && (
                    <div>
                      <button type="button" className="dh-btn sec sm" onClick={() => handleLoadBoard(ev.id)}>
                        View Opt-In Standings
                      </button>
                      {Array.isArray(eventBoards[ev.id]) && (
                        <div style={{ marginTop: 8, fontSize: '.8rem' }}>
                          {eventBoards[ev.id].length === 0 ? (
                            <span className="dh-muted">Be the first opt-in player on this event leaderboard!</span>
                          ) : (
                            eventBoards[ev.id].slice(0, 8).map((s) => (
                              <div key={`${ev.id}-${s.rank}`} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
                                <span>#{s.rank} {s.avatar} {s.alias}{s.isSelf ? ' (You)' : ''}</span>
                                <strong>{s.score.toLocaleString()} pts</strong>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* 5. SOCIAL, FRIENDS, COSMETIC GIFTING & MODERATED COMMUNITY LOUNGE */}
          {!loading && tab === 'social' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="dh-grid">
                {/* Friends & Search */}
                <div className="dh-card">
                  <strong>🤝 Friends &amp; Friend Code</strong>
                  {!authed ? (
                    <div className="dh-muted">Sign in to add friends and send non-monetary cosmetic gifts.</div>
                  ) : (
                    <>
                      <div className="dh-row">
                        <input
                          className="dh-in"
                          style={{ flex: 1 }}
                          placeholder="Search alias or friend code (RWD-...)"
                          value={friendSearch}
                          onChange={(e) => setFriendSearch(e.target.value)}
                        />
                        <button
                          type="button"
                          className="dh-btn sm"
                          disabled={busy || friendSearch.trim().length < 2}
                          onClick={async () => {
                            try {
                              const r = await api.searchPlayers(friendSearch.trim());
                              setSearchResults(r.players || []);
                            } catch (e) {
                              flash('err', errMsg(e));
                            }
                          }}
                        >
                          Find
                        </button>
                      </div>
                      {searchResults.map((p) => (
                        <div key={p.userId} className="dh-row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                          <span>{p.avatar} <strong>{p.alias}</strong> <small className="dh-muted">({p.friendCode})</small></span>
                          <button
                            type="button"
                            className="dh-btn sec sm"
                            disabled={busy}
                            onClick={() => runAction(() => api.sendFriendRequest(p.friendCode), `Friend request sent to ${p.alias}!`)}
                          >
                            Add Friend
                          </button>
                        </div>
                      ))}

                      {(friendsData?.incomingRequests || []).length > 0 && (
                        <div>
                          <small className="dh-muted">Incoming Requests:</small>
                          {friendsData.incomingRequests.map((r) => (
                            <div key={r.friendshipId} className="dh-row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
                              <span>{r.avatar} {r.alias}</span>
                              <div className="dh-row">
                                <button type="button" className="dh-btn em sm" disabled={busy} onClick={() => runAction(() => api.respondFriendRequest(r.friendshipId, 'accept'), `Now friends with ${r.alias}!`)}>Accept</button>
                                <button type="button" className="dh-btn sec sm" disabled={busy} onClick={() => runAction(() => api.respondFriendRequest(r.friendshipId, 'decline'), 'Request declined.')}>Decline</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div>
                        <small className="dh-muted">Friends ({(friendsData?.friends || []).length}):</small>
                        {(friendsData?.friends || []).length === 0 ? (
                          <div className="dh-muted">No friends added yet. Share your Friend Code from the Profile tab!</div>
                        ) : (
                          friendsData.friends.map((f) => (
                            <div key={f.friendshipId} className="dh-row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
                              <span>{f.avatar} <strong>{f.alias}</strong> · Lv.{f.level}</span>
                              <button type="button" className="dh-btn sec sm" onClick={() => setGiftTarget(f.userId)}>Gift Cosmetic</button>
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Sweepstakes-Safe Cosmetic Gifting */}
                <div className="dh-card">
                  <strong>🎁 Send Cosmetic Gift (GC Only)</strong>
                  <div className="dh-muted">Gifts are non-monetary cosmetics paid in Gold Coins (GC) — zero SC transfer, 100% sweepstakes-safe.</div>
                  {authed && (
                    <>
                      <select className="dh-in" value={giftTarget} onChange={(e) => setGiftTarget(e.target.value)}>
                        <option value="">Select a friend...</option>
                        {(friendsData?.friends || []).map((f) => (
                          <option key={f.userId} value={f.userId}>{f.alias} ({f.friendCode})</option>
                        ))}
                      </select>
                      <select className="dh-in" value={giftItem} onChange={(e) => setGiftItem(e.target.value)}>
                        <option value="gift_golden_scarab_charm">Golden Scarab Charm (500 GC)</option>
                        <option value="gift_solar_bouquet">Solar Lotus Bouquet (1,000 GC)</option>
                        <option value="gift_celestial_lantern">Celestial Duat Lantern (2,000 GC)</option>
                        <option value="frame_sandstone_crest">Initiate’s Crest Frame (1,500 GC)</option>
                      </select>
                      <input
                        className="dh-in"
                        placeholder="Optional friendly note"
                        value={giftNote}
                        onChange={(e) => setGiftNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="dh-btn"
                        disabled={busy || !giftTarget}
                        onClick={() =>
                          runAction(async () => {
                            const res = await api.sendCosmeticGift({ recipientId: giftTarget, cosmeticId: giftItem, note: giftNote });
                            setGiftNote('');
                            return res;
                          }, 'Cosmetic gift sent!')
                        }
                      >
                        <Gift size={15} /> Send Cosmetic Gift
                      </button>
                    </>
                  )}
                </div>

                {/* Global Opt-In Leaderboard */}
                <div className="dh-card">
                  <strong>🏆 Opt-In Community Leaderboard</strong>
                  <div className="dh-muted">Only displays players who opted in via Privacy Controls.</div>
                  {leaderboard.length === 0 ? (
                    <div className="dh-muted">No opted-in players ranked yet.</div>
                  ) : (
                    leaderboard.slice(0, 10).map((s) => (
                      <div key={s.rank} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.82rem', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
                        <span>#{s.rank} {s.avatar} <strong>{s.alias}</strong>{s.isSelf ? ' (You)' : ''}</span>
                        <span style={{ color: '#ffd24a' }}>Lv.{s.level} · {s.xp.toLocaleString()} XP</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Moderated Community Lounge */}
              <div className="dh-card">
                <strong>💬 Moderated Community Lounge</strong>
                <div className="dh-muted">Send 1-tap safe temple cheers or a short friendly message (automated profanity, scam &amp; PII filter active).</div>
                <div className="dh-row">
                  {(loungeData.safeCheers || SAFE_COMMUNITY_CHEERS).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="dh-btn sec sm"
                      disabled={busy}
                      onClick={() => runAction(() => api.postCommunityMessage({ messageType: 'cheer', cheerId: c.id }), 'Cheer posted to Community Lounge!')}
                    >
                      {c.icon} {c.label}
                    </button>
                  ))}
                </div>
                <div className="dh-row">
                  <input
                    className="dh-in"
                    style={{ flex: 1 }}
                    placeholder="Write a friendly message (no emails or personal info)..."
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="dh-btn sm"
                    disabled={busy || chatText.trim().length < 2}
                    onClick={() =>
                      runAction(async () => {
                        const r = await api.postCommunityMessage({ messageType: 'text', body: chatText.trim() });
                        setChatText('');
                        return r;
                      }, 'Message posted!')
                    }
                  >
                    <Send size={14} /> Post
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                  {(loungeData.messages || []).map((m) => (
                    <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,.03)', fontSize: '.82rem' }}>
                      <span>{m.author_avatar} <strong>{m.author_alias}:</strong> {m.body}</span>
                      {authed && (
                        <button
                          type="button"
                          className="dh-btn sec sm"
                          style={{ minHeight: 34, padding: '0 8px' }}
                          title="Report message"
                          onClick={() => runAction(() => api.reportCommunityMessage(m.id), 'Message reported to moderation queue.', false)}
                        >
                          <Flag size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 6. PROFILE, CABINET THEMES, PRIVACY & NOTIFICATIONS */}
          {!loading && tab === 'profile' && (!authed ? renderAuthGate('your Profile & Cabinet Themes') : profileData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="dh-grid">
                {/* Identity Card */}
                <div className="dh-card hi">
                  <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                    <strong>{profileData.avatar} {profileData.displayAlias}</strong>
                    <span className="dh-pill gold">Code: {profileData.friendCode}</span>
                  </div>
                  <div className="dh-muted">
                    Dynasty Level <strong>{profileData.progression.level}</strong> ({profileData.progression.tier}) ·{' '}
                    {profileData.progression.xp.toLocaleString()} Total XP ({profileData.progression.participationXp.toLocaleString()} Non-Wagering XP)
                  </div>
                  <input className="dh-in" value={aliasInput} onChange={(e) => setAliasInput(e.target.value)} placeholder="Display Alias" />
                  <input className="dh-in" value={mottoInput} onChange={(e) => setMottoInput(e.target.value)} placeholder="Short Temple Motto" />
                  <div className="dh-row">
                    {(profileData.avatarOptions || []).map((av) => (
                      <button
                        key={av}
                        type="button"
                        className={`dh-btn sm ${profileData.avatar === av ? '' : 'sec'}`}
                        style={{ minWidth: 44 }}
                        onClick={() => runAction(() => api.updateProfile({ avatar: av }), 'Avatar updated!')}
                      >
                        {av}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="dh-btn"
                    disabled={busy}
                    onClick={() => runAction(() => api.updateProfile({ displayAlias: aliasInput, motto: mottoInput }), 'Profile saved!')}
                  >
                    Save Profile Identity
                  </button>
                </div>

                {/* Privacy & Ethical Notification Preferences */}
                <div className="dh-card">
                  <strong><ShieldCheck size={15} style={{ verticalAlign: 'middle' }} /> Privacy &amp; Notification Controls</strong>
                  {[
                    ['showOnLeaderboards', 'Appear on Opt-In Leaderboards', profileData.privacy.showOnLeaderboards],
                    ['allowFriendRequests', 'Allow Incoming Friend Requests', profileData.privacy.allowFriendRequests],
                    ['allowCosmeticGifts', 'Allow Cosmetic Gifts from Friends', profileData.privacy.allowCosmeticGifts],
                    ['analyticsOptIn', 'Share Anonymous Product Analytics', profileData.privacy.analyticsOptIn],
                  ].map(([key, label, val]) => (
                    <label key={key} className="dh-switch">
                      <span style={{ fontSize: '.82rem' }}>{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => runAction(() => api.updateProfile({ [key]: e.target.checked }), 'Privacy preference updated.')}
                      />
                    </label>
                  ))}

                  {lifecycleData?.notificationPrefs && (
                    <>
                      <strong style={{ marginTop: 6 }}><Bell size={15} style={{ verticalAlign: 'middle' }} /> Optional Notifications</strong>
                      {[
                        ['allPaused', 'Pause All Notifications', lifecycleData.notificationPrefs.allPaused],
                        ['eventAlerts', 'Weekend & Community Event Alerts', lifecycleData.notificationPrefs.eventAlerts],
                        ['achievementAlerts', 'Achievement Unlock Notices', lifecycleData.notificationPrefs.achievementAlerts],
                        ['dailyReminders', 'Optional Daily Check-In Reminder', lifecycleData.notificationPrefs.dailyReminders],
                      ].map(([key, label, val]) => (
                        <label key={key} className="dh-switch">
                          <span style={{ fontSize: '.82rem' }}>{label}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => runAction(() => api.updateNotificationPrefs({ [key]: e.target.checked }), 'Notification preference saved.')}
                          />
                        </label>
                      ))}
                    </>
                  )}
                </div>
              </div>

              {/* Cabinet Themes Switcher */}
              <div className="dh-card">
                <strong><Palette size={15} style={{ verticalAlign: 'middle' }} /> Cabinet Themes (Live Visual Skin — GC Only / Free Unlocks)</strong>
                <div className="dh-grid">
                  {(profileData.cosmeticsCatalog || [])
                    .filter((c) => c.slot === 'theme')
                    .map((c) => {
                      const owned = c.freeUnlock || (profileData.ownedCosmetics || []).includes(c.id);
                      const equipped = profileData.equippedTheme === c.id;
                      return (
                        <div key={c.id} className={`dh-card ${equipped ? 'hi' : ''}`} style={{ borderColor: c.palette?.accent }}>
                          <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                            <strong style={{ color: c.palette?.accent }}>{c.name}</strong>
                            <span className="dh-pill">{c.rarity}</span>
                          </div>
                          <div className="dh-muted">{c.description}</div>
                          {owned ? (
                            <button
                              type="button"
                              className={`dh-btn sm ${equipped ? 'em' : ''}`}
                              disabled={busy || equipped}
                              onClick={() => runAction(() => api.updateProfile({ equippedTheme: c.id }), `Equipped ${c.name}!`)}
                            >
                              {equipped ? '✓ Equipped' : 'Equip Theme'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="dh-btn sec sm"
                              disabled={busy}
                              onClick={() => runAction(() => api.unlockProfileCosmetic(c.id), `Unlocked ${c.name}!`)}
                            >
                              Unlock for {c.costGc.toLocaleString()} GC
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          ))}

          {/* 7. PLAYER SATISFACTION FEEDBACK & MONETIZATION TRANSPARENCY */}
          {!loading && tab === 'feedback' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="dh-card hi">
                <strong>💬 Player Satisfaction Pulse (Voluntary &amp; Honest)</strong>
                <div className="dh-muted">
                  We never assume longer sessions or spending equal player satisfaction. Tell us directly how the experience feels!
                </div>
                {authed ? (
                  <>
                    <div className="dh-row">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          className={`dh-btn sm ${fbRating >= star ? '' : 'sec'}`}
                          onClick={() => setFbRating(star)}
                        >
                          ★ {star}
                        </button>
                      ))}
                      <select className="dh-in" style={{ maxWidth: 210 }} value={fbCategory} onChange={(e) => setFbCategory(e.target.value)}>
                        <option value="overall">Overall Experience</option>
                        <option value="gameplay">Core Slot Gameplay</option>
                        <option value="audio_visual">Visuals &amp; Audio</option>
                        <option value="rewards">Rewards &amp; Progression</option>
                        <option value="social">Events &amp; Social</option>
                        <option value="fairness">Fairness &amp; Clarity</option>
                        <option value="mobile_ux">Mobile Controls</option>
                      </select>
                    </div>
                    <input
                      className="dh-in"
                      placeholder="Optional note: what do you enjoy or want improved?"
                      value={fbComment}
                      onChange={(e) => setFbComment(e.target.value)}
                    />
                    <button
                      type="button"
                      className="dh-btn"
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const r = await api.submitFeedback({ rating: fbRating, category: fbCategory, comment: fbComment });
                          setFbComment('');
                          return r;
                        }, 'Thank you! Your satisfaction feedback was recorded.')
                      }
                    >
                      Submit Satisfaction Feedback
                    </button>
                  </>
                ) : (
                  <button type="button" className="dh-btn sm" onClick={() => onRequireAuth?.('header_click')}>Sign In to Share Feedback</button>
                )}
              </div>

              {/* Transparent Monetization & Legal Review Disclosures */}
              <div className="dh-card">
                <div className="dh-row" style={{ justifyContent: 'space-between' }}>
                  <strong>⚖️ Transparent Economy, Non-Paying Parity &amp; Responsible Play</strong>
                  {onOpenResponsibleGaming && (
                    <button type="button" className="dh-btn sec sm" onClick={() => { onClose(); onOpenResponsibleGaming(); }}>
                      🛡️ Responsible Play Limits
                    </button>
                  )}
                </div>
                <div className="dh-grid">
                  {MONETIZATION_PILLARS.map((m) => (
                    <div key={m.id} className="dh-card" style={{ padding: 10 }}>
                      <strong style={{ fontSize: '.86rem', color: '#ffd24a' }}>{m.name}</strong>
                      <div className="dh-muted"><strong>Pricing:</strong> {m.pricingModel}</div>
                      <div className="dh-muted"><strong>SC Policy:</strong> {m.scPolicy}</div>
                      <div className="dh-muted"><strong>Free Player Access:</strong> {m.nonPayingParity}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
