"""Chapter navigation in the Windows editor, with an editable local manuscript."""
import unittest

from playwright.sync_api import expect
from test_rendered_selection import open_draft


def long_manuscript():
    chapters = []
    for number in range(1, 41):
        name = f"第{number}章　展示の記録"
        paragraphs = [f"{number}章の{row}番目のメモ。展示する本と資料を確かめた。"
                      for row in range(1, 11)]
        if number == 4:
            paragraphs[0] = "展示台の本を明日入れ替える。"
        if number == 30:
            paragraphs[5] = "この棚から読み返す。" + "資料を順に開き、展示の様子を書き留めた。" * 15
        chapters.append(f"## {name}\r\n\r\n" + "\n\n".join(paragraphs))
    return "\ufeff" + "\r\n\r\n".join(chapters) + "\r\n"


def paragraph_at_top(page, prefix):
    paragraph = page.locator("#paper p").filter(has_text=prefix)
    # Start partway down the paragraph, rather than at a section boundary.
    paragraph.evaluate("""el => {
        el.scrollIntoView({block: 'start'});
        document.querySelector('main').scrollTop += 17;
    }""")
    return paragraph


def top_in_manuscript(paragraph):
    return paragraph.evaluate("""el =>
        el.getBoundingClientRect().top - el.closest('main').getBoundingClientRect().top""")


class ChapterNavigation(unittest.TestCase):
    def test_edit_an_earlier_chapter_and_return_to_the_same_paragraph(self):
        original = long_manuscript()
        old = "展示台の本を明日入れ替える。"
        new = "展示台の本は、" + "担当者が照合した資料と貸出記録を確認し、" * 8 + "来週入れ替える。"
        with open_draft(original) as (page, draft, _):
            home = paragraph_at_top(page, "この棚から読み返す。")
            before = top_in_manuscript(home)
            page.locator("#open-outline").click()
            dialog = page.locator("#chapter-dialog")
            dialog.locator("input").fill("第4章")
            dialog.locator("input").press("Enter")
            expect(dialog).to_be_hidden()
            heading = page.get_by_role("heading", name="第4章　展示の記録", exact=True)
            expect(heading).to_be_in_viewport()
            expect(home).not_to_be_in_viewport()

            page.get_by_text(old, exact=True).click()
            editor = page.locator("#paper textarea")
            expect(editor).to_have_value(old)
            editor.fill(new)
            expect(page.locator("#status")).to_contain_text("未保存")
            page.locator("#return-reading").click()
            self.assertAlmostEqual(top_in_manuscript(home), before, delta=4)
            expect(page.locator("#status")).to_contain_text("未保存")
            self.assertEqual(draft.read_bytes(), original.encode("utf-8"))
            page.keyboard.press("Control+s")
            expect(page.locator("#status")).not_to_contain_text("未保存")
            self.assertEqual(draft.read_bytes(), original.replace(old, new).encode("utf-8"))
            page.reload()
            expect(page.locator("#paper p").filter(has_text=new)).to_have_count(1)

    def test_cancelling_the_outline_and_returning_from_text_search(self):
        original = long_manuscript()
        with open_draft(original) as (page, draft, _):
            home = paragraph_at_top(page, "この棚から読み返す。")
            before = top_in_manuscript(home)
            page.keyboard.press("Control+Shift+o")
            dialog = page.locator("#chapter-dialog")
            dialog.locator("input").fill("存在しない見出し")
            page.keyboard.press("Escape")
            expect(dialog).to_be_hidden()
            self.assertAlmostEqual(top_in_manuscript(home), before, delta=4)

            page.keyboard.press("Control+f")
            page.locator("#query").fill("展示台の本を明日入れ替える。")
            page.keyboard.press("Escape")
            expect(page.locator("#paper textarea")).to_have_value("展示台の本を明日入れ替える。")
            expect(home).not_to_be_in_viewport()
            page.keyboard.press("Alt+ArrowLeft")
            self.assertAlmostEqual(top_in_manuscript(home), before, delta=4)
            self.assertEqual(draft.read_bytes(), original.encode("utf-8"))

    def test_two_jumps_with_identically_named_headings_can_be_retraced(self):
        original = long_manuscript().replace("第4章　展示の記録", "当日の当番").replace(
            "第20章　展示の記録", "当日の当番")
        with open_draft(original) as (page, _, _):
            home = paragraph_at_top(page, "この棚から読み返す。")
            before = top_in_manuscript(home)
            dialog = page.locator("#chapter-dialog")
            page.locator("#open-outline").click()
            dialog.locator("#chapter-query").fill("当日の当番")
            choices = dialog.get_by_role("option")
            expect(choices).to_have_count(2)
            choices.nth(1).click()
            second = page.get_by_role("heading", name="当日の当番", exact=True).nth(1)
            expect(second).to_be_in_viewport()
            second_top = top_in_manuscript(second)

            page.locator("#open-outline").click()
            dialog.locator("#chapter-query").fill("当日の当番")
            choices.first.click()
            first = page.get_by_role("heading", name="当日の当番", exact=True).first
            expect(first).to_be_in_viewport()
            page.locator("#return-reading").click()
            self.assertAlmostEqual(top_in_manuscript(second), second_top, delta=4)
            page.locator("#return-reading").click()
            self.assertAlmostEqual(top_in_manuscript(home), before, delta=4)


if __name__ == "__main__":
    unittest.main()
