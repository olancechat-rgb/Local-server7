; Local Server 7 - Windows installer (Inno Setup 6)
;
; Build:  .\scripts\build-installer.ps1
;   or:   & "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\LocalServer7.iss
; Needs:  release\LocalServer7-portable\   (node scripts/package-portable.mjs)
;
; Design notes
;   * per-user install (PrivilegesRequired=lowest): no UAC, no Program Files,
;     because the app writes databases, logs and sites next to itself
;   * the whole portable tree ships, but www/ data/ usr/ etc/ bin/ are created
;     empty and never removed by the uninstaller - installing again keeps every
;     website, database and preference
;   * running Setup twice is the supported upgrade path: program files are
;     replaced, user data is untouched, a running copy is closed automatically

#define AppName        "Local Server 7"
#define AppVersion     "0.1.0"
#define AppPublisher   "Olance AI"
#define AppUrl         "https://www.olance.com.bd"
#define AppExe         "LocalServer7.exe"
#define SourceDir      "..\release\LocalServer7-portable"
#define AppId          "{{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}"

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
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableWelcomePage=no
AllowNoIcons=yes

; per-user: no admin rights, and the install folder stays writable for MySQL
PrivilegesRequired=lowest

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
; Created on first install, kept on every reinstall and on uninstall.
Name: "{app}\bin";                           Flags: uninsneveruninstall
Name: "{app}\etc";                           Flags: uninsneveruninstall
Name: "{app}\etc\apache2";                   Flags: uninsneveruninstall
Name: "{app}\etc\apache2\sites-enabled";     Flags: uninsneveruninstall
Name: "{app}\etc\nginx";                     Flags: uninsneveruninstall
Name: "{app}\etc\nginx\sites-enabled";       Flags: uninsneveruninstall
Name: "{app}\etc\ssl";                       Flags: uninsneveruninstall
Name: "{app}\data";                          Flags: uninsneveruninstall
Name: "{app}\data\backups";                  Flags: uninsneveruninstall
Name: "{app}\data\mysql";                    Flags: uninsneveruninstall
Name: "{app}\www";                           Flags: uninsneveruninstall
Name: "{app}\usr";                           Flags: uninsneveruninstall
Name: "{app}\usr\logs";                      Flags: uninsneveruninstall
Name: "{app}\usr\tmp";                       Flags: uninsneveruninstall
Name: "{app}\usr\cache";                     Flags: uninsneveruninstall

[Files]
; Program files only. User data folders are excluded so an upgrade can never
; overwrite a php.ini, a database or a project.
Source: "{#SourceDir}\*"; DestDir: "{app}"; \
  Excludes: "www\*,data\*,usr\*,etc\*,bin\*"; \
  Flags: ignoreversion recursesubdirs createallsubdirs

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
  Flags: nowait postinstall skipifsilent

[UninstallDelete]
; runtime scratch only - websites, databases, configs and runtimes stay
Type: filesandordirs; Name: "{app}\usr\cache"
Type: filesandordirs; Name: "{app}\usr\tmp"

[Code]
var
  PrevDir: String;
  UpgradePage: TInputOptionWizardPage;
  WipeData: Boolean;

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

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssInstall) and WipeData then
  begin
    DelTree(ExpandConstant('{app}\www'), True, True, True);
    DelTree(ExpandConstant('{app}\data'), True, True, True);
    DelTree(ExpandConstant('{app}\usr'), True, True, True);
  end;
end;

{ ------------------------------------------------ uninstall ---------------- }
var
  KeepData: Boolean;

function InitializeUninstall(): Boolean;
begin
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
  if (CurUninstallStep = usPostUninstall) and (not KeepData) then
  begin
    DelTree(ExpandConstant('{app}\www'), True, True, True);
    DelTree(ExpandConstant('{app}\data'), True, True, True);
    DelTree(ExpandConstant('{app}\usr'), True, True, True);
    DelTree(ExpandConstant('{app}\bin'), True, True, True);
    DelTree(ExpandConstant('{app}\etc'), True, True, True);
  end;
end;
