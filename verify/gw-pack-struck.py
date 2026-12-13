#!/usr/bin/env python3
"""verify/gw-pack-struck.py: the words GW's Faction Pack PDFs print struck through (deleted).

GW's 9 Dec 2026 Faction Packs show a change after the first iteration in red, and a deleted word in red with a red line through it
("Changes applied after the first iteration of this Faction Pack will be highlighted in red"). pdftotext (the cached .txt every reader
uses) keeps struck words as live text. This script finds them: a thin horizontal line or rectangle (at most 2pt high, of any colour: the
change lists on p1 strike in black, the pages in red) that runs through a word between 25% and 75% of its height, over at least half its
width (an underline runs below that). An enhancement's UPGRADE badge, struck as a decoration, is left out.
Each run of struck words on one text line is written with the words around it on that line (up to 4 before and after, no gap wider
than 12pt: the same column), the needle verify/texts.js looks for in the app's texts (gate check STRUCK).

  python3 -I verify/gw-pack-struck.py --write     every faction pack PDF in verify/.cache/gw → verify/sources/gw-struck.json
  python3 -I verify/gw-pack-struck.py <file.pdf>  print one PDF's struck runs
"""
import sys, os, json, hashlib, re
import pdfplumber

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.environ.get('KODEX_CACHE') or os.path.join(ROOT, 'verify', '.cache')
OUT = os.path.join(ROOT, 'verify', 'sources', 'gw-struck.json')

def segments(p):
    out = []
    for o in list(p.lines) + [r for r in p.rects if r['height'] <= 2] + [c for c in p.curves if c['height'] <= 2]:
        if (o['x1'] - o['x0']) < 2: continue
        out.append((o['x0'], o['x1'], (o['top'] + o['bottom']) / 2))
    return out

def struck(path):
    runs = []
    with pdfplumber.open(path) as pdf:
        for pi, p in enumerate(pdf.pages):
            segs = segments(p)
            if not segs: continue
            words = p.extract_words(use_text_flow=False, keep_blank_chars=False)
            hit = set()
            for i, w in enumerate(words):
                h = w['bottom'] - w['top']
                for (x0, x1, y) in segs:
                    if not (w['top'] + 0.25 * h <= y <= w['bottom'] - 0.25 * h): continue
                    ov = min(x1, w['x1']) - max(x0, w['x0'])
                    if ov >= 0.5 * (w['x1'] - w['x0']): hit.add(i); break
            if not hit: continue
            # a row: the words of one text line (tops within 2pt: a keyword in capitals sits a little lower), ordered by x
            seen = set()
            for i in sorted(hit, key=lambda k: (words[k]['top'], words[k]['x0'])):
                if i in seen: continue
                row = sorted([j for j in range(len(words)) if abs(words[j]['top'] - words[i]['top']) <= 2], key=lambda j: words[j]['x0'])
                at = row.index(i)
                # the run: struck words next to each other on the row
                a = b = at
                while b + 1 < len(row) and row[b + 1] in hit and words[row[b + 1]]['x0'] - words[row[b]]['x1'] <= 12: b += 1
                for j in row[a:b + 1]: seen.add(j)
                lo = a
                while lo - 1 >= 0 and a - (lo - 1) <= 4 and words[row[lo]]['x0'] - words[row[lo - 1]]['x1'] <= 12: lo -= 1
                hi = b
                while hi + 1 < len(row) and (hi + 1) - b <= 4 and words[row[hi + 1]]['x0'] - words[row[hi]]['x1'] <= 12: hi += 1
                t = lambda js: ' '.join(words[j]['text'] for j in js)
                # (an enhancement's UPGRADE badge has a line through it: a decoration, no deletion)
                if t(row[a:b + 1]) == 'UPGRADE': continue
                runs.append({ 'page': pi + 1, 'y': round(words[i]['top'], 1), 'struck': t(row[a:b + 1]), 'before': t(row[lo:a]), 'after': t(row[b + 1:hi + 1]) })
    # (one text line found twice, from two of its words whose tops are a little apart: "A: [Yes.]" and "[A: Yes.]", the same words within
    # 2pt: kept once, the run with the most words struck)
    txt = lambda r: ' '.join(x for x in (r['before'], r['struck'], r['after']) if x)
    out = []
    for r in runs:
        k = next((o for o in out if o['page'] == r['page'] and abs(o['y'] - r['y']) <= 2 and txt(o) == txt(r)), None)
        if k is None: out.append(r)
        elif len(r['struck']) > len(k['struck']): out[out.index(k)] = r
    return out

def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f: h.update(f.read())
    return h.hexdigest()

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] != '--write':
        for r in struck(sys.argv[1]): print(json.dumps(r, ensure_ascii=False))
        sys.exit(0)
    d = os.path.join(CACHE, 'gw')
    files = sorted(f for f in os.listdir(d) if f.endswith('.pdf') and 'faction_pack' in f)
    out = { '_about': 'The words GW\'s Faction Pack PDFs print struck through (deleted: a line through the words, red on the pages, black in p1\'s list of changes), which the cached pdftotext texts keep as live text: per PDF (its sha256), each run of struck words on one text line with the words around it there (before, after). Written by verify/gw-pack-struck.py; verify/texts.js (gate check STRUCK) fails on any app text that holds a run with its words around it. The owner\'s decision of 13 Dec 2026: where the Faction Pack PDF and GW\'s rules site disagree, the app follows the PDF, its struck words read as deleted.',
            'command': 'python3 -I verify/gw-pack-struck.py --write', 'pdfplumber': pdfplumber.__version__, 'files': {} }
    for f in files:
        out['files'][f] = { 'sha256': sha(os.path.join(d, f)), 'struck': struck(os.path.join(d, f)) }
    with open(OUT, 'w') as fh: fh.write(json.dumps(out, indent=1, ensure_ascii=False) + '\n')
    print('gw-pack-struck: ' + str(len(files)) + ' packs, ' + str(sum(len(v['struck']) for v in out['files'].values())) + ' struck runs → verify/sources/gw-struck.json')
