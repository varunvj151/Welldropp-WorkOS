param([Parameter(Mandatory)][string]$Payload, [Parameter(Mandatory)][string]$Origin)
# Metro and Hermes both retain ASCII string literals. Do not log matches.
if (!$Payload.Contains($Origin + '/api/v1')) { throw 'Pinned API URL absent from bundled app' }
if ($Payload -match 'mongodb(\+srv)?://|-----BEGIN (RSA |EC |ENCRYPTED )?PRIVATE KEY-----|https?://preview\.invalid|(?:https?|wss?)://(?:localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(?::\d+)?/(?:api/v1|realtime)') {
  throw 'Development endpoint or credential marker in app bundle'
}
