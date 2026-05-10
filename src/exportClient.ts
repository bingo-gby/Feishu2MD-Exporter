export const defaultSavePathKey = 'feishu2md_default_save_path';

export interface ExportRequest {
  url: string;
  accessCode: string;
  appId: string;
  appSecret: string;
  insertFirstHeading: boolean;
  renameToHeading: boolean;
  imageFolder: string;
  defaultSavePath?: string;
}

export interface ExportConfig {
  needAccessCode: boolean;
  hasAppCredentials: boolean;
  isDesktop: boolean;
  defaultSavePath?: string;
}

export interface ExportCallbacks {
  onLog: (message: string) => void;
  onTaskId?: (taskId: string) => void;
}

export interface ExportResult {
  outputPath?: string;
}

export interface ExportClient {
  getConfig: () => Promise<ExportConfig>;
  startExport: (request: ExportRequest, callbacks: ExportCallbacks) => Promise<ExportResult>;
  chooseDefaultSavePath?: (currentPath?: string) => Promise<string | null>;
  setDefaultSavePath?: (path: string) => Promise<void>;
  revealPath?: (path: string) => Promise<void>;
}

type FetchImpl = typeof fetch;

interface TauriBridge {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
  listen: <T>(
    event: string,
    handler: (event: { payload: T }) => void,
  ) => Promise<() => void>;
  openDirectory: (currentPath?: string) => Promise<string | null>;
  revealPath: (path: string) => Promise<void>;
}

interface CreateExportClientOptions {
  desktopRuntime?: boolean;
  fetchImpl?: FetchImpl;
  tauri?: TauriBridge;
}

interface DesktopExportEvent {
  taskId: string;
  message?: string;
  outputPath?: string;
  error?: string;
}

interface DesktopExportCompleteEvent {
  taskId: string;
  outputPath: string;
}

interface DesktopExportErrorEvent {
  taskId: string;
  error: string;
}



export function normalizeDesktopSavePath(storedPath: string | null | undefined, fallbackPath: string) {
  const trimmed = storedPath?.trim();
  return trimmed || fallbackPath;
}

export function isDesktopRuntime() {
  return typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
}

export function createExportClient(options: CreateExportClientOptions = {}): ExportClient {
  const desktopRuntime = options.desktopRuntime ?? isDesktopRuntime();
  if (desktopRuntime) {
    return createDesktopExportClient(options.tauri);
  }
  return createWebExportClient(options.fetchImpl ?? fetch);
}

function createWebExportClient(fetchImpl: FetchImpl): ExportClient {
  return {
    async getConfig() {
      const response = await fetchImpl('/api/config');
      const config = await response.json();
      return { ...config, isDesktop: false };
    },

    async startExport(request, callbacks) {
      const response = await fetchImpl('/api/export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to start export task');
      }

      const { taskId } = await response.json();
      callbacks.onTaskId?.(taskId);

      return new Promise<ExportResult>((resolve, reject) => {
        const eventSource = new EventSource(`/api/export/stream/${taskId}`);
        const chunks: string[] = [];

        eventSource.addEventListener('log', (event: MessageEvent) => {
          callbacks.onLog(JSON.parse(event.data));
        });

        eventSource.addEventListener('chunk', (event: MessageEvent) => {
          chunks.push(JSON.parse(event.data));
        });

        eventSource.addEventListener('complete', () => {
          eventSource.close();
          if (chunks.length > 0) {
            try {
              downloadZip(chunks);
              resolve({});
            } catch (error) {
              reject(error);
            }
          } else {
            // Files saved directly to local directory (no zip)
            resolve({});
          }
        });

        eventSource.addEventListener('error', (event: MessageEvent) => {
          eventSource.close();
          try {
            reject(new Error(JSON.parse(event.data)));
          } catch {
            reject(new Error('An error occurred during the export process.'));
          }
        });
      });
    },
  };
}

function downloadZip(chunks: string[]) {
  if (chunks.length === 0) {
    throw new Error('No data received');
  }

  const byteArrays = chunks.map((base64) => {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    return new Uint8Array(byteNumbers);
  });

  const blob = new Blob(byteArrays, { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = 'feishu-export.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

function createDesktopExportClient(bridge?: TauriBridge): ExportClient {
  const tauri = bridge ?? createLazyTauriBridge();
  return {
    async getConfig() {
      const config = await tauri.invoke<Omit<ExportConfig, 'isDesktop'>>('get_desktop_config');
      return { ...config, isDesktop: true };
    },

    async setDefaultSavePath(path) {
      await tauri.invoke('set_default_save_path', { path });
    },

    async chooseDefaultSavePath(currentPath) {
      return tauri.openDirectory(currentPath);
    },

    async revealPath(path) {
      await tauri.revealPath(path);
    },

    async startExport(request, callbacks) {
      const taskId = crypto.randomUUID();
      callbacks.onTaskId?.(taskId);

      const unlistenLog = await tauri.listen<DesktopExportEvent>('desktop-export-log', (event) => {
        if (event.payload.taskId === taskId && event.payload.message) {
          callbacks.onLog(event.payload.message);
        }
      });

      return new Promise<ExportResult>((resolve, reject) => {
        let unlistenComplete: (() => void) | null = null;
        let unlistenError: (() => void) | null = null;

        const cleanup = () => {
          unlistenLog();
          unlistenComplete?.();
          unlistenError?.();
        };

        Promise.all([
          tauri.listen<DesktopExportCompleteEvent>('desktop-export-complete', (event) => {
            if (event.payload.taskId !== taskId) return;
            cleanup();
            resolve({ outputPath: event.payload.outputPath });
          }),
          tauri.listen<DesktopExportErrorEvent>('desktop-export-error', (event) => {
            if (event.payload.taskId !== taskId) return;
            cleanup();
            reject(new Error(event.payload.error));
          }),
        ]).then(([unlistenC, unlistenE]) => {
          unlistenComplete = unlistenC;
          unlistenError = unlistenE;
        });


        tauri.invoke<void>('start_desktop_export', { taskId, request })
          .catch((error) => {
            // Invoke itself failed (validation error returned synchronously)
            cleanup();
            reject(error instanceof Error ? error : new Error(String(error)));
          });
      });
    },
  };
}

function createLazyTauriBridge(): TauriBridge {
  return {
    async invoke(command, args) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke(command, args);
    },

    async listen(event, handler) {
      const { listen } = await import('@tauri-apps/api/event');
      return listen(event, handler);
    },

    async openDirectory(currentPath) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        directory: true,
        multiple: false,
        defaultPath: currentPath,
      });
      return typeof selected === 'string' ? selected : null;
    },

    async revealPath(path) {
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      await revealItemInDir(path);
    },
  };
}
