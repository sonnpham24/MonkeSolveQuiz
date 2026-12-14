function formatUpdaterError(err) {
  const msg = String(err?.message || err || '').replace(/\s+/g, ' ').trim();
  if (/404|Cannot find latest\.yml|No published versions/i.test(msg)) {
    return 'Chưa có bản phát hành trên GitHub';
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ERR_INTERNET_DISCONNECTED|net::/i.test(msg)) {
    return 'Không kết nối được máy chủ cập nhật';
  }
  return msg ? `Lỗi cập nhật: ${msg.slice(0, 70)}` : 'Lỗi kiểm tra cập nhật';
}

class UpdaterManager {
  constructor({ autoUpdater = null, isPackaged = false, currentVersion = '1.0.0', getMode = () => 'setup', onStatus = () => {} }) {
    this.autoUpdater = autoUpdater;
    this.isPackaged = Boolean(isPackaged);
    this.currentVersion = currentVersion;
    this.getMode = getMode;
    this.onStatus = onStatus;
    this.initialized = false;
    this.state = {
      status: this.isPackaged ? 'idle' : 'dev-mode',
      currentVersion: this.currentVersion,
      nextVersion: null,
      progress: 0,
      message: this.isPackaged ? '' : 'Chế độ dev',
    };
  }

  getState() {
    return { ...this.state };
  }

  emitState(patch) {
    this.state = { ...this.state, ...patch };
    this.onStatus(this.getState());
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.isPackaged || !this.autoUpdater) {
      this.emitState({ status: 'dev-mode', message: 'Chế độ dev' });
      return;
    }

    this.autoUpdater.autoDownload = true;
    this.autoUpdater.autoInstallOnAppQuit = true;

    this.autoUpdater.on('checking-for-update', () => {
      this.emitState({ status: 'checking', progress: 0, message: 'Đang kiểm tra...' });
    });

    this.autoUpdater.on('update-available', (info) => {
      this.emitState({
        status: 'downloading',
        nextVersion: info?.version || null,
        progress: 0,
        message: `Đang tải v${info?.version || 'mới'}...`,
      });
    });

    this.autoUpdater.on('download-progress', (prog) => {
      const pct = Math.max(0, Math.min(100, Math.round(prog?.percent || 0)));
      this.emitState({
        status: 'downloading',
        progress: pct,
        message: `Đang tải ${pct}%`,
      });
    });

    this.autoUpdater.on('update-downloaded', (info) => {
      this.emitState({
        status: 'downloaded',
        nextVersion: info?.version || this.state.nextVersion,
        progress: 100,
        message: `Sẵn sàng v${info?.version || 'mới'}`,
      });
    });

    this.autoUpdater.on('update-not-available', () => {
      this.emitState({
        status: 'up-to-date',
        nextVersion: null,
        progress: 0,
        message: 'Đã là bản mới nhất',
      });
    });

    this.autoUpdater.on('error', (err) => {
      this.emitState({
        status: 'error',
        progress: 0,
        message: formatUpdaterError(err),
      });
    });
  }

  async checkForUpdates(manual = false) {
    if (!this.isPackaged || !this.autoUpdater) {
      this.emitState({ status: 'dev-mode', message: 'Chỉ kiểm tra trên bản cài đặt' });
      return this.getState();
    }
    if (!manual && this.getMode() === 'active') {
      return this.getState();
    }
    if (this.state.status === 'checking' || this.state.status === 'downloading') {
      return this.getState();
    }
    try {
      await this.autoUpdater.checkForUpdates();
    } catch (err) {
      this.emitState({ status: 'error', progress: 0, message: formatUpdaterError(err) });
    }
    return this.getState();
  }

  installUpdate() {
    if (!this.isPackaged || !this.autoUpdater || this.state.status !== 'downloaded') {
      return false;
    }
    if (this.getMode() === 'active') {
      return false;
    }
    this.autoUpdater.quitAndInstall(false, true);
    return true;
  }
}

module.exports = {
  UpdaterManager,
  formatUpdaterError,
};

