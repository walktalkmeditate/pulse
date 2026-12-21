import type { ImportReport, Listing } from './types';

const EXPORT_NAME = 'pulse-sits.zip';
/** The most pulse open takes in one upload. */
const UPLOAD_LIMIT = 4 * 1024 ** 3;
const TOO_LARGE = 'too large to import here (over 4 GB); use pulse import';
export const GONE = 'That sit isn’t here anymore.';

export interface SessionStore {
  /** Whether sits live in a folder behind `pulse open`, or in this browser. */
  readonly kind: 'folder' | 'browser';
  list(): Promise<Listing>;
  get(file: string): Promise<string>;
  trash(file: string): Promise<string>;
  restore(name: string): Promise<string>;
  /** Every sit as a zip, and the name to save it under. */
  exportAll(): Promise<{ blob: Blob; name: string }>;
  /** Adds the sits in one zip or session file. */
  importFile(file: File): Promise<ImportReport>;
}

export type StoreErrorKind = 'key' | 'closed' | 'missing' | 'failed';

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
    /** The sits an import added before it stopped here. */
    readonly added: string[] = [],
  ) {
    super(message);
  }
}

/** Sits in the folder that `pulse open` serves on 127.0.0.1. */
export class FolderStore implements SessionStore {
  readonly kind = 'folder';
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly token: string | null,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? fetch.bind(globalThis);
  }

  async list(): Promise<Listing> {
    return (await this.call('GET', '/api/sits')).json();
  }

  async get(file: string): Promise<string> {
    return (await this.call('GET', `/api/sits/${encodeURIComponent(file)}`)).text();
  }

  async trash(file: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/sits/${encodeURIComponent(file)}/trash`)).json();
    return answer.trashed;
  }

  async restore(name: string): Promise<string> {
    const answer = await (await this.call('POST', `/api/trash/${encodeURIComponent(name)}/restore`)).json();
    return answer.restored;
  }

  async exportAll(): Promise<{ blob: Blob; name: string }> {
    const response = await this.call('GET', '/api/export');
    const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
    return { blob: await response.blob(), name: named?.[1] ?? EXPORT_NAME };
  }

  async importFile(file: File): Promise<ImportReport> {
    if (file.size > UPLOAD_LIMIT) return { added: [], skipped: 0, invalid: [{ name: file.name, reason: TOO_LARGE }] };
    const named = { 'X-Pulse-File-Name': encodeURIComponent(file.name) };
    return (await this.call('POST', '/api/import', file, named)).json();
  }

  private async call(method: string, path: string, body?: Blob, extra: Record<string, string> = {}): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method,
        headers: { ...(this.token ? { 'X-Pulse-Token': this.token } : {}), ...extra },
        body,
      });
    } catch {
      throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
    }
    if (response.status === 401) {
      throw new StoreError('key', "This page's key no longer works. Run `pulse open` again.");
    }
    if (response.status === 404) {
      throw new StoreError('missing', GONE);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new StoreError('failed', body.error ?? `pulse open answered ${response.status}`);
    }
    return response;
  }
}
