// The message box and the console offer what the terminal app and the command line offer.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { COMMANDS, runCommand } from "../src/renderer/commands.ts";

const { commandArguments, splitLine } = createRequire(import.meta.url)("../dist/main/console.js");
const terminal = fs.readFileSync(new URL("../../../tui/app.py", import.meta.url), "utf8");

test("every command of the terminal app exists here", () => {
  const theirs = [...terminal.matchAll(/^ {4}\("\/([a-z]+)", "/gm)].map((match) => match[1]);
  assert.ok(theirs.length > 30, "the list in app.py was not found");
  const ours = new Set(COMMANDS.map((command) => command.name));
  assert.deepEqual(theirs.filter((name) => !ours.has(name)), []);
  assert.equal(ours.size, COMMANDS.length, "a name is used twice");
});

test("a typed command runs with its words; saved prompts go to the agent; anything else is refused", async () => {
  const calls = [];
  const shell = {
    show: (...where) => calls.push(["show", ...where]), panel: (tab) => calls.push(["panel", tab]),
    buzzard: { state: { commands: [{ name: "ship" }], status: { mode: "ask", scope: ["localhost"] } }, load: async () => {}, note: (text) => calls.push(["note", text]),
      send: (text) => calls.push(["send", text]), setAttempts: async (count) => calls.push(["attempts", count]),
      request: async (method, params) => (calls.push([method, params]), { message: "ok", scope: params?.hosts }) },
  };
  assert.ok(runCommand(shell, "/doctor"));
  assert.ok(runCommand(shell, "/diff"));
  assert.ok(runCommand(shell, "/ship 1.4"));
  assert.ok(runCommand(shell, "/memory add prices are  in cents"));
  assert.ok(runCommand(shell, "/scope add example.com"));
  assert.ok(runCommand(shell, "/attempts 3"));
  assert.equal(runCommand(shell, "/nonsense"), false);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const has = (...call) => assert.ok(calls.some((item) => JSON.stringify(item) === JSON.stringify(call)), JSON.stringify(call));
  has("show", "settings", "diagnostics");
  has("panel", "changes");
  has("send", "/ship 1.4");
  has("memory/add", { text: "prices are  in cents" });
  has("scope/set", { hosts: ["localhost", "example.com"] });
  has("attempts", 3);
});

test("the console passes words on exactly and never through a shell", () => {
  assert.deepEqual(splitLine(`exec "Fix a & b | c" --model 'my model' ""`), ["exec", "Fix a & b | c", "--model", "my model", ""]);
  assert.deepEqual(splitLine("read C:\\shop\\a.py"), ["read", "C:\\shop\\a.py"]);
  assert.deepEqual(commandArguments("buzzard doctor"), ["doctor"]);
  assert.deepEqual(commandArguments("  "), ["--help"]);
  assert.throws(() => splitLine('exec "open'), /not closed/);
  assert.throws(() => commandArguments("tui"), /replaces/);
  assert.deepEqual(commandArguments("tui --help"), ["tui", "--help"]);
  // The "Build now" button runs this; it must stay runnable through the console (not blocked).
  assert.deepEqual(commandArguments("toolchain"), ["toolchain"]);
  assert.doesNotThrow(() => commandArguments("toolchain"));
});
