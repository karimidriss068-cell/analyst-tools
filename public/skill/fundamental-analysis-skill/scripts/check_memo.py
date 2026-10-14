#!/usr/bin/env python3
"""check_memo.py - lint a fundamental-analysis memo (markdown). Usage: python check_memo.py memo.md [--quick]
Checks: 13 numbered sections in order, Appendix A / Appendix D, [F]/[E]/[O] tags, citations, scenario probabilities
sum to 100, no technical-analysis terms, no buy/sell/hold rating words, disclaimer, 'not found' usage.
Exit code 1 if any hard check fails. Not investment advice."""
import re, sys
path = next((a for a in sys.argv[1:] if not a.startswith('-')), None)
if not path:
    sys.exit('usage: check_memo.py memo.md [--quick]')
t = open(path, encoding='utf-8').read()
fails, warns = [], []
heads = re.findall(r'(?m)^#{1,3}\s*(\d{1,2})\.\s+(.+)$', t)
nums = [int(n) for n, _ in heads if 1 <= int(n) <= 13]
want = list(range(1, 14))
seq = []
for n in nums:
    if n == len(seq) + 1: seq.append(n)
if seq != want:
    fails.append(f'sections 1..13 not found in order (found in order: {seq})')
if not re.search(r'(?mi)^#{1,3}\s*Appendix A', t): warns.append('Appendix A (reconciliation) heading missing')
if not re.search(r'(?mi)(Appendix D|Verification log)', t): fails.append('verification log / Appendix D missing')
tags = {k: len(re.findall(r'\[' + k + r'\]|\*\*\[' + k + r'\]\*\*', t)) for k in 'FEO'}
if sum(tags.values()) == 0: fails.append('no [F]/[E]/[O] tags found')
cites = len(re.findall(r'\[Source:|\[S\d+[,\]]', t))
if cites < (3 if '--quick' in sys.argv else 5): fails.append(f'too few citations ({cites})')
m = re.findall(r'(?mi)^\|\s*(Bear|Base|Bull)\s*\|\s*(\d+(?:\.\d+)?)\s*%', t)
if len(m) >= 3:
    s = sum(float(p) for _, p in m[:3])
    if abs(s - 100) > 0.01: fails.append(f'bear/base/bull probabilities sum to {s}, not 100')
else:
    warns.append('scenario probability rows (Bear/Base/Bull) not found in section 3 table')
for w in ['RSI', 'MACD', 'moving average', 'support level', 'resistance level', 'candlestick', 'Bollinger', 'golden cross']:
    if re.search(r'(?i)\b' + re.escape(w) + r'\b', t): fails.append(f'technical-analysis term: {w}')
for w in [r'\bstrong buy\b', r'\bprice target\b', r'\brating:\s*(buy|sell|hold)\b', r'\bwe recommend (buying|selling|holding)\b', r'\bposition siz']:
    if re.search(w, t, re.I): fails.append(f'rating/advice phrase: {w}')
if not re.search(r'(?i)not investment advice', t): fails.append('"Not investment advice" disclaimer missing')
nf = len(re.findall(r'(?i)not found|not disclosed', t))
print(f'file={path} chars={len(t)} tags={tags} citations={cites} not_found_or_not_disclosed={nf}')
for w in warns: print('WARN', w)
for f in fails: print('FAIL', f)
print('RESULT', 'FAIL' if fails else 'PASS')
sys.exit(1 if fails else 0)
