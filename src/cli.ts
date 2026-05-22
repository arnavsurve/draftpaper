#!/usr/bin/env node
import { Command } from "commander";
import { AgentPromptError, initUi, isAgent, isJsonOut, ui } from "./ui.js";
import { login } from "./commands/login.js";
import { init } from "./commands/init.js";
import { deploy } from "./commands/deploy.js";
import { list } from "./commands/list.js";
import { open } from "./commands/open.js";
import { share } from "./commands/share.js";
import { logs } from "./commands/logs.js";
import { rm } from "./commands/rm.js";
import { runDashboard } from "./dashboard.js";

const program = new Command();

program
  .name("draftpaper")
  .description(
    "Deploy paper.design demos to live URLs. Git branches are variants — light/dark, A/B, anything.\n\n" +
      "Run with no subcommand to launch an interactive dashboard (in a terminal).",
  )
  .version("0.1.0")
  .option("--json", "machine-readable JSON output (implies --cli)")
  .option("--cli", "force non-interactive CLI mode (no prompts, no spinners, no dashboard)")
  .option("--tui", "force interactive mode (prompts, spinners, dashboard on bare invocation)")
  .hook("preAction", (thisCommand) => {
    const opts = thisCommand.opts<{ json?: boolean; cli?: boolean; tui?: boolean }>();
    initUi(opts);
  })
  .action(async () => {
    const opts = program.opts<{ json?: boolean; cli?: boolean; tui?: boolean }>();
    initUi(opts);
    if (isAgent()) {
      program.help();
      return;
    }
    await run(() => runDashboard());
  });

program
  .command("login")
  .description("Save a Vercel API token to ~/.draftpaper/credentials.json")
  .option("--token <token>", "Vercel API token (defaults to $VERCEL_TOKEN, or prompts in TUI)")
  .action(async (opts) => run(() => login(opts)));

program
  .command("init")
  .description("Link the current directory to a Vercel project (creates one if needed)")
  .option("--name <name>", "project name (defaults to directory name)")
  .option("--team <teamId>", "deploy under a Vercel team instead of personal account")
  .option("--production-branch <branch>", "branch that maps to the production URL")
  .option(
    "--framework <framework>",
    "framework preset (nextjs, vite, etc.) — usually auto-detected",
  )
  .option("--force", "overwrite existing .draftpaper/config.json")
  .action(async (opts) => run(() => init(opts)));

program
  .command("deploy")
  .description("Deploy the current branch — production if it matches productionBranch, else preview")
  .option("--branch <branch>", "branch to deploy as (defaults to current git branch)")
  .option("--alias <host>", "override the alias host (e.g. mycustom.vercel.app)")
  .option("--require-clean", "fail if the working tree has uncommitted changes")
  .option("--no-auto-commit", "don't auto-stage and commit pending changes before deploying")
  .option("--prod", "force production deploy regardless of branch")
  .action(async (opts) => run(() => deploy(opts)));

program
  .command("list")
  .alias("ls")
  .description("Show all variants (git branches) and their live URLs")
  .option("--remote", "cross-reference with live Vercel aliases (slower)")
  .action(async (opts) => run(() => list(opts)));

program
  .command("open [branch]")
  .description("Open a variant's URL in your browser")
  .option("--print", "print the URL instead of opening (always true in CLI mode)")
  .action(async (branch, opts) =>
    run(() => open({ branch, printOnly: opts.print })),
  );

program
  .command("share [branch]")
  .description("Format and copy a shareable URL for Slack")
  .option("--message <msg>", "override the share message")
  .action(async (branch, opts) =>
    run(() => share({ branch, message: opts.message })),
  );

program
  .command("logs [branch]")
  .description("Show runtime logs for a variant's latest deployment")
  .option("--deployment <id>", "use a specific deployment ID instead of the branch alias")
  .option("-f, --follow", "tail logs continuously")
  .action(async (branch, opts) =>
    run(() => logs({ branch, deployment: opts.deployment, follow: opts.follow })),
  );

program
  .command("rm <branch>")
  .description("Remove a variant's alias (does not delete the git branch)")
  .option("-y, --yes", "skip confirmation")
  .action(async (branch, opts) => run(() => rm({ branch, yes: opts.yes })));

async function run(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof AgentPromptError) {
      ui.error(msg);
      process.exit(2);
    }
    ui.error(msg);
    if (isJsonOut()) {
      // already emitted via ui.error
    }
    process.exit(1);
  }
}

program.parseAsync(process.argv).catch((e) => {
  ui.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
