'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');

function getPinnedTerserVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const pinned = pkg.devDependencies && pkg.devDependencies.terser;
  if (!pinned || /[~^><= ]/.test(String(pinned)) || !/^\d+\.\d+\.\d+$/.test(String(pinned))) {
    throw new Error('terser must be pinned to an exact x.y.z version in package.json devDependencies');
  }
  return String(pinned);
}

function localTerserBin(version) {
  const pkgPath = path.join(root, 'node_modules', 'terser', 'package.json');
  const bin = path.join(root, 'node_modules', 'terser', 'bin', 'terser');
  if (!fs.existsSync(pkgPath) || !fs.existsSync(bin)) return null;
  const installed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  if (installed !== version) {
    throw new Error(
      'Local terser ' + installed + ' does not match pinned ' + version + '. Run: npm install'
    );
  }
  return bin;
}

function runTerser(args, options) {
  options = options || {};
  const version = getPinnedTerserVersion();
  const localBin = localTerserBin(version);
  let command;
  let commandArgs;
  if (localBin) {
    command = process.execPath;
    commandArgs = [localBin].concat(args);
  } else {
    // CI historically runs `npm run check` without npm install. Fetch the exact
    // pinned package on demand so the source↔minified check stays meaningful.
    command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    commandArgs = ['--yes', 'terser@' + version].concat(args);
  }
  const result = spawnSync(command, commandArgs, {
    encoding: 'utf8',
    cwd: root,
    env: process.env,
    shell: process.platform === 'win32'
  });
  if (options.returnResult) return { version: version, usedLocal: !!localBin, result: result };
  if (result.status !== 0) {
    const err = new Error(result.stderr || result.stdout || 'terser failed');
    err.status = result.status || 1;
    throw err;
  }
  return { version: version, usedLocal: !!localBin };
}

module.exports = {
  root: root,
  getPinnedTerserVersion: getPinnedTerserVersion,
  runTerser: runTerser
};
