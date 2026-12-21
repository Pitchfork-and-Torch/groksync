import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WRITE_API_PATHS,
  cleanContext,
  cleanFiles,
  emptyBoard,
  mergeSnapshot,
  normalizeDeviceId,
  parseBoard,
  redactBoard,
  newSessionId,
  sessionKvKey,
  slugPath,
} from "../functions/_lib.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function testSlug() {
  assert.equal(slugPath("~/src/my-app"), "~/src/my-app");
  assert.equal(slugPath(slugPath("~/src/my-app")), "~/src/my-app");
  assert.equal(slugPath("C:\\Users\\Example\\secret\\app"), "~/app");
  assert.equal(slugPath("/home/alice/proj"), "~/proj");
  assert.equal(slugPath("../secrets"), "");
  assert.equal(slugPath(""), "");
  assert.equal(slugPath("~"), "~");
}

function testNestedHome() {
  // Home dirs mounted below the root must not leak the account name.
  assert.equal(slugPath("/mnt/c/Users/alice"), "");
  assert.equal(slugPath("/mnt/c/Users/alice/proj"), "~/proj");
  assert.equal(slugPath("/Volumes/Data/Users/alice"), "");
  assert.equal(slugPath("/var/home/alice"), "");
  const files = cleanFiles([
    "/mnt/c/Users/alice/proj/a.js",
    "/Volumes/Data/Users/alice/proj/b.js",
    "/var/home/alice/proj/c.js",
    "/mnt/c/Users/alice",
    "C:\\Users\\alice\\proj\\d.js",
    "~/src/home/pages/index.js",
    "src/ok.js",
  ]);
  assert.deepEqual(files, [
    "proj/a.js",
    "proj/b.js",
    "proj/c.js",
    "proj/d.js",
    "~/src/home/pages/index.js",
    "src/ok.js",
  ]);
  const out = redactBoard({
    updated_at: "t",
    sessions: [{ id: "s", cwd: "/mnt/c/Users/alice" }],
    claims: [{ project: "p", paths: ["/mnt/c/Users/alice/proj"] }],
    context: { project: "p", files: ["/mnt/c/Users/alice/proj/a.js"] },
  });
  assert.equal(JSON.stringify(out).includes("alice"), false);
}

function testDevice() {
  assert.equal(normalizeDeviceId("pc"), "pc");
  assert.equal(normalizeDeviceId("iPhone"), "phone");
  assert.equal(normalizeDeviceId("grok-bot"), null);
  assert.equal(normalizeDeviceId("laptop"), null);
}

function testMergePreservesContext() {
  const prev = {
    ...emptyBoard(),
    context: {
      project: "my-app",
      note: "keep me",
      next: "ship",
      files: ["src/app.js"],
    },
    pickup: [{ title: "old" }],
  };
  const body = {
    pickup: [{ title: "new leftover" }],
    sessions: [{ id: "abc", cwd: "C:\\Users\\Example\\src\\my-app" }],
    claims: [{ project: "my-app", paths: ["~/src/my-app", "C:\\Users\\Example\\src\\my-app"] }],
    context: null,
    source_host: "DESKTOP-LEAK",
  };
  const next = mergeSnapshot(prev, body, "2026-01-01T00:00:00.000Z");
  assert.equal(next.context.project, "my-app");
  assert.equal(next.context.note, "keep me");
  assert.equal(next.pickup[0].title, "new leftover");
  assert.equal(next.sessions[0].cwd, "~/my-app");
  assert.deepEqual(next.claims[0].paths, ["~/src/my-app", "~/my-app"]);
  assert.equal(next.source_host, null);
  assert.equal(next.updated_at, "2026-01-01T00:00:00.000Z");
}

function testMergeIgnoresSnapshotContext() {
  const prev = { ...emptyBoard(), context: { project: "held" } };
  const body = { context: { project: "attacker", note: "wipe" } };
  const next = mergeSnapshot(prev, body, "t");
  assert.equal(next.context.project, "held");
}

function testMergeEmptyListsWin() {
  const prev = {
    ...emptyBoard(),
    pickup: [{ title: "stale leftover" }],
    notes: [{ title: "old", body: "keep?" }],
    devices: { pc: { id: "pc", label: "PC", last_seen: "a" } },
  };
  const body = {
    pickup: [],
    notes: [],
    devices: { mac: { id: "mac", label: "Mac", last_seen: "b" } },
  };
  const next = mergeSnapshot(prev, body, "t");
  assert.deepEqual(next.pickup, []);
  assert.deepEqual(next.notes, []);
  assert.equal(next.devices.pc.label, "PC");
  assert.equal(next.devices.mac.label, "Mac");
}

function testMergeKeepsListsWhenOmitted() {
  const prev = {
    ...emptyBoard(),
    pickup: [{ title: "held leftover" }],
    bots: [{ id: "ops", label: "ops" }],
  };
  const next = mergeSnapshot(prev, { sessions: [] }, "t");
  assert.equal(next.pickup[0].title, "held leftover");
  assert.equal(next.bots[0].id, "ops");
  assert.deepEqual(next.sessions, []);
}

function testRedactBoard() {
  const dirty = {
    updated_at: "stamp",
    sessions: [{ id: "s", cwd: "C:\\Users\\Example\\proj" }],
    claims: [{ project: "p", paths: ["C:\\Users\\Example\\proj"] }],
    context: {
      updated_at: "ctx",
      project: "p",
      files: ["C:\\Users\\Example\\proj\\a.js", "src/ok.js"],
    },
  };
  const out = redactBoard(dirty);
  assert.equal(out.updated_at, "stamp");
  assert.equal(out.sessions[0].cwd, "~/proj");
  assert.equal(out.claims[0].paths[0], "~/proj");
  assert.equal(out.context.updated_at, "ctx");
  assert.ok(!out.context.files.some((f) => /Users|home/i.test(f)));
  assert.ok(out.context.files.includes("src/ok.js"));
  assert.ok(out.context.files.includes("proj/a.js"));
}

function testSourceDevice() {
  const leaked = cleanContext({ project: "x", source_device: "DESKTOP-LEAK" }, "now");
  assert.equal(leaked.source_device, null);
  const phone = cleanContext({ project: "x", source_device: "iPhone" }, "now");
  assert.equal(phone.source_device, "phone");
  const out = redactBoard({
    updated_at: "stamp",
    source_host: "HOST-NAME",
    context: { project: "p", source_device: "HOST-NAME" },
  });
  assert.equal(out.context.source_device, null);
  assert.equal(out.source_host, null);
}

function testCleanContextEnc() {
  const ctx = cleanContext(
    { project: "x", note: "secret", next: "n", files: ["a.js"], enc: { v: 1, ct: "x" } },
    "now"
  );
  assert.equal(ctx.note, "");
  assert.equal(ctx.next, "");
  assert.deepEqual(ctx.files, []);
  assert.equal(ctx.enc.v, 1);
  assert.equal(ctx.updated_at, "now");
}

function testParseBoard() {
  assert.deepEqual(parseBoard(null).sessions, []);
  assert.deepEqual(parseBoard("not-json").claims, []);
  assert.equal(parseBoard('{"context":{"project":"a"}}').context.project, "a");
}

function testQuietHost() {
  assert.equal(mergeSnapshot(emptyBoard(), { source_host: "DESKTOP-LEAK" }, "t").source_host, null);
  assert.equal(mergeSnapshot(emptyBoard(), { source_host: "PC" }, "t").source_host, "pc");
  assert.equal(mergeSnapshot(emptyBoard(), { source_host: "iPhone" }, "t").source_host, "phone");
  assert.equal(mergeSnapshot({ ...emptyBoard(), source_host: "mac" }, {}, "t").source_host, "mac");
  const scrub = redactBoard({ ...emptyBoard(), updated_at: "stamp", source_host: "HOST-NAME" });
  assert.equal(scrub.source_host, null);
  assert.equal(scrub.updated_at, "stamp");
  const app = readFileSync(join(root, "js", "app.js"), "utf8");
  assert.equal(/from " \+ board\.source_host/.test(app), false);
  assert.ok(app.includes("function hostLabel"));
  const publisher = readFileSync(join(root, "scripts", "publish_board.py"), "utf8");
  assert.equal(publisher.includes("COMPUTERNAME"), false);
  assert.equal(publisher.includes("HOSTNAME"), false);
}

function testWritePaths() {
  for (const p of [
    "/api/snapshot",
    "/api/device",
    "/api/board",
    "/api/now",
    "/api/context",
    "/api/handoff",
  ]) {
    assert.ok(WRITE_API_PATHS.has(p), p);
  }
  assert.equal(WRITE_API_PATHS.has("/api/login"), false);
  const mw = readFileSync(join(root, "functions", "_middleware.js"), "utf8");
  assert.ok(mw.includes("WRITE_API_PATHS.has(path)"));
  assert.ok(mw.includes("/css/ascii-magic.css"));
  const device = readFileSync(join(root, "functions", "api", "device.js"), "utf8");
  const contextApi = readFileSync(join(root, "functions", "api", "context.js"), "utf8");
  const handoff = readFileSync(join(root, "functions", "api", "handoff.js"), "utf8");
  assert.ok(device.includes("normalizeDeviceId(board.source_host)"));
  assert.ok(contextApi.includes("normalizeDeviceId(prev.source_host)"));
  assert.ok(handoff.includes("normalizeDeviceId(board.source_host)"));
  assert.equal(handoff.includes("grok-bot"), false);
}

function testSessionCookie() {
  const a = newSessionId();
  const b = newSessionId();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b);
  assert.equal(sessionKvKey(a), "session:" + a);
  assert.equal(sessionKvKey("not-a-session"), "");
  assert.equal(sessionKvKey(""), "");
  const login = readFileSync(join(root, "functions", "api", "login.js"), "utf8");
  const mw = readFileSync(join(root, "functions", "_middleware.js"), "utf8");
  const logout = readFileSync(join(root, "functions", "api", "logout.js"), "utf8");
  const lib = readFileSync(join(root, "functions", "_lib.js"), "utf8");
  assert.equal(login.includes("SHA-256"), false);
  assert.equal(mw.includes("SHA-256"), false);
  assert.equal(lib.includes("getRandomValues"), true);
  assert.equal(login.includes("newSessionId"), true);
  assert.equal(login.includes("env.BOARD"), true);
  assert.equal(mw.includes("sessionKvKey"), true);
  assert.equal(logout.includes(".delete("), true);
}

testSessionCookie();
testSlug();
testNestedHome();
testDevice();
testMergePreservesContext();
testMergeIgnoresSnapshotContext();
testMergeEmptyListsWin();
testMergeKeepsListsWhenOmitted();
testRedactBoard();
testSourceDevice();
testCleanContextEnc();
testParseBoard();
testQuietHost();
testWritePaths();
console.log("SYNC ENGINE OK");
