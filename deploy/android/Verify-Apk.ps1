param(
  [string]$Apk = "$PSScriptRoot\..\..\build\output\WellDropp-WorkOS-production.apk",
  [string]$Tools = "$env:LOCALAPPDATA\Android\Sdk\build-tools\36.0.0"
)
$ErrorActionPreference = 'Stop'
$expected = '1FE1B22D64437C26BBBD6A5EE570A006832BA34C27EE1553DBFA140EDBA1B63C'
$file = Get-Item -LiteralPath $Apk
$signature = & "$Tools\apksigner.bat" verify --verbose --print-certs $file.FullName
if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed' }
$signers = @($signature | Where-Object { $_ -match '^Signer #\d+ certificate SHA-256 digest:' })
if ($signers.Count -ne 1 -or $signers[0] -ne "Signer #1 certificate SHA-256 digest: $expected") {
  throw 'Unexpected APK signing identity'
}
$badging = & "$Tools\aapt.exe" dump badging $file.FullName
if ($LASTEXITCODE -ne 0) { throw 'APK inspection failed' }
foreach ($permission in 'INTERNET','POST_NOTIFICATIONS') {
  if (!($badging -cmatch "^uses-permission: name='android\.permission\.$permission'$")) {
    throw "Missing or limited $permission permission"
  }
}
if (!($badging -cmatch "^native-code: .*'arm64-v8a'")) { throw 'Missing ARM64 native libraries' }
if ($LASTEXITCODE -ne 0 -or $badging[0] -cnotmatch "^package: name='com\.welldropp\.workos' versionCode='2' versionName='1\.0\.1'" -or
    $badging -match 'application-debuggable|android\.permission\.(SYSTEM_ALERT_WINDOW|RECORD_AUDIO|CAMERA|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE)') {
  throw 'Unexpected package, version or Android permissions'
}
$manifest = & "$Tools\aapt.exe" dump xmltree $file.FullName AndroidManifest.xml
if ($LASTEXITCODE -ne 0) { throw 'Manifest inspection failed' }
foreach ($name in 'usesCleartextTraffic','allowBackup') {
  if (!($manifest -match "android:$name\(.*\)=\(type 0x12\)0x0$")) { throw "Expected disabled $name" }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$origin = node -p "require(process.argv[1]).releaseOrigin" "$PSScriptRoot\..\..\mobile\endpoints.js"
if ($LASTEXITCODE -ne 0 -or !$origin -or $origin -cnotmatch '^https://[a-z0-9.-]+$') { throw 'Invalid release origin' }
$archive = [IO.Compression.ZipFile]::OpenRead($file.FullName)
try {
  $flagged = @($archive.Entries.FullName | Where-Object {
    $_ -match '(^|/)(\.env($|\.)|google-services\.json$|.*\.(p12|pem|jks|keystore|pfx|dpapi)$|.*firebase-adminsdk.*\.json$)'
  })
  # Allow only Expo Updates' public root CA certificate (never private keys).
  foreach ($entryName in $flagged) {
    if ($entryName -ceq 'assets/expo-root.pem') {
      $certReader = [IO.StreamReader]::new($archive.GetEntry($entryName).Open(), [Text.Encoding]::ASCII, $false)
      try { $certText = $certReader.ReadToEnd() } finally { $certReader.Dispose() }
      if ($certText -notmatch '-----BEGIN CERTIFICATE-----' -or $certText -match 'PRIVATE KEY') {
        throw 'Unexpected content in assets/expo-root.pem'
      }
      continue
    }
    throw "Private configuration file in APK: $entryName"
  }
  $bundle = $archive.GetEntry('assets/index.android.bundle')
  if (!$bundle -or $bundle.Length -gt 64MB) { throw 'Missing or oversized Android bundle' }
  $reader = [IO.StreamReader]::new($bundle.Open(), [Text.Encoding]::GetEncoding(28591), $false)
  try { $payload = $reader.ReadToEnd() } finally { $reader.Dispose() }
  & "$PSScriptRoot\Verify-Bundle.ps1" -Payload $payload -Origin $origin
} finally { $archive.Dispose() }
[pscustomobject]@{
  File = $file.FullName
  Bytes = $file.Length
  Package = 'com.welldropp.workos'
  Version = '1.0.1'
  VersionCode = 2
  CertificateSHA256 = $expected
  SHA256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash
}
