// Pasted and chosen files, in a real folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const { addAttachment, attachFile } = createRequire(import.meta.url)("../dist/main/attachments.js");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "buzzard-attach-"));
const project = path.join(root, "shop");
fs.mkdirSync(path.join(project, "src"), { recursive: true });
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test("a pasted picture is kept in the project, ignored by Git, with a preview", () => {
  const kept = addAttachment(project, "../../Screen shot.PNG", Buffer.from([1, 2, 3]));
  assert.match(kept.path, /^\.buzzard\/attachments\/Screen-shot-[0-9a-f]{6}\.png$/);
  assert.equal(kept.picture, true);
  assert.equal(kept.preview, "data:image/png;base64,AQID");
  assert.equal(fs.readFileSync(path.join(project, ".buzzard/attachments/.gitignore"), "utf8"), "*\n");
});

test("a project file is used where it is; one from outside is copied", () => {
  fs.writeFileSync(path.join(project, "src", "a.py"), "x = 1\n");
  fs.writeFileSync(path.join(root, "notes.txt"), "hello");
  assert.deepEqual(attachFile(project, path.join(project, "src", "a.py")), { path: "src/a.py", picture: false });
  const copied = attachFile(project, path.join(root, "notes.txt"));
  assert.match(copied.path, /^\.buzzard\/attachments\/notes-/);
  assert.equal(fs.readFileSync(path.join(project, copied.path), "utf8"), "hello");
});

test("programs and very large files are refused", () => {
  assert.throws(() => addAttachment(project, "run.exe", Buffer.from([77, 90, 0, 1])), /neither a picture nor a text/);
  assert.throws(() => addAttachment(project, "big.txt", Buffer.alloc(2 * 1024 * 1024, 65)), /too large/);
});
