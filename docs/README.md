# IP-API Geolocation

IP-API Geolocation serves two routes that look up an IP address, or up to 100 addresses at once, in IP-API. It sends each lookup through the platform's authenticated send under the role `ip-api-pro`: the operator binds the IP-API Pro key to that role, and the extension builds the request, holds no key and stores no result.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

Before you start, you need the extension installed, the Pro key bound to the role `ip-api-pro` and a token the gateway accepts for its routes. There is no SDK method for these routes; call them over HTTP.

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation/lookup" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "ip": "<ip-address>"
}'
```

The longer example is [lookup-ip.sh](snippets/illustrative/lookup-ip.sh).


The first task of the [usage guide](usage-guide.md) sends a lookup for a private address, which the extension answers itself. The second looks up a public address and reads the IP-API body.

## 2. What it does and does not do

IP-API Geolocation:

- Serves `POST /lookup` and `POST /lookup/batch`. Each validates the address, answers a private address itself, and builds a request for IP-API for every other address and hands it to the platform's authenticated send.
- Answers a private, loopback, link-local or unspecified address with `{ "status": "private", "query": "<ip>" }` and status 200, with no send. The ranges are listed in section 7.
- Sends every lookup of a public address to IP-API, on every call. It keeps no result, so a repeat lookup is a new request.
- Accepts an optional `fields` list, keeps the names made only of letters, and passes them to IP-API as the `fields` query parameter.
- Returns the IP-API body unchanged. It does not rename, add or check any field.
- Writes the audit event `extension.ip-api-geolocation.api.called` when `audit_api_calls_enabled` is `true`. The value in force is `false`.

IP-API Geolocation does not:

- Hold an IP-API key, send a key, or put a key in a url, a header or a body. The platform adds the Pro key as the `key` query parameter inside its own boundary, and it sends only to `pro.ip-api.com`, the host the role is bound to.
- Offer a free tier or a per-call tier. It works with an IP-API Pro plan only. The free IP-API endpoint is HTTP only and is not licensed for commercial use.
- Store a result, an address or a count. It declares no schema, no table and no migration, and its manifest has no table permission.
- Read settings from the install or from a request. The defaults in section 4 always apply. An `audit_api_calls_enabled` or `batch_enabled` in a request body, and an `api_key` or a `key`, are ignored and never reach IP-API.
- Switch the batch route off. `batch_enabled` is declared and no code reads it.
- Throttle calls to IP-API's rate limit, retry, or queue.
- Show a Console page. It declares no Console surface.
- Declare a hook, a schedule or a webhook.
- Look up a range other than the private ranges in section 7. A link-local, carrier-grade NAT or unspecified address is answered locally like the others.

### Routes

The routes are served at `<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation<path>`. Every route is a `POST` that takes a JSON body and the header `Authorization: Bearer <operator-token>`. Both are served by the sandbox function `bff`.

| Route | What it does | Result |
|---|---|---|
| `/lookup` | Looks up one address | 200 with the IP-API body, or with `private` for a private address |
| `/lookup/batch` | Looks up up to 100 addresses | 200 with one entry per address, in the order sent |

The full request, response and errors of each route are in the [API reference](api-reference.md).

## 3. Requirements

- A project with the extension installed and consent given for the permission in section 4.
- An IP-API Pro plan, billed by IP-API, and its key bound by the operator to the role `ip-api-pro`.
- A token the gateway accepts for the extension's runtime API in the project.

The extension declares no scope, Vault secret or plan feature of its own. The code does not state which role a route needs; the gateway applies its own rule for the runtime API.

## 4. Install and configure

Permission the install asks you to consent to:

| Permission | Why |
|---|---|
| Authenticated send for the role `ip-api-pro` (`egress.authenticated_send`) | Every lookup of a public address is sent through the platform under this role. |

The manifest declares no other permission: no document, collection or table access.

Requirement the install asks you to bind:

| Role | Issuer | Shape | Destination host |
|---|---|---|---|
| `ip-api-pro` | `ip-api` | `bearer` | `pro.ip-api.com` |

The operator binds the IP-API Pro key to this role. The extension never sees it.

Settings. The manifest declares two feature flags, scope `project`. Nothing in the extension reads either flag, so the default below is the value in force. Setting a flag on the install, or sending a value in a request, changes nothing.

| Name | Type | Default | Effect of the default |
|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | Nothing in the extension reads it, so the default is in force and no `extension.ip-api-geolocation.api.called` event is written. |
| `batch_enabled` | boolean | `true` | Nothing in the extension reads it, so the default applies. `POST /lookup/batch` is always on. |

## 5. Troubleshooting

| You see | Cause | Fix |
|---|---|---|
| `503 IP_API_CREDENTIAL_BROKER_UNAVAILABLE` | The platform's authenticated send did not complete: the platform answered with an error, or its reply could not be read. No IP-API response was received. | Check that the Pro key is bound to the role `ip-api-pro` for the project, then retry. |
| `503 IP_API_CREDENTIAL_BROKER_UNAVAILABLE` from `/lookup/batch` although most addresses are private | One call to IP-API is sent for all the public addresses. When it fails, the whole call fails and returns none of the results. | Fix the cause above and send the batch again. |
| `401 IP_API_KEY_INVALID` | IP-API answered 403: it rejected the Pro key. | Check the key bound to `ip-api-pro` and the state of the Pro plan. |
| `429 IP_API_RATE_LIMITED` | IP-API answered 429. | Wait and retry. |
| `400 IP_API_INVALID_IP_FORMAT` | The address, or one address of a batch, does not match the forms in section 7. A call with no `ip` string fails the same way. | Send a form from section 7. A batch with one bad address returns no results. |
| `400 IP_API_BATCH_SIZE_EXCEEDED` | The `ips` list has more than 100 entries. | Split the list. |
| `{ "status": "private", "query": "<ip>" }` for an address you expected to look up | The address is in a private range in section 7. | The extension never looks it up. Send the client's public address. |
| A body with `"status": "fail"` | IP-API answered with a JSON body whose status is `fail`, and the extension returns the body unchanged with status 200. | Check `status` in the body before you use another field. |
| `status: "error"` in a batch entry | IP-API's batch answer had no entry whose `query` equals that address. | Look the address up on its own. |
| `502 IP_API_API_ERROR` | IP-API answered with a body that is not JSON, or a batch body that is not an array. | Retry. |
| No `api.called` events | The event is off and nothing turns it on. | None. |

## 6. What it stores and where it sends data

It stores nothing. The manifest declares no schema and no table, and no result, address or counter is written anywhere. Every lookup goes to IP-API per call, and a private address is answered by the extension itself.

Where it sends data: the extension makes no network request itself. A lookup goes to the platform's authenticated send as `GET /json/<ip>` with an optional `fields` query, or `POST /batch` with a JSON array of `{ "query": "<ip>", "fields": "<list>" }`, path-relative, under the role `ip-api-pro`. The platform adds the Pro key and sends the request to `pro.ip-api.com`, the host the role is bound to. The request the extension builds holds the address and the letters-only field names, and no key. A private address is never sent.

The audit event the extension can write is listed in the [API reference](api-reference.md#6-events-the-extension-writes).

## 7. Limits

| Limit | Value |
|---|---|
| Batch size | 100 addresses a call; 101 or more returns `400 IP_API_BATCH_SIZE_EXCEEDED` |
| `fields` names | letters only, `a` to `z` and `A` to `Z`; a name with any other character is dropped |
| IPv4 | four decimal parts, each 0 to 255, separated by dots |
| IPv6 | eight groups of 1 to 4 hexadecimal digits separated by colons, or `::` followed by 1 to 7 groups. A form with a group before `::` (such as `2001:db8::1`), or with an embedded IPv4 part, returns `400 IP_API_INVALID_IP_FORMAT` |
| Private ranges answered locally | `10.` prefix, `172.16.` to `172.31.`, `192.168.` prefix, `127.` prefix, `169.254.` prefix (link-local), `100.64.` to `100.127.` (carrier-grade NAT), `0.` prefix (`0.0.0.0/8`), `::1`, `::`, IPv6 text that starts with `fc` or `fd` and two hexadecimal digits and a colon, IPv6 text that starts with `fe8`, `fe9`, `fea` or `feb` and a hexadecimal digit and a colon (`fe80::/10`), and IPv6 text that starts with `::ffff:` (IPv4-mapped) |

The extension sets no rate limit or payload cap of its own. IP-API applies the limits of the plan.

## 8. Placeholders

| Placeholder | Meaning |
|---|---|
| `<gateway-url>` | The base URL of the project's gateway. |
| `<project-slug>` | The project's slug. |
| `<operator-token>` | A token the gateway accepts for the extension's routes, read from the environment (`K9O_OPERATOR_TOKEN`). |
| `<ip-address>` | An IPv4 address, or an IPv6 address in a form section 7 accepts. |
| `<private-ip-address>` | An address in a private range from section 7, such as one that starts with `10.`. |
| `<ip>` | An address in an IP-API request path. |
| `<list>` | The list of addresses in a batch request. |
| `<path>` | A route path from section 2. |

## 9. Where to go next

- [Usage guide](usage-guide.md): look up a private address, a public address and a batch, check the audit event, bind the Pro key, remove the extension, follow the data end to end.
- [API reference](api-reference.md): every route, setting, event and error.
