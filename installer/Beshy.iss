; Beshy installer (Inno Setup 6). Build with installer\build.ps1.
; Installs per user, no admin needed. The library lives in Documents\Beshy so
; updates and uninstalls never touch your models.
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

; tests/update.py builds copies under another name, so they never touch a real install.
#ifndef Name
  #define Name "Beshy"
  #define Id "{{6B2F3C0E-8E0B-4E0C-9D2B-BE5A1F0C47B1}"
#endif
#ifndef Out
  #define Out "..\dist"
#endif

[Setup]
AppId={#Id}
AppName={#Name}
AppVersion={#AppVersion}
AppVerName=Beshy {#AppVersion}
AppPublisher=Beshy
AppPublisherURL=https://besh.github.io/beshy/
AppSupportURL=https://github.com/besh/beshy/issues
AppUpdatesURL=https://github.com/besh/beshy/releases
DefaultDirName={localappdata}\Programs\{#Name}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
DisableDirPage=auto
LicenseFile=..\LICENSE
SetupIconFile=..\web\icon.ico
UninstallDisplayIcon={app}\web\icon.ico
UninstallDisplayName={#Name}
OutputDir={#Out}
OutputBaseFilename=Beshy-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
VersionInfoVersion={#AppVersion}.0
VersionInfoDescription=Beshy Setup

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "..\Beshy.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\start.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\VERSION"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\AGENTS.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\server\*.py"; DestDir: "{app}\server"; Flags: ignoreversion
Source: "..\tools\beshy_blender.py"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "..\web\*"; DestDir: "{app}\web"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\Beshy.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\web\icon.ico"; Comment: "Draw on a 3D model, let AI revise it in Blender"
Name: "{autodesktop}\{#Name}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\Beshy.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\web\icon.ico"; Comment: "Draw on a 3D model, let AI revise it in Blender"; Tasks: desktopicon

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\Beshy.vbs"""; WorkingDir: "{app}"; Description: "Start Beshy"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\installed"
Type: filesandordirs; Name: "{app}\server\__pycache__"
Type: filesandordirs; Name: "{app}\tools\__pycache__"

[Code]
var
  BlenderPage: TInputOptionWizardPage;

function HasBlenderIn(Base: String): Boolean;
var
  R: TFindRec;
begin
  Result := False;
  if FindFirst(Base + '\Blender Foundation\*', R) then
  try
    repeat
      if (R.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0) and (R.Name <> '.') and (R.Name <> '..') then
        if FileExists(Base + '\Blender Foundation\' + R.Name + '\blender.exe') then
          Result := True;
    until Result or not FindNext(R);
  finally
    FindClose(R);
  end;
end;

function HasBlender(): Boolean;
begin
  Result := HasBlenderIn(ExpandConstant('{commonpf64}')) or HasBlenderIn(ExpandConstant('{commonpf32}'))
    or FileExists(ExpandConstant('{commonpf32}\Steam\steamapps\common\Blender\blender.exe'));
end;

function FindWinget(): String;
begin
  Result := ExpandConstant('{localappdata}\Microsoft\WindowsApps\winget.exe');
  if not FileExists(Result) then
    Result := '';
end;

procedure StopBeshy(Dir: String);
var
  Code: Integer;
  Cmd: String;
begin
  { Stops a Beshy server started from this install folder, so files are not in use. }
  Cmd := '-NoProfile -ExecutionPolicy Bypass -Command "$d = ''' + Dir + '\server\beshy_server.py''; ' +
    'Get-CimInstance Win32_Process -Filter \"Name=''python.exe''\" | ' +
    'Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($d.ToLower()) } | ' +
    'ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"';
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Cmd, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure InitializeWizard();
begin
  BlenderPage := CreateInputOptionPage(wpSelectTasks, 'Blender',
    'Beshy does its 3D work in Blender, and Blender was not found on this PC.',
    'Blender is free. Beshy needs version 4.2 or newer and will not start without it.',
    True, False);
  if FindWinget() <> '' then
    BlenderPage.Add('Install Blender now (downloads about 350 MB; Windows will ask for permission)')
  else
    BlenderPage.Add('Open the Blender download page when setup finishes');
  BlenderPage.Add('I will install Blender myself later');
  BlenderPage.SelectedValueIndex := 0;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = BlenderPage.ID) and HasBlender();
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopBeshy(ExpandConstant('{app}'));
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    { Marker: tells start.ps1 this is an installed copy, so the library goes in Documents\Beshy. }
    SaveStringToFile(ExpandConstant('{app}\installed'), '{#AppVersion}', False);
    if (not WizardSilent()) and (not HasBlender()) and (BlenderPage.SelectedValueIndex = 0) then
    begin
      if FindWinget() <> '' then
      begin
        WizardForm.StatusLabel.Caption := 'Installing Blender. This can take a few minutes...';
        Exec(FindWinget(), 'install -e --id BlenderFoundation.Blender --accept-package-agreements --accept-source-agreements',
          '', SW_SHOW, ewWaitUntilTerminated, Code);
        if not HasBlender() then
          MsgBox('Blender did not install. Get it from blender.org, then start Beshy.', mbInformation, MB_OK);
      end
      else
        ShellExec('open', 'https://www.blender.org/download/', '', '', SW_SHOW, ewNoWait, Code);
    end;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    StopBeshy(ExpandConstant('{app}'));
  if (CurUninstallStep = usPostUninstall) and (not UninstallSilent()) then
    MsgBox('Beshy was removed. Your models are still in Documents\Beshy; delete that folder if you no longer want them.', mbInformation, MB_OK);
end;
