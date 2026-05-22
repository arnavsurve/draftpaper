import { copyToClipboard } from "../clipboard.js";
import { requireProjectConfig } from "../config.js";
import { branchSlug, currentBranch } from "../git.js";
import { isAgent, ui } from "../ui.js";

export interface ShareOptions {
  branch?: string;
  message?: string;
}

export async function share(opts: ShareOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const branch = opts.branch ?? (await currentBranch(root));
  const isProd = branch === config.productionBranch;
  const cached = config.variants?.[branch]?.url;
  const url =
    cached ??
    `https://${isProd ? config.projectName : `${config.projectName}-${branchSlug(branch)}`}.vercel.app`;

  const slackMsg =
    opts.message ??
    `${config.projectName}${isProd ? "" : ` (${branch})`} — ${url}`;

  if (isAgent()) {
    ui.result({ branch, url, slackMessage: slackMsg }, () => slackMsg);
    return;
  }

  const ok = await copyToClipboard(slackMsg);
  if (ok) {
    ui.success(`Copied to clipboard: ${slackMsg}`);
  } else {
    ui.warn("Could not access clipboard. Here's the message:");
    ui.out(slackMsg);
  }
}
