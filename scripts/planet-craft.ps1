param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('start','update-only','update-and-run','build-release','release-github')][string]$Action,
    [switch]$Check
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
# Both this file and the root .bat launchers can be invoked from any working directory.
$Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'pc-tools.ps1')
Set-Location -LiteralPath $Root
function Invoke-PCCommand([string]$Exe,[string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed (exit $LASTEXITCODE)." }
}
function Get-PCGitOutput([string[]]$Arguments) {
    $text = @(& git.exe @Arguments)
    if ($LASTEXITCODE -ne 0) { throw "git command failed (exit $LASTEXITCODE)." }
    return $text
}
function Assert-PCIdle {
    # Never force-kill a launcher: Minecraft preparation, synchronization and saves may be active.
    if (@(Get-Process -Name 'mc-launcher' -ErrorAction SilentlyContinue).Count) {
        throw 'Close Planet Craft normally before running this action. Nothing was terminated.'
    }
}
function Start-PCDev {
    Assert-PCIdle
    $listeners = @(Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count) { throw 'Port 5173 is occupied. Close the prior dev session normally; it has not been stopped.' }
    Invoke-PCCommand 'cargo.exe' @('tauri','dev')
}
function Build-PCFrontend {
    Invoke-PCCommand 'npm.cmd' @('--prefix','frontend','run','build')
}
function Test-PCPreflight {
    foreach ($p in @('Cargo.toml','Cargo.lock','tauri.conf.json','frontend/package.json','frontend/package-lock.json','frontend/index.html','frontend/src/App.vue','src/main.rs','scripts/nsis-local.json')) {
        if (!(Test-Path -LiteralPath (Join-Path $Root $p) -PathType Leaf)) { throw "Missing $p" }
    }
    $version = Get-PCVersion $Root
    Write-Host "[CHECK] Planet Craft $version | $Action"
    foreach ($tool in @('node.exe','npm.cmd','cargo.exe','git.exe')) {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Missing tool: $tool" }
    }
    Invoke-PCCommand 'node.exe' @('--version')
    Invoke-PCCommand 'npm.cmd' @('--version')
    Invoke-PCCommand 'cargo.exe' @('--version')
    Invoke-PCCommand 'cargo.exe' @('tauri','--version')
    Invoke-PCCommand 'git.exe' @('--version')
    if (!(Test-Path -LiteralPath (Join-Path $Root 'frontend/node_modules/.bin/vite.cmd'))) {
        Write-Warning 'Frontend dependencies not installed. Run npm --prefix frontend ci explicitly.'
    }
    $config = Get-Content -LiteralPath (Join-Path $Root 'scripts/nsis-local.json') -Raw | ConvertFrom-Json
    if ($config.bundle.createUpdaterArtifacts -ne $false) { throw 'Local NSIS override is invalid.' }
    Write-Host '[CHECK] No build, download, process termination, archive extraction, version change, staging, commit, tag or push.'
}
function Invoke-PCArchiveUpdate {
    # An update archive is optional. No automatic extraction over the checkout.
    $downloads = Join-Path $env:USERPROFILE 'Downloads'
    $zip = Get-ChildItem -LiteralPath $downloads -File -Filter 'mc-launcher-update-v*.zip' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if (!$zip) { Write-Host '[INFO] No update archive found; using local source.';return }
    Write-Host "Found update: $($zip.Name) (apply only trusted, reviewed source archives)"
    if ((Read-Host 'Type APPLY to review/apply this archive, or Enter to use local source') -cne 'APPLY') { return }
    Assert-PCIdle
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $file = [IO.File]::Open($zip.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        $hash = (Get-FileHash -InputStream $file -Algorithm SHA256).Hash
        $file.Position = 0
        $marker = Join-Path $Root '.last_update'
        if ((Test-Path -LiteralPath $marker) -and (Get-Content -LiteralPath $marker -Raw).Trim() -eq $hash) {
            Write-Host '[INFO] This exact archive was applied already.'; return
        }
        $ar = New-Object IO.Compression.ZipArchive($file,[IO.Compression.ZipArchiveMode]::Read,$true)
        try {
            $total = 0L
            $paths = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
            $plan = New-Object 'System.Collections.Generic.List[object]'
            if ($ar.Entries.Count -gt 20000) { throw 'Too many archive entries.' }
            foreach($e in $ar.Entries) {
                if ($e.FullName.EndsWith('/') -or $e.FullName.EndsWith('\')) { continue }
                if ((($e.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) { throw 'Symbolic links are not allowed in update archives.' }
                $rel = Assert-PCUpdateEntry $e.FullName
                if (!$paths.Add($rel)) { throw "Duplicate archive path: $rel" }
                $total += $e.Length
                if ($e.Length -gt 536870912L -or $total -gt 2147483648L) { throw 'Update archive is too large.' }
                $dest = Assert-PCNoReparsePath $Root $rel
                $old = $null
                if (Test-Path -LiteralPath $dest) {
                    if (!(Test-Path -LiteralPath $dest -PathType Leaf)) { throw "File/directory conflict: $rel" }
                    $old = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash
                }
                $entryStream = $e.Open()
                try { $new = Get-PCBoundedHash $entryStream $e.Length } finally { $entryStream.Dispose() }
                if ($old -eq $new) { continue }
                if ($old) {
                    # Existing untracked/ignored files and any local Git changes are never overwritten.
                    & git.exe ls-files --error-unmatch -- $rel *> $null
                    if ($LASTEXITCODE -ne 0 -or @(Get-PCGitOutput @('status','--porcelain','--untracked-files=all','--',$rel)).Count) {
                        throw "Local/untracked changes would be overwritten: $rel. Review the archive separately."
                    }
                }
                $plan.Add([pscustomobject]@{Entry=$e;Relative=$rel;Destination=$dest;Old=$old;New=$new})
            }
            if (!$plan.Count) { Write-Host '[INFO] Archive content is already present.';return }
            $plan | Select-Object Relative,@{N='Operation';E={if($_.Old){'replace clean file'}else{'add source file'}}} | Format-Table -AutoSize | Out-Host
            if ((Read-Host "Type APPLY $($zip.Name) to apply these $($plan.Count) files (originals will be backed up)") -cne "APPLY $($zip.Name)") {return}
            $backup = Join-Path $Root ('BUILDS/update-backups/' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
            $null = [IO.Directory]::CreateDirectory($backup)
            $completed = New-Object 'System.Collections.Generic.List[object]'
            try {
                foreach($item in $plan) {
                    $dest = Assert-PCNoReparsePath $Root $item.Relative
                    $now = $null
                    if (Test-Path -LiteralPath $dest) { $now = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash }
                    if ($now -ne $item.Old) { throw "Target changed during review: $($item.Relative)" }
                    $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
                    if ($item.Old) {
                        $copy = Join-Path $backup $item.Relative
                        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copy))
                        [IO.File]::Copy($dest,$copy,$false)
                    }
                    $tmp = Join-Path ([IO.Path]::GetDirectoryName($dest)) ('.pc-update-'+[guid]::NewGuid().ToString('N')+'.tmp')
                    try {
                        $from=$item.Entry.Open()
                        try {
                            $to=[IO.File]::Open($tmp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
                            try { Copy-PCBoundedStream $from $to $item.Entry.Length } finally {$to.Dispose()}
                        } finally {$from.Dispose()}
                        if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $item.New) { throw "Archive content changed: $($item.Relative)" }
                        if ($item.Old) { [IO.File]::Replace($tmp,$dest,$null) } else { [IO.File]::Move($tmp,$dest) }
                        $completed.Add($item)
                    } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force } }
                }
                [IO.File]::WriteAllText($marker,$hash,[Text.UTF8Encoding]::new($false))
                Write-Host "[OK] Archive applied; originals preserved in $backup"
            } catch {
                # Restore only files written by this operation that have not subsequently changed.
                for ($i=$completed.Count-1;$i -ge 0;$i--) {
                    $item=$completed[$i]
                    if ((Test-Path -LiteralPath $item.Destination) -and (Get-FileHash -LiteralPath $item.Destination -Algorithm SHA256).Hash -eq $item.New) {
                        if ($item.Old) { [IO.File]::Copy((Join-Path $backup $item.Relative),$item.Destination,$true) }
                        else { Remove-Item -LiteralPath $item.Destination -Force }
                    } else { Write-Warning "Changed file left untouched: $($item.Relative)" }
                }
                throw
            }
        } finally { $ar.Dispose() }
    } finally { $file.Dispose() }
}
function Invoke-PCRelease {
    # This branch runs only when a human explicitly runs the publication script and confirms.
    # No pull/rebase, hidden stash, force-push or implicit release from staged work.
    $current = Get-PCVersion $Root
    $branch = (Get-PCGitOutput @('symbolic-ref','--short','HEAD') | Select-Object -First 1)
    if (!$branch) { throw 'Check out a branch before releasing.' }
    if (@(Get-PCGitOutput @('diff','--cached','--name-only')).Count) { throw 'Review/commit existing staged changes first.' }
    $version = (Read-Host "Новая версия (текущая $current)").Trim().TrimStart('v')
    if (!(Test-PCReleaseVersion $version)) { throw 'Некорректный формат версии (ожидается X.Y.Z).' }
    $tag = "v$version"
    $paths = @('.gitignore','.github/workflows','Cargo.toml','Cargo.lock','build.rs','tauri.conf.json','servers.json','README.md','RELEASE_NOTES.md','assets','capabilities','icons','src','frontend/src','frontend/public','frontend/tests','frontend/index.html','frontend/package.json','frontend/package-lock.json','frontend/vite.config.js','frontend/.gitignore','server','scripts','start.bat','update-only.bat','update-and-run.bat','build-release.bat','release-github.bat')
    $localTag = @(& git.exe tag --list $tag)
    if ($LASTEXITCODE -ne 0) { throw 'Could not check local tag.' }
    if ($localTag.Count) {
        if ($version -ne $current -or (Get-PCGitOutput @('rev-list','-n','1',$tag) | Select-Object -First 1) -ne (Get-PCGitOutput @('rev-parse','HEAD') | Select-Object -First 1)) {
            throw 'The local tag does not match the current version and HEAD. Resolve manually.'
        }
        if (@(Get-PCGitOutput (@('status','--porcelain','--untracked-files=all','--') + $paths)).Count) { throw 'Working changes exist; review before publishing existing tag.' }
        if ((Read-Host "Type PUBLISH $tag to push the existing local release") -cne "PUBLISH $tag") { return }
        Invoke-PCCommand 'git.exe' @('push','--atomic','origin',"HEAD:refs/heads/$branch","refs/tags/$tag")
        return
    }
    $untracked = @(Get-PCGitOutput (@('-c','core.quotepath=false','ls-files','--others','--exclude-standard','--')+$paths))
    # Refuse surprising new file types. User sees the exact eligible list before staging.
    foreach($p in $untracked) {
        if ($p -notmatch '\.(rs|vue|js|mjs|cjs|css|html|json|toml|lock|svg|png|jpg|jpeg|webp|bmp|ico|woff2?|ttf|txt|md|bat|ps1|yml|yaml|gitignore)$') { throw "Review the unexpected new file manually: $p" }
    }
    Write-Host 'Файлы для релиза (включая новые исходники и тесты):'
    @(Get-PCGitOutput (@('status','--short','--untracked-files=all','--') + $paths)) | ForEach-Object { Write-Host $_ }
    
    Invoke-PCCommand 'git.exe' @('fetch','origin')
    $behind = [int](Get-PCGitOutput @('rev-list','--count',"HEAD..refs/remotes/origin/$branch") | Select-Object -First 1)
    if ($behind -gt 0) { throw 'Локальная ветка отстаёт от GitHub. Выполните git pull --rebase.' }
    $remoteTag = @(Get-PCGitOutput @('ls-remote','--tags','origin',"refs/tags/$tag"))
    if ($remoteTag.Count) { throw 'Тег этой версии уже существует на GitHub.' }
    $notes = Read-Host 'Список изменений (через ; — или Enter, чтобы оставить текущие)'
    $utf8 = New-Object Text.UTF8Encoding($false)
    $conf = Join-Path $Root 'tauri.conf.json'
    $cargo = Join-Path $Root 'Cargo.toml'
    $lock = Join-Path $Root 'Cargo.lock'
    $replace = '${1}' + $version + '${2}'
    [IO.File]::WriteAllText($conf,([regex]::new('("version"\s*:\s*")[^"]+(")')).Replace([IO.File]::ReadAllText($conf),$replace,1),$utf8)
    [IO.File]::WriteAllText($cargo,([regex]::new('(?m)^(version\s*=\s*")[^"]+(")')).Replace([IO.File]::ReadAllText($cargo),$replace,1),$utf8)
    [IO.File]::WriteAllText($lock,([regex]::new('(?m)^(name = "mc-launcher"\r?\nversion = ")[^"]+(")')).Replace([IO.File]::ReadAllText($lock),$replace,1),$utf8)
    if ($notes.Trim()) {
        $md = @($notes.Split(';') | ForEach-Object {$_.Trim()} | Where-Object {$_} | ForEach-Object {'- '+$_}) -join [Environment]::NewLine
        [IO.File]::WriteAllText((Join-Path $Root 'RELEASE_NOTES.md'),$md+[Environment]::NewLine,$utf8)
    }
    if ((Get-PCVersion $Root) -ne $version) { throw 'Version update validation failed.' }
    $existing = @($paths | Where-Object { Test-Path -LiteralPath (Join-Path $Root $_) }); Invoke-PCCommand 'git.exe' (@('add','--')+$existing)
    foreach($p in $untracked){ Invoke-PCCommand 'git.exe' @('add','--',$p) }
    Invoke-PCCommand 'git.exe' @('diff','--cached','--stat')
    if ($false) {
        Write-Warning 'Отменено: коммит и отправка не выполнены.'; return
    }
    Invoke-PCCommand 'git.exe' @('commit','-m',"Release $tag")
    Invoke-PCCommand 'git.exe' @('tag',$tag)
    Invoke-PCCommand 'git.exe' @('push','--atomic','origin',"HEAD:refs/heads/$branch","refs/tags/$tag")
    Write-Host "[ГОТОВО] Релиз $tag опубликован! GitHub Actions начал сборку."
}
try {
    if ($Check) { Test-PCPreflight; exit 0 }
    switch ($Action) {
        'start' { Start-PCDev }
        'update-only' { Build-PCFrontend; Write-Host '[ГОТОВО] Фронтенд собран.' }
        'update-and-run' { Invoke-PCArchiveUpdate; Start-PCDev }
        'build-release' {
            Assert-PCIdle
            if ((Read-Host 'Введите BUILD для локальной сборки установщика') -cne 'BUILD') { exit 0 }
            $override=Join-Path $Root 'scripts/nsis-local.json'
            Invoke-PCCommand 'cargo.exe' @('tauri','build','--bundles','nsis','--config',$override)
            Write-Host "[ГОТОВО] Локальный установщик: $(Join-Path $Root 'target/release/bundle/nsis')"
        }
        'release-github' { Invoke-PCRelease }
    }
    exit 0
} catch {
    Write-Host ('[ОШИБКА] '+$_.Exception.Message) -ForegroundColor Red
    exit 1
}
