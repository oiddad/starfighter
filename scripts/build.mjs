import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const vendorDir = resolve(distDir, 'vendor');

export function buildAll() {
  mkdirSync(vendorDir, { recursive: true });

  // Compile TypeScript using pure-JS tsc (no native binaries needed!)
  const tscJs = resolve(root, 'node_modules/typescript/bin/tsc');
  execFileSync(process.execPath, [tscJs], { cwd: root, stdio: 'inherit' });

  // Copy static assets + Three.js ES module into dist/
  copyFileSync(resolve(root, 'index.html'), resolve(distDir, 'index.html'));
  copyFileSync(resolve(root, 'inspector.html'), resolve(distDir, 'inspector.html'));
  copyFileSync(resolve(root, 'src/style.css'), resolve(distDir, 'style.css'));
  copyFileSync(resolve(root, 'src/inspector.css'), resolve(distDir, 'inspector.css'));
  copyFileSync(
    resolve(root, 'node_modules/three/build/three.module.js'),
    resolve(vendorDir, 'three.module.js'),
  );
  copyFileSync(
    resolve(root, 'node_modules/three/build/three.core.js'),
    resolve(vendorDir, 'three.core.js'),
  );
  console.log('[build] Starfighter VR built cleanly to dist/');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildAll();
}
