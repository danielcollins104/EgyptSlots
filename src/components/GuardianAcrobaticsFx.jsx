import React, { memo } from 'react';

/**
 * GuardianAcrobaticsFx (v2)
 * Vivid, ultra-readable, pure GPU-composited (`transform` + `opacity` ONLY) martial-arts
 * kick-strike crescent blades, extended kick-leg energy beams, impact starbursts, flip rings,
 * stone-crack sparks, and move callout pills.
 *
 * Zero `<canvas>`, zero `requestAnimationFrame`, zero `setInterval`.
 */
const GuardianAcrobaticsFx = memo(function GuardianAcrobaticsFx({
  side = 'left',
  activeMove = null, // { id, label, arcType, key, showBadge }
}) {
  if (!activeMove) return null;

  const isLeft = side === 'left';
  const primary = isLeft ? '#00f0ff' : '#fbbf24';
  const secondary = isLeft ? '#38bdf8' : '#f97316';
  const core = '#ffffff';
  const arcType = activeMove.arcType || 'roundhouse-slash';
  const gradId = `acroSlashGrad_${side}_${activeMove.key || 0}`;
  const isStoneCrack = arcType === 'stone-crack';

  return (
    <div
      key={activeMove.key || activeMove.id}
      className={`guardian-acro-fx acro-side-${side} acro-type-${arcType}`}
      aria-hidden="true"
    >
      {/* Vivid Martial-Arts Kinetic Slash / Kick Beam / Flip Orbit SVG */}
      <svg
        className="guardian-acro-svg"
        viewBox="0 0 260 280"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={primary} stopOpacity="0.1" />
            <stop offset="42%" stopColor={primary} stopOpacity="0.98" />
            <stop offset="76%" stopColor={core} stopOpacity="1" />
            <stop offset="100%" stopColor={secondary} stopOpacity="0.15" />
          </linearGradient>
        </defs>

        {isStoneCrack && (
          <g className="acro-trail-group acro-stone-cracks">
            <path
              d="M 118 82 L 132 112 L 116 142 L 136 174"
              stroke="#e2e8f0"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 132 112 L 154 102"
              stroke="#cbd5e1"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M 116 142 L 92 156"
              stroke="#cbd5e1"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        )}

        {(arcType === 'roundhouse-slash' || arcType === 'high-crescent') && (
          <g className="acro-trail-group acro-slash-sweep">
            {/* Bold sweeping energy kick crescent blade */}
            <path
              d={
                arcType === 'high-crescent'
                  ? 'M 28 164 Q 128 8 244 88 Q 146 62 46 178 Z'
                  : 'M 22 184 Q 134 72 248 128 Q 144 122 36 196 Z'
              }
              fill={`url(#${gradId})`}
            />
            {/* Extended glowing martial kick strike beam + heel point */}
            <path
              d={
                arcType === 'high-crescent'
                  ? 'M 42 158 Q 132 28 238 92'
                  : 'M 36 178 Q 134 96 242 130'
              }
              stroke={core}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            {/* Secondary motion speed arc */}
            <path
              d={
                arcType === 'high-crescent'
                  ? 'M 54 186 Q 136 68 224 114'
                  : 'M 46 206 Q 138 128 228 156'
              }
              stroke={primary}
              strokeWidth="3"
              strokeDasharray="22 10"
              strokeLinecap="round"
              opacity="0.92"
            />
            {/* Crisp martial impact starburst at the kick tip! */}
            <g transform={arcType === 'high-crescent' ? 'translate(234, 92)' : 'translate(240, 130)'}>
              <path
                d="M 0 -22 L 5 -5 L 22 0 L 5 5 L 0 22 L -5 5 L -22 0 L -5 -5 Z"
                fill={core}
              />
              <circle cx="0" cy="0" r="14" stroke={primary} strokeWidth="3" opacity="0.9" />
            </g>
          </g>
        )}

        {(arcType === 'flip-ring' || arcType === 'backflip-arc' || arcType === 'apex-double') && (
          <g className="acro-trail-group acro-flip-orbit">
            <path
              d="M 130 22 A 98 98 0 1 1 42 172"
              stroke={`url(#${gradId})`}
              strokeWidth="12"
              strokeLinecap="round"
            />
            <path
              d="M 130 36 A 84 84 0 1 1 60 182"
              stroke={core}
              strokeWidth="3.6"
              strokeLinecap="round"
            />
            {/* Extended flip snap-kick flare */}
            <path
              d="M 170 46 Q 224 88 238 140 Q 204 106 158 64 Z"
              fill={`url(#${gradId})`}
            />
            <g transform="translate(226, 126)">
              <path
                d="M 0 -16 L 4 -4 L 16 0 L 4 4 L 0 16 L -4 4 L -16 0 L -4 -4 Z"
                fill={core}
              />
            </g>
            {arcType === 'apex-double' && (
              <path
                d="M 212 126 A 88 88 0 1 1 98 42"
                stroke={secondary}
                strokeWidth="7"
                strokeLinecap="round"
                opacity="0.88"
              />
            )}
          </g>
        )}

        {arcType === 'tornado-spiral' && (
          <g className="acro-trail-group acro-tornado-rings">
            <ellipse
              cx="130"
              cy="196"
              rx="96"
              ry="26"
              stroke={`url(#${gradId})`}
              strokeWidth="8"
            />
            <ellipse
              cx="130"
              cy="140"
              rx="108"
              ry="30"
              stroke={core}
              strokeWidth="4.2"
            />
            <ellipse
              cx="130"
              cy="86"
              rx="88"
              ry="24"
              stroke={primary}
              strokeWidth="6.5"
            />
            <g transform="translate(232, 134)">
              <path
                d="M 0 -20 L 5 -5 L 20 0 L 5 5 L 0 20 L -5 5 L -20 0 L -5 -5 Z"
                fill={core}
              />
            </g>
          </g>
        )}

        {arcType === 'low-sweep' && (
          <g className="acro-trail-group acro-low-ring">
            <path
              d="M 20 218 Q 134 274 246 212 Q 134 248 28 214 Z"
              fill={`url(#${gradId})`}
            />
            <ellipse
              cx="130"
              cy="228"
              rx="104"
              ry="24"
              stroke={primary}
              strokeWidth="5"
              strokeDasharray="38 12"
            />
            <g transform="translate(236, 214)">
              <path
                d="M 0 -16 L 4 -4 L 16 0 L 4 4 L 0 16 L -4 4 L -16 0 L -4 -4 Z"
                fill={core}
              />
            </g>
          </g>
        )}

        {arcType === 'sky-slash' && (
          <g className="acro-trail-group acro-sky-arc">
            <path
              d="M 52 246 Q 204 148 158 18 Q 174 134 72 248 Z"
              fill={`url(#${gradId})`}
            />
            <path
              d="M 64 238 Q 190 148 158 28"
              stroke={core}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <g transform="translate(160, 30)">
              <path
                d="M 0 -20 L 5 -5 L 20 0 L 5 5 L 0 20 L -5 5 L -20 0 L -5 -5 Z"
                fill={core}
              />
            </g>
          </g>
        )}
      </svg>

      {/* Ground Stomp Chi Shockwave Ring */}
      {!isStoneCrack && <div className="guardian-acro-stomp-ring" />}

      {/* Crisp Floating Martial Technique Pill */}
      {activeMove.label && activeMove.showBadge !== false && (
        <div className={`guardian-acro-badge ${isStoneCrack ? 'stone-badge' : ''}`}>
          {isStoneCrack ? `🗿 ${activeMove.label}` : `⚡ ${activeMove.label}`}
        </div>
      )}
    </div>
  );
});

export default GuardianAcrobaticsFx;
