const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { convert, probe, run, friendlyError, CancelledError } = require('../src/engine.cjs');
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;
let directory, fixture;
test.before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'framekeep-test-'));
  fixture = path.join(directory, '中文 sample.MOV');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000', '-t', '2', '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata', 'title=FrameKeep test', fixture]);
});
test.after(async () => {
  assert.equal(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep), true);
  assert.match(path.basename(directory), /^framekeep-test-/);
  await fs.rm(directory, { recursive: true, force: true });
});
async function hashes(file) {
  const result = await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v', '-map', '0:a?', '-c', 'copy', '-f', 'streamhash', '-hash', 'sha256', '-']);
  return result.stdout.trim().split(/\r?\n/).map(line => line.trim());
}
test('MOV → MP4 保持全部音视频编码数据与多音轨，中文路径有效', async () => {
  let progress = 0;
  const result = await convert({ ffmpeg, ffprobe, input: fixture, directory, format: 'mp4', onProgress: p => { progress = p; } });
  assert.equal(progress, 1);
  assert.deepEqual(await hashes(fixture), await hashes(result.output));
  const info = await probe(ffprobe, result.output);
  assert.equal(info.streams.filter(s => s.codec_type === 'audio').length, 2);
  assert.equal(info.streams.find(s => s.codec_type === 'video').width, 160);
  assert.equal(info.format.tags.title, 'FrameKeep test');
  assert.equal((await fs.readFile(fixture)).length > 0, true);
});
test('同名结果自动编号，不覆盖已有文件', async () => {
  const expected = path.join(directory, '中文 sample_无损.mp4');
  const before = await fs.readFile(expected);
  const next = await convert({ ffmpeg, ffprobe, input: fixture, directory, format: 'mp4' });
  assert.notEqual(next.output, expected);
  assert.deepEqual(await fs.readFile(expected), before);
  assert.match(next.output, /\(1\)\.mp4$/);
});
test('MKV／MOV／AVI／TS 可以无损输出；MP4→MOV 往返保持数据', async () => {
  for (const format of ['mkv', 'mov', 'avi', 'ts']) {
    const result = await convert({ ffmpeg, ffprobe, input: fixture, directory, format });
    const info = await probe(ffprobe, result.output);
    assert.equal(info.streams.find(s => s.codec_type === 'video').codec_name, 'h264');
    assert.equal(info.streams.filter(s => s.codec_type === 'audio').length, 2);
  }
  const mp4 = path.join(directory, '中文 sample_无损.mp4');
  const result = await convert({ ffmpeg, ffprobe, input: mp4, directory, format: 'mov' });
  assert.deepEqual(await hashes(mp4), await hashes(result.output));
});
test('不兼容的 WebM 明确失败并清理临时文件', async () => {
  await assert.rejects(convert({ ffmpeg, ffprobe, input: fixture, directory, format: 'webm' }), error => {
    assert.match(friendlyError(error, 'webm'), /无法无损写入 WEBM/); return true;
  });
  assert.equal((await fs.readdir(directory)).some(name => name.startsWith('.framekeep-')), false);
});
test('VP9／Opus → WebM 保持编码数据', async () => {
  const vp9 = path.join(directory, 'web source.mkv');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=400', '-t', '1', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-c:a', 'libopus', vp9]);
  const result = await convert({ ffmpeg, ffprobe, input: vp9, directory, format: 'webm' });
  assert.deepEqual(await hashes(vp9), await hashes(result.output));
});
test('正在运行时取消，不产生残留结果', async () => {
  const controller = new AbortController();
  await assert.rejects(convert({ ffmpeg, ffprobe, input: fixture, directory, format: 'mp4', signal: controller.signal, onPhase: phase => { if (phase === '正在无损转封装') setTimeout(() => controller.abort(), 1); } }), CancelledError);
  assert.equal((await fs.readdir(directory)).some(name => name.startsWith('.framekeep-')), false);
});
test('损坏输入、无效格式均失败', async () => {
  const bad = path.join(directory, 'broken.mov'); await fs.writeFile(bad, 'not a video');
  await assert.rejects(convert({ ffmpeg, ffprobe, input: bad, directory, format: 'mp4' }));
  await assert.rejects(convert({ ffmpeg, ffprobe, input: fixture, directory, format: '../exe' }));
});
test('无音频 MOV 可转 MP4；MVO 扩展名按内容识别', async () => {
  const silent = path.join(directory, 'silent.mvo');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=12', '-t', '1', '-c:v', 'libx264', '-f', 'mov', silent]);
  const result = await convert({ ffmpeg, ffprobe, input: silent, directory, format: 'mp4' });
  const info = await probe(ffprobe, result.output);
  assert.equal(info.streams.filter(s => s.codec_type === 'audio').length, 0);
});
test('字幕按选项保留；MP4 不容纳 SRT 时失败而非自动丢弃', async () => {
  const subtitle = path.join(directory, 'subtitle.srt');
  await fs.writeFile(subtitle, '1\n00:00:00,000 --> 00:00:01,000\nFrameKeep test\n');
  const source = path.join(directory, 'subtitles.mkv');
  await run(ffmpeg, ['-v', 'error', '-i', fixture, '-i', subtitle, '-map', '0:v', '-map', '0:a', '-map', '1:s', '-c', 'copy', source]);
  const mkv = await convert({ ffmpeg, ffprobe, input: source, directory, format: 'mkv', preserveExtra: true });
  assert.equal((await probe(ffprobe, mkv.output)).streams.filter(s => s.codec_type === 'subtitle').length, 1);
  await assert.rejects(convert({ ffmpeg, ffprobe, input: source, directory, format: 'mp4', preserveExtra: true }));
  const mp4 = await convert({ ffmpeg, ffprobe, input: source, directory, format: 'mp4', preserveExtra: false });
  assert.equal((await probe(ffprobe, mp4.output)).streams.filter(s => s.codec_type === 'subtitle').length, 0);
});
test('HEVC MOV → MP4 的 hvc1 标记与数据保留', async () => {
  const source = path.join(directory, 'hevc.mov');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=12', '-t', '1', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error:pools=1', source]);
  const result = await convert({ ffmpeg, ffprobe, input: source, directory, format: 'mp4' });
  const info = await probe(ffprobe, result.output);
  assert.equal(info.streams.find(s => s.codec_type === 'video').codec_tag_string, 'hvc1');
  assert.deepEqual(await hashes(source), await hashes(result.output));
});
