# Register eMmo in the current user's Open With list. Run again after moving the project.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $electron -PathType Leaf)) {
    throw 'Install dependencies (npm ci) and start eMmo (npm start) once before registering.'
}
$install = Join-Path $env:LOCALAPPDATA 'Programs\MarkdownMemo'
[IO.Directory]::CreateDirectory($install) | Out-Null
$launcher = Join-Path $install 'eMmo.exe'
$icon = Join-Path $root 'assets\emmo.ico'
$temp = New-Item -ItemType Directory (Join-Path $env:TEMP ("emmo-register-" + [guid]::NewGuid()))
try {
    $source = @"
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
[assembly: AssemblyTitle("eMmo")]
[assembly: AssemblyDescription("eMmo")]
[assembly: AssemblyProduct("eMmo")]
class Launcher {
    [STAThread] static void Main(string[] args) {
        try {
            string root = @"$($root.Replace('"','""'))";
            string electron = @"$($electron.Replace('"','""'))";
            string arguments = "\"" + root + "\"";
            if (args.Length > 0) arguments += " \"" + Path.GetFullPath(args[0]) + "\"";
            Process.Start(new ProcessStartInfo(electron, arguments) {
                UseShellExecute = false, WorkingDirectory = root
            });
        } catch (Exception e) { MessageBox.Show(e.Message, "eMmo"); }
    }
}
"@
    $cs = Join-Path $temp.FullName 'Launcher.cs'
    $exe = Join-Path $temp.FullName 'eMmo.exe'
    [IO.File]::WriteAllText($cs, $source, [Text.UTF8Encoding]::new($true))
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    & $compiler /nologo /target:winexe /reference:System.Windows.Forms.dll "/win32icon:$icon" "/out:$exe" $cs
    if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed.' }
    Copy-Item -LiteralPath $exe -Destination $launcher -Force
} finally {
    foreach ($name in 'Launcher.cs','eMmo.exe') {
        $item = Join-Path $temp.FullName $name
        if (Test-Path -LiteralPath $item) { Remove-Item -LiteralPath $item }
    }
    [IO.Directory]::Delete($temp.FullName)
}

function Set-ClassValue($subkey, $name, $value) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\Classes\$subkey")
    try { $key.SetValue($name, $value, [Microsoft.Win32.RegistryValueKind]::String) }
    finally { $key.Dispose() }
}
$command = '"' + $launcher + '" "%1"'
foreach ($class in 'eMmo.Markdown','eMmo.Text','Applications\eMmo.exe') {
    Set-ClassValue "$class\shell\open\command" '' $command
    Set-ClassValue "$class\DefaultIcon" '' ('"' + $launcher + '",0')
}
Set-ClassValue 'eMmo.Markdown' '' 'eMmo Markdown'
Set-ClassValue 'eMmo.Markdown\Application' 'ApplicationName' 'eMmo'
Set-ClassValue 'eMmo.Text' '' 'eMmo Text'
Set-ClassValue 'eMmo.Text\Application' 'ApplicationName' 'eMmo'
Set-ClassValue 'Applications\eMmo.exe' 'FriendlyAppName' 'eMmo'
Set-ClassValue 'Applications\eMmo.exe\SupportedTypes' '.md' ''
Set-ClassValue 'Applications\eMmo.exe\SupportedTypes' '.txt' ''
Set-ClassValue '.txt\OpenWithProgids' 'eMmo.Text' ''
Set-ClassValue '.md\OpenWithProgids' 'eMmo.Markdown' ''
Add-Type -Namespace Emmo -Name ShellNotify -MemberDefinition '[System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern void SHChangeNotify(int ev, uint flags, System.IntPtr a, System.IntPtr b);'
[Emmo.ShellNotify]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
