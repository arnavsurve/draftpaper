import { requireProjectConfig, requireVercelToken } from "../config.js";
import { branchSlug, currentBranch } from "../git.js";
import { isJsonOut, ui } from "../ui.js";
import { VercelClient } from "../vercel.js";

export interface LogsOptions {
  branch?: string;
  deployment?: string;
  follow?: boolean;
}

export async function logs(opts: LogsOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const token = await requireVercelToken();
  const client = new VercelClient(token, config.teamId);

  let deploymentId = opts.deployment;
  if (!deploymentId) {
    const branch = opts.branch ?? (await currentBranch(root));
    const isProd = branch === config.productionBranch;
    const aliasHost = isProd
      ? `${config.projectName}.vercel.app`
      : `${config.projectName}-${branchSlug(branch)}.vercel.app`;
    const aliases = await client.listAliases(config.projectId);
    const match = aliases.find((a) => a.alias === aliasHost);
    if (!match) {
      throw new Error(
        `no deployment found for branch "${branch}" (alias ${aliasHost}). Pass --deployment <id>.`,
      );
    }
    deploymentId = match.deploymentId;
  }

  let since = 0;
  for (;;) {
    const events = await client.getDeploymentEvents(deploymentId, { since });
    for (const e of events) {
      since = Math.max(since, e.created + 1);
      const ts = new Date(e.created).toISOString();
      const text = e.payload?.text ?? e.type;
      if (isJsonOut()) {
        ui.json({ ts, type: e.type, text });
      } else {
        ui.out(`[${ts}] ${text}`);
      }
    }
    if (!opts.follow) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
}
