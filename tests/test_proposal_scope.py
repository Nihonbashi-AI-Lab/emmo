"""Exercise the Claude request preview locally, without starting Claude."""
import time
import unittest

from playwright.sync_api import expect
from test_rendered_selection import open_draft


def select_visible_text(page, locator, word):
    """Drag between the two screen positions in a single rendered text node."""
    locator.scroll_into_view_if_needed()
    points = locator.evaluate("""(el, word) => {
        const node = el.firstChild, start = node.textContent.indexOf(word);
        if (start < 0) throw new Error('Text is absent from fixture');
        return [start, start + word.length].map(offset => {
            const r = new Range();
            r.setStart(node, offset); r.collapse(true);
            const box = r.getBoundingClientRect();
            return [box.left, box.top + box.height / 2];
        });
    }""", word)
    page.mouse.move(*points[0])
    page.mouse.down()
    page.mouse.move(*points[1], steps=6)
    page.mouse.up()


class ProposalScope(unittest.TestCase):
    def test_long_draft_scope_and_cancellation_of_a_pending_request(self):
        text = "# 試作メモ\n\nこの箇所だけ。\n\n" + "原稿を読み返す。\n\n" * 1100
        with open_draft(text, menu_driver="outline-cli.cjs", launch_args=("--wait-for-cancel",)) as (page, draft, _):
            expect(page.locator("#paper h1")).to_have_text("試作メモ")
            page.locator("#ask").click()
            note, scope = page.locator("#long-scope-note"), page.locator("#scope")
            expect(scope).to_have_value("all")
            expect(note).to_be_visible()
            select_visible_text(page, page.locator("#paper p").first, "この箇所")
            expect(scope).to_have_value("selection")
            expect(note).to_be_hidden()
            expect(page.locator("#excerpt")).to_have_text("この箇所")
            scope.select_option("all")
            expect(note).to_be_visible()
            page.locator("#instruction").fill("読みやすくして")
            page.locator("#send").click()
            expect(page.locator("#revision-status")).to_contain_text("修正案を待っています")
            expect(page.locator("#send")).to_be_disabled()
            cancel = page.get_by_role("button", name="取り消す", exact=True)
            expect(cancel).to_be_enabled()

            events = draft.parent / "profile" / "revision-events"

            def wait_for_events(expected):
                deadline = time.monotonic() + 8
                while time.monotonic() < deadline:
                    if events.exists() and events.read_text().splitlines() == expected:
                        return
                    time.sleep(.05)
                self.fail(f"Expected {expected}, got {events.read_text() if events.exists() else []}")

            wait_for_events(["started"])
            cancel.click()
            expect(page.locator("#proposal")).to_be_hidden()
            wait_for_events(["started", "cancelled"])
            page.locator("#ask").click()
            expect(page.locator("#send")).to_be_disabled()
            self.assertEqual(page.evaluate("body()"), text)
            self.assertEqual(draft.read_bytes(), text.encode("utf-8"))
            self.assertEqual(events.read_text().splitlines(), ["started", "cancelled"])

    def test_whole_draft_and_select_all_in_separate_controls(self):
        text = "\r\n# 原稿\r\n\r\n一つ目の**要点**。\n\n二つ目の要点。\r\n"
        with open_draft(text) as (page, draft, _):
            expect(page.locator("#paper h1")).to_have_text("原稿")
            page.locator("#ask").click()
            expect(page.get_by_role("button", name="送信", exact=True)).to_have_accessible_description(
                "表示中の原文と指示を、Claude Code で設定した AI サービスへ送信します。ご契約に応じた料金がかかるか、利用枠を消費します。")
            expect(page.locator("#scope")).to_have_value("all")
            self.assertEqual(page.locator("#excerpt").text_content(), text)

            instruction = page.locator("#instruction")
            instruction.fill("確認用の指示")
            instruction.press("Control+a")
            self.assertEqual(instruction.evaluate(
                "e => e.value.slice(e.selectionStart, e.selectionEnd)"), "確認用の指示")
            page.keyboard.insert_text("読みやすく")
            expect(instruction).to_have_value("読みやすく")

            page.locator("#scope").select_option("selection")
            self.assertEqual(page.locator("#excerpt").text_content(), "")
            expect(page.locator("#send")).to_be_disabled()

            # The panel is open and focus has left both textareas.
            page.locator("#panel-title").click()
            page.keyboard.press("Control+a")
            self.assertEqual(page.evaluate("documentSelection()"), [0, len(text)])
            self.assertNotIn("原稿の修正を依頼", page.evaluate("getSelection().toString()"))
            page.wait_for_function("(text) => document.getElementById('excerpt').textContent === text", arg=text)
            expect(page.locator("#send")).to_be_enabled()
            self.assertEqual(draft.read_bytes(), text.encode("utf-8"))

    def test_reselect_while_panel_open_and_override_the_scope(self):
        text = "# 文章\r\n\r\n一つ目には**対象**があります。\r\n\r\n二つ目にも対象があります。\r\n"
        with open_draft(text) as (page, _, _):
            first = page.locator("#paper strong")
            select_visible_text(page, first, "対象")
            page.locator("#ask").click()
            scope, excerpt = page.locator("#scope"), page.locator("#excerpt")
            expect(scope).to_have_value("selection")
            self.assertEqual(page.evaluate("proposal.range"), [text.index("対象"), text.index("対象") + 2])
            page.locator("#instruction").fill("ここだけ直す")

            last = page.locator("#paper p").last
            select_visible_text(page, last, "対象")
            position = text.rindex("対象")
            expect(scope).to_have_value("selection")
            page.wait_for_function("([a,b]) => proposal.range?.[0] === a && proposal.range?.[1] === b",
                                   arg=[position, position + 2])
            self.assertEqual(excerpt.text_content(), "対象")
            scope.select_option("paragraph")
            expect(excerpt).to_have_text("二つ目にも対象があります。")
            scope.select_option("all")
            self.assertEqual(excerpt.text_content(), text)
            page.locator("#instruction").focus()
            expect(scope).to_have_value("all")
            # An intentional second drag over the very same occurrence overrides "all".
            select_visible_text(page, last, "対象")
            expect(scope).to_have_value("selection")
            expect(excerpt).to_have_text("対象")
            self.assertEqual(page.evaluate("proposal.range"), [position, position + 2])
            excerpt.click()
            page.keyboard.press("Control+a")
            self.assertEqual(page.evaluate("getSelection().toString()"), "対象")
            self.assertEqual(page.evaluate("proposal.range"), [position, position + 2])
            expect(page.locator("#instruction")).to_have_value("ここだけ直す")
            expect(page.locator("#send")).to_be_enabled()

    def test_unmappable_selection_cannot_silently_send_the_draft(self):
        text = "# 文章\n\n原文には A&amp;B があります。\n\n外側の段落。"
        with open_draft(text) as (page, _, _):
            select_visible_text(page, page.locator("#paper p").first, "A&B")
            page.keyboard.press("Control+Shift+k")
            page.locator("#instruction").fill("この箇所だけ")
            self.assertEqual(page.locator("#excerpt").text_content(), "")
            expect(page.locator("#send")).to_be_disabled()
            page.locator("#scope").select_option("all")
            self.assertEqual(page.locator("#excerpt").text_content(), text)
            expect(page.locator("#send")).to_be_enabled()


if __name__ == "__main__":
    unittest.main()
