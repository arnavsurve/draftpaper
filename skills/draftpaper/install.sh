#!/usr/bin/env bash
# Symlink the draftpaper skill into the locations Claude Code and Codex look in.
# Idempotent — run as many times as you want.

set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_NAME="draftpaper"

link() {
  local target_dir="$1"
  if [[ ! -d "$(dirname "$target_dir")" ]]; then
    echo "skip: $(dirname "$target_dir") doesn't exist"
    return
  fi
  mkdir -p "$(dirname "$target_dir")"
  if [[ -L "$target_dir" ]]; then
    rm "$target_dir"
  elif [[ -e "$target_dir" ]]; then
    echo "skip: $target_dir exists and is not a symlink — back it up first"
    return
  fi
  ln -s "$SKILL_DIR" "$target_dir"
  echo "linked: $target_dir → $SKILL_DIR"
}

# Claude Code (user-global skills)
link "$HOME/.claude/skills/$SKILL_NAME"

# Codex CLI (skills directory varies — adjust if your install uses a different path)
link "$HOME/.codex/skills/$SKILL_NAME"

# Generic agent skill location used by some setups
link "$HOME/.agents/skills/$SKILL_NAME"

echo
echo "Done. Restart your agent (or open a new session) to pick up the skill."
