// The preview's servers: real processes and real requests. The page itself is checked in the running app.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const { answers, detect, DevServer, fileFor, findAddress, isLocal, serveFolder } = createRequire(import.meta.url)("../dist/main/preview.js");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "buzzard-preview-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const project = (name, files) => {
  const folder = path.join(root, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
  return folder;
};
const get = (address, options = {}) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(address);
  http.request({ hostname, port, path: "/", ...options }, (response) => {
    let text = "";
    response.on("data", (part) => (text += part)).on("end", () => resolve([response.statusCode, text]));
  }).on("error", reject).end();
});

test("the way to show a project is found from its files", () => {
  const vite = project("vite", { "package.json": '{"scripts":{"build":"x","dev":"vite"}}', "pnpm-lock.yaml": "", "index.html": "" });
  assert.deepEqual(detect(vite), { kind: "command", value: "pnpm run dev", note: "Its packages are not installed yet. Run pnpm install first." });
  fs.mkdirSync(path.join(vite, "node_modules"));
  assert.equal(detect(vite).note, "");
  assert.equal(detect(project("django", { "manage.py": "" })).value, "python manage.py runserver");
  assert.deepEqual(detect(project("page", { "package.json": "{broken", "public/index.html": "" })), { kind: "folder", value: "public", note: "" });
  assert.equal(detect(project("nothing", { "a.txt": "" })).value, "");
});

test("the address is found in what real servers print", () => {
  assert.equal(findAddress("  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.1.4:5173/"), "http://localhost:5173/");
  assert.equal(findAddress(" * Running on http://127.0.0.1:5000\nPress CTRL+C"), "http://127.0.0.1:5000");
  assert.equal(findAddress("Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ..."), "http://localhost:8000/");
  assert.equal(findAddress("Listening at http://localhost:3000."), "http://localhost:3000");
  assert.equal(findAddress("see https://vite.dev/guide or http://localhost.evil.com/"), null);
});

test("only this computer counts as local", () => {
  for (const good of ["http://localhost:3000", "https://127.0.0.1/", "http://app.localhost:80/x", "http://[::1]:5173/"]) assert.equal(isLocal(good), true, good);
  for (const bad of ["https://example.com", "http://localhost.evil.com", "http://127.0.0.1.evil.com", "http://localhost@evil.com/", "file:///C:/x", "javascript:alert(1)", "http://192.168.1.4", "ftp://localhost", ""]) assert.equal(isLocal(bad), false, bad);
});

test("a folder is served without its hidden files and without a way out", async () => {
  const site = project("site", { "index.html": "<h1>Hello</h1>", "a b.css": "x{}", ".env": "KEY=1", ".git/config": "x", "sub/index.html": "sub" });
  fs.writeFileSync(path.join(root, "outside.txt"), "private");
  for (const bad of ["/.env", "/.git/config", "/../outside.txt", "/%2e%2e/outside.txt", "/..%5coutside.txt", "/sub/..%2f..%2foutside.txt", "/index.html:stream", "/%00", "/%E0%A4%A"]) assert.equal(fileFor(site, bad), null, bad);
  assert.equal(path.basename(fileFor(site, "/a%20b.css?v=1")), "a b.css");
  try {
    fs.symlinkSync(root, path.join(site, "link"), "junction");
    assert.equal(fileFor(site, "/link/outside.txt"), null);
  } catch (error) {
    if (error.code !== "EPERM") throw error;
  }
  const served = await serveFolder(site);
  assert.deepEqual(await get(served.address), [200, "<h1>Hello</h1>"]);
  assert.deepEqual(await get(served.address, { path: "/sub/" }), [200, "sub"]);
  assert.equal((await get(served.address, { path: "/.env" }))[0], 404);
  assert.equal((await get(served.address, { headers: { host: "evil.com" } }))[0], 403); // another site under this computer's address
  assert.equal((await get(served.address, { method: "POST" }))[0], 404);
  served.close();
  assert.equal(await answers(served.address, 600), false);
});

test("a server is started, found and stopped with everything it started", async () => {
  const folder = project("server", { "serve.mjs": `import http from "node:http"; const s = http.createServer((q, a) => a.end("ok")).listen(0, "127.0.0.1", () => {
    process.stdout.write("\\x1b[32mLocal\\x1b[0m http://127.0.0.1:" ); setTimeout(() => console.log(s.address().port + "/"), 200); });`, "package.json": '{"scripts":{"dev":"node serve.mjs"}}' });
  let ended = 0;
  const server = new DevServer(() => (ended += 1));
  const address = await server.start("npm run dev", folder, 30_000);
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d{2,}\/$/); // whole, although it came in two pieces
  assert.equal(await answers(address, 5000), true);
  await server.stop();
  assert.equal(await answers(address, 1000), false, "the server behind npm still runs");
  assert.equal(ended, 0); // stopped on purpose
});

test("a command that fails or says nothing is explained", async () => {
  const quiet = new DevServer(() => {});
  await assert.rejects(quiet.start(`"${process.execPath}" -e "console.log('no address'); setTimeout(()=>{}, 60000)"`, root, 1500), /printed no address/);
  await quiet.stop();
  const broken = new DevServer(() => {});
  await assert.rejects(broken.start(`"${process.execPath}" -e "console.error('port is taken'); process.exit(3)"`, root), /ended with code 3/);
  assert.match(broken.log, /port is taken/);
});
