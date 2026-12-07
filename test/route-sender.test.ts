import { describe, expect, test } from "bun:test";
import { manifest } from "../manifest.ts";
import { IP_API_PRO_ROLE, lookupBatch, lookupIp } from "../src/outbound.ts";
import { IP_API_ORIGIN, createRouteSender } from "../src/route-sender.ts";
import { IP_API_ERROR_CODE } from "../src/errors.ts";

describe("ip-api route sender", () => {
  const posted: { url: string; headers: Record<string, string>; body: string }[] = [];
  const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    posted.push({ url, headers: init.headers, body: init.body });
    const ok = JSON.stringify({ status: "success", query: "8.8.8.8", country: "US" });
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 200, headers: {}, body: Buffer.from(url.endsWith("/send") && init.body.includes("/batch") ? `[${ok}]` : ok).toString("base64"), bodyEncoding: "base64" } }) };
  };
  const sender = createRouteSender({ baseUrl: "https://gw.example.test", projectSlug: "p", extensionSlug: "ip-api-geolocation", pluginToken: "tok-plugin" }, fetchImpl);

  test("both operations send to the platform's route under ip-api-pro, to pro.ip-api.com, with no key in the url, a header or a body", async () => {
    await lookupIp({ ip: "8.8.8.8" }, sender);
    await lookupBatch({ ips: ["8.8.8.8"] }, sender);
    expect(posted).toHaveLength(2);
    for (const c of posted) {
      expect(c.url).toBe(`https://gw.example.test/@p/extensions/ip-api-geolocation/credentials/${IP_API_PRO_ROLE}/send`);
      expect(Object.keys(c.headers).sort()).toEqual(["authorization", "content-type"]);
      const sent = JSON.parse(c.body) as { url: string; headers?: Record<string, string>; path?: string };
      const u = new URL(sent.url);
      expect(u.origin).toBe(IP_API_ORIGIN);
      expect(u.host).toBe("pro.ip-api.com");
      expect(u.searchParams.has("key")).toBe(false);
      expect(sent.path).toBeUndefined();
      expect(Object.keys(sent.headers ?? {}).map((n) => n.toLowerCase()).filter((n) => n !== "accept" && n !== "content-type")).toEqual([]);
    }
  });

  test("a target naming a host, a scheme or a dot segment is refused before any call", async () => {
    const before = posted.length;
    for (const bad of ["https://evil.test/json/8.8.8.8", "//evil.test/json/8.8.8.8", "/json/../x", "json/8.8.8.8"]) {
      await expect(sender.send(IP_API_PRO_ROLE, { method: "GET", url: bad })).rejects.toMatchObject({ code: IP_API_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE });
    }
    expect(posted).toHaveLength(before);
  });

  test("the manifest pins the same host the sender names", () => {
    expect((manifest as { requires?: { destination_hosts: string[] }[] }).requires![0]!.destination_hosts).toEqual([new URL(IP_API_ORIGIN).host]);
  });
});
