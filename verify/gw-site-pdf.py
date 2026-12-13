#!/usr/bin/env python3
"""verify/gw-site-pdf.py: the text of a page of GW's rules site that the owner saved from a real browser as a PDF (print to PDF), in the
line form of the pages saved as text (verify/.cache/gw-site/<slug>.txt; verify/gw-site.js reads it): one item per line, top to bottom.

    python3 -I verify/gw-site-pdf.py <page.pdf> <out.txt> [--columns]

It reads the words and their places (pdftotext -bbox, poppler), drops the dot leaders the print draws between a label and its value
(". . . . 190 pts"), and the browser's print header and footer (date, page title, URL, "n/N"). A line's words left of its value are one
line, the value ("190 pts", "▲ (+20) 400 pts", a card's ▲ marker) another, as the site's text has them. With --columns (a points page,
printed as a grid of cards in two columns): each column is read top to bottom through every page, the left column then the right, so a card
a page break cuts stays whole; the cards' order differs from the site's, which nothing reads (verify/gw-site.js reads each card by its
heading). Without it (an updates page, one column): the page's lines in order. Nothing is added or reworded; the words are the PDF's."""
import re, subprocess, sys, html

def words(pdf):
    out = subprocess.run(['pdftotext', '-bbox', pdf, '-'], check=True, capture_output=True, text=True).stdout
    pages = []
    for pg in re.findall(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', out, re.S):
        w, h, body = float(pg[0]), float(pg[1]), pg[2]
        ws = [(float(a), float(b), float(c), float(d), html.unescape(t)) for a, b, c, d, t in
              re.findall(r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', body)]
        pages.append((w, h, ws))
    return pages

def is_leader(t):
    return re.fullmatch(r'[.…]+', t) is not None

def lines_of(ws, x0, x1, stops=False):
    """the words with x0 <= xMin < x1, grouped into lines by their baseline; each line [(x, text)] left to right"""
    ws = sorted([w for w in ws if x0 <= w[0] < x1], key=lambda w: (w[3], w[0]))
    rows = []
    for w in ws:
        if rows and abs(rows[-1][0] - w[3]) <= 2.0: rows[-1][1].append(w)
        else: rows.append([w[3], [w]])
    out = []
    for r in rows:
        line, rw = [], sorted(r[1], key=lambda w: w[0])
        for j, w in enumerate(rw):
            # (on a page of prose, stops: a full stop the print sets as a word of its own, touching the word before it and not followed by
            # more dots, "WARLORD" ".", is the word's; a points page's leader dots touch words too, so there every dot goes)
            if is_leader(w[4]):
                nxt = rw[j + 1][4] if j + 1 < len(rw) else ''
                if stops and line and not is_leader(nxt) and w[0] - line[-1][2] < 0.5: line[-1] = (line[-1][0], line[-1][1], w[2], line[-1][3], line[-1][4] + w[4])
                continue
            line.append(w)
        if line: out.append(line)
    return out

def clean(t):
    return t   # (a word with a leader's dots in it: none in the pages saved so far; the leaders are words of their own, dropped above)

VALUE = re.compile(r'^(?:[▲▼](?: \([+-]\d+\))? ?)?(?:\d+ pts)?$')

def emit(row, x0, width):
    """a line: its words; its value ("190 pts", "▲ (+20) 400 pts", a card's ▲ marker, a detachment's "1DP") a line of its own, as the site's text has it.
    Returns [(text, height)]"""
    h = max(w[3] - w[1] for w in row)
    left = ' '.join(x for x in (clean(w[4]) for w in row if w[0] < x0 + width * 0.6) if x)
    right = ' '.join(x for x in (clean(w[4]) for w in row if w[0] >= x0 + width * 0.6) if x)
    if right and (VALUE.match(right) or re.fullmatch(r'\d+DP', right)): return [(t, h) for t in (left, right) if t]
    return [(' '.join(t for t in (left, right) if t), h)]

def header_footer(row, h):
    y = row[0][3]
    text = ' '.join(w[4] for w in row)
    return y < 30 or y > h - 25 or re.match(r'^\d+/\d+/\d+, \d+:\d+ [AP]M', text) or text.startswith('https://40k-rules.warhammer-community.com') or re.fullmatch(r'\d+/\d+', text)

def join_lists(lines):
    """a LEADER / SUPPORT list the print wraps over several lines: one line, as the site's text has it (up to the card's next heading
    (larger print), value, cost band, WARGEAR OPTIONS, LEADER / SUPPORT or UPDATED tag)"""
    out, i = [], 0
    while i < len(lines):
        t, h = lines[i]; out.append(t); i += 1
        if t in ('LEADER', 'SUPPORT'):
            parts = []
            stop = lambda x: x[1] >= 12 or VALUE.match(x[0]) or x[0].startswith('YOUR ') or x[0] in ('WARGEAR OPTIONS', 'LEADER', 'SUPPORT') or 'UPDATED' in x[0]
            while i < len(lines) and not stop(lines[i]):
                parts.append(lines[i][0]); i += 1
            if parts: out.append(' '.join(parts))
    return out

def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    pdf, dst = a[0], a[1]
    pages = words(pdf)
    lines = []
    if '--columns' in sys.argv:
        pw, ph, ws = pages[0]
        # (the page's heading, above the first card, across both columns: "DEATHWATCH", "v1.7", "FACTION POINTS", "UNITS")
        first = min(w[1] for w in ws if w[4] == 'UNITS') + 15
        top = [w for w in ws if w[1] < first]
        for row in lines_of(top, 0, pw):
            if not header_footer(row, ph): lines.append((' '.join(clean(x[4]) for x in row if clean(x[4])), 99))
        # the two columns of cards: the left from the margin, the right from the middle less the gutter (its cards start at x≈302); each
        # section (from a heading of the page's larger print, "SPACE MARINES", "DETACHMENTS", to the next) both columns in turn
        heads = sorted({(k, w[1]) for k, (_, _, ws2) in enumerate(pages) for w in ws2 if w[3] - w[1] > 16 and not (k == 0 and w[1] < first)})
        bounds = [(0, -1.0)] + [(k, y - 1) for k, y in heads] + [(len(pages), 0.0)]
        for sec in range(len(bounds) - 1):
            lo, hi = bounds[sec], bounds[sec + 1]
            for c0, c1 in [(0, pw / 2 - 2), (pw / 2 - 2, pw)]:
                for k, (pw2, ph2, ws2) in enumerate(pages):
                    body = [w for w in ws2 if not (k == 0 and w[1] < first) and lo <= (k, w[1]) < hi]
                    for row in lines_of(body, c0, c1):
                        if header_footer(row, ph2): continue
                        lines += emit(row, max(c0, 35), (c1 - c0) - (35 if c0 == 0 else 0))
    else:
        for (pw, ph, ws) in pages:
            for row in lines_of(ws, 0, pw, stops=True):
                if header_footer(row, ph): continue
                lines.append((' '.join(clean(x[4]) for x in row if clean(x[4])), 99))
    out = join_lists([l for l in lines if l[0].strip()])
    open(dst, 'w', encoding='utf-8').write('\n'.join(out) + '\n')

main()
