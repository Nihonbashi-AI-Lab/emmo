# Install a Windows Shell shortcut for the current user.
[CmdletBinding()]
param([string]$ShortcutDirectory = [Environment]::GetFolderPath('DesktopDirectory'))

$ErrorActionPreference = 'Stop'
$electron = Join-Path $PSScriptRoot 'node_modules\electron\dist\electron.exe'
$icon = Join-Path $PSScriptRoot 'assets\emmo.ico'
if (-not (Test-Path -LiteralPath $electron -PathType Leaf)) {
    throw '先に eMmo のフォルダーで npm.cmd ci を実行し、npm.cmd start で一度起動してください。'
}
$folder = (Get-Item -LiteralPath $ShortcutDirectory)
if (-not $folder.PSIsContainer) { throw 'ショートカットの保存先にはフォルダーを指定してください。' }
$path = Join-Path $folder.FullName 'eMmo - コピーした文章の修正を依頼.lnk'
$previousPath = Join-Path $folder.FullName 'eMmo - コピーした文章をClaudeに依頼.lnk'
$launchArgs = '"' + $PSScriptRoot + '" --review-clipboard'
$shell = New-Object -ComObject WScript.Shell
function Test-OwnedShortcut($name) {
    $item = Get-Item -LiteralPath $name -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    $existing = $shell.CreateShortcut($name)
    return ($existing.TargetPath -eq $electron -and $existing.Arguments -eq $launchArgs)
}
$existed = Test-Path -LiteralPath $path
if ($existed -and -not (Test-OwnedShortcut $path)) {
    throw "同名の別のショートカットがあります: $path"
}
if (-not $existed -and (Test-Path -LiteralPath $previousPath) -and (Test-OwnedShortcut $previousPath)) {
    # Rename the original so Shell hotkeys, including a deliberately cleared key, survive the move.
    Rename-Item -LiteralPath $previousPath -NewName ([IO.Path]::GetFileName($path))
}
$link = $shell.CreateShortcut($path)

$link.TargetPath = $electron
$link.Arguments = $launchArgs
$link.WorkingDirectory = $PSScriptRoot
$link.IconLocation = $icon + ',0'
$link.Description = 'コピーした文章を新しい eMmo で開き、原文と修正の指示を確認できます。'
# Hotkeys belong to the user. A new link has none; an existing link keeps its choice.
$link.Save()
Write-Output $path
