"""Planet Craft stable releases. No third-party dependencies."""
import base64
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
from urllib.parse import quote, urlencode

REPO = "vansek12/planet-craft"
API = "https://api.github.com/repos/" + REPO
SITE = "https://vansek12.github.io/planet-craft/"
BRANCH = "announcement-state"
# Verified latest published stable release at maintenance time.
BASELINE = 496692939
BASELINE_TAG = "v0.6.4"
BASELINE_PUBLISHED = "2026-12-24T22:54:17Z"
TEST_TEXT = "Тест доставки Planet Craft. Это не анонс релиза."
ENV = os.environ


class RequestError(RuntimeError):
    def __init__(self, status):
        self.status = status
        super().__init__(f"HTTP {status}")


class LedgerError(RuntimeError):
    pass


class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, data=None, method=None, missing=False):
    headers = {"Content-Type": "application/json", "User-Agent": "PlanetCraft-Releases"}
    if url.startswith(API + "/"):
        headers["Authorization"] = "Bearer " + ENV["GH_TOKEN"]
    payload = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=payload, headers=headers, method=method)
    try:
        with urllib.request.build_opener(Direct).open(req, timeout=25) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if missing and error.code == 404:
            return None
        raise RequestError(error.code) from None


def pages(endpoint):
    for page in range(1, 1001):
        batch = request(f"{endpoint}?per_page=100&page={page}")
        if not isinstance(batch, list) or len(batch) > 100:
            raise ValueError("Invalid collection")
        yield from batch
        if len(batch) < 100:
            return
    raise ValueError("Pagination limit")


def assets_for(r):
    assets = r.get("assets")
    return assets if isinstance(assets, list) and len(assets) < 30 else list(
        pages(f"{API}/releases/{int(r['id'])}/assets"))


def releases():
    for r in pages(API + "/releases"):
        if not r["draft"] and not r["prerelease"] and r.get("published_at"):
            yield dict(r, assets=assets_for(r))


def installer(a):
    name = a.get("name")
    return (isinstance(name, str) and bool(re.fullmatch(r"[a-zA-Z0-9._+() -]{1,160}", name))
            and not any(c in name for c in ("/", chr(92)))
            and all(32 <= ord(c) != 127 for c in name)
            and bool(re.search(r"\.(exe|msi)$", name, re.I))
            and a.get("state") == "uploaded" and type(a.get("size")) is int and a["size"] > 0)


def ready(r):
    return any(installer(a) for a in r["assets"])


def after_baseline(r):
    return (type(r.get("id")) is int and r["id"] > BASELINE
            and isinstance(r.get("published_at"), str)
            and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", r["published_at"]))
            and r["published_at"] > BASELINE_PUBLISHED)


def select(items, manual, tag, preview=False):
    items = sorted((r for r in items if not r.get("draft") and not r.get("prerelease") and r.get("published_at")),
                   key=lambda r: (r["published_at"], r["id"]))
    if manual:
        if not preview and not tag:
            raise ValueError("Exact tag required for live publication")
        matches = [r for r in items if not tag or r["tag_name"] == tag]
        if not matches or not ready(matches[-1]):
            raise ValueError("No matching stable release with an installer")
        if not preview and not after_baseline(matches[-1]):
            raise ValueError("Release is at or before historical cutoff")
        return matches[-1:]
    return [r for r in items if after_baseline(r) and ready(r)]


def normalize_custom_message(message=None):
    """Manual text only: canonical LF, no active links/mentions, no silent edits."""
    if message is None or message == "":
        return None
    if not isinstance(message, str):
        raise ValueError("Invalid custom message")
    value = message.replace("\r\n", "\n").replace("\r", "\n")
    if len(value) > 1200 or not value.strip():
        raise ValueError("Invalid custom message length or blank text")
    if any((ord(c) < 32 or 127 <= ord(c) <= 159) and c not in "\n\t" for c in value):
        raise ValueError("Control characters in custom message")
    if any(0xD800 <= ord(c) <= 0xDFFF for c in value):
        raise ValueError("Invalid Unicode in custom message")
    if "://" in value or "www." in value.lower() or "@" in value:
        raise ValueError("Use the automatic installer links; custom links and mentions are not allowed")
    return value


def default_message(r, lang):
    en = lang == "en"
    notes = []
    for line in (r.get("body") or "").splitlines():
        line = re.sub(r"^[#>*\s•-]+", "", line).strip()
        line = re.sub(r"\[([^]]+)\]\([^)]+\)", r"\1", line)
        line = re.sub(r"https?://\S+", "", line).strip()
        if line:
            notes.append(line[:145] + ("…" if len(line) > 145 else ""))
    excerpt = "\n".join("• " + n for n in notes[:5])
    if not excerpt:
        excerpt = "See the release page for details." if en else "Подробности на странице релиза."
    elif len(notes) > 5:
        excerpt += "\n…"
    return excerpt


def escape_custom_discord(message):
    # Escape Markdown syntax, including list markers at the start of lines.
    # This layer is protective encoding only; do not rewrite accepted prose.
    plain = re.sub(r"([\\*_~|>\x60\[\]<#])", lambda m: chr(92) + m.group(0), message)
    return re.sub(r"(?m)^([ \t]*)([-+]|[0-9]+[.)])(?=[ \t])",
                  lambda m: m.group(1) + m.group(2)[:-1] + chr(92) + m.group(2)[-1], plain)


def compose(r, channel, lang, custom_message=None):
    tag = r["tag_name"]
    if not re.fullmatch(r"[a-zA-Z0-9._+-]{1,60}", tag):
        raise ValueError("Unsupported tag")
    en = lang == "en"
    url = f"https://github.com/{REPO}/releases/tag/" + quote(tag, safe="")
    campaign = re.sub("[^a-z0-9._-]", "-", tag.lower())
    site = SITE + ("en/" if en else "") + "?" + urlencode(dict(
        utm_source=channel, utm_medium="social", utm_campaign="release-" + campaign,
        utm_content=lang + "-announcement"))
    installers = []
    for ext in (".exe", ".msi"):
        names = sorted(a["name"] for a in r["assets"]
                       if installer(a) and a["name"].lower().endswith(ext))
        if names:
            installers.append((ext[1:].upper(), f"https://github.com/{REPO}/releases/download/"
                               + quote(tag, safe="") + "/" + quote(names[0], safe="")))
    custom = normalize_custom_message(custom_message)
    excerpt = default_message(r, lang) if custom is None else custom
    title = "🪐 Planet Craft  ·  " + tag
    heading = "What's new" if en else "Что нового"
    download = "Download for Windows" if en else "Скачать для Windows"
    full = "All changes & files" if en else "Все изменения и файлы"
    if channel == "telegram":
        links = "  ·  ".join(f'<a href="{html.escape(link, quote=True)}">{label}</a>'
                             for label, link in installers)
        installer_line = f"⬇️ {links}\n" if links else ""
        return {"parse_mode": "HTML", "link_preview_options": {"is_disabled": True},
                "text": f"<b>{html.escape(title)}</b>\n\n<b>{heading}</b>\n{html.escape(excerpt)}\n\n"
                        f'🟢 <a href="{html.escape(site)}">{download}</a>\n'
                        f'{installer_line}📦 <a href="{html.escape(url)}">{full}</a>\n\n#PlanetCraft #MinecraftJava'}
    links = "  ·  ".join(f"[{label}]({link})" for label, link in installers)
    installer_line = f"⬇️ {links}\n" if links else ""
    plain = re.sub(r"([\\\\*_~|>\x60\[\]<])", lambda m: chr(92) + m.group(0), excerpt)
    if custom is not None:
        plain = escape_custom_discord(custom)
    return {"allowed_mentions": {"parse": []}, "embeds": [{
        "title": title, "url": url, "color": 0x1BD96A,
        "description": f"**{heading}**\n{plain}\n\n🟢 [{download}]({site})\n{installer_line}📦 [{full}]({url})",
        "thumbnail": {"url": SITE + "media/logo.png"},
        "footer": {"text": "Minecraft Java Edition  •  Windows x64"}}]}


def summary(line):
    print(line)
    if path := ENV.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as out:
            print(line, file=out)


def ledger():
    data = request(API + "/contents/deliveries.json?ref=" + BRANCH, missing=True)
    if not data:
        raise LedgerError("Delivery journal unavailable; no releases were sent")
    try:
        if not isinstance(data["sha"], str) or not data["sha"]:
            raise ValueError()
        def unique_keys(pairs):
            obj = {}
            for key, value in pairs:
                if key in obj:
                    raise ValueError("Duplicate journal key")
                obj[key] = value
            return obj
        records = json.loads(base64.b64decode("".join(data["content"].split()), validate=True),
                             object_pairs_hook=unique_keys)
        if not isinstance(records, dict) or any(
            not re.fullmatch(r"\d+-(telegram|discord)", k)
            or status not in {"pending", "sent", "rejected"} for k, status in records.items()):
            raise ValueError()
        return {"sha": data["sha"], "records": records}
    except (ValueError, KeyError, TypeError, AttributeError):
        raise LedgerError("Delivery journal invalid; no releases were sent") from None


def save(state, key, status):
    if not state["sha"]:
        raise LedgerError("Missing journal revision")
    records = state["records"].copy()
    records[key] = status
    content = json.dumps(records, sort_keys=True, indent=2).encode()
    body = {"branch": BRANCH, "message": f"{key} {status}",
            "content": base64.b64encode(content).decode(), "sha": state["sha"]}
    result = request(API + "/contents/deliveries.json", body, "PUT")
    new_sha = result["content"]["sha"]
    if not isinstance(new_sha, str) or not new_sha:
        raise LedgerError("Journal update unconfirmed")
    state.update(records=records, sha=new_sha)


def destination(channel):
    if channel == "telegram":
        token, chat = ENV.get("TELEGRAM_BOT_TOKEN"), ENV.get("TELEGRAM_CHAT_ID")
        if not token or not chat or not re.fullmatch(r"\d+:[\w-]+", token):
            raise ValueError("Telegram config")
        if not re.fullmatch(r"(?:-?\d+|@[A-Za-z0-9_]+)", chat):
            raise ValueError("Telegram chat config")
        return "https://api.telegram.org/bot" + token + "/sendMessage"
    if channel != "discord":
        raise ValueError("Unsupported channel")
    url = ENV.get("DISCORD_WEBHOOK_URL")
    if not url or not re.fullmatch(r"https://(?:discord\.com|discordapp\.com)/api/webhooks/\d+/[\w.-]+", url):
        raise ValueError("Discord config")
    return url + "?wait=true"


def send(channel, payload, url):
    if channel == "telegram":
        result = request(url, dict(payload, chat_id=ENV["TELEGRAM_CHAT_ID"]))
        ok = result.get("ok") is True and result.get("result", {}).get("message_id")
    else:
        ok = request(url, payload).get("id")
    if not ok:
        raise RuntimeError("Delivery unconfirmed")


def deliver(state, r, channel, payload, url):
    key = f"{r['id']}-{channel}"
    prior = state["records"].get(key)
    if prior and prior != "rejected":
        summary(f"{key}: {prior}" + ("; reconcile manually" if prior != "sent" else "; skipped"))
        return prior == "sent"
    save(state, key, "pending")
    try:
        send(channel, payload, url)
    except RequestError as error:
        # Definitive rejection at the service. In all ambiguous cases (timeout,
        # 5xx, lost response or failed journal write) leave pending, never resend.
        if error.status in {400, 401, 403, 404, 429}:
            save(state, key, "rejected")
        raise
    save(state, key, "sent")
    summary(f"{key}: sent")
    return True


def check_destination(channel, url):
    if channel == "telegram":
        prefix = url.rsplit("/", 1)[0]
        identity = request(prefix + "/getMe")
        if identity.get("ok") is not True:
            raise ValueError("Bot identity failed")
        user = identity["result"]
        chat = request(prefix + "/getChat", {"chat_id": ENV["TELEGRAM_CHAT_ID"]})
        if chat.get("ok") is not True:
            raise ValueError("Chat inaccessible")
        member = request(prefix + "/getChatMember", {"chat_id": ENV["TELEGRAM_CHAT_ID"], "user_id": user["id"]})
        if member.get("ok") is not True:
            raise ValueError("Bot membership inaccessible")
        membership = member["result"]
        status = membership.get("status")
        if status in {None, "left", "kicked"} or (chat["result"].get("type") == "channel"
                and not (status == "creator" or (status == "administrator" and membership.get("can_post_messages") is True))):
            raise ValueError("Bot cannot post to configured chat")
    else:
        result = request(url.split("?", 1)[0])
        if not result.get("id") or not result.get("channel_id") or result.get("type") != 1:
            raise ValueError("Webhook metadata unavailable")
    summary(f"{channel}: credentials/destination verified (no message sent)")


def main():
    mode = ENV.get("MODE")
    if mode not in {"workflow_dispatch", "release", "workflow_run", "schedule"}:
        raise ValueError("Explicit workflow mode required")
    manual = mode == "workflow_dispatch"
    operation = ENV.get("OPERATION", "release")
    choice = ENV.get("CHANNEL", "both")
    lang = ENV.get("LANGUAGE", "ru")
    if choice not in {"both", "telegram", "discord"} or lang not in {"ru", "en"}:
        raise ValueError("Invalid channel/language")
    if operation not in {"release", "check", "test"} or (not manual and operation != "release"):
        raise ValueError("Invalid workflow operation")
    raw_custom = ENV.get("CUSTOM_MESSAGE", "")
    if raw_custom and (not manual or operation != "release"):
        raise ValueError("Custom message is only available for manual release publication")
    custom_message = normalize_custom_message(raw_custom) if manual and operation == "release" else None
    preview = ENV.get("PREVIEW", "true") != "false"
    if not manual and (ENV.get("PROMO_ENABLED") != "true" or preview):
        raise ValueError("Automatic delivery not explicitly enabled")
    targets = ["telegram", "discord"] if choice == "both" else [choice]
    if operation == "test" and preview:
        summary("Preview only: " + TEST_TEXT)
        return
    if operation == "test" and (ENV.get("CONFIRM_TEST") != "true" or ENV.get("RUN_ATTEMPT") != "1"):
        raise ValueError("Explicit first-attempt synthetic test confirmation required")
    if operation == "release":
        items = select(releases(), manual, ENV.get("TAG", "").strip(), preview=preview)
        if preview:
            summary("Preview only; no journal writes or destinations contacted.")
            for r in items:
                if not re.fullmatch(r"[a-zA-Z0-9._+-]{1,60}", r["tag_name"]):
                    raise ValueError("Unsupported tag")
                summary(f"{r['tag_name']}: " + ("eligible future release" if after_baseline(r) else "historical; live publication blocked"))
            for channel in targets:
                for r in items:
                    print(channel, json.dumps(compose(r, channel, lang, custom_message=custom_message), ensure_ascii=False))
            return
        if not items:
            summary("No new stable installers after " + BASELINE_TAG + ".")
            return
        state = ledger()  # No automatic creation/reset; fail closed.
    failed = False
    for channel in targets:
        try:
            url = destination(channel)
            if operation == "check":
                check_destination(channel, url)
            elif operation == "test":
                send(channel, {"text": TEST_TEXT} if channel == "telegram" else
                     {"content": TEST_TEXT, "allowed_mentions": {"parse": []}}, url)
                summary(f"{channel}: synthetic test sent (separate from release journal)")
            else:
                for r in items:
                    try:
                        if not deliver(state, r, channel, compose(r, channel, lang, custom_message=custom_message), url):
                            failed = True
                    except Exception as error:
                        status = str(error.status) if isinstance(error, RequestError) else type(error).__name__
                        summary(f"{channel}: publication failed ({status}); inspect configuration and journal")
                        failed = True
                        break
        except Exception as error:
            status = str(error.status) if isinstance(error, RequestError) else type(error).__name__
            summary(f"{channel}: failed ({status}); check configuration")
            failed = True
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Never print raw errors, which may contain auth material.
        detail = str(error) if isinstance(error, LedgerError) else type(error).__name__
        summary("Promotion stopped: " + detail)
        sys.exit(1)
