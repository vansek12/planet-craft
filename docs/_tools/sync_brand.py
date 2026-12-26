"""Synchronise static RU/EN output from brand.json and site-content.json.
Run 'python _tools/sync_brand.py --check' or '--write' from any directory.
No dependencies, network requests or access to the launcher or credentials.
"""
from pathlib import Path
import argparse, html, json, re, sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent

def load(path):
    return json.loads((ROOT/path).read_text(encoding="utf-8-sig"))
def escaped(value):
    return html.escape(value, quote=True)
def dump(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"
def valid_url(value, *, root=False):
    parsed=urlsplit(value)
    return (parsed.scheme=="https" and bool(parsed.hostname) and parsed.username is None
            and parsed.password is None and not parsed.query and not parsed.fragment
            and not any(c.isspace() or c in "\"'<>\\&" for c in value) and
            (not root or value.endswith("/")))
def attr(doc,key):
    m=re.search(r'<html\b[^>]*\bdata-'+key+r'="([^"]+)"',doc)
    if not m: raise ValueError("Missing HTML brand state: "+key)
    return html.unescape(m[1])
def media(path):
    return re.fullmatch(r'media/(?:[\w-]+/)*[\w-][\w.-]*\.(?:webp|png|jpe?g|avif|ico)',path,re.ASCII) and ".." not in path
def valid_email(value):
    # Public contact only; disallow headers, URI parameters and HTML markup.
    if not isinstance(value, str) or len(value) > 254 or value.count("@") != 1:
        return False
    local, domain = value.split("@")
    labels = domain.split(".")
    return bool(1 <= len(local) <= 64 and re.fullmatch(r"[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*", local)
                and len(labels)>1 and all(re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?", x) for x in labels)
                and re.fullmatch(r"[A-Za-z]{2,63}", labels[-1]))
def read_cfg():
    cfg=load("brand.json")
    for k in ("name","site","repository","support","logo","favicon"):
        if type(cfg.get(k))!=str: raise ValueError("Invalid brand field: "+k)
    if not (1<=len(cfg["name"])<=100 and re.fullmatch(r"[\w .·’'()&-]+",cfg["name"])
            and re.fullmatch(r"[a-zA-Z0-9_-]+/[a-zA-Z0-9_.-]+",cfg["repository"])
            and valid_url(cfg["site"],root=True) and valid_url(cfg["support"])
            and all(media(cfg[k]) and (ROOT/cfg[k]).is_file() for k in ("logo","favicon"))):
        raise ValueError("Use a plain name, HTTPS site/support, GitHub owner/repo and actual local image files.")
    if not valid_email(cfg.get("projectEmail")):
        raise ValueError("Set projectEmail to a plain public project mailbox (no mailto: or parameters).")
    return cfg
def apply(args):
    brand=read_cfg()
    originals={p:(ROOT/p).read_text(encoding="utf-8-sig") for p in ("index.html","en/index.html","sitemap.xml","robots.txt","style.css")}
    page=originals["index.html"]
    previous={k:attr(page,{"name":"brand"}.get(k,k)) for k in ("name","site","repository","support","logo","favicon")}
    repo="https://github.com/"+brand["repository"]
    old_repo="https://github.com/"+previous["repository"]
    doc=load("site-content.json")
    def rename_words(value):
        if previous["name"]!=brand["name"]: value=value.replace(previous["name"],brand["name"])
        old_owner=previous["repository"].split("/")[0]; new_owner=brand["repository"].split("/")[0]
        if old_owner!=new_owner: value=value.replace(old_owner,new_owner)
        return value
    for strings in doc["locales"].values():
        for k in strings: strings[k]=rename_words(strings[k])
    for im in doc["images"].values():
        im["altRu"]=rename_words(im["altRu"]); im["altEn"]=rename_words(im["altEn"])
    for k in ("ru","en"):
        if len(doc["locales"][k]["seoTitle"])>110 or len(doc["locales"][k]["seoDescription"])>320:
            raise ValueError("Shorten localized SEO metadata in site-content.json to fit the editor limits.")
    out={"site-content.json":dump(doc)}
    def links(content):
        return content.replace(previous["site"],brand["site"]).replace(old_repo,repo).replace(previous["support"],brand["support"])
    for lang,fn in [("ru","index.html"),("en","en/index.html")]:
        s=originals[fn]; strings=doc["locales"][lang]; pre="../" if lang=="en" else ""
        # Only the owner's brand-controlled locations, not arbitrary confirmation files.
        archived_news=re.search(r'<!-- APANEL:NEWS:START -->.*?<!-- APANEL:NEWS:END -->',s,re.S)
        s=links(s)
        mailbox=escaped(brand["projectEmail"])
        s,count=re.subn(r'<a data-project-email href="mailto:[^"]*">[^<]*</a>',
                        lambda _:f'<a data-project-email href="mailto:{mailbox}">{mailbox}</a>',s)
        if count!=2: raise ValueError("Missing or duplicate public contact slot in "+fn)
        if previous["name"]!=brand["name"]: s=s.replace(escaped(previous["name"]),escaped(brand["name"]))
        for key in ("name","site","repository","support","logo","favicon"):
            attrkey={"name":"brand"}.get(key,key)
            s=re.sub(r'(<html\b[^>]*\bdata-'+attrkey+r'=)"[^"]*"',lambda m:m[1]+'"'+escaped(brand[key])+'"',s,count=1)
        s=re.sub(r'(<img class="brand-mark" src=")[^"]+',lambda m:m[1]+pre+brand["logo"],s)
        mime={".webp":"image/webp",".png":"image/png",".ico":"image/x-icon",".avif":"image/avif",".jpg":"image/jpeg",".jpeg":"image/jpeg"}[Path(brand["favicon"]).suffix]
        s=re.sub(r'<link rel="icon"[^>]+>',lambda m:'<link rel="icon" href="'+pre+escaped(brand["favicon"])+'" type="'+mime+'">',s,count=1)
        s=re.sub(r'<span data-copy="([A-Za-z0-9_-]+)">[^<]*</span>',lambda m:'<span data-copy="'+m[1]+'">'+escaped(strings[m[1]])+'</span>',s)
        def pic(m):
            entry=doc["images"][m[1]]
            if not media(entry["path"]): raise ValueError("Invalid managed image path")
            return '<img data-image="'+m[1]+'" src="'+pre+entry["path"]+'" alt="'+escaped(entry["altEn" if lang=="en" else "altRu"])+'"'
        s=re.sub(r'<img data-image="([^"]+)" src="[^"]+" alt="[^"]*"',pic,s)
        hero=doc["images"]["hero"]; image=brand["site"]+hero["path"]
        title,desc=map(escaped,[strings["seoTitle"],strings["seoDescription"]])
        alt=escaped(hero["altEn" if lang=="en" else "altRu"])
        schema={"@context":"https://schema.org","@type":"SoftwareApplication","name":brand["name"],"applicationCategory":"GameApplication","operatingSystem":"Windows 10/11 (x64)","url":brand["site"]+("en/" if lang=="en" else ""),"downloadUrl":repo+"/releases/latest","description":strings["seoDescription"],"image":image,"inLanguage":lang,"offers":{"@type":"Offer","price":"0","priceCurrency":"USD"}}
        structured=json.dumps(schema,ensure_ascii=False,separators=(",",":"),sort_keys=True).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
        block=(f"<title>{title}</title>\n<meta name=\"description\" content=\"{desc}\">\n<meta property=\"og:title\" content=\"{title}\">\n<meta property=\"og:description\" content=\"{desc}\">\n<meta property=\"og:image\" content=\"{escaped(image)}\">\n<meta property=\"og:image:alt\" content=\"{alt}\">\n<meta name=\"twitter:title\" content=\"{title}\">\n<meta name=\"twitter:description\" content=\"{desc}\">\n<meta name=\"twitter:image\" content=\"{escaped(image)}\">\n<script type=\"application/ld+json\">{structured}</script>")
        s,n=re.subn(r'(?<=<!-- APANEL:SEO:START -->).*?(?=<!-- APANEL:SEO:END -->)',lambda m:"\n"+block+"\n",s,count=1,flags=re.S)
        if n!=1: raise ValueError("Missing SEO publishing markers in "+fn)
        if archived_news:
            s=re.sub(r'<!-- APANEL:NEWS:START -->.*?<!-- APANEL:NEWS:END -->',lambda _:archived_news[0],s,count=1,flags=re.S)
        out[fn]=s
    for fn in ("sitemap.xml","robots.txt"): out[fn]=links(originals[fn])
    out["style.css"]=originals["style.css"].replace('--brand-mark:url('+previous["logo"]+')','--brand-mark:url('+brand["logo"]+')')
    changed=[name for name,body in out.items() if (ROOT/name).read_text(encoding="utf-8-sig")!=body]
    if args.write:
        for name in changed: (ROOT/name).write_text(out[name],encoding="utf-8",newline="\n")
    print(("Updated: " if args.write else "Out of sync: ")+", ".join(changed) if changed else "Brand output is in sync (RU/EN, metadata, assets and canonical links).")
    return 0 if args.write or not changed else 1

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);group=p.add_mutually_exclusive_group(required=True);group.add_argument("--check",action="store_true");group.add_argument("--write",action="store_true");sys.exit(apply(p.parse_args()))
