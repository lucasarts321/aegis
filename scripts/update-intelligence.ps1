# Incremental update of the public Puppet King archive in the .work folder.
# The signed-in player and all live databases stay outside this pipeline.
param(
  [switch]$CachedOnly,
  [switch]$VerifyOnly,
  [string]$Cache="$PSScriptRoot/../.work/puppet-archive",
  [string]$Archive="$PSScriptRoot/../.work/puppet-king"
)
$ErrorActionPreference="Stop"
function Assert-PuppetStep { if ($LASTEXITCODE -ne 0) { throw "Puppet King import step failed with status $LASTEXITCODE" } }
$Cache=[IO.Path]::GetFullPath($Cache)
$Archive=[IO.Path]::GetFullPath($Archive)
$path=Join-Path $Archive "PuppetKing.sqlite3"
$summary=Join-Path $Cache "validated-candidate.json"
Push-Location "$PSScriptRoot/.."
try {
  if (!$CachedOnly) {
    node scripts/puppet-fetch.mjs $Cache --refresh
    Assert-PuppetStep
  }
  node scripts/puppet-compact.mjs $Cache
  Assert-PuppetStep
  node scripts/puppet-import.mjs $Cache $Archive
  Assert-PuppetStep
  node scripts/puppet-book.mjs $path $summary
  Assert-PuppetStep
  # Learned values are written only when they beat popularity on unseen matches.
  node --max-old-space-size=6000 scripts/puppet-learn.mjs $path $summary (Join-Path $Cache "learning.json")
  Assert-PuppetStep
  node tests/puppet-archive.mjs $path $summary
  Assert-PuppetStep
  if ($VerifyOnly) {
    if ((Get-FileHash -LiteralPath "public/intelligence.json").Hash -ne (Get-FileHash -LiteralPath $summary).Hash) {
      throw "The newly generated snapshot differs from the packaged version"
    }
    Write-Output "Snapshot matched byte for byte."
    return
  }
  if ((Get-Item -LiteralPath $summary).Length -gt 48MB) {throw "Snapshot exceeds the desktop size limit"}
  foreach ($folder in @("public")){
    $dest=Join-Path $folder 'intelligence.json'
    Copy-Item -LiteralPath $summary -Destination "$dest.new" -Force
    [System.IO.File]::Move((Resolve-Path -LiteralPath "$dest.new").Path, (Join-Path $PWD $dest), $true)
  }
  Write-Output "Validated and published. The next build will use the updated archive."
} finally {Pop-Location}
