import React from 'react';
import { Sparkles, Lock, Check, Flame, Crown, X } from 'lucide-react';

const RARITY_STYLES = {
  common: { label: 'COMMON', color: '#34d399', border: 'rgba(52, 211, 153, 0.45)' },
  rare: { label: 'RARE', color: '#38bdf8', border: 'rgba(56, 189, 248, 0.55)' },
  legendary: { label: 'LEGENDARY', color: '#fbbf24', border: 'rgba(251, 191, 36, 0.72)' },
};

/**
 * RelicAlbumModal — Persistent Sacred Relic Collection & Guardian Mastery Showcase.
 * Displays all 12 relics across 3 Royal Sets, duplicate shard forging, equippable
 * Guardian Pedestal Auras, and unlocked Mastery Martial Moves ("Demo on Stage").
 */
export default function RelicAlbumModal({
  album,
  onClose,
  onDemoMove = null,
}) {
  if (!album) return null;
  const { view, forge, claimSet, equipAura, auraThemes } = album;
  const shardPct = Math.min(100, Math.round((view.shards / view.forgeCost) * 100));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pharaoh's Sacred Relic Album"
      className="relic-album-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="relic-album-shell">
        {/* Header Bar */}
        <div className="relic-album-header">
          <div className="relic-album-title-group">
            <div className="relic-album-kicker">
              <Crown size={14} />
              <span>MULTI-DAY PERSISTENT COLLECTION • {view.masteryRank}</span>
            </div>
            <h2 className="relic-album-title">PHARAOH&apos;S SACRED RELIC ALBUM</h2>
          </div>

          <button
            type="button"
            className="relic-album-close-btn"
            onClick={onClose}
            aria-label="Close Sacred Relic Album"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary Metrics & Sacred Shard Forging Bar */}
        <div className="relic-album-summary-strip">
          <div className="relic-summary-card">
            <div className="relic-summary-row">
              <span className="relic-summary-label">ALBUM PROGRESS</span>
              <strong className="relic-summary-val">
                {view.unlockedCount} / {view.totalRelics} ({view.completionPct}%)
              </strong>
            </div>
            <div className="relic-progress-track">
              <div
                className="relic-progress-fill gold"
                style={{ width: `${view.completionPct}%` }}
              />
            </div>
            <div className="relic-summary-sub">
              {view.stats.distinctDays.length} Day{view.stats.distinctDays.length === 1 ? '' : 's'} Visited
              {' • '}
              {view.stats.lifetimeSpins.toLocaleString()} Lifetime Spins
            </div>
          </div>

          <div className="relic-summary-card">
            <div className="relic-summary-row">
              <span className="relic-summary-label">
                <Sparkles size={13} /> SACRED SHARDS (FORGE ANY LOCKED RELIC)
              </span>
              <strong className="relic-summary-val cyan">
                {view.shards} / {view.forgeCost}
              </strong>
            </div>
            <div className="relic-progress-track">
              <div
                className={`relic-progress-fill ${view.canForge ? 'emerald' : 'cyan'}`}
                style={{ width: `${shardPct}%` }}
              />
            </div>
            <div className="relic-summary-sub">
              {view.canForge
                ? '✨ Ready! Tap FORGE on any locked relic below to unlock it immediately.'
                : 'Every spin & duplicate relic grants Sacred Shards — zero wasted spins!'}
            </div>
          </div>
        </div>

        {/* Equippable Guardian Pedestal Auras */}
        <div className="relic-aura-bar">
          <span className="relic-aura-bar-label">GUARDIAN AURA:</span>
          <div className="relic-aura-pills">
            {Object.values(auraThemes).map((aura) => {
              const unlocked = view.unlockedAuras.includes(aura.id);
              const equipped = view.equippedAura === aura.id;
              return (
                <button
                  key={aura.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => equipAura(aura.id)}
                  className={`relic-aura-pill ${equipped ? 'equipped' : ''} ${
                    unlocked ? 'unlocked' : 'locked'
                  }`}
                  style={{ '--aura-accent': aura.accent }}
                  title={
                    unlocked
                      ? `Equip ${aura.label} on Lord Anubis & Queen Bastet`
                      : 'Complete the matching Relic Set to unlock this Guardian Aura'
                  }
                >
                  {unlocked ? (
                    equipped ? <Check size={12} /> : <Sparkles size={12} />
                  ) : (
                    <Lock size={11} />
                  )}
                  <span>{aura.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable 3-Set Relic Grid */}
        <div className="relic-album-scroll">
          {view.sets.map((set) => (
            <section
              key={set.id}
              className={`relic-set-section ${set.complete ? 'set-complete' : ''}`}
              style={{ '--set-accent': set.accent }}
            >
              <div className="relic-set-header">
                <div>
                  <h3 className="relic-set-title">{set.title}</h3>
                  <p className="relic-set-sub">
                    {set.subtitle} — <span>{set.rewardLabel}</span>
                  </p>
                </div>

                <div className="relic-set-actions">
                  <span className="relic-set-count">
                    {set.unlockedCount}/{set.total}
                  </span>

                  {set.complete && !set.claimed && (
                    <button
                      type="button"
                      className="relic-set-claim-btn"
                      onClick={() => claimSet(set.id)}
                    >
                      <Crown size={13} /> CLAIM MASTERY
                    </button>
                  )}

                  {set.complete && set.unlockedMoveId && onDemoMove && (
                    <button
                      type="button"
                      className="relic-demo-move-btn"
                      onClick={() => {
                        onDemoMove(set.unlockedMoveId);
                        onClose?.();
                      }}
                    >
                      <Flame size={13} /> DEMO {set.unlockedMoveLabel}
                    </button>
                  )}
                </div>
              </div>

              <div className="relic-cards-grid">
                {set.relics.map((relic) => {
                  const rarity = RARITY_STYLES[relic.rarity] || RARITY_STYLES.common;
                  return (
                    <div
                      key={relic.id}
                      className={`relic-card ${relic.unlocked ? 'unlocked' : 'locked'}`}
                      style={{ '--rarity-color': rarity.color, '--rarity-border': rarity.border }}
                    >
                      <div className="relic-card-top">
                        <span className="relic-rarity-tag">{rarity.label}</span>
                        {relic.unlocked ? (
                          <span className="relic-owned-tag">
                            {relic.count > 1 ? `×${relic.count}` : 'OWNED'}
                          </span>
                        ) : (
                          <Lock size={12} className="relic-lock-icon" />
                        )}
                      </div>

                      <div className="relic-art-frame">
                        <img
                          src={relic.art}
                          alt={relic.name}
                          className="relic-art-img"
                          draggable={false}
                        />
                      </div>

                      <div className="relic-card-name">{relic.name}</div>
                      <div className="relic-card-desc">
                        {relic.unlocked ? relic.lore : relic.hint}
                      </div>

                      {!relic.unlocked && view.canForge && (
                        <button
                          type="button"
                          className="relic-forge-btn"
                          onClick={() => forge(relic.id)}
                        >
                          <Sparkles size={12} /> FORGE ({view.forgeCost})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
