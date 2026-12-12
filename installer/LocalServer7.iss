; Local Server 7 — Inno Setup script
; Build:  & "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\LocalServer7.iss
; Needs:  release\LocalServer7-portable\  (produced by node scripts/package-portable.mjs)

#define AppName        "Local Server 7"
#define AppVersion     "0.1.0"
#define AppPublisher   "Olance AI"
#define AppUrl         "https://www.olance.com.bd"
#define AppExe         "LocalServer7.exe"
#define SourceDir      "..\release\LocalServer7-portable"

[Setup]
AppId={{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}
AppUpdatesURL={#AppUrl}
DefaultDirName={localappdata}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
; per-user install: no admin prompt, databases stay writable
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\release
OutputBaseFilename=LocalServer7-Setup-{#AppVersion}
SetupIconFile=..\resources\icons\app.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
Compression=lzma2/max
; ask the running app to close instead of failing on locked files
CloseApplications=yes
RestartApplications=no
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "startup";     Description: "Start Local Server 7 with Windows"; GroupDescription: "Startup:"; Flags: unchecked

[Files]
; whole portable tree: exe, runtime, app, empty bin/etc/data/www/usr
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}";                  Filename: "{app}\{#AppExe}"
Name: "{group}\Web root";                    Filename: "{app}\www"
Name: "{group}\Logs";                        Filename: "{app}\usr\logs"
Name: "{group}\Uninstall {#AppName}";        Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}";            Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; \
  ValueName: "LocalServer7"; ValueData: """{app}\{#AppExe}"" --tray"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\{#AppExe}"; Description: "Start {#AppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; runtime cache and temp scripts only — user projects and databases are kept
Type: filesandordirs; Name: "{app}\usr\cache"
Type: filesandordirs; Name: "{app}\usr\tmp"

[Code]
var
  KeepData: Boolean;

function InitializeUninstall(): Boolean;
begin
  // A silent uninstall must never wait for a dialog: keep the user's work.
  if UninstallSilent then
    KeepData := True
  else
    KeepData := MsgBox('Keep your websites (www), databases (data) and settings (usr)?',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON1) = IDYES;
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and (not KeepData) then
  begin
    DelTree(ExpandConstant('{app}\www'), True, True, True);
    DelTree(ExpandConstant('{app}\data'), True, True, True);
    DelTree(ExpandConstant('{app}\usr'), True, True, True);
  end;
end;
