import { mkdir, readFile, writeFile } from 'node:fs/promises';

const frontend = (file) => new URL(`../frontend/${file}`, import.meta.url);
const [index, styles, photo, ...modules] = await Promise.all([
  readFile(frontend('index.html'), 'utf8'),
  readFile(frontend('styles.css'), 'utf8'),
  readFile(frontend('advent.jpg')),
  ...[frontend('icons.mjs'), frontend('calendar.mjs'), new URL('./api.mjs', import.meta.url), frontend('app.mjs')]
    .map((file) => readFile(file, 'utf8')),
]);

// Inline the small browser modules and assets so the same page works from disk or a hosted subdirectory.
const script = modules.join('\n').replace(/^import [^\n]+;\r?\n/gm, '').replace(/^export /gm, '').replace(/<\/script/gi, '<\\/script');
const css = `:root{--demo-photo:url('data:image/jpeg;base64,${photo.toString('base64')}')}\n` +
  styles.replace(/^@import[^\n]*\n/m, '').replaceAll("url('/advent.jpg')", 'var(--demo-photo)');
const page = index
  .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>${css}</style>`)
  .replace('<script type="module" src="/app.mjs"></script>', () => `<script type="module">${script}</script>`);
const output = new URL('../dist/demo/', import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(new URL('index.html', output), page);
console.log('Đã tạo bản demo tại dist/demo/index.html');
