import path from "node:path";
import {
  loadProjectConfig,
  ProjectConfig,
  requireVercelToken,
  saveProjectConfig,
} from "../config.js";
import { isGitRepo, currentBranch } from "../git.js";
import { ask, ui, isAgent } from "../ui.js";
import { VercelClient } from "../vercel.js";

export interface InitOptions {
  name?: string;
  team?: string;
  productionBranch?: string;
  framework?: string;
  force?: boolean;
}

export async function init(opts: InitOptions): Promise<void> {
  const cwd = process.cwd();

  const existing = await loadProjectConfig();
  if (existing && existing.root === cwd && !opts.force) {
    throw new Error(
      `.draftpaper/config.json already exists at ${cwd}. Pass --force to overwrite.`,
    );
  }

  if (!(await isGitRepo(cwd))) {
    throw new Error(
      "not a git repository. Run `git init` first — draftpaper uses branches as variants.",
    );
  }

  const token = await requireVercelToken();

  const defaultName = path.basename(cwd).toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const name = opts.name ?? (await ask<string>({
    message: "Project name (used as Vercel project + URL prefix)",
    initial: defaultName,
    flagHint: "--name",
  }));

  let teamId: string | null = null;
  if (opts.team) {
    teamId = opts.team;
  } else if (!isAgent()) {
    const client = new VercelClient(token);
    const teams = await ui.spinner("Loading teams", () => client.listTeams());
    if (teams.length > 0) {
      const choice = await ask<string>({
        message: "Deploy under which account?",
        type: "select",
        choices: [
          { title: "Personal account", value: "__personal__" },
          ...teams.map((t) => ({ title: `${t.name} (${t.slug})`, value: t.id })),
        ],
      });
      teamId = choice === "__personal__" ? null : choice;
    }
  }

  const client = new VercelClient(token, teamId);

  let project = await ui.spinner(`Looking up project "${name}"`, () =>
    client.findProject(name),
  );
  if (!project) {
    project = await ui.spinner(`Creating project "${name}"`, () =>
      client.createProject({ name, framework: opts.framework ?? null }),
    );
  } else {
    ui.info(`Linking to existing Vercel project "${project.name}" (${project.id})`);
  }

  const branch = await currentBranch(cwd).catch(() => "main");
  const productionBranch = opts.productionBranch ?? branch;

  const config: ProjectConfig = {
    provider: "vercel",
    projectId: project.id,
    projectName: project.name,
    productionBranch,
    teamId,
    variants: {},
  };
  await saveProjectConfig(cwd, config);

  ui.result(
    {
      ok: true,
      projectId: project.id,
      projectName: project.name,
      productionBranch,
      teamId,
      configPath: path.join(cwd, ".draftpaper", "config.json"),
    },
    () =>
      `Initialized draftpaper project "${project!.name}" (production branch: ${productionBranch}).\n` +
      `Wrote .draftpaper/config.json — commit it so your team shares the same project.`,
  );
}
