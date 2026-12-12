const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { convert, run } = require('../src/engine.cjs');
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;
async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function streamHashes(file) {
  const { stdout } = await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v', '-map', '0:a?', '-c', 'copy', '-f', 'streamhash', '-hash', 'sha256', '-']);
  return stdout.trim().split(/\r?\n/);
}
(async () => {
  const input = path.resolve(process.argv[2]);
  const directory = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(input);
  const sourceHash = await fileHash(input);
  const before = await streamHashes(input);
  const result = await convert({ ffmpeg, ffprobe, input, directory, format: 'mp4' });
  const after = await streamHashes(result.output);
  assert.deepEqual(after, before);
  assert.equal(await fileHash(input), sourceHash);
  console.log(JSON.stringify({ input, output: result.output, sourceUnchanged: true, streamsIdentical: true, streamHashes: after, size: result.size }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
