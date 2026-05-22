import { openInBrowser } from "../clipboard.js";
import { requireProjectConfig } from "../config.js";
import { branchSlug, currentBranch } from "../git.js";
import { isAgent, ui } from "../ui.js";

export interface OpenOptions {
  branch?: string;
  printOnly?: boolean;
}

export async function open(opts: OpenOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const branch = opts.branch ?? (await currentBranch(root));
  const isProd = branch === config.productionBranch;
  const cached = config.variants?.[branch]?.url;
  const url =
    cached ??
    `https://${isProd ? config.projectName : `${config.projectName}-${branchSlug(branch)}`}.vercel.app`;

  if (opts.printOnly || isAgent()) {
    ui.result({ branch, url }, () => url);
    return;
  }

  ui.info(`Opening ${url}`);
  await openInBrowser(url);
}
