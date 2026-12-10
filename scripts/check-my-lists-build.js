'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const src = path.join(root, 'scripts', 'lr-lists.src.js');
const published = path.join(root, 'public', 'assets', 'js', 'lr-lists.js');
const terserBin = path.join(root, 'node_modules', 'terser', 'bin', 'terser');

if (!fs.existsSync(terserBin)) {
  console.error('Pinned terser binary missing. Run npm install.');
  process.exit(1);
}
if (!fs.existsSync(src)) {
  console.error('Missing source:', src);
  process.exit(1);
}
if (!fs.existsSync(published)) {
  console.error('Missing published artifact:', published);
  process.exit(1);
}

const tmp = path.join(os.tmpdir(), 'lr-lists.build-check.' + process.pid + '.js');
const result = spawnSync(process.execPath, [terserBin, src, '-c', '-m', '-o', tmp], {
  encoding: 'utf8'
});
if (result.status !== 0) {
  console.error(result.stderr || result.stdout || 'terser failed');
  process.exit(result.status || 1);
}

const expected = fs.readFileSync(tmp, 'utf8');
const actual = fs.readFileSync(published, 'utf8');
fs.unlinkSync(tmp);

if (expected !== actual) {
  console.error('public/assets/js/lr-lists.js is out of date with scripts/lr-lists.src.js');
  console.error('Run: npm run build:my-lists');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const pinned = pkg.devDependencies && pkg.devDependencies.terser;
if (!pinned || /[~^>]/.test(String(pinned))) {
  console.error('terser must be pinned to an exact version in package.json devDependencies');
  process.exit(1);
}

if (fs.existsSync(path.join(root, 'public', 'assets', 'js', 'lr-lists.src.js'))) {
  console.error('Source backup must not be published under public/');
  process.exit(1);
}

console.log('My Lists build check passed (minified artifact matches source; terser pinned).');
