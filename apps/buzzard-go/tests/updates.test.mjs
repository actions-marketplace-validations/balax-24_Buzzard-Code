// The updater's behaviour, with a stand-in for electron-updater.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

const { Updates } = createRequire(import.meta.url)("../dist/main/updates.js");
class Fake extends EventEmitter {
  checks = 0;
  installed = [];
  result = () => undefined;
  async checkForUpdates() { this.checks += 1; return this.result(); }
  quitAndInstall(...how) { this.installed.push(how); }
}
function start() {
  const fake = new Fake();
  const seen = [];
  return { fake, seen, updates: new Updates(fake, (state) => seen.push(state)) };
}

test("a new version is downloaded, then installed only when asked", async () => {
  const { fake, seen, updates } = start();
  assert.throws(() => updates.install(), /no downloaded update/);
  fake.result = () => fake.emit("update-available", { version: "2.0.0" });
  await updates.check(false);
  for (const percent of [10.2, 10.9, 55]) fake.emit("download-progress", { percent });
  fake.emit("update-downloaded", { version: "2.0.0" });
  assert.deepEqual(seen, [
    { status: "downloading", version: "2.0.0", percent: 0 }, { status: "downloading", version: "2.0.0", percent: 10 },
    { status: "downloading", version: "2.0.0", percent: 55 }, { status: "ready", version: "2.0.0" },
  ]);
  assert.deepEqual(fake.installed, []);
  await updates.check(true); // nothing to look for while one waits
  assert.equal(fake.checks, 1);
  updates.install();
  assert.deepEqual(fake.installed, [[true, true]]);
});

test("older versions and previews are never offered, and no computer is recognisable", () => {
  const { fake } = start();
  assert.deepEqual(fake.requestHeaders, { "x-user-staging-id": "0" });
  assert.deepEqual([fake.allowDowngrade, fake.allowPrerelease], [false, false]);
});

test("a failure is quiet unless the user asked or a download broke", async () => {
  const { fake, seen, updates } = start();
  fake.result = () => { fake.emit("error", new Error("offline")); throw new Error("offline"); };
  await updates.check(false);
  assert.equal(updates.state.status, "idle");
  await updates.check(true);
  assert.equal(updates.state.status, "failed");
  assert.deepEqual(seen, [{ status: "checking" }, { status: "failed" }]);
  await updates.check(false); // a check in the background does not take the message away
  assert.equal(seen.length, 2);
  fake.result = () => fake.emit("update-available", { version: "2.0.0" });
  await updates.check(false);
  fake.emit("error", new Error("sha512 checksum mismatch"));
  assert.equal(updates.state.status, "failed");
  assert.throws(() => updates.install());
  fake.result = () => fake.emit("update-not-available", {});
  await updates.check(true); // it can be tried again
  assert.equal(updates.state.status, "current");
});

test("asking during a check in the background shows its answer", async () => {
  const { fake, seen, updates } = start();
  await updates.check(false);
  await updates.check(true);
  fake.emit("update-not-available", {});
  assert.equal(fake.checks, 1);
  assert.deepEqual(seen, [{ status: "checking" }, { status: "current" }]);
});

test("the switch starts and stops the automatic checks", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { fake, updates } = start();
  updates.setAutomatic(false);
  context.mock.timers.tick(60_000);
  assert.equal(fake.checks, 0);
  updates.setAutomatic(true);
  updates.setAutomatic(true); // the window repeats its settings
  context.mock.timers.tick(60_000);
  assert.equal(fake.checks, 1);
  updates.setAutomatic(false);
  context.mock.timers.tick(24 * 3_600_000);
  assert.equal(fake.checks, 1);
});

test("without an updater nothing is checked", async () => {
  const updates = new Updates(null, () => assert.fail("no events"));
  updates.setAutomatic(true);
  await updates.check(true);
  assert.equal(updates.state.status, "off");
});

test("the installer has the name that the website and the update file use", () => {
  const { build } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../package.json"), "utf8"));
  assert.equal(build.nsis.artifactName, "Buzzard-Go-Setup.${ext}");
  assert.deepEqual(build.publish, { provider: "github", owner: "balax-24", repo: "Buzzard-Code" });
});
