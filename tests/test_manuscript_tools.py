"""Exercise manuscript edits through the local Windows editor, without sending to Claude."""
import unittest

from playwright.sync_api import expect
from test_rendered_selection import open_draft


class ManuscriptTools(unittest.TestCase):
    def test_replace_selected_occurrences_in_a_chapter_as_one_undo(self):
        text = ("# 手順\r\n\r\n## 準備\n\n会場は会場です。\r\n\r\n"
                "> 会場の引用\n\n[会場](https://example.test/会場)\n\n"
                "### 受付\r\n\r\n会場の入口\n\n## 連絡\n\n別の会場\n")
        with open_draft("\ufeff"+text) as (page, draft, _):
            page.get_by_text("会場は会場です。", exact=True).click()
            page.keyboard.press("Control+h")
            dialog = page.locator("#replace-dialog")
            expect(dialog).to_be_visible()
            dialog.get_by_label("検索する文字").fill("会場")
            dialog.locator("select").select_option("chapter")
            rows = dialog.get_by_role("checkbox")
            expect(rows).to_have_count(5)
            rows.nth(1).check()
            rows.nth(4).check()
            dialog.get_by_label("置換後の文字").fill("会議室")
            dialog.get_by_role("button", name="2件を置換").click()
            changed = text.replace("は会場", "は会議室").replace("会場の入口", "会議室の入口")
            self.assertEqual(page.evaluate("body()"), changed)
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), text)
            page.keyboard.press("Control+y")
            page.keyboard.press("Control+s")
            expect(page.locator("#status")).not_to_contain_text("未保存")
            self.assertEqual(draft.read_bytes(), ("\ufeff"+changed).encode())

    def test_cells_keep_layout_escaped_pipes_neighbors_and_missing_columns(self):
        text = "# 表\n\n| 名称 | 値 | 備考 |\r\n| :--- | ---: | --- |\n| 東\\|西 | **10** | 旧 |\r\n| 短い |\n"
        with open_draft(text) as (page, draft, _):
            table = page.locator("#paper table")
            table.get_by_role("cell", name="東|西").click()
            field = table.locator("input")
            expect(field).to_have_value("東|西")
            field.fill("北|南")
            field.press("Tab")
            expect(field).to_have_value("**10**")
            field.fill("取り消す")
            field.press("Escape")
            expect(table.locator("strong")).to_have_text("10")
            changed = text.replace("東\\|西", "北\\|南")
            self.assertEqual(page.evaluate("body()"), changed)
            table.locator("tbody tr").last.locator("td").nth(2).click()
            field.fill("追記")
            field.press("Control+s")
            expect(page.locator("#status")).not_to_contain_text("未保存")
            updated = changed.replace("| 短い |", "| 短い | | 追記 |")
            self.assertEqual(draft.read_bytes(), updated.encode())
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), changed)
            expect(table).to_be_visible()
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), text)

    def test_replacing_edge_cells_preserves_neighbors_and_escaped_pipes(self):
        text = "> 名称 | 値 | 注記\r\n> --- | --- | ---\n> 消す | 東\\|西 | 消す\n"
        with open_draft(text) as (page, _, _):
            table = page.locator("#paper table")
            table.wait_for()
            page.keyboard.press("Control+h")
            page.locator("#replace-query").fill("消す")
            expect(page.locator("#replace-list input")).to_have_count(2)
            page.locator("#replace-all").click()
            page.locator("#replace-apply").click()
            cells = table.get_by_role("cell")
            expect(cells).to_have_text(["", "東|西", ""])
            page.keyboard.press("Control+h")
            page.locator("#replace-query").fill("東|西")
            page.locator("#replace-with").fill("北|南")
            page.locator("#replace-apply").click()
            expect(cells).to_have_text(["", "北|南", ""])
            page.keyboard.press("Control+z")
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), text)

    def test_replace_previews_more_than_one_page_of_repeated_items(self):
        text = "# 名簿\n\n" + "- 受付\n" * 205
        with open_draft(text) as (page, _, _):
            page.locator("#paper h1").wait_for()
            page.keyboard.press("Control+h")
            page.locator("#replace-query").fill("受付")
            expect(page.locator("#replace-status")).to_contain_text("205件の候補")
            page.locator("#replace-list input").first.check()
            page.get_by_role("button", name="次の候補を表示").click()
            expect(page.locator("#replace-list input")).to_have_count(120)
            page.locator("#replace-list input").nth(119).check()
            page.locator("#replace-with").fill("案内")
            page.locator("#replace-apply").click()
            items = page.locator("#paper li").all_text_contents()
            self.assertEqual([i for i,v in enumerate(items) if v == "案内"], [0, 119])

    def test_lock_allows_reading_and_one_deliberate_edit(self):
        text = "# 案内\n\n修正する段落。\n\n次の段落。"
        with open_draft(text) as (page, _, _):
            paper = page.locator("#paper")
            page.locator("#reading-lock").click()
            paper.get_by_text("修正する段落。").click()
            expect(paper.locator("textarea")).to_have_count(0)
            page.keyboard.press("Control+a")
            self.assertNotIn("修正を依頼", page.evaluate("String(getSelection())"))
            page.keyboard.press("Backspace")
            self.assertEqual(page.evaluate("body()"), text)
            page.keyboard.press("Control+f")
            page.locator("#query").fill("段落")
            expect(page.locator("#matches")).to_have_text("1 / 2")
            page.locator("#query").press("Escape")
            expect(paper.locator("textarea")).to_have_count(0)
            page.keyboard.press("Control+Shift+o")
            expect(page.locator("#chapter-dialog")).to_be_visible()
            page.keyboard.press("Escape")
            paper.get_by_text("修正する段落。").click()
            page.locator("#edit-here").click()
            field = paper.get_by_role("textbox")
            expect(field).to_have_value("修正する段落。")
            field.fill("修正済み。")
            field.press("Escape")
            paper.get_by_text("次の段落。").click()
            expect(paper.locator("textarea")).to_have_count(0)
            self.assertEqual(page.evaluate("body()"), text.replace("修正する段落。", "修正済み。"))
            page.keyboard.press("Control+/")
            expect(paper.locator("textarea")).to_have_attribute("readonly", "")
            page.keyboard.press("Control+h")
            page.locator("#replace-query").fill("修正済み")
            expect(page.locator("#replace-apply")).to_be_disabled()

    def test_edit_exact_link_and_shared_reference_without_opening_a_browser(self):
        text = ('# 出典\n\n[同名](https://example.test/a "先頭") と '
                '[同名](https://example.test/a "二番目")。\n\n'
                '[甲][ref] と [乙][ref]\n\n[ref]: https://example.test/r "注記"\n')
        with open_draft(text, menu_driver="help-menu.cjs") as (page, _, _):
            paper = page.locator("#paper")
            paper.get_by_role("link", name="同名").nth(1).click()
            field = page.locator("#link-address")
            expect(field).to_have_value("https://example.test/a")
            field.fill("https://example.test/b")
            page.locator("#link-apply").click()
            self.assertEqual(page.evaluate("body()"), text.replace('/a "二番目"', '/b "二番目"'))
            page.keyboard.press("Control+z")
            self.assertEqual(page.evaluate("body()"), text)
            page.evaluate("console.info('test: inspect links')")
            page.locator("#link-list").select_option(index=3)
            expect(page.locator("#link-note")).to_contain_text("2箇所")
            field.fill("#資料")
            page.locator("#link-apply").click()
            self.assertEqual(page.evaluate("body()"), text.replace("https://example.test/r", "#資料"))

    def test_replace_opens_from_find_at_the_matching_chapter_in_a_small_window(self):
        text = "# はじめに\n\n説明\n\n## 会場と受付\n\n受付は一階です。資料は受付にあります。"
        with open_draft(text) as (page, _, _):
            page.set_viewport_size({"width": 510, "height": 345})
            page.locator("#paper h1").wait_for()
            page.keyboard.press("Control+f")
            page.locator("#query").fill("受付")
            page.locator("#find-replace").click()
            expect(page.locator("#replace-query")).to_have_value("受付")
            page.locator("#replace-scope").select_option("chapter")
            expect(page.locator("#replace-scope option:checked")).to_contain_text("会場と受付")
            page.locator("#replace-list input").first.check()
            expect(page.locator("#replace-apply")).to_be_in_viewport()
            self.assertGreaterEqual(page.locator("#replace-list").bounding_box()["height"], 64)

    def test_plain_text_and_new_markdown(self):
        text = "# 予定\n\nあした あした"
        with open_draft(text, filename="予定.txt") as (page, draft, _):
            expect(page.locator("#plain")).to_have_attribute("aria-pressed", "true")
            page.keyboard.press("Control+h")
            page.locator("#replace-query").fill("あした")
            expect(page.locator("#replace-scope")).to_be_disabled()
            page.locator("#replace-list input").nth(1).check()
            page.locator("#replace-apply").click()
            self.assertEqual(page.evaluate("body()"), text[:-3])
            page.keyboard.press("Control+z")
            page.keyboard.press("Control+n")
            expect(page).to_have_title("無題.md — eMmo")
            expect(page.locator("#ask")).to_be_visible()
            self.assertEqual(page.evaluate("body()"), "")
            expect(page.locator("#paper textarea")).to_be_focused()
            page.keyboard.insert_text("新しい原稿")
            self.assertEqual(page.evaluate("body()"), "新しい原稿")
            self.assertEqual(draft.read_bytes(), text.encode())
