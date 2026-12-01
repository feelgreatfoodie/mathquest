// Fails when Reading's JS, CSS and HTML are over 400 KB gzipped, or the sound review page is in the build. Run after
// `npm run build:reading`. Art, pictures, sounds and fonts are precached and counted apart.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const LIMIT = 400 * 1024;
const APART = /^(art|pictures|sounds|fonts)\//;

/** Each picture and art file must be built and listed in the service worker's precache, or it is blank offline. */
export function checkBundle(dir, precached = []) {
  const files = existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => relative(dir, join(d.parentPath, d.name)))
    : [];
  const counted = files.filter((f) => /\.(js|css|html)$/.test(f) && !APART.test(f));
  const bytes = counted.reduce((n, f) => n + gzipSync(readFileSync(join(dir, f))).length, 0);
  const problems = [];
  if (!counted.length) problems.push('nothing is built');
  if (bytes > LIMIT) problems.push(`${bytes} bytes gzipped, over ${LIMIT}`);
  if (files.some((f) => f.endsWith('sound-review.html'))) problems.push('sound-review.html is in the build');
  const sw = files.includes('sw.js') ? readFileSync(join(dir, 'sw.js'), 'utf8') : '';
  for (const p of precached) {
    if (!files.includes(p)) problems.push(`${p} is not in the build`);
    else if (!sw.includes(`url:"${p}"`)) problems.push(`${p} is not precached`);
  }
  return { bytes, problems };
}

export const artFiles = () =>
  readdirSync(new URL('../reading/public/art', import.meta.url)).filter((f) => f.endsWith('.svg')).sort().map((f) => `art/${f}`);

export const pictureFiles = () =>
  Object.values(JSON.parse(readFileSync(new URL('../reading/src/content/pictures.json', import.meta.url), 'utf8'))).flatMap((p) => (p.kind === 'svg' ? [p.file] : []));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { bytes, problems } = checkBundle(fileURLToPath(new URL('../reading/dist', import.meta.url)), [...pictureFiles(), ...artFiles()]);
  console.log(`reading bundle: ${bytes} bytes gzipped (limit ${LIMIT})`);
  for (const p of problems) console.error(`FAIL ${p}`);
  process.exit(problems.length ? 1 : 0);
}
