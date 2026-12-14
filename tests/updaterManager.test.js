const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { UpdaterManager, formatUpdaterError } = require('../src/main/updaterManager');

class MockAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.autoDownload = false;
    this.autoInstallOnAppQuit = false;
    this.checkCalls = 0;
    this.quitAndInstallCalls = 0;
    this.shouldReject = null;
  }

  async checkForUpdates() {
    this.checkCalls += 1;
    if (this.shouldReject) {
      throw this.shouldReject;
    }
  }

  quitAndInstall() {
    this.quitAndInstallCalls += 1;
  }
}

test('UpdaterManager skips network calls in dev mode (unpackaged)', async () => {
  const autoUpdater = new MockAutoUpdater();
  const mgr = new UpdaterManager({
    autoUpdater,
    isPackaged: false,
    currentVersion: '1.1.0',
  });
  mgr.init();

  const state = await mgr.checkForUpdates(true);
  assert.equal(state.status, 'dev-mode');
  assert.equal(autoUpdater.checkCalls, 0);
  assert.equal(mgr.installUpdate(), false);
});

test('UpdaterManager handles full update lifecycle and installs when in setup mode', async () => {
  const autoUpdater = new MockAutoUpdater();
  const states = [];
  let mode = 'setup';

  const mgr = new UpdaterManager({
    autoUpdater,
    isPackaged: true,
    currentVersion: '1.1.0',
    getMode: () => mode,
    onStatus: (s) => states.push(s),
  });
  mgr.init();

  await mgr.checkForUpdates(false);
  assert.equal(autoUpdater.checkCalls, 1);

  autoUpdater.emit('checking-for-update');
  autoUpdater.emit('update-available', { version: '1.2.0' });
  autoUpdater.emit('download-progress', { percent: 54.6 });
  autoUpdater.emit('update-downloaded', { version: '1.2.0' });

  assert.equal(states.at(-1).status, 'downloaded');
  assert.equal(states.at(-1).nextVersion, '1.2.0');
  assert.equal(states.at(-1).progress, 100);

  // Guard: never restart while active stealth quiz mode is running.
  mode = 'active';
  assert.equal(mgr.installUpdate(), false);
  assert.equal(autoUpdater.quitAndInstallCalls, 0);

  mode = 'setup';
  assert.equal(mgr.installUpdate(), true);
  assert.equal(autoUpdater.quitAndInstallCalls, 1);
});

test('UpdaterManager skips background checks in active mode and formats 404/network errors cleanly', async () => {
  const autoUpdater = new MockAutoUpdater();
  let mode = 'active';

  const mgr = new UpdaterManager({
    autoUpdater,
    isPackaged: true,
    currentVersion: '1.1.0',
    getMode: () => mode,
  });
  mgr.init();

  await mgr.checkForUpdates(false);
  assert.equal(autoUpdater.checkCalls, 0);

  mode = 'setup';
  autoUpdater.shouldReject = new Error('Cannot find latest.yml in GitHub release (404)');
  const errState = await mgr.checkForUpdates(true);
  assert.equal(errState.status, 'error');
  assert.match(errState.message, /Chưa có bản phát hành/);

  assert.match(formatUpdaterError(new Error('net::ERR_INTERNET_DISCONNECTED')), /Không kết nối được/);
});

test('package.json GitHub publish config sets releaseType to release so CI does not create drafts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.build.publish[0].provider, 'github');
  assert.equal(pkg.build.publish[0].releaseType, 'release');
});

test('release workflow builds with dist and publishes one atomic release with exe, blockmap, and latest.yml', () => {
  const workflowPath = path.join(__dirname, '..', '.github', 'workflows', 'release.yml');
  const yml = fs.readFileSync(workflowPath, 'utf8');
  assert.match(yml, /run:\s*npm run dist/);
  assert.doesNotMatch(yml, /npm run release/);
  assert.match(yml, /MonkeSolveQuiz Setup \$version\.exe/);
  assert.match(yml, /MonkeSolveQuiz-Setup-\$version\.exe/);
  assert.match(yml, /gh release create/);
  assert.match(yml, /latest\.yml/);
  assert.match(yml, /\.blockmap/);
});

