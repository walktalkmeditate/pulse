/**
 * Photographs the running site in headless Chrome, to look at every state of
 * the lake by eye:
 *
 *   npx vite preview --port 4199 --host 127.0.0.1 &
 *   node scripts/shoot.ts http://127.0.0.1:4199/ out '[{"name":"home","size":[1440,900],
 *     "steps":[{"run":"scrollTo(0, 2000)","wait":2000,"shot":"story"}]}]'
 *
 * Each view opens its own tab, at `size`, in `theme` ("dark" unless told),
 * and walks its steps: `run` some JavaScript, `input` DevTools input events,
 * `wait` that many ms, then take a `shot`, a JPEG unless its name ends in
 * .png. Errors on the page are printed.
 * CHROME names another Chrome than the Mac's own.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Step {
  run?: string;
  input?: [string, Record<string, unknown>][];
  wait?: number;
  shot?: string;
}
interface View {
  name: string;
  size?: [number, number];
  theme?: 'dark' | 'light';
  reduced?: boolean;
  hash?: string;
  steps: Step[];
}

const [site, out, plan] = process.argv.slice(2);
if (!site || !out || !plan) throw new Error('usage: shoot.ts <site> <folder> <views as JSON>');
const views: View[] = JSON.parse(plan);
await fetch(site).catch(() => {
  throw new Error(`nothing answers at ${site}`);
});
mkdirSync(out, { recursive: true });

const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pulse-shoot-'))}`,
    '--no-first-run',
    '--hide-scrollbars',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    ...(process.env.CHROME_FLAGS?.split(' ') ?? []),
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
const address = await new Promise<string>((found) => {
  let said = '';
  chrome.stderr.on('data', (chunk) => {
    said += chunk;
    const match = said.match(/ws:\/\/\S+/);
    if (match) found(match[0]);
  });
});
const socket = new WebSocket(address);
await new Promise((open) => socket.addEventListener('open', open));

type Reply = { result?: Record<string, any>; error?: { message: string } };
const waiting = new Map<number, (reply: Reply) => void>();
let asked = 0;
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(String(data));
  if (message.id) waiting.get(message.id)?.(message);
  else if (message.method === 'Runtime.exceptionThrown') {
    const { exception, text } = message.params.exceptionDetails;
    console.log('PAGE ERROR', exception?.description ?? text);
  } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
    console.log('PAGE LOG', message.params.entry.text, message.params.entry.url ?? '');
  }
});
async function ask(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, any>> {
  const id = ++asked;
  const reply = await new Promise<Reply>((answered) => {
    waiting.set(id, answered);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
  return reply.result ?? {};
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function photograph({ name, size = [1440, 900], theme = 'dark', reduced = false, hash = '', steps }: View): Promise<void> {
  const { browserContextId } = await ask('Target.createBrowserContext');
  const { targetId } = await ask('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
  const { sessionId } = await ask('Target.attachToTarget', { targetId, flatten: true });
  const [width, height] = size;
  for (const domain of ['Runtime', 'Log', 'Page']) await ask(`${domain}.enable`, {}, sessionId);
  await ask('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  await ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }, sessionId);
  const features = [
    { name: 'prefers-color-scheme', value: theme },
    { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' },
  ];
  await ask('Emulation.setEmulatedMedia', { features }, sessionId);
  await ask('Page.navigate', { url: site + hash }, sessionId);
  await pause(1500);
  for (const { run, input = [], wait = 500, shot } of steps) {
    if (run) {
      const { result, exceptionDetails } = await ask('Runtime.evaluate', { expression: run, returnByValue: true, awaitPromise: true }, sessionId);
      if (exceptionDetails) console.log(name, 'FAILED', exceptionDetails.exception?.description);
      else if (result?.value !== undefined && result.value !== null) console.log(name, JSON.stringify(result.value));
    }
    for (const [method, params] of input) await ask(method, params, sessionId);
    await pause(wait);
    if (!shot) continue;
    const file = shot.endsWith('.png') ? shot : `${shot}.jpg`;
    const { data } = await ask('Page.captureScreenshot', file.endsWith('.png') ? { format: 'png' } : { format: 'jpeg', quality: 86 }, sessionId);
    writeFileSync(join(out!, `${name}-${file}`), Buffer.from(data, 'base64'));
  }
  await ask('Target.closeTarget', { targetId });
}

try {
  await Promise.all(views.map(photograph));
} finally {
  chrome.kill();
}
process.exit();
