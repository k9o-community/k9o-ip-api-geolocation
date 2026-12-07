import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import * as main from "../src/main.ts";
import { install, configure, uninstall, registerHandlers, buildHandlers, RETIRED_MESSAGE } from "../src/main.ts";
import { DEFAULT_SETTINGS, type IpApiSettings } from "../src/settings.ts";
import { IP_API_ERROR_CODE } from "../src/errors.ts";
import { isPrivateIp, validateIp } from "../src/validate.ts";
import type { AuthenticatedSender, SenderRequest } from "../src/outbound.ts";

type Handler = (req: { body: unknown }) => Promise<{ status?: number; body: unknown }>;

function harness(respond: (r: SenderRequest) => { status?: number; body: unknown }, settings?: IpApiSettings) {
  const handlers = new Map<string, Handler>();
  const audits: { name: string; payload: unknown }[] = [];
  const sent: SenderRequest[] = [];
  const k9o = {
    bff: { handle: (p: string, h: Handler) => void handlers.set(p, h) },
    audit: { emit: async (name: string, payload: unknown) => void audits.push({ name, payload }) },
  };
  const sender: AuthenticatedSender = {
    async send(_role, request) {
      sent.push(request);
      const r = respond(request);
      return { status: r.status ?? 200, headers: {}, body: JSON.stringify(r.body) };
    },
  };
  registerHandlers(k9o as never, sender, settings);
  const call = (path: string, body: unknown) => handlers.get(path)!({ body });
  return { handlers, call, sent, audits };
}

const single = (r: SenderRequest) => ({ body: { status: "success", query: r.url.slice("/json/".length).split("?")[0] } });
const batch = (r: SenderRequest) => ({
  body: (JSON.parse(r.body!) as { query: string }[]).map((x) => ({ status: "success", query: x.query })),
});

describe("ip-api-geolocation manifest", () => {
  test("slug", () => {
    expect(manifest.slug).toBe("ip-api-geolocation");
  });

  test("declares no hooks and no webhookIngress", () => {
    expect((manifest as Record<string, unknown>)["hooks"]).toBeUndefined();
    expect((manifest as Record<string, unknown>)["webhookIngress"]).toBeUndefined();
  });

  test("declares the one vendor role on issuer ip-api and the authenticated_send grant for it", () => {
    expect((manifest as Record<string, unknown>)["requires"]).toEqual([
      { role: "ip-api-pro", issuer: "ip-api", shape: "bearer", destination_hosts: ["pro.ip-api.com"] },
    ]);
    expect(manifest.permissions).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["ip-api-pro"] }]);
    const text = readFileSync(join(import.meta.dir, "..", "manifest.ts"), "utf8");
    expect(text).not.toContain("PENDING platform support");
  });
});

describe("retired entry points", () => {
  test("install and configure refuse with the typed code whatever they are given", async () => {
    for (const fn of [install, configure]) {
      for (const args of [[], [{ use_pro_tier: true, api_key: "FAKE_PRO_KEY" }], [{}, {}]]) {
        let err: unknown;
        try {
          await fn(...args);
        } catch (e) {
          err = e;
        }
        expect((err as { code?: string }).code).toBe(IP_API_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE);
        expect((err as Error).message).toBe(RETIRED_MESSAGE);
      }
    }
  });

  test("uninstall is a harmless no-op", () => {
    expect(uninstall()).toBeUndefined();
  });

  test("main.ts re-exports the seam and the operations", () => {
    for (const k of ["lookupIp", "lookupBatch", "refusingSender", "IP_API_PRO_ROLE"]) {
      expect((main as Record<string, unknown>)[k]).toBeDefined();
    }
  });

  test("only /lookup and /lookup/batch handlers are registered", () => {
    const h = harness(single);
    expect([...h.handlers.keys()].sort()).toEqual(["/lookup", "/lookup/batch"]);
  });
});

describe("BFF handlers (fake client + fake sender)", () => {
  test("lookup: private IP answers locally without a send", async () => {
    const h = harness(single);
    const r = await h.call("/lookup", { ip: "10.0.0.5" });
    expect(r.body).toEqual({ status: "private", query: "10.0.0.5" });
    expect(h.sent).toHaveLength(0);
  });

  test("lookup: sends once per call and stores nothing; a repeat goes to the vendor again", async () => {
    const h = harness(single);
    const r = await h.call("/lookup", { ip: "8.8.8.8" });
    expect(r.body).toEqual({ status: "success", query: "8.8.8.8" });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.url).toBe("/json/8.8.8.8");
    await h.call("/lookup", { ip: "8.8.8.8" });
    expect(h.sent).toHaveLength(2);
  });

  test("lookup: audit only when enabled", async () => {
    const h = harness(single);
    await h.call("/lookup", { ip: "8.8.8.8" });
    expect(h.audits).toHaveLength(0);
    const on = harness(single, { ...DEFAULT_SETTINGS, auditApiCallsEnabled: true });
    await on.call("/lookup", { ip: "1.1.1.1" });
    h.audits.push(...on.audits);
    expect(h.audits).toEqual([
      { name: "extension.ip-api-geolocation.api.called", payload: { batch: false, total: 1, api_calls: 1, private_ips: 0 } },
    ]);
  });

  test("use_pro_tier and api_key in the body are accepted but never reach the request", async () => {
    const h = harness((r) => (r.method === "POST" ? batch(r) : single(r)));
    await h.call("/lookup", { ip: "8.8.8.8", use_pro_tier: true, api_key: "FAKE_PRO_KEY", key: "FAKE_PRO_KEY" });
    await h.call("/lookup/batch", { ips: ["8.8.8.8"], use_pro_tier: true, api_key: "FAKE_PRO_KEY" });
    for (const r of h.sent) expect(JSON.stringify(r)).not.toContain("FAKE_PRO_KEY");
  });

  test("batch: private IPs skipped, order preserved, one POST for the rest", async () => {
    const h = harness(batch);
    const r = await h.call("/lookup/batch", { ips: ["8.8.8.8", "192.168.1.1", "1.1.1.1"] });
    expect(h.sent).toHaveLength(1);
    expect(JSON.parse(h.sent[0]!.body!)).toEqual([{ query: "8.8.8.8" }, { query: "1.1.1.1" }]);
    expect(r.body).toEqual({
      results: [
        { status: "success", query: "8.8.8.8" },
        { status: "private", query: "192.168.1.1" },
        { status: "success", query: "1.1.1.1" },
      ],
    });
  });

  test("batch: all private -> no send", async () => {
    const h = harness(batch);
    await h.call("/lookup/batch", { ips: ["10.0.0.1", "127.0.0.1"] });
    expect(h.sent).toHaveLength(0);
  });

  test("batch: IP missing from the vendor response is reported as error", async () => {
    const h = harness(() => ({ body: [{ status: "success", query: "8.8.8.8" }] }));
    const r = await h.call("/lookup/batch", { ips: ["8.8.8.8", "1.1.1.1"] });
    expect(r.body).toEqual({
      results: [
        { status: "success", query: "8.8.8.8" },
        { status: "error", query: "1.1.1.1" },
      ],
    });
  });

  test("batch: audit counters", async () => {
    const h = harness(batch, { ...DEFAULT_SETTINGS, auditApiCallsEnabled: true });
    await h.call("/lookup/batch", { ips: ["8.8.8.8", "10.0.0.1"] });
    expect(h.audits[0]!.payload).toEqual({ batch: true, total: 2, api_calls: 1, private_ips: 1 });
  });

  test("upstream rate limit propagates typed", async () => {
    const h = harness(() => ({ status: 429, body: {} }));
    await expect(h.call("/lookup", { ip: "8.8.8.8" })).rejects.toMatchObject({ code: IP_API_ERROR_CODE.RATE_LIMITED });
  });
});

describe("no vendor-credential custody in src", () => {
  const srcDir = join(import.meta.dir, "..", "src");
  const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));

  test("src has files to check", () => {
    expect(files).toContain("outbound.ts");
    expect(files).not.toContain("auth.ts");
  });

  test("no src file mentions kibo, client_secret, refresh_token, Authorization or process.env", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      // route-sender.ts sends the plugin token to the platform's own route as `authorization`; nothing else may name it.
      const needles = f === "route-sender.ts" ? [/kibo/i, /client_secret/i, /refresh_token/i, /process\.env/] : [/kibo/i, /client_secret/i, /refresh_token/i, /authorization/i, /process\.env/];
      for (const needle of needles) {
        if (needle.test(text)) offenders.push(`${f}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("no src code names a host or builds a key query parameter", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const code = readFileSync(join(srcDir, f), "utf8").replace(/"http:\/\/127\.0\.0\.1:0"/g, "")
        // route-sender.ts names exactly the one origin the `ip-api` issuer pins.
        .replace(f === "route-sender.ts" ? /"https:\/\/pro\.ip-api\.com"/g : /$^/, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      if (/https?:\/\//.test(code)) offenders.push(`${f}: url`);
      if (/set\(\s*["']key["']/.test(code)) offenders.push(`${f}: key param`);
    }
    expect(offenders).toEqual([]);
  });

  test("outbound.ts does not import the extension client or call fetch", () => {
    const text = readFileSync(join(srcDir, "outbound.ts"), "utf8");
    expect(text).not.toContain("@k9o/extension-runtime");
    expect(/\bfetch\s*\(/.test(text)).toBe(false);
  });
});

describe("no module-load client, and per-request wiring", () => {
  test("main.ts never builds a client at import (it needs no K9O_PLUGIN_TOKEN)", () => {
    const src = readFileSync(join(import.meta.dir, "..", "src", "main.ts"), "utf8");
    expect(src).not.toMatch(/createExtensionClient\s*\(/);
  });

  test("registerRoutes registers every route and builds a client from each request's dispatch context", async () => {
    const registered = new Map<string, (req: { body?: unknown }, ctx: { client: { tag: string } }) => Promise<unknown>>();
    const bff = { handle: (p: string, h: never) => void registered.set(p, h) };
    const built: string[] = [];
    main.registerRoutes(bff as never, (ctx) => {
      built.push((ctx as unknown as { client: { tag: string } }).client.tag);
      return { audit: { emit: async () => {} }, workflow: { trigger: async () => {} } } as never;
    });
    expect([...registered.keys()]).toEqual([...main.ROUTE_PATHS]);
    for (const tag of ["frame-1", "frame-2"]) {
      for (const h of registered.values()) await h({ body: {} }, { client: { tag } }).catch(() => undefined);
    }
    expect(built).toContain("frame-1");
    expect(built).toContain("frame-2");
  });

  test("the manifest names the host function and grants no tables permission", () => {
    const m = manifest as unknown as Record<string, any>;
    expect(m.surfaces.runtime_api.function).toBe("bff");
    expect(m.surfaces.background_logic.functions.map((f: { name: string; tier: string }) => [f.name, f.tier])).toEqual([["bff", "sandbox"]]);
    expect(m.permissions.some((p: { domain: string }) => p.domain === "tables")).toBe(false);
  });
});

describe("install settings are never read from the request body", () => {
  test("effective defaults equal the spec defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      auditApiCallsEnabled: false, // audit_api_calls_enabled
      batchEnabled: true, // batch_enabled
    });
  });

  test("cache_enabled in the body changes nothing: there is no cache, every call is sent", async () => {
    const h = harness((r) => (r.method === "POST" ? batch(r) : single(r)));
    await h.call("/lookup", { ip: "8.8.8.8", cache_enabled: true });
    await h.call("/lookup", { ip: "8.8.8.8", cache_enabled: true });
    expect(h.sent).toHaveLength(2);
  });

  test("audit_api_calls_enabled=true in the body changes nothing (no audit emitted)", async () => {
    const h = harness((r) => (r.method === "POST" ? batch(r) : single(r)));
    await h.call("/lookup", { ip: "8.8.8.8", audit_api_calls_enabled: true });
    await h.call("/lookup/batch", { ips: ["1.1.1.1"], audit_api_calls_enabled: true });
    expect(h.audits).toHaveLength(0);
  });

  test("batch_enabled=false in the body changes nothing (batch route still serves)", async () => {
    const h = harness(batch);
    const r = await h.call("/lookup/batch", { ips: ["8.8.8.8"], batch_enabled: false });
    expect(r.body).toEqual({ results: [{ status: "success", query: "8.8.8.8" }] });
  });

  test("src reads no setting key from the body", () => {
    const text = readFileSync(join(import.meta.dir, "..", "src", "main.ts"), "utf8");
    for (const k of ["cache_enabled", "cache_ttl_hours", "audit_api_calls_enabled", "batch_enabled", "use_pro_tier"]) {
      expect(text).not.toContain(`"${k}"`);
    }
  });
});

describe("Pro plan only (plan restriction)", () => {
  test("no use_pro_tier flag, no free-tier wording in the listing, and the key is a requirement of the description", () => {
    expect(manifest.feature_flags?.some((f: { key: string }) => f.key === "use_pro_tier") ?? false).toBe(false);
    const text = JSON.stringify(manifest);
    expect(text).not.toMatch(/free tier included|no API key to start|zero configuration on the free tier/i);
    expect(text).toContain("Pro plan");
  });
});


describe("no address in an error or an audit event; reserved ranges stay local", () => {
  test("an invalid address leaves the input out of the error", () => {
    let msg = "";
    try { validateIp("999.1.1.1secret"); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("ip is not a valid");
    expect(msg).not.toContain("999");
  });

  test.each(["169.254.1.1", "100.64.0.1", "100.127.255.254", "0.1.2.3", "fe80::1", "febf::1", "::ffff:a00:1", "fd12::1"])("%s is private", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });

  test.each(["8.8.8.8", "100.63.0.1", "100.128.0.1", "2001:4860:4860::8888"])("%s is public", (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });

  test("the single-lookup audit event carries counts, never the address", async () => {
    const emitted: unknown[] = [];
    const handlers = buildHandlers(
      { audit: { emit: async (_n: string, p: unknown) => void emitted.push(p) } } as never,
      { async send() { return { status: 200, headers: {}, body: JSON.stringify({ status: "success", query: "8.8.8.8" }) }; } },
      { auditApiCallsEnabled: true, batchEnabled: true },
    );
    await handlers["/lookup"]!({ body: { ip: "8.8.8.8" } });
    expect(JSON.stringify(emitted)).not.toContain("8.8.8.8");
    expect(emitted).toEqual([{ batch: false, total: 1, api_calls: 1, private_ips: 0 }]);
  });
});

describe("flag descriptions make no status or platform claim", () => {
  test("no flag description says 'today' or names a missing platform reader", () => {
    for (const f of manifest.feature_flags ?? []) {
      expect(f.description).not.toMatch(/\btoday\b|install-settings reader|not yet|currently/i);
    }
  });
});
