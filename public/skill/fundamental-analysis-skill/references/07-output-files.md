# Producing Word and Excel files in Claude chat

Be honest about what you produced. Never claim a file exists unless the tool created it and you can name it.

## Requirements
Claude can create downloadable files only when **Code execution and file creation** is enabled for the user/organization. If it is off: deliver the memo as chat text (markdown) and tell the user how to turn it on (Settings > Capabilities; Team/Enterprise: an Owner enables it). Mobile apps may display or download generated files differently from web/desktop - tell the user to use web/desktop if a file does not appear.

## Word memo (.docx)
Preferred path (bundled script, house style):
1. Save the final memo as `memo.md` (the exact text delivered in chat).
2. `python scripts/make_docx.py memo.md memo.docx` (needs `python-docx`; if missing and the sandbox has network access, `pip install -r scripts/requirements.txt`).
3. Optional house style: edit `templates/house-style.json` (firm name, accent colour, extra disclaimer) before step 2.
Fallback if the script cannot run: use Claude's built-in document creation (Word skill) to create the memo from `memo.md`, keeping the 13 headings, tables, and the disclaimer footer. Last resort: give the markdown.

## Excel model (.xlsx) - deep mode, or when asked
1. Follow `references/08-excel-model-spec.md` (sheets, live formulas, input/source conventions, valuation-call rule).
2. Create the workbook with Python `openpyxl` in the sandbox (or Claude's built-in spreadsheet creation). Fill ONLY values you sourced and cited in the pass notes; leave unknown inputs blank so dependent formulas show `n/a`.
3. Check the result: scan for error cells; recalculate with LibreOffice headless if it exists; report "N formulas, M errors" or "formulas not recalculated in the sandbox - Excel calculates on open".
4. If no file creation is available, say so and give the key tables in chat instead.

## Connector download links (no sandbox needed)
`get_download_link` with kind `memo_docx`, `memo_xlsx`, `memo_pdf`, `tearsheet_pdf`, `comps_xlsx` returns URLs that generate the files from live data when the USER opens them in a browser. Say plainly: these are machine-generated from filings and the user's own inputs (no default assumptions) and are NOT your reconciled memo; the reconciled analysis is the chat memo (and the Word/Excel built from it above).

## Final message wording
"Files produced in this chat: memo.docx (built from the memo above), model.xlsx (live formulas; N formulas checked, 0 errors). Not produced: <anything not made>. Connector links: <urls> (no default assumptions)."
