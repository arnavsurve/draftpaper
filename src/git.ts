import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    await exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd });
    return true;
  } catch {
    return false;
  }
}

export async function currentBranch(cwd: string): Promise<string> {
  const { stdout } = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
  const b = stdout.trim();
  if (b === "HEAD") {
    throw new Error("detached HEAD — checkout a branch before deploying");
  }
  return b;
}

export async function allBranches(cwd: string): Promise<string[]> {
  const { stdout } = await exec(
    "git",
    ["for-each-ref", "--format=%(refname:short)", "refs/heads/"],
    { cwd },
  );
  return stdout.split("\n").map((s) => s.trim()).filter(Boolean);
}

export async function isDirty(cwd: string): Promise<boolean> {
  const { stdout } = await exec("git", ["status", "--porcelain"], { cwd });
  return stdout.trim().length > 0;
}

/**
 * Slugify a branch name into a DNS-safe segment for Vercel aliases.
 * "feature/dark-mode" → "feature-dark-mode"
 */
export function branchSlug(branch: string): string {
  return branch
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}
