# Tests everything and builds the installer. See CONTRIBUTING.md.
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
function Invoke-Step([string]$Name,[scriptblock]$Step){
  Write-Output "== $Name"
  & $Step
  if ($LASTEXITCODE -ne 0) { throw "$Name failed with $LASTEXITCODE" }
}
Invoke-Step 'Pictures for tests' { node scripts/placeholders.mjs }
Invoke-Step 'Phone symbols' { node scripts/phone-icons.mjs }
Invoke-Step 'Unit tests' { npm test }
Invoke-Step 'Augment targets' { node tests/target-catalog.mjs }
Invoke-Step 'Page' { npm run build }
Invoke-Step 'Rust tests, pictures' { cargo test --release --manifest-path src-tauri/art/Cargo.toml }
Invoke-Step 'Rust tests, app' { cargo test --release --manifest-path src-tauri/Cargo.toml }
Invoke-Step 'Text reading samples' { node scripts/vision-fixtures.mjs }
Invoke-Step 'Text reading' { cargo test --release --manifest-path src-tauri/Cargo.toml local_ocr -- --ignored }
Invoke-Step 'Browser tests' { npm run test:ui }
Invoke-Step 'Installer' { node scripts/installer.mjs }
'Tested and built. The setup file is in release/installers.'
