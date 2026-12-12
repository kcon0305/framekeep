const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { run } = require('../src/engine.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'test-output');

(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = process.env.FRAMEKEEP_INPUT || path.join(output, '桌面测试.mov');
  if (!process.env.FRAMEKEEP_INPUT) await run(require('ffmpeg-static'), ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=192x108:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-c:a', 'aac', fixture]);
  const environment = { ...process.env, FRAMEKEEP_TEST: '1' };
  delete environment.ELECTRON_RUN_AS_NODE;
  const application = await electron.launch({
    executablePath: process.env.FRAMEKEEP_EXE || require('electron'),
    args: process.env.FRAMEKEEP_EXE ? ['--disable-gpu'] : ['--disable-gpu', root],
    env: environment
  });
  const errors = [];
  async function screenshot(name) {
    const base64 = await application.evaluate(async ({ BrowserWindow }) => {
      const image = await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
      return image.toPNG().toString('base64');
    });
    await fs.writeFile(path.join(output, name), Buffer.from(base64, 'base64'));
  }
  try {
    const page = await application.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#directory-label').filter({ hasText: /[\\/]/ }).waitFor();
    assert.equal(await page.locator('#start').isDisabled(), true);
    await screenshot(process.env.FRAMEKEEP_EXE ? 'packaged-empty.png' : 'desktop-empty.png');
    // Replace only native picker responses in the isolated test process.
    await application.evaluate(({ dialog }, { fixture, output }) => {
      dialog.showOpenDialog = async (_window, options) => {
        global.__framekeepPickerOptions = options;
        return { canceled: false, filePaths: options.properties.includes('openDirectory') ? [output] : [fixture] };
      };
    }, { fixture, output });
    await page.locator('#choose-directory').click();
    await page.locator('#dropzone').click();
    await page.locator('.file-name').filter({ hasText: path.basename(fixture) }).waitFor();
    const extensions = await application.evaluate(() => global.__framekeepPickerOptions.filters[0].extensions);
    assert.equal(extensions.includes('qt'), true);
    assert.equal(await page.locator('#start').isEnabled(), true);
    await page.locator('#start').click();
    await page.locator('.file-status.done').waitFor({ timeout: 30000 });
    assert.match(await page.locator('#overall').innerText(), /1 个完成/);
    await screenshot(process.env.FRAMEKEEP_EXE ? 'packaged-done.png' : 'desktop-done.png');
    await page.locator('#clear').click();
    await page.locator('#dropzone').click();
    await page.locator('.file-name').waitFor();
    await page.locator('input[value="webm"]').check();
    await page.locator('#start').click();
    await page.locator('.file-status.error').waitFor({ timeout: 30000 });
    assert.match(await page.locator('.file-status.error').innerText(), /无法无损写入 WEBM/);
    assert.equal(await page.locator('#start').isEnabled(), true);
    await page.locator('input[value="mkv"]').check();
    await page.locator('#start').click();
    await page.locator('.file-status.done').waitFor({ timeout: 30000 });
    assert.match(await page.locator('.file-status.done').innerText(), /\.mkv/);
    // File objects cross the isolated preload bridge and use webUtils.getPathForFile.
    await page.locator('#clear').click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.evaluate(() => {
      const input = document.createElement('input'); input.type = 'file';
      input.addEventListener('change', () => {
        const dataTransfer = new DataTransfer();
        for (const file of input.files) dataTransfer.items.add(file);
        document.getElementById('dropzone').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
      });
      document.body.append(input); input.click();
    });
    const chooser = await chooserPromise;
    await chooser.setFiles(fixture);
    await page.locator('.file-name').filter({ hasText: path.basename(fixture) }).waitFor();
    assert.equal(await page.locator('.file-status.error').count(), 0);
    assert.equal(await page.locator('#start').isEnabled(), true);
    const prefs = await application.evaluate(({ BrowserWindow }) => {
      const preferences = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
      return { sandbox: preferences.sandbox, contextIsolation: preferences.contextIsolation, nodeIntegration: preferences.nodeIntegration };
    });
    assert.deepEqual(prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false });
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ app: process.env.FRAMEKEEP_EXE || 'development', input: fixture, tests: ['startup', 'QuickTime picker filter', 'picker import', 'QT/MOV→MP4', 'unsupported WebM error', 'retry as MKV', 'File/preload drag bridge', 'renderer sandbox'], errors, screenshotDirectory: output }, null, 2));
  } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
