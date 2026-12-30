import * as Updates from 'expo-updates';
import {
  applyDownloadedUpdate,
  canCheckForUpdates,
  checkAndDownloadUpdate,
  getUpdateDiagnostics,
  resetUpdateThrottleForTests,
} from '../services/updates';

jest.mock('expo-updates', () => ({
  isEnabled: true,
  channel: 'production',
  runtimeVersion: 'fp-test-123',
  updateId: 'upd-1',
  isEmbeddedLaunch: true,
  createdAt: new Date('2026-12-30T00:00:00.000Z'),
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}));

const mockUpdates = Updates as jest.Mocked<typeof Updates> & {
  isEnabled: boolean;
};

describe('OTA updates service', () => {
  const originalDev = (global as any).__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    resetUpdateThrottleForTests();
    (global as any).__DEV__ = false;
    mockUpdates.isEnabled = true;
  });

  afterAll(() => {
    (global as any).__DEV__ = originalDev;
  });

  it('skips update checks when updates are disabled', async () => {
    mockUpdates.isEnabled = false;
    expect(canCheckForUpdates()).toBe(false);
    await expect(checkAndDownloadUpdate()).resolves.toEqual({
      status: 'skipped',
      reason: 'disabled',
    });
    expect(mockUpdates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('downloads an available update without forcing immediate reload', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true } as any);
    mockUpdates.fetchUpdateAsync.mockResolvedValueOnce({ isNew: true } as any);

    await expect(checkAndDownloadUpdate()).resolves.toEqual({ status: 'downloaded' });
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
  });

  it('returns up_to_date when no new update is available', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false } as any);

    await expect(checkAndDownloadUpdate()).resolves.toEqual({ status: 'up_to_date' });
    expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  it('throttles repeated checks unless forced', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false } as any);

    await expect(checkAndDownloadUpdate()).resolves.toEqual({ status: 'up_to_date' });
    await expect(checkAndDownloadUpdate()).resolves.toEqual({
      status: 'skipped',
      reason: 'throttled',
    });
    await expect(checkAndDownloadUpdate({ force: true })).resolves.toEqual({ status: 'up_to_date' });
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(2);
  });

  it('fails safely without throwing when check or fetch fails', async () => {
    mockUpdates.checkForUpdateAsync.mockRejectedValueOnce(new Error('network down'));
    await expect(checkAndDownloadUpdate()).resolves.toEqual({
      status: 'error',
      reason: 'check_or_fetch_failed',
    });

    mockUpdates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true } as any);
    mockUpdates.fetchUpdateAsync.mockRejectedValueOnce(new Error('corrupt bundle'));
    await expect(checkAndDownloadUpdate({ force: true })).resolves.toEqual({
      status: 'error',
      reason: 'check_or_fetch_failed',
    });
  });

  it('handles reload failures gracefully', async () => {
    mockUpdates.reloadAsync.mockRejectedValueOnce(new Error('reload error'));
    await expect(applyDownloadedUpdate()).resolves.toBe(false);
  });

  it('exposes update diagnostics safely', () => {
    expect(getUpdateDiagnostics()).toEqual({
      enabled: true,
      channel: 'production',
      runtimeVersion: 'fp-test-123',
      updateId: 'upd-1',
      isEmbeddedLaunch: true,
      createdAt: '2026-12-30T00:00:00.000Z',
    });
  });
});
