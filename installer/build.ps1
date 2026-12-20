# Builds dist\Beshy-Setup.exe. Needs Inno Setup 6:  winget install JRSoftware.InnoSetup
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$version = (Get-Content (Join-Path $root 'VERSION') -Raw).Trim()
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { Write-Error 'Inno Setup 6 not found. Run: winget install JRSoftware.InnoSetup'; exit 1 }
Get-ChildItem $root -Recurse -Directory -Filter __pycache__ | Where-Object { $_.FullName -notlike '*\workspace\*' } | Remove-Item -Recurse -Force
& $iscc "/DAppVersion=$version" (Join-Path $root 'installer\Beshy.iss')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-Item (Join-Path $root 'dist\Beshy-Setup.exe') | ForEach-Object { '{0}  {1:N1} MB  v{2}' -f $_.FullName, ($_.Length / 1MB), $version }
