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
