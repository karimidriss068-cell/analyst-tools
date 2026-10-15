# Accuracy audit (independent verification)

Method: the tool's figure (companyfacts-based pipeline, latest fiscal year) is compared with the number printed in the **10-K's own financial-statement tables**, read from the filing HTML by `lib/audit/statements.js` (no XBRL facts used).
USD figures MATCH when equal after the statement's own rounding (+/- 0.51 of the presentation unit); per-share figures when equal to the cent. `EXPLAINED` = the filing does not present the line and the tool value is DERIVED with an independently checked input. A ticker is reported **VERIFIED** only if all 8 figures are MATCH or EXPLAINED.

## Summary

| Ticker | Filing | Period | Matched | Status |
|---|---|---|---|---|
| ABBV | 10-K 0001551152-26-000008 | 2025-12-31 | 8/8 | VERIFIED |
| JNJ | 10-K 0000200406-26-000016 | 2025-12-28 | 8/8 | VERIFIED |
| LLY | 10-K 0000059478-26-000013 | 2025-12-31 | 8/8 | VERIFIED |
| MRK | 10-K 0000310158-26-000063 | 2025-12-31 | 8/8 | VERIFIED |
| PFE | 10-K 0000078003-26-000026 | 2025-12-31 | 8/8 | VERIFIED |

## ABBV — 10-K for the year ended 2025-12-31 (accession 0001551152-26-000008)

| Figure | Tool value | Filing value | Where in the filing | Result |
|---|---|---|---|---|
| Revenue | 61,160m | 61,160m | Item 8, Consolidated Statements of Earnings (table #94), row "Net revenues"; Net revenues | MATCH |
| Operating income | 15,075m | 15,075m | Item 8, Consolidated Statements of Earnings (table #94), row "Operating earnings"; Operating earnings | MATCH |
| Net income | 4,226m | 4,226m | Item 8, Consolidated Statements of Earnings (table #94), row "Net earnings attributable to AbbVie Inc."; Net earnings attributable to AbbVie Inc. | MATCH |
| Diluted EPS | 2.36 | 2.36 | Item 8, Consolidated Statements of Earnings (table #94), row label; Diluted earnings per share attributable to AbbVie Inc. | MATCH |
| Operating cash flow | 19,030m | 19,030m | Item 8, Consolidated Statements of Cash Flows (table #102), row "Cash flows from operating activities"; Cash flows from operating activities | MATCH |
| Capital expenditure | 1,214m | -1,214m | Item 8, Consolidated Statements of Cash Flows (table #102), row "Acquisitions of property and equipment"; Acquisitions of property and equipment | MATCH |
| Dividends per share | 6.65 | 6.65 | Item 8, MD&A text (prose); MD&A text: "Dividends Cash dividends declared per common share totaled $ 6.65 in 2025" | MATCH |
| Total debt | 67,496m | 67,496m | Item 8, Consolidated Balance Sheets (table #98), debt rows summed; Short-term borrowings = 2499 + Current portion of long-term debt and finance lease obligations = 6056 + Long-term debt a | MATCH |

## JNJ — 10-K for the year ended 2025-12-28 (accession 0000200406-26-000016)

| Figure | Tool value | Filing value | Where in the filing | Result |
|---|---|---|---|---|
| Revenue | 94,193m | 94,193m | Item 8, consolidated statements of earnings (Dollars and Shares in Mill (table #75), row "Sales to customers"; Sales to customers | MATCH |
| Operating income | 25,287m | 25,287m | Item 8, income statement: no operating-income line is presented; Sales to customers 94193 less Cost of products sold 30256, Selling, marketing and administrative expenses 23676, Researc | EXPLAINED — Filing does not present operating income. Independent build from the statement's own rows: Sales to customers 94193 less Cost of products sold 30256, Selling, marketing and administrative expenses 23676, Research and development expense 14665, In-process research and development impairments 81, Restructuring 228 = 25,287 (millions). Tool value is DERIVED (Operating income (derived) = pretax income - non-operating items presented on the income statement (Interest income; Interest expense, net of portion capitalized (Note 4); Other (income) expense, net) = 32,581 - (7,294) = 25,287 USD m). Pre-tax income row "Earnings before provision for taxes on income" 32581 vs tool 32581 -> MATCH. |
| Net income | 26,804m | 26,804m | Item 8, consolidated statements of earnings (Dollars and Shares in Mill (table #75), row "Net earnings"; Net earnings | MATCH |
| Diluted EPS | 11.03 | 11.03 | Item 8, consolidated statements of earnings (Dollars and Shares in Mill (table #75), row label; Continuing operations - diluted | MATCH |
| Operating cash flow | 24,530m | 24,530m | Item 8, Consolidated Financial Statements 46 Johnson & Johnson and subsidiaries c (table #81), row "Net cash flows from operating activities"; Net cash flows from operating activities | MATCH |
| Capital expenditure | 4,832m | -4,832m | Item 8, Consolidated Financial Statements 46 Johnson & Johnson and subsidiaries c (table #81), row "Additions to property, plant and equipment"; Additions to property, plant and equipment | MATCH |
| Dividends per share | 5.14 | 5.14 | Item 8, table #79 (amount in equity-statement label); Cash dividends paid ($ 5.14 per share) | MATCH |
| Total debt | 47,933m | 47,933m | Item 8, consolidated balance sheets At December 28, 2025 and December 29, 2 (table #73), debt rows summed; Loans and notes payable (Note 7) = 8495 + Long-term debt (Note 7) = 39438 | MATCH |

## LLY — 10-K for the year ended 2025-12-31 (accession 0000059478-26-000013)

| Figure | Tool value | Filing value | Where in the filing | Result |
|---|---|---|---|---|
| Revenue | 65,179m | 65,179m | Item 8, Consolidated Statements of Operations ELI LILLY AND COMPANY AND (table #23), row "Revenue"; Revenue | MATCH |
| Operating income | 26,302m | 26,302m | Item 8, income statement: no operating-income line is presented; Revenue 65179 less Cost of sales 11052, Research and development 13337, Marketing, selling, and administrative 11094, Ac | EXPLAINED — Filing does not present operating income. Independent build from the statement's own rows: Revenue 65179 less Cost of sales 11052, Research and development 13337, Marketing, selling, and administrative 11094, Acquired in-process research and development 2910, Asset impairment, restructuring, and other special charges 484 = 26,302 (millions). Tool value is DERIVED (Operating income (derived) = pretax income - non-operating items presented on the income statement (Other net, (income) expense) = 25,731 - (-571) = 26,302 USD m). Pre-tax income row "Income before income taxes" 25731 vs tool 25731 -> MATCH. |
| Net income | 20,640m | 20,640m | Item 8, Consolidated Statements of Operations ELI LILLY AND COMPANY AND (table #23), row "Net income"; Net income | MATCH |
| Diluted EPS | 22.95 | 22.95 | Item 8, Consolidated Statements of Operations ELI LILLY AND COMPANY AND (table #23), row label; Diluted | MATCH |
| Operating cash flow | 16,813m | 16,813m | Item 8, Consolidated Statements of Cash Flows ELI LILLY AND COMPANY AND (table #27), row "Net Cash Provided by Operating Activities"; Net Cash Provided by Operating Activities | MATCH |
| Capital expenditure | 7,841m | -7,841m | Item 8, Consolidated Statements of Cash Flows ELI LILLY AND COMPANY AND (table #27), row "Purchases of property and equipment"; Purchases of property and equipment | MATCH |
| Dividends per share | 6.23 | 6.23 | Item 8, table #26 (amount in equity-statement label); Cash dividends declared per share: $ 6.23 | MATCH |
| Total debt | 42,503m | 42,503m | Item 8, Consolidated Balance Sheets ELI LILLY AND COMPANY AND SUBSIDIARIES (table #25), debt rows summed; Short-term borrowings and current maturities of long-term debt = 1635 + Long-term debt = 40868 | MATCH |

## MRK — 10-K for the year ended 2025-12-31 (accession 0000310158-26-000063)

| Figure | Tool value | Filing value | Where in the filing | Result |
|---|---|---|---|---|
| Revenue | 65,011m | 65,011m | Item 8, Consolidated Statement of Income Merck & Co (table #44), row "Sales"; Sales | MATCH |
| Operating income | 21,218m | 21,218m | Item 8, income statement: no operating-income line is presented; Sales 65011 less Cost of sales 16382, Selling, general and administrative 10733, Research and development 15789, Restruc | EXPLAINED — Filing does not present operating income. Independent build from the statement's own rows: Sales 65011 less Cost of sales 16382, Selling, general and administrative 10733, Research and development 15789, Restructuring costs 889 = 21,218 (millions). Tool value is DERIVED (Operating income (derived) = pretax income - non-operating items presented on the income statement (Other (income) expense, net) = 21,067 - (-151) = 21,218 USD m). Pre-tax income row "Income Before Taxes" 21067 vs tool 21067 -> MATCH. |
| Net income | 18,254m | 18,254m | Item 8, Consolidated Statement of Income Merck & Co (table #44), row "Net Income Attributable to Merck & Co., Inc."; Net Income Attributable to Merck & Co., Inc. | MATCH |
| Diluted EPS | 7.28 | 7.28 | Item 8, Consolidated Statement of Income Merck & Co (table #44), row label; Earnings per Common Share Assuming Dilution Attributable to Merck & Co., Inc. Common Shareholders | MATCH |
| Operating cash flow | 16,472m | 16,472m | Item 8, Consolidated Statement of Cash Flows Merck & Co (table #48), row "Net Cash Provided by Operating Activities"; Net Cash Provided by Operating Activities | MATCH |
| Capital expenditure | 4,112m | -4,112m | Item 8, Consolidated Statement of Cash Flows Merck & Co (table #48), row "Capital expenditures"; Capital expenditures | MATCH |
| Dividends per share | 3.28 | 3.28 | Item 8, table #47 (amount in equity-statement label); Cash dividends declared on common stock ($ 3.28 per share) | MATCH |
| Total debt | 49,339m | 49,339m | Item 8, Consolidated Balance Sheet Merck & Co (table #46), debt rows summed; Loans payable and current portion of long-term debt = 2589 + Long-Term Debt = 46750 | MATCH |

## PFE — 10-K for the year ended 2025-12-31 (accession 0000078003-26-000026)

| Figure | Tool value | Filing value | Where in the filing | Result |
|---|---|---|---|---|
| Revenue | 62,579m | 62,579m | Item 8, Consolidated Statements of Operations Pfizer Inc (table #114), row "Total revenues"; Total revenues | MATCH |
| Operating income | 14,244m | 14,244m | Item 8, income statement: no operating-income line is presented; Total revenues 62579 less Cost of sales 16067, Selling, informational and administrative expenses 13794, Research and de | EXPLAINED — Filing does not present operating income. Independent build from the statement's own rows: Total revenues 62579 less Cost of sales 16067, Selling, informational and administrative expenses 13794, Research and development expenses 10437, Acquired in-process research and development expenses 1613, Amortization of intangible assets 4874, Restructuring charges and certain acquisition-related costs 1550 = 14,244 (millions). Tool value is DERIVED (Operating income (derived) = pretax income - non-operating items presented on the income statement (Other (income)/deductions net) = 7,520 - (-6,724) = 14,244 USD m). Pre-tax income row "Income from continuing operations before provision/(benefit) for taxes on income" 7520 vs tool 7520 -> MATCH. |
| Net income | 7,771m | 7,771m | Item 8, Consolidated Statements of Operations Pfizer Inc (table #114), row "Net income attributable to Pfizer Inc. common shareholders"; Net income attributable to Pfizer Inc. common shareholders | MATCH |
| Diluted EPS | 1.36 | 1.36 | Item 8, Consolidated Statements of Operations Pfizer Inc (table #114), header section; Income from continuing operations attributable to Pfizer Inc. common shareholders (under "Earnings per common share--dil | MATCH |
| Operating cash flow | 11,704m | 11,704m | Item 8, Consolidated Statements of Cash Flows Pfizer Inc (table #122), row "Net cash provided by/(used in) operating activities"; Net cash provided by/(used in) operating activities | MATCH |
| Capital expenditure | 2,629m | -2,629m | Item 8, Consolidated Statements of Cash Flows Pfizer Inc (table #122), row "Purchases of property, plant and equipment"; Purchases of property, plant and equipment | MATCH |
| Dividends per share | 1.72 | 1.72 | Item 8, table #120 (amount in equity-statement label); Cash dividends declared, per share: $ 1.72 | MATCH |
| Total debt | 64,795m | 64,795m | Item 8, Consolidated Balance Sheets Pfizer Inc (table #118), debt rows summed; Short-term borrowings, including current portion of long-term debt: 2025-$ 2,997 ; 2024-$ 3,747 = 3154 + Long-term debt  | MATCH |

