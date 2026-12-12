const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const FORMATS = Object.freeze({ mp4: 'mp4', mov: 'mov', mkv: 'matroska', webm: 'webm', avi: 'avi', ts: 'mpegts' });
class CancelledError extends Error {
  constructor() { super('已取消转换'); this.name = 'CancelledError'; }
}
function run(binary, args, { signal, onProgress, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const child = spawn(binary, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', partial = '', timedOut = false;
    const abort = () => child.kill();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = timeout ? setTimeout(() => { timedOut = true; child.kill(); }, timeout) : null;
    child.stdout.on('data', chunk => {
      if (stdout.length < 16 * 1024 * 1024) stdout += chunk.toString();
      if (onProgress) {
        partial += chunk.toString();
        const lines = partial.split(/\r?\n/); partial = lines.pop();
        for (const line of lines) {
          if (line.startsWith('out_time_us=')) {
            const time = Number(line.slice(12));
            if (Number.isFinite(time)) onProgress(Math.max(0, time / 1e6));
          }
        }
      }
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-100000); });
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    child.once('error', error => { cleanup(); reject(error); });
    child.once('close', code => {
      cleanup();
      if (signal?.aborted) return reject(new CancelledError());
      if (timedOut) return reject(new Error('读取视频信息超时，请检查文件或磁盘。'));
      if (code !== 0) { const error = new Error(stderr.trim() || `处理程序退出（${code}）`); error.details = stderr; return reject(error); }
      resolve({ stdout, stderr });
    });
  });
}
async function probe(binary, file, signal) {
  const { stdout } = await run(binary, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { signal, timeout: 30000 });
  const info = JSON.parse(stdout);
  if (!info.streams?.some(s => s.codec_type === 'video' && !s.disposition?.attached_pic)) throw new Error('文件中没有可转换的视频轨道。');
  return info;
}
function buildArgs(input, output, format, preserveExtra, info) {
  if (!Object.hasOwn(FORMATS, format)) throw new Error('不支持的输出格式');
  const args = ['-hide_banner', '-nostdin', '-v', 'warning', '-i', input];
  if (preserveExtra) args.push('-map', '0');
  else args.push('-map', '0:v', '-map', '0:a?');
  args.push('-c', 'copy', '-map_metadata', '0', '-map_chapters', '0');
  if (format === 'mp4' || format === 'mov') args.push('-movflags', '+faststart');
  if (format === 'mp4') {
    info.streams.filter(s => s.codec_type === 'video').forEach((s, i) => {
      if (s.codec_name === 'hevc') args.push(`-tag:v:${i}`, 'hvc1');
    });
  }
  args.push('-progress', 'pipe:1', '-nostats', '-f', FORMATS[format], '-n', output);
  return args;
}
function friendlyError(error, format) {
  if (error instanceof CancelledError) return error.message;
  const detail = error.details || error.message || '';
  if (/not currently supported|not supported in container|could not find tag|only vp8|only vp9|only.*supported|codec.*not supported|incorrect codec parameters|tag .* incompatible/i.test(detail)) {
    return `源文件的部分编码或轨道无法无损写入 ${format.toUpperCase()}。请尝试 MKV／MOV；如勾选了字幕与数据轨道，也可取消该选项再试。`;
  }
  if (/permission denied|access is denied/i.test(detail)) return '没有写入权限，请选择其他保存文件夹。';
  if (/no space left|not enough space/i.test(detail)) return '保存磁盘空间不足，请清理空间后重试。';
  if (/invalid data|moov atom not found|end of file/i.test(detail)) return '无法读取视频，文件可能损坏或尚未完整下载。';
  return `转换失败：${detail.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ').slice(0, 350)}`;
}
async function publishOutput(temp, directory, input, format, signal) {
  const stem = path.parse(input).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 150) || 'video';
  for (let suffix = 0; suffix < 10000; suffix++) {
    if (signal?.aborted) throw new CancelledError();
    const destination = path.join(directory, `${stem}_无损${suffix ? ` (${suffix})` : ''}.${format}`);
    try {
      await fs.link(temp, destination);
      return destination;
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      if (['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL', 'ENOSYS'].includes(error.code)) {
        try { await fs.copyFile(temp, destination, constants.COPYFILE_EXCL); return destination; }
        catch (copyError) { if (copyError.code === 'EEXIST') continue; throw copyError; }
      }
      throw error;
    }
  }
  throw new Error('同名文件过多，请换一个保存文件夹。');
}
async function convert({ ffmpeg, ffprobe, input, directory, format, preserveExtra = false, signal, onProgress = () => {}, onPhase = () => {} }) {
  if (!Object.hasOwn(FORMATS, format)) throw new Error('不支持的输出格式');
  if (signal?.aborted) throw new CancelledError();
  const stat = await fs.stat(directory);
  if (!stat.isDirectory()) throw new Error('保存位置不是文件夹');
  const temp = path.join(directory, `.framekeep-${randomUUID()}.${format}`);
  try {
    onPhase('正在读取视频');
    const info = await probe(ffprobe, input, signal);
    const duration = Number(info.format.duration) || 0;
    onPhase('正在无损转封装');
    await run(ffmpeg, buildArgs(input, temp, format, preserveExtra, info), {
      signal, onProgress: seconds => onProgress(duration ? Math.min(0.97, seconds / duration) : null)
    });
    onPhase('正在校验并保存');
    const resultInfo = await probe(ffprobe, temp, signal);
    const avOrder = streams => ['video', 'audio'].flatMap(type => streams.filter(s => s.codec_type === type));
    const original = avOrder(info.streams);
    const converted = avOrder(resultInfo.streams);
    if (original.length !== converted.length || original.some((s, i) => s.codec_name !== converted[i].codec_name)) {
      throw new Error('输出音视频轨道校验失败，未保存结果。');
    }
    const outputSize = (await fs.stat(temp)).size;
    if (!outputSize) throw new Error('输出文件为空，未保存结果。');
    const output = await publishOutput(temp, directory, input, format, signal);
    onProgress(1);
    return { output, size: outputSize, info: resultInfo };
  } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
}
module.exports = { FORMATS, CancelledError, run, probe, buildArgs, friendlyError, convert };
