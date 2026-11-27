const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('memo', {
  onCommand: callback => ipcRenderer.on('menu-action', (_, command, target) => callback(command,target)),
  showSelectionMenu: (range, revision) => ipcRenderer.send('selection-menu',{range,revision}),
  enableReadingBack: enabled => ipcRenderer.send('reading-back-enabled',enabled === true),
  revise: payload => ipcRenderer.invoke('revise',payload),
  cancelRevision: () => ipcRenderer.invoke('cancel-revision'),
  visit: address => ipcRenderer.invoke('visit',address),
  setPlain: value => ipcRenderer.invoke('set-plain',value),
  reviewDemo: () => ipcRenderer.invoke('review-demo'),
  newDocument: asPlain => ipcRenderer.invoke('new-document',asPlain === true),
  setReadingLock: value => ipcRenderer.send('reading-lock',value === true),
  initial: () => ipcRenderer.invoke('initial'),
  open: () => ipcRenderer.invoke('open'),
  discard: () => ipcRenderer.invoke('discard'),
  save: (body, as) => ipcRenderer.invoke('save', body, as)
});
