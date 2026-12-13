const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => handler => {
  if (typeof handler === 'function') ipcRenderer.on(channel, (_, value) => handler(value));
};

contextBridge.exposeInMainWorld('studio', {
  settings: () => ipcRenderer.invoke('settings:read'),
  saveSettings: settings => ipcRenderer.send('settings:write', settings),
  openBoard: () => ipcRenderer.invoke('board:open'),
  saveBoard: (board, choose) => ipcRenderer.invoke('board:save', board, choose),
  clearBoardPath: () => ipcRenderer.send('board:clear-path'),
  pickGIF: target => ipcRenderer.invoke('gif:pick', target),
  restoreGIF: () => ipcRenderer.invoke('gif:restore'),
  confirmGIF: key => ipcRenderer.send('gif:confirm', key),
  clearGIF: () => ipcRenderer.send('gif:clear'),
  asset: (kind, month) => ipcRenderer.invoke('media:asset', kind, month),
  displays: () => ipcRenderer.invoke('output:list'),
  setOutput: id => ipcRenderer.invoke('output:set', id),
  frame: frame => ipcRenderer.send('output:frame', frame),
  onDisplays: listen('output:displays'),
  onFrame: listen('output:paint'),
  setDirty: value => ipcRenderer.send('board:dirty', value),
  reportSmoke: results => ipcRenderer.send('smoke:results', results),
});
