// config.ts: the page's server settings, from the same three variables the
// scripts use (`scripts/stigmer-cli.ts`): the Stigmer server's address, the
// organization and its API key.
//
// The key is the organization's, held by this one process: the reviews it
// starts are its owner's own conversations, which he can open in the console
// beside the page, and the key never reaches the browser. The server listens
// on the loopback interface only, and a request that changes anything must
// come from the page's own address (`api.ts`): it holds a key and spends
// money, and is never hosted.

/** The one address the page is opened at; the only Origin a request that changes anything may carry. */
export const PAGE_ORIGIN = "http://localhost:5173";

/** The loopback interface the server listens on. */
export const LISTEN_HOST = "127.0.0.1";

export interface ServerConfig {
  /** The Stigmer API's URL, for the SDK. */
  readonly stigmerUrl: string;
  /** The Stigmer console's address, for "Open in Stigmer"; undefined when it is not known. */
  readonly consoleUrl: string | undefined;
  readonly org: string;
  readonly apiKey: string;
  /** 5173 serves the built page and `/api`; 3001 under `npm run dev`, behind Vite. */
  readonly port: number;
}

/**
 * The API's URL from the CLI's `host:port` address: https for port 443 or no
 * port, http for any other (a local server, as the CLI reads a self-hosted
 * address); a full URL is kept as given.
 */
export function stigmerUrlFor(address: string): string {
  if (/^https?:\/\//.test(address)) return address.replace(/\/+$/, "");
  const port = /:(\d+)$/.exec(address)?.[1];
  if (port === undefined) return `https://${address}`;
  if (port === "443") return `https://${address.slice(0, -":443".length)}`;
  return `http://${address}`;
}

/**
 * The console of the Stigmer at `stigmerUrl`: `STIGMER_CONSOLE_URL` when set,
 * else the API's address with its leading `api.` turned into `app.`
 * (https://api.demo.stigmer.ai has its console at https://app.demo.stigmer.ai),
 * else none, so the page leaves the link out rather than guess. The same rule
 * as `apps/ledger-demo/server/config.ts`.
 */
export function consoleUrlFor(stigmerUrl: string, explicit?: string): string | undefined {
  if (explicit) return explicit.replace(/\/+$/, "");
  try {
    const url = new URL(stigmerUrl);
    if (!url.hostname.startsWith("api.")) return undefined;
    return `${url.protocol}//app.${url.hostname.slice("api.".length)}${url.port ? `:${url.port}` : ""}`;
  } catch {
    return undefined;
  }
}

/** The settings, or an error naming every variable that is missing or wrong. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const missing = ["STIGMER_SERVER_ADDRESS", "STIGMER_ORG", "STIGMER_API_KEY"].filter((name) => (env[name] ?? "") === "");
  if (missing.length > 0) {
    throw new Error(`Set ${missing.join(", ")}: the Stigmer server (host:port), the organization's slug, and an API key for it.`);
  }
  const rawPort = env.PORT ?? "5173";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a port number, not ${JSON.stringify(rawPort)}.`);
  const stigmerUrl = stigmerUrlFor(env.STIGMER_SERVER_ADDRESS ?? "");
  return {
    stigmerUrl,
    consoleUrl: consoleUrlFor(stigmerUrl, env.STIGMER_CONSOLE_URL),
    org: env.STIGMER_ORG ?? "",
    apiKey: env.STIGMER_API_KEY ?? "",
    port,
  };
}
