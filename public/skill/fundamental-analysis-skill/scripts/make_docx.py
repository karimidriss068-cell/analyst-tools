#!/usr/bin/env python3
"""
make_docx.py - convert a fundamental-analysis memo (Markdown) to a formatted Word document.

Part of the `fundamental-analysis` plugin (v1.1.0). Not investment advice.

Usage
  python3 make_docx.py memo.md memo.docx [--engine auto|python-docx|pandoc] [--landscape] [--title "..."] [--style house-style.json]

Engines
  python-docx (default; pip install python-docx): headings, paragraphs, bullet/numbered lists, tables with
      shaded header rows, block quotes, code blocks, bold/italic/code, links, colored [F]/[E]/[O] tags and
      [AGING]/[STALE]/UNVERIFIED markers, a disclaimer footer with page numbers; auto-landscape for wide tables.
  pandoc: used only if requested (--engine pandoc) or when --engine auto and python-docx is not installed.
Then, for PDF: soffice --headless --convert-to pdf memo.docx   (LibreOffice, if installed).
"""
import argparse
import os
import re
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import house_style  # noqa: E402

FOOTER_TEXT = ("Not investment advice. Fundamental analysis only. Figures must be verified against the cited primary sources. "
               "Page ")


def run_pandoc(src, dst):
    exe = shutil.which("pandoc")
    if not exe:
        raise RuntimeError("pandoc not found")
    subprocess.run([exe, src, "-f", "gfm", "-t", "docx", "-o", dst], check=True)


def build_with_python_docx(src, dst, landscape=False, title=None, style=None):
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor, Inches

    text = open(src, encoding="utf-8").read().replace("\r\n", "\n")
    lines = text.split("\n")
    style = style or house_style.load()
    ACC = style["accent_hex"]; ACC_RGB = RGBColor(*house_style.rgb_tuple(ACC)); ZEBRA = house_style.lighten(ACC, 0.94)
    FONT = style["font"]
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = FONT
    st.font.size = Pt(10)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    for name_, size in (("Heading 1", 16), ("Heading 2", 13), ("Heading 3", 11), ("Heading 4", 10)):
        h = doc.styles[name_]
        h.font.name = FONT
        h.font.size = Pt(size)
        h.font.color.rgb = ACC_RGB
    sec = doc.sections[0]
    sec.left_margin = sec.right_margin = Inches(0.8)
    sec.top_margin = sec.bottom_margin = Inches(0.8)

    COLORS = {"[F]": RGBColor(0x1E, 0x7B, 0x34), "[E]": RGBColor(0x1F, 0x4E, 0x9E), "[O]": RGBColor(0xB3, 0x5C, 0x00),
              "[AGING]": RGBColor(0xB3, 0x5C, 0x00), "[STALE]": RGBColor(0xC0, 0x1F, 0x1F), "UNVERIFIED": RGBColor(0xC0, 0x1F, 0x1F)}
    TOKEN = re.compile(
        r"(\*\*[^*]+?\*\*|`[^`]+?`|\[[^\]]+?\]\([^)]+?\)|\[(?:F|E|O|AGING|STALE)\]|UNVERIFIED|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*])|(?<![\w])_[^_\s][^_]*?_(?![\w]))")

    def add_inline(par, s, size=None, bold=False, italic=False):
        s = s.replace("<br>", "\n").replace("<br/>", "\n")
        pos = 0
        for m in TOKEN.finditer(s):
            if m.start() > pos:
                r = par.add_run(s[pos:m.start()]); r.bold = bold or None; r.italic = italic or None
                if size: r.font.size = Pt(size)
            tok = m.group(0)
            if tok.startswith("**"):
                # allow nested tags inside bold
                add_inline(par, tok[2:-2], size, True, italic)
            elif tok.startswith("`"):
                r = par.add_run(tok[1:-1]); r.font.name = "Consolas"; r.font.size = Pt((size or 10) - 1)
                r.bold = bold or None
            elif tok.startswith("[") and "](" in tok:
                label, url = re.match(r"\[([^\]]+)\]\(([^)]+)\)", tok).groups()
                r = par.add_run(f"{label} ({url})"); r.font.color.rgb = RGBColor(0x05, 0x63, 0xC1); r.underline = True
                if size: r.font.size = Pt(size)
            elif tok in COLORS:
                r = par.add_run(tok); r.bold = True; r.font.color.rgb = COLORS[tok]
                if size: r.font.size = Pt(size)
            elif tok[0] in "*_":
                add_inline(par, tok[1:-1], size, bold, True)
            else:
                r = par.add_run(tok)
            pos = m.end()
        if pos < len(s):
            r = par.add_run(s[pos:]); r.bold = bold or None; r.italic = italic or None
            if size: r.font.size = Pt(size)

    def shade(cell, hex_fill):
        tcPr = cell._tc.get_or_add_tcPr()
        shd = OxmlElement("w:shd")
        shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
        tcPr.append(shd)

    def parse_row(line):
        line = line.strip()
        if line.startswith("|"): line = line[1:]
        if line.endswith("|") and not line.endswith("\\|"): line = line[:-1]
        return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", line)]

    # pre-scan for widest table to decide orientation
    max_cols = 0
    for i, l in enumerate(lines):
        if l.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|?\s*$", lines[i + 1]):
            max_cols = max(max_cols, len(parse_row(l)))
    if landscape or max_cols > 8:
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = sec.page_height, sec.page_width

    def footer(section):
        p = section.footer.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(FOOTER_TEXT.rstrip() + (" " + style["extra_disclaimer"] if style["extra_disclaimer"] else "") + " Page "); r.font.size = Pt(7.5); r.italic = True
        r2 = p.add_run(); r2.font.size = Pt(7.5)
        for t, txt in (("begin", None), (None, "PAGE"), ("end", None)):
            if t:
                fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), t); r2._r.append(fc)
            else:
                it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = txt; r2._r.append(it)
    footer(sec)
    if style["firm_name"] or style["logo_path"]:
        hp = sec.header.paragraphs[0]
        if style["logo_path"]:
            try:
                hp.add_run().add_picture(style["logo_path"], height=Inches(0.35)); hp.add_run("  ")
            except Exception as e:  # unreadable image: keep going without it
                print(f"warning: logo not added ({e})", file=sys.stderr)
        if style["firm_name"]:
            r = hp.add_run(style["firm_name"] + (" - " + style["analyst"] if style["analyst"] else "")); r.bold = True
            r.font.size = Pt(10); r.font.color.rgb = ACC_RGB

    i, n_tables, first_h1 = 0, 0, True
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1; continue
        fence = re.match(r"^(`{3,}|~{3,})", stripped)
        if fence:
            marker = fence.group(1)[0] * len(fence.group(1)); i += 1; buf = []
            while i < len(lines) and not lines[i].strip().startswith(marker):
                buf.append(lines[i]); i += 1
            i += 1
            p = doc.add_paragraph()
            r = p.add_run("\n".join(buf)); r.font.name = "Consolas"; r.font.size = Pt(8.5)
            p.paragraph_format.left_indent = Inches(0.2)
            continue
        if re.match(r"^(-{3,}|\*{3,}|_{3,})$", stripped):
            p = doc.add_paragraph()
            pPr = p._p.get_or_add_pPr(); bd = OxmlElement("w:pBdr"); b = OxmlElement("w:bottom")
            for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "1"), ("w:color", "999999")): b.set(qn(k), v)
            bd.append(b); pPr.append(bd); i += 1; continue
        m = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if m:
            lvl = len(m.group(1)); txt = m.group(2).strip()
            if lvl == 1 and first_h1:
                p = doc.add_paragraph(style="Title"); add_inline(p, title or txt); first_h1 = False
            else:
                h = doc.add_heading(level=min(lvl, 4)); add_inline(h, txt)
            i += 1; continue
        if stripped.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|?\s*$", lines[i + 1].strip()):
            header = parse_row(lines[i]); i += 2; rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(parse_row(lines[i])); i += 1
            ncol = len(header)
            t = doc.add_table(rows=1, cols=ncol)
            t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
            fs = 8 if ncol > 6 else 9
            for j, h in enumerate(header):
                c = t.rows[0].cells[j]; c.text = ""; add_inline(c.paragraphs[0], h, fs, bold=True)
                for r_ in c.paragraphs[0].runs: r_.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
                shade(c, ACC)
            for ri, row in enumerate(rows):
                cells = t.add_row().cells
                for j in range(ncol):
                    val = row[j] if j < len(row) else ""
                    cells[j].text = ""; add_inline(cells[j].paragraphs[0], val, fs)
                    if ri % 2 == 1: shade(cells[j], ZEBRA)
            # repeat header row
            trPr = t.rows[0]._tr.get_or_add_trPr(); th = OxmlElement("w:tblHeader"); th.set(qn("w:val"), "true"); trPr.append(th)
            doc.add_paragraph().paragraph_format.space_after = Pt(2)
            n_tables += 1; continue
        if stripped.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                buf.append(re.sub(r"^>\s?", "", lines[i].strip())); i += 1
            p = doc.add_paragraph(); p.paragraph_format.left_indent = Inches(0.3)
            pPr = p._p.get_or_add_pPr(); bd = OxmlElement("w:pBdr"); b = OxmlElement("w:left")
            for k, v in (("w:val", "single"), ("w:sz", "12"), ("w:space", "6"), ("w:color", ACC)): b.set(qn(k), v)
            bd.append(b); pPr.append(bd)
            add_inline(p, " ".join(x for x in buf if x), 9.5, italic=True); continue
        m = re.match(r"^(\s*)([-*+])\s+(.*)$", line)
        if m:
            depth = len(m.group(1)) // 2
            p = doc.add_paragraph(style="List Bullet" if depth == 0 else "List Bullet 2"); add_inline(p, m.group(3)); i += 1; continue
        m = re.match(r"^(\s*)(\d+)[.)]\s+(.*)$", line)
        if m:
            p = doc.add_paragraph(style="List Number"); add_inline(p, m.group(3)); i += 1; continue
        # paragraph (merge soft-wrapped lines)
        buf = [stripped]; i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#{1,6}\s|\||>|[-*+]\s|\d+[.)]\s|`{3,}|-{3,}$)", lines[i].strip()):
            buf.append(lines[i].strip()); i += 1
        p = doc.add_paragraph(); add_inline(p, " ".join(buf))
    doc.core_properties.title = title or "Investment Memo"
    doc.core_properties.author = "fundamental-analysis plugin"
    doc.core_properties.comments = "Not investment advice. Fundamental analysis only."
    doc.save(dst)
    return n_tables


def main(argv=None):
    ap = argparse.ArgumentParser(description="Convert a fundamental-analysis memo (Markdown) to Word (.docx).")
    ap.add_argument("input"); ap.add_argument("output")
    ap.add_argument("--engine", choices=["auto", "python-docx", "pandoc"], default="auto")
    ap.add_argument("--landscape", action="store_true"); ap.add_argument("--title")
    ap.add_argument("--style", help="house style JSON (default: templates/house-style.json); see templates/house-style.json")
    a = ap.parse_args(argv)
    if not os.path.exists(a.input):
        print(f"Input not found: {a.input}", file=sys.stderr); return 1
    engine = a.engine
    if engine == "auto":
        try:
            import docx  # noqa: F401
            engine = "python-docx"
        except ImportError:
            engine = "pandoc"
    if engine == "pandoc":
        run_pandoc(a.input, a.output); print(f"Wrote {a.output} (pandoc)"); return 0
    try:
        n = build_with_python_docx(a.input, a.output, a.landscape, a.title, house_style.load(a.style))
    except ImportError:
        print("python-docx is required: pip install python-docx (or use --engine pandoc)", file=sys.stderr); return 1
    print(f"Wrote {a.output} (python-docx; {n} tables)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
