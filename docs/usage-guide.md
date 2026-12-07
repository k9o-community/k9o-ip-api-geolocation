# IP-API Geolocation usage guide

Tasks in the order you do them. For orientation, see the [README](README.md); for every field and error, see the [API reference](api-reference.md). Placeholders are listed in the README.

For: integrators and operators.

## Contents

1. [Look up a private address](#1-look-up-a-private-address)
2. [Look up a public address](#2-look-up-a-public-address)
3. [Look up a batch](#3-look-up-a-batch)
4. [Check the audit event](#4-check-the-audit-event)
5. [Bind or change the Pro key](#5-bind-or-change-the-pro-key)
6. [Stop it and remove it](#6-stop-it-and-remove-it)
7. [Follow the data end to end](#7-follow-the-data-end-to-end)

## 1. Look up a private address

**Goal**: Send a lookup and read the answer the extension gives for a private address.

**Before you start**: The extension is installed in the project, and you hold a token the gateway accepts for its routes. No snippet belongs to this task: the answer for a private address does not depend on IP-API, so the call in task 2 with a private address in place of `<ip-address>` shows it.

1. Send `POST /lookup` to `<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation/lookup` with the header `Authorization: Bearer <operator-token>` and the body `{ "ip": "<private-ip-address>" }`.
2. Read the answer. The extension returns status 200 and `{ "status": "private", "query": "<private-ip-address>" }`, with no send.

**Check**: The body has `status` equal to `private`.

**When it goes wrong**:

- `400 IP_API_INVALID_IP_FORMAT`: the address is not in a form the README, section 8, accepts.
- No `private` answer for an address you expected to be local: it is outside the ranges in the README, section 8, so the call is sent to IP-API.

**Next**: look up a public address (task 2).

## 2. Look up a public address

**Goal**: Look up one public address and read the IP-API body.

**Before you start**: Task 1 worked, and the operator has bound the IP-API Pro key to the role `ip-api-pro` (task 5).

1. Send the lookup. The extension trims the address and hands `GET /json/<ip>` to the platform's authenticated send, which adds the key and sends it to IP-API. A `fields` list of letters-only names is sent as the `fields` query. Every call is sent to IP-API; nothing is kept between calls.

`snippets/illustrative/lookup-ip.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Look up one IP address. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation/lookup" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "ip": "<ip-address>",
  "fields": [
    "status",
    "query",
    "countryCode"
  ]
}'

# Status 200 and body.status === private: A private or loopback address is answered by the extension. Nothing was looked up.
# Status 200: The body is the IP-API object, unchanged. Read body.status before you read any other field.
# Code IP_API_INVALID_IP_FORMAT: The address is not in a form the extension accepts.
# Code IP_API_RATE_LIMITED: IP-API answered 429. Wait, then retry.
# Code IP_API_RATE_LIMITED: Rate limited by IP-API.
# Code IP_API_KEY_INVALID: IP-API rejected the Pro key bound to the role ip-api-pro.
# Code IP_API_KEY_INVALID: IP-API rejected the Pro key.
# Code IP_API_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. No IP-API response was received.
```

2. Read the body. It is the IP-API body, unchanged. Read `status` before any other field: IP-API sets it to `success` or `fail`, and the extension returns a `fail` body as it returns a success.

**Check**: The call returns 200 and the IP-API body for the address, with the fields you asked for.

**When it goes wrong**:

- `503 IP_API_CREDENTIAL_BROKER_UNAVAILABLE`: the platform's authenticated send did not complete. Check that the Pro key is bound to the role `ip-api-pro`, then retry.
- `401 IP_API_KEY_INVALID`: IP-API rejected the key. Check the key and the Pro plan.
- `429 IP_API_RATE_LIMITED`: wait and retry.
- `400 IP_API_INVALID_IP_FORMAT` for a valid IPv6 address: the extension accepts eight full groups, or `::` followed by groups. An address such as `2001:db8::1` is refused.

**Next**: look up several addresses (task 3).

## 3. Look up a batch

**Goal**: Look up up to 100 addresses in one call and read one result per address.

**Before you start**: Task 2 worked. If the send for the public addresses fails, the whole call fails and returns no results, including for the private addresses.

1. Send the batch. The extension validates all addresses first, so one bad address refuses the call. It then keeps private addresses out of the send, sends one `POST /batch` for the rest, and returns the entries in the order of `ips`. A batch of only private addresses makes no send.

`snippets/illustrative/lookup-batch.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Look up up to 100 IP addresses in one call. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/ip-api-geolocation/api/ip-api-geolocation/lookup/batch" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "ips": [
    "<ip-address>",
    "<private-ip-address>"
  ]
}'

# Status 200: results has one entry per input address, in the order sent.
# Code IP_API_BATCH_SIZE_EXCEEDED: More than 100 addresses. Split the list.
# Code IP_API_INVALID_IP_FORMAT: One address is not in a form the extension accepts. The whole call is refused.
# Code IP_API_RATE_LIMITED: Rate limited by IP-API. Wait, then retry.
# Code IP_API_KEY_INVALID: IP-API rejected the Pro key.
# Code IP_API_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. The whole call fails, including the private addresses.
```

2. Read `results`. An entry with `status` `private` was answered by the extension. An entry with `status` `error` is an address that IP-API's answer did not return.

**Check**: `results` has as many entries as `ips`, in the same order.

**When it goes wrong**:

- `400 IP_API_BATCH_SIZE_EXCEEDED`: more than 100 addresses. Split the list.
- `503 IP_API_CREDENTIAL_BROKER_UNAVAILABLE`: the platform's authenticated send did not complete. Check the key binding and retry.
- An empty `results` list: `ips` was missing, not an array or empty.

**Next**: check the audit event (task 4).

## 4. Check the audit event

**Goal**: Find out whether the extension writes `extension.ip-api-geolocation.api.called`.

**Before you start**: The extension has served a lookup.

1. Look for the event in the project's audit log. The extension writes it only when `audit_api_calls_enabled` is `true`. The value in force is `false`, because nothing in the extension reads the flag. When it is written, the event carries counts only (`batch`, `total`, `api_calls`, `private_ips`) and never an address.

**Check**: No `extension.ip-api-geolocation.api.called` event appears. Its absence is expected.

**When it goes wrong**:

- You expected events: the setting is a declared flag that nothing in the extension reads, so the default applies.

**Next**: the Pro key (task 5).

## 5. Bind or change the Pro key

**Goal**: Learn where the IP-API Pro key lives and what you can change on the install.

**Before you start**: The extension is installed, and you have an IP-API Pro plan.

1. The operator binds the Pro key to the role `ip-api-pro`. The platform adds it to each request as the `key` query parameter and sends only to `pro.ip-api.com`. To change the key, change the binding for that role; the extension needs no change.
2. Do not send a key to the extension. A key in a request body (`api_key` or `key`) is ignored and never reaches IP-API.
3. Do not expect a flag to change behaviour. `audit_api_calls_enabled` and `batch_enabled` take their defaults. The README, section 4, lists each default.

**Check**: A lookup of a public address (task 2) returns the IP-API body.

**When it goes wrong**:

- `503 IP_API_CREDENTIAL_BROKER_UNAVAILABLE` on every public lookup: the platform's authenticated send did not complete. Check the binding for `ip-api-pro`.
- `401 IP_API_KEY_INVALID`: IP-API rejected the key that is bound.
- You sent a flag in a request and nothing changed: the extension reads no setting from a request, by design, so a caller cannot decide the install's configuration.

**Next**: remove the extension (task 6).

## 6. Stop it and remove it

**Goal**: Remove the extension from the project.

**Before you start**: You are an operator of the project.

1. Uninstall the extension from the project. The extension has no uninstall step of its own to run, holds no credential to clear, and stores no data to remove.

**Check**: The extension has no data of its own in the project to remove.

**When it goes wrong**:

- You look for stored lookups to delete: there are none, because the extension declares no table.

**Next**: follow the data end to end (task 7).

## 7. Follow the data end to end

**Goal**: Know what arrives, what is kept, and what leaves.

**Before you start**: None.

1. An address arrives in the body of `POST /lookup` or `POST /lookup/batch`. The extension trims and validates it.
2. A private address is answered in the response. It is not stored and not sent.
3. A public address becomes a path-relative request, `GET /json/<ip>` or `POST /batch`, which the extension hands to the platform's authenticated send under the role `ip-api-pro`. The request holds the address and the letters-only field names, and no key.
4. The platform adds the Pro key as the `key` query parameter and sends the request to `pro.ip-api.com`.
5. The extension returns the JSON body that IP-API answered. It writes nothing: the next lookup of the same address goes to IP-API again.

**Check**: No table, row or file in the project holds an address the extension looked up.

**When it goes wrong**:

- You expect a repeat lookup to be answered without a request to IP-API: the extension keeps no result, so each call is sent.

**Next**: the [API reference](api-reference.md) lists every field and error.
