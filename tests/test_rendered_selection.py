"""Windows editor regression tests using local drafts and the offline review demo."""
from contextlib import contextmanager, nullcontext
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

from playwright.sync_api import expect, sync_playwright


@contextmanager
def open_draft(text, *, menu_driver=None, filename="選択テスト.md", launch_args=(), playwright=None):
    root = Path(__file__).resolve().parents[1]
    electron = root / "node_modules/electron/dist/electron.exe"
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        draft = folder / filename
        draft.write_bytes(text.encode("utf-8"))
        profile = folder / "profile"
        entry = root / "tests" / menu_driver if menu_driver else root
        proc = subprocess.Popen([electron, f"--user-data-dir={profile}",
                                 "--remote-debugging-port=0", entry, draft, *launch_args])
        try:
            port = profile / "DevToolsActivePort"
            deadline = time.monotonic() + 15
            while not port.exists() and time.monotonic() < deadline and proc.poll() is None:
                time.sleep(.05)
            with (nullcontext(playwright) if playwright else sync_playwright()) as client:
                browser = client.chromium.connect_over_cdp(
                    "http://localhost:" + port.read_text().splitlines()[0])
                page = browser.contexts[0].pages[0]
                try:
                    yield page, draft, proc.pid
                finally:
                    # The only file passed to this instance is a disposable fixture.
                    if not page.is_closed():
                        page.evaluate("window.onbeforeunload = null")
                        page.close()
        finally:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.wait(timeout=5)


class SelectedMarkdown(unittest.TestCase):
    def test_visible_text_with_duplicate_markdown_syntax(self):
        text = "![図](図.png)図\n\n1. 1\n\n```js\njs\n```\n\n同じ **同じ** 同じ\n"
        with open_draft(text) as (page, draft, _):
            page.locator("#paper strong").wait_for()
            for selector, word, position in [
                ("p", "図", text.index(")図") + 1),
                ("li", "1", text.index(". 1") + 2),
                ("code", "js", text.index("\njs\n") + 1),
                ("strong", "同じ", text.index("**同じ") + 2),
            ]:
                with self.subTest(selector=selector):
                    page.locator("#paper " + selector).first.evaluate("""(el,word) => {
                        const node = [...el.childNodes].find(n => n.nodeType === 3 && n.data.includes(word));
                        const range = new Range();
                        range.setStart(node,node.data.indexOf(word));
                        range.setEnd(node,node.data.indexOf(word)+word.length);
                        getSelection().removeAllRanges(); getSelection().addRange(range);
                    }""", word)
                    page.keyboard.press("Control+Shift+k")
                    self.assertEqual(page.locator("#scope").input_value(), "selection")
                    self.assertEqual(page.locator("#excerpt").text_content(), word)
                    self.assertEqual(page.evaluate("proposal.range"), [position, position + len(word)])
                    page.locator("#dismiss").click()
            self.assertEqual(draft.read_bytes(), text.encode("utf-8"))

    def test_help_demo_accepts_first_and_third_changes_as_one_edit(self):
        with open_draft("# テスト原稿\n", menu_driver="help-menu.cjs") as (page, _, _):
            expect(page.locator("#paper h1")).to_have_text("テスト原稿")
            # Signal only this instance's test driver, after the draft has loaded.
            page.evaluate("console.info('test: open offline review from Help')")

            expect(page.locator("#change-pos")).to_have_text("変更 1 / 3")
            original = page.evaluate("body()")
            include = page.get_by_role("checkbox", name="この変更を採用")
            include.check()
            markers = page.locator(".comparison .chosen-change")
            expect(markers.first).to_be_visible()
            self.assertEqual(markers.first.evaluate("el => getComputedStyle(el,'::before').content"), '"✓"')
            removed = page.locator(".comparison del").first
            expect(removed).to_have_css("text-decoration-line", "line-through")
            expect(page.locator(".comparison ins").first).to_have_css("text-decoration-line", "underline")
            light_ink = removed.evaluate("el => getComputedStyle(el).color")
            page.evaluate("console.info('test: switch to dark')")
            expect(removed).not_to_have_css("color", light_ink)
            expect(markers.first).to_be_visible()
            page.get_by_role("button", name="次の変更").click()
            expect(page.locator("#change-pos")).to_have_text("変更 2 / 3")
            expect(include).not_to_be_checked()
            page.get_by_role("button", name="次の変更").click()
            expect(page.locator("#change-pos")).to_have_text("変更 3 / 3")
            include.check()
            page.get_by_role("button", name="2件を原稿に反映").click()
            expect(page.locator("#proposal")).to_be_hidden()
            expected = original.replace("午前十時です", "午前十時半です").replace("一階のラウンジ", "二階のラウンジ")
            self.assertIn("午前十時半です", expected)
            self.assertIn("三冊お持ちください", expected)
            self.assertIn("二階のラウンジ", expected)
            self.assertEqual(page.evaluate("body()"), expected)

            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), original)


if __name__ == "__main__":
    unittest.main()
