/**
 * k9o-ip-api-geolocation — IP intelligence Circuit connector.
 *
 * Stateless outbound lookup: single + batch IP → country/region/city/lat-lng/
 * ISP/AS/mobile/proxy/hosting flags/timezone/currency. Results are not stored: every lookup goes to the
 * vendor per call (an IP-keyed cache has no subject). Composes with Gate jurisdictional policy and the
 * Risk Assessment Agent.
 *
 * This package holds NO vendor credential.
 * Outbound calls (src/outbound.ts) build a canonical request (path +
 * non-secret query only) and hand it to an injected AuthenticatedSender; in the deployed function that is the route sender, which asks
 * the platform to send it with the bound key. Key handling is retired.
 *
 * CONNECTION: one role, `ip-api-pro` (vendor issuer `ip-api`, shape bearer, host pro.ip-api.com). The extension is Pro plan only (PO ruling
 * 2026-11-16, ip-api-geolocation spec v1.2): the free endpoint is HTTP only and not licensed for commercial use
 * (https://ip-api.com/docs/api:json), so there is no free route and no per-call or per-install tier. ip-api's members FAQ says every
 * request needs the key as a GET parameter `key=<Pro key>` (https://members.ip-api.com/faq); the issuer places it there inside the
 * platform's boundary, so this code never holds it and builds no url carrying it. Operations lookupIp (GET /json/<ip>) and lookupBatch
 * (POST /batch) send under that role.
 *
 * No `hooks` declared. The routes are served by the sandbox function `bff` (src/background.ts), named as runtime_api.function.
 *
 * No schema and no tables: nothing is persisted, so there is no personal_data and no tables grant.
 */

import type { Manifest, Permission, FeatureFlagDeclaration } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

// `secrets` resource is not yet in the plugin-sdk Permission union — forward ref.
type SecretsPermission = {
  readonly resource: "secrets";
  readonly action: "read";
  readonly qualifier: string;
};

type ExtendedPermission = Permission | SecretsPermission;

type IpApiManifest = Omit<Manifest, "permissions"> & {
  readonly permissions: readonly ExtendedPermission[];
  readonly feature_flags?: readonly FeatureFlagDeclaration[];
};

export const manifest: IpApiManifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "ip-api-geolocation",
  name: "IP-API Geolocation",
  version: "1.2.2",

  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },

  description:
    "IP-API geolocation: resolve IP addresses to country, city, ISP, and proxy/hosting risk flags — requires your own ip-api.com Pro plan, billed by the vendor.",

  permissions: [{ domain: "egress", action: "authenticated_send", qualifier: ["ip-api-pro"] }],

  requires: [
    { role: "ip-api-pro", issuer: "ip-api", shape: "bearer", destination_hosts: ["pro.ip-api.com"] },
  ],

  surfaces: {
    console: null,
    runtime_api: { function: "bff" },
    background_logic: {
      runtime_tier: "wasm",
      functions: [
        {
          name: "bff",
          runtime: "bun",
          tier: "sandbox",
          entry_point: "src/background.ts",
          description: "Serves the IP lookup routes.",
        },
      ],
    },
  },

  feature_flags: [
    {
      key: "audit_api_calls_enabled",
      default: false,
      description: "Emit `extension.ip-api-geolocation.api.called` audit events per outbound call, carrying counts only. Nothing in the extension reads this flag.",
      scope: "project",
    },
    {
      key: "batch_enabled",
      default: true,
      description: "Enable batch lookup endpoint (up to 100 IPs per call). Nothing in the extension reads this flag: the batch route is always on.",
      scope: "project",
    },
  ] satisfies readonly FeatureFlagDeclaration[],

  attribution: {
    built_by: "kilimanjaro",
    function_category: "data-enrichment",
  },

};
