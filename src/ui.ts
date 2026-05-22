import pc from "picocolors";
import prompts from "prompts";

export type Mode = "tui" | "cli";

let _mode: Mode | null = null;
let _jsonOut = false;

export interface UiOptions {
  json?: boolean;
  tui?: boolean;
  cli?: boolean;
}

export function initUi(opts: UiOptions = {}): void {
  if (opts.json) {
    _mode = "cli";
    _jsonOut = true;
    return;
  }
  if (opts.cli) {
    _mode = "cli";
    return;
  }
  if (opts.tui) {
    _mode = "tui";
    return;
  }
  _mode = detectMode();
}

export function mode(): Mode {
  if (_mode === null) _mode = detectMode();
  return _mode;
}

export function isAgent(): boolean {
  return mode() === "cli";
}

export function isJsonOut(): boolean {
  return _jsonOut;
}

function detectMode(): Mode {
  const env = process.env;
  if (env.DRAFTPAPER_MODE === "cli") return "cli";
  if (env.DRAFTPAPER_MODE === "tui") return "tui";
  if (env.CLAUDECODE === "1") return "cli";
  if (env.CODEX_RUNTIME) return "cli";
  if (env.AIDER_AGENT) return "cli";
  if (env.CI && env.CI !== "false") return "cli";
  if (env.TERM === "dumb") return "cli";
  if (!process.stdout.isTTY) return "cli";
  return "tui";
}

function fmt(s: string, color: (s: string) => string): string {
  return isAgent() ? s : color(s);
}

export const ui = {
  info(msg: string): void {
    if (_jsonOut) return;
    process.stderr.write(fmt(msg, pc.dim) + "\n");
  },

  step(msg: string): void {
    if (_jsonOut) return;
    if (isAgent()) {
      process.stderr.write(msg + "\n");
    } else {
      process.stderr.write(pc.cyan("→ ") + msg + "\n");
    }
  },

  success(msg: string): void {
    if (_jsonOut) return;
    if (isAgent()) {
      process.stderr.write(msg + "\n");
    } else {
      process.stderr.write(pc.green("✓ ") + msg + "\n");
    }
  },

  warn(msg: string): void {
    if (_jsonOut) return;
    if (isAgent()) {
      process.stderr.write("warning: " + msg + "\n");
    } else {
      process.stderr.write(pc.yellow("⚠ ") + msg + "\n");
    }
  },

  error(msg: string): void {
    if (_jsonOut) {
      process.stderr.write(JSON.stringify({ error: msg }) + "\n");
      return;
    }
    if (isAgent()) {
      process.stderr.write("error: " + msg + "\n");
    } else {
      process.stderr.write(pc.red("✗ ") + msg + "\n");
    }
  },

  out(msg: string): void {
    if (_jsonOut) return;
    process.stdout.write(msg + "\n");
  },

  json(obj: unknown): void {
    process.stdout.write(JSON.stringify(obj, null, _jsonOut ? 0 : 2) + "\n");
  },

  /** Emit a result. JSON mode: structured. TUI/CLI: pretty text. */
  result(obj: Record<string, unknown>, text: () => string): void {
    if (_jsonOut) {
      this.json(obj);
    } else {
      process.stdout.write(text() + "\n");
    }
  },

  table(headers: string[], rows: string[][]): void {
    if (_jsonOut) return;
    if (isAgent()) {
      process.stdout.write(headers.join("\t") + "\n");
      for (const r of rows) process.stdout.write(r.join("\t") + "\n");
      return;
    }
    const widths = headers.map((h, i) =>
      Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
    );
    const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - s.length));
    process.stdout.write(
      pc.bold(headers.map((h, i) => pad(h, widths[i]!)).join("  ")) + "\n",
    );
    process.stdout.write(
      pc.dim(widths.map((w) => "─".repeat(w)).join("  ")) + "\n",
    );
    for (const r of rows) {
      process.stdout.write(
        r.map((c, i) => pad(c ?? "", widths[i]!)).join("  ") + "\n",
      );
    }
  },

  async spinner<T>(label: string, fn: () => Promise<T>): Promise<T> {
    if (_jsonOut) return fn();
    if (isAgent()) {
      process.stderr.write(label + "...\n");
      const t0 = Date.now();
      try {
        const r = await fn();
        process.stderr.write(label + " done (" + (Date.now() - t0) + "ms)\n");
        return r;
      } catch (e) {
        process.stderr.write(label + " failed\n");
        throw e;
      }
    }
    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    let i = 0;
    const render = () => {
      process.stderr.write(`\r${pc.cyan(frames[i % frames.length]!)} ${label}`);
      i++;
    };
    render();
    const interval = setInterval(render, 80);
    try {
      const r = await fn();
      clearInterval(interval);
      process.stderr.write(`\r${pc.green("✓")} ${label}\n`);
      return r;
    } catch (e) {
      clearInterval(interval);
      process.stderr.write(`\r${pc.red("✗")} ${label}\n`);
      throw e;
    }
  },
};

export class AgentPromptError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "AgentPromptError";
  }
}

/**
 * Prompt with a fallback for agent mode. If the agent didn't supply the value
 * via flag/env, we throw a clear error instead of hanging on stdin.
 */
export async function ask<T = string>(opts: {
  message: string;
  type?: "text" | "password" | "confirm" | "select";
  initial?: T;
  choices?: Array<{ title: string; value: T }>;
  flagHint?: string;
}): Promise<T> {
  if (isAgent()) {
    if (opts.initial !== undefined) return opts.initial;
    const hint = opts.flagHint ? ` (pass ${opts.flagHint})` : "";
    throw new AgentPromptError(
      `missing required value: ${opts.message}${hint}`,
    );
  }
  const res = await prompts(
    {
      name: "v",
      message: opts.message,
      type: opts.type ?? "text",
      initial: opts.initial as never,
      choices: opts.choices as never,
    },
    {
      onCancel: () => {
        throw new Error("cancelled");
      },
    },
  );
  return res.v as T;
}
