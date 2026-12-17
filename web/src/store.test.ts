import { describe, expect, it } from 'vitest';
import { FolderStore, StoreError } from './store';

interface Call {
  url: string;
  method: string;
  token: string | null;
}

function fake(status: number, body: unknown, calls: Call[] = []) {
  const fetcher = async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method ?? 'GET', token: headers.get('X-Pulse-Token') });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status });
  };
  return fetcher as typeof fetch;
}

async function failure(promise: Promise<unknown>): Promise<StoreError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error('expected a StoreError');
}

describe('FolderStore', () => {
  it('sends the token with every call', async () => {
    const calls: Call[] = [];
    const store = new FolderStore('secret', fake(200, { sits: [], problems: [] }, calls));
    await store.list();
    expect(calls).toEqual([{ url: '/api/sits', method: 'GET', token: 'secret' }]);
  });

  it('asks for sits, trash, and restore by escaped file name', async () => {
    const calls: Call[] = [];
    const file = 'a b#c.pulse.json';
    await new FolderStore('t', fake(200, '{"version":1}', calls)).get(file);
    expect(await new FolderStore('t', fake(200, { trashed: 'x.pulse.json' }, calls)).trash(file)).toBe(
      'x.pulse.json',
    );
    expect(await new FolderStore('t', fake(200, { restored: 'y.pulse.json' }, calls)).restore(file)).toBe(
      'y.pulse.json',
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/sits/a%20b%23c.pulse.json',
      'POST /api/sits/a%20b%23c.pulse.json/trash',
      'POST /api/trash/a%20b%23c.pulse.json/restore',
    ]);
  });

  it('says plainly when the key no longer works', async () => {
    const err = await failure(new FolderStore('old', fake(401, { error: 'nope' })).list());
    expect(err.kind).toBe('key');
    expect(err.message).toBe("This page's key no longer works. Run `pulse open` again.");
  });

  it('says plainly when pulse open has closed', async () => {
    const closed = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const err = await failure(new FolderStore('t', closed).list());
    expect(err.kind).toBe('closed');
    expect(err.message).toBe('pulse open has closed. Run it again to keep looking.');
  });

  it('passes on what the server said went wrong', async () => {
    const err = await failure(new FolderStore('t', fake(500, { error: "couldn't move it" })).trash('a.pulse.json'));
    expect(err.kind).toBe('failed');
    expect(err.message).toBe("couldn't move it");
    const gone = await failure(new FolderStore('t', fake(404, { error: 'not here' })).get('a'));
    expect(gone.kind).toBe('missing');
    expect(gone.message).toBe('That sit isn’t here anymore.');
  });
});
