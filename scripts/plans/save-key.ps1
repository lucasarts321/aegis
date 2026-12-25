# Stores an OpenAI API key for the shop plan test. Windows encrypts it for this
# account on this PC, outside the project. The key is never shown or logged.
#   Save:   powershell -ExecutionPolicy Bypass -File scripts\plans\save-key.ps1
#   Remove: add -Remove
param([switch]$Remove)
$folder = Join-Path $env:USERPROFILE '.aegis'
$file = Join-Path $folder 'openai-key.txt'
if ($Remove) {
  if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
  Write-Host 'No OpenAI key is stored for Aegis on this PC.'
  return
}
$secret = Read-Host 'Paste your OpenAI API key and press Enter (it stays hidden)' -AsSecureString
$plain = [Net.NetworkCredential]::new('', $secret).Password.Trim()
if ($plain -notmatch '^sk-[A-Za-z0-9_-]{20,}$') {
  Write-Host 'That does not look like an OpenAI API key. Nothing was saved. Keys start with sk-' -ForegroundColor Yellow
  exit 1
}
if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
ConvertTo-SecureString $plain -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $file -Encoding ascii
$plain = $null
Write-Host 'Saved and encrypted for your Windows account. You can close this window.' -ForegroundColor Green
