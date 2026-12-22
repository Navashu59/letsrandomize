#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const auditScript = path.join(__dirname, "content-quality-audit.js");
const configPath = path.join(repoRoot, "planning/content-quality.json");
const targetRel = path.join("methodology", "list-shuffle-distribution-test", "index.html");
const otherRel = path.join("methodology", "index.html");
const similarRel = path.join("methodology", "list-shuffle-distribution-test-copy", "index.html");

function copyPublic() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "author-rule-"));
  fs.cpSync(path.join(repoRoot, "public"), dir, { recursive: true });
  return dir;
}

function runAudit(root) {
  return spawnSync(process.execPath, [auditScript, root, configPath], {
    encoding: "utf8",
    env: { ...process.env, CONTENT_AUDIT_SKIP_AUTHOR_RULE_TEST: "1" }
  });
}

function read(root, rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function write(root, rel, html) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

function replaceAuthor(html, authorJson) {
  assert.match(html, /"author"\s*:\s*\{[\s\S]*?\}/);
  return html.replace(/"author"\s*:\s*\{[\s\S]*?\}/, `"author":${authorJson}`);
}

function removeAuthor(html) {
  return html.replace(/,?"author"\s*:\s*\{[\s\S]*?\}/, "");
}

function expectPass(label, result) {
  if (result.status !== 0) {
    console.error(result.stdout);
    console.error(result.stderr);
  }
  assert.equal(result.status, 0, `${label} should pass`);
  assert.match(result.stdout, /Content audit passed for 70 indexable page/);
  console.log(`PASS ${label}`);
}

function expectFail(label, result, pattern) {
  assert.notEqual(result.status, 0, `${label} should fail`);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output.replace(/\\"/g, '"'), pattern, `${label} failure text`);
  console.log(`PASS ${label}`);
}

const live = runAudit(path.join(repoRoot, "public"));
expectPass("live public tree with organization author on the target page", live);
assert.match(live.stdout, /"indexablePages": 70/);

{
  const root = copyPublic();
  write(root, targetRel, replaceAuthor(read(root, targetRel), '{"@type":"Organization","name":"Wrong Org","url":"https://letsrandomize.org/"}'));
  expectFail(
    "target page with wrong author name fails",
    runAudit(root),
    /\/methodology\/list-shuffle-distribution-test\/: structured author must be Organization "LetsRandomize"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  write(root, targetRel, replaceAuthor(read(root, targetRel), '{"@type":"Person","name":"LetsRandomize","url":"https://letsrandomize.org/"}'));
  expectFail(
    "target page with wrong author type fails",
    runAudit(root),
    /\/methodology\/list-shuffle-distribution-test\/: structured author must be Organization "LetsRandomize"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  write(root, targetRel, replaceAuthor(read(root, targetRel), '{"@type":"Organization","name":"LetsRandomize","url":"https://letsrandomize.org/about/"}'));
  expectFail(
    "target page with wrong author URL fails",
    runAudit(root),
    /\/methodology\/list-shuffle-distribution-test\/: structured author must be Organization "LetsRandomize"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  write(root, targetRel, removeAuthor(read(root, targetRel)));
  expectFail(
    "target page missing required author fails",
    runAudit(root),
    /\/methodology\/list-shuffle-distribution-test\/: structured author is required/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  const methodology = read(root, otherRel);
  assert.match(methodology, /"@type": "Person", "name": "Sam Parker"/);
  expectPass("other previously checked pages still using Sam Parker pass", runAudit(root));
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  write(root, otherRel, replaceAuthor(read(root, otherRel), '{"@type":"Organization","name":"LetsRandomize","url":"https://letsrandomize.org/"}'));
  expectFail(
    "another page changed to organization attribution fails",
    runAudit(root),
    /\/methodology\/: structured author must be Person "Sam Parker"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  const targetHtml = read(root, targetRel);
  write(root, similarRel, targetHtml.replace(
    "https://letsrandomize.org/methodology/list-shuffle-distribution-test/",
    "https://letsrandomize.org/methodology/list-shuffle-distribution-test-copy/"
  ));
  expectFail(
    "a similar path does not get the exception",
    runAudit(root),
    /\/methodology\/list-shuffle-distribution-test-copy\/: structured author must be Person "Sam Parker"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = copyPublic();
  write(root, otherRel, replaceAuthor(read(root, otherRel), '{"@type":"Organization","name":"LetsRandomize","url":"https://letsrandomize.org/"}'));
  expectFail(
    "another Methodology page does not get the exception",
    runAudit(root),
    /\/methodology\/: structured author must be Person "Sam Parker"/
  );
  fs.rmSync(root, { recursive: true, force: true });
}

console.log("Content author-rule tests passed.");
