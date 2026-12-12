const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const directory = path.join(__dirname, '../third-party');
fs.mkdirSync(directory, { recursive: true });
for (const [name, binary] of [['ffmpeg', require('ffmpeg-static')], ['ffprobe', require('ffprobe-static').path]]) {
  fs.writeFileSync(path.join(directory, `${name}-version.txt`), execFileSync(binary, ['-version'], { encoding: 'utf8', windowsHide: true }));
}
for (const [source, name] of [
  ['ffmpeg-static/LICENSE', 'ffmpeg-static-GPL-3.0.txt'],
  ['ffmpeg-static/ffmpeg.exe.LICENSE', 'ffmpeg-binary-LICENSE.txt'],
  ['ffmpeg-static/ffmpeg.exe.README', 'ffmpeg-binary-README.txt'],
  ['ffprobe-static/LICENSE', 'ffprobe-static-LICENSE.txt']
]) {
  const full = path.join(__dirname, '../node_modules', source);
  if (fs.existsSync(full)) fs.copyFileSync(full, path.join(directory, name));
}
