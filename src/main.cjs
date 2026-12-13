const { app, BrowserWindow, screen, protocol, ipcMain, dialog, powerSaveBlocker, Menu } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

protocol.registerSchemesAsPrivileged([{ scheme: 'led', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const smoke = process.argv.includes('--smoke-test');
const webRoot = path.join(__dirname, 'web');
const assets = path.join(__dirname, '..', 'assets');
const publicFiles = new Set(['index.html', 'output.html', 'style.css', 'editor.mjs', 'output.mjs', 'pixels.mjs', 'gif.mjs', 'model.mjs']);
const placementKeys = ['clock', 'date', 'background', 'font', 'color', 'outline', 'seconds', 'showDate', 'warning',
  'shape', 'gifScale', 'backgroundScale', 'clockVisible', 'soundMonth', 'volume'];
let model, editor, output, selectedDisplay, wanted = false, outputName, blocker, frame, dirty = false;
let boardPath, customGIF, pendingGIF, prefs = {}, preferenceFile, saveChain = Promise.resolve();

function readPrefs() {
  return fs.readFile(preferenceFile, 'utf8').then(source => JSON.parse(source)).catch(() => ({}));
}

async function atomicFile(file, value) {
  const temp = path.join(path.dirname(file), '.' + path.basename(file) + '.' + randomUUID());
  try {
    await fs.writeFile(temp, value);
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

function savePrefs() {
  if (smoke) return;
  const data = JSON.stringify({ ...prefs, customGIF });
  saveChain = saveChain.catch(() => {}).then(() => atomicFile(preferenceFile, data));
  saveChain.catch(error => console.error('Settings save:', error.message));
}

function fromEditor(event) { return editor && !editor.isDestroyed() && event.sender === editor.webContents; }
function senderOK() { return { contextIsolation: true, sandbox: true, nodeIntegration: false,
  preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }; }

function secure(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
}

function available() {
  const list = screen.getAllDisplays().filter(display => display.id !== -1 && display.id !== -10);
  const control = list.find(display => display.internal) ?? screen.getPrimaryDisplay();
  return { control, list: list.filter(display => display.id !== control.id) };
}

function outputInfo() {
  const list = available().list;
  return {
    displays: list.map(d => ({ id: d.id, label: d.label || `ディスプレイ ${d.id}` })),
    active: output != null && !output.isDestroyed(), wanted, selected: selectedDisplay,
  };
}

function publishDisplays() {
  if (editor && !editor.isDestroyed()) editor.webContents.send('output:displays', outputInfo());
}

function closeOutput() {
  if (output && !output.isDestroyed()) output.destroy();
  output = null;
  if (blocker !== undefined) powerSaveBlocker.stop(blocker);
  blocker = undefined;
}

function keepEditor(control) {
  if (screen.getDisplayMatching(editor.getBounds()).id === control.id) return;
  const area = control.workArea;
  const current = editor.getBounds();
  const width = Math.min(current.width, area.width);
  const height = Math.min(current.height, area.height);
  editor.setBounds({ x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2), width, height });
}

async function present(display, control) {
  closeOutput();
  keepEditor(control);
  const win = new BrowserWindow({ ...display.bounds, frame: false, show: false, movable: false,
    resizable: false, skipTaskbar: true, focusable: false, fullscreenable: false,
    useContentSize: true, backgroundColor: '#000000', webPreferences: senderOK() });
  output = win;
  secure(win);
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  try { await win.loadURL('led://studio/output.html'); }
  catch (error) {
    if (win.isDestroyed() || output !== win) return;
    throw error;
  }
  if (win.isDestroyed() || output !== win) return;
  win.setBounds(display.bounds);
  win.showInactive();
  if (frame) win.webContents.send('output:paint', frame);
  blocker = powerSaveBlocker.start('prevent-display-sleep');
}

async function screensChanged() {
  const { control, list } = available();
  const same = list.find(display => display.id === selectedDisplay)
    ?? (wanted && outputName ? list.find(display => display.label === outputName) : undefined);
  const before = selectedDisplay;
  selectedDisplay = same?.id ?? (wanted ? null : list[0]?.id ?? null);
  if (wanted && same) {
    if (!output || output.isDestroyed() || same.id !== before) {
      try { await present(same, control); } catch (error) { closeOutput(); console.error(error.message); }
    } else {
      keepEditor(control);
      output.setBounds(same.bounds);
    }
  } else if (wanted) {
    closeOutput();
  }
  publishDisplays();
}

function registerIPC() {
  ipcMain.handle('settings:read', event => fromEditor(event) ? prefs : {});
  ipcMain.on('settings:write', (event, settings) => {
    if (!fromEditor(event) || !settings || typeof settings !== 'object') return;
    prefs = Object.fromEntries(placementKeys.filter(key => Object.hasOwn(settings, key)).map(key => [key, settings[key]]));
    savePrefs();
  });
  ipcMain.handle('output:list', event => fromEditor(event) ? outputInfo() : null);
  ipcMain.handle('output:set', async (event, id) => {
    if (!fromEditor(event)) return null;
    if (id == null) {
      wanted = false;
      outputName = undefined;
      closeOutput();
      await screensChanged();
    } else {
      const { control, list } = available();
      const target = list.find(display => display.id === id);
      if (target) {
        wanted = true;
        selectedDisplay = target.id;
        outputName = target.label;
        try { await present(target, control); } catch (error) { closeOutput(); console.error(error.message); }
        publishDisplays();
      }
    }
    return outputInfo();
  });
  ipcMain.on('output:frame', (event, next) => {
    if (!fromEditor(event) || !Number.isInteger(next?.width) || !Number.isInteger(next?.height)
      || next.width < 1 || next.width > 336 || next.height < 1 || next.height > 189
      || !(next.data instanceof Uint8ClampedArray) || next.data.length !== next.width * next.height * 4) return;
    frame = next;
    if (output && !output.isDestroyed() && !output.webContents.isLoading()) output.webContents.send('output:paint', next);
  });
  ipcMain.handle('board:open', async event => {
    if (!fromEditor(event)) return null;
    const picker = await dialog.showOpenDialog(editor, { filters: [{ name: 'LED Dot Studio 作品', extensions: ['ledgrid'] }], properties: ['openFile'] });
    if (picker.canceled || !picker.filePaths[0]) return null;
    const file = picker.filePaths[0];
    if ((await fs.stat(file)).size > 1_000_000) throw new Error('作品ファイルが大きすぎます。');
    const board = model.parseBoard(await fs.readFile(file, 'utf8'));
    boardPath = file;
    return { board, title: path.basename(file) };
  });
  ipcMain.handle('board:save', async (event, board, choose) => {
    if (!fromEditor(event)) return null;
    const valid = model.parseBoard({ version: 1, board });
    let file = boardPath;
    if (!file || choose) {
      const picker = await dialog.showSaveDialog(editor, { defaultPath: file || '名称未設定.ledgrid',
        filters: [{ name: 'LED Dot Studio 作品', extensions: ['ledgrid'] }] });
      if (picker.canceled || !picker.filePath) return null;
      file = picker.filePath;
      if (!/\.ledgrid$/i.test(file)) file += '.ledgrid';
    }
    await atomicFile(file, JSON.stringify({ version: 1, board: valid }));
    boardPath = file;
    return path.basename(file);
  });
  ipcMain.on('board:clear-path', event => { if (fromEditor(event)) boardPath = undefined; });
  ipcMain.on('board:dirty', (event, value) => { if (fromEditor(event)) dirty = value === true; });
  ipcMain.handle('gif:pick', async (event, target) => {
    if (!fromEditor(event)) return null;
    const picker = await dialog.showOpenDialog(editor, { filters: [{ name: 'GIF', extensions: ['gif'] }], properties: ['openFile'] });
    if (picker.canceled || !picker.filePaths[0]) return null;
    const file = picker.filePaths[0];
    const gif = await readGIF(file);
    if (target === 'background') {
      pendingGIF = { file, key: randomUUID() };
      gif.key = pendingGIF.key;
    }
    return gif;
  });
  ipcMain.handle('gif:restore', async event => {
    if (!fromEditor(event) || !customGIF) return null;
    try { return await readGIF(customGIF); } catch { return null; }
  });
  ipcMain.on('gif:confirm', (event, key) => {
    if (fromEditor(event) && pendingGIF && pendingGIF.key === key) {
      customGIF = pendingGIF.file;
      pendingGIF = undefined;
      savePrefs();
    }
  });
  ipcMain.on('gif:clear', event => {
    if (fromEditor(event)) { customGIF = undefined; pendingGIF = undefined; savePrefs(); }
  });
  ipcMain.handle('media:asset', async (event, kind, month) => {
    if (!fromEditor(event)) return null;
    if (kind === 'christmas') return { data: await fs.readFile(path.join(assets, 'christmas.gif')), title: 'クリスマスのそり.gif' };
    if (!Number.isInteger(month) || month < 1 || month > 12) return null;
    const number = String(month).padStart(2, '0');
    if (kind === 'gif') return { data: await fs.readFile(path.join(assets, 'gif', number + '.gif')),
      title: number + '_' + model.months[month - 1] + '.gif' };
    if (kind === 'sound') return fs.readFile(path.join(assets, 'sound', number + '.wav'));
    return null;
  });
}

async function readGIF(file) {
  if ((await fs.stat(file)).size > 60_000_000) throw new Error('GIFのファイルサイズが大きすぎます。');
  const data = await fs.readFile(file);
  if (!/^GIF8[79]a$/.test(data.subarray(0, 6).toString('ascii'))) throw new Error('GIF形式のファイルを選んでください。');
  return { data, title: path.basename(file) };
}

app.whenReady().then(async () => {
  model = await import('./model.mjs');
  preferenceFile = path.join(app.getPath('userData'), 'display-settings.json');
  await fs.mkdir(path.dirname(preferenceFile), { recursive: true });
  const saved = smoke ? {} : await readPrefs();
  if (saved && typeof saved === 'object') { ({ customGIF, ...prefs } = saved); }
  protocol.handle('led', async request => {
    const url = new URL(request.url);
    const file = url.pathname.slice(1);
    if (url.hostname !== 'studio' || !publicFiles.has(file)) return new Response(null, { status: 404 });
    const location = file === 'model.mjs' ? path.join(__dirname, file) : path.join(webRoot, file);
    const contentType = { '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css' }[path.extname(file)];
    return new Response(await fs.readFile(location), { headers: { 'Content-Type': contentType + '; charset=utf-8' } });
  });
  registerIPC();
  Menu.setApplicationMenu(null);
  editor = new BrowserWindow({ width: 1190, height: 760, minWidth: 810, minHeight: 580,
    show: false, title: 'LED Dot Studio', backgroundColor: '#10151e', webPreferences: senderOK() });
  secure(editor);
  editor.on('close', event => {
    if (dirty && !smoke && dialog.showMessageBoxSync(editor, {
      type: 'warning', buttons: ['キャンセル', '閉じる'], defaultId: 0, cancelId: 0,
      message: '作品に保存していない変更があります。'
    }) === 0) { event.preventDefault(); return; }
    closeOutput();
  });
  editor.once('ready-to-show', () => { if (!smoke) editor.show(); });
  editor.webContents.on('render-process-gone', (_, info) => { if (smoke) { console.error(info); app.exit(1); } });
  if (smoke) {
    ipcMain.on('smoke:results', (event, result) => {
      if (!fromEditor(event)) return;
      console.log(JSON.stringify(result));
      app.exit(result?.ok === true ? 0 : 1);
    });
    setTimeout(() => { console.error('Renderer did not finish startup checks'); app.exit(1); }, 30_000).unref();
  }
  await editor.loadURL('led://studio/index.html' + (smoke ? '?smoke' : ''));
  for (const signal of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(signal, screensChanged);
  await screensChanged();
}).catch(error => { console.error(error); app.exit(1); });

app.on('window-all-closed', () => {
  closeOutput();
  saveChain.finally(() => app.quit()).catch(() => app.quit());
});
