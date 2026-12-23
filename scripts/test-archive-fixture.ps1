# Invokes the real archive function with synthetic ZIPs and an isolated checkout.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'pc-tools.ps1')
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'planet-craft.ps1'),[ref]$tokens,[ref]$errors)
if ($errors) {throw 'Main script parse failed.'}
foreach($fn in @('Invoke-PCArchiveUpdate','Get-PCGitOutput')) {
    $def=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $fn},$true)
    if (!$def) {throw "Missing function $fn"}
    . ([ScriptBlock]::Create($def.Extent.Text))
}
# Only the explicit fixture decisions and launcher-idle check are substituted.
function Assert-PCIdle {}
function Read-Host([string]$Prompt){
    if ($Prompt -like 'Type APPLY to review*'){return 'APPLY'}
    if ($Prompt -like 'Type APPLY * to apply*'){return "APPLY $script:FixtureName"}
    throw "Unexpected prompt: $Prompt"
}
function Assert($Truth,[string]$Label){if (!$Truth){throw "FAIL $Label"};Write-Host "PASS $Label"}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$oldProfile=$env:USERPROFILE
$oldLocation=Get-Location
$base=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$fixture=Join-Path $base ('pc-bat-archive-'+[guid]::NewGuid().ToString('N'))
if(Test-Path -LiteralPath $fixture){throw 'Fixture already exists.'}
$null=[IO.Directory]::CreateDirectory($fixture)
try {
    $Root=Join-Path $fixture 'checkout'
    $env:USERPROFILE=Join-Path $fixture 'profile'
    $downloads=Join-Path $env:USERPROFILE 'Downloads'
    $null=[IO.Directory]::CreateDirectory($Root)
    $null=[IO.Directory]::CreateDirectory($downloads)
    Set-Location -LiteralPath $Root
    function New-FixtureZip([string]$Name,[string]$Entry,[string]$Text){
        $script:FixtureName=$Name
        $file=[IO.File]::Open((Join-Path $downloads $Name),[IO.FileMode]::CreateNew)
        try {
            $archive=New-Object IO.Compression.ZipArchive($file,[IO.Compression.ZipArchiveMode]::Create,$true)
            try {
                $part=$archive.CreateEntry($Entry)
                $stream=$part.Open()
                try {
                    $bytes=[Text.Encoding]::UTF8.GetBytes($Text)
                    $stream.Write($bytes,0,$bytes.Length)
                } finally {$stream.Dispose()}
            } finally {$archive.Dispose()}
        } finally {$file.Dispose()}
        # Ensure deterministic newest entry for the archive selector.
        (Get-Item -LiteralPath (Join-Path $downloads $Name)).LastWriteTimeUtc=[DateTime]::UtcNow
    }
    New-FixtureZip 'mc-launcher-update-v1.zip' 'src/fixture.rs' 'fixture content'
    Invoke-PCArchiveUpdate
    $dest=Join-Path $Root 'src/fixture.rs'
    Assert ((Get-Content -LiteralPath $dest -Raw) -eq 'fixture content') 'real archive apply to new source'
    $marker=Join-Path $Root '.last_update'
    Assert ((Get-Content -LiteralPath $marker -Raw).Length -eq 64) 'actual archive SHA256 marker'
    Invoke-PCArchiveUpdate
    Assert ((Get-Content -LiteralPath $dest -Raw) -eq 'fixture content') 'same archive idempotent'
    Start-Sleep -Milliseconds 100
    New-FixtureZip 'mc-launcher-update-v2.zip' 'src/fixture.rs' 'do not overwrite local source'
    $rejected=$false
    try { Invoke-PCArchiveUpdate } catch { $rejected=$true;Write-Host ('Expected rejection: '+$_.Exception.Message) }
    Assert ($rejected -and (Get-Content -LiteralPath $dest -Raw) -eq 'fixture content') 'existing untracked source never overwritten'
    Start-Sleep -Milliseconds 100
    New-FixtureZip 'mc-launcher-update-v3.zip' '../outside.txt' 'do not escape'
    $rejected=$false
    try { Invoke-PCArchiveUpdate } catch { $rejected=$true;Write-Host ('Expected rejection: '+$_.Exception.Message) }
    Assert ($rejected -and !(Test-Path -LiteralPath (Join-Path $fixture 'outside.txt'))) 'actual ZIP traversal rejected'
} finally {
    $env:USERPROFILE=$oldProfile
    Set-Location -LiteralPath $oldLocation.Path
    $resolved=(Resolve-Path -LiteralPath $fixture).Path
    if ([IO.Path]::GetDirectoryName($resolved).TrimEnd('\') -ne $base.TrimEnd('\') -or
        [IO.Path]::GetFileName($resolved) -notmatch '^pc-bat-archive-[0-9a-f]{32}$') {throw 'Unexpected cleanup target.'}
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
Write-Host 'Archive fixture checks passed. Only freshly created temporary files were used.'
