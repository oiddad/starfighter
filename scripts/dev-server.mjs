import https from 'node:https';
import os from 'node:os';
import { existsSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import selfsigned from 'selfsigned';
import { buildAll } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const annotationsFile = resolve(root, 'annotations.json');
const PORT = Number(process.env.PORT) || 5173;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function getLanIPs() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

// 1. Initial build
buildAll();

// 2. Generate local HTTPS certificate in pure JS (required by Meta Quest 2 WebXR!)
const lanIPs = getLanIPs();
const altNames = [
  { type: 2, value: 'localhost' },
  { type: 7, ip: '127.0.0.1' },
  ...lanIPs.map((ip) => ({ type: 7, ip })),
];

const pems = selfsigned.generate([{ name: 'commonName', value: 'Starfighter VR Local Dev' }], {
  days: 365,
  keySize: 2048,
  extensions: [{ name: 'subjectAltName', altNames }],
});

// 3. Start HTTPS static server on 0.0.0.0 so Quest 2 on the same Wi-Fi can connect!
const server = https.createServer({ key: pems.private, cert: pems.cert }, (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  // Local Inspector Annotations API (saves feedback pins to annotations.json in project root!)
  if (urlPath === '/api/annotations') {
    if (req.method === 'GET') {
      const content = existsSync(annotationsFile) ? readFileSync(annotationsFile, 'utf8') : '[]';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(content);
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 512 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          writeFileSync(annotationsFile, JSON.stringify(parsed, null, 2), 'utf8');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
        }
      });
      return;
    }
  }

  let filePath = join(distDir, urlPath === '/' ? 'index.html' : urlPath);

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, 'index.html');
  }

  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(readFileSync(filePath));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n=======================================================');
  console.log('  BRICK STARFIGHTER VR — Local HTTPS Server Ready!');
  console.log('=======================================================');
  console.log(`  Desktop Preview:  https://localhost:${PORT}`);
  console.log(`  3D Model Studio:  https://localhost:${PORT}/inspector.html`);
  if (lanIPs.length > 0) {
    for (const ip of lanIPs) {
      console.log(`  Meta Quest 2 URL: https://${ip}:${PORT}`);
    }
  }
  console.log('\n  On Quest 2 Browser:');
  console.log('  1. Open the Meta Quest 2 URL above on the same Wi-Fi');
  console.log('  2. Tap Advanced -> Proceed (one-time local cert prompt)');
  console.log('  3. Tap ENTER VR (QUEST 2) & grab your controllers!');
  console.log('=======================================================\n');
});

// 4. Auto-rebuild when editing src/ or index.html
let rebuildTimer = null;
const scheduleRebuild = () => {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    try {
      buildAll();
    } catch {
      console.error('[watch] Fix the TypeScript error above and save to rebuild.');
    }
  }, 150);
};

watch(resolve(root, 'src'), { recursive: true }, scheduleRebuild);
watch(resolve(root, 'index.html'), scheduleRebuild);
watch(resolve(root, 'inspector.html'), scheduleRebuild);
