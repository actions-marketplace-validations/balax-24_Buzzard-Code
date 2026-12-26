// The connection to the engine, against small stand-in engines.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const { Engine } = createRequire(import.meta.url)("../dist/main/engine.js");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "buzzard go ")); // with a space, like most user folders
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

function standIn(name, onRequest) {
  const file = path.join(folder, `${name}.cjs`);
  fs.writeFileSync(file, `const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
let rest = ""; process.stdin.on("data", (d) => { rest += d; const lines = rest.split("\\n"); rest = lines.pop();
for (const line of lines) (${onRequest})(JSON.parse(line)); }); process.stdin.on("end", () => process.exit(0));`);
  const events = [];
  return { events, engine: new Engine(() => ({ command: process.execPath, args: [file] }), (event) => events.push(event)) };
}
const answer = `(m) => m.method === "crash" ? (console.error("out of cheese"), process.exit(3))
  : m.method === "bad" ? send({ id: m.id, error: { code: 1, message: "not possible" } })
  : (process.stdout.write("noise\\n"), send({ method: "run/delta", params: { text: "é" } }), send({ id: m.id, result: { got: m.params } }))`;

test("requests are answered, errors are passed on, and notifications arrive", async () => {
  const { engine, events } = standIn("normal", answer);
  assert.deepEqual((await engine.open(folder)).got, { protocolVersion: "1.0", workspace: folder });
  assert.deepEqual(await engine.request("anything", { a: 1 }), { got: { a: 1 } });
  await assert.rejects(engine.request("bad"), /not possible/);
  assert.deepEqual(events[0], { method: "run/delta", params: { text: "é" } });
  await engine.close();
  assert.ok(!events.some((event) => event.method === "engine/exited"), "closing on purpose is not a failure");
  await assert.rejects(engine.request("anything"), /No project is open/);
});

test("a crash rejects what was waiting and is reported with the last error line", async () => {
  const { engine, events } = standIn("crash", answer);
  await engine.open(folder);
  await assert.rejects(engine.request("crash"), /out of cheese/);
  assert.match(events.at(-1).params.message, /code 3.*out of cheese/);
});

test("a missing engine is an error, not a hang", async () => {
  const engine = new Engine(() => ({ command: path.join(folder, "nowhere.exe"), args: [] }), () => {});
  await assert.rejects(engine.open(folder), /could not start/);
});
