'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { root, getPinnedTerserVersion, runTerser } = require('./my-lists-terser');

const src = path.join(root, 'scripts', 'lr-lists.src.js');
const published = path.join(root, 'public', 'assets', 'js', 'lr-lists.js');

if (!fs.existsSync(src)) {
  console.error('Missing source:', src);
  process.exit(1);
}
if (!fs.existsSync(published)) {
  console.error('Missing published artifact:', published);
  process.exit(1);
}

let version;
try {
  version = getPinnedTerserVersion();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const tmp = path.join(os.tmpdir(), 'lr-lists.build-check.' + process.pid + '.js');
let info;
try {
  info = runTerser([src, '-c', '-m', '-o', tmp]);
} catch (err) {
  console.error(err && err.message ? err.message : err);
  process.exit((err && err.status) || 1);
}

const expected = fs.readFileSync(tmp, 'utf8');
const actual = fs.readFileSync(published, 'utf8');
fs.unlinkSync(tmp);

if (expected !== actual) {
  console.error('public/assets/js/lr-lists.js is out of date with scripts/lr-lists.src.js');
  console.error('Rebuild with the pinned terser@' + version + ': npm run build:my-lists');
  process.exit(1);
}

if (fs.existsSync(path.join(root, 'public', 'assets', 'js', 'lr-lists.src.js'))) {
  console.error('Source backup must not be published under public/');
  process.exit(1);
}

console.log(
  'My Lists build check passed (minified artifact matches source; terser@' +
    version +
    (info.usedLocal ? ', local' : ', npx') +
    ').'
);
