; Used by installer/build.py, which passes Version.

[Setup]
AppId={{6E0B3C5A-9C1D-4B7E-A7F2-2D5E8F61C9B4}
AppName=HubMods
AppVersion={#Version}
AppVerName=HubMods {#Version}
AppPublisher=Hardik Rathod
AppCopyright=Copyright 2026 Hardik Rathod. MIT License.
VersionInfoVersion={#Version}
DefaultDirName={autopf}\HubMods
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\HubMods.exe
UninstallDisplayName=HubMods
SetupIconFile=..\ui\icon.ico
WizardStyle=modern
OutputDir=..\dist
OutputBaseFilename=HubMods-Setup-{#Version}
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; WSL 2 needs at least Windows 10 version 2004.
MinVersion=10.0.19041
; Administrator rights are needed for the firewall rule. "/CURRENTUSER" installs without it.
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=commandline
UsedUserAreasWarning=no
; Asks the user to quit HubMods first if it is running.
AppMutex=HubMods-running

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[InstallDelete]
; Leftovers of another version must not mix with this one. Up to 0.3.0 there was a Python in it.
Type: filesandordirs; Name: "{app}\_internal"
Type: filesandordirs; Name: "{app}\licenses"
Type: filesandordirs; Name: "{app}\relay"

[Files]
Source: "..\dist\HubMods\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\HubMods"; Filename: "{app}\HubMods.exe"
Name: "{autodesktop}\HubMods"; Filename: "{app}\HubMods.exe"; Tasks: desktopicon

[Registry]
; "Start with Windows" is set by HubMods itself. This only removes it with the app.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "HubMods"; Flags: uninsdeletevalue dontcreatekey

[Run]
; The Hub loads its page from this PC. Only devices on the same network can ask,
; and HubMods itself answers only the Hub that was chosen.
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""HubMods"""; Flags: runhidden; Check: IsAdminInstallMode
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""HubMods"" dir=in action=allow program=""{app}\HubMods.exe"" protocol=TCP localport=8765 remoteip=localsubnet profile=any"; Flags: runhidden; Check: IsAdminInstallMode; StatusMsg: "Allowing the Hub through the firewall..."
Filename: "{app}\HubMods.exe"; Description: "{cm:LaunchProgram,HubMods}"; Flags: nowait postinstall skipifsilent
; After an update that HubMods started itself, see rust/src/supply.rs. Not as administrator.
Filename: "{app}\HubMods.exe"; Flags: nowait runasoriginaluser; Check: IsUpdate

[UninstallRun]
; The extra monitor, if it was added. HubMods leaves one of another program alone.
Filename: "{app}\HubMods.exe"; Parameters: "--remove-screen"; Flags: runhidden waituntilterminated; RunOnceId: "screen"; Check: IsAdminInstallMode
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""HubMods"""; Flags: runhidden; RunOnceId: "firewall"; Check: IsAdminInstallMode

[UninstallDelete]
; What the browser of the window keeps. The settings stay, for the case that HubMods comes back.
Type: filesandordirs; Name: "{localappdata}\HubMods"

[Code]
const
  Running = 'HubMods-running';

function IsUpdate(): Boolean;
begin
  Result := ExpandConstant('{param:UPDATE|0}') = '1';
end;

{ Ends HubMods, but not another program of that name elsewhere. 0.14.0 and 0.14.1 need it when they
  update themselves: they have quit by then, but their process waits for this installer. }
procedure EndHubMods(ExeFile: String);
var
  Windows, Found, Own: Variant;
  Each: Integer;
begin
  StringChangeEx(ExeFile, '\', '\\', True);
  try
    Windows := CreateOleObject('WbemScripting.SWbemLocator');
    Windows := Windows.ConnectServer('.', 'root\cimv2');
    Found := Windows.ExecQuery('SELECT * FROM Win32_Process WHERE ExecutablePath = "' + ExeFile + '"');
    for Each := 0 to Found.Count - 1 do
    begin
      Own := Found.ItemIndex(Each);
      Own.Terminate();
    end;
  except
    Log('HubMods could not be ended: ' + GetExceptionMessage);
  end;
  for Each := 1 to 50 do
    if CheckForMutexes(Running) then
      Sleep(100);
end;

{ Asks a running HubMods to quit, and waits a moment. Versions up to 0.3.0 do not understand
  that. For those the user is asked, because of AppMutex. }
procedure QuitHubMods(Folder: String);
var
  Code: Integer;
  Tries: Integer;
begin
  if (Folder = '') or not CheckForMutexes(Running) or DirExists(AddBackslash(Folder) + '_internal') then
    Exit;
  if Exec(AddBackslash(Folder) + 'HubMods.exe', '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code) then
    for Tries := 1 to 50 do
      if CheckForMutexes(Running) then
        Sleep(100);
  if IsUpdate() and CheckForMutexes(Running) then
    EndHubMods(AddBackslash(Folder) + 'HubMods.exe');
end;

function InitializeSetup(): Boolean;
var
  Folder: String;
  Key: String;
begin
  Key := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{6E0B3C5A-9C1D-4B7E-A7F2-2D5E8F61C9B4}_is1';
  if RegQueryStringValue(HKLM, Key, 'InstallLocation', Folder) or RegQueryStringValue(HKCU, Key, 'InstallLocation', Folder) then
    QuitHubMods(Folder);
  Result := True;
end;

function InitializeUninstall(): Boolean;
begin
  QuitHubMods(ExpandConstant('{app}'));
  Result := True;
end;
