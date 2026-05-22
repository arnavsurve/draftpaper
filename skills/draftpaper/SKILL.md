---
name: draftpaper
description: Deploy a paper.design demo (or any local web project) to a live URL using the `draftpaper` CLI. Use whenever a designer or user wants to share a working version of code they're iterating on, or asks to "deploy", "ship", "publish", or "get a URL for" a project. Variants (light/dark, A/B, etc.) are modeled as git branches.
---

# draftpaper

`draftpaper` turns a local web project into a hosted demo with a stable URL. It's a thin wrapper over a deploy provider (currently Vercel). Variants are git branches — each branch gets its own stable URL.

## When to use this skill

- User says "deploy this", "ship it", "give me a URL", "put this on the web", "share with the team"
- A designer/user has been iterating on a demo (e.g. one generated from a paper.design design) and wants it hosted
- The user wants to make a variant of an existing demo (light/dark, copy variant, A/B) and share both URLs

## When NOT to use this skill

- The user wants you to run a local dev server (`npm run dev`) — that's not deployment
- The user wants to set up CI/CD or production infrastructure — draftpaper is for demos, not prod apps
- There's no web project in the working directory — scaffold one first

## Setup (once per machine)

Before first use the user needs a Vercel API token. Don't try to create one for them.

```bash
draftpaper login --token <vercel-token>
# or set VERCEL_TOKEN in env
```

If they haven't run this, surface that to them — don't try to deploy without credentials.

## Standard workflow

Every command supports `--json` for machine-readable output. **Always use `--json` when you're parsing the result.**

### First deploy in a new project

```bash
# 1. Make sure it's a git repo
git init && git add -A && git commit -m "initial"

# 2. Link to a Vercel project (creates one if needed)
draftpaper init --json --name <project-name>

# 3. Deploy current branch (main → production URL)
draftpaper deploy --json
```

`init` writes `.draftpaper/config.json` — **commit this file** so the team shares the same Vercel project.

### Deploying iterations

```bash
draftpaper deploy --json
```

That's it. Same branch → same URL, updated content. Share the URL again.

### Creating a variant

Variants are git branches. To make a dark-mode variant of the current demo:

```bash
git checkout -b dark-mode
# ... make changes ...
git add -A && git commit -m "dark mode"
draftpaper deploy --json
```

The result includes `url` — that's the variant's stable URL (e.g. `https://myapp-dark-mode.vercel.app`). The original branch's URL stays unchanged.

### Sharing a URL

```bash
draftpaper share --json [branch]
```

Returns a `slackMessage` field formatted for pasting in Slack. In CLI mode it just prints; in TUI mode it copies to the human's clipboard.

### Listing variants

```bash
draftpaper list --json
```

Returns all branches and their URLs. Use this when the user asks "what demos do we have?" or "what's the URL for the dark variant?"

## CLI surface (cheat sheet)

| Command | Purpose |
|---|---|
| `draftpaper login --token <t>` | Save Vercel token |
| `draftpaper init --name <n>` | Link directory to a Vercel project |
| `draftpaper deploy` | Deploy current git branch |
| `draftpaper list` | Show all variants + URLs |
| `draftpaper open [branch]` | Open URL in browser (prints in CLI mode) |
| `draftpaper share [branch]` | Format URL for Slack |
| `draftpaper logs [branch]` | Show runtime logs |
| `draftpaper rm <branch>` | Tear down a variant's alias |

Global flags:
- `--json` — machine-readable output. Always use this when parsing.
- `--cli` — force non-interactive (no prompts, no spinners). Auto-detected when `CLAUDECODE=1`, in CI, or when stdout is piped — you usually don't need to set it explicitly.
- `--tui` — force interactive mode (rare; only useful if you're invoking from a TTY but want the human UI).

## Rules for agents

1. **Always pass flags, never rely on prompts.** In CLI/JSON mode, missing required values throw `AgentPromptError` (exit code 2) rather than hanging on stdin. If you see exit code 2, the error message tells you which flag to add.
2. **Always pass `--json` when you're going to parse the output.** Without it, output is human-formatted (still parseable but ugly).
3. **Don't skip `init`.** Running `deploy` without an existing `.draftpaper/config.json` fails. If the directory isn't initialized, run `init` first.
4. **Verify the build locally before deploying** when the project has a build step (`npm run build` or equivalent). A broken build wastes a deploy round-trip and produces a useless URL.
5. **Use branches for variants, not directories.** Don't scaffold `myapp-dark/` next to `myapp/` — `git checkout -b dark` and deploy. The whole point of branches-as-variants is that the team sees them in `git branch`.
6. **Never commit the credentials file.** It's stored at `~/.draftpaper/credentials.json`, outside any repo. The project's `.draftpaper/config.json` is safe to commit (no secrets).
7. **Report the URL back to the user verbatim.** It's what they're going to paste into Slack.

## Example end-to-end (paper.design demo)

The user pastes a paper.design design and asks you to ship it. You:

```bash
# Scaffold (using whatever framework matches the design — Next.js is a safe default)
npx create-next-app@latest demo --typescript --tailwind --no-eslint --app --src-dir --import-alias "@/*"
cd demo

# Implement the design (your normal codegen flow)
# ...

# Verify it builds
npm run build

# Initialize + deploy
git init -q && git add -A && git commit -q -m "initial demo"
draftpaper login --token "$VERCEL_TOKEN"  # skip if already logged in
draftpaper init --json --name paper-demo-onboarding
draftpaper deploy --json
```

Then report the `url` from the deploy JSON to the user.

## Troubleshooting

- **`no Vercel token`** → user hasn't run `draftpaper login`. Tell them.
- **`not a git repository`** → `git init` first; draftpaper needs branches.
- **`no .draftpaper/config.json`** → run `draftpaper init` first.
- **`alias already in use`** → either someone else has the URL, or the project name collides. Pass `--alias <something-else>.vercel.app` to override, or pick a more unique project name in `init`.
- **Deploy succeeds but URL 404s** → check `draftpaper logs` for build errors. The deploy might have succeeded with a broken build.
