const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createMonkeyPngBuffer } = require('../src/main/trayManager');
const { createIcoBuffer } = require('../scripts/generate-icon');

const ROOT = path.join(__dirname, '..');

function collectHtmlIds(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const ids = new Set();
  for (const match of html.matchAll(/id="([^"]+)"/g)) {
    ids.add(match[1]);
  }
  return { html, ids };
}

function collectDomLookups(jsPath) {
  const js = fs.readFileSync(jsPath, 'utf8');
  const refs = [];
  for (const match of js.matchAll(/getElementById\('([^']+)'\)/g)) {
    refs.push(match[1]);
  }
  return { js, refs };
}

test('All renderer JS scripts parse cleanly and every getElementById target exists in HTML', () => {
  const pairs = [
    ['src/renderer/launcher/index.html', 'src/renderer/launcher/launcher.js'],
    ['src/renderer/overlay/index.html', 'src/renderer/overlay/overlay.js'],
    ['src/renderer/region-selector/index.html', 'src/renderer/region-selector/selector.js'],
  ];

  for (const [htmlRel, jsRel] of pairs) {
    const { ids } = collectHtmlIds(path.join(ROOT, htmlRel));
    const { js, refs } = collectDomLookups(path.join(ROOT, jsRel));
    assert.doesNotThrow(() => new vm.Script(js, { filename: jsRel }));
    for (const id of refs) {
      assert.ok(ids.has(id), `${jsRel} references missing id="${id}" in ${htmlRel}`);
    }
  }
});

test('Launcher and Overlay UI include minimalist monkey SVG and Overlay omits copy button', () => {
  const launcherHtml = fs.readFileSync(path.join(ROOT, 'src/renderer/launcher/index.html'), 'utf8');
  const overlayHtml = fs.readFileSync(path.join(ROOT, 'src/renderer/overlay/index.html'), 'utf8');

  assert.match(launcherHtml, /class="monkey-logo"/);
  assert.match(overlayHtml, /class="monkey-dot"/);
  assert.equal(/copyBtn|Copy/i.test(overlayHtml), false);
});

test('createMonkeyPngBuffer emits valid 24x24 and 64x64 PNG icons', () => {
  for (const size of [24, 64]) {
    const png = createMonkeyPngBuffer(size);
    assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('createIcoBuffer produces a valid multi-size Windows ICO header and entries', () => {
  const ico = createIcoBuffer([16, 32, 48, 256]);
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // type ICO
  assert.equal(ico.readUInt16LE(4), 4); // 4 images
  assert.equal(ico.readUInt8(6), 16);
  assert.equal(ico.readUInt8(6 + 16 * 3), 0); // 256px encoded as 0 in ICO spec
});

test('Launcher removes AutoClicker tab, pins Start action bar, and Win32 hold worker uses WH_MOUSE_LL + SendInput', () => {
  const launcherHtml = fs.readFileSync(path.join(ROOT, 'src/renderer/launcher/index.html'), 'utf8');
  const launcherCss = fs.readFileSync(path.join(ROOT, 'src/renderer/launcher/launcher.css'), 'utf8');
  assert.equal(/id="panelClicker"|id="tabClickerBtn"/.test(launcherHtml), false);
  assert.match(launcherHtml, /id="acEnabledToggle"/);
  assert.match(launcherHtml, /id="startBtn"/);
  assert.match(launcherCss, /\.shell\s*\{[\s\S]*height:\s*100vh/);
  assert.match(launcherCss, /\.studio\s*\{[\s\S]*overflow-y:\s*auto/);

  const workerPs1 = fs.readFileSync(path.join(ROOT, 'src/main/win32ClickWorker.ps1'), 'utf8');
  assert.match(workerPs1, /WH_MOUSE_LL/);
  assert.match(workerPs1, /LLMHF_INJECTED/);
  assert.match(workerPs1, /SendInput/);
  assert.match(workerPs1, /timeBeginPeriod/);
});

test('Answer overlay and Launcher live preview use white background with high-contrast dark text', () => {
  const overlayCss = fs.readFileSync(path.join(ROOT, 'src/renderer/overlay/overlay.css'), 'utf8');
  const launcherCss = fs.readFileSync(path.join(ROOT, 'src/renderer/launcher/launcher.css'), 'utf8');

  assert.match(overlayCss, /\.overlay-card[\s\S]*background:\s*#ffffff;/);
  assert.match(overlayCss, /\.answer-text[\s\S]*color:\s*#141210;/);
  assert.match(launcherCss, /\.preview-overlay[\s\S]*background:\s*#ffffff;/);
  assert.match(launcherCss, /\.preview-overlay[\s\S]*color:\s*#141210;/);
});

test('Launcher enables Mouse 4/5 capture exclusively on hkSolve and guards app-command back/forward', () => {
  const launcherJs = fs.readFileSync(path.join(ROOT, 'src/renderer/launcher/launcher.js'), 'utf8');
  const windowMgrJs = fs.readFileSync(path.join(ROOT, 'src/main/windowManager.js'), 'utf8');

  assert.match(launcherJs, /mouseEventToAccelerator/);
  assert.match(launcherJs, /bindHotkeyField\(el\.hkSolve,[^\n]*allowMouse:\s*true/);
  assert.equal(/^bindHotkeyField\(el\.(hkVisibility|hkMove),[^\n]*allowMouse:\s*true/m.test(launcherJs), false);
  assert.match(windowMgrJs, /app-command/);
});

