# draftpaper

Deploy paper.design demos (or any local web project) to live URLs. Built for designers and their AI agents — turn a Claude Code or Codex session into a shareable Slack link without leaving the terminal.

## Why

Designers ship demos as HTML files in Slack. Recipients have to download and open them. Single-file demos cap iteration depth — no real framework, no API routes, no asset pipeline.

`draftpaper` is a thin CLI over a real deploy provider. Your demo becomes a real Next.js / Vite / whatever project, deploys to a stable URL, and stays live for the team to poke at. Variants (light/dark, A/B, copy tests) are modeled as git branches — each branch gets its own URL automatically.

Provider today: **Vercel**. Fly/Railway later, once demos need backends.

## Install

```bash
npm install -g draftpaper
```

Then, once per machine, save a Vercel API token:

```bash
draftpaper login --token <vercel-token>
# or: export VERCEL_TOKEN=...
```

Create one at https://vercel.com/account/tokens.

## Quick start

```bash
cd my-paper-demo
git init && git add -A && git commit -m "initial"

draftpaper init --name my-demo     # links to a Vercel project
draftpaper deploy                   # ships current branch → live URL
```

Make a variant:

```bash
git checkout -b dark-mode
# edit...
git commit -am "dark mode"
draftpaper deploy                   # → my-demo-dark-mode.vercel.app
```

List everything that's live:

```bash
draftpaper list
```

## Commands

| Command | What it does |
|---|---|
| `draftpaper login` | Save a Vercel token to `~/.draftpaper/credentials.json` |
| `draftpaper init` | Link current directory to a Vercel project (creates one if needed) |
| `draftpaper deploy` | Deploy current git branch — production if branch matches `productionBranch`, else preview |
| `draftpaper list` | Show all variants (git branches) and their live URLs |
| `draftpaper open [branch]` | Open a variant's URL in your browser |
| `draftpaper share [branch]` | Format and copy a shareable URL for Slack |
| `draftpaper logs [branch]` | Show runtime logs for a variant's latest deployment |
| `draftpaper rm <branch>` | Remove a variant's alias (doesn't touch git) |

## Two modes: TUI and CLI

`draftpaper` auto-detects whether it's being driven by a human in a terminal or by an agent in a subprocess.

- **TUI (human)**: colored output, spinners, prompts for missing values, opens URLs in your browser, copies to your clipboard.
- **CLI (agent)**: plain output, no prompts (missing values throw with a flag hint), URLs printed to stdout, optional `--json` for parseable output.

Detection signals: `--json` and `--cli` flags, `CLAUDECODE=1`, `CI=true`, `TERM=dumb`, or a non-TTY stdout all force CLI mode. `--tui` forces TUI mode. `DRAFTPAPER_MODE=cli|tui` is an env override.

## Project config

`.draftpaper/config.json` is created by `init` and stored at the project root. **Commit it** — it's how your team shares the same Vercel project. It contains:

```json
{
  "provider": "vercel",
  "projectId": "prj_...",
  "projectName": "my-demo",
  "productionBranch": "main",
  "teamId": null,
  "variants": {
    "main": { "url": "https://my-demo.vercel.app", "deployedAt": "..." },
    "dark-mode": { "url": "https://my-demo-dark-mode.vercel.app", "deployedAt": "..." }
  }
}
```

No secrets. The token lives at `~/.draftpaper/credentials.json` (mode 0600), outside any repo.

## Agent skill

If you're a designer with Claude Code or Codex, install the bundled agent skill so your agent knows when and how to use `draftpaper`:

```bash
./skills/draftpaper/install.sh
```

This symlinks `skills/draftpaper/` into `~/.claude/skills/`, `~/.codex/skills/`, and `~/.agents/skills/`. Restart your agent to pick it up.

## Development

```bash
npm install
npm run build
node dist/cli.js --help
```

## License

MIT
