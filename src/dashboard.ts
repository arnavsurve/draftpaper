import pc from "picocolors";
import prompts from "prompts";
import { copyToClipboard, openInBrowser } from "./clipboard.js";
import {
  getVercelToken,
  loadProjectConfig,
  ProjectConfig,
} from "./config.js";
import {
  allBranches,
  branchSlug,
  checkoutBranch,
  currentBranch,
  hasCommits,
  isGitInstalled,
  isGitRepo,
} from "./git.js";
import { ui } from "./ui.js";
import { login } from "./commands/login.js";
import { deploy } from "./commands/deploy.js";
import { open as openCmd } from "./commands/open.js";
import { share as shareCmd } from "./commands/share.js";
import { logs as logsCmd } from "./commands/logs.js";
import { rm as rmCmd } from "./commands/rm.js";
import { runWizard } from "./wizard.js";

interface State {
  cwd: string;
  hasGitBin: boolean;
  hasRepo: boolean;
  hasCommit: boolean;
  hasToken: boolean;
  project: { root: string; config: ProjectConfig } | null;
  current: string | null;
  branches: string[];
}

async function readState(): Promise<State> {
  const cwd = process.cwd();
  const hasGitBin = await isGitInstalled();
  const hasToken = (await getVercelToken()) !== null;
  const project = await loadProjectConfig();
  const root = project?.root ?? cwd;
  const hasRepo = hasGitBin ? await isGitRepo(root) : false;
  const hasCommit = hasRepo ? await hasCommits(root) : false;
  const current = hasCommit ? await currentBranch(root).catch(() => null) : null;
  const branches = hasCommit ? await allBranches(root).catch(() => []) : [];
  return { cwd, hasGitBin, hasRepo, hasCommit, hasToken, project, current, branches };
}

function clear(): void {
  process.stdout.write("\x1b[2J\x1b[H");
}

function pad(s: string, w: number): string {
  return s + " ".repeat(Math.max(0, w - stripAnsi(s).length));
}

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

function humanRelative(d: Date): string {
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function renderHeader(s: State): void {
  process.stdout.write(`\n  ${pc.bold(pc.cyan("draftpaper"))}  ${pc.dim("v0.1.0")}\n\n`);

  if (s.project) {
    const { config } = s.project;
    process.stdout.write(
      `  ${pc.dim("project")}      ${pc.bold(config.projectName)}  ${pc.dim(
        `(${config.provider} · ${config.teamId ? "team " + config.teamId : "personal"})`,
      )}\n`,
    );
    process.stdout.write(
      `  ${pc.dim("prod branch")}  ${config.productionBranch}\n`,
    );
  }
  if (s.current) {
    process.stdout.write(`  ${pc.dim("on branch")}    ${pc.bold(s.current)}\n`);
  }

  const warnings: string[] = [];
  if (!s.hasGitBin) {
    warnings.push("git is not installed — install from https://git-scm.com");
  }
  if (s.hasGitBin && !s.hasRepo) {
    warnings.push("not a git repository — choose 'Set up this demo' to fix");
  }
  if (s.hasRepo && !s.hasCommit) {
    warnings.push(
      "git repo has no commits — deploy will auto-commit your files, or pick 'Set up this demo'",
    );
  }
  if (!s.hasToken) {
    warnings.push("no Vercel token — choose 'Log in to Vercel' to fix");
  }
  if (!s.project) {
    warnings.push(
      "not linked to a Vercel project — choose 'Set up this demo' to fix",
    );
  }
  for (const w of warnings) {
    process.stdout.write(`  ${pc.yellow("⚠")}  ${w}\n`);
  }
  process.stdout.write("\n");
}

function renderVariants(s: State): void {
  if (!s.project || s.branches.length === 0) return;
  const { config } = s.project;

  const rows = s.branches.map((b) => {
    const isProd = b === config.productionBranch;
    const aliasHost = isProd
      ? `${config.projectName}.vercel.app`
      : `${config.projectName}-${branchSlug(b)}.vercel.app`;
    const cached = config.variants?.[b];
    const url = cached?.url ?? `https://${aliasHost}`;
    const deployed = cached?.deployedAt
      ? humanRelative(new Date(cached.deployedAt))
      : pc.dim("never");
    return {
      mark: b === s.current ? pc.cyan("●") : " ",
      label: isProd ? `${b} ${pc.dim("(prod)")}` : b,
      url: cached ? url : pc.dim(url + " (not deployed)"),
      deployed,
    };
  });

  const branchW = Math.max(...rows.map((r) => stripAnsi(r.label).length), 6);
  const urlW = Math.max(...rows.map((r) => stripAnsi(r.url).length), 3);

  process.stdout.write(`  ${pc.dim("variants")}\n`);
  process.stdout.write(
    `    ${pc.dim(pad("branch", branchW))}  ${pc.dim(pad("url", urlW))}  ${pc.dim("deployed")}\n`,
  );
  for (const r of rows) {
    process.stdout.write(
      `  ${r.mark} ${pad(r.label, branchW)}  ${pad(r.url, urlW)}  ${r.deployed}\n`,
    );
  }
  process.stdout.write("\n");
}

type Action =
  | "wizard"
  | "login"
  | "deploy"
  | "deploy-branch"
  | "create-variant"
  | "switch-variant"
  | "open"
  | "share"
  | "logs"
  | "rm"
  | "refresh"
  | "quit";

async function pickAction(s: State): Promise<Action> {
  const choices: Array<{ title: string; value: Action; description?: string }> = [];

  // If anything's missing for normal use, offer the wizard up top.
  const needsSetup = !s.hasToken || !s.project || !s.hasRepo || !s.hasCommit;
  if (needsSetup) {
    choices.push({
      title: "Set up this demo (recommended)",
      value: "wizard",
      description: "walks through token, git, project link, and first deploy",
    });
  }

  if (s.project && s.hasCommit && s.current) {
    choices.push({
      title: `Deploy current variant (${s.current})`,
      value: "deploy",
    });
    choices.push({
      title: "Create a new variant",
      value: "create-variant",
      description: "branch the current variant for dark mode, A/B, etc.",
    });
    if (s.branches.length > 1) {
      choices.push({ title: "Switch to another variant", value: "switch-variant" });
      choices.push({ title: "Deploy a specific variant", value: "deploy-branch" });
    }
    choices.push({ title: "Open a variant in browser", value: "open" });
    choices.push({ title: "Copy a share message to clipboard", value: "share" });
    choices.push({ title: "View deployment logs", value: "logs" });
    if (s.branches.some((b) => b !== s.project!.config.productionBranch)) {
      choices.push({ title: "Remove a variant", value: "rm" });
    }
  }

  if (!s.hasToken && !needsSetup) {
    choices.push({ title: "Log in to Vercel", value: "login" });
  }
  choices.push({ title: "Refresh", value: "refresh" });
  choices.push({ title: "Quit", value: "quit" });

  const res = await prompts({
    type: "select",
    name: "action",
    message: "What now?",
    choices,
  });
  return (res.action as Action) ?? "quit";
}

async function pickBranch(
  s: State,
  message: string,
  filter: (b: string) => boolean = () => true,
): Promise<string | null> {
  const branches = s.branches.filter(filter);
  if (branches.length === 0) return null;
  if (branches.length === 1) return branches[0]!;
  const res = await prompts({
    type: "select",
    name: "b",
    message,
    choices: branches.map((b) => ({
      title: b === s.current ? `${b} (current)` : b,
      value: b,
    })),
  });
  return res.b ?? null;
}

async function celebrate(url: string): Promise<void> {
  process.stdout.write("\n");
  process.stdout.write(`  ${pc.green("✓")} ${pc.bold("Live:")} ${pc.cyan(url)}\n\n`);
  const r = await prompts({
    type: "select",
    name: "a",
    message: "What next?",
    choices: [
      { title: "Copy URL to clipboard", value: "copy" },
      { title: "Open in browser", value: "open" },
      { title: "Back to dashboard", value: "back" },
    ],
  });
  if (r.a === "copy") {
    const ok = await copyToClipboard(url);
    if (ok) ui.success("Copied.");
    else ui.warn("Clipboard not available — here it is again:\n  " + url);
    await pressEnter();
  } else if (r.a === "open") {
    await openInBrowser(url);
  }
}

async function pressEnter(): Promise<void> {
  await prompts({
    type: "text",
    name: "_",
    message: pc.dim("press enter to continue"),
  });
}

async function deployAndCelebrate(branch?: string): Promise<void> {
  try {
    await deploy(branch ? { branch } : {});
    const reloaded = await loadProjectConfig();
    const b = branch ?? (await currentBranch(reloaded!.root));
    const url = reloaded?.config.variants?.[b]?.url;
    if (url) await celebrate(url);
  } catch (e) {
    ui.error(e instanceof Error ? e.message : String(e));
    await pressEnter();
  }
}

export async function runDashboard(): Promise<void> {
  // If this looks like a fresh setup, drop straight into the wizard.
  const initial = await readState();
  const looksFresh = !initial.hasToken || !initial.project || !initial.hasRepo;
  if (looksFresh) {
    clear();
    const res = await runWizard();
    if (res.deployed && res.url) {
      await celebrate(res.url);
    } else if (!res.completed) {
      return;
    } else {
      await pressEnter();
    }
  }

  for (;;) {
    const state = await readState();
    clear();
    renderHeader(state);
    renderVariants(state);

    let action: Action;
    try {
      action = await pickAction(state);
    } catch {
      return;
    }

    if (action === "quit") {
      process.stdout.write("\n");
      return;
    }

    process.stdout.write("\n");

    try {
      switch (action) {
        case "refresh":
          continue;
        case "wizard": {
          const res = await runWizard();
          if (res.deployed && res.url) await celebrate(res.url);
          else await pressEnter();
          break;
        }
        case "login":
          await login({});
          await pressEnter();
          break;
        case "deploy":
          await deployAndCelebrate();
          break;
        case "deploy-branch": {
          const b = await pickBranch(state, "Deploy which variant?");
          if (b) await deployAndCelebrate(b);
          break;
        }
        case "create-variant": {
          await createVariantFlow(state);
          break;
        }
        case "switch-variant": {
          const b = await pickBranch(
            state,
            "Switch to which variant?",
            (b) => b !== state.current,
          );
          if (b) {
            await ui.spinner(`Switching to "${b}"`, () =>
              checkoutBranch(state.project!.root, b, false),
            );
            await pressEnter();
          }
          break;
        }
        case "open": {
          const b = await pickBranch(state, "Open which variant?");
          if (b) await openCmd({ branch: b });
          break;
        }
        case "share": {
          const b = await pickBranch(state, "Share which variant?");
          if (b) {
            await shareCmd({ branch: b });
            await pressEnter();
          }
          break;
        }
        case "logs": {
          const b = await pickBranch(state, "Logs for which variant?");
          if (b) {
            await logsCmd({ branch: b });
            await pressEnter();
          }
          break;
        }
        case "rm": {
          const b = await pickBranch(
            state,
            "Remove which variant?",
            (b) => b !== state.project?.config.productionBranch,
          );
          if (b) {
            await rmCmd({ branch: b });
            await pressEnter();
          }
          break;
        }
      }
    } catch (e) {
      ui.error(e instanceof Error ? e.message : String(e));
      await pressEnter();
    }
  }
}

async function createVariantFlow(state: State): Promise<void> {
  if (!state.project || !state.current) {
    ui.error("project not set up yet");
    await pressEnter();
    return;
  }
  process.stdout.write(
    `  ${pc.dim(
      `Create a new variant branched from "${state.current}". Common names: dark, light, v2, copy-test.`,
    )}\n`,
  );
  const r = await prompts({
    type: "text",
    name: "n",
    message: "Variant name",
    validate: (v: string) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(v))
        return "lowercase letters/numbers/hyphens, starting with a letter or number";
      if (state.branches.includes(v)) return `branch "${v}" already exists`;
      return true;
    },
  });
  if (!r.n) return;

  await ui.spinner(`Creating variant "${r.n}"`, () =>
    checkoutBranch(state.project!.root, r.n, true),
  );
  process.stdout.write(
    `\n  ${pc.green("✓")} You're now on variant "${pc.bold(r.n)}".\n` +
      `  ${pc.dim(
        "Edit your files (the changes won't affect the other variants), then come back and choose Deploy.",
      )}\n\n`,
  );
  await pressEnter();
}
