# Aegis does this itself on its first start. This script is for doing it by hand.
# Pass Dota's own folder:  ...\dota 2 beta\game\dota\cfg\gamestate_integration
param([Parameter(Mandatory)][string]$DotaCfg)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'local.midway.aegis'
$null=New-Item -ItemType Directory -Force $dir
$file=Join-Path $DotaCfg 'gamestate_integration_aegis.cfg'
$keyfile=Join-Path $dir 'gsi.key'
if(!(Test-Path -LiteralPath $DotaCfg -PathType Container)){throw 'Check Dota installation path.'}
if(Test-Path -LiteralPath $keyfile){$key=(Get-Content -LiteralPath $keyfile -Raw).Trim()}else{
 if(Test-Path -LiteralPath $file){throw 'Existing configuration without matching key. Keep the original and review.'}
 $key=[guid]::NewGuid().ToString('N')
 [IO.File]::WriteAllText($keyfile,$key)
}
if($key -cnotmatch '^[a-f0-9]{32}$'){throw 'Invalid local key.'}
$cfg=@"
"Aegis local telemetry"
{
    "uri" "http://127.0.0.1:41906/gsi/$key"
    "timeout" "5.0"
    "buffer" "0.2"
    "throttle" "0.5"
    "heartbeat" "10.0"
    "data"
    {
        "provider" "1"
        "map" "1"
        "player" "1"
        "hero" "1"
        "items" "1"
        "abilities" "1"
    }
}
"@
if(Test-Path -LiteralPath $file){
 if([IO.File]::ReadAllText($file).Trim() -ne $cfg.Trim()){throw 'A different Aegis config already exists. Left untouched.'}
}else{[IO.File]::WriteAllText($file,$cfg+[Environment]::NewLine,[Text.Encoding]::ASCII)}
Write-Output "Aegis GSI configuration verified at $file"
