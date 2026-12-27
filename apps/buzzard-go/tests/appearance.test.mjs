// The window's saved place and colours, and the icon that Windows shows.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const { colours, reachable, readWindow, writeWindow } = createRequire(import.meta.url)("../dist/main/appearance.js");
const app = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "buzzard-window-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const screen = { x: 0, y: 0, width: 1920, height: 1040 };

test("the window's place is kept, and a damaged file means a fresh start", () => {
  const file = path.join(root, "window.json");
  const saved = { bounds: { x: 10, y: 20, width: 1200, height: 800 }, maximized: true, theme: "light" };
  writeWindow(file, saved);
  assert.deepEqual(readWindow(file), saved);
  for (const broken of ["{", "null", '{"bounds":{"x":"a"},"theme":"pink","maximized":"yes"}']) {
    fs.writeFileSync(file, broken);
    const fresh = readWindow(file);
    assert.deepEqual([fresh.bounds, fresh.maximized, fresh.theme], [undefined, false, "dark"]);
  }
});

test("a window that would open out of reach goes back to the middle", () => {
  const place = { x: 100, y: 100, width: 1200, height: 800 };
  assert.deepEqual(reachable(place, [screen]), place);
  assert.equal(reachable({ ...place, x: 2500 }, [screen]), undefined); // that monitor is gone
  assert.deepEqual(reachable({ ...place, x: 2500 }, [screen, { ...screen, x: 1920 }]), { ...place, x: 2500 });
  assert.equal(reachable({ ...place, y: -300 }, [screen]), undefined); // the title bar is above the screen
  assert.equal(reachable({ ...place, width: 100 }, [screen]), undefined);
  assert.equal(reachable(undefined, [screen]), undefined);
});

test("the title bar has the colours of the page", () => {
  const css = fs.readFileSync(path.join(app, "src/renderer/styles/index.css"), "utf8");
  assert.ok(css.includes(`--bg:${colours(true).color};`));
  assert.ok(css.includes(`--soft:${colours(true).symbolColor};`));
  assert.ok(css.includes("--bg:#fff;") && colours(false).color === "#ffffff");
});

test("the packaged app gets Buzzard's icon in every size that Windows uses", () => {
  const { build } = JSON.parse(fs.readFileSync(path.join(app, "package.json"), "utf8"));
  const icon = fs.readFileSync(path.join(app, build.win.icon));
  assert.equal(icon.readUInt16LE(2), 1); // an .ico file
  const sizes = Array.from({ length: icon.readUInt16LE(4) }, (_, index) => icon[6 + index * 16] || 256);
  for (const size of [16, 24, 32, 48, 256]) assert.ok(sizes.includes(size), `${size} is missing`);
  const main = fs.readFileSync(path.join(app, "src/main/main.ts"), "utf8");
  assert.ok(main.includes(`"${build.appId}"`)); // the taskbar matches the window to the shortcut by this name
});
