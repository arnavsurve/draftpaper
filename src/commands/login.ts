import { loadCredentials, saveCredentials } from "../config.js";
import { ui, ask, isAgent } from "../ui.js";
import { VercelClient } from "../vercel.js";

export interface LoginOptions {
  token?: string;
}

export async function login(opts: LoginOptions): Promise<void> {
  let token = opts.token ?? process.env.VERCEL_TOKEN;

  if (!token) {
    if (isAgent()) {
      throw new Error(
        "no token provided. Pass --token <token> or set VERCEL_TOKEN. " +
          "Create a token at https://vercel.com/account/tokens",
      );
    }
    ui.info(
      "Create a Vercel API token at https://vercel.com/account/tokens and paste it below.",
    );
    token = await ask<string>({
      message: "Vercel token",
      type: "password",
      flagHint: "--token",
    });
  }

  if (!token) throw new Error("no token");

  const client = new VercelClient(token);
  const user = await ui.spinner("Verifying token", () => client.whoami());

  const creds = await loadCredentials();
  creds.vercel = { token };
  await saveCredentials(creds);

  ui.result(
    { ok: true, user: { id: user.id, username: user.username, email: user.email } },
    () => `Logged in as ${user.username} (${user.email})`,
  );
}
