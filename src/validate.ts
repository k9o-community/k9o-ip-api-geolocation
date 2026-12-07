/**
 * Input validation / sanitisation for ip-api-geolocation.
 * Anti-injection: validate all user-provided strings before
 * interpolating into API URLs.
 */

import { IpApiExtensionError, IP_API_ERROR_CODE } from "./errors.ts";

const IPV4_RE =
  /^(25[0-5]|2[0-4]\d|[01]?\d\d?)\.(25[0-5]|2[0-4]\d|[01]?\d\d?)\.(25[0-5]|2[0-4]\d|[01]?\d\d?)\.(25[0-5]|2[0-4]\d|[01]?\d\d?)$/;

const IPV6_RE =
  /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(([0-9a-fA-F]{1,4}:){0,6})?::([0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4}?)$/;

const PRIVATE_RANGES: RegExp[] = [
  /^10\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^127\./,
  /^::1$/,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^169\.254\./, // link-local
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // carrier-grade NAT, 100.64.0.0/10
  /^0\./, // 0.0.0.0/8
  /^fe[89ab][0-9a-f]:/i, // fe80::/10 link-local
  /^::ffff:/i, // IPv4-mapped IPv6: never sent to a third party
  /^::$/,
];

export function validateIp(ip: string): string {
  const trimmed = ip.trim();
  if (!IPV4_RE.test(trimmed) && !IPV6_RE.test(trimmed)) {
    throw new IpApiExtensionError(IP_API_ERROR_CODE.INVALID_IP_FORMAT, "ip is not a valid IPv4 or IPv6 address.");
  }
  return trimmed;
}

export function isPrivateIp(ip: string): boolean {
  return PRIVATE_RANGES.some((re) => re.test(ip));
}

export function validateBatch(ips: string[]): string[] {
  if (ips.length > 100) {
    throw new IpApiExtensionError(
      IP_API_ERROR_CODE.BATCH_SIZE_EXCEEDED,
      `Batch size ${ips.length} exceeds maximum of 100 IPs per call.`,
    );
  }
  return ips.map(validateIp);
}

/** Validate and normalise the optional `fields` param (comma-joined or array). */
export function normaliseFields(fields?: string[]): string | undefined {
  if (!fields || fields.length === 0) return undefined;
  // Allow only known safe field names — alphanumeric identifiers
  const safe = fields.map((f) => f.trim()).filter((f) => /^[a-zA-Z]+$/.test(f));
  return safe.length > 0 ? safe.join(",") : undefined;
}
