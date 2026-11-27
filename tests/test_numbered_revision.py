"""Use the app's Send, review, save and undo actions with a local stand-in for Claude."""
import unittest

from playwright.sync_api import expect
from test_rendered_selection import open_draft


class NumberedRevision(unittest.TestCase):
    def test_selected_questions_become_five_items_without_changing_the_surrounding_text(self):
        items = ["この呼称は一般的ですか？", "予算はどうしますか？（例：12万円）",
                 "期間はどのくらいですか？（例：2か月＋4か月）", "分担は２：１ですか？", "紹介分は８％ですか？"]
        source = "".join(n + "）" + item for n, item in zip("１２３４５", items))
        prefix, suffix = "範囲の外。", "範囲の外の結び。\r\n"
        with open_draft(prefix + source + suffix, menu_driver="outline-cli.cjs") as (page, draft, _):
            paragraph = page.locator("#paper p")
            paragraph.wait_for()
            paragraph.evaluate("""(el, text) => {
                const node = el.firstChild, start = node.data.indexOf(text), r = new Range();
                r.setStart(node,start); r.setEnd(node,start+text.length);
                getSelection().removeAllRanges(); getSelection().addRange(r);
            }""", source)
            page.keyboard.press("Control+Shift+k")
            expect(page.locator("#excerpt")).to_have_text(source)
            page.locator("#instruction").fill("構造化して")
            page.locator("#send").click()
            expect(page.locator("#revision-status")).to_contain_text("原文の5項目に見出し")
            self.assertEqual(draft.read_bytes(), (prefix + source + suffix).encode())
            page.locator("#mark-all").click()
            page.locator("#accept").click()
            page.locator("#paper textarea").press("Escape")
            page.keyboard.press("Control+s")
            expect(page.locator("#status")).not_to_contain_text("未保存")
            expect(page.locator("#paper > .block > ol > li")).to_have_count(5)
            self.assertEqual(page.locator("#paper li strong").all_text_contents(), ["呼称", "料金", "日程", "分担", "紹介"])
            self.assertEqual(page.locator("#paper li p:last-child").all_text_contents(), items)
            saved = draft.read_bytes()
            self.assertTrue(saved.startswith((prefix + "\r\n\r\n1. ").encode()))
            self.assertTrue(saved.endswith(("\r\n\r\n" + suffix).encode()))
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), prefix + source + suffix)


if __name__ == "__main__":
    unittest.main()
