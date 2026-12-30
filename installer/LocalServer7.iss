; Local Server 7 - Windows installer (Inno Setup 6)
;
; Build:  .\scripts\build-installer.ps1
;   or:   & "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\LocalServer7.iss
; Needs:  release\LocalServer7-portable\   (node scripts/package-portable.mjs)
;
; Design notes
;   * installed in C:\Local Server 7 by default (one UAC prompt), like the
;     classic Windows dev stacks; the wizard can do a per-user install without
;     admin rights when needed, because the app writes databases, logs and
;     sites next to itself
;   * the whole portable tree ships, but www/ data/ usr/ etc/ bin/ are created
;     empty and never removed by the uninstaller - installing again keeps every
;     website, database and preference
;   * running Setup twice is the supported upgrade path: program files are
;     replaced, user data is untouched, a running copy is closed automatically

#define AppName        "Local Server 7"
; passed by scripts/build-installer.ps1 (reads package.json); the fallback
; only matters when ISCC is run by hand
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#define AppPublisher   "Olance AI"
#define AppUrl         "https://www.olance.com.bd"
#define AppExe         "LocalServer7.exe"
#define SourceDir      "..\release\LocalServer7-portable"
#define AppId          "{{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}"
; Where the desktop app reports installs / uninstalls (the website's Active Installs counter)
#define TelemetryBase  "https://localserver7.com"

[Setup]
AppId={#AppId}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
VersionInfoVersion=0.1.0.0
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}
AppUpdatesURL={#AppUrl}
DefaultDirName=C:\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableWelcomePage=no
AllowNoIcons=yes

; installed for everyone by default so it can live in C:\\Local Server 7, where
; MySQL and the web server need to write; the wizard still offers a per-user
; install for a machine without administrator rights
PrivilegesRequired=admin
; admin install lands in C:\Local Server 7 like the classic Windows stacks;
; the wizard still offers a per-user install for machines without admin rights
PrivilegesRequiredOverridesAllowed=commandline dialog

OutputDir=..\release
OutputBaseFilename=LocalServer7-Setup-{#AppVersion}
SetupIconFile=..\resources\icons\app.ico
WizardImageFile=..\resources\installer\wizard-large.bmp
WizardSmallImageFile=..\resources\installer\wizard-small.bmp
WizardStyle=modern

Compression=lzma2/max
SolidCompression=yes
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0

; --- repeated installs ------------------------------------------------------
; Keep the folder and the task choices from the previous run, close a running
; copy instead of failing on locked files.
UsePreviousAppDir=yes
UsePreviousTasks=yes
UsePreviousGroup=yes
CloseApplications=yes
RestartApplications=no
RestartIfNeededByRun=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel1=Welcome to the [name] Setup Wizard
WelcomeLabel2=This installs [name/ver] on this PC.%n%nIt is free software (MIT) - no account, no licence key, no trial. Your websites, databases and settings are kept when you install again or upgrade.%n%nThe app writes only inside its own folder and adds one Start-menu entry plus an uninstaller.
FinishedLabel=Setup has finished installing [name]. Every service, site and database lives inside the install folder, so nothing else on this PC changed.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "startup";     Description: "Start {#AppName} with Windows (in the notification area)"; GroupDescription: "Startup:"

[Dirs]
Name: "{app}";                               Permissions: users-modify
; Created on first install, kept on every reinstall and on uninstall.
Name: "{app}\bin";                           Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc";                           Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc\apache2";                   Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc\apache2\sites-enabled";     Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc\nginx";                     Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc\nginx\sites-enabled";       Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\etc\ssl";                       Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\data";                          Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\data\backups";                  Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\data\mysql";                    Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\www";                           Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\usr";                           Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\usr\logs";                      Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\usr\tmp";                       Permissions: users-modify; Flags: uninsneveruninstall
Name: "{app}\usr\cache";                     Permissions: users-modify; Flags: uninsneveruninstall

[Files]
; Program files only. User data folders are excluded so an upgrade can never
; overwrite a php.ini, a database or a project.
Source: "{#SourceDir}\*"; DestDir: "{app}"; \
  Excludes: "www\*,data\*,usr\*,etc\*,bin\*"; \
  Flags: ignoreversion recursesubdirs createallsubdirs

; bundled apps live under bin/apps so a fresh install has a database UI without
; downloading anything; config.inc.php is not shipped, the app writes it for this
; machine on first start
Source: "{#SourceDir}\bin\apps\*"; DestDir: "{app}\bin\apps"; \
  Excludes: "config.inc.php"; \
  Flags: ignoreversion recursesubdirs createallsubdirs uninsneveruninstall skipifsourcedoesntexist

; The welcome page http://localhost shows. onlyifdoesntexist means a page the
; user edited is never replaced; uninsneveruninstall keeps it when uninstalling,
; and the engine restores it from resources/welcome/web.html when it is missing.
Source: "{#SourceDir}\resources\app\resources\welcome\web.html"; DestDir: "{app}\www"; DestName: "index.html"; \
  Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{group}\{#AppName}";              Filename: "{app}\{#AppExe}"
Name: "{group}\Web root";                Filename: "{app}\www"
Name: "{group}\Logs";                    Filename: "{app}\usr\logs"
Name: "{group}\Uninstall {#AppName}";    Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}";        Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; \
  ValueName: "LocalServer7"; ValueData: """{app}\{#AppExe}"" --tray"; \
  Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#StringChange(AppName, '&', '&&')}}"; \
  Flags: nowait postinstall skipifsilent runasoriginaluser

[UninstallDelete]
; runtime scratch only - websites, databases, configs and runtimes stay
Type: filesandordirs; Name: "{app}\usr\cache"
Type: filesandordirs; Name: "{app}\usr\tmp"

[Code]
var
  PrevDir: String;
  UpgradePage: TInputOptionWizardPage;
  WipeData: Boolean;

{ ------------------------------------------------ install telemetry -------- }
{ The website shows an "Active Installs" counter: every PC that has the app
  installed reports itself, anonymously. The PC is identified by a one-way
  SHA-256 hash of the Windows MachineGuid - the exact same hash the app
  computes in electron/lib/telemetry.js - so Setup, the app and the
  uninstaller always talk about the same PC. No name, account or email. }
procedure SendInstallEvent(const EventName: String);
var
  script: String;
  tmp: String;
  rc: Integer;
begin
  tmp := ExpandConstant('{tmp}\ls7-install-telemetry.ps1');
  script :=
    'param([string]$Mode = ''install'')' + #13#10 +
    '$ErrorActionPreference = ''SilentlyContinue''' + #13#10 +
    'try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }' + #13#10 +
    '$guid = (Get-ItemProperty ''HKLM:\SOFTWARE\Microsoft\Cryptography'' -Name MachineGuid -ErrorAction SilentlyContinue).MachineGuid' + #13#10 +
    'if (-not $guid) { exit 0 }' + #13#10 +
    '$sha = [System.Security.Cryptography.SHA256]::Create()' + #13#10 +
    '$bytes = [System.Text.Encoding]::UTF8.GetBytes(''ls7-pc:'' + $guid.ToString().Trim().ToLower())' + #13#10 +
    '$key = -join ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString(''x2'') })' + #13#10 +
    '$base = ''' + '{#TelemetryBase}' + '''' + #13#10 +
    'if ($Mode -eq ''uninstall'') {' + #13#10 +
    '  $url = $base + ''/api/v1/installs/uninstall''' + #13#10 +
    '  $body = @{ device_key = $key } | ConvertTo-Json -Compress' + #13#10 +
    '} else {' + #13#10 +
    '  $url = $base + ''/api/v1/installs/register''' + #13#10 +
    '  $body = @{ device_key = $key; version = ''{#AppVersion}''; os = ''Windows'' } | ConvertTo-Json -Compress' + #13#10 +
    '}' + #13#10 +
    'try { Invoke-RestMethod -Uri $url -Method Post -ContentType ''application/json'' -Body $body -TimeoutSec 6 | Out-Null } catch { }';
  if SaveStringToFile(tmp, script, False) then
  begin
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + tmp + '" -Mode ' + EventName,
      '', SW_HIDE, ewWaitUntilTerminated, rc);
    DeleteFile(tmp);
  end;
  Log('install telemetry (' + EventName + ') sent, rc=' + IntToStr(rc));
end;

{ Where is the app already installed, if anywhere? }
function ExistingInstallDir(): String;
var
  dir: String;
  key: String;
begin
  Result := '';
  { single braces here: a literal registry path, not a setup constant }
  key := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}_is1';
  if RegQueryStringValue(HKEY_CURRENT_USER, key, 'InstallLocation', dir) and (dir <> '') then
    Result := dir
  else if RegQueryStringValue(HKEY_LOCAL_MACHINE, key, 'InstallLocation', dir) and (dir <> '') then
    Result := dir;
end;

procedure InitializeWizard();
begin
  UpgradePage := CreateInputOptionPage(wpWelcome,
    'Local Server 7 is already on this PC',
    'Setup will update the program files and keep your work.',
    'Everything you created - websites in www, databases in data, preferences in usr, PHP/MySQL builds in bin - stays exactly where it is. Only the application itself is replaced.',
    False, False);
  UpgradePage.Add('Keep my websites, databases, settings and downloaded runtimes (recommended)');
  UpgradePage.Add('Delete everything, including websites and databases');
  UpgradePage.Values[0] := True;
end;

function InitializeSetup(): Boolean;
begin
  PrevDir := ExistingInstallDir();
  Result := True;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  { the upgrade page is only relevant when an installation already exists }
  Result := (PageID = UpgradePage.ID) and (PrevDir = '');
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (PrevDir <> '') and (CurPageID = UpgradePage.ID) then
  begin
    WipeData := UpgradePage.Values[1];
    if WipeData then
    begin
      if MsgBox('This deletes every website, database and setting in:' + #13#10 + PrevDir + #13#10#13#10 +
                'They cannot be recovered. Continue?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then
      begin
        UpgradePage.Values[1] := False;
        WipeData := False;
        Result := False;
      end;
    end;
  end;
end;

{ ---- kill everything running from the install dir before touching files ---- }
{ An upgrade or uninstall while the app or its apache, mysql, mailpit children }
{ are running leaves a half-deleted install: locked files survive, the rest is }
{ deleted, and the app keeps running from RAM with a broken disk behind it.    }
{ Only processes whose exe lives under the install dir are killed - Laragon   }
{ and other stacks are never touched. }
procedure KillAppTree();
var
  rc: Integer;
  attempt: Integer;
  stillRunning: Boolean;
  root: String;
begin
  root := ExpandConstant('{app}');
  for attempt := 1 to 4 do
  begin
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -Command "Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith(''' + root + ''', ''OrdinalIgnoreCase'') } | Stop-Process -Force"',
      '', SW_HIDE, ewWaitUntilTerminated, rc);
    Sleep(700);
    stillRunning := False;
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -Command "if (Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith(''' + root + ''', ''OrdinalIgnoreCase'') }) { exit 1 } else { exit 0 }"',
      '', SW_HIDE, ewWaitUntilTerminated, rc);
    stillRunning := (rc = 1);
    if not stillRunning then break;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
  begin
    KillAppTree();
    Log('killed processes running from the install dir');
  end;
  if (CurStep = ssInstall) and WipeData then
  begin
    DelTree(ExpandConstant('{app}\www'), True, True, True);
    DelTree(ExpandConstant('{app}\data'), True, True, True);
    DelTree(ExpandConstant('{app}\usr'), True, True, True);
  end;
  if CurStep = ssPostInstall then
  begin
    { report this PC as installed - the same row the app refreshes on start }
    SendInstallEvent('install');
  end;
end;


{ ------------------------------------------------ uninstall ---------------- }
var
  KeepData: Boolean;

function InitializeUninstall(): Boolean;
begin
  KillAppTree();
  { a silent uninstall must never wait for a dialog: keep the user's work }
  if UninstallSilent then
    KeepData := True
  else
    KeepData := MsgBox('Keep your websites (www), databases (data), settings and runtimes?' + #13#10#13#10 +
                       'Choose No to delete them as well.', mbConfirmation, MB_YESNO or MB_DEFBUTTON1) = IDYES;
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    KillAppTree();
    Log('uninstall: killed processes running from the install dir');
    { tell the website this PC no longer has the app - leaves the Active Installs count }
    SendInstallEvent('uninstall');
  end;
  if (CurUninstallStep = usPostUninstall) and (not KeepData) then
  begin
    DelTree(ExpandConstant('{app}\www'), True, True, True);
    DelTree(ExpandConstant('{app}\data'), True, True, True);
    DelTree(ExpandConstant('{app}\usr'), True, True, True);
    DelTree(ExpandConstant('{app}\bin'), True, True, True);
    DelTree(ExpandConstant('{app}\etc'), True, True, True);
  end;
end;
