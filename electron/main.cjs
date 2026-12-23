const { app, BrowserWindow, screen, shell, session } = require('electron');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');

let mainWindow = null;
let localServer = null;
let localOrigin = null;

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const FALLBACK_REMOTE_API = process.env.ELECTRON_API_URL || 'https://oopsiwon.com';
const MAX_API_BODY = 256 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function isSafeExternalUrl(rawUrl, isDev) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol === 'https:') return true;
    if (isDev && parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function resolveAppIcon() {
  const candidates = [
    path.join(DIST_DIR, 'icons', 'icon-512.png'),
    path.join(__dirname, '..', 'public', 'icons', 'icon-512.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function loadEmbeddedApiRouter() {
  if (process.env.ELECTRON_API_URL) return null;
  const routerPath = path.resolve(__dirname, '..', 'server', 'apiRouter.js');
  if (!fs.existsSync(routerPath)) return null;
  try {
    const mod = await import(pathToFileURL(routerPath).href);
    const ApiRouter = mod.ApiRouter || mod.default;
    if (!ApiRouter) return null;
    return new ApiRouter();
  } catch (err) {
    console.warn('[Electron] Embedded ApiRouter unavailable; falling back to remote API proxy:', err?.message || err);
    return null;
  }
}

function proxyApiRequest(req, res, pathnameWithSearch, bodyBuf) {
  let targetUrl;
  try {
    targetUrl = new URL(pathnameWithSearch, FALLBACK_REMOTE_API);
  } catch {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, error: { code: 'BAD_API_TARGET', message: 'Invalid API endpoint.' } }));
    return;
  }
  const client = targetUrl.protocol === 'https:' ? https : http;
  const fwdHeaders = { ...req.headers, host: targetUrl.host };
  delete fwdHeaders.origin;
  delete fwdHeaders.referer;

  const proxyReq = client.request(
    targetUrl,
    { method: req.method, headers: fwdHeaders },
    (proxyRes) => {
      const outHeaders = { ...proxyRes.headers };
      delete outHeaders['content-security-policy'];
      res.writeHead(proxyRes.statusCode || 502, outHeaders);
      proxyRes.pipe(res);
    }
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: { code: 'NETWORK', message: 'Cannot reach API server.' } }));
    }
  });
  if (bodyBuf && bodyBuf.length > 0) proxyReq.write(bodyBuf);
  proxyReq.end();
}

/**
 * Starts a loopback-only HTTP server (127.0.0.1:<ephemeralPort>) serving `dist/`
 * and handling `/api/*` via either the local embedded ApiRouter or remote proxy.
 * This ensures every root-relative `/assets/*` script, CSS, WebP, audio, and API call
 * works identically to web production instead of breaking under `file://`.
 */
async function startLocalDesktopServer() {
  if (localServer && localOrigin) return localOrigin;

  const apiRouter = await loadEmbeddedApiRouter();

  localServer = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(urlObj.pathname || '/');

    if (pathname.startsWith('/api/')) {
      const chunks = [];
      let size = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_API_BODY) {
          aborted = true;
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end('{"success":false,"error":{"code":"TOO_LARGE","message":"Payload too large."}}');
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', async () => {
        if (aborted) return;
        const bodyBuf = Buffer.concat(chunks);
        if (apiRouter) {
          try {
            const response = await apiRouter.handleRequest(
              req.method,
              pathname + urlObj.search,
              req.headers,
              bodyBuf.toString('utf8'),
              {},
              { ip: '127.0.0.1' }
            );
            res.writeHead(response.status, response.headers);
            res.end(response.body !== null ? JSON.stringify(response.body) : undefined);
          } catch (err) {
            console.error('[Electron API error]', err);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end('{"success":false,"error":{"code":"INTERNAL","message":"Internal error."}}');
          }
        } else {
          proxyApiRequest(req, res, pathname + urlObj.search, bodyBuf);
        }
      });
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    let filePath = path.resolve(DIST_DIR, relPath);
    const relCheck = path.relative(DIST_DIR, filePath);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
      // SPA fallback for client routes (never swallow missing static asset files)
      if (path.extname(relPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ext === '.html' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600',
    };

    const stream = fs.createReadStream(filePath);
    stream.on('open', () => {
      res.writeHead(200, headers);
      stream.pipe(res);
    });
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
    });
  });

  await new Promise((resolve, reject) => {
    localServer.once('error', reject);
    localServer.listen(0, '127.0.0.1', () => {
      const addr = localServer.address();
      localOrigin = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  return localOrigin;
}

async function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  const winWidth = Math.min(1440, Math.floor(width * 0.92));
  const winHeight = Math.min(972, Math.floor(height * 0.92));
  const isMac = process.platform === 'darwin';
  const iconPath = resolveAppIcon();

  const isDev = process.env.NODE_ENV === 'development';
  const devUrl = process.env.ELECTRON_DEV_URL || 'http://localhost:5173';
  const targetUrl = isDev ? devUrl : await startLocalDesktopServer();
  let allowedOrigin = null;
  try {
    allowedOrigin = new URL(targetUrl).origin;
  } catch {
    allowedOrigin = targetUrl;
  }

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 680,
    minHeight: 540,
    show: false,
    title: "Egypt Slots: Pharaoh's Chakra Dynasty - DC Enterprises",
    backgroundColor: '#05070e',
    autoHideMenuBar: true,
    ...(iconPath ? { icon: iconPath } : {}),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 14, y: 12 },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  let shown = false;
  const showSafely = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.show();
  };
  mainWindow.once('ready-to-show', showSafely);
  setTimeout(showSafely, 1500);

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Electron] Failed to load ${validatedURL}: (${errorCode}) ${errorDescription}`);
    showSafely();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Electron] Renderer process exited unexpectedly:', details);
  });

  // Open verified external https links in the user's system browser instead of Electron popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url, isDev)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  // Block untrusted in-window navigations so the app sandbox cannot be escaped or spoofed
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    const isAllowedLocal = (() => {
      try {
        return new URL(navUrl).origin === allowedOrigin;
      } catch {
        return false;
      }
    })();

    if (!isAllowedLocal) {
      event.preventDefault();
      if (isSafeExternalUrl(navUrl, isDev)) {
        shell.openExternal(navUrl).catch(() => {});
      }
    }
  });

  // F11 fullscreen toggle on Windows & Linux desktop
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && mainWindow) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    }
  });

  if (process.env.ELECTRON_SMOKE_TEST === '1') {
    mainWindow.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const probe = await mainWindow.webContents.executeJavaScript(`(() => {
          const root = document.getElementById('root');
          const pre = document.getElementById('preboot-splash');
          const imgs = Array.from(document.querySelectorAll('img')).map((i) => ({ src: i.getAttribute('src'), complete: i.complete, w: i.naturalWidth }));
          return {
            url: location.href,
            title: document.title,
            rootChildCount: root ? root.children.length : 0,
            rootHtmlLen: root ? root.innerHTML.length : 0,
            hasPreboot: Boolean(pre),
            loadedImgs: imgs.filter((x) => x.complete && x.w > 0).length,
            totalImgs: imgs.length,
            isDesktop: Boolean(window.electronPlatform && window.electronPlatform.isDesktop),
          };
        })()`);
        console.log('ELECTRON_SMOKE_RESULT=' + JSON.stringify(probe));
      } catch (err) {
        console.error('ELECTRON_SMOKE_ERROR=' + (err?.message || err));
      } finally {
        app.quit();
      }
    });
  }

  await mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Enforce least-privilege OS permissions inside the Electron shell
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = permission === 'fullscreen' || permission === 'geolocation';
    callback(allowed);
  });

  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (localServer) {
    try {
      localServer.close();
    } catch {}
    localServer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
