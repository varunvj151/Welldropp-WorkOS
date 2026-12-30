param([string]$Destination, [switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'WellDropp-WorkOS-signing'
if (!$VerifyOnly) {
  if (!$Destination) { throw 'Provide a destination or use -VerifyOnly' }
  $destinationPath = [IO.Path]::GetFullPath($Destination)
  $checkout = (Resolve-Path "$PSScriptRoot\..\..").Path + '\'
  if (![IO.Path]::IsPathRooted($Destination) -or $destinationPath.StartsWith($checkout,[StringComparison]::OrdinalIgnoreCase) -or
      (Test-Path -LiteralPath $destinationPath) -or !$destinationPath.EndsWith('.p12')) {
    throw 'Choose a new absolute .p12 path on protected offline storage outside Git'
  }
}
try {
  $password = Get-Content -LiteralPath "$root\password.dpapi" | ConvertTo-SecureString
  $env:WORKOS_BACKUP_SOURCE = [Net.NetworkCredential]::new('workos',$password).Password
  java.exe "$PSScriptRoot\VerifyIdentity.java" "$root\workos-release.p12"
  if ($LASTEXITCODE -ne 0) { throw 'Source key verification failed' }
  if ($VerifyOnly) { return }
  # keytool prompts interactively for an independent backup password.
  keytool.exe -importkeystore -srckeystore "$root\workos-release.p12" -srcstoretype PKCS12 -srcstorepass:env WORKOS_BACKUP_SOURCE -srcalias workos-release -destkeystore $destinationPath -deststoretype PKCS12
  if ($LASTEXITCODE -ne 0) { throw 'Key backup failed' }
  Remove-Item Env:WORKOS_BACKUP_SOURCE
  java.exe "$PSScriptRoot\VerifyIdentity.java" $destinationPath
  if ($LASTEXITCODE -ne 0) { throw 'Backup verification failed' }
} finally {
  Remove-Item Env:WORKOS_BACKUP_SOURCE -ErrorAction SilentlyContinue
}
