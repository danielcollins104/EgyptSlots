// ============================================================================
// ONE-TAP SHAREABLE BIG WIN TROPHY CARD GENERATOR (`src/services/bigWinShareCard.js`)
// ============================================================================
// Renders a crisp 1200x630 branded PNG Trophy Card on an offscreen canvas and
// shares it via native Web Share API (iOS / Android / Capacitor) or triggers
// an instant PNG download fallback on Desktop / Electron.
// ============================================================================

const TIER_PALETTES = {
  big: {
    headline: 'PHARAOH BIG WIN',
    bgTop: '#160d2f',
    bgBottom: '#070412',
    goldA: '#fde68a',
    goldB: '#f59e0b',
    accent: '#10b981',
  },
  mega: {
    headline: 'CELESTIAL MEGA WIN',
    bgTop: '#1e1042',
    bgBottom: '#090418',
    goldA: '#fffbeb',
    goldB: '#fbbf24',
    accent: '#00f0ff',
  },
  ultra: {
    headline: 'COLOSSAL ULTRA WIN',
    bgTop: '#2b0f47',
    bgBottom: '#0a0316',
    goldA: '#ffffff',
    goldB: '#ffd700',
    accent: '#f43f5e',
  },
};

export function renderBigWinTrophyCanvas({
  winAmount = 0,
  currencyMode = 'GC',
  multiplier = 15,
  tier = 'mega',
  playerName = 'Pharaoh VIP',
  casinoTitle = "DC ENTERPRISES • PHARAOH'S CHAKRA DYNASTY",
} = {}) {
  if (typeof document === 'undefined') return null;
  const palette = TIER_PALETTES[tier] || TIER_PALETTES.mega;
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 1. Royal temple gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2. Radial solar halo behind prize amount
  const radial = ctx.createRadialGradient(width / 2, height * 0.48, 24, width / 2, height * 0.48, 460);
  radial.addColorStop(0, 'rgba(251, 191, 36, 0.34)');
  radial.addColorStop(0.5, 'rgba(0, 240, 255, 0.12)');
  radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // 3. Double gold filigree frame
  ctx.strokeStyle = palette.goldB;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, width - 48, height - 48);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, width - 76, height - 76);

  // 4. Casino brand kicker
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.accent;
  ctx.font = '800 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(casinoTitle, width / 2, 96);

  // 5. Tier Headline
  const titleGrad = ctx.createLinearGradient(0, 130, 0, 210);
  titleGrad.addColorStop(0, palette.goldA);
  titleGrad.addColorStop(1, palette.goldB);
  ctx.fillStyle = titleGrad;
  ctx.font = '900 68px Georgia, serif';
  ctx.fillText(`★ ${palette.headline} ★`, width / 2, 186);

  // 6. Formatted Prize Figure
  const isSC = currencyMode === 'SC';
  const prizeStr = isSC
    ? `$${Number(winAmount).toFixed(2)} SC`
    : `${Math.round(Number(winAmount) || 0).toLocaleString()} GC`;

  ctx.save();
  ctx.shadowColor = 'rgba(251, 191, 36, 0.65)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 108px system-ui, -apple-system, sans-serif';
  ctx.fillText(prizeStr, width / 2, 344);
  ctx.restore();

  // 7. Multiplier pill
  const multText = `${Math.max(1, Math.round(multiplier))}× BET MULTIPLIER`;
  ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
  ctx.strokeStyle = palette.goldB;
  ctx.lineWidth = 2.5;
  const pillW = 360;
  const pillH = 54;
  ctx.beginPath();
  ctx.roundRect?.(width / 2 - pillW / 2, 388, pillW, pillH, 27);
  if (!ctx.roundRect) ctx.rect(width / 2 - pillW / 2, 388, pillW, pillH);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.font = '800 25px system-ui, -apple-system, sans-serif';
  ctx.fillText(multText, width / 2, 424);

  // 8. Footer metadata & provably-fair seal
  const dateStr = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 21px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `CHAMPION: ${String(playerName || 'Pharaoh VIP').toUpperCase()}  •  ${dateStr}  •  100% PROVABLY FAIR RNG`,
    width / 2,
    546
  );

  return canvas;
}

/**
 * Generates and shares (via Web Share API) or downloads the branded Big Win Trophy Card PNG.
 * Returns `{ ok, method: 'share' | 'download' | 'unsupported' }`.
 */
export async function shareOrDownloadBigWinCard(options = {}) {
  try {
    const canvas = renderBigWinTrophyCanvas(options);
    if (!canvas) return { ok: false, method: 'unsupported' };

    const blob = await new Promise((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((b) => resolve(b), 'image/png');
      } else {
        resolve(null);
      }
    });

    const filename = `pharaohs-chakra-${options.tier || 'mega'}-win.png`;
    const isSC = options.currencyMode === 'SC';
    const amountLabel = isSC
      ? `$${Number(options.winAmount || 0).toFixed(2)} SC`
      : `${Math.round(Number(options.winAmount || 0)).toLocaleString()} GC`;
    const shareText = `🏆 Just hit a ${Math.max(1, Math.round(options.multiplier || 1))}× ${String(
      options.tier || 'mega'
    ).toUpperCase()} WIN (${amountLabel}) in Pharaoh's Chakra Dynasty!`;

    // Prefer native mobile Web Share API with PNG file attachment when supported
    if (
      blob &&
      typeof File !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function'
    ) {
      const file = new File([blob], filename, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          title: "Pharaoh's Chakra Dynasty — Big Win Trophy",
          text: shareText,
          files: [file],
        });
        return { ok: true, method: 'share' };
      }
    }

    // Universal fallback: crisp 1-click PNG download
    const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (blob) {
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    return { ok: true, method: 'download' };
  } catch (err) {
    // User cancelling native share sheet is a normal non-error dismissal
    if (err?.name === 'AbortError') return { ok: false, method: 'cancelled' };
    return { ok: false, method: 'error' };
  }
}
