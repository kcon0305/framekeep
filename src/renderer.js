'use strict';
const api = window.framekeep;
const $ = id => document.getElementById(id);
const jobs = new Map();
let busy = false, importing = false, toastTimer;
const notes = {
  mp4: '支持 H.264／H.265、AAC 等编码。不兼容时会提示。',
  mov: '适合剪辑，支持 ProRes、PCM 等专业视频与音频编码。',
  mkv: '支持较多编码与轨道。MP4 不兼容时，可尝试此格式。',
  webm: '支持 VP8／VP9／AV1 + Vorbis／Opus。H.264 无法无损转入。',
  avi: '适合传统播放器。部分现代编码或复杂轨道不受支持。',
  ts: '支持 H.264／H.265 等。时间戳与封装开销可能变化。'
};
const currentFormat = () => document.querySelector('input[name="format"]:checked').value;
const size = bytes => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB']; let value = bytes / 1024, i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[i]}`;
};
const duration = seconds => {
  if (!seconds) return '时长未知';
  const total = Math.round(seconds), h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000); }
function element(tag, className, text) { const node = document.createElement(tag); node.className = className; if (text !== undefined) node.textContent = text; return node; }
function readyJobs() { return [...jobs.values()].filter(j => !j.error && j.state !== 'done'); }
function controls() {
  const locked = busy || importing;
  $('start').disabled = locked || !readyJobs().length || !api;
  $('start').querySelector('span').textContent = busy ? '正在转换…' : '开始无损转换';
  for (const id of ['clear', 'add-more', 'dropzone', 'choose-directory']) $(id).disabled = locked || !api;
  document.querySelectorAll('input').forEach(input => { input.disabled = locked || !api; });
  $('cancel').hidden = !busy;
  $('queue-count').textContent = jobs.size;
  const total = [...jobs.values()].reduce((sum, j) => sum + j.size, 0);
  $('queue-summary').textContent = jobs.size ? `${jobs.size} 个文件 · ${size(total)}` : '等待添加文件';
}
function render() {
  const queue = $('queue'); queue.replaceChildren();
  if (!jobs.size) {
    const empty = element('div', 'empty'); empty.append(element('span', 'empty-line'), element('p', '', '还没有添加视频'), element('span', '', '原文件保留，结果另存为新文件。')); queue.append(empty);
  }
  for (const job of jobs.values()) {
    const row = element('div', 'file-row'); row.dataset.id = job.id;
    const icon = element('span', 'file-icon', job.name.split('.').pop().slice(0, 5).toUpperCase());
    const content = element('div', 'file-content'); const name = element('div', 'file-name', job.name); name.title = job.name;
    const meta = element('div', 'file-meta', [size(job.size), job.resolution, duration(job.duration), job.codecs].filter(Boolean).join(' · '));
    meta.title = job.tracks || '';
    let message = job.error || job.message || '等待转换';
    if (job.state === 'queued') message = '已加入队列';
    if (job.state === 'cancelled') message = '已取消，可重新转换';
    if (job.state === 'done') message = `已保存 · ${size(job.outputSize)} · ${job.output.split(/[\\/]/).pop()}`;
    if (job.state === 'processing' && typeof job.progress === 'number') message += ` · ${Math.round(job.progress * 100)}%`;
    const status = element('div', `file-status ${job.error || job.state === 'error' ? 'error' : job.state === 'done' ? 'done' : ''}`, message);
    content.append(name, meta, status);
    if (job.extraTracks && job.state === 'ready') content.append(element('div', 'file-meta', `含 ${job.extraTracks} 条字幕／数据等附加轨道，请按需勾选保留。`));
    if (job.state === 'processing') {
      const bar = element('div', `progress-bar ${job.progress === null ? 'indeterminate' : ''}`);
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', `${job.name} 转换进度`);
      if (job.progress !== null) bar.setAttribute('aria-valuenow', Math.round((job.progress || 0) * 100));
      bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
      const fill = element('div', 'progress-fill'); fill.style.width = `${(job.progress || 0) * 100}%`; bar.append(fill); content.append(bar);
    }
    if (job.state === 'done') {
      const show = element('button', 'output-button', '在文件夹中查看 ↗'); show.type = 'button'; show.onclick = () => api.showOutput(job.id).catch(e => toast(e.message)); content.append(show);
    }
    if (job.details) {
      const detail = element('button', 'detail-button', '查看详情'); detail.type = 'button'; detail.onclick = () => { $('details-content').textContent = job.details; $('details-dialog').showModal(); }; content.append(detail);
    }
    const remove = element('button', 'remove-button', '×'); remove.type = 'button'; remove.setAttribute('aria-label', `移除 ${job.name}`); remove.disabled = busy || importing;
    remove.onclick = async () => { try { await api.removeFile(job.id); jobs.delete(job.id); render(); } catch (e) { toast(e.message); } };
    row.append(icon, content, remove); queue.append(row);
  }
  controls();
}
async function addFiles(action) {
  if (busy || importing || !api) return;
  importing = true; controls(); $('overall').textContent = '正在读取视频信息…';
  try {
    const items = await action();
    let added = 0;
    for (const item of items) if (!jobs.has(item.id)) { jobs.set(item.id, { ...item, state: item.error ? 'error' : 'ready', progress: 0 }); added++; }
    $('overall').textContent = readyJobs().length ? `准备好 ${readyJobs().length} 个视频` : '添加视频后即可开始';
    if (items.length && !added) toast('这些文件已经在队列中');
  } catch (error) { toast(error.message); $('overall').textContent = '读取失败，请重新添加文件'; }
  finally { importing = false; render(); }
}
if (api) {
  api.onEvent(event => {
    const job = jobs.get(event.id);
    switch (event.type) {
      case 'batch-start': busy = true; event.ids.forEach(id => { const item = jobs.get(id); if (item) { item.state = 'queued'; item.progress = 0; item.message = ''; item.details = ''; } }); $('overall').textContent = `正在转换为 ${event.format.toUpperCase()}`; break;
      case 'job-start': if (job) { job.state = 'processing'; job.progress = 0; job.message = '正在准备'; } break;
      case 'phase': if (job) job.message = event.phase; break;
      case 'progress': if (job) job.progress = event.progress; break;
      case 'job-done': if (job) { job.state = 'done'; job.output = event.output; job.outputSize = event.size; job.progress = 1; } break;
      case 'job-error': if (job) { job.state = 'error'; job.message = event.message; job.details = event.details; } break;
      case 'job-cancelled': if (job) job.state = 'cancelled'; break;
      case 'batch-done':
        busy = false;
        for (const item of jobs.values()) if (['queued', 'processing'].includes(item.state)) { item.state = 'ready'; item.message = ''; }
        $('overall').textContent = `${event.cancelled ? '已取消 · ' : ''}${event.completed} 个完成${event.failed ? ` · ${event.failed} 个失败，可更换格式重试` : ''}`;
        $('cancel').disabled = false;
        break;
    }
    render();
  });
  api.info().then(info => { $('version').textContent = info.version; $('directory-label').textContent = info.directory; $('directory-label').title = info.directory; }).catch(e => toast(e.message));
} else {
  $('overall').textContent = '这是桌面程序的 HTML 界面，请安装并打开帧存使用转换功能。';
  $('directory-label').textContent = '请使用 Windows 桌面程序';
  $('open-directory').disabled = true;
}
$('dropzone').onclick = $('add-more').onclick = () => addFiles(() => api.chooseFiles());
window.addEventListener('dragover', event => { event.preventDefault(); });
window.addEventListener('drop', event => { event.preventDefault(); });
const dropzone = $('dropzone');
dropzone.addEventListener('dragenter', event => { event.preventDefault(); if (!busy && !importing) dropzone.classList.add('dragging'); });
dropzone.addEventListener('dragleave', event => { if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove('dragging'); });
dropzone.addEventListener('drop', event => { event.preventDefault(); dropzone.classList.remove('dragging'); const files = [...event.dataTransfer.files]; if (files.length) addFiles(() => api.dropFiles(files)); });
$('clear').onclick = async () => { if (busy || importing) return; try { for (const id of jobs.keys()) await api.removeFile(id); jobs.clear(); $('overall').textContent = '添加视频后即可开始'; render(); } catch (e) { toast(e.message); } };
$('choose-directory').onclick = async () => { try { const directory = await api.chooseDirectory(); $('directory-label').textContent = directory; $('directory-label').title = directory; } catch (e) { toast(e.message); } };
$('open-directory').onclick = async () => { try { const error = await api.openDirectory(); if (error) toast(error); } catch (e) { toast(e.message); } };
document.querySelectorAll('input[name="format"]').forEach(input => input.addEventListener('change', () => { $('format-note').textContent = notes[currentFormat()]; }));
$('start').onclick = async () => {
  if (busy || importing) return;
  const ids = readyJobs().map(j => j.id); if (!ids.length) return;
  busy = true; controls();
  try { await api.start({ ids, format: currentFormat(), preserveExtra: $('preserve-extra').checked }); }
  catch (e) { busy = false; controls(); toast(e.message); }
};
$('cancel').onclick = async () => { $('cancel').disabled = true; $('overall').textContent = '正在取消，请稍候…'; try { await api.cancel(); } catch (e) { $('cancel').disabled = false; toast(e.message); } };
render();
