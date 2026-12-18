import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FROZEN_38C_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/pro-preview-sandbox/app/index.html");
const EXPECTED_SHA256 = "a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc";
const EXPECTED_BYTES = 252518;

const results = [];
function record(id, name, pass, detail) {
  const status = pass ? "PASS" : "FAIL";
  results.push({ id, name, status, detail });
  console.log("[" + status + "] " + id + " — " + name + ": " + detail);
}

const rawBuf = fs.readFileSync(FROZEN_38C_PATH);
const actualSha = crypto.createHash("sha256").update(rawBuf).digest("hex");
const actualBytes = rawBuf.length;

console.log("=== 38C LOCAL SECURITY & ISOLATION ACCEPTANCE SUITE ===");
console.log("Timestamp:", new Date().toISOString());
console.log("Target file:", FROZEN_38C_PATH);

record(
  "T1",
  "Frozen 38C SHA-256 & Byte Size Integrity",
  actualSha === EXPECTED_SHA256 && actualBytes === EXPECTED_BYTES,
  "bytes=" + actualBytes + " (expected " + EXPECTED_BYTES + "), sha256=" + actualSha
);

const WRAPPER_HTML = [
  "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Pro Preview Sandbox</title>",
  "<style>body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc} .bar{padding:8px 14px;background:#111827;color:#fff;font-size:13px;display:flex;justify-content:space-between;align-items:center} iframe{width:100%;height:calc(100vh - 38px);border:0;display:block}</style>",
  "</head><body>",
  "<div class=\"bar\"><span>Local Preview Sandbox — Data stays in this browser only (no cloud sync)</span><span id=\"telemetry-status\">telemetry:ready</span></div>",
  "<iframe id=\"proFrame\" src=\"/pro-preview-sandbox/app/index.html\" title=\"LetsRandomize Pro Local Preview\"></iframe>",
  "<script>",
  "window.__readWhitelistedTelemetry = function() {",
  "  try {",
  "    var raw = localStorage.getItem('lrpro38c.v1');",
  "    if (!raw) return { has_state: false, workspace_count: 0, shared_list_count: 0, history_count: 0, preset_count: 0 };",
  "    var st = JSON.parse(raw);",
  "    var wsList = Array.isArray(st.workspaces) ? st.workspaces : [];",
  "    var sharedLists = Array.isArray(st.sharedLists) ? st.sharedLists : [];",
  "    var historyCount = wsList.reduce(function(acc, w){ return acc + (Array.isArray(w.history) ? w.history.length : 0); }, 0);",
  "    var presetCount = Array.isArray(st.presets) ? st.presets.length : 0;",
  "    return { has_state: true, workspace_count: wsList.length, shared_list_count: sharedLists.length, history_count: historyCount, preset_count: presetCount };",
  "  } catch (e) { return { has_state: false, parse_error: true }; }",
  "};",
  "</script></body></html>"
].join("\n");

const server = http.createServer((req, res) => {
  if (req.url === "/pro-preview-sandbox/" || req.url === "/pro-preview-sandbox") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex, nofollow"
    });
    res.end(WRAPPER_HTML);
  } else if (req.url === "/pro-preview-sandbox/app/index.html") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Robots-Tag": "noindex, nofollow"
    });
    res.end(rawBuf);
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const baseUrl = "http://127.0.0.1:" + port;
console.log("Local test server listening at:", baseUrl);

const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const externalRequests = [];
  const piiLeaks = [];
  const consoleErrors = [];
  const pageErrors = [];
  const SENTINELS = ["NavaSecretPII_Alice", "nava.secret@example.test", "§SECRET_SYM§", "lrpro38c.v1"];

  page.on("request", (req) => {
    const url = req.url();
    if (!url.startsWith(baseUrl) && !url.startsWith("data:") && !url.startsWith("blob:")) {
      externalRequests.push(req.method() + " " + url);
    }
    const post = req.postData() || "";
    for (const s of SENTINELS) {
      if (url.includes(s) || post.includes(s)) piiLeaks.push("LEAK(" + s + ") -> " + url);
    }
  });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => { pageErrors.push(String(err)); });

  const FREE_KEYS_SEED = {
    "lr_lists_v1": JSON.stringify({ schema: "lr.lists", version: 1, lists: [{ id: "free-1", name: "Free Roster", items: ["Alpha", "Beta"] }] }),
    "lr_lists_v1_backup": JSON.stringify({ schema: "lr.lists", version: 1, lists: [{ id: "free-1", name: "Free Roster", items: ["Alpha", "Beta"] }] }),
    "lr_first_seen_at": "2026-10-01T00:00:00.000Z",
    "lr_history__tools_list-randomizer_": JSON.stringify(["Alpha, Beta"]),
    "chimp_history": JSON.stringify([{ score: 9 }]),
    "cps_history": JSON.stringify([{ cps: 7.2 }]),
    "rt_results": JSON.stringify([215])
  };

  await page.goto(baseUrl + "/pro-preview-sandbox/app/index.html", { waitUntil: "load" });
  await page.evaluate((seed) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, FREE_KEYS_SEED);
  await page.reload({ waitUntil: "load" });

  const opResult = await page.evaluate(() => {
    const E = window.LRProEngine;
    const st0 = E.getState();
    const ws1Id = st0.activeWorkspaceId;
    const listId = E.createSharedList("PII Roster Test", ["NavaSecretPII_Alice", "nava.secret@example.test", "§SECRET_SYM§", "Bob", "Carol"]);

    const tList = E.addToolInstance("list-randomizer");
    const tTeam = E.addToolInstance("random-team-generator");
    const tWheel = E.addToolInstance("spin-the-wheel");
    const tNum = E.addToolInstance("random-number-generator");
    const tPass = E.addToolInstance("random-password-generator");

    E.switchToolSourceList(tList.id, listId);
    E.switchToolSourceList(tTeam.id, listId);
    E.switchToolSourceList(tWheel.id, listId);

    const sh = E.getState().sharedLists.find((l) => l.id === listId);
    const awayEntryId = sh.items[0].entryId;
    E.updateListItem(listId, awayEntryId, { globalAway: true });

    const secondEntryId = sh.items[1].entryId;
    E.toggleLocalSkip(tWheel.id, secondEntryId);

    E.runTool(tList.id);
    E.runTool(tTeam.id);
    const rWheel1 = E.runTool(tWheel.id);
    E.runTool(tWheel.id);
    E.runTool(tNum.id);

    const pw1 = E.runTool(tPass.id)?.result?.password || "";
    const pw2 = E.runTool(tPass.id)?.result?.password || "";
    const pw3 = E.runTool(tPass.id)?.result?.password || "";

    E.saveAsNewPreset(tNum.id, "Daily Range 1-50");
    E.createWorkspace("Second Class");
    E.setActiveWorkspace(ws1Id);

    const exportStr = E.exportBackupJSON();
    const rawPro = localStorage.getItem("lrpro38c.v1") || "";
    const historyRows = E.queryHistory({});

    E.removeToolInstance(tPass.id);
    const rawProAfterRemove = localStorage.getItem("lrpro38c.v1") || "";

    const shAfter = E.getState().sharedLists.find((l) => l.id === listId);
    const activeWheelLabels = E.getActiveEntries(tWheel.id).map((x) => x.label);
    const activeTeamLabels = E.getActiveEntries(tTeam.id).map((x) => x.label);

    return {
      passwords: [pw1, pw2, pw3],
      rawPro,
      rawProAfterRemove,
      exportStr,
      historyJson: JSON.stringify(historyRows),
      awayFlagged: !!(shAfter.items[0].globalAway),
      awayExcludedFromWheel: !activeWheelLabels.includes("NavaSecretPII_Alice"),
      awayExcludedFromTeam: !activeTeamLabels.includes("NavaSecretPII_Alice"),
      skipExcludedFromWheelOnly: !activeWheelLabels.includes("nava.secret@example.test") && activeTeamLabels.includes("nava.secret@example.test"),
      wheelWinner: rWheel1?.result?.winner || rWheel1?.result?.label || "",
      wsCount: E.getState().workspaces.length
    };
  });

  const freeKeysIntact = await page.evaluate((seed) => {
    const mismatches = [];
    for (const [k, v] of Object.entries(seed)) {
      if (localStorage.getItem(k) !== v) mismatches.push(k);
    }
    const extraKeys = Object.keys(localStorage).filter((k) => !(k in seed) && k !== "lrpro38c.v1");
    return { mismatches, extraKeys, hasProKey: localStorage.getItem("lrpro38c.v1") !== null };
  }, FREE_KEYS_SEED);

  record(
    "T2",
    "Free-Tool Storage Namespace Isolation",
    freeKeysIntact.mismatches.length === 0 && freeKeysIntact.extraKeys.length === 0 && freeKeysIntact.hasProKey,
    "mismatches=" + JSON.stringify(freeKeysIntact.mismatches) + ", extraKeys=" + JSON.stringify(freeKeysIntact.extraKeys) + ", proKeyPresent=" + freeKeysIntact.hasProKey
  );

  record(
    "T3",
    "Zero Network & Zero PII Exfiltration",
    externalRequests.length === 0 && piiLeaks.length === 0,
    "externalRequests=" + externalRequests.length + ", piiLeaks=" + piiLeaks.length
  );

  await page.reload({ waitUntil: "load" });
  const postReloadPro = await page.evaluate(() => localStorage.getItem("lrpro38c.v1") || "");
  const nonEmptyPws = opResult.passwords.filter((p) => typeof p === "string" && p.length >= 8);
  let pwHits = 0;
  for (const pw of nonEmptyPws) {
    if (opResult.rawPro.includes(pw)) pwHits++;
    if (opResult.rawProAfterRemove.includes(pw)) pwHits++;
    if (opResult.exportStr.includes(pw)) pwHits++;
    if (opResult.historyJson.includes(pw)) pwHits++;
    if (postReloadPro.includes(pw)) pwHits++;
  }
  record(
    "T4",
    "Password Generator Non-Persistence (Storage, History, Export, Post-Reload)",
    nonEmptyPws.length === 3 && pwHits === 0,
    "generatedCount=" + nonEmptyPws.length + ", leakedOccurrences=" + pwHits
  );

  const t5 = await page.evaluate(() => {
    const E = window.LRProEngine;
    const st = E.getState();
    const ws = st.workspaces.find((w) => w.id === st.activeWorkspaceId);
    const wheel = ws.toolInstances.find((t) => t.toolTypeId === "spin-the-wheel");
    E.runTool(wheel.id);
    const olderUndoId = E.getLastUndoId();
    E.runTool(wheel.id);
    const outOfOrderRes = E.undo({ undoId: olderUndoId });
    const latestUndoRes = E.undo({});
    return {
      olderUndoIdPresent: !!olderUndoId,
      olderUndoBlocked: outOfOrderRes.ok === false,
      olderUndoMsg: outOfOrderRes.message || "",
      latestUndoOk: latestUndoRes.ok === true
    };
  });

  await page.close();
  const page2 = await context.newPage();
  page2.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page2.on("pageerror", (e) => pageErrors.push(String(e)));
  await page2.goto(baseUrl + "/pro-preview-sandbox/app/index.html", { waitUntil: "load" });
  const reopenState = await page2.evaluate(() => ({
    wsCount: window.LRProEngine.getState().workspaces.length,
    sharedListCount: window.LRProEngine.getState().sharedLists.length
  }));

  await page2.evaluate(() => { localStorage.setItem("lrpro38c.v1", "{corrupt_json:::[[["); });
  await page2.reload({ waitUntil: "load" });
  const corruptRecover = await page2.evaluate(() => ({
    engineAlive: !!window.LRProEngine && Array.isArray(window.LRProEngine.getState().workspaces),
    freeKeyStillIntact: !!localStorage.getItem("lr_lists_v1")
  }));

  record(
    "T5",
    "Cross-Tool Shared Lists, Away/Skip, Undo Conflict, Reopen & Corrupt-JSON Recovery",
    opResult.awayFlagged && opResult.awayExcludedFromWheel && opResult.awayExcludedFromTeam && opResult.skipExcludedFromWheelOnly && t5.olderUndoIdPresent && t5.olderUndoBlocked && t5.latestUndoOk && reopenState.wsCount >= 2 && corruptRecover.engineAlive && corruptRecover.freeKeyStillIntact && pageErrors.length === 0,
    "awayFlagged=" + opResult.awayFlagged + ", awayExcludedWheel=" + opResult.awayExcludedFromWheel + ", awayExcludedTeam=" + opResult.awayExcludedFromTeam + ", localSkipScoped=" + opResult.skipExcludedFromWheelOnly + ", olderUndoBlocked=" + t5.olderUndoBlocked + " (" + t5.olderUndoMsg + "), latestUndoOk=" + t5.latestUndoOk + ", reopenWs=" + reopenState.wsCount + ", corruptRecovered=" + corruptRecover.engineAlive + ", freeKeyIntact=" + corruptRecover.freeKeyStillIntact
  );

  await page2.goto(baseUrl + "/pro-preview-sandbox/", { waitUntil: "load" });
  const frameEl = await page2.waitForSelector("#proFrame");
  const frame = await frameEl.contentFrame();
  await frame.waitForLoadState("load");
  await frame.evaluate(() => {
    const E = window.LRProEngine;
    const lid = E.createSharedList("Wrapper Telemetry List", ["One", "Two", "Three"]);
    const t = E.addToolInstance("list-randomizer");
    E.switchToolSourceList(t.id, lid);
    E.runTool(t.id);
  });
  const wrapperTelemetry = await page2.evaluate(() => window.__readWhitelistedTelemetry());
  const telemetryJson = JSON.stringify(wrapperTelemetry);
  const telemetryContainsPII = telemetryJson.includes("Wrapper Telemetry List") || telemetryJson.includes("One") || telemetryJson.includes("NavaSecret");
  const desktopOverflow = await frame.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

  const mobilePage = await context.newPage();
  await mobilePage.setViewportSize({ width: 390, height: 844 });
  mobilePage.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  mobilePage.on("pageerror", (e) => pageErrors.push(String(e)));
  await mobilePage.goto(baseUrl + "/pro-preview-sandbox/", { waitUntil: "load" });
  const mFrameEl = await mobilePage.waitForSelector("#proFrame");
  const mFrame = await mFrameEl.contentFrame();
  await mFrame.waitForLoadState("load");
  const mobileOverflow = await mFrame.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

  record(
    "T6",
    "Same-Origin Sandbox Wrapper Isolation + Whitelist Telemetry + Desktop/Mobile Render",
    wrapperTelemetry.has_state && wrapperTelemetry.history_count >= 1 && !telemetryContainsPII && !desktopOverflow && !mobileOverflow && consoleErrors.length === 0 && pageErrors.length === 0,
    "telemetry=" + telemetryJson + ", containsPII=" + telemetryContainsPII + ", desktopOverflow=" + desktopOverflow + ", mobileOverflow=" + mobileOverflow + ", consoleErrors=" + consoleErrors.length + ", pageErrors=" + pageErrors.length
  );

  const postSha = crypto.createHash("sha256").update(fs.readFileSync(FROZEN_38C_PATH)).digest("hex");
  record("T7", "Post-Test Frozen 38C File Immutability", postSha === EXPECTED_SHA256, "postSha=" + postSha);

  await context.close();
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => r.status !== "PASS");
console.log("\n=== SUMMARY: " + (results.length - failed.length) + "/" + results.length + " PASSED ===");
if (failed.length > 0) {
  console.error("FAILED TESTS:", failed);
  process.exit(1);
}
