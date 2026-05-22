import { spawn } from "node:child_process";

export async function copyToClipboard(text: string): Promise<boolean> {
  const cmd = pickCmd();
  if (!cmd) return false;
  return new Promise((resolve) => {
    const p = spawn(cmd.cmd, cmd.args, { stdio: ["pipe", "ignore", "ignore"] });
    p.on("error", () => resolve(false));
    p.on("close", (code) => resolve(code === 0));
    p.stdin.write(text);
    p.stdin.end();
  });
}

function pickCmd(): { cmd: string; args: string[] } | null {
  const plat = process.platform;
  if (plat === "darwin") return { cmd: "pbcopy", args: [] };
  if (plat === "win32") return { cmd: "clip", args: [] };
  if (process.env.WAYLAND_DISPLAY) return { cmd: "wl-copy", args: [] };
  if (process.env.DISPLAY) return { cmd: "xclip", args: ["-selection", "clipboard"] };
  return null;
}

export async function openInBrowser(url: string): Promise<void> {
  const plat = process.platform;
  let cmd: string;
  let args: string[];
  if (plat === "darwin") {
    cmd = "open";
    args = [url];
  } else if (plat === "win32") {
    cmd = "cmd";
    args = ["/c", "start", "", url];
  } else {
    cmd = "xdg-open";
    args = [url];
  }
  await new Promise<void>((resolve) => {
    const p = spawn(cmd, args, { stdio: "ignore", detached: true });
    p.on("error", () => resolve());
    p.on("spawn", () => {
      p.unref();
      resolve();
    });
  });
}
