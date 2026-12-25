import unittest
import base64
import json
import io
from contextlib import redirect_stdout
import stats
from unittest.mock import patch
import announce as a


def release(n):
    return dict(id=n, tag_name="v1.2.3", published_at=(a.BASELINE_PUBLISHED if n <= a.BASELINE else "2026-12-26T00:00:00Z"), body="<b> & @everyone " * 500,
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
        self.assertIn("https://github.com/" + a.REPO + "/releases/download/v1.2.3/X.MSI", t)
        self.assertLess(len(t), 4096)
        d = a.compose(self.r, "discord", "en")
        self.assertEqual(d["allowed_mentions"]["parse"], [])
        self.assertIn("/en/?utm_source=discord", d["embeds"][0]["description"])
        self.assertIn("/releases/download/v1.2.3/X.MSI", d["embeds"][0]["description"])

    def test_duplicate_and_uncertain_send(self):
        state = dict(sha="first", records={})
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

    def test_baseline_and_exact_manual(self):
        older = dict(self.r, published_at=a.BASELINE_PUBLISHED)
        self.assertEqual(a.select([older], False, ""), [])
        self.assertEqual(a.select([older], True, "", preview=True), [older])
        for r, tag in [(older, older["tag_name"]), (self.r, "")]:
            with self.assertRaises(ValueError):
                a.select([r], True, tag)
        self.assertEqual(a.select([self.r], True, self.r["tag_name"]), [self.r])

    def test_ledger_fail_closed_and_preserve_existing(self):
        old = {"490368146-telegram": "sent", "490368146-discord": "sent"}
        def envelope(data):
            return {"sha": "abc", "content": base64.b64encode(json.dumps(data).encode()).decode()}
        duplicate = {"sha":"abc","content":base64.b64encode(b'{"1-discord":"sent","1-discord":"rejected"}').decode()}
        for data in [None, duplicate, envelope({"invalid": "sent"}), envelope({"1-discord": ["sent"]})]:
            with patch.object(a, "request", return_value=data):
                with self.assertRaises(a.LedgerError):
                    a.ledger()
        with patch.object(a, "request", side_effect=[envelope(old), {"content":{"sha":"def"}}]) as req:
            state = a.ledger()
            a.save(state, "999-discord", "pending")
            body = req.call_args.args[1]
            self.assertEqual(body["sha"], "abc")
            self.assertEqual(json.loads(base64.b64decode(body["content"])), dict(old, **{"999-discord":"pending"}))

    def test_retry_rejection_but_not_ambiguous(self):
        state = dict(sha="abc", records={})
        ack = {"content": {"sha":"new"}}
        with patch("builtins.print"), patch.object(a, "request", side_effect=[
                ack, a.RequestError(403), ack, ack, {"id":"posted"}, ack]) as req:
            with self.assertRaises(a.RequestError):
                a.deliver(state,self.r,"discord",{},"mock")
            key = f"{self.r['id']}-discord"
            self.assertEqual(state["records"][key], "rejected")
            self.assertTrue(a.deliver(state,self.r,"discord",{},"mock"))
            self.assertEqual(req.call_count, 6)

    def test_reservation_conflict_never_send(self):
        with patch.object(a, "request", side_effect=a.RequestError(409)) as req:
            with self.assertRaises(a.RequestError):
                a.deliver(dict(sha="abc", records={}), self.r, "discord", {}, "mock")
            self.assertEqual(req.call_count, 1)

    def test_readonly_checks_and_synthetic_test_confirmation(self):
        env = {"MODE":"workflow_dispatch","OPERATION":"check","CHANNEL":"both",
               "TELEGRAM_BOT_TOKEN":"123:fixture","TELEGRAM_CHAT_ID":"@fixture",
               "DISCORD_WEBHOOK_URL":"https://discord.com/api/webhooks/123/fixture"}
        with patch.dict(a.ENV,env,clear=True), patch("builtins.print"), patch.object(a,"request",side_effect=[
            {"ok":True,"result":{"id":1}}, {"ok":True,"result":{"type":"channel"}},
            {"ok":True,"result":{"status":"administrator","can_post_messages":True}},
            {"id":"1","channel_id":"2","type":1}]) as req:
            a.main()
            endpoints = [c.args[0] for c in req.call_args_list]
            self.assertTrue(all("/sendMessage" not in url and "deliveries.json" not in url for url in endpoints))
        with patch.dict(a.ENV,dict(env,OPERATION="test",PREVIEW="true"),clear=True), patch("builtins.print"), patch.object(a,"request") as req:
            a.main()
            req.assert_not_called()
        for options in [dict(CONFIRM_TEST="false",RUN_ATTEMPT="1"),dict(CONFIRM_TEST="true",RUN_ATTEMPT="2")]:
            with patch.dict(a.ENV,dict(env,OPERATION="test",PREVIEW="false",**options),clear=True), patch.object(a,"request") as req:
                with self.assertRaises(ValueError):
                    a.main()
                req.assert_not_called()
        with patch.dict(a.ENV,dict(env,OPERATION="test",PREVIEW="false",CONFIRM_TEST="true",RUN_ATTEMPT="1"),clear=True), patch("builtins.print"), patch.object(a,"request",side_effect=[
            {"ok":True,"result":{"message_id":1}},{"id":"2"}]) as req:
            a.main()
            self.assertEqual(req.call_count,2)
            self.assertEqual(req.call_args_list[0].args[1]["text"],a.TEST_TEXT)
            self.assertEqual(req.call_args_list[1].args[1]["content"],a.TEST_TEXT)

    def test_auto_disabled_missing_ledger_and_stats(self):
        for env in [{"MODE":"schedule","PREVIEW":"false"},{"MODE":"schedule","PREVIEW":"false","PROMO_ENABLED":"true"}]:
            with patch.dict(a.ENV,env,clear=True),patch.object(a,"releases",return_value=[self.r]),patch.object(a,"request",return_value=None) as req:
                if "PROMO_ENABLED" in env:
                    with self.assertRaises(a.LedgerError):
                        a.main()
                    self.assertEqual(req.call_count,1)
                else:
                    with self.assertRaises(ValueError):
                        a.main()
                    req.assert_not_called()
        # Stats count all published installers incl. prerelease, never drafts.
        items = [dict(self.r, prerelease=True),dict(self.r,draft=True)]
        assets = [{"name":"x.EXE","download_count":7},{"name":"x.msi","download_count":2},{"name":"x.zip","download_count":99}]
        with patch.object(a,"request",side_effect=[items,assets]),redirect_stdout(io.StringIO()) as out:
            self.assertEqual(stats.report(),9)
            self.assertIn("Total | 7 | 2",out.getvalue())

    def test_custom_message_exact_plain_text_and_default_payload(self):
        for channel in ("telegram", "discord"):
            for lang in ("ru", "en"):
                default = a.compose(self.r, channel, lang)
                self.assertEqual(default, a.compose(self.r, channel, lang, None))
                self.assertEqual(default, a.compose(self.r, channel, lang, ""))
        raw = '  \tПервый <safe> & "quote" #heading *literal* \\\r\n  - список\r1. text\nпоследняя  '
        canonical = raw.replace("\r\n", "\n").replace("\r", "\n")
        self.assertEqual(a.normalize_custom_message(raw), canonical)
        telegram = a.compose(self.r, "telegram", "ru", raw)
        text = telegram["text"]
        body = text.split("</b>\n", 2)[2].split("\n\n🟢", 1)[0]
        self.assertEqual(a.html.unescape(body), canonical)
        self.assertIn("&lt;safe&gt;", body)
        self.assertNotIn("@everyone", body)
        self.assertIn("/releases/download/v1.2.3/X.MSI", text)
        self.assertIn("utm_source=telegram", text)
        discord = a.compose(self.r, "discord", "en", raw)
        excerpt = discord["embeds"][0]["description"].split("**What's new**\n", 1)[1].split("\n\n🟢", 1)[0]
        self.assertEqual(a.re.sub(r"\\(.)", r"\1", excerpt), canonical)
        self.assertIn(r"\<safe\>", excerpt)
        self.assertIn(r"\#heading", excerpt)
        self.assertIn(r"  \- список", excerpt)
        self.assertIn(r"1\. text", excerpt)
        self.assertEqual(discord["allowed_mentions"], {"parse": []})
        self.assertIn("/releases/download/v1.2.3/X.MSI", discord["embeds"][0]["description"])
        self.assertIn("/en/?utm_source=discord", discord["embeds"][0]["description"])
        self.assertTrue(a.default_message(self.r, "ru").startswith("• "))
        self.assertEqual(a.default_message(dict(self.r, body=""), "en"), "See the release page for details.")

    def test_custom_message_canonical_limits_and_validation(self):
        self.assertIsNone(a.normalize_custom_message())
        self.assertIsNone(a.normalize_custom_message(""))
        valid = "😀" * 1200
        self.assertEqual(a.normalize_custom_message(valid), valid)
        for channel in ("telegram", "discord"):
            payload = a.compose(self.r, channel, "ru", valid)
            contents = payload["text"] if channel == "telegram" else payload["embeds"][0]["description"]
            self.assertLessEqual(len(contents.encode("utf-16-le")) // 2, 4096)
        for invalid in (" \n\t ", "x" * 1201, "😀" * 1201, "hello\x00", "hello\x7f",
                        "hello\x85", "hello\x9f", "https://not-allowed.invalid", "WWW.EXAMPLE",
                        "ftp://example.invalid", "@everyone", "test@example.invalid", "\ud800", 42):
            with self.subTest(case=repr(invalid)[:60]):
                with self.assertRaises(ValueError):
                    a.normalize_custom_message(invalid)
        self.assertEqual(a.normalize_custom_message(" \nkeep tabs\t and ends  "), " \nkeep tabs\t and ends  ")

    def test_custom_message_preview_equals_live_payload_and_dedupe(self):
        raw = "  Fixture <safe>\r\nLine two: *literal*  "
        env = {"MODE":"workflow_dispatch", "OPERATION":"release", "CHANNEL":"both", "LANGUAGE":"ru",
               "TAG":self.r["tag_name"], "CUSTOM_MESSAGE":raw, "PREVIEW":"true",
               "TELEGRAM_BOT_TOKEN":"123:fixture", "TELEGRAM_CHAT_ID":"@fixture",
               "DISCORD_WEBHOOK_URL":"https://discord.com/api/webhooks/123/fixture"}
        with patch.object(a, "ENV", env), patch.object(a, "releases", return_value=[self.r]), \
                patch.object(a, "request") as req, redirect_stdout(io.StringIO()) as out:
            a.main()
            req.assert_not_called()
        preview = {line.split(" ", 1)[0]: json.loads(line.split(" ", 1)[1])
                   for line in out.getvalue().splitlines() if line.startswith(("telegram {","discord {"))}
        self.assertEqual(set(preview), {"telegram", "discord"})

        records = {"490368146-telegram": "sent", "490368146-discord": "sent"}
        saved = []
        sent = {}
        sha = "fixture-original"
        def request(url, data=None, method=None, missing=False):
            nonlocal records, sha
            if url == a.API + "/contents/deliveries.json?ref=" + a.BRANCH:
                return {"sha":sha, "content":base64.b64encode(json.dumps(records).encode()).decode()}
            if url == a.API + "/contents/deliveries.json":
                self.assertEqual(method, "PUT")
                self.assertEqual(data["sha"], sha)
                records = json.loads(base64.b64decode(data["content"]))
                saved.append(records.copy())
                sha = "fixture-" + str(len(saved))
                return {"content":{"sha":sha}}
            if url.endswith("/sendMessage"):
                channel = "telegram"
                body = dict(data)
                self.assertEqual(body.pop("chat_id"), "@fixture")
                receipt = {"ok":True,"result":{"message_id":1}}
            elif url.endswith("?wait=true"):
                channel = "discord"
                body = data
                receipt = {"id":"2"}
            else:
                raise AssertionError("Unexpected mock endpoint")
            self.assertNotIn(channel, sent)
            self.assertEqual(records[f"{self.r['id']}-{channel}"], "pending")
            sent[channel] = body
            return receipt
        live = dict(env, PREVIEW="false")
        with patch.object(a, "ENV", live), patch.object(a, "releases", return_value=[self.r]), \
                patch.object(a, "request", side_effect=request), redirect_stdout(io.StringIO()):
            a.main()
        self.assertEqual(sent, preview)
        self.assertEqual(len(saved),4)
        committed = records.copy()
        changed = dict(live, CUSTOM_MESSAGE="Changed text must not resend a confirmed release")
        with patch.object(a, "ENV", changed), patch.object(a, "releases", return_value=[self.r]), \
                patch.object(a, "request", side_effect=request), redirect_stdout(io.StringIO()):
            a.main()
        self.assertEqual(records, committed)
        self.assertEqual(len(saved),4)
        self.assertEqual(records["490368146-telegram"],"sent")
        self.assertEqual(records["490368146-discord"],"sent")

    def test_custom_only_manual_release_and_historical_cutoff(self):
        env = {"MODE": "workflow_dispatch", "OPERATION":"release", "CHANNEL":"discord",
               "TAG":self.r["tag_name"], "CUSTOM_MESSAGE":"Custom body", "PREVIEW":"false"}
        attempts = [dict(env, MODE=mode, PROMO_ENABLED="true") for mode in ("release","workflow_run","schedule")]
        attempts += [dict(env, OPERATION="check"), dict(env, OPERATION="test", PREVIEW="true"),
                     dict(env, CUSTOM_MESSAGE="https://invalid.example"), dict(env, CUSTOM_MESSAGE=" \n")]
        for candidate in attempts:
            with patch.object(a, "ENV", candidate), patch.object(a,"releases") as releases_mock, \
                    patch.object(a,"request") as req:
                with self.assertRaises(ValueError):
                    a.main()
                releases_mock.assert_not_called()
                req.assert_not_called()
        historical = dict(self.r, id=a.BASELINE, published_at=a.BASELINE_PUBLISHED)
        with patch.object(a,"ENV",env), patch.object(a,"releases",return_value=[historical]), \
                patch.object(a,"request") as req:
            with self.assertRaises(ValueError):
                a.main()
            req.assert_not_called()
        with patch.object(a,"ENV",dict(env,PREVIEW="true")), patch.object(a,"releases",return_value=[historical]), \
                patch.object(a,"request") as req, redirect_stdout(io.StringIO()) as out:
            a.main()
            req.assert_not_called()
            self.assertIn("Custom body",out.getvalue())
            self.assertIn("historical; live publication blocked",out.getvalue())
