const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('framekeep', {
  info: () => ipcRenderer.invoke('app:info'),
  chooseFiles: () => ipcRenderer.invoke('files:choose'),
  dropFiles: files => ipcRenderer.invoke('files:drop', Array.from(files).map(file => webUtils.getPathForFile(file)).filter(Boolean)),
  removeFile: id => ipcRenderer.invoke('files:remove', id),
  chooseDirectory: () => ipcRenderer.invoke('directory:choose'),
  openDirectory: () => ipcRenderer.invoke('directory:open'),
  showOutput: id => ipcRenderer.invoke('output:show', id),
  start: options => ipcRenderer.invoke('conversion:start', options),
  cancel: () => ipcRenderer.invoke('conversion:cancel'),
  onEvent: callback => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('conversion:event', listener);
    return () => ipcRenderer.removeListener('conversion:event', listener);
  }
});
