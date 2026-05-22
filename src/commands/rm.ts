import {
  requireProjectConfig,
  requireVercelToken,
  saveProjectConfig,
} from "../config.js";
import { branchSlug } from "../git.js";
import { ask, ui } from "../ui.js";
import { VercelClient, VercelError } from "../vercel.js";

export interface RmOptions {
  branch: string;
  yes?: boolean;
}

export async function rm(opts: RmOptions): Promise<void> {
  const { root, config } = await requireProjectConfig();
  const branch = opts.branch;

  if (branch === config.productionBranch) {
    throw new Error(
      `cannot remove production branch "${branch}". Change productionBranch in .draftpaper/config.json first.`,
    );
  }

  const aliasHost = `${config.projectName}-${branchSlug(branch)}.vercel.app`;

  if (!opts.yes) {
    const confirm = await ask<boolean>({
      message: `Remove alias ${aliasHost}?`,
      type: "confirm",
      initial: false as never,
      flagHint: "--yes",
    });
    if (!confirm) {
      ui.info("Aborted.");
      return;
    }
  }

  const token = await requireVercelToken();
  const client = new VercelClient(token, config.teamId);

  try {
    await ui.spinner(`Removing alias ${aliasHost}`, () =>
      client.removeAlias(aliasHost),
    );
  } catch (e) {
    if (e instanceof VercelError && e.status === 404) {
      ui.info(`alias ${aliasHost} was already gone`);
    } else {
      throw e;
    }
  }

  if (config.variants?.[branch]) {
    delete config.variants[branch];
    await saveProjectConfig(root, config);
  }

  ui.result({ ok: true, branch, alias: aliasHost }, () =>
    `Removed variant "${branch}".`,
  );
}
