# Peer-count rule: widening in labelled steps (0.7.0)

Code: `lib/comps.js` (constant `WIDEN`), `lib/peers.js` (`pickGroupPeers`), `lib/memo/peerstats.js` (`mixScreen` size band). Tests: `test/peer-widening.js`, `test/peer-jnj-identical.js`.

## The rule

1. Peers are chosen as before: the same SIC code (and the sibling codes of the 3-digit group when the same-code list is short), nearest in size, then the screens (data quality, business mix, and for a large target the size band and the debt screen).
2. The count that matters is **per multiple**: the fewest peers with a meaningful value (positive and below the not-meaningful limit) for any multiple the target uses (EV/EBITDA, P/E, EV/Revenue; P/E only for a bank or insurer).
3. When that count is below **4**, the search widens in labelled steps and stops as soon as every multiple has 4 meaningful values:
   - **Step 1: the wider industry group.** All codes of the target's 3-digit SIC group (for KO, 2080 widens to 2080-2089) are read in full, and the next 14 companies nearest in size that were not already considered are added.
   - **Step 2: the size band is relaxed from 5% to 3%** of the target's market cap or revenue (applies only to a large target, the only case where a size band is used).
   - **Step 3: relaxed to 2%: the quality floor.** It is never relaxed further, and the business-mix, data and debt screens are never relaxed.
4. When the floor is reached with fewer than 4, the peer section says so plainly, with the count per multiple, and the range shown for those multiples is minimum to maximum instead of the interquartile range.

No company list is written by hand: every candidate comes from the SEC industry codes and the size table. The 2-digit "major group" is not used, because it mixes different businesses (NKE's major group 30 is tyres and plastic products).

## Where it shows

- Section 7 (quick and deep): "Peer search widened ..." or "Fewer than 4 peers could be found for some multiples ..." with each step, how many candidates it read and the counts after it. When no widening was needed: the count per multiple.
- The peer table's "Why chosen" column says "SIC group 208x; widening step 1" for a peer that came in through a step.
- "Industry codes searched" lists the whole group when step 1 ran.

## What it does not change

- **JNJ**: 11 peers pass the screens and every multiple has 9 or more meaningful values, so the rule never runs. `test/peer-jnj-identical.js` recomputes JNJ's peer set and medians offline from the shipped cache and compares them with a golden file captured from the code before the rule existed.
- **Quick and deep**: inclusion never uses the revenue mix, so the decision to widen and every step are identical at both depths (tested).
- **User-supplied peers** are never widened.
- **Reference comps** (a fixed list per company, `lib/memo/reference-comps.json`, for JNJ: MRK, BMY, GILD, AstraZeneca) are shown in their own table, labelled "not included in the median", and never enter the median.

## Results for the test companies (2026-10-22)

| Company | Peers used before | Peers used after (meaningful values EV/EBITDA / P/E / EV/Rev) | Widening |
|---|---|---|---|
| AAPL | 2 (DELL, CSCO) | 4: DELL, IBM, CSCO, ANET (4/4/4) | steps 1-3; minimum reached at the 2% floor |
| KO | 2 (PEP, KDP) | 4: PEP, KDP, MNST, BF-B (4/3/4) | steps 1-3; P/E has 3 meaningful values, stated plainly |
| CAT | 3 (BKR, FTI, DOV) | 5: BKR, CNH, FTI, NOV, DOV (3/5/5) | steps 1-3; EV/EBITDA has 3, stated plainly |
| MSFT | 2 (ORCL, CRM) | 4: META, GOOGL, ORCL, CRM (4/4/4) | step 1 (group 737x); minimum reached |
| HD | 1 (LOW) | 1: LOW (1/1/1) | steps 1-3; fewer than 4 stated plainly (no other large company in group 521x) |
| XOM | 4 (CVX, MPC, PSX, COP) | 4: same (3/4/4) | steps 1-3 (EV/EBITDA had 3); still 3, stated plainly |
| JPM | 7 | 7 (P/E 7) | not needed |
| WMT | 2 (COST, TGT) | 4: COST, TGT, DG, DLTR (4/4/4) | steps 1-3; minimum reached |
| NKE | 2 (DECK, CROX) | 2 (2/2/2) | steps 1-3; fewer than 4 stated plainly (group 302x has no other company with a ticker and size data) |
| PEP | 3 (KO, KDP, BF-B) | 7: KO, KDP, TAP, MNST, PRMB, BF-B, CELH (6/4/7) | steps 1-2; minimum reached at 3% |
| JNJ | 8 + 3 MedTech | unchanged (11/9/11) | not run |
| O | 8 | unchanged (6/6/7) | not needed |

"Before" is the 0.6.5 rule run on the same day (`scripts/peer-report.js`); prices move, so counts near a threshold can change from day to day.
