import { describe, expect, test } from "bun:test";
import { manifest } from "../manifest.ts";

describe("ip-api-geolocation permissions", () => {
  test("no permission has the qualifier `*` (a grant the code does not use is cut)", () => {
    const wildcard = manifest.permissions.filter((p) => p.qualifier === "*" || (Array.isArray(p.qualifier) && p.qualifier.includes("*")));
    expect(wildcard).toEqual([]);
  });
});

describe("ip-api-geolocation tables grants", () => {
  test("no tables grant of any action: the package persists nothing", () => {
    expect(manifest.permissions.filter((p) => p.domain === "tables")).toEqual([]);
  });
});
