# Peer rules test: JNJ (2026-10-20)

Test only: the default peer rules are unchanged. Each column is the real valuation stage run under the rule named.

## Medians side by side (median [n peers with a meaningful value], interquartile range)

| Multiple | A Current rules | B Widened screen (adds SIC 2833, 2835, 2836) | C Custom peers MRK, BMY, GILD | D Custom peers MRK, BMY, GILD, AZN |
|---|---|---|---|---|
| EV/EBITDA | 18.9x [n=11] (16.1x-29.2x) | 18.4x [n=10] (15.2x-32.1x) | 23.5x [n=2] (16.7x-30.4x) | 23.5x [n=2] (16.7x-30.4x) |
| P/E | 31.5x [n=9] (23.3x-43.1x) | 30.1x [n=8] (26.3x-40.5x) | 13.6x [n=1] (13.6x-13.6x) | 13.6x [n=1] (13.6x-13.6x) |
| EV/Revenue | 4.96x [n=11] (3.66x-7.57x) | 6.20x [n=11] (4.16x-8.15x) | 6.20x [n=3] (4.71x-6.67x) | 6.20x [n=3] (4.71x-6.67x) |

## Who was used, and the industry codes searched

### A - Current rules

- Codes searched: 2834 (same code as the target); 3841 / 3842 / 3845 (Med Tech segment peers)
- Included (11): LLY, MRK, PFE, ABBV, BMY, ABT, TEVA, REGN, MDT, SYK, ISRG
- Shown but excluded (6): VTRS (Too small to compare: market cap 3.4% of the target's (limit 5.0%).); BHC (Too small to compare: market cap 0.4% of the target's (limit 5.0%).); ZTS (Animal health: a different end market from a large diversified human-h); OGN (Too small to compare: market cap 0.6% of the target's (limit 5.0%).); MDLN (Too small to compare: market cap 4.8% of the target's (limit 5.0%).); MMM (Not a Med Tech peer: 3M is an industrial conglomerate; it sits under t)
- Not used: UPC: Insufficient XBRL/price data (no revenue/net income or market cap).

### B - Widened screen (adds SIC 2833, 2835, 2836)

- Codes searched: 2834 (same code as the target); 2833 (neighbouring code, searched on request); 2835 (neighbouring code, searched on request); 2836 (neighbouring code, searched on request); 3841 / 3842 / 3845 (Med Tech segment peers)
- Included (11): LLY, MRK, PFE, ABBV, BMY, ABT, AMGN, GILD, MDT, SYK, ISRG
- Shown but excluded (9): VTRS (Too small to compare: market cap 3.4% of the target's (limit 5.0%).); BHC (Too small to compare: market cap 0.4% of the target's (limit 5.0%).); ZTS (Animal health: a different end market from a large diversified human-h); OGN (Too small to compare: market cap 0.6% of the target's (limit 5.0%).); IDXX (Too small to compare: revenue 4.6% of the target's (limit 5.0%).); NBIX (Too small to compare: market cap 2.3% of the target's (limit 5.0%).); QDEL (Too small to compare: market cap 0.2% of the target's (limit 5.0%).); MDLN (Too small to compare: market cap 4.8% of the target's (limit 5.0%).); MMM (Not a Med Tech peer: 3M is an industrial conglomerate; it sits under t)
- Not used: UPC: Insufficient XBRL/price data (no revenue/net income or market cap).

### C - Custom peers MRK, BMY, GILD

- Codes searched: none: the peers were supplied by you
- Included (3): MRK, BMY, GILD

### D - Custom peers MRK, BMY, GILD, AZN

- Codes searched: none: the peers were supplied by you
- Included (3): MRK, BMY, GILD
- Not used: AZN: ASTRAZENECA PLC has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).

