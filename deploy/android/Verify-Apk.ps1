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
if ($LASTEXITCODE -ne 0 -or $badging[0] -cnotmatch "^package: name='com\.welldropp\.workos' versionCode='2' versionName='1\.0\.1'" -or
    $badging -match 'application-debuggable|android.permission.(SYSTEM_ALERT_WINDOW|RECORD_AUDIO)') {
  throw 'Unexpected package, version or Android permissions'
}
$manifest = & "$Tools\aapt.exe" dump xmltree $file.FullName AndroidManifest.xml
if ($LASTEXITCODE -ne 0) { throw 'Manifest inspection failed' }
foreach ($name in 'usesCleartextTraffic','allowBackup') {
  if (!($manifest -match "android:$name\(.*\)=\(type 0x12\)0x0$")) { throw "Expected disabled $name" }
}
[pscustomobject]@{
  File = $file.FullName
  Bytes = $file.Length
  Package = 'com.welldropp.workos'
  Version = '1.0.1'
  VersionCode = 2
  CertificateSHA256 = $expected
  SHA256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash
}
