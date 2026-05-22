import { promises as fs } from "node:fs";
import { FileEntry } from "./files.js";

const API = "https://api.vercel.com";
const UPLOAD_CONCURRENCY = 8;
const DEPLOY_POLL_INTERVAL_MS = 2000;
const DEPLOY_TIMEOUT_MS = 5 * 60 * 1000;

export class VercelError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
    this.name = "VercelError";
  }
}

export interface VercelUser {
  id: string;
  username: string;
  email: string;
}

export interface VercelTeam {
  id: string;
  slug: string;
  name: string;
}

export interface VercelProject {
  id: string;
  name: string;
  accountId: string;
  framework?: string | null;
}

export type DeploymentState =
  | "INITIALIZING"
  | "ANALYZING"
  | "BUILDING"
  | "DEPLOYING"
  | "READY"
  | "ERROR"
  | "CANCELED"
  | "QUEUED";

export interface VercelDeployment {
  id: string;
  url: string;
  readyState: DeploymentState;
  inspectorUrl?: string;
  aliasError?: { code: string; message: string } | null;
  alias?: string[];
}

export interface VercelAlias {
  uid: string;
  alias: string;
  deploymentId: string;
  projectId?: string;
  createdAt?: number;
}

export class VercelClient {
  constructor(private token: string, private teamId?: string | null) {}

  private async req<T = unknown>(
    pathStr: string,
    init: RequestInit & { query?: Record<string, string | undefined> } = {},
  ): Promise<T> {
    const url = new URL(API + pathStr);
    if (this.teamId) url.searchParams.set("teamId", this.teamId);
    if (init.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined) url.searchParams.set(k, v);
      }
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      ...(init.headers as Record<string, string> | undefined),
    };
    if (init.body && !headers["Content-Type"] && typeof init.body === "string") {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      let body: unknown;
      const text = await res.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      const errObj = body as { error?: { code?: string; message?: string } };
      const msg =
        errObj?.error?.message ?? `Vercel ${res.status} on ${pathStr}: ${text.slice(0, 200)}`;
      throw new VercelError(res.status, msg, body);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async whoami(): Promise<VercelUser> {
    const r = await this.req<{ user: VercelUser }>("/v2/user");
    return r.user;
  }

  async listTeams(): Promise<VercelTeam[]> {
    const r = await this.req<{ teams: VercelTeam[] }>("/v2/teams", {
      query: { limit: "100" },
    });
    return r.teams;
  }

  async findProject(name: string): Promise<VercelProject | null> {
    try {
      return await this.req<VercelProject>(`/v9/projects/${encodeURIComponent(name)}`);
    } catch (e) {
      if (e instanceof VercelError && e.status === 404) return null;
      throw e;
    }
  }

  async createProject(opts: {
    name: string;
    framework?: string | null;
  }): Promise<VercelProject> {
    return this.req<VercelProject>("/v10/projects", {
      method: "POST",
      body: JSON.stringify({
        name: opts.name,
        framework: opts.framework ?? null,
      }),
    });
  }

  async uploadFiles(files: FileEntry[]): Promise<void> {
    let index = 0;
    const workers = Array.from({ length: UPLOAD_CONCURRENCY }, async () => {
      while (true) {
        const i = index++;
        if (i >= files.length) return;
        await this.uploadOne(files[i]!);
      }
    });
    await Promise.all(workers);
  }

  private async uploadOne(f: FileEntry): Promise<void> {
    const data = await fs.readFile(f.absPath);
    const url = new URL(API + "/v2/files");
    if (this.teamId) url.searchParams.set("teamId", this.teamId);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "x-vercel-digest": f.sha,
        "Content-Length": String(f.size),
        "Content-Type": "application/octet-stream",
      },
      body: data,
    });
    if (!res.ok && res.status !== 200) {
      const text = await res.text();
      throw new VercelError(res.status, `upload failed for ${f.file}: ${text}`);
    }
  }

  async createDeployment(opts: {
    projectName: string;
    files: FileEntry[];
    target?: "production" | "staging";
    branch?: string;
    framework?: string | null;
  }): Promise<VercelDeployment> {
    const body: Record<string, unknown> = {
      name: opts.projectName,
      files: opts.files.map((f) => ({ file: f.file, sha: f.sha, size: f.size })),
      project: opts.projectName,
    };
    if (opts.target) body.target = opts.target;
    if (opts.branch) {
      body.gitMetadata = {
        commitRef: opts.branch,
        commitMessage: `draftpaper deploy ${opts.branch}`,
      };
    }
    if (opts.framework !== undefined) {
      body.projectSettings = { framework: opts.framework };
    }
    return this.req<VercelDeployment>("/v13/deployments", {
      method: "POST",
      body: JSON.stringify(body),
      query: { forceNew: "1" },
    });
  }

  async getDeployment(id: string): Promise<VercelDeployment> {
    return this.req<VercelDeployment>(`/v13/deployments/${id}`);
  }

  async waitForDeployment(
    id: string,
    onState?: (state: DeploymentState) => void,
  ): Promise<VercelDeployment> {
    const start = Date.now();
    let lastState: DeploymentState | null = null;
    for (;;) {
      const d = await this.getDeployment(id);
      if (d.readyState !== lastState) {
        lastState = d.readyState;
        onState?.(d.readyState);
      }
      if (d.readyState === "READY") return d;
      if (d.readyState === "ERROR" || d.readyState === "CANCELED") {
        throw new VercelError(0, `deployment ${d.readyState.toLowerCase()}`);
      }
      if (Date.now() - start > DEPLOY_TIMEOUT_MS) {
        throw new VercelError(0, "deployment timed out");
      }
      await sleep(DEPLOY_POLL_INTERVAL_MS);
    }
  }

  async setAlias(deploymentId: string, alias: string): Promise<{ alias: string }> {
    return this.req<{ alias: string }>(
      `/v2/deployments/${deploymentId}/aliases`,
      {
        method: "POST",
        body: JSON.stringify({ alias }),
      },
    );
  }

  async removeAlias(alias: string): Promise<void> {
    await this.req(`/v2/aliases/${encodeURIComponent(alias)}`, { method: "DELETE" });
  }

  async listAliases(projectId: string): Promise<VercelAlias[]> {
    const r = await this.req<{ aliases: VercelAlias[] }>("/v4/aliases", {
      query: { projectId, limit: "100" },
    });
    return r.aliases;
  }

  async getDeploymentEvents(
    deploymentId: string,
    opts: { since?: number; follow?: boolean } = {},
  ): Promise<Array<{ created: number; type: string; payload?: { text?: string } }>> {
    const query: Record<string, string> = { limit: "1000" };
    if (opts.since) query.since = String(opts.since);
    if (opts.follow) query.follow = "1";
    return this.req(`/v2/deployments/${deploymentId}/events`, { query });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
