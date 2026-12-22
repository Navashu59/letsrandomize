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
const publicRoot = path.join(repoRoot, "public");
const targetRel = path.join("methodology", "list-shuffle-distribution-test", "index.html");
const methodologyRel = path.join("methodology", "index.html");
const listRandomizerRel = path.join("tools", "list-randomizer", "index.html");
const similarRel = path.join("methodology", "list-shuffle-distribution-test-copy", "index.html");
const approvedOrg = {
  "@type": "Organization",
  name: "LetsRandomize",
  url: "https://letsrandomize.org/"
};

function copyPublic() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "author-rule-"));
  fs.cpSync(publicRoot, dir, { recursive: true });
  return dir;
}

function runAudit(root, extraEnv = {}) {
  return spawnSync(process.execPath, [auditScript, root, configPath], {
    encoding: "utf8",
    env: { ...process.env, CONTENT_AUDIT_SKIP_AUTHOR_RULE_TEST: "1", ...extraEnv }
  });
}

function runOuterAudit(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  delete env.CONTENT_AUDIT_SKIP_AUTHOR_RULE_TEST;
  return spawnSync(process.execPath, [auditScript, publicRoot, configPath], {
    encoding: "utf8",
    env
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

function parseAuditReport(stdout) {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  assert.ok(start >= 0 && end > start, "audit report JSON is required");
  return JSON.parse(stdout.slice(start, end + 1));
}

function mutateTargetJsonLd(html, mutator) {
  let replaced = false;
  const next = html.replace(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
    (_, json) => {
      const data = JSON.parse(json);
      mutator(data);
      replaced = true;
      return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    }
  );
  assert.equal(replaced, true, "target TechArticle JSON-LD must be present before mutation");
  return next;
}

function replaceAuthor(html, authorJson) {
  assert.match(html, /"author"\s*:\s*\{[\s\S]*?\}/);
  return html.replace(/"author"\s*:\s*\{[\s\S]*?\}/, `"author":${authorJson}`);
}

function expectPass(label, result) {
  if (result.status !== 0) {
    console.error(result.stdout);
    console.error(result.stderr);
  }
  assert.equal(result.status, 0, `${label} should pass`);
  const report = parseAuditReport(result.stdout);
  assert.equal(Number.isInteger(report.indexablePages), true, `${label} must report an integer indexable page count`);
  assert.ok(report.indexablePages > 0, `${label} must report a positive indexable page count`);
  assert.deepEqual(report.failures, [], `${label} must report no audit failures`);
  assert.match(
    result.stdout,
    new RegExp(`Content audit passed for ${report.indexablePages} indexable page`)
  );
  console.log(`PASS ${label}`);
  return report;
}

function expectFail(label, result, pattern) {
  assert.notEqual(result.status, 0, `${label} should fail`);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output.replace(/\\"/g, '"'), pattern, `${label} failure text`);
  console.log(`PASS ${label}`);
}

function withCopy(label, mutate, pattern) {
  const root = copyPublic();
  try {
    mutate(root);
    if (pattern) expectFail(label, runAudit(root), pattern);
    else expectPass(label, runAudit(root));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const live = runAudit(publicRoot);
const liveReport = expectPass("live public tree with organization author on the target page", live);
assert.equal(liveReport.indexablePages, parseAuditReport(live.stdout).indexablePages);

withCopy(
  "target page with wrong author name fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.author = { ...approvedOrg, name: "Wrong Org" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle author must be Organization "LetsRandomize"/
);

withCopy(
  "target page with wrong author type fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.author = { ...approvedOrg, "@type": "Person" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle author must be Organization "LetsRandomize"/
);

withCopy(
  "target page with wrong author URL fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.author = { ...approvedOrg, url: "https://letsrandomize.org/about/" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle author must be Organization "LetsRandomize"/
);

withCopy(
  "target page missing required author fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    delete article.author;
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle author is required/
);

withCopy(
  "target page with wrong publisher name fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.publisher = { ...approvedOrg, name: "Wrong Org" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle publisher must be Organization "LetsRandomize"/
);

withCopy(
  "target page with wrong publisher type fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.publisher = { ...approvedOrg, "@type": "Person" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle publisher must be Organization "LetsRandomize"/
);

withCopy(
  "target page with wrong publisher URL fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article.publisher = { ...approvedOrg, url: "https://letsrandomize.org/about/" };
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle publisher must be Organization "LetsRandomize"/
);

withCopy(
  "target page missing required publisher fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    delete article.publisher;
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle publisher is required/
);

withCopy(
  "target TechArticle missing author still fails when another JSON-LD object has the organization author",
  (root) => {
    let html = mutateTargetJsonLd(read(root, targetRel), (article) => {
      delete article.author;
    });
    html = html.replace(
      "</head>",
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Unrelated structured data",
        author: approvedOrg
      })}</script></head>`
    );
    write(root, targetRel, html);
  },
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle author is required/
);

withCopy(
  "target page missing TechArticle fails",
  (root) => write(root, targetRel, mutateTargetJsonLd(read(root, targetRel), (article) => {
    article["@type"] = "Article";
  })),
  /\/methodology\/list-shuffle-distribution-test\/: TechArticle JSON-LD is required/
);

withCopy(
  "target page with invalid JSON-LD fails",
  (root) => write(
    root,
    targetRel,
    read(root, targetRel).replace(
      /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
      '<script type="application/ld+json">{</script>'
    )
  ),
  /\/methodology\/list-shuffle-distribution-test\/: invalid JSON-LD/
);

{
  const root = copyPublic();
  try {
    const methodology = read(root, methodologyRel);
    const listRandomizer = read(root, listRandomizerRel);
    assert.match(methodology, /"@type": "Person", "name": "Sam Parker"/);
    assert.match(listRandomizer, /"@type": "Person"/);
    assert.match(listRandomizer, /"name": "Sam Parker"/);
    expectPass("other previously checked pages still using Sam Parker pass", runAudit(root));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

withCopy(
  "a List Randomizer tool page changed to organization attribution fails",
  (root) => write(
    root,
    listRandomizerRel,
    replaceAuthor(
      read(root, listRandomizerRel),
      '{"@type":"Organization","name":"LetsRandomize","url":"https://letsrandomize.org/"}'
    )
  ),
  /\/tools\/list-randomizer\/: structured author must be Person "Sam Parker"/
);

withCopy(
  "a similar path does not get the exception",
  (root) => {
    const targetHtml = read(root, targetRel);
    write(root, similarRel, targetHtml.replace(
      "https://letsrandomize.org/methodology/list-shuffle-distribution-test/",
      "https://letsrandomize.org/methodology/list-shuffle-distribution-test-copy/"
    ));
  },
  /\/methodology\/list-shuffle-distribution-test-copy\/: structured author must be Person "Sam Parker"/
);

withCopy(
  "another Methodology page does not get the exception",
  (root) => write(
    root,
    methodologyRel,
    replaceAuthor(
      read(root, methodologyRel),
      '{"@type":"Organization","name":"LetsRandomize","url":"https://letsrandomize.org/"}'
    )
  ),
  /\/methodology\/: structured author must be Person "Sam Parker"/
);

{
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "author-rule-child-"));
  try {
    const missingCommand = path.join(stubDir, "missing-author-rule-node");
    const spawnFail = runOuterAudit({
      CONTENT_AUDIT_AUTHOR_RULE_TEST_OVERRIDE: "1",
      CONTENT_AUDIT_AUTHOR_RULE_TEST_COMMAND: missingCommand
    });
    expectFail(
      "outer audit fails when the author-rule child fails to start",
      spawnFail,
      /Content author-rule test failed to start:/
    );

    const signalStub = path.join(stubDir, "signal-exit.js");
    fs.writeFileSync(signalStub, 'process.kill(process.pid, "SIGTERM");\n');
    const signalFail = runOuterAudit({
      CONTENT_AUDIT_AUTHOR_RULE_TEST_OVERRIDE: "1",
      CONTENT_AUDIT_AUTHOR_RULE_TEST_SCRIPT: signalStub
    });
    expectFail(
      "outer audit fails when the author-rule child is terminated abnormally",
      signalFail,
      /Content author-rule test terminated abnormally by signal SIGTERM/
    );

    const nonzeroStub = path.join(stubDir, "nonzero-exit.js");
    fs.writeFileSync(nonzeroStub, "process.exit(7);\n");
    const nonzeroFail = runOuterAudit({
      CONTENT_AUDIT_AUTHOR_RULE_TEST_OVERRIDE: "1",
      CONTENT_AUDIT_AUTHOR_RULE_TEST_SCRIPT: nonzeroStub
    });
    expectFail(
      "outer audit fails when the author-rule child exits non-zero",
      nonzeroFail,
      /Content author-rule test exited with status 7/
    );
    assert.equal(nonzeroFail.status, 7, "outer audit must preserve a non-zero child exit status");
  } finally {
    fs.rmSync(stubDir, { recursive: true, force: true });
  }
}

console.log("Content author-rule tests passed.");
