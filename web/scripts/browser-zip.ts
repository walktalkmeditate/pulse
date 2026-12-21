// Writes the session files in a folder as a zip, with the page's own zip code,
// the way "export all sits" names them. Run by make-zip-fixtures.sh.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeZip } from '../src/zip.ts';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('usage: browser-zip.ts <sits folder> <zip>');
const names = readdirSync(from)
  .filter((name) => name.endsWith('.pulse.json'))
  .sort();
const zip = await writeZip(names.map((name) => ({ name: `sits/${name}`, data: new Blob([readFileSync(join(from, name))]) })));
writeFileSync(to, new Uint8Array(await zip.arrayBuffer()));
