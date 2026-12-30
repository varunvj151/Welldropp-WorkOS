param([Parameter(Mandatory)][string]$AcceptedRevision)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$identity = Join-Path $env:LOCALAPPDATA 'WellDropp-WorkOS-signing'
Push-Location $root
try {
  $revision = git rev-parse HEAD
  if ($LASTEXITCODE -ne 0 -or $revision -cne $AcceptedRevision) { throw 'Require exact hosted acceptance revision' }
  $changes = git status --porcelain
  if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Clean checkout required' }
  $origin = node -p "require('./mobile/endpoints').releaseOrigin"
  if ($LASTEXITCODE -ne 0 -or !$origin) { throw 'Missing release origin' }
  node -e "require('./mobile/endpoints').validateEndpoints(process.env.EXPO_PUBLIC_API_URL, process.env.EXPO_PUBLIC_SOCKET_URL)"
  if ($LASTEXITCODE -ne 0) { throw 'Release endpoints missing or mismatched' }
  $health = Invoke-RestMethod -Uri "$origin/health" -MaximumRedirection 0 -TimeoutSec 20
  if ($health.service -cne 'WellDropp WorkOS API' -or $health.database -cne 'connected' -or
      $health.storage.provider -cne 's3') { throw 'Unexpected hosted service or storage' }
  foreach ($flag in @($health.success,$health.transactions,$health.fcmConfigured,$health.storage.configured,$health.storage.s3Configured)) {
    if ($flag -isnot [bool] -or !$flag) { throw 'Hosted dependencies not ready' }
  }
  $output = Join-Path $root 'build\output\WellDropp-WorkOS-production.apk'
  if (Test-Path -LiteralPath $output) { throw 'Preserve prior release before building' }
  $env:NODE_ENV = 'production'
  $env:EXPO_NO_DOTENV = '1'
  & "$PSScriptRoot\Backup-Key.ps1" -VerifyOnly | Out-Host
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($output)) | Out-Null
  Set-Location "$root\mobile\android"
  if (!(Select-String -Quiet -LiteralPath 'app\build.gradle' -Pattern 'WORKOS_RELEASE_STORE')) {
    throw 'Regenerate the native project from a clean release checkout'
  }
  $password = Get-Content -LiteralPath "$identity\password.dpapi" | ConvertTo-SecureString
  try {
    $env:WORKOS_RELEASE_STORE = "$identity\workos-release.p12"
    $env:WORKOS_KEY_ALIAS = 'workos-release'
    $env:WORKOS_STORE_PASSWORD = [Net.NetworkCredential]::new('workos',$password).Password
    $env:WORKOS_KEY_PASSWORD = $env:WORKOS_STORE_PASSWORD
    & .\gradlew.bat --no-daemon --no-configuration-cache :app:lintRelease :app:assembleRelease
    if ($LASTEXITCODE -ne 0) { throw 'Release build or lint failed' }
  } finally {
    Remove-Item Env:WORKOS_RELEASE_STORE,Env:WORKOS_KEY_ALIAS,Env:WORKOS_STORE_PASSWORD,Env:WORKOS_KEY_PASSWORD -ErrorAction SilentlyContinue
  }
  $apk = (Resolve-Path 'app\build\outputs\apk\release\app-release.apk').Path
  $info = & "$PSScriptRoot\Verify-Apk.ps1" -Apk $apk
  [IO.File]::Copy($apk,$output,$false)
  if ((Get-FileHash -LiteralPath $output).Hash -ne $info.SHA256) { throw 'Release copy verification failed' }
  $info.File = $output
  $info | Add-Member -NotePropertyMembers @{Revision=$revision;Origin=$origin;BuiltUtc=[DateTime]::UtcNow.ToString('o')}
  $info | ConvertTo-Json | Set-Content -LiteralPath "$output.json" -Encoding UTF8
  "$($info.SHA256)  WellDropp-WorkOS-production.apk" | Set-Content -LiteralPath "$output.sha256" -Encoding ASCII
  $info
} finally {
  Pop-Location
}
