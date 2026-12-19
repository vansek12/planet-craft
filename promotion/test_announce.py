import unittest
from unittest.mock import patch
import announce as a


def release(n):
    return dict(id=n, tag_name="v1.2.3", published_at=str(n), body="<b> & @everyone " * 500,
                draft=False, prerelease=False, assets=[dict(name="X.MSI", size=12, state="uploaded")])


class Tests(unittest.TestCase):
    def setUp(self):
        self.r = release(a.BASELINE + 1)

    def test_selection(self):
        self.assertEqual(a.select([release(a.BASELINE), self.r], False, ""), [self.r])
        self.assertEqual(a.select([self.r], True, "v1.2.3"), [self.r])
        self.r["assets"][0]["state"] = "new"
        self.assertFalse(a.select([self.r], False, ""))
        with self.assertRaises(ValueError):
            a.select([self.r], True, "unknown")

    def test_pagination(self):
        with patch.object(a, "request", side_effect=[[dict(self.r, draft=True)] * 100,
                                                     [dict(self.r, prerelease=True), self.r]]):
            self.assertEqual(list(a.releases()), [self.r])

    def test_format(self):
        t = a.compose(self.r, "telegram", "ru")["text"]
        self.assertIn("&lt;b&gt;", t)
        self.assertIn("utm_source=telegram", t)
        self.assertLess(len(t), 4096)
        d = a.compose(self.r, "discord", "en")
        self.assertEqual(d["allowed_mentions"]["parse"], [])
        self.assertIn("/en/?utm_source=discord", d["embeds"][0]["description"])

    def test_duplicate_and_uncertain_send(self):
        state = dict(sha=None, records={})
        ack = {"content": {"sha": "abc"}}
        with patch("builtins.print"), patch.object(a, "request", side_effect=[ack, {"id": "1"}, ack, ack, TimeoutError()]) as req:
            self.assertTrue(a.deliver(state, self.r, "discord", {}, "test"))
            self.assertTrue(a.deliver(state, self.r, "discord", {}, "test"))
            self.assertEqual(req.call_count, 3)
            with patch.dict(a.ENV, TELEGRAM_CHAT_ID="fixture"):
                with self.assertRaises(TimeoutError):
                    a.deliver(state, self.r, "telegram", {}, "test")
                self.assertFalse(a.deliver(state, self.r, "telegram", {}, "test"))
            self.assertEqual(req.call_count, 5)

    def test_no_publication_in_preview(self):
        with patch.dict(a.ENV, {"MODE": "workflow_dispatch", "PREVIEW": "true", "TAG": ""}, clear=True), \
                patch.object(a, "releases", return_value=[self.r]), patch.object(a, "request") as req, \
                patch("builtins.print"):
            a.main()
            req.assert_not_called()

    def test_invalid_webhook(self):
        with patch.dict(a.ENV, DISCORD_WEBHOOK_URL="https://invalid.example/api/webhooks/1/test"):
            with self.assertRaises(ValueError):
                a.destination("discord")
