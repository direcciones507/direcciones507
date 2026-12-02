#!/usr/bin/env python3
"""Offline validator/normalizer for Overture Maps places; downloading is a separate approved step."""
import argparse
import json
import math
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

PANAMA = (-83.5, 6.9, -77.0, 10.0)
KINDS = {"restaurant", "fonda", "bar", "nightclub", "cafe", "bakery", "lounge", "karaoke"}
KEYWORDS = {
    "restaurant": ("restaurant", "diner", "steakhouse", "grill", "seafood", "sushi", "pizzeria", "pizza", "fast_food", "hamburger", "food_court"),
    "fonda": ("fonda", "comedor", "canteen", "cafeteria", "food_stall"),
    "bar": ("bar", "pub", "tavern", "beer_garden", "sports_bar", "brewery"),
    "nightclub": ("nightclub", "disco", "dance_club", "discotheque", "night_club"),
    "lounge": ("lounge", "cocktail_bar", "rooftop"),
    "karaoke": ("karaoke",),
    "cafe": ("cafe", "coffee_shop", "tea_house", "coffeehouse"),
    "bakery": ("bakery", "pastry_shop"),
}
CLOSED = {"permanently_closed", "temporarily_closed", "closed"}
UUID_PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


def validated_request(data):
    if not isinstance(data, dict) or set(data) - {"requestId", "country", "province", "district", "sector", "bbox", "quantity", "categories"}:
        raise ValueError("invalid request keys")
    try:
        request_id = str(uuid.UUID(data["requestId"]))
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("requestId must be a UUID") from exc
    if data.get("country") != "PA":
        raise ValueError("only Panama is enabled")
    bbox = data.get("bbox")
    if not isinstance(bbox, list) or len(bbox) != 4 or any(type(x) not in (int, float) or not math.isfinite(x) for x in bbox):
        raise ValueError("bbox must be [west,south,east,north]")
    w, s, e, n = bbox
    if not (PANAMA[0] <= w < e <= PANAMA[2] and PANAMA[1] <= s < n <= PANAMA[3]):
        raise ValueError("bbox outside Panama")
    if e - w > 0.5 or n - s > 0.5:
        raise ValueError("area too large; divide into smaller search sectors")
    quantity = data.get("quantity")
    if type(quantity) is not int or not 1 <= quantity <= 2000:
        raise ValueError("quantity must be between 1 and 2000 per extraction")
    for field in ("province", "district", "sector"):
        value = data.get(field)
        if not isinstance(value, str) or len(value.strip()) > 100:
            raise ValueError("invalid " + field)
    cats = data.get("categories")
    if not isinstance(cats, list) or not cats or len(cats) > len(KINDS) or any(not isinstance(c, str) or c not in KINDS for c in cats) or len(set(cats)) != len(cats):
        raise ValueError("invalid categories")
    return {**data, "requestId": request_id, "bbox": [float(x) for x in bbox],
            "province": data["province"].strip(), "district": data["district"].strip(), "sector": data["sector"].strip()}


def category(name, tax):
    haystack = (str(tax) + " " + name).casefold().replace("-", "_")
    if re.search(r"\bresidencial\b|\bresidential\b|\bplaza\b|\bmall\b", name.casefold()):
        return None
    for kind in ("nightclub", "karaoke", "bar", "fonda", "lounge", "restaurant", "cafe", "bakery"):
        if any(re.search(r"(?<![a-z0-9])" + re.escape(word) + r"(?![a-z0-9])", haystack) for word in KEYWORDS[kind]):
            return kind
    return None


def valid_feature(f, req):
    if f.get("type") != "Feature" or not isinstance(f.get("properties"), dict):
        return None
    p = f["properties"]
    name_obj = p.get("names") or {}
    name = name_obj.get("primary") if isinstance(name_obj, dict) else None
    if not isinstance(name, str):
        return None
    name = " ".join(name.split())
    if not 2 <= len(name) <= 160:
        return None
    ident = str(p.get("id") or f.get("id") or "")
    if not UUID_PATTERN.fullmatch(ident):
        return None
    g = f.get("geometry") or {}
    coords = g.get("coordinates") if g.get("type") == "Point" else None
    if not isinstance(coords, list) or len(coords) < 2 or any(type(x) not in (int, float) or not math.isfinite(x) for x in coords[:2]):
        return None
    lon, lat = coords[:2]
    w, s, e, n = req["bbox"]
    if not (w <= lon <= e and s <= lat <= n):
        return None
    confidence = p.get("confidence")
    if type(confidence) not in (float, int) or not math.isfinite(confidence) or not 0.7 <= confidence <= 1:
        return None
    state = str(p.get("operating_status") or "").lower()
    if state in CLOSED:
        return None
    addresses = p.get("addresses") or []
    if isinstance(addresses, list) and addresses and isinstance(addresses[0], dict):
        other_country = addresses[0].get("country")
        if other_country and other_country != "PA":
            return None
    tax = p.get("taxonomy") or {}
    tax = tax.get("primary") if isinstance(tax, dict) else tax
    kind = category(name, tax or p.get("basic_category") or "")
    if kind not in req["categories"]:
        return None
    return {"source": "Overture Maps", "sourceId": ident, "name": name,
            "category": kind, "country": "PA", "latitude": lat, "longitude": lon,
            "confidence": float(confidence), "sourceOperatingStatus": state or None,
            "activityStatus": "unverified", "publishable": False}


def extract(req, geojson):
    if not isinstance(geojson, dict) or geojson.get("type") != "FeatureCollection" or not isinstance(geojson.get("features"), list):
        raise ValueError("expected GeoJSON FeatureCollection")
    unique = {}
    for feature in geojson["features"]:
        candidate = valid_feature(feature, req)
        if not candidate:
            continue
        key = candidate["sourceId"]
        unique.setdefault(key, candidate)
    ordered = sorted(unique.values(), key=lambda c: (-c["confidence"], c["name"].casefold(), c["sourceId"]))
    # A larger discovery pool permits downstream duplicate checks without spending Tavily credits.
    return {"request": req, "source": "Overture Maps Foundation", "generatedAt": datetime.now(timezone.utc).isoformat(),
            "found": len(ordered), "candidates": ordered[:min(max(200, req["quantity"] * 3), 3000)],
            "published": 0, "requiresHumanApproval": True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--request", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    req = validated_request(json.loads(Path(args.request).read_text(encoding="utf-8")))
    output = extract(req, json.loads(Path(args.source).read_text(encoding="utf-8")))
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Found {output['found']} matches, saved {len(output['candidates'])} for human review. Published 0.")


if __name__ == "__main__":
    main()
