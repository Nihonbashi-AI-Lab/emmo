"""Check shortcut upgrades with real Windows Shell links in a temporary folder."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
OLD = "eMmo - コピーした文章をClaudeに依頼.lnk"
NEW = "eMmo - コピーした文章の修正を依頼.lnk"


def powershell(script, **parameters):
    return subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
         "-Command", "$ErrorActionPreference = 'Stop'\n" + script],
        cwd=ROOT, env={**os.environ, **parameters}, capture_output=True,
    )


def make_link(name, directory, key, owned):
    command = """
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($env:TEST_LINK)
    $dir = (Get-Location).Path
    $link.TargetPath = if ($env:TEST_OWNED -eq 'yes') { Join-Path $dir 'node_modules/electron/dist/electron.exe' }
                       else { Join-Path $PSHOME 'powershell.exe' }
    $link.Arguments = '"' + $dir + '" --review-clipboard'
    $link.Hotkey = $env:TEST_HOTKEY
    $link.Save()
    """
    powershell(command, TEST_LINK=str(directory / name), TEST_HOTKEY=key,
               TEST_OWNED="yes" if owned else "no").check_returncode()


def install(directory):
    return powershell("& ./install-review-shortcut.ps1 -ShortcutDirectory $env:TEST_FOLDER",
                      TEST_FOLDER=str(directory))


class ShortcutInstall(unittest.TestCase):
    def test_new_shortcut_opens_the_clipboard_review_without_claiming_a_hotkey(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            install(directory).check_returncode()
            self.assertEqual(sorted(p.name for p in directory.iterdir()), [NEW])
            verify = r"""
            $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:TEST_LINK)
            $dir = (Get-Location).Path
            if ($link.Hotkey) { throw 'Unexpected hotkey' }
            if ($link.TargetPath -ne (Join-Path $dir 'node_modules\electron\dist\electron.exe')) { throw 'Unexpected target' }
            if ($link.Arguments -ne ('"' + $dir + '" --review-clipboard')) { throw 'Unexpected arguments' }
            """
            powershell(verify, TEST_LINK=str(directory / NEW)).check_returncode()

    def test_migrates_the_installed_shortcut_and_preserves_the_chosen_key(self):
        for key in ("ALT+C", "CTRL+ALT+E", "CTRL+ALT+J", ""):
            with self.subTest(key=key), tempfile.TemporaryDirectory() as folder:
                directory = Path(folder)
                make_link(OLD, directory, key, owned=True)
                read_key = "(New-Object -ComObject WScript.Shell).CreateShortcut($env:TEST_LINK).Hotkey"
                before = powershell(read_key, TEST_LINK=str(directory / OLD))
                before.check_returncode()
                install(directory).check_returncode()
                install(directory).check_returncode()
                self.assertEqual(sorted(p.name for p in directory.iterdir()), [NEW])
                after = powershell(read_key, TEST_LINK=str(directory / NEW))
                after.check_returncode()
                self.assertEqual(after.stdout, before.stdout)

    def test_leaves_a_foreign_link_intact_even_if_it_has_the_same_argument(self):
        for name in (OLD, NEW):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as folder:
                directory = Path(folder)
                make_link(name, directory, "CTRL+ALT+J", owned=False)
                before = (directory / name).read_bytes()
                result = install(directory)
                if name == NEW:
                    self.assertNotEqual(result.returncode, 0)
                else:
                    result.check_returncode()
                    self.assertTrue((directory / NEW).is_file())
                self.assertEqual((directory / name).read_bytes(), before)
