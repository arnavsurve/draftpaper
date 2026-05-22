import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function isGitInstalled(): Promise<boolean> {
  try {
    await exec("git", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    await exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd });
    return true;
  } catch {
    return false;
  }
}

export async function hasCommits(cwd: string): Promise<boolean> {
  try {
    await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd });
    return true;
  } catch {
    return false;
  }
}

export async function gitInit(cwd: string): Promise<void> {
  // Use main as default branch name; modern git defaults vary by user config.
  await exec("git", ["init", "--initial-branch=main"], { cwd }).catch(async () => {
    // Older git versions don't support --initial-branch
    await exec("git", ["init"], { cwd });
    try {
      await exec("git", ["symbolic-ref", "HEAD", "refs/heads/main"], { cwd });
    } catch {
      // best-effort
    }
  });
}

export async function autoCommit(cwd: string, message: string): Promise<boolean> {
  // Returns true if a commit was made, false if there was nothing to commit.
  if (!(await isDirty(cwd)) && (await hasCommits(cwd))) return false;
  await exec("git", ["add", "-A"], { cwd });
  // Avoid failing the whole flow if user has no git identity configured locally.
  // We pass per-commit overrides so we don't mutate their global config.
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME ?? "draftpaper",
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL ?? "draftpaper@local",
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME ?? "draftpaper",
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL ?? "draftpaper@local",
  };
  try {
    await exec("git", ["commit", "-m", message, "--allow-empty"], { cwd, env });
    return true;
  } catch (e) {
    throw new Error(
      `git commit failed: ${(e as Error).message}. ` +
        `If this is a fresh repo, try \`git config user.email "you@example.com"\` first.`,
    );
  }
}

export async function checkoutBranch(cwd: string, name: string, fromCurrent = true): Promise<void> {
  if (fromCurrent) {
    await exec("git", ["checkout", "-b", name], { cwd });
  } else {
    await exec("git", ["checkout", name], { cwd });
  }
}

export async function currentBranch(cwd: string): Promise<string> {
  // `git branch --show-current` returns empty string in a fresh repo with no
  // commits, instead of erroring. Fall back to symbolic-ref for that case.
  try {
    const { stdout } = await exec("git", ["branch", "--show-current"], { cwd });
    const b = stdout.trim();
    if (b) return b;
  } catch {
    // fall through
  }
  try {
    const { stdout } = await exec("git", ["symbolic-ref", "--short", "HEAD"], { cwd });
    const b = stdout.trim();
    if (b) return b;
  } catch {
    // fall through
  }
  throw new Error("detached HEAD or unborn branch — make a commit first");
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
