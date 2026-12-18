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

describe('moving sits in and out', () => {
  it('downloads the export under the name pulse open gives it', async () => {
    // #given
    const fetcher = (async () =>
      new Response(new Blob(['PK zip']), {
        status: 200,
        headers: { 'content-disposition': 'attachment; filename="pulse-sits-2026-12-17.zip"' },
      })) as typeof fetch;
    // #when
    const exported = await new FolderStore('t', fetcher).exportAll();
    // #then
    expect(exported.name).toBe('pulse-sits-2026-12-17.zip');
    expect(await exported.blob.text()).toBe('PK zip');
  });

  it('says what pulse open said when there is nothing to export', async () => {
    // #given
    const store = new FolderStore('t', fake(409, { error: 'no sits to export' }));
    // #when
    const err = await failure(store.exportAll());
    // #then
    expect(err.message).toBe('no sits to export');
  });

  it('lists a file over 4 GB with where to import it, without sending it', async () => {
    // #given
    const calls: Call[] = [];
    const store = new FolderStore('t', fake(200, {}, calls));
    const huge = new File(['PK'], 'pulse-sits-2026-12-17.zip');
    Object.defineProperty(huge, 'size', { value: 5 * 1024 ** 3 });
    // #when
    const report = await store.importFile(huge);
    // #then
    expect(calls).toEqual([]);
    expect(report).toEqual({
      added: [],
      skipped: 0,
      invalid: [{ name: 'pulse-sits-2026-12-17.zip', reason: 'too large to import here (over 4 GB); use pulse import' }],
    });
  });

  it('sends one file to import with its name, and reads back the report', async () => {
    // #given
    const sent: { url: string; method: string; token: string | null; name: string | null; body: unknown }[] = [];
    const report = { added: ['2026-12-14_0730_zazen.pulse.json'], skipped: 1, invalid: [] };
    const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      sent.push({
        url: String(url),
        method: init?.method ?? 'GET',
        token: headers.get('X-Pulse-Token'),
        name: headers.get('X-Pulse-File-Name'),
        body: init?.body,
      });
      return new Response(JSON.stringify(report), { status: 200 });
    }) as typeof fetch;
    const file = new File(['{}'], '瞑想 sits.zip');
    // #when
    const answer = await new FolderStore('t', fetcher).importFile(file);
    // #then
    expect(answer).toEqual(report);
    expect(sent).toEqual([
      { url: '/api/import', method: 'POST', token: 't', name: '%E7%9E%91%E6%83%B3%20sits.zip', body: file },
    ]);
  });
});
