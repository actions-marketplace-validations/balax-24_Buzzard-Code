import { randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Attachment } from "../shared/types";

const PICTURES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_PREVIEW_BYTES = 6 * 1024 * 1024;
const FOLDER = path.join(".buzzard", "attachments");

function describe(relative: string, data: Buffer): Attachment {
  const kind = PICTURES[path.extname(relative).toLowerCase()];
  return {
    path: relative.split(path.sep).join("/"), picture: Boolean(kind),
    ...(kind && data.length <= MAX_PREVIEW_BYTES ? { preview: `data:${kind};base64,${data.toString("base64")}` } : {}),
  };
}

/** Keeps a pasted or outside file in the project, where the engine may read it and Git ignores it. */
export function addAttachment(workspace: string, name: string, data: Buffer): Attachment {
  const extension = path.extname(name).toLowerCase().replace(/[^.\w]/g, "").slice(0, 12);
  const picture = extension in PICTURES;
  if (data.length > (picture ? MAX_PICTURE_BYTES : MAX_FILE_BYTES)) throw new Error(`${path.basename(name)} is too large. Pictures can have 20 MB, other files 1 MB.`);
  if (!picture && data.includes(0)) throw new Error(`${path.basename(name)} is neither a picture nor a text file.`);
  const base = path.basename(name, path.extname(name)).replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
  const folder = path.join(workspace, FOLDER);
  fs.mkdirSync(folder, { recursive: true });
  const ignore = path.join(folder, ".gitignore");
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "*\n");
  const relative = path.join(FOLDER, `${base}-${randomBytes(3).toString("hex")}${extension}`);
  fs.writeFileSync(path.join(workspace, relative), data, { flag: "wx" });
  return describe(relative, data);
}

/** A file of the project is used where it is; any other is copied. */
export function attachFile(workspace: string, file: string): Attachment {
  const relative = path.relative(fs.realpathSync(workspace), fs.realpathSync(file));
  const data = fs.readFileSync(file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || /\s/.test(relative)) return addAttachment(workspace, file, data);
  return describe(relative, data);
}
