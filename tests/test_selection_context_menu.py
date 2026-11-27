"""A manuscript selection survives the native context menu in Windows."""
import unittest

from playwright.sync_api import expect
from test_proposal_scope import select_visible_text
from test_rendered_selection import open_draft


def choose_revision(page):
    page.wait_for_function("() => window.hasRevisionMenuItem === true")
    page.evaluate("console.info('test: choose context revision')")
    expect(page.locator("#instruction")).to_be_focused()


class SelectionContextMenu(unittest.TestCase):
    def test_right_click_preserves_the_exact_rendered_occurrence(self):
        text = "# 二度出てくる語\r\n\r\n先頭の確認。\n\n後半の**確認**を直す。\r\n"
        with open_draft(text, menu_driver="selection-menu.cjs") as (page, draft, _):
            word = page.locator("#paper strong")
            select_visible_text(page, word, "確認")
            word.click(button="right")
            page.wait_for_function("() => window.hasRevisionMenuItem === true")
            expect(page.locator("#proposal")).to_be_hidden()
            # The native menu can take focus away from the manuscript.
            page.evaluate("getSelection().removeAllRanges()")
            choose_revision(page)
            expect(page.locator("#scope")).to_have_value("selection")
            expect(page.locator("#excerpt")).to_have_text("確認")
            at = text.rindex("確認")
            self.assertEqual(page.evaluate("proposal.range"), [at, at + 2])
            self.assertFalse(page.evaluate("Boolean(window.unexpectedRevisionRequest)"))
            self.assertEqual(draft.read_bytes(), text.encode("utf-8"))

    def test_editable_selection_retargets_the_open_request(self):
        text = "# 対象\n\n一つ目の段落。\n\n二つ目の段落。"
        with open_draft(text, menu_driver="selection-menu.cjs") as (page, draft, _):
            expect(page.locator("#paper h1")).to_have_text("対象")
            page.locator("#ask").click()
            page.locator("#instruction").fill("この一文を短く")
            page.locator("#paper p").last.click()
            editor = page.locator("#paper textarea")
            editor.press("Home")
            editor.press("Shift+End")
            editor.click(button="right", position={"x": 12, "y": 10})
            choose_revision(page)
            expect(page.locator("#scope")).to_have_value("selection")
            expect(page.locator("#excerpt")).to_have_text("二つ目の段落。")
            expect(page.locator("#instruction")).to_have_value("この一文を短く")
            self.assertFalse(page.evaluate("Boolean(window.unexpectedRevisionRequest)"))
            self.assertEqual(draft.read_bytes(), text.encode("utf-8"))


if __name__ == "__main__":
    unittest.main()
