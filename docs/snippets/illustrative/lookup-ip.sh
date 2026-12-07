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
