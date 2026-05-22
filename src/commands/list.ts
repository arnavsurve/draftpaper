import { requireProjectConfig, requireVercelToken } from "../config.js";
import { allBranches, branchSlug, currentBranch } from "../git.js";
import { isJsonOut, ui } from "../ui.js";
import { VercelClient } from "../vercel.js";

export interface ListOptions {
  remote?: boolean;
}

export async function list(opts: ListOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const current = await currentBranch(root).catch(() => null);
  const branches = await allBranches(root);

  let remoteAliases: Map<string, { alias: string; deploymentId: string }> = new Map();
  if (opts.remote) {
    const token = await requireVercelToken();
    const client = new VercelClient(token, config.teamId);
    const aliases = await ui.spinner("Fetching aliases", () =>
      client.listAliases(config.projectId),
    );
    for (const a of aliases) {
      remoteAliases.set(a.alias, { alias: a.alias, deploymentId: a.deploymentId });
    }
  }

  const rows = branches.map((branch) => {
    const isProd = branch === config.productionBranch;
    const aliasHost = isProd
      ? `${config.projectName}.vercel.app`
      : `${config.projectName}-${branchSlug(branch)}.vercel.app`;
    const cached = config.variants?.[branch];
    const remote = remoteAliases.get(aliasHost);
    const url = cached?.url ?? (remote ? `https://${aliasHost}` : "");
    const status = remote || cached ? "live" : "—";
    return {
      branch,
      current: branch === current,
      isProd,
      url,
      status,
      deployedAt: cached?.deployedAt ?? "",
    };
  });

  if (isJsonOut()) {
    ui.json({
      projectId: config.projectId,
      projectName: config.projectName,
      productionBranch: config.productionBranch,
      variants: rows.map((r) => ({
        branch: r.branch,
        current: r.current,
        isProd: r.isProd,
        url: r.url,
        deployedAt: r.deployedAt,
      })),
    });
    return;
  }

  ui.table(
    ["branch", "url", "deployed"],
    rows.map((r) => [
      (r.current ? "* " : "  ") + r.branch + (r.isProd ? " (prod)" : ""),
      r.url || "(not deployed)",
      r.deployedAt ? new Date(r.deployedAt).toLocaleString() : "",
    ]),
  );
}
