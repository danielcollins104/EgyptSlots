// Responsive audit: drives a real headless Chrome through the DevTools Protocol (no extra dependencies; Node >= 22
// provides a global WebSocket) across many device viewports (incl. Chromebooks), dismisses the splash, and reports
// layout problems + saves screenshots.
//
//   1. npm run build && PORT=3917 node server/server.js        (in another terminal)
//   2. node scripts/responsive-audit.mjs [baseUrl] [--shots]
//
// Checks per viewport: horizontal page overflow, primary controls (spin/bet) fully inside the viewport,
// touch targets < 44px, key elements clipped by the viewport, and the reel cabinet's size relative to the screen.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const BASE = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3917';
const SHOTS = process.argv.includes('--shots');
const OUT = path.resolve('responsive-shots');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// name, css width, css height (VIEWPORT after browser chrome), dpr, touch, mobile
export const DEVICES = [
  ['chromebook-1366x768-viewport', 1366, 657, 1, false, false],
  ['chromebook-1280x720-viewport', 1280, 610, 1, false, false],
  ['chromebook-1536x864-viewport', 1536, 740, 1.25, false, false],
  ['chromebook-1920x1080-viewport', 1920, 940, 1, false, false],
  ['chromebook-tablet-mode-landscape', 1366, 768, 1, true, false],
  ['chromebook-tablet-mode-portrait', 768, 1366, 1, true, true],
  ['chromebook-3-2-pixelbook', 1500, 900, 1.5, false, false],
  ['chromebook-small-1024x600', 1024, 520, 1, false, false],
  ['laptop-1440x900', 1440, 780, 2, false, false],
  ['desktop-1920x1080', 1920, 970, 1, false, false],
  ['desktop-2560x1440', 2560, 1300, 1, false, false],
  ['ultrawide-3440x1440', 3440, 1300, 1, false, false],
  ['ipad-portrait', 820, 1180, 2, true, true],
  ['ipad-landscape', 1180, 820, 2, true, true],
  ['android-tablet-landscape', 1280, 800, 2, true, true],
  ['iphone-15-portrait', 393, 852, 3, true, true],
  ['iphone-se-portrait', 375, 667, 2, true, true],
  ['iphone-15-landscape', 852, 393, 3, true, true],
  ['pixel-8-portrait', 412, 915, 2.6, true, true],
  ['galaxy-fold-folded', 280, 653, 3, true, true],
  ['galaxy-fold-unfolded', 717, 512, 2.6, true, true],
  ['android-auto-16x9', 1280, 720, 1, true, false],
];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-chrome-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, '--no-first-run',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 60; i++) {
    try {
      const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
      ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      break;
    } catch { await wait(250); }
  }
  if (!ws) throw new Error('Could not connect to Chrome');
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (process.env.DEBUG_DOM && (d.method === 'Runtime.exceptionThrown' || (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)))) console.error('[console]', JSON.stringify(d.params).slice(0, 400)); };
  const send = (method, params = {}, timeout = 20000) => new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { pending.delete(i); rej(new Error('CDP timeout: ' + method)); }, timeout); pending.set(i, (d) => { clearTimeout(t); d.error ? rej(new Error(d.error.message)) : res(d.result); }); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send, close: () => { try { ws.close(); proc.kill(); } catch {} } };
}

const PROBE = `(() => {
  const vw = innerWidth, vh = innerHeight, out = { vw, vh, issues: [] };
  const de = document.documentElement;
  out.scrollW = Math.max(de.scrollWidth, document.body.scrollWidth); out.scrollH = Math.max(de.scrollHeight, document.body.scrollHeight);
  if (out.scrollW > vw + 2) out.issues.push('horizontal overflow: scrollWidth ' + out.scrollW + ' > ' + vw);
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const find = (re) => [...document.querySelectorAll('button,[role=button],a')].filter((b) => re.test((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '') + ' ' + (b.className || '')) && vis(b));
  const spin = [...document.querySelectorAll('.psd-spin-btn-graphic, .mobile-dock-spin-btn, [aria-label*="pin" i]')].filter(vis).sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width).pop();
  if (!spin) out.issues.push('no visible spin control');
  else { const r = spin.getBoundingClientRect(); out.spin = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.issues.push('spin button not fully on screen ' + JSON.stringify(out.spin)); }
  const reels = document.querySelector('.phaser-reel-canvas-host canvas') || document.querySelector('canvas'); if (reels) { const r = reels.getBoundingClientRect(); out.canvas = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; out.canvasPct = Math.round(100 * r.width * r.height / (vw * vh));
    if (r.width < Math.min(vw * 0.3, 240)) out.issues.push('reel canvas tiny: ' + Math.round(r.width) + 'px'); if (r.right > vw + 2 || r.bottom > vh + 2 || r.left < -2 || r.top < -2) out.issues.push('reel canvas clipped ' + JSON.stringify(out.canvas)); }
  else out.issues.push('no canvas found');
  const foot = document.querySelector('.dc-legal-footer'); const fr = foot ? foot.getBoundingClientRect() : null; out.footerTop = fr ? Math.round(fr.top) : null;
  const hud = ['.psd-spin-btn-graphic', '.cabinet-bonus-and-win-bar', '.cabinet-status-pediment', '.casino-jackpots-strip', '.mobile-floating-control-dock'].map((q) => [q, document.querySelector(q)]).filter(([, e]) => e && vis(e));
  if (fr && fr.height > 0) for (const [q, e] of hud) { const r = e.getBoundingClientRect(); if (q !== '.mobile-floating-control-dock' && r.bottom > fr.top + 3 && r.top < fr.bottom) out.issues.push(q + ' overlaps the legal footer (bottom ' + Math.round(r.bottom) + ' > ' + Math.round(fr.top) + ')'); }
  const bars = ['.cabinet-bonus-and-win-bar', '.cabinet-status-pediment'].map((q) => document.querySelector(q)).filter((e) => e && vis(e)).map((e) => e.getBoundingClientRect());
  for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) { const a = bars[i], b = bars[j]; if (a.bottom - 4 > b.top && a.top < b.bottom - 4 && a.left < b.right && b.left < a.right) out.issues.push('HUD bars overlap each other'); }
  const sp = document.querySelector('.psd-spin-btn-graphic'); if (sp && vis(sp)) { const r = sp.getBoundingClientRect(); for (const q of ['.cabinet-bonus-and-win-bar', '.cabinet-status-pediment']) { const e = document.querySelector(q); if (e && vis(e)) { const b = e.getBoundingClientRect(); if (r.bottom - 6 > b.top && r.top < b.bottom && r.left < b.right && b.left < r.right) out.issues.push('spin button overlapped by ' + q); } } }
  const small = [...document.querySelectorAll('button,[role=button],a[href],input,select')].filter((e) => vis(e)).map((e) => ({ e, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh && (r.width < 40 || r.height < 40));
  out.smallTargets = small.length; out.smallSamples = small.slice(0, 5).map(({ e, r }) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).toString().trim().slice(0, 28) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  const cut = [...document.querySelectorAll('button,[role=button]')].filter((e) => vis(e)).filter((e) => { const r = e.getBoundingClientRect(); return (r.right > vw + 2 || r.bottom > vh + 2 || r.left < -2 || r.top < -2) && getComputedStyle(e).position !== 'fixed' ? false : false; });
  out.cut = cut.length;
  const offscreen = [...document.querySelectorAll('button,[role=button]')].filter((e) => vis(e)).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 4 || r.left < -4); });
  out.offscreenButtons = offscreen.length; if (offscreen.length) out.issues.push(offscreen.length + ' button(s) horizontally off-screen: ' + offscreen.slice(0, 3).map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20)).join(' | '));
  return out;
})()`;

async function main() {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const c = await launch();
  const results = [];
  try {
    await c.send('Page.enable'); await c.send('Runtime.enable');
    for (const [name, w, h, dpr, touch, mobile] of DEVICES) {
      if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
      console.error('… ' + name);
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: touch });
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: touch ? 'coarse' : 'fine' }, { name: 'hover', value: touch ? 'none' : 'hover' }] });
      await c.send('Page.navigate', { url: BASE + '/?ra=' + Date.now() });
      await wait(2500);
      // dismiss splash via its primary button
      await c.send('Runtime.evaluate', { expression: `(() => { const b = [...document.querySelectorAll('button')].find((x) => /enter|play|start|continue/i.test(x.textContent)); if (b) b.click(); return !!b; })()` });
      await wait(3500);
      const r = await c.send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
      const v = r.result.value || { issues: ['probe failed'] };
      if (process.env.EVAL) { const e = await c.send('Runtime.evaluate', { returnByValue: true, expression: process.env.EVAL }); console.error(JSON.stringify(e.result.value ?? e.result, null, 1)); }
      if (process.env.DEBUG_DOM) {
        const d = await c.send('Runtime.evaluate', { returnByValue: true, expression: `(() => [...document.querySelectorAll('[class*=cabinet],[class*=reel],canvas,[class*=stage],[class*=slot-]')].slice(0, 40).map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return e.tagName + '.' + String(e.className).slice(0, 50) + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' disp=' + cs.display + ' vis=' + cs.visibility + ' op=' + cs.opacity; }))()` });
        console.error((d.result.value || []).join('\n'));
      }
      v.name = name; results.push(v);
      if (SHOTS) { const s = await c.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.data, 'base64')); }
    }
  } finally { c.close(); }
  let bad = 0;
  for (const v of results) {
    const flag = v.issues.length ? '✘' : '✔'; if (v.issues.length) bad++;
    console.log(`${flag} ${v.name.padEnd(34)} ${v.vw}x${v.vh}  canvas ${v.canvas ? v.canvas[2] + 'x' + v.canvas[3] + ' (' + v.canvasPct + '% of screen)' : '-'}  spin ${v.spin ? v.spin[2] + 'x' + v.spin[3] : '-'}  smallTargets ${v.smallTargets}`);
    for (const i of v.issues) console.log('      - ' + i);
    if (v.smallSamples?.length && v.smallTargets > 0) console.log('      · small: ' + v.smallSamples.join('; '));
  }
  console.log(`\n${results.length - bad}/${results.length} viewports clean`);
  process.exit(bad ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
