const { app, BrowserWindow, screen, shell, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');

let mainWindow = null;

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
    path.join(__dirname, '..', 'dist', 'icons', 'icon-512.png'),
    path.join(__dirname, '..', 'public', 'icons', 'icon-512.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  const winWidth = Math.min(1440, Math.floor(width * 0.92));
  const winHeight = Math.min(972, Math.floor(height * 0.92));
  const isMac = process.platform === 'darwin';
  const iconPath = resolveAppIcon();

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
      webviewTag: false
    }
  });

  const isDev = process.env.NODE_ENV === 'development';
  const devUrl = process.env.ELECTRON_DEV_URL || 'http://localhost:5173';
  const prodPath = path.join(__dirname, '..', 'dist', 'index.html');
  const allowedProdUrl = pathToFileURL(prodPath).href;
  let allowedDevOrigin = null;
  try {
    allowedDevOrigin = new URL(devUrl).origin;
  } catch {
    allowedDevOrigin = 'http://localhost:5173';
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open verified external https links in the user's system browser instead of Electron popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url, isDev)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  // Block untrusted in-window navigations so the app sandbox cannot be escaped or spoofed
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const isAllowedLocal = isDev
      ? (() => {
          try {
            return new URL(targetUrl).origin === allowedDevOrigin;
          } catch {
            return false;
          }
        })()
      : targetUrl === allowedProdUrl || targetUrl.startsWith(`${allowedProdUrl}#`) || targetUrl.startsWith(`${allowedProdUrl}?`);

    if (!isAllowedLocal) {
      event.preventDefault();
      if (isSafeExternalUrl(targetUrl, isDev)) {
        shell.openExternal(targetUrl).catch(() => {});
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

  if (isDev) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(prodPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Enforce least-privilege OS permissions inside the Electron shell
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = permission === 'fullscreen' || permission === 'geolocation';
    callback(allowed);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
