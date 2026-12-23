# Common, side-effect-free checks for Windows launcher scripts.
function Assert-PCUpdateEntry([string]$Name) {
    $p = $Name.Replace('\','/')
    if (!$p -or $p.StartsWith('/') -or $p.Contains(':') -or $p.Length -gt 240) { throw "Unsafe archive path: $Name" }
    $parts = $p.Split('/')
    foreach ($part in $parts) {
        if (!$part -or $part -in @('.','..') -or $part -match '[\x00-\x1f<>:"|?*]' -or $part -match '[. ]$' -or
            $part -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)') { throw "Unsafe archive path: $Name" }
        if ($part -match '^(node_modules|target|BUILDS|\.git|\.agents|\.codex|\.env(?:\..*)?|\.npmrc|live-packs|data\.json.*|credentials\.json|secrets\.json)$' -or
            $part -match '\.(?:exe|msi|sig|key|pem|pfx|p12|db|sqlite|log|tmp|bak|dmp)$') { throw "Runtime, generated, or private archive path: $Name" }
    }
    # Allow source payloads only. Public website docs may be updated, but not local reports.
    $rootFiles = @('.gitignore','Cargo.toml','Cargo.lock','build.rs','tauri.conf.json','README.md','RELEASE_NOTES.md','servers.json',
        'start.bat','update-only.bat','update-and-run.bat','build-release.bat','release-github.bat')
    if ($parts.Count -eq 1) {
        if ($p -notin $rootFiles) { throw "Unsupported root archive file: $Name" }
    } elseif ($p -notmatch '^(src/|frontend/(src/|public/|tests/|index\.html$|package(?:-lock)?\.json$|vite\.config\.js$|\.gitignore$)|server/|capabilities/|icons/|assets/|scripts/|promotion/|\.github/workflows/|docs/)') {
        throw "Unsupported source archive path: $Name"
    }
    if ($p -match '^frontend/dist/|^docs/(?:UI-|NATIVE-WINDOWS-|THEME-FUNCTIONAL-|THREE-SCREEN-|FUNCTIONAL-INVENTORY|WORKSPACE-VERIFICATION|PLANET-CRAFT-REDESIGN)') {
        throw "Generated/local archive path: $Name"
    }
    return $p
}
function Get-PCVersion([string]$Root) {
    $cfg = Get-Content -LiteralPath (Join-Path $Root 'tauri.conf.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $cargo = Get-Content -LiteralPath (Join-Path $Root 'Cargo.toml') -Raw -Encoding UTF8
    $lock = Get-Content -LiteralPath (Join-Path $Root 'Cargo.lock') -Raw -Encoding UTF8
    $pattern = '(?m)^version\s*=\s*"([^"]+)"\s*$'
    $cv = [regex]::Match($cargo,$pattern).Groups[1].Value
    $lv = [regex]::Match($lock,'(?m)^name = "mc-launcher"\r?\nversion = "([^"]+)"').Groups[1].Value
    if (!$cfg.version -or $cfg.version -ne $cv -or $cv -ne $lv) {
        throw "Version mismatch: Tauri=$($cfg.version), Cargo=$cv, Cargo.lock=$lv"
    }
    if ($cfg.build.frontendDist -ne 'frontend/dist' -or $cfg.build.beforeDevCommand -ne 'npm run dev' -or $cfg.build.beforeBuildCommand -ne 'npm run build') {
        throw 'Tauri frontend paths/hooks changed: review scripts before use.'
    }
    return [string]$cfg.version
}
function Assert-PCNoReparsePath([string]$Root,[string]$Relative) {
    $current = $Root
    foreach($part in $Relative.Split('/')) {
        $current = Join-Path $current $part
        if ((Test-Path -LiteralPath $current) -and ((Get-Item -LiteralPath $current -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Refusing linked/reparse archive target: $Relative"
        }
    }
    return $current
}
function Test-PCReleaseVersion([string]$Version) {
    return ($Version -cmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?$')
}

function Copy-PCBoundedStream([IO.Stream]$From,[IO.Stream]$To,[long]$Length) {
    $buffer = New-Object byte[] 65536
    $written=0L
    while(($n=$From.Read($buffer,0,$buffer.Length)) -gt 0) {
        $written += $n
        if ($written -gt $Length) { throw 'Archive entry exceeds its declared size.' }
        $To.Write($buffer,0,$n)
    }
    if ($written -ne $Length) { throw 'Archive entry size mismatch.' }
}
function Get-PCBoundedHash([IO.Stream]$From,[long]$Length) {
    $sha=[Security.Cryptography.SHA256]::Create()
    try {
        $buffer=New-Object byte[] 65536
        $total=0L
        while(($n=$From.Read($buffer,0,$buffer.Length)) -gt 0) {
            $total += $n
            if ($total -gt $Length) { throw 'Archive entry exceeds its declared size.' }
            $null=$sha.TransformBlock($buffer,0,$n,$buffer,0)
        }
        if ($total -ne $Length) { throw 'Archive entry size mismatch.' }
        $null=$sha.TransformFinalBlock($buffer,0,0)
        return ([BitConverter]::ToString($sha.Hash).Replace('-',''))
    } finally { $sha.Dispose() }
}
