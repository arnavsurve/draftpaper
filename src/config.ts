import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export interface ProjectConfig {
  provider: "vercel";
  projectId: string;
  projectName: string;
  /** Branch that maps to the production URL (e.g. main) */
  productionBranch: string;
  /** Optional Vercel team/org slug; null = personal account */
  teamId?: string | null;
  /** Branch → last known deployment URL/timestamp for `list` UX */
  variants?: Record<string, { url: string; deployedAt: string }>;
}

export interface Credentials {
  vercel?: { token: string };
}

const PROJECT_DIR = ".draftpaper";
const PROJECT_FILE = "config.json";
const CREDS_PATH = path.join(homedir(), ".draftpaper", "credentials.json");

export async function findProjectRoot(start = process.cwd()): Promise<string | null> {
  let dir = path.resolve(start);
  for (;;) {
    try {
      await fs.access(path.join(dir, PROJECT_DIR, PROJECT_FILE));
      return dir;
    } catch {
      // not here, climb
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export async function loadProjectConfig(): Promise<{ root: string; config: ProjectConfig } | null> {
  const root = await findProjectRoot();
  if (!root) return null;
  const raw = await fs.readFile(path.join(root, PROJECT_DIR, PROJECT_FILE), "utf8");
  return { root, config: JSON.parse(raw) as ProjectConfig };
}

export async function requireProjectConfig(): Promise<{ root: string; config: ProjectConfig }> {
  const found = await loadProjectConfig();
  if (!found) {
    throw new Error(
      "no .draftpaper/config.json found in this directory or any parent. Run `draftpaper init` first.",
    );
  }
  return found;
}

export async function saveProjectConfig(root: string, config: ProjectConfig): Promise<void> {
  const dir = path.join(root, PROJECT_DIR);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, PROJECT_FILE),
    JSON.stringify(config, null, 2) + "\n",
  );
}

export async function updateVariant(
  root: string,
  config: ProjectConfig,
  branch: string,
  url: string,
): Promise<void> {
  config.variants = config.variants ?? {};
  config.variants[branch] = { url, deployedAt: new Date().toISOString() };
  await saveProjectConfig(root, config);
}

export async function loadCredentials(): Promise<Credentials> {
  try {
    const raw = await fs.readFile(CREDS_PATH, "utf8");
    return JSON.parse(raw) as Credentials;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

export async function saveCredentials(creds: Credentials): Promise<void> {
  await fs.mkdir(path.dirname(CREDS_PATH), { recursive: true });
  await fs.writeFile(CREDS_PATH, JSON.stringify(creds, null, 2) + "\n", { mode: 0o600 });
}

export async function getVercelToken(): Promise<string | null> {
  if (process.env.VERCEL_TOKEN) return process.env.VERCEL_TOKEN;
  if (process.env.DRAFTPAPER_VERCEL_TOKEN) return process.env.DRAFTPAPER_VERCEL_TOKEN;
  const creds = await loadCredentials();
  return creds.vercel?.token ?? null;
}

export async function requireVercelToken(): Promise<string> {
  const token = await getVercelToken();
  if (!token) {
    throw new Error(
      "no Vercel token. Run `draftpaper login` or set VERCEL_TOKEN.",
    );
  }
  return token;
}
