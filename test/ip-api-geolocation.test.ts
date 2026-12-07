import { describe, expect, test } from "bun:test";
import { validateIp, isPrivateIp, validateBatch, normaliseFields } from "../src/validate.ts";
import { IpApiExtensionError, IP_API_ERROR_CODE } from "../src/errors.ts";

describe("validateIp", () => {
  test("accepts valid IPv4", () => {
    expect(validateIp("8.8.8.8")).toBe("8.8.8.8");
  });

  test("trims surrounding whitespace", () => {
    expect(validateIp("  1.1.1.1  ")).toBe("1.1.1.1");
  });

  test("rejects invalid IP string", () => {
    expect(() => validateIp("not-an-ip")).toThrow(IpApiExtensionError);
    expect(() => validateIp("not-an-ip")).toThrow(/not a valid IPv4 or IPv6 address/);
  });

  test("rejects malformed octet", () => {
    expect(() => validateIp("999.0.0.1")).toThrow(IpApiExtensionError);
  });

  test("rejects injection attempt in IP field", () => {
    expect(() => validateIp("8.8.8.8?fields=country&key=evil")).toThrow(IpApiExtensionError);
  });
});

describe("isPrivateIp", () => {
  test("detects 10.x.x.x range", () => {
    expect(isPrivateIp("10.0.0.1")).toBe(true);
  });

  test("detects 192.168.x.x range", () => {
    expect(isPrivateIp("192.168.1.100")).toBe(true);
  });

  test("detects loopback", () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
  });

  test("does not flag public IPs", () => {
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("1.1.1.1")).toBe(false);
  });
});

describe("validateBatch", () => {
  test("validates all IPs in the batch", () => {
    const ips = ["8.8.8.8", "1.1.1.1"];
    expect(validateBatch(ips)).toEqual(ips);
  });

  test("throws BATCH_SIZE_EXCEEDED for > 100 IPs", () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `1.1.1.${i % 256}`);
    let err: IpApiExtensionError | null = null;
    try {
      validateBatch(tooMany);
    } catch (e) {
      err = e as IpApiExtensionError;
    }
    expect(err).not.toBeNull();
    expect(err?.code).toBe(IP_API_ERROR_CODE.BATCH_SIZE_EXCEEDED);
  });

  test("throws on invalid IP in batch", () => {
    expect(() => validateBatch(["8.8.8.8", "not-an-ip"])).toThrow(IpApiExtensionError);
  });
});

describe("normaliseFields", () => {
  test("returns undefined for empty input", () => {
    expect(normaliseFields([])).toBeUndefined();
    expect(normaliseFields(undefined)).toBeUndefined();
  });

  test("joins valid field names", () => {
    expect(normaliseFields(["countryCode", "proxy"])).toBe("countryCode,proxy");
  });

  test("strips non-alpha characters from field names (injection guard)", () => {
    const result = normaliseFields(["country&key=evil", "city"]);
    expect(result).toBe("city");
  });
});

describe("IpApiExtensionError", () => {
  test("sets code, httpStatus, and name correctly", () => {
    const err = new IpApiExtensionError(IP_API_ERROR_CODE.RATE_LIMITED, "too fast");
    expect(err.code).toBe("IP_API_RATE_LIMITED");
    expect(err.httpStatus).toBe(429);
    expect(err.name).toBe("IpApiExtensionError");
    expect(err.message).toBe("too fast");
  });

  test("preserves cause when provided", () => {
    const cause = new Error("upstream");
    const err = new IpApiExtensionError(IP_API_ERROR_CODE.KEY_INVALID, "bad key", { cause });
    expect(err.cause).toBe(cause);
  });
});
