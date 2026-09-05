const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, shell, Menu, protocol, net } = require('electron');
const { exec, spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { scanGames } = require('./src/scanner');

let coverDir = '';
let mainWindow = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ghcover',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0d0f13',
    autoHideMenuBar: true,
    title: 'GameHub',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });
  win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  coverDir = path.join(app.getPath('userData'), 'covers');
  fs.mkdirSync(coverDir, { recursive: true });

  protocol.handle('ghcover', request => {
    try {
      const url = new URL(request.url);
      const key = path.basename(decodeURIComponent(url.pathname));
      const resolved = path.resolve(coverDir, key);
      const base = path.resolve(coverDir);
      if (!resolved.startsWith(base + path.sep)) {
        return new Response('forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(resolved).toString());
    } catch (err) {
      return new Response('not found', { status: 404 });
    }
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

ipcMain.handle('gamehub:scan', async () => {
  try {
    const data = await scanGames({ coverDir });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('gamehub:launch', async (event, payload) => {
  const uri = typeof payload === 'string' ? payload : (payload && payload.uri);
  const command = payload && typeof payload === 'object' ? payload.command : '';
  const executable = payload && typeof payload === 'object' ? payload.executable : '';
  if (!uri && !command && !executable) {
    return { ok: false, error: 'empty launch target' };
  }
  try {
    if (executable) {
      if (!path.isAbsolute(executable) || !fs.existsSync(executable)) {
        return { ok: false, error: 'executable not found' };
      }
      const child = spawn(executable, [], { detached: true, windowsHide: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    }
    if (command) {
      const child = exec(command, {
        windowsHide: true
      });
      child.on('error', err => {
        console.error('launch command failed:', err);
      });
      child.unref();
      return { ok: true };
    }
    await shell.openExternal(uri);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('gamehub:openPath', async (event, target) => {
  if (!target || typeof target !== 'string') {
    return { ok: false };
  }
  try {
    const errorMessage = await shell.openPath(target);
    return errorMessage ? { ok: false, error: errorMessage } : { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});
