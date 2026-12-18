// Bundles rackmap/ into a single Worker module (worker/index.js) that serves the files itself.
// Used for direct `wrangler deploy -c wrangler.inline.jsonc` deploys where asset upload is unavailable.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const root = new URL('../rackmap/', import.meta.url).pathname;
const skip = new Set(['README.md', 'supabase', '_headers', '.assetsignore']);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), rel = relative(root, p);
    if (skip.has(rel.split('/')[0])) continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (types[extname(p)] || /LICENSE$/.test(p)) {
      const bin = ['.png', '.ico'].includes(extname(p));
      files['/' + rel] = { type: types[extname(p)] || 'text/plain; charset=utf-8', body: bin ? readFileSync(p).toString('base64') : readFileSync(p, 'utf8'), b64: bin };
    }
  }
})(root);

const src = `const FILES = ${JSON.stringify(files)};
const SEC = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
export default {
  async fetch(req) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    let path = new URL(req.url).pathname;
    if (path.endsWith('/')) path += 'index.html';
    const f = FILES[path] || FILES['/index.html'];
    const body = f.b64 ? Uint8Array.from(atob(f.body), (c) => c.charCodeAt(0)) : f.body;
    const headers = { 'Content-Type': f.type, ...SEC, 'Cache-Control': path.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache' };
    return new Response(req.method === 'HEAD' ? null : body, { headers });
  },
};
`;
mkdirSync(new URL('../worker/', import.meta.url).pathname, { recursive: true });
writeFileSync(new URL('../worker/index.js', import.meta.url).pathname, src);
console.log(`Bundled ${Object.keys(files).length} files, ${(src.length / 1024).toFixed(0)} KiB`);
