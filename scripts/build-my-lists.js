'use strict';

const path = require('node:path');
const { root, runTerser } = require('./my-lists-terser');

const src = path.join(root, 'scripts', 'lr-lists.src.js');
const out = path.join(root, 'public', 'assets', 'js', 'lr-lists.js');

try {
  const info = runTerser([src, '-c', '-m', '-o', out]);
  console.log(
    'Built public/assets/js/lr-lists.js with terser@' +
      info.version +
      (info.usedLocal ? ' (local)' : ' (npx)')
  );
} catch (err) {
  console.error(err && err.message ? err.message : err);
  process.exit((err && err.status) || 1);
}
