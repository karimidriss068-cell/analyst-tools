"""
house_style.py - load the plugin's house style (firm name, accent colour, font, rating labels, extra disclaimer, logo).

Used by make_docx.py and build_model.py (option --style PATH). Without --style, templates/house-style.json is used when it
exists; every field has a safe default, so a missing/blank file reproduces the v1.0.0 look exactly.
Accepts both this plugin's key names and the web app's exported settings (firm, accent, disclaimer, logo data URL).
Not investment advice.
"""
import base64
import json
import os
import re
import tempfile

DEFAULT = {
    "firm_name": "",
    "analyst": "",
    "accent_hex": "1B4A35",
    "font": "Calibri",
    "ratings": {"under": "Undervalued", "fair": "Fairly valued", "over": "Overvalued"},
    "extra_disclaimer": "",
    "logo_path": "",
}
HEX6 = re.compile(r"^#?([0-9a-fA-F]{6})$")
DEFAULT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "templates", "house-style.json")


def _hex(v, fallback):
    m = HEX6.match(str(v or "").strip())
    return m.group(1).upper() if m else fallback


def load(path=None):
    """Return a normalised style dict. Never raises for a missing file; raises ValueError for unparseable JSON."""
    style = json.loads(json.dumps(DEFAULT))
    p = path or (DEFAULT_PATH if os.path.exists(DEFAULT_PATH) else None)
    if not p:
        return style
    if not os.path.exists(p):
        raise ValueError(f"house style file not found: {p}")
    try:
        raw = json.load(open(p, encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ValueError(f"house style file is not valid JSON ({p}): {e}")
    style["firm_name"] = str(raw.get("firm_name", raw.get("firm", "")) or "")[:80]
    style["analyst"] = str(raw.get("analyst", "") or "")[:80]
    style["accent_hex"] = _hex(raw.get("accent_hex", raw.get("accent")), DEFAULT["accent_hex"])
    style["font"] = str(raw.get("font") or DEFAULT["font"])[:40]
    for k in ("under", "fair", "over"):
        v = (raw.get("ratings") or {}).get(k)
        if v:
            style["ratings"][k] = str(v)[:40]
    style["extra_disclaimer"] = str(raw.get("extra_disclaimer", raw.get("disclaimer", "")) or "")[:1200]
    logo = raw.get("logo_path") or ""
    if logo and not os.path.isabs(logo):
        logo = os.path.join(os.path.dirname(os.path.abspath(p)), logo)
    data_url = raw.get("logo") or ""
    if not logo and isinstance(data_url, str) and data_url.startswith("data:image/"):
        m = re.match(r"data:image/(png|jpeg);base64,(.+)$", data_url, re.S)
        if m and len(data_url) < 300_000:
            f = tempfile.NamedTemporaryFile(delete=False, suffix="." + ("png" if m.group(1) == "png" else "jpg"))
            f.write(base64.b64decode(m.group(2))); f.close()
            logo = f.name
    style["logo_path"] = logo if logo and os.path.exists(logo) else ""
    return style


def rgb_tuple(hex6):
    return tuple(int(hex6[i:i + 2], 16) for i in (0, 2, 4))


def lighten(hex6, f=0.9):
    """Blend towards white (f=0.9 -> very light tint) for zebra/subheader fills."""
    r, g, b = rgb_tuple(hex6)
    return "%02X%02X%02X" % tuple(int(c + (255 - c) * f) for c in (r, g, b))
