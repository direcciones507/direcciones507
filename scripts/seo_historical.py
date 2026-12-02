#!/usr/bin/env python3
"""Individual SEO for the historical commercial pages (only <head> metadata).

Usage: seo_historical.py <pages_root> [CODE ...]
Reads real data via the existing Apps Script (?code=) and rewrites ONLY the
title/description/OG/Twitter tags and adds one JSON-LD block in <head> of
<root>/<CODE>/index.html and <root>/<code-lower>/index.html.
Fail-safe: any failure for a code leaves that page untouched (generic text).
Nothing else (body, CSS, codes, QR, links, sitemap) is modified.
"""
import html, json, re, sys, urllib.request
from pathlib import Path

APPS = "https://script.google.com/macros/s/AKfycbwwQ-NbswfDshMBTgFh9ziG-a_nh94PGuPECBsccL1GVSm7TDdbMhVYIXDQUlqIzJSlCQ/exec"
BASE = "https://direcciones507.com"
BLOCKED = ("drive.google.com", "docs.google.com", "googleusercontent.com")


def get_json(url, tries=2):
    for _ in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                return json.load(r)
        except Exception:
            pass
    return None


def eligible(item):
    plan = str(item.get("plan") or item.get("plan_comercial") or "").strip().lower()
    if "resid" in plan or "privad" in plan:
        return False
    return item.get("indexable") is True or any(k in plan for k in ("negocio", "premium", "pro")) or plan == "gratis"


def image_ok(url):
    """Public image: https, not Google Drive, HTTP 200 and image/* content-type."""
    url = (url or "").strip()
    if not url.startswith("https://") or any(b in url for b in BLOCKED):
        return False
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(url, method=method, headers={"User-Agent": "Mozilla/5.0 (seo-check)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                if r.status == 200 and r.headers.get("content-type", "").lower().startswith("image/"):
                    return True
        except Exception:
            continue
    return False


def pick_image(d):
    photos = d.get("fotos")
    if isinstance(photos, str):
        try:
            photos = json.loads(photos)
        except Exception:
            photos = []
    for u in [d.get("logo")] + list(photos or []):
        if u and image_ok(u):
            return u.strip()
    return None


def phone_fmt(p):
    p = re.sub(r"\D", "", str(p or ""))
    if not p:
        return ""
    return "+" + p if p.startswith("507") and len(p) == 11 else p


def build(d, code):
    name = re.sub(r"\s+", " ", str(d.get("nombre") or "")).strip().rstrip(".").strip()
    if not name:
        raise ValueError("no name")
    ref = str(d.get("referencia") or "").strip()
    tel = phone_fmt(d.get("telefono"))
    hours = str(d.get("horario") or "").strip()
    com = re.sub(r"\s+", " ", str(d.get("descripcionComercial") or "")).strip()
    parts = [com or None, ("Ubicación: " + ref + ", Panamá") if ref else "Ubicado en Panamá",
             ("Contacto: " + tel) if tel else None, ("Horario: " + hours) if hours else None]
    desc = ". ".join(p.rstrip(".") for p in parts if p)
    if len(desc) > 300:
        desc = re.sub(r"\s+\S*$", "", desc[:297]) + "…"
    title = f"{name} | Negocio en Panamá | Direcciones507"
    canon = f"{BASE}/{code.lower()}/"
    ld = {"@context": "https://schema.org", "@type": "LocalBusiness", "name": name, "description": desc, "url": canon,
          "address": {"@type": "PostalAddress", "addressCountry": "PA", **({"streetAddress": ref} if ref else {})}}
    if tel:
        ld["telephone"] = tel
    m = re.search(r"ll=(-?\d+\.\d+),(-?\d+\.\d+)", str(d.get("waze") or ""))
    if m:
        ld["geo"] = {"@type": "GeoCoordinates", "latitude": float(m.group(1)), "longitude": float(m.group(2))}
    same = [str(d.get(k)).strip() for k in ("instagram", "facebook", "tiktok", "web") if str(d.get(k) or "").strip().startswith("https://")]
    if same:
        ld["sameAs"] = same
    return title, desc, canon, ld


def rewrite(page, title, desc, ld, image):
    src = page.read_text(encoding="utf-8")
    head, sep, rest = src.partition("</head>")
    if not sep:
        return False
    e = lambda s: html.escape(s, quote=True)
    if image:
        ld = {**ld, "image": image}
    subs = [
        (r"<title>[^<]*</title>", "<title>" + e(title) + "</title>"),
        (r'<meta name="description" content="[^"]*">', '<meta name="description" content="' + e(desc) + '">'),
        (r'<meta property="og:title" content="[^"]*">', '<meta property="og:title" content="' + e(title) + '">'),
        (r'<meta property="og:description" content="[^"]*">', '<meta property="og:description" content="' + e(desc) + '">'),
        (r'<meta name="twitter:title" content="[^"]*">', '<meta name="twitter:title" content="' + e(title) + '">'),
        (r'<meta name="twitter:description" content="[^"]*">', '<meta name="twitter:description" content="' + e(desc) + '">'),
    ]
    if image:
        subs += [
            (r'<meta property="og:image" content="[^"]*">', '<meta property="og:image" content="' + e(image) + '">'),
            (r'<meta property="og:image:secure_url" content="[^"]*">', '<meta property="og:image:secure_url" content="' + e(image) + '">'),
            (r'<meta name="twitter:image" content="[^"]*">', '<meta name="twitter:image" content="' + e(image) + '">'),
            (r'\s*<meta property="og:image:(?:type|width|height)" content="[^"]*">', ""),
        ]
    for pat, rep in subs:
        head, n = re.subn(pat, lambda _m, r=rep: r, head, count=0 if pat.startswith(r"\s*") else 1)
        if n == 0 and not pat.startswith(r"\s*") and "secure_url" not in pat:
            return False  # unexpected head structure: leave page untouched
    head = re.sub(r'\s*<script type="application/ld\+json">.*?</script>', "", head, flags=re.S)
    head = head.rstrip() + '\n  <script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False).replace("<", "\\u003c") + "</script>\n"
    page.write_text(head + sep + rest, encoding="utf-8")
    return True


def main():
    root = Path(sys.argv[1])
    codes = [c.upper() for c in sys.argv[2:]]
    if not codes:
        data = get_json(APPS + "?action=list") or {}
        codes = [str(x.get("codigo", "")).strip().upper() for x in data.get("codes", []) if isinstance(x, dict) and eligible(x)]
    for code in codes:
        try:
            d = get_json(f"{APPS}?code={code}")
            if not d or d.get("ok") not in (True, "True", "true"):
                raise ValueError("record unavailable")
            title, desc, canon, ld = build(d, code)
            image = pick_image(d)
            done = [rewrite(root / s / "index.html", title, desc, ld, image) for s in (code, code.lower()) if (root / s / "index.html").exists()]
            print(f"{code}\t{'OK' if done and all(done) else 'SKIP'}\t{image or 'generic'}")
        except Exception as exc:
            print(f"{code}\tSKIP({exc})\tgeneric")


if __name__ == "__main__":
    main()
