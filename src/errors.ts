/**
 * IP_API_* extension-typed-binding error codes per spec.
 * Rule 1: extension-emitted errors in the extension's namespace, not the platform's own error namespace.
 * Rule 2: SCREAMING_SNAKE slug prefix (IP_API_*).
 *
 * Platform errors (K9O_UNAUTHORIZED, K9O_FORBIDDEN, K9O_BFF_INTERNAL_ERROR)
 * are substrate-emitted and NOT redeclared here.
 */

export const IP_API_ERROR_CODE = {
  /** IP-API Pro key was rejected (HTTP 403 from ip-api.com). */
  KEY_INVALID: "IP_API_KEY_INVALID",

  /** Free-tier 45 req/min or Pro-tier rate limit exceeded. */
  RATE_LIMITED: "IP_API_RATE_LIMITED",

  /** Malformed IP address string — failed regex validation before API call. */
  INVALID_IP_FORMAT: "IP_API_INVALID_IP_FORMAT",

  /** Batch size exceeds the 100 IP maximum per call. */
  BATCH_SIZE_EXCEEDED: "IP_API_BATCH_SIZE_EXCEEDED",

  /** IP-API answered with a body that is not the expected JSON. */
  API_ERROR: "IP_API_API_ERROR",

  /** The platform's authenticated-send verb is not extension-callable yet; no request was made. */
  CREDENTIAL_BROKER_UNAVAILABLE: "IP_API_CREDENTIAL_BROKER_UNAVAILABLE",
} as const;

export type IpApiErrorCode = (typeof IP_API_ERROR_CODE)[keyof typeof IP_API_ERROR_CODE];

export const IP_API_ERROR_HTTP_STATUS: Record<IpApiErrorCode, number> = {
  IP_API_KEY_INVALID: 401,
  IP_API_RATE_LIMITED: 429,
  IP_API_INVALID_IP_FORMAT: 400,
  IP_API_BATCH_SIZE_EXCEEDED: 400,
  IP_API_API_ERROR: 502,
  IP_API_CREDENTIAL_BROKER_UNAVAILABLE: 503,
};

export class IpApiExtensionError extends Error {
  readonly code: IpApiErrorCode;
  readonly httpStatus: number;
  constructor(code: IpApiErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "IpApiExtensionError";
    this.code = code;
    this.httpStatus = IP_API_ERROR_HTTP_STATUS[code];
  }
}
