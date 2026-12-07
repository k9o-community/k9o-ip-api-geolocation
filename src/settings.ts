/**
 * Effective install settings for ip-api-geolocation.
 *
 * No handler reads the install's settings, so the spec default applies and no request value is read
 * (settings are never taken from the request body, because a caller would then decide the install's
 * configuration). Handlers take this object through their options so a test can pass a different value.
 *
 * Defaults: the documented feature-flag defaults.
 */
export interface IpApiSettings {
  /** audit_api_calls_enabled, spec default false. */
  readonly auditApiCallsEnabled: boolean;
  /** batch_enabled, spec default true. Not read by a handler (the batch route has no disabled path). */
  readonly batchEnabled: boolean;
}

export const DEFAULT_SETTINGS: IpApiSettings = Object.freeze({
  auditApiCallsEnabled: false,
  batchEnabled: true,
});
