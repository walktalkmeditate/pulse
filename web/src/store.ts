import type { Listing } from './types';

export interface SessionStore {
  list(): Promise<Listing>;
  get(file: string): Promise<string>;
  trash(file: string): Promise<string>;
  restore(name: string): Promise<string>;
}

export type StoreErrorKind = 'key' | 'closed' | 'missing' | 'failed';

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
  ) {
    super(message);
  }
}

/** Sits in the folder that `pulse open` serves on 127.0.0.1. */
export class FolderStore implements SessionStore {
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

  private async call(method: string, path: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method,
        headers: this.token ? { 'X-Pulse-Token': this.token } : {},
      });
    } catch {
      throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
    }
    if (response.status === 401) {
      throw new StoreError('key', "This page's key no longer works. Run `pulse open` again.");
    }
    if (response.status === 404) {
      throw new StoreError('missing', 'That sit isn’t here any more.');
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new StoreError('failed', body.error ?? `pulse open answered ${response.status}`);
    }
    return response;
  }
}
