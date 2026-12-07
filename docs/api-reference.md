# IP-API Geolocation API reference

Every function, route, setting, event and error of IP-API Geolocation. For orientation, see the [README](README.md).

URL of every route: `<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation<path>`. Every route is a `POST` that takes a JSON body and `Authorization: Bearer <operator-token>`.

## Contents

1. [Functions](#1-functions)
2. [Routes and webhooks](#2-routes-and-webhooks)
3. [Tables](#3-tables)
4. [Schedules](#4-schedules)
5. [Settings](#5-settings)
6. [Events the extension writes](#6-events-the-extension-writes)
7. [Errors](#7-errors)

## 1. Functions

The extension runs one sandbox function, `bff` (runtime `bun`, tier `sandbox`, entry point `src/background.ts`, runtime tier `wasm`). It serves the two routes below. It has no schedule, no hook and no event subscription, and the extension declares no webhook.

Each request builds its own sender for the platform's authenticated send under the role `ip-api-pro`. The role is declared in the manifest as a requirement (issuer `ip-api`, shape `bearer`, destination host `pro.ip-api.com`) with the permission `egress.authenticated_send` for `ip-api-pro`. The operator binds the Pro key to the role, and the platform adds it as the `key` query parameter. The extension never holds it and builds no url, header or body that carries it. A request target that names a host, a scheme or a dot segment is refused before any call.

## 2. Routes and webhooks

The extension has no webhook. Its two routes follow.

### `POST /lookup`

Looks up one IP address: answers a private address itself, and otherwise asks IP-API through the platform's authenticated send.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role. The Pro key must be bound to the role `ip-api-pro`. |
| Idempotent | no result is stored; each call for a public address is a new request to IP-API |
| Limits | no rate limit in the extension; IP-API applies the limits of the plan |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `ip` | string | yes | | Trimmed. IPv4 or IPv6 in the forms in the README, section 8. A missing or non-string value is treated as an empty string and returns `IP_API_INVALID_IP_FORMAT`. |
| `fields` | array of string | no | none | Names made only of letters are kept, joined with commas and sent as the `fields` query. Other names are dropped. When no name is left, no `fields` query is sent. A value that is not an array is ignored. An element that is not a string is not handled by the extension. |

Any other field in the body is ignored, including `audit_api_calls_enabled`, `batch_enabled`, `use_pro_tier`, `api_key` and `key`.

Order of work: validate the address, answer a private address, send, write the audit event when that setting is on.

The request the extension builds for the sender: `GET /json/<ip>` with the address percent-encoded, plus `?fields=<list>` when a list remains, and the header `Accept: application/json`. The platform adds the `key` query parameter and sends it to `pro.ip-api.com`.

**Output**

| Field | Type | Notes |
|---|---|---|
| `status` | string | `private` for a private address. Otherwise the IP-API body is returned unchanged, including its own `status`. |
| `query` | string | For a private address, the trimmed input. |
| (the IP-API fields) | | For a looked-up address, the body IP-API returned, with every field it holds. The extension does not check them. |

Any JSON body IP-API returns with a status other than 429 or 403 is returned as it is, with status 200, including a body whose `status` is `fail`.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `IP_API_INVALID_IP_FORMAT` | 400 | The address does not match the forms in the README, section 8. The message is `ip is not a valid IPv4 or IPv6 address.` and does not repeat the input. | Correct the address. |
| `IP_API_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete: the platform answered with an error, or its reply could not be read. No IP-API response was received. | Check the binding of the role `ip-api-pro`, then retry. |
| `IP_API_RATE_LIMITED` | 429 | IP-API answered 429. | Retry after a pause. |
| `IP_API_KEY_INVALID` | 401 | IP-API answered 403. | Check the key bound to `ip-api-pro` and the Pro plan. |
| `IP_API_API_ERROR` | 502 | IP-API answered with a body that is not JSON. | Retry. |

**Example**: `snippets/illustrative/lookup-ip.sh`

### `POST /lookup/batch`

Looks up up to 100 addresses in one call, sending one `POST /batch` for the addresses that are not private.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role. The Pro key must be bound to the role `ip-api-pro`. |
| Idempotent | no result is stored; each call with a public address is a new request to IP-API |
| Limits | 100 addresses a call |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `ips` | array of string | yes | empty list | Each entry is trimmed and validated. More than 100 entries is refused. A value that is not an array is read as an empty list, and the answer is `{ "results": [] }`. An element that is not a string is not handled by the extension. |
| `fields` | array of string | no | none | As in `/lookup`. Applied to the addresses that are sent. |

Any other field in the body is ignored, including `batch_enabled`.

Order of work: validate the count and every address (one bad address refuses the call), split the list into private and to-send, send once for the to-send list when it is not empty, write the audit event when that setting is on, return the entries in the order of `ips`.

The request the extension builds for the sender: `POST /batch`, headers `Content-Type: application/json` and `Accept: application/json`, body a JSON array with one `{ "query": "<ip>" }` per address to send, and `"fields": "<list>"` in each entry when a list remains.

**Output**

| Field | Type | Notes |
|---|---|---|
| `results` | array of object | One entry per address in `ips`, in the same order. |

Each entry is one of: `{ "status": "private", "query": "<ip>" }` for a private address; the IP-API entry for a looked-up address; or `{ "status": "error", "query": "<ip>" }` when IP-API's answer has no entry with that `query`. The IP-API entry has the fields IP-API returned.

When the send fails, the call fails and returns no `results`, including for the private addresses.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `IP_API_BATCH_SIZE_EXCEEDED` | 400 | `ips` has more than 100 entries. | Split the list. |
| `IP_API_INVALID_IP_FORMAT` | 400 | One entry does not match the forms in the README, section 8. The message is `ip is not a valid IPv4 or IPv6 address.` and does not repeat the input. | Correct the entry. |
| `IP_API_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. No IP-API response was received. | Check the binding of the role `ip-api-pro`, then retry. |
| `IP_API_RATE_LIMITED` | 429 | IP-API answered 429. | Retry after a pause. |
| `IP_API_KEY_INVALID` | 401 | IP-API answered 403. | Check the key bound to `ip-api-pro` and the Pro plan. |
| `IP_API_API_ERROR` | 502 | IP-API answered with a body that is not JSON, or a body that is not an array. | Retry. |

**Example**: `snippets/illustrative/lookup-batch.sh`

## 3. Tables

None. The manifest declares no schema and no table permission, and the extension has no migration. Nothing is stored: every lookup goes to IP-API per call.

## 4. Schedules

None.

## 5. Settings

The manifest declares two feature flags, scope `project`. Nothing in the extension reads either flag, so the defaults below are the values in force, and a value in a request body changes nothing.

| Name | Type | Default | Range | Takes effect | Who changes it |
|---|---|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | `true`, `false` | Nothing in the extension reads it, so the default is in force. | nobody |
| `batch_enabled` | boolean | `true` | `true`, `false` | Nothing in the extension reads it; the default is in force and the batch route is always on. | nobody |

## 6. Events the extension writes

| Event | When | Payload |
|---|---|---|
| `extension.ip-api-geolocation.api.called` | `audit_api_calls_enabled` is `false`, so the event is not written. When it is `true`: `/lookup` writes it after a successful send for a public address, `/lookup/batch` writes it after the batch step. A private address in `/lookup` writes none. | Counts only, never an address. `/lookup`: `{ "batch": false, "total": 1, "api_calls": 1, "private_ips": 0 }`. `/lookup/batch`: `{ "batch": true, "total": integer, "api_calls": integer, "private_ips": integer }` |

## 7. Errors

The extension raises the codes below with the status shown. The platform raises its own errors (for example `K9O_UNAUTHORIZED`, `K9O_FORBIDDEN`, `K9O_BFF_INTERNAL_ERROR`); the extension does not redeclare them.

| Code | Status | Where | Retry can succeed |
|---|---|---|---|
| `IP_API_INVALID_IP_FORMAT` | 400 | both routes: an address in a form the extension does not accept | after correction |
| `IP_API_BATCH_SIZE_EXCEEDED` | 400 | `/lookup/batch`: more than 100 entries | after the list is split |
| `IP_API_KEY_INVALID` | 401 | both routes: IP-API answered 403 | after the key is fixed |
| `IP_API_RATE_LIMITED` | 429 | both routes: IP-API answered 429 | yes |
| `IP_API_API_ERROR` | 502 | both routes: a body that is not JSON; `/lookup/batch`: a body that is not an array | yes |
| `IP_API_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | both routes: the platform's authenticated send did not complete | after the binding or the platform is fixed |

An error carries no `reason` field. The error body shape on the wire is the gateway's; the snippets read `code` and `message` from it.
