import { describe, expect, it, vi } from 'vitest';

import {
  createExportClient,
  defaultSavePathKey,
  normalizeDesktopSavePath,
} from './exportClient';

describe('createExportClient', () => {
  it('uses the web HTTP adapter when desktop runtime is unavailable', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ needAccessCode: true, hasAppCredentials: false }),
    });

    const client = createExportClient({
      desktopRuntime: false,
      fetchImpl: fetchImpl as any,
    });

    await expect(client.getConfig()).resolves.toEqual({
      needAccessCode: true,
      hasAppCredentials: false,
      isDesktop: false,
    });
    expect(fetchImpl).toHaveBeenCalledWith('/api/config');
  });

  it('prefers the desktop adapter when desktop runtime is available', async () => {
    const invoke = vi.fn().mockResolvedValue({
      needAccessCode: false,
      hasAppCredentials: false,
      defaultSavePath: '/Users/test/Downloads',
    });

    const client = createExportClient({
      desktopRuntime: true,
      tauri: {
        invoke,
        listen: vi.fn(),
        openDirectory: vi.fn(),
        revealPath: vi.fn(),
      },
    });

    await expect(client.getConfig()).resolves.toEqual({
      needAccessCode: false,
      hasAppCredentials: false,
      defaultSavePath: '/Users/test/Downloads',
      isDesktop: true,
    });
    expect(invoke).toHaveBeenCalledWith('get_desktop_config');
  });
});

describe('normalizeDesktopSavePath', () => {
  it('falls back to the desktop default path when the stored value is blank', () => {
    expect(normalizeDesktopSavePath('', '/Users/test/Downloads')).toBe('/Users/test/Downloads');
    expect(normalizeDesktopSavePath('   ', '/Users/test/Downloads')).toBe('/Users/test/Downloads');
  });

  it('keeps a configured non-empty default save path', () => {
    expect(normalizeDesktopSavePath('/tmp/Exports', '/Users/test/Downloads')).toBe('/tmp/Exports');
  });

  it('documents the localStorage key used by the desktop settings UI', () => {
    expect(defaultSavePathKey).toBe('feishu2md_default_save_path');
  });
});
