import { promises as fs } from "node:fs";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import ignore, { Ignore } from "ignore";

export interface FileEntry {
  /** Path relative to project root, forward slashes */
  file: string;
  /** SHA-1 hex digest (Vercel's required digest format) */
  sha: string;
  /** Byte length */
  size: number;
  /** Absolute path for reading */
  absPath: string;
}

const ALWAYS_IGNORE = [
  ".git",
  "node_modules",
  ".next",
  ".turbo",
  ".vercel",
  ".draftpaper",
  ".DS_Store",
  ".env",
  ".env.*",
  "!.env.example",
  "dist",
  "build",
  "out",
  ".cache",
];

async function loadIgnore(root: string): Promise<Ignore> {
  const ig = ignore();
  ig.add(ALWAYS_IGNORE);
  for (const f of [".gitignore", ".vercelignore", ".draftpaperignore"]) {
    try {
      const raw = await fs.readFile(path.join(root, f), "utf8");
      ig.add(raw);
    } catch {
      // missing is fine
    }
  }
  return ig;
}

export async function walkProject(root: string): Promise<FileEntry[]> {
  const ig = await loadIgnore(root);
  const results: FileEntry[] = [];

  async function walk(dir: string): Promise<void> {
    const rel = path.relative(root, dir);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const relPath = rel ? path.join(rel, e.name) : e.name;
      const posixRel = relPath.split(path.sep).join("/");
      const testPath = e.isDirectory() ? posixRel + "/" : posixRel;
      if (ig.ignores(testPath)) continue;
      if (e.isDirectory()) {
        await walk(abs);
      } else if (e.isFile()) {
        const stat = await fs.stat(abs);
        const sha = await hashFile(abs);
        results.push({ file: posixRel, sha, size: stat.size, absPath: abs });
      }
    }
  }

  await walk(root);
  return results;
}

export async function hashFile(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha1");
    const s = createReadStream(absPath);
    s.on("data", (c) => h.update(c));
    s.on("end", () => resolve(h.digest("hex")));
    s.on("error", reject);
  });
}
