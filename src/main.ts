/**
 * k9o-ip-api-geolocation — main entry point.
 *
 * Install / configure handling is RETIRED: no
 * extension holds a vendor credential, at install, at rest or at use. The
 * IP-API Pro key is bound and attached by the platform; that authenticated-send
 * verb is not extension-callable yet, so every IP-API call refuses with
 * IP_API_CREDENTIAL_BROKER_UNAVAILABLE (see outbound.ts).
 *
 * BFF handlers:
 *   POST /lookup        single IP lookup
 *   POST /lookup/batch  batch IP lookup (up to 100 IPs per call)
 */

import type { BffNamespace, DispatchContext, ExtensionClient } from "@k9o/extension-runtime";
import { IpApiExtensionError, IP_API_ERROR_CODE } from "./errors.ts";
import { validateIp, validateBatch, isPrivateIp } from "./validate.ts";
import { DEFAULT_SETTINGS, type IpApiSettings } from "./settings.ts";
import { lookupIp, lookupBatch, refusingSender, type AuthenticatedSender } from "./outbound.ts";

export {
  lookupIp,
  lookupBatch,
  refusingSender,
  IP_API_PRO_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "./outbound.ts";

/** Why every credential-handling entry point refuses. */
export const RETIRED_MESSAGE =
  "IP-API Pro key handling is retired until the platform's credential service is available. An extension may not hold a vendor API key, so the key is bound and attached by the platform, which does not offer authenticated send to extensions yet (ruling 2026-10-10).";

/** Retired: refuses. See RETIRED_MESSAGE. */
export async function install(..._args: unknown[]): Promise<never> {
  throw new IpApiExtensionError(IP_API_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired: refuses. See RETIRED_MESSAGE. */
export async function configure(..._args: unknown[]): Promise<never> {
  throw new IpApiExtensionError(IP_API_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired: nothing is held, so there is nothing to clear. */
export function uninstall(): void {}

type Host = Pick<ExtensionClient, "bff" | "audit">;
type Body = Record<string, unknown> | null;

type RouteHandler = (req: { body?: unknown }) => Promise<{ status: number; body: unknown }>;

/** The routes this package serves. */
export const ROUTE_PATHS = ["/lookup", "/lookup/batch"] as const;

/**
 * Build the route handlers over one client. Nothing is registered and no client is created here, so importing this module has no
 * side effects: `registerHandlers` binds one client (tests inject a fake client and a fake sender) and `registerRoutes` builds a
 * client per request, which is what the sandbox needs (the plugin token rides each frame, so a load-time client goes stale).
 */
export function buildHandlers(
  k9o: Pick<Host, "audit">,
  sender: AuthenticatedSender = refusingSender,
  settings: IpApiSettings = DEFAULT_SETTINGS,
): Record<string, RouteHandler> {
  const routes: Record<string, RouteHandler> = {};
  const route = (path: string, handler: RouteHandler): void => {
    routes[path] = handler;
  };
  // Install settings come from `settings`, never from the request body.
  const auditOn = () => settings.auditApiCallsEnabled;

  route("/lookup", async (req) => {
    const body = req.body as Body;
    const rawIp = typeof body?.["ip"] === "string" ? body["ip"] : "";
    const fields = Array.isArray(body?.["fields"]) ? (body["fields"] as string[]) : undefined;
    const audit = auditOn();

    const ip = validateIp(rawIp);
    if (isPrivateIp(ip)) return { status: 200, body: { status: "private", query: ip } };

    const result = await lookupIp({ ip, fields }, sender);
    if (audit) await k9o.audit.emit("extension.ip-api-geolocation.api.called", { batch: false, total: 1, api_calls: 1, private_ips: 0 });
    return { status: 200, body: result };
  });

  route("/lookup/batch", async (req) => {
    const body = req.body as Body;
    const rawIps = Array.isArray(body?.["ips"]) ? (body["ips"] as string[]) : [];
    const fields = Array.isArray(body?.["fields"]) ? (body["fields"] as string[]) : undefined;
    const audit = auditOn();

    const ips = validateBatch(rawIps);

    // Separate private IPs from IPs needing API calls
    const privateResults: Record<string, unknown>[] = [];
    const toFetch: string[] = [];

    for (const ip of ips) {
      if (isPrivateIp(ip)) {
        privateResults.push({ status: "private", query: ip });
        continue;
      }
      toFetch.push(ip);
    }

    let apiResults: Record<string, unknown>[] = [];
    if (toFetch.length > 0) {
      apiResults = await lookupBatch({ ips: toFetch, fields }, sender);
    }

    if (audit) {
      await k9o.audit.emit("extension.ip-api-geolocation.api.called", {
        batch: true,
        total: ips.length,
        api_calls: toFetch.length,
        private_ips: privateResults.length,
      });
    }

    // Reconstruct in original order
    const resultMap = new Map<string, Record<string, unknown>>();
    for (const r of apiResults) {
      const q = r["query"] as string | undefined;
      if (q) resultMap.set(q, r);
    }

    const ordered = ips.map((ip) => {
      if (isPrivateIp(ip)) return { status: "private", query: ip };
      return resultMap.get(ip) ?? { status: "error", query: ip };
    });

    return { status: 200, body: { results: ordered } };
  });

  return routes;
}

/** Bind one client's routes on its own `bff`. For tests; the sandbox uses `registerRoutes`. */
export function registerHandlers(k9o: Host, sender: AuthenticatedSender = refusingSender, settings: IpApiSettings = DEFAULT_SETTINGS): void {
  for (const [path, handler] of Object.entries(buildHandlers(k9o, sender, settings))) k9o.bff.handle(path, (req) => handler(req) as never);
}

/** Register the routes on a `bff` namespace, building the callback client from each request's dispatch context. */
export function registerRoutes(
  bff: BffNamespace,
  clientFor: (ctx: DispatchContext) => Pick<Host, "audit">,
  senderFor: (ctx: DispatchContext) => AuthenticatedSender = () => refusingSender,
  settings: IpApiSettings = DEFAULT_SETTINGS,
): void {
  for (const path of ROUTE_PATHS) {
    bff.handle(path, (req, ctx) => buildHandlers(clientFor(ctx), senderFor(ctx), settings)[path]!(req) as never);
  }
}
