; Inno Setup 6.3 or later. PayloadDir, AppVersion and BuildDir are supplied by the build.
#define DesktopAppId "eMmo.Desktop"
#define DocumentProgId "eMmo.Desktop.Document"

[Setup]
AppId={#DesktopAppId}
AppName=eMmo
AppVersion={#AppVersion}
AppPublisher=eMmo contributors
DefaultDirName={localappdata}\Programs\eMmo
DefaultGroupName=eMmo
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
ChangesAssociations=yes
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\eMmo.exe
SetupIconFile=..\assets\emmo.ico
VersionInfoVersion={#AppVersion}
OutputDir={#BuildDir}
OutputBaseFilename=eMmo-Setup-{#AppVersion}-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"

[Files]
Source: "{#PayloadDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
; When retiring installed files, add their exact old paths to [InstallDelete].
; Never recursively clear {app}: the user may have saved a manuscript there.

[Icons]
Name: "{group}\eMmo"; Filename: "{app}\eMmo.exe"; WorkingDir: "{app}"; AppUserModelID: "eMmo.Editor"; Check: not FileExists(ExpandConstant('{group}\eMmo.lnk'))
Name: "{group}\コピーした文章の修正を依頼"; Filename: "{app}\eMmo.exe"; Parameters: "--review-clipboard"; WorkingDir: "{app}"; Check: not FileExists(ExpandConstant('{group}\コピーした文章の修正を依頼.lnk'))

[Registry]
; Only our own ProgID and its Open With values are installer-owned. A separate
; source checkout can keep its launcher and associations alongside the packaged app.
Root: HKCU; Subkey: "Software\Classes\{#DocumentProgId}"; ValueType: string; ValueData: "eMmo 文書"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\{#DocumentProgId}\Application"; ValueType: string; ValueName: "ApplicationName"; ValueData: "eMmo"
Root: HKCU; Subkey: "Software\Classes\{#DocumentProgId}\DefaultIcon"; ValueType: string; ValueData: """{app}\eMmo.exe"",0"
Root: HKCU; Subkey: "Software\Classes\{#DocumentProgId}\shell\open\command"; ValueType: string; ValueData: """{app}\eMmo.exe"" ""%1"""
Root: HKCU; Subkey: "Software\Classes\.md\OpenWithProgids"; ValueType: string; ValueName: "{#DocumentProgId}"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\.txt\OpenWithProgids"; ValueType: string; ValueName: "{#DocumentProgId}"; ValueData: ""; Flags: uninsdeletevalue

[Run]
Filename: "{app}\eMmo.exe"; Description: "eMmo を起動する"; Flags: nowait postinstall skipifsilent

[Code]
const
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#DesktopAppId}_is1';

function DirectoryHasEntries(const Directory: String): Boolean;
var
  Entry: TFindRec;
begin
  Result := False;
  if FindFirst(AddBackslash(Directory) + '*', Entry) then
    try
      repeat
        if (Entry.Name <> '.') and (Entry.Name <> '..') then
        begin
          Result := True;
          Break;
        end;
      until not FindNext(Entry);
    finally
      FindClose(Entry);
    end;
end;

function AppFileInUse: Boolean;
var
  FileName: String;
  Probe: TFileStream;
begin
  FileName := ExpandConstant('{app}\eMmo.exe');
  Result := False;
  if FileExists(FileName) then
  begin
    try
      { Windows denies write access while the executable image is running. }
      Probe := TFileStream.Create(FileName, fmOpenReadWrite or fmShareDenyNone);
      Probe.Free;
    except
      Result := True;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Destination, InstalledDir, InstalledVersion: String;
  Installed, Candidate: Int64;
begin
  Result := '';
  Destination := ExpandConstant('{app}');
  if RegQueryStringValue(HKCU, UninstallKey, 'InstallLocation', InstalledDir) then
  begin
    if CompareText(RemoveBackslashUnlessRoot(InstalledDir), RemoveBackslashUnlessRoot(Destination)) <> 0 then
      Result := '更新には、既にインストールされている eMmo と同じフォルダーを指定してください。';
  end
  else if DirectoryHasEntries(Destination) then
    Result := 'インストール先には既にファイルがあります。初回は空のフォルダーを指定してください。';
  if Result <> '' then Exit;

  if RegQueryStringValue(HKCU, UninstallKey, 'DisplayVersion', InstalledVersion) and StrToVersion(InstalledVersion, Installed) and
      StrToVersion('{#AppVersion}', Candidate) and (ComparePackedVersion(Installed, Candidate) > 0) then
    Result := 'このPCには、より新しい eMmo ' + InstalledVersion + ' がインストールされています。'
  else if AppFileInUse then
    Result := 'eMmo のファイルを更新できません。開いている原稿を保存し、eMmo をすべて閉じてから再試行してください。';
end;

function InitializeUninstall: Boolean;
begin
  Result := not AppFileInUse;
  if not Result then
    SuppressibleMsgBox('開いている原稿を保存し、eMmo をすべて閉じてからアンインストールしてください。',
      mbInformation, MB_OK, IDOK);
end;
