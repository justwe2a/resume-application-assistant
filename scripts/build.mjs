import { cp, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { deflateSync } from 'node:zlib';

const preview = process.argv.includes('--preview');
if (process.platform === 'win32' && !preview) await import('./build-native.mjs');

const outdir = preview ? 'release/preview/extension' : 'dist';
const output = new URL('../' + outdir + '/', import.meta.url);
await mkdir(output, { recursive: true });
for (const file of await readdir(output, { withFileTypes: true })) {
  if (file.isFile() && /^(?:chunk|documents|lib|pdf)-[A-Z\d]{8}\.js(?:\.LEGAL\.txt)?$/.test(file.name)) await unlink(new URL(file.name, output));
}
await cp(new URL('../extension/', import.meta.url), output, { recursive: true });

const shared = {
  bundle: true,
  target: ['chrome116'],
  logLevel: 'info',
  legalComments: 'linked',
  define: { 'process.env.NODE_ENV': '"production"' },
};
await Promise.all([
  build({ ...shared, entryPoints: ['src/archive.tsx', 'src/panel.tsx'], outdir, format: 'esm', splitting: true }),
  build({ ...shared, entryPoints: ['src/background.ts', 'src/content.ts'], outdir, format: 'iife' }),
]);

const pdf = new URL('../node_modules/pdfjs-dist/', import.meta.url);
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(new URL(`${name}/`, pdf), new URL(`pdf/${name}/`, output), { recursive: true });
}
await cp(new URL('legacy/build/pdf.worker.min.mjs', pdf), new URL('pdf/worker.mjs', output));
await cp(new URL('LICENSE', pdf), new URL('pdf/LICENSE', output));

// Draw a small document/check icon directly into the RGBA pixels of the toolbar icon.
const size = 128;
const rgba = Buffer.alloc(size * (1 + size * 4));
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const offset = y * (1 + size * 4) + 1 + x * 4;
    const round = Math.hypot(Math.max(24 - x, x - 103, 0), Math.max(24 - y, y - 103, 0));
    if (round > 23) continue;
    const paper = x >= 39 && x <= 86 && y >= 28 && y <= 94 && (x <= 71 || y >= 43 || x - 71 <= y - 28);
    const ruled = x >= 48 && x <= 75 && ((y >= 52 && y <= 55) || (y >= 63 && y <= 66));
    const check = x >= 68 && x <= 101 && y >= 72 && y <= 97
      && ((x <= 80 && Math.abs(y - x - 15) <= 3) || (x >= 77 && Math.abs(y + x - 169) <= 4));
    rgba.set(check ? [135, 235, 191, 255] : paper && !ruled ? [246, 248, 251, 255] : [15, 37, 61, 255], offset);
  }
}
function chunk(name, data) {
  const typeAndData = Buffer.concat([Buffer.from(name), data]);
  let crc = 0xffffffff;
  for (const byte of typeAndData) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, typeAndData, checksum]);
}
const header = Buffer.from([0, 0, 0, size, 0, 0, 0, size, 8, 6, 0, 0, 0]);
await writeFile(new URL('icon.png', output), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(rgba)), chunk('IEND', Buffer.alloc(0)),
]));
