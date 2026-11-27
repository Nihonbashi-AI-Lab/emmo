"""Open a copied message in a separate, unsent revision draft."""
import unittest

from playwright.sync_api import expect, sync_playwright
from test_rendered_selection import open_draft


class ClipboardShortcut(unittest.TestCase):
    sample = "  明日の会議は何時ですか？\r\n\r\n**確認** 📝\r\n"

    def test_open_review_preserve_live_document_save_and_read_only_once(self):
        driver = "clipboard-launch.cjs"
        with sync_playwright() as client, open_draft("編集前", menu_driver=driver, playwright=client) as (first, original, _):
            first.locator("#paper p").click()
            first.locator("#paper textarea").fill("未保存の本文")
            self.assertFalse((original.parent / "profile/reads").exists())
            with open_draft("別のファイル", menu_driver=driver, launch_args=("--review-clipboard",), playwright=client) as (page, other, _):
                profile = other.parent / "profile"
                expect(page.locator("#instruction")).to_be_focused()
                self.assertEqual(page.locator("#excerpt").text_content(), self.sample)
                expect(page.locator("#scope")).to_have_value("all")
                expect(page.locator("#send")).to_be_disabled()
                expect(page.locator("#status")).to_contain_text("未保存")
                page.locator("#instruction").fill("構造化して")
                expect(page.locator("#send")).to_be_enabled()
                self.assertFalse((profile / "unexpected-send").exists())
                self.assertIsNone(page.evaluate("window.memo.initial()"))
                self.assertEqual((profile / "reads").read_text(), "1")
                page.keyboard.press("Control+s")
                expect(page.locator("#status")).not_to_contain_text("未保存")
                self.assertEqual((profile / "取り込んだ原稿.md").read_bytes(), self.sample.encode())
                self.assertEqual(other.read_text(encoding="utf-8"), "別のファイル")
            self.assertEqual(first.evaluate("body()"), "未保存の本文")
            self.assertEqual(original.read_text(encoding="utf-8"), "編集前")

    def test_no_text_unavailable_or_oversize_has_no_sendable_draft(self):
        for flag, message in [("--empty-fixture", "文章がありません"), ("--space-fixture", "文章がありません"),
                              ("--error-fixture", "読み取れません"), ("--long-fixture", "20万文字")]:
            with self.subTest(flag=flag), open_draft("別のファイル", menu_driver="clipboard-launch.cjs",
                    launch_args=("--review-clipboard", flag)) as (page, other, _):
                expect(page.locator("#error")).to_contain_text(message)
                expect(page.locator("#proposal")).to_be_hidden()
                self.assertEqual(page.evaluate("body()"), "")
                self.assertFalse((other.parent / "profile/unexpected-send").exists())
