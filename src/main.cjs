const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { FORMATS, probe, convert, friendlyError, CancelledError } = require('./engine.cjs');

let window, directory, controller, batchPromise;
let busy = false, closing = false;
const records = new Map();
const pageURL = pathToFileURL(path.join(__dirname, 'index.html')).href;
const binaries = () => app.isPackaged
  ? { ffmpeg: path.join(process.resourcesPath, 'bin/ffmpeg.exe'), ffprobe: path.join(process.resourcesPath, 'bin/ffprobe.exe') }
  : { ffmpeg: require('ffmpeg-static'), ffprobe: require('ffprobe-static').path };
const emit = event => { if (window && !window.isDestroyed()) window.webContents.send('conversion:event', event); };

function handle(name, handler) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame?.url !== pageURL) throw new Error('不可信的请求来源');
    return handler(...args);
  });
}
async function importPaths(paths) {
  if (busy) throw new Error('请等待当前转换结束后再添加视频。');
  if (!Array.isArray(paths) || paths.length > 500 || paths.some(p => typeof p !== 'string' || !path.isAbsolute(p))) throw new Error('无效的文件列表');
  const result = [];
  for (const file of [...new Set(paths)]) {
    const existing = [...records.values()].find(r => r.path.toLowerCase() === file.toLowerCase());
    if (existing) { result.push(existing.public); continue; }
    const id = randomUUID();
    const item = { id, name: path.basename(file), size: 0, duration: 0, codecs: '', resolution: '', tracks: '', error: '' };
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) throw new Error('请选择视频文件');
      item.size = stat.size;
      const info = await probe(binaries().ffprobe, file);
      const video = info.streams.filter(s => s.codec_type === 'video');
      const audio = info.streams.filter(s => s.codec_type === 'audio');
      item.duration = Number(info.format.duration) || 0;
      item.codecs = [...new Set([...video, ...audio].map(s => s.codec_name?.toUpperCase() || '未知'))].join(' / ');
      item.resolution = video[0] ? `${video[0].width} × ${video[0].height}` : '';
      item.tracks = `${video.length} 视频 · ${audio.length} 音频`;
      item.extraTracks = info.streams.filter(s => !['video', 'audio'].includes(s.codec_type)).length;
    } catch (error) { item.error = friendlyError(error, 'mp4'); }
    records.set(id, { path: file, public: item, output: null });
    result.push(item);
  }
  return result;
}

app.whenReady().then(() => {
  directory = app.getPath('downloads');
  window = new BrowserWindow({
    width: 1160, height: 850, minWidth: 840, minHeight: 640,
    title: '帧存 FrameKeep', backgroundColor: '#101415', autoHideMenuBar: true, show: process.env.FRAMEKEEP_TEST !== '1',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      offscreen: process.env.FRAMEKEEP_TEST === '1', backgroundThrottling: process.env.FRAMEKEEP_TEST !== '1'
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('close', async event => {
    if (!busy || closing) return;
    event.preventDefault();
    const { response } = await dialog.showMessageBox(window, { type: 'question', title: '退出帧存', message: '仍有视频正在转换', detail: '退出会取消当前转换和剩余队列，已完成的结果会保留。', buttons: ['继续转换', '取消并退出'], defaultId: 0, cancelId: 0 });
    if (response === 1) { closing = true; controller?.abort(); await batchPromise; window.destroy(); }
  });

  handle('app:info', () => ({ version: app.getVersion(), directory, busy }));
  handle('files:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: '添加视频', properties: ['openFile', 'multiSelections'],
      filters: [{ name: '视频文件（含 QuickTime .qt / .mov）', extensions: ['qt', 'mov', 'mvo', 'mp4', 'mkv', 'webm', 'avi', 'ts', 'm2ts', 'mts', 'm4v', 'flv', 'wmv', 'mpg', 'mpeg', '3gp'] }, { name: '所有文件', extensions: ['*'] }]
    });
    return result.canceled ? [] : importPaths(result.filePaths);
  });
  handle('files:drop', importPaths);
  handle('files:remove', id => { if (!busy) records.delete(id); });
  handle('directory:choose', async () => {
    if (busy) return directory;
    const result = await dialog.showOpenDialog(window, { title: '选择结果保存文件夹', defaultPath: directory, properties: ['openDirectory', 'createDirectory'] });
    if (!result.canceled) directory = result.filePaths[0];
    return directory;
  });
  handle('directory:open', () => shell.openPath(directory));
  handle('output:show', id => { const record = records.get(id); if (record?.output) shell.showItemInFolder(record.output); });
  handle('conversion:cancel', () => { controller?.abort(); });
  handle('conversion:start', options => {
    if (busy) throw new Error('已有转换正在运行');
    if (!options || !Object.hasOwn(FORMATS, options.format) || !Array.isArray(options.ids) || !options.ids.length || options.ids.length > 500) throw new Error('无效的转换选项');
    const ids = [...new Set(options.ids)];
    if (ids.some(id => !records.has(id) || records.get(id).public.error)) throw new Error('队列包含无效文件');
    const format = options.format;
    const preserveExtra = options.preserveExtra === true;
    const outputDirectory = directory;
    busy = true; controller = new AbortController();
    const signal = controller.signal;
    batchPromise = (async () => {
      let completed = 0, failed = 0;
      emit({ type: 'batch-start', ids, format });
      try {
        for (const id of ids) {
          if (signal.aborted) break;
          const record = records.get(id);
          emit({ type: 'job-start', id });
          try {
            const result = await convert({
              ...binaries(), input: record.path, directory: outputDirectory, format, preserveExtra, signal,
              onProgress: progress => emit({ type: 'progress', id, progress }),
              onPhase: phase => emit({ type: 'phase', id, phase })
            });
            record.output = result.output;
            completed++;
            emit({ type: 'job-done', id, output: result.output, size: result.size });
          } catch (error) {
            if (error instanceof CancelledError) { emit({ type: 'job-cancelled', id }); break; }
            failed++;
            emit({ type: 'job-error', id, message: friendlyError(error, format), details: (error.details || error.message).slice(-12000) });
          }
        }
      } finally {
        busy = false; controller = null;
        emit({ type: 'batch-done', completed, failed, cancelled: signal.aborted });
      }
    })();
    return { started: true };
  });
  window.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  if (busy && !closing) { event.preventDefault(); closing = true; controller?.abort(); batchPromise.finally(() => app.quit()); }
});
