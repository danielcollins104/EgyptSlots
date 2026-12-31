// ============================================================================
// EGYPTSLOTS PERF BOOST — zero-dependency runtime smoothness layer
// Additive only. Everything degrades gracefully on old browsers.
// ============================================================================

export function installEgyptPerf() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 0. Polyfill CanvasRenderingContext2D.prototype.roundRect for older Android WebView /
  //    Chrome (<99) devices (e.g. Moto G Stylus) so reel & pillar canvases never crash on boot.
  try {
    const installRoundRect = (proto) => {
      if (!proto || typeof proto.roundRect === 'function') return;
      proto.roundRect = function roundRect(x, y, w, h, radii = 0) {
        let r = Array.isArray(radii) ? Number(radii[0]) || 0 : Number(radii) || 0;
        if (w < 0) { x += w; w = -w; }
        if (h < 0) { y += h; h = -h; }
        r = Math.max(0, Math.min(r, w / 2, h / 2));
        this.moveTo(x + r, y);
        this.arcTo(x + w, y, x + w, y + h, r);
        this.arcTo(x + w, y + h, x, y + h, r);
        this.arcTo(x, y + h, x, y, r);
        this.arcTo(x, y, x + w, y, r);
        this.closePath();
        return this;
      };
    };
    if (typeof CanvasRenderingContext2D !== 'undefined') {
      installRoundRect(CanvasRenderingContext2D.prototype);
    }
    if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') {
      installRoundRect(OffscreenCanvasRenderingContext2D.prototype);
    }
  } catch { /* no-op */ }

  // 1. Async-decode every image (present + future) so big sprites never block
  //    the main thread during a spin.
  const optimizeImg = (img) => {
    try { img.decoding = 'async'; } catch { /* no-op */ }
  };
  document.querySelectorAll('img').forEach(optimizeImg);
  if (typeof MutationObserver !== 'undefined' && document.body) {
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          if (n.tagName === 'IMG') optimizeImg(n);
          else if (n.querySelectorAll) n.querySelectorAll('img').forEach(optimizeImg);
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  // 2. Cap devicePixelRatio at 3 so 4x/5x outliers cannot explode canvas memory,
  //    while 2x/3x phones and Retina desktops keep a native-sharp backing store.
  try {
    const dpr = window.devicePixelRatio || 1;
    if (dpr > 3) {
      Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true });
    }
  } catch { /* never break rendering over a DPR tweak */ }

  // 3. Honor reduced-motion at runtime too (belt + suspenders with the CSS).
  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => document.documentElement.classList.toggle('dc-reduced-motion', mq.matches);
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
  } catch { /* no-op */ }

  // 4. Keep long cashier lists from forcing layout: hint browsers that these
  //    subtrees are independent.
  try {
    const style = document.createElement('style');
    style.textContent =
      '.dc-reduced-motion *{animation-duration:0.001ms!important;transition-duration:0.001ms!important}';
    document.head.appendChild(style);
  } catch { /* no-op */ }
}
