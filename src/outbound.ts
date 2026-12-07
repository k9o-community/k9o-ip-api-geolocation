/**
 * k9o-ip-api-geolocation — outbound IP-API operations behind the credential
 * seam.
 *
 * No code in this file reads, stores, decrypts or forwards a vendor
 * credential, and none puts one in a URL. Every request is handed to an
 * injected `AuthenticatedSender`, which mirrors the platform oracle verb
 * `authenticated_send(role, request)`: the extension builds the canonical
 * request (method, path-relative url with NON-SECRET query only, non-secret
 * headers); the platform attaches the credential inside its own boundary,
 * sends it to the destination the install binds (never one the extension
 * names) and returns only the downstream response.
 *
 * The extension is Pro plan only (host pro.ip-api.com); there is no free route and no per-call tier in the request. In the deployed
 * function the sender is the route sender (route-sender.ts): the operator binds the Pro key to the role `ip-api-pro` and the platform
 * adds it as the `key` query parameter, so no url built here carries it. `refusingSender` refuses every call with
 * IP_API_CREDENTIAL_BROKER_UNAVAILABLE and performs no network I/O; it is the default where no sender is injected.
 *
 * Operations:
 *   lookupIp     GET  /json/<ip>[?fields=]
 *   lookupBatch  POST /batch      (JSON array body, up to 100 IPs)
 */

import { IpApiExtensionError, IP_API_ERROR_CODE } from "./errors.ts";
import { validateIp, validateBatch, normaliseFields } from "./validate.ts";

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

/** Credential role name the install descriptor binds for IP-API calls. */
export const IP_API_PRO_ROLE = "ip-api-pro";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target including the non-secret query (e.g.
   * `/json/8.8.8.8?fields=country`). The destination host is bound by the
   * install; a sender must ignore any host. The Pro key is NOT part of this
   * url: the platform adds it as the `key` query parameter.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}

/** Production default: refuses until the platform verb exists. */
export const refusingSender: AuthenticatedSender = {
  async send(): Promise<SenderResponse> {
    throw new IpApiExtensionError(
      IP_API_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE,
      "IP-API calls require the platform's authenticated-send verb, which is not available yet. " +
        "No request was made.",
    );
  },
};

// ---------------------------------------------------------------------------
// Request + response mapping
// ---------------------------------------------------------------------------

async function send(sender: AuthenticatedSender, request: SenderRequest): Promise<unknown> {
  const res = await sender.send(IP_API_PRO_ROLE, request);
  if (res.status === 429) {
    throw new IpApiExtensionError(IP_API_ERROR_CODE.RATE_LIMITED, "IP-API rate limit exceeded.");
  }
  if (res.status === 403) {
    throw new IpApiExtensionError(IP_API_ERROR_CODE.KEY_INVALID, "IP-API Pro key rejected.");
  }
  try {
    return JSON.parse(res.body) as unknown;
  } catch {
    throw new IpApiExtensionError(
      IP_API_ERROR_CODE.API_ERROR,
      `IP-API returned a non-JSON response (${res.status}) at ${request.method} ${request.url.split("?")[0]}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/** Single-IP lookup. `fields` are normalised (alphabetic names only). */
export async function lookupIp(
  opts: { ip: string; fields?: string[] | undefined },
  sender: AuthenticatedSender = refusingSender,
): Promise<Record<string, unknown>> {
  const ip = validateIp(opts.ip);
  const fields = normaliseFields(opts.fields);
  const query = new URLSearchParams();
  if (fields) query.set("fields", fields);
  const qs = query.toString();
  const url = `/json/${encodeURIComponent(ip)}${qs ? `?${qs}` : ""}`;
  const body = await send(sender, { method: "GET", url, headers: { Accept: "application/json" } });
  return body as Record<string, unknown>;
}

/** Batch lookup of up to 100 IPs in one POST. */
export async function lookupBatch(
  opts: { ips: string[]; fields?: string[] | undefined },
  sender: AuthenticatedSender = refusingSender,
): Promise<Record<string, unknown>[]> {
  const ips = validateBatch(opts.ips);
  const fields = normaliseFields(opts.fields);
  const payload = ips.map((ip) => ({ query: ip, ...(fields ? { fields } : {}) }));
  const body = await send(sender, {
    method: "POST",
    url: "/batch",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  if (!Array.isArray(body)) {
    throw new IpApiExtensionError(IP_API_ERROR_CODE.API_ERROR, "IP-API batch response was not an array.");
  }
  return body as Record<string, unknown>[];
}
