"""Returning to the visible line of a tall paragraph that was being edited."""
import unittest

from playwright.sync_api import expect
from test_rendered_selection import open_draft


class ReadingAnchor(unittest.TestCase):
    def test_return_to_editing_line_and_selection(self):
        long_text = "".join(f"文{i:03}の**重要な資料**を確認して記録した。" for i in range(360))
        draft_text = f"## 最初の章\r\n\r\n別の章の原文。\n\n## 読みかけの章\n\n{long_text}\n"
        with open_draft(draft_text) as (page, draft, _):
            paragraph = page.locator("#paper p").last
            paragraph.click(position={"x": 25, "y": 10})
            editor = page.locator("#paper textarea")
            editor.evaluate("""input => {
                input.setSelectionRange(350, 368, 'backward');
                const main = input.closest('main');
                main.scrollTop += input.getBoundingClientRect().top-main.getBoundingClientRect().top+1500;
            }""")
            def reading_line():
                return editor.evaluate("""input => {
                    const point = document.caretPositionFromPoint(input.getBoundingClientRect().left+40,
                        input.closest('main').getBoundingClientRect().top+8);
                    return point.offsetNode === input ? point.offset : -1;
                }""")

            initial = reading_line()
            self.assertGreater(initial, 1000)
            page.keyboard.press("Control+Shift+o")
            page.locator("#chapter-query").fill("最初")
            page.keyboard.press("Enter")
            page.locator("#paper p").first.click()
            editor.fill("別の章で長さを変えた。")
            page.keyboard.press("Alt+ArrowLeft")
            expect(editor).to_have_value(long_text)
            self.assertEqual(reading_line(), initial)
            self.assertEqual(editor.evaluate("el => [el.selectionStart, el.selectionEnd, el.selectionDirection]"),
                             [350, 368, "backward"])
            page.keyboard.press("Control+s")
            expected = draft_text.replace("別の章の原文。", "別の章で長さを変えた。")
            expect(page.locator("#status")).not_to_contain_text("未保存")
            self.assertEqual(draft.read_bytes(), expected.encode("utf-8"))
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), draft_text)
