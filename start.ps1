# Starts the Beshy server on Blender's bundled Python and opens the app window.
param([switch]$Background)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$blender = $null
# An installed copy keeps its library in Documents\Beshy; a copy run from its folder keeps it beside the code.
if (-not $env:BESHY_WORKSPACE -and (Test-Path (Join-Path $root 'installed'))) {
    $env:BESHY_WORKSPACE = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Beshy'
}
$work = if ($env:BESHY_WORKSPACE) { $env:BESHY_WORKSPACE } else { Join-Path $root 'workspace' }
$settings = Join-Path $work 'settings.json'
if (Test-Path $settings) {
    try { $b = (Get-Content $settings -Raw | ConvertFrom-Json).blender; if ($b -and (Test-Path $b)) { $blender = $b } } catch {}
}
if (-not $blender) {
    $cands = @()
    foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        # Asked about a folder that does not exist, Get-ChildItem searches everything beside it, which can take minutes.
        if ($pf -and (Test-Path (Join-Path $pf 'Blender Foundation'))) { $cands += Get-ChildItem -Path (Join-Path $pf 'Blender Foundation') -Filter blender.exe -Recurse -Depth 1 -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | ForEach-Object { $_.FullName } }
    }
    $steam = Join-Path ${env:ProgramFiles(x86)} 'Steam\steamapps\common\Blender\blender.exe'
    if (Test-Path $steam) { $cands += $steam }
    $cmd = Get-Command blender -ErrorAction SilentlyContinue
    if ($cmd) { $cands += $cmd.Source }
    $blender = $cands | Select-Object -First 1
}
$python = $null
if ($blender) {
    $python = Get-ChildItem -Path (Split-Path -Parent $blender) -Filter python.exe -Recurse -Depth 3 -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like '*\python\bin\python.exe' } | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $python) {
    $cmd = Get-Command py -ErrorAction SilentlyContinue
    if ($cmd) { $python = $cmd.Source }
}
if (-not $python) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show("Beshy needs Blender (4.2 or newer). Install it from blender.org, then start Beshy again.", "Beshy") | Out-Null
    exit 1
}
Start-Process -FilePath $python -ArgumentList ('"' + (Join-Path $root 'server\beshy_server.py') + '"' + $(if ($Background) { ' --no-window' })) -WorkingDirectory $root -WindowStyle Hidden
