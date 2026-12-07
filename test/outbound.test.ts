import { describe, expect, test } from "bun:test";
import {
  lookupIp,
  lookupBatch,
  refusingSender,
  IP_API_PRO_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "../src/outbound.ts";
import { IP_API_ERROR_CODE } from "../src/errors.ts";

type Call = { role: string; request: SenderRequest };

function fake(reply: Partial<SenderResponse> = {}): { sender: AuthenticatedSender; calls: Call[] } {
  const calls: Call[] = [];
  const sender: AuthenticatedSender = {
    async send(role, request) {
      calls.push({ role, request });
      return { status: 200, headers: {}, body: JSON.stringify({ status: "success" }), ...reply };
    },
  };
  return { sender, calls };
}

function noSecretShape(call: Call): void {
  expect(call.role).toBe(IP_API_PRO_ROLE);
  expect(call.request.url.startsWith("/")).toBe(true);
  expect(call.request.url).not.toMatch(/^[a-z]+:\/\//i);
  expect(call.request.url).not.toMatch(/[?&]key=/);
  expect(call.request.body ?? "").not.toMatch(/"key"/);
  for (const k of Object.keys(call.request.headers ?? {})) {
    expect(k.toLowerCase()).not.toMatch(/authorization|api-key|signature/);
  }
}

describe("request shape (fake sender)", () => {
  test("role is the pinned literal", () => {
    expect(IP_API_PRO_ROLE).toBe("ip-api-pro");
  });

  test("lookupIp: GET /json/<ip>, no query when no fields", async () => {
    const { sender, calls } = fake();
    await lookupIp({ ip: " 8.8.8.8 " }, sender);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.request.method).toBe("GET");
    expect(calls[0]!.request.url).toBe("/json/8.8.8.8");
    expect(calls[0]!.request.body).toBeUndefined();
    noSecretShape(calls[0]!);
  });

  test("lookupIp: fields become the only query parameter", async () => {
    const { sender, calls } = fake();
    await lookupIp({ ip: "1.1.1.1", fields: ["countryCode", "proxy", "bad&key=evil"] }, sender);
    const url = calls[0]!.request.url;
    expect(url.startsWith("/json/1.1.1.1?")).toBe(true);
    const q = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    expect([...q.keys()]).toEqual(["fields"]);
    expect(q.get("fields")).toBe("countryCode,proxy");
    noSecretShape(calls[0]!);
  });

  test("lookupIp: IPv6 is path-encoded", async () => {
    const { sender, calls } = fake();
    await lookupIp({ ip: "2001:db8:0:0:0:0:0:1" }, sender);
    expect(calls[0]!.request.url).toBe("/json/2001%3Adb8%3A0%3A0%3A0%3A0%3A0%3A1");
  });

  test("lookupBatch: POST /batch with JSON array of {query, fields?}", async () => {
    const { sender, calls } = fake({ body: JSON.stringify([{ query: "8.8.8.8" }, { query: "1.1.1.1" }]) });
    const r = await lookupBatch({ ips: ["8.8.8.8", "1.1.1.1"], fields: ["country"] }, sender);
    expect(r).toHaveLength(2);
    const c = calls[0]!;
    expect(c.request.method).toBe("POST");
    expect(c.request.url).toBe("/batch");
    expect(c.request.headers?.["Content-Type"]).toBe("application/json");
    expect(JSON.parse(c.request.body!)).toEqual([
      { query: "8.8.8.8", fields: "country" },
      { query: "1.1.1.1", fields: "country" },
    ]);
    noSecretShape(c);
  });

  test("lookupBatch: no fields key when none", async () => {
    const { sender, calls } = fake({ body: "[]" });
    await lookupBatch({ ips: ["8.8.8.8"] }, sender);
    expect(JSON.parse(calls[0]!.request.body!)).toEqual([{ query: "8.8.8.8" }]);
  });
});

describe("response / error mapping", () => {
  test("returns the parsed single body", async () => {
    const { sender } = fake({ body: JSON.stringify({ status: "success", country: "US" }) });
    expect(await lookupIp({ ip: "8.8.8.8" }, sender)).toEqual({ status: "success", country: "US" });
  });

  test("429 -> RATE_LIMITED, 403 -> KEY_INVALID (single and batch)", async () => {
    const a = fake({ status: 429 });
    await expect(lookupIp({ ip: "8.8.8.8" }, a.sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.RATE_LIMITED });
    await expect(lookupBatch({ ips: ["8.8.8.8"] }, a.sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.RATE_LIMITED });
    const b = fake({ status: 403 });
    await expect(lookupIp({ ip: "8.8.8.8" }, b.sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.KEY_INVALID });
    await expect(lookupBatch({ ips: ["8.8.8.8"] }, b.sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.KEY_INVALID });
  });

  test("non-JSON body -> API_ERROR", async () => {
    const { sender } = fake({ status: 502, body: "<html>" });
    await expect(lookupIp({ ip: "8.8.8.8" }, sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.API_ERROR });
  });

  test("batch body that is not an array -> API_ERROR", async () => {
    const { sender } = fake({ body: JSON.stringify({ status: "fail" }) });
    await expect(lookupBatch({ ips: ["8.8.8.8"] }, sender)).rejects.toMatchObject({ code: IP_API_ERROR_CODE.API_ERROR });
  });
});

describe("validation rejections happen before any send", () => {
  test("invalid IPs and oversize batch", async () => {
    const { sender, calls } = fake();
    await expect(lookupIp({ ip: "8.8.8.8?key=evil" }, sender)).rejects.toMatchObject({
      code: IP_API_ERROR_CODE.INVALID_IP_FORMAT,
    });
    await expect(lookupBatch({ ips: ["8.8.8.8", "nope"] }, sender)).rejects.toMatchObject({
      code: IP_API_ERROR_CODE.INVALID_IP_FORMAT,
    });
    const many = Array.from({ length: 101 }, (_, i) => `1.1.1.${i}`);
    await expect(lookupBatch({ ips: many }, sender)).rejects.toMatchObject({
      code: IP_API_ERROR_CODE.BATCH_SIZE_EXCEEDED,
    });
    expect(calls).toHaveLength(0);
  });
});

describe("refusingSender", () => {
  test("rejects with the typed code and performs no fetch", async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async () => {
      fetched++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    try {
      const want = { code: "IP_API_CREDENTIAL_BROKER_UNAVAILABLE" };
      await expect(refusingSender.send(IP_API_PRO_ROLE, { method: "GET", url: "/json/8.8.8.8" })).rejects.toMatchObject(want);
      await expect(lookupIp({ ip: "8.8.8.8" })).rejects.toMatchObject(want);
      await expect(lookupBatch({ ips: ["8.8.8.8"] })).rejects.toMatchObject(want);
      expect(fetched).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
