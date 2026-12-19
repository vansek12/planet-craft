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
BASELINE = 489115476  # v0.5.1, already public at installation
ENV = os.environ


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
        raise RuntimeError(f"HTTP {error.code}") from None


def releases():
    page = 1
    while True:
        batch = request(f"{API}/releases?per_page=100&page={page}")
        for r in batch:
            if not r["draft"] and not r["prerelease"] and r.get("published_at"):
                yield r
        if len(batch) < 100:
            return
        page += 1


def ready(r):
    return any(a["state"] == "uploaded" and a["size"] > 0
               and re.search(r"\.(exe|msi)$", a["name"], re.I) for a in r["assets"])


def select(items, manual, tag):
    items = sorted(items, key=lambda r: r["published_at"])
    if manual:
        matches = [r for r in items if not tag or r["tag_name"] == tag]
        if not matches or not ready(matches[-1]):
            raise ValueError("No matching stable release with an installer")
        return matches[-1:]
    return [r for r in items if r["id"] > BASELINE and ready(r)]


def compose(r, channel, lang):
    tag = r["tag_name"]
    if not re.fullmatch(r"[a-zA-Z0-9._+-]{1,60}", tag):
        raise ValueError("Unsupported tag")
    en = lang == "en"
    url = f"https://github.com/{REPO}/releases/tag/" + quote(tag, safe="")
    campaign = re.sub("[^a-z0-9._-]", "-", tag.lower())
    site = SITE + ("en/" if en else "") + "?" + urlencode(dict(
        utm_source=channel, utm_medium="social", utm_campaign="release-" + campaign,
        utm_content=lang + "-announcement"))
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
    title = "🪐 Planet Craft  ·  " + tag
    heading = "What's new" if en else "Что нового"
    download = "Download for Windows" if en else "Скачать для Windows"
    full = "All changes & files" if en else "Все изменения и файлы"
    if channel == "telegram":
        return {"parse_mode": "HTML", "link_preview_options": {"is_disabled": True},
                "text": f"<b>{html.escape(title)}</b>\n\n<b>{heading}</b>\n{html.escape(excerpt)}\n\n"
                        f'🟢 <a href="{html.escape(site)}">{download}</a>\n'
                        f'📦 <a href="{html.escape(url)}">{full}</a>\n\n#PlanetCraft #MinecraftJava'}
    plain = re.sub(r"([\\*_~|>\x60\[\]<])", r"\\\1", excerpt)
    return {"allowed_mentions": {"parse": []}, "embeds": [{
        "title": title, "url": url, "color": 0x1BD96A,
        "description": f"**{heading}**\n{plain}\n\n🟢 [{download}]({site})\n📦 [{full}]({url})",
        "thumbnail": {"url": SITE + "media/logo.png"},
        "footer": {"text": "Minecraft Java Edition  •  Windows x64"}}]}


def save(state, key, status):
    # Optimistic locking via the file SHA. Never send without a durable reservation.
    records = state["records"].copy()
    records[key] = status
    content = json.dumps(records, sort_keys=True, indent=2).encode()
    body = {"branch": BRANCH, "message": f"{key} {status}",
            "content": base64.b64encode(content).decode()}
    if state["sha"]:
        body["sha"] = state["sha"]
    result = request(API + "/contents/deliveries.json", body, "PUT")
    state.update(records=records, sha=result["content"]["sha"])


def load():
    if not request(API + "/git/ref/heads/" + BRANCH, missing=True):
        head = request(API + "/git/ref/heads/main")
        request(API + "/git/refs", {"ref": "refs/heads/" + BRANCH, "sha": head["object"]["sha"]})
    data = request(API + "/contents/deliveries.json?ref=" + BRANCH, missing=True)
    if not data:
        return {"sha": None, "records": {}}
    return {"sha": data["sha"], "records": json.loads(base64.b64decode(data["content"]))}


def destination(channel):
    if channel == "telegram":
        token, chat = ENV.get("TELEGRAM_BOT_TOKEN"), ENV.get("TELEGRAM_CHAT_ID")
        if not token and not chat:
            return None
        if not chat or not re.fullmatch(r"\d+:[\w-]+", token or ""):
            raise ValueError("Telegram config")
        return "https://api.telegram.org/bot" + token + "/sendMessage"
    url = ENV.get("DISCORD_WEBHOOK_URL")
    if not url:
        return None
    if not re.fullmatch(r"https://discord\.com/api/webhooks/\d+/[\w.-]+", url):
        raise ValueError("Discord config")
    return url + "?wait=true"


def deliver(state, r, channel, payload, url):
    key = f"{r['id']}-{channel}"
    if key in state["records"]:
        print(key, state["records"][key])
        return state["records"][key] == "sent"
    save(state, key, "pending")
    if channel == "telegram":
        response = request(url, dict(payload, chat_id=ENV["TELEGRAM_CHAT_ID"]))
        ok = response.get("ok") and response.get("result", {}).get("message_id")
    else:
        ok = request(url, payload).get("id")
    if not ok:
        raise RuntimeError("Delivery unconfirmed")
    save(state, key, "sent")
    print(key, "sent")
    return True


def main():
    manual = ENV.get("MODE") == "workflow_dispatch"
    preview = manual and ENV.get("PREVIEW") != "false"
    choice = ENV.get("CHANNEL", "both")
    targets = ["telegram", "discord"] if choice == "both" else [choice]
    items = select(releases(), manual, ENV.get("TAG", "").strip())
    if dry_report := ENV.get("GITHUB_STEP_SUMMARY"):
        with open(dry_report, "a", encoding="utf-8") as out:
            print("Preview only" if preview else "Delivery enabled", file=out)
    if not items:
        print("No new stable installers.")
        return
    failed = False
    state = None
    active = 0
    for channel in targets:
        try:
            url = None if preview else destination(channel)
            if not preview and not url:
                print(channel, "not configured")
                if choice != "both":
                    failed = True
                continue
            active += 1
            if not preview and state is None:
                state = load()
            for r in items:
                payload = compose(r, channel, ENV.get("LANGUAGE", "ru"))
                if preview:
                    print(channel, json.dumps(payload, ensure_ascii=False))
                elif not deliver(state, r, channel, payload, url):
                    failed = True
        except Exception as error:
            # URLs can contain credentials. Never print exceptions or request bodies.
            print(channel, type(error).__name__, "check configuration and ledger")
            failed = True
    if failed or not active:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Release check failed:", type(error).__name__)
        sys.exit(1)
