import {
  requireProjectConfig,
  requireVercelToken,
  updateVariant,
} from "../config.js";
import { walkProject } from "../files.js";
import {
  autoCommit,
  branchSlug,
  currentBranch,
  hasCommits,
  isDirty,
} from "../git.js";
import { ui } from "../ui.js";
import { VercelClient, VercelError } from "../vercel.js";

export interface DeployOptions {
  branch?: string;
  alias?: string;
  requireClean?: boolean;
  noAutoCommit?: boolean;
  prod?: boolean;
}

export async function deploy(opts: DeployOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const token = await requireVercelToken();

  if (opts.requireClean && (await isDirty(root))) {
    throw new Error(
      "working tree is dirty. Commit/stash or drop --require-clean.",
    );
  }

  // Designers don't care about commit hygiene for demos. Auto-stage and
  // commit anything pending so deploy "just works." --no-auto-commit opts out.
  if (!opts.noAutoCommit) {
    if (!(await hasCommits(root))) {
      ui.info("No commits yet — making an initial commit.");
      await autoCommit(root, "initial design");
    } else if (await isDirty(root)) {
      ui.info("Auto-committing pending changes.");
      await autoCommit(root, `draftpaper deploy ${new Date().toISOString()}`);
    }
  }

  const branch = opts.branch ?? (await currentBranch(root));
  const isProd = opts.prod ?? branch === config.productionBranch;

  const client = new VercelClient(token, config.teamId);

  const files = await ui.spinner("Indexing files", () => walkProject(root));
  if (files.length === 0) {
    throw new Error(
      "no files to deploy. Did .gitignore/.draftpaperignore exclude everything?",
    );
  }
  ui.info(
    `Found ${files.length} files (${humanBytes(files.reduce((a, f) => a + f.size, 0))})`,
  );

  await ui.spinner(`Uploading files`, () => client.uploadFiles(files));

  const deployment = await ui.spinner("Creating deployment", () =>
    client.createDeployment({
      projectName: config.projectName,
      files,
      branch,
      target: isProd ? "production" : undefined,
    }),
  );

  await ui.spinner("Building", () =>
    client.waitForDeployment(deployment.id, (state) => {
      ui.info(`  state: ${state.toLowerCase()}`);
    }),
  );

  const deploymentUrl = `https://${deployment.url}`;

  const aliasHost =
    opts.alias ??
    (isProd
      ? `${config.projectName}.vercel.app`
      : `${config.projectName}-${branchSlug(branch)}.vercel.app`);

  let aliasUrl: string | null = null;
  try {
    const result = await ui.spinner(`Aliasing → ${aliasHost}`, () =>
      client.setAlias(deployment.id, aliasHost),
    );
    aliasUrl = `https://${result.alias}`;
  } catch (e) {
    if (e instanceof VercelError && (e.status === 409 || e.status === 403)) {
      ui.warn(
        `could not claim alias ${aliasHost} (${e.message}). Deployment URL is still live.`,
      );
    } else {
      throw e;
    }
  }

  const finalUrl = aliasUrl ?? deploymentUrl;
  await updateVariant(root, config, branch, finalUrl);

  ui.result(
    {
      ok: true,
      branch,
      target: isProd ? "production" : "preview",
      deploymentId: deployment.id,
      deploymentUrl,
      aliasUrl,
      url: finalUrl,
    },
    () =>
      [
        `Deployed branch "${branch}" → ${finalUrl}`,
        aliasUrl && deploymentUrl !== aliasUrl ? `  (deployment: ${deploymentUrl})` : null,
      ]
        .filter(Boolean)
        .join("\n"),
  );
}

function humanBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
