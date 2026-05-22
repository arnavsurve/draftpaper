import path from "node:path";
import { promises as fs } from "node:fs";
import pc from "picocolors";
import prompts from "prompts";
import { openInBrowser } from "./clipboard.js";
import {
  getVercelToken,
  loadCredentials,
  loadProjectConfig,
  ProjectConfig,
  saveCredentials,
  saveProjectConfig,
} from "./config.js";
import {
  autoCommit,
  currentBranch,
  gitInit,
  hasCommits,
  isGitInstalled,
  isGitRepo,
} from "./git.js";
import { ui } from "./ui.js";
import { VercelClient } from "./vercel.js";
import { deploy } from "./commands/deploy.js";

const TOKEN_URL = "https://vercel.com/account/tokens";

function line(): void {
  process.stdout.write("\n");
}

function banner(s: string): void {
  process.stdout.write("\n  " + pc.bold(pc.cyan(s)) + "\n");
}

function bullet(state: "ok" | "warn" | "pending", text: string): void {
  const m =
    state === "ok" ? pc.green("✓") : state === "warn" ? pc.yellow("○") : pc.dim("·");
  process.stdout.write(`    ${m}  ${text}\n`);
}

async function confirm(message: string, initial = true): Promise<boolean> {
  const r = await prompts({
    type: "confirm",
    name: "y",
    message,
    initial,
  });
  return Boolean(r.y);
}

export interface WizardResult {
  /** True if anything was changed. False if user cancelled. */
  completed: boolean;
  deployed: boolean;
  url?: string;
}

/**
 * The "rails." Walks a brand-new user from nothing → live URL in one flow.
 * Returns when setup is done (or user cancels). The caller (dashboard) then
 * takes over with the regular menu.
 */
export async function runWizard(): Promise<WizardResult> {
  const cwd = process.cwd();

  banner("Welcome to draftpaper");
  process.stdout.write(
    "  " + pc.dim("Let's get your design online. I'll walk you through it.") + "\n",
  );

  // ── Step 0: sanity ───────────────────────────────────────────────────────
  line();
  process.stdout.write("  " + pc.bold("Checking what we have here…") + "\n");

  const files = await listVisibleFiles(cwd);
  const hasIndex = files.some((f) => f === "index.html" || f.endsWith("/index.html"));
  const hasFiles = files.length > 0;

  if (!hasFiles) {
    bullet("warn", "this directory is empty");
    line();
    process.stdout.write(
      "  Add at least an " +
        pc.bold("index.html") +
        " (or a Next.js / Vite project) before deploying.\n",
    );
    process.stdout.write(
      "  Tip: a designer's agent (Claude Code, Codex) can scaffold one from a paper.design design.\n",
    );
    return { completed: false, deployed: false };
  }

  bullet(
    "ok",
    `${files.length} file${files.length === 1 ? "" : "s"}` +
      (hasIndex ? " (including index.html)" : ""),
  );

  if (!(await isGitInstalled())) {
    bullet("warn", "git is not installed — install it from https://git-scm.com first");
    return { completed: false, deployed: false };
  }
  bullet("ok", "git is installed");

  const existingProject = await loadProjectConfig();
  if (existingProject && existingProject.root === cwd) {
    bullet("ok", `already linked to Vercel project "${existingProject.config.projectName}"`);
  }
  const existingToken = await getVercelToken();
  if (existingToken) bullet("ok", "Vercel token saved");

  // ── Step 1: Vercel token ─────────────────────────────────────────────────
  if (!existingToken) {
    line();
    process.stdout.write("  " + pc.bold("Step 1 of 3 — Vercel token") + "\n");
    process.stdout.write(
      "  " +
        pc.dim(
          "Vercel is where your demo will be hosted. We need an API token to deploy on your behalf.",
        ) +
        "\n",
    );
    const ok = await confirm("  Open the Vercel tokens page in your browser?", true);
    if (ok) {
      await openInBrowser(TOKEN_URL);
      process.stdout.write(
        "  " +
          pc.dim(
            "If the browser didn't open, visit: " +
              TOKEN_URL +
              "\n  Click 'Create Token', name it 'draftpaper', then copy the value.",
          ) +
          "\n",
      );
    } else {
      process.stdout.write(
        "  " + pc.dim("Create one at: " + TOKEN_URL) + "\n",
      );
    }

    let token = "";
    while (!token) {
      const r = await prompts({
        type: "password",
        name: "t",
        message: "Paste your Vercel token",
      });
      if (!r.t) {
        const cancel = await confirm("Cancel setup?", false);
        if (cancel) return { completed: false, deployed: false };
        continue;
      }
      const client = new VercelClient(r.t);
      try {
        const user = await ui.spinner("Verifying token", () => client.whoami());
        token = r.t;
        const creds = await loadCredentials();
        creds.vercel = { token };
        await saveCredentials(creds);
        bullet("ok", `signed in as ${user.username}`);
      } catch (e) {
        ui.error(
          `token rejected: ${e instanceof Error ? e.message : String(e)}. Try again.`,
        );
      }
    }
  }

  const token = (await getVercelToken())!;

  // ── Step 2: git ──────────────────────────────────────────────────────────
  line();
  process.stdout.write("  " + pc.bold("Step 2 of 3 — Track your design with git") + "\n");
  process.stdout.write(
    "  " +
      pc.dim(
        "draftpaper uses git branches to track variants (dark mode, A/B, etc.). " +
          "Don't worry if you don't know git — we'll do everything for you.",
      ) +
      "\n",
  );

  if (!(await isGitRepo(cwd))) {
    const ok = await confirm("  Initialize a git repo here?", true);
    if (!ok) return { completed: false, deployed: false };
    await ui.spinner("Initializing git repo", () => gitInit(cwd));
  } else {
    bullet("ok", "git repo already initialized");
  }

  if (!(await hasCommits(cwd))) {
    const ok = await confirm("  Commit your current files as the starting point?", true);
    if (!ok) return { completed: false, deployed: false };
    await ui.spinner("Committing files", () =>
      autoCommit(cwd, "initial design"),
    );
  } else {
    bullet("ok", "git history exists");
  }

  const branch = await currentBranch(cwd);
  bullet("ok", `on branch "${branch}"`);

  // ── Step 3: project link ─────────────────────────────────────────────────
  let projectConfig: ProjectConfig;
  if (existingProject && existingProject.root === cwd) {
    projectConfig = existingProject.config;
  } else {
    line();
    process.stdout.write("  " + pc.bold("Step 3 of 3 — Name your demo") + "\n");
    process.stdout.write(
      "  " + pc.dim("This becomes your URL: https://<name>.vercel.app") + "\n",
    );

    const defaultName = path
      .basename(cwd)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const client = new VercelClient(token);
    let name = "";
    while (!name) {
      const r = await prompts({
        type: "text",
        name: "n",
        message: "Demo name",
        initial: defaultName,
        validate: (v: string) =>
          /^[a-z0-9-]+$/.test(v) || "lowercase letters, numbers, and hyphens only",
      });
      if (!r.n) return { completed: false, deployed: false };
      try {
        const existing = await ui.spinner(`Checking availability of "${r.n}"`, () =>
          client.findProject(r.n),
        );
        if (existing) {
          const reuse = await confirm(
            `  A Vercel project called "${r.n}" already exists. Use it?`,
            true,
          );
          if (!reuse) continue;
          name = r.n;
          projectConfig = {
            provider: "vercel",
            projectId: existing.id,
            projectName: existing.name,
            productionBranch: branch,
            teamId: null,
            variants: {},
          };
          break;
        } else {
          const created = await ui.spinner(`Creating project "${r.n}"`, () =>
            client.createProject({ name: r.n, framework: null }),
          );
          name = r.n;
          projectConfig = {
            provider: "vercel",
            projectId: created.id,
            projectName: created.name,
            productionBranch: branch,
            teamId: null,
            variants: {},
          };
          break;
        }
      } catch (e) {
        ui.error(e instanceof Error ? e.message : String(e));
      }
    }
    await saveProjectConfig(cwd, projectConfig!);
    bullet("ok", `linked to Vercel project "${name}"`);
  }

  // ── Step 4: deploy ───────────────────────────────────────────────────────
  line();
  process.stdout.write("  " + pc.bold("Ready to deploy.") + "\n");
  const goLive = await confirm("  Ship it now?", true);
  if (!goLive) {
    process.stdout.write(
      "  " +
        pc.dim(
          "OK — you can deploy anytime by running `draftpaper` again or `draftpaper deploy`.",
        ) +
        "\n",
    );
    return { completed: true, deployed: false };
  }

  let deployedUrl: string | undefined;
  try {
    // The deploy command writes the URL into the project config; we re-read it after.
    await deploy({});
    const reloaded = await loadProjectConfig();
    deployedUrl = reloaded?.config.variants?.[branch]?.url;
  } catch (e) {
    ui.error(e instanceof Error ? e.message : String(e));
    return { completed: true, deployed: false };
  }

  return { completed: true, deployed: true, url: deployedUrl };
}

async function listVisibleFiles(dir: string, maxDepth = 2): Promise<string[]> {
  const out: string[] = [];
  async function walk(d: string, depth: number, prefix: string) {
    if (depth > maxDepth) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      if (e.name === "node_modules" || e.name === "dist" || e.name === ".draftpaper") continue;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        await walk(path.join(d, e.name), depth + 1, rel);
      } else if (e.isFile()) {
        out.push(rel);
      }
    }
  }
  await walk(dir, 0, "");
  return out;
}
