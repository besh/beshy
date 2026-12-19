# Puts a Beshy shortcut on the desktop and in the Start menu.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs'))) {
    $lnk = $ws.CreateShortcut((Join-Path $dir 'Beshy.lnk'))
    $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $lnk.Arguments = '"' + (Join-Path $root 'Beshy.vbs') + '"'
    $lnk.WorkingDirectory = $root
    $lnk.IconLocation = (Join-Path $root 'web\icon.ico')
    $lnk.Description = 'Beshy - draw on a 3D model, let AI revise it in Blender'
    $lnk.Save()
}
Write-Output 'Beshy shortcuts created.'
