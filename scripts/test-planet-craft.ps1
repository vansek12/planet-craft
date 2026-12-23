$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'pc-tools.ps1')
function Assert($Truth,[string]$Label){if (!$Truth){throw "FAIL $Label"};Write-Host "PASS $Label"}
function Reject([scriptblock]$Operation,[string]$Label){$failed=$false;try {& $Operation | Out-Null} catch {$failed=$true};Assert $failed $Label}
Assert ((Assert-PCUpdateEntry 'frontend/src/DynamicHalftone.vue') -eq 'frontend/src/DynamicHalftone.vue') 'new UI source accepted'
Assert ((Assert-PCUpdateEntry 'src\window_material.rs') -eq 'src/window_material.rs') 'Windows archive paths normalized'
foreach($p in @('../outside','src/../Cargo.toml','C:\x','/src/x','src/NUL.txt','src/a.','frontend/node_modules/x.js','server/data.json','server/.env','src/mc.exe','.git/config','docs/UI-ACCEPTANCE.md')){
    Reject { Assert-PCUpdateEntry $p } "unsafe path rejected: $p"
}
Assert (Test-PCReleaseVersion '0.5.5') 'normal release version'
Assert (Test-PCReleaseVersion '0.5.5-rc.1') 'prerelease version'
foreach($v in @('01.2.3','1.2','1.2.3-01','1.2.3-','1.2.3;git push','1.2.3 foo')){
    Assert (!(Test-PCReleaseVersion $v)) "invalid version rejected: $v"
}
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Assert ((Get-PCVersion $root) -ne '') 'actual Tauri/Cargo/lock version agreement'
$bytes=[Text.Encoding]::UTF8.GetBytes('isolated update fixture')
$stream=New-Object IO.MemoryStream(,$bytes)
$dest=New-Object IO.MemoryStream
try {
    Copy-PCBoundedStream $stream $dest $bytes.Length
    Assert ($dest.Length -eq $bytes.Length) 'bounded archive copy'
    $stream.Position=0
    $digest=Get-PCBoundedHash $stream $bytes.Length
    $stream.Position=0
    Assert ($digest -eq (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash) 'bounded hash matches exact content'
    $stream.Position=0
    Reject { Get-PCBoundedHash $stream ($bytes.Length-1) } 'oversize archive payload rejected'
    $stream.Position=0
    Reject { Copy-PCBoundedStream $stream $dest ($bytes.Length+1) } 'truncated archive payload rejected'
} finally {$stream.Dispose();$dest.Dispose()}
Write-Host 'All script contract tests passed. No checkout or public service mutation.'
