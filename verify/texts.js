#!/usr/bin/env node
/* verify/texts.js: every verbatim rules text in data.js, checked against the documents it comes from.

   What it checks (each one is a "fact"; counts go to out/texts.json under checked):
     rules          D.rules: each paragraph (line) of each entry, found word for word in its source
     coreStrat      D.coreStratagems: name, cp, when, target, effect, restrictions vs GW Core Rules section 15,
                    and the packet's list of core stratagems (both ways)
     armyRule       faction armyRules: text and table rows vs Wahapedia army rules (+ the Faction Pack's Rules Updates)
     detachment     detachment rule (name, text, table), enhancements (name, pts, text) and stratagems
                    (name, cp, when, target, effect, restrictions) vs the Faction Pack where it prints the detachment,
                    else Wahapedia (+ the pack's Rules Updates); both ways (every source item must be in the app)
     unitText       unit abilities that are not datasheet abilities (enhancements, detachment/army rules on units)
     unitRules      every name in a unit's rules list opens a rule text (D.rules, army rule or detachment rule)
     packUpdate     the Faction Packs' Rules Updates ("Change to …") for every army rule, detachment item and unit ability
                    in the lists; an update that concerns the lists but matches no app text is a failure
     packDatasheet  abilities of units whose datasheet a Faction Pack prints (Knight Destrier, Defiler)
     noteForm       every app note (army/detachment rule, stratagem, ability) is GW's words alone, each quoted under a fixed source label
                    (NOTE_LABELS: "Wahapedia FAQ: “…” “…”", "FAQ (Faction Pack 1.3): “…” “…”"): no prose of the app's
     noteQuote      every quotation (“…”) inside a note, word for word in the documents its label names (GW's or Wahapedia's)
     alias, allies, coreTwin, tableAt   the rule tables' own columns, by mechanical checks (below, "the rule tables' own columns")
     refQuote       a reference sheet's quote (ref) is GW's words of the ability or stratagem it names, verbatim, and what it names is the list's
   A line marked "*Wahapedia core rules (…): …*" (a sentence GW's Core Rules PDF does not print) is checked word for word in
   Wahapedia's core rules only. A line marked "*Wahapedia … errata (…): …*" is found in the FAQ / errata of its Wahapedia pages
   (not their rules text) and is not what GW's documents print (an errata line differs from the text it amends); a "*Wahapedia FAQ: …*"
   line and a note under "Wahapedia FAQ" / "Wahapedia errata" are found there too. A note label naming a datasheet ("Pink Horrors
   datasheet") holds its quote to that datasheet's pages.
   A line the app marks as its own ("*App note, not rules text: …*") fails (appNote): a rules text is GW's words only. Any other line of a verbatim field that is in no source is a failure (also listed: notInAnySource).

   Sources (authority order): GW Core Rules, Universal Rules Updates and Faction Packs (verify/.cache/gw, read with
   `pdftotext -raw`), Wahapedia (verify/.cache/waha: <faction>.txt from waha-extract.py, and the .html pages),
   the packet's core stratagems (verify/sources/packet/core-stratagems.txt).

   Normalisation (both sides, before any comparison): see norm(), stripMarkup() and glueOf() below.
   Usage: node verify/texts.js [--data data.js] [--out verify/out/texts.json] [--provenance verify/provenance.json] [--quiet]
          node verify/texts.js --find "some words"     where a normalised phrase occurs in the sources
          node verify/texts.js --debug-dets | --debug-updates   what the parsers read from the sources
   Writes out/texts.json and provenance.json (every checked text -> document, page or section, sha256).
   Exit 1 when there is any failure not covered by verify/deviations-texts.json (a stale deviation is a failure). */
'use strict';
const fs = require('fs');
const detRules_ = d => d && d.rule ? [d.rule].concat(d.moreRules || []) : [];   // a detachment's rules: rule, then moreRules (Blood Legion's Blood Tainted)
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const VERIFY = __dirname;
const ROOT = path.resolve(VERIFY, '..');
const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const DATA = path.resolve(arg('--data', path.join(ROOT, 'data.js')));
const OUT = path.resolve(arg('--out', path.join(VERIFY, 'out', 'texts.json')));
const DEVS = path.resolve(arg('--deviations', path.join(VERIFY, 'deviations-texts.json')));
const PROV = path.resolve(arg('--provenance', path.join(VERIFY, 'provenance.json')));
const QUIET = process.argv.includes('--quiet');
const CACHE = process.env.VERIFY_CACHE ? path.resolve(process.env.VERIFY_CACHE) : path.join(VERIFY, '.cache');   // verify/currency.js points it at the newest sources

/* ------------------------------------------------------------------ normalisation */
// One function for app text and source text:
//  - NFC; soft hyphen and zero-width characters removed
//  - quotes: ‘ ’ ‚ ‛ ′ ` ´ -> '   “ ” „ ″ -> "
//  - dashes: ‐ ‑ ‒ – — ― − -> -     ellipsis … -> ...
//  - bullets ▪ ■ • ◦ ▫ ● ► and the PDF's unmapped icon glyphs (U+FFFD) removed; control characters and every
//    kind of space -> one space
//  - lower case (the PDFs print keywords in capitals or in title case; the app writes them in capitals)
//  - no space before . , ; : ! ? ) ] and after ( [ ; no space around /
// App markup is removed first (stripMarkup): **bold**, ~~struck~~ (the text stays), a leading "- " (bullet),
// the * * around an italic line, and the "- 1." numbering prefix becomes "1.".
function norm(s) {
  return String(s).normalize('NFC')
    .replace(/[\u00AD\u200B\u200C\u200D\uFEFF]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[\u2018\u2019\u201A\u201B\u2032`\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u25AA\u25A0\u2022\u25E6\u25AB\u25CF\u25BA\uFFFD]/g, ' ')
    .replace(/[\s\u00A0\u2000-\u200A\u202F\u205F\u3000]+/g, ' ')
    .toLowerCase()
    .replace(/ ([.,;:!?)\]])/g, '$1')
    .replace(/([(\[]) /g, '$1')
    .replace(/ ?\/ ?/g, '/')
    .trim();
}
function stripMarkup(line) {
  let l = String(line);
  l = l.replace(/\*\*/g, '').replace(/~~/g, '');
  l = l.replace(/^\s*-\s+(?=\d+\.\s)/, '');          // "- 1. Select" -> "1. Select"
  l = l.replace(/^\s*-\s+/, '');                       // bullet
  const t = l.trim();
  if (/^\*[^*]/.test(t) && /\*$/.test(t)) l = t.slice(1, -1);   // *italic line*
  return l;
}
const normApp = s => norm(stripMarkup(s));
// the app's text as one string (lines joined with a space), for whole-field comparison
const normField = s => norm(String(s || '').split('\n').map(stripMarkup).join(' '));
// sentences of a normalised string (split after . ! ? followed by a space)
const sentences = n => n.split(/(?<=[.!?])\s+(?=\S)/).filter(x => x.length);

/* ------------------------------------------------------------------ sources */
const sha256 = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const rel = f => path.relative(ROOT, f);
function must(f, hint) {
  if (!fs.existsSync(f)) { console.error('missing source: ' + rel(f) + (hint ? '\n  ' + hint : '')); process.exit(2); }
  return f;
}
const GWFILES = {
  core: 'eng_01-06_warhammer40k_new40k_core_rules-was6fbu1ix-hfewhmxyiy.pdf',
  uru: 'eng_wh40k_coreandkey_universal_rules_updates-lu3grocned-rphh78bl6k.pdf'
};
const GWLABEL = {
  core: 'GW Core Rules (11th edition, 01/06/2026)', uru: 'GW Universal Rules Updates v1.1'
};
// each faction's GW Faction Pack, from sources/factions.json (Orks have none: Wahapedia is the source)
for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(VERIFY, 'sources', 'factions.json'), 'utf8'))))
  if (k[0] !== '_' && v.pack) { GWFILES['pack:' + k] = v.pack.file; GWLABEL['pack:' + k] = v.pack.label; }
const DOCS = {};

// Joining two normalised source lines: no space after a word-hyphen ("battle-" + "shock"), after "/", "(" or "[",
// or before punctuation; otherwise one space.
const glueOf = (prev, n) => ((/[a-z]-$/.test(prev) && /^[a-z]/.test(n)) || /[\/(\[]$/.test(prev) || /^[\/.,;:!?)\]]/.test(n)) ? '' : ' ';
function joinNorm(lines) {
  let out = '', prev = '';
  for (const raw of lines) {
    const n = norm(String(raw).replace(/\*\*/g, '').replace(/~~/g, '').replace(/^\s*-\s+/, ''));
    if (!n) continue;
    out += (out ? glueOf(prev, n) : '') + n; prev = n;
  }
  return out;
}
// A document = pages of lines. Index: one normalised string with each line's start offset and page.
function makeDoc(id, label, file, pages, kind) {
  const d = { id, label, file: rel(file), sha256: sha256(file), kind, pages };
  const parts = [], starts = [], lineRef = [];
  let len = 0, prevRaw = '';
  pages.forEach((p, pi) => p.lines.forEach((raw, li) => {
    const n = norm(raw.replace(/\*\*/g, '').replace(/~~/g, '').replace(/^\s*-\s+/, ''));
    if (!n) return;
    // a line that ends in a hyphen inside a word joins the next line without a space ("battle-" + "shock")
    const glue = len === 0 ? '' : glueOf(prevRaw, n);
    len += glue.length;
    starts.push(len); lineRef.push({ page: pi, line: li });
    parts.push(glue + n); len += n.length; prevRaw = n;
  }));
  d.N = parts.join('');
  d.starts = starts; d.lineRef = lineRef;
  DOCS[id] = d;
  return d;
}
function lineAt(d, off) {   // index of the line containing offset off
  let lo = 0, hi = d.starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (d.starts[mid] <= off) lo = mid; else hi = mid - 1; }
  return lo;
}
function pageRange(d, p0, p1) {   // [start, end) offsets of pages p0..p1 (0-based, inclusive)
  let s = -1, e = -1;
  d.lineRef.forEach((r, i) => { if (r.page >= p0 && r.page <= p1) { if (s < 0) s = d.starts[i]; e = i; } });
  if (s < 0) return [0, 0];
  const end = e + 1 < d.starts.length ? d.starts[e + 1] : d.N.length;
  return [s, end];
}
const isWord = c => !!c && /[a-z0-9]/.test(c);
// every offset where needle occurs in d.N within [from, to), on word boundaries
function findAll(d, needle, from = 0, to = d.N.length) {
  const out = [];
  if (!needle) return out;
  let i = d.N.indexOf(needle, from);
  while (i >= 0 && i + needle.length <= to) {
    const okL = !isWord(needle[0]) || !isWord(d.N[i - 1]);
    const okR = !isWord(needle[needle.length - 1]) || !isWord(d.N[i + needle.length]);
    if (okL && okR) out.push(i);
    i = d.N.indexOf(needle, i + 1);
  }
  return out;
}
function where(d, off) {
  const r = d.lineRef[lineAt(d, off)];
  const p = d.pages[r.page];
  if (d.kind === 'wahahtml') {
    // the nearest line above that is a numbered heading ("Hazard Rolls 06.03", "24.28.01 Precision and …")
    for (let pi = r.page, li = r.line; pi >= 0; pi--, li = pi >= 0 ? d.pages[pi].lines.length - 1 : 0)
      for (; li >= 0; li--) {
        const l = d.pages[pi].lines[li];
        if (l.length < 90 && (/^(\d\. )?[A-Z0-9][^.]{1,80} \d\d\.\d\d(\.\d\d)?$/.test(l) || /^\d\d\.\d\d(\.\d\d)? [A-Z][^.]{1,80}$/.test(l)) && !/^\d+$/.test(l)) return d.label + ' § ' + l;
      }
  }
  return p.where;
}

// GW PDFs: pdftotext -raw (content-stream order keeps each text frame together), one page per form feed
function loadPdf(id) {
  const f = must(path.join(CACHE, 'gw', GWFILES[id]), 'run: sh verify/fetch.sh');
  let txt;
  try { txt = execFileSync('pdftotext', ['-raw', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { console.error('pdftotext (poppler) is needed to read ' + rel(f)); process.exit(2); }
  const pages = txt.split('\f').map((t, i) => ({ where: 'PDF p' + (i + 1), lines: t.split('\n') }));
  if (pages.length && !pages[pages.length - 1].lines.join('').trim()) pages.pop();
  return makeDoc(id, GWLABEL[id], f, pages, 'gw');
}

// Wahapedia faction text (waha-extract.py): sections "######## <name>"
function loadWahaTxt(faction) {
  const f = must(path.join(CACHE, 'waha', faction + '.txt'),
    'make it with: python3 -I verify/waha-extract.py verify/.cache/waha/' + faction + '.html verify/.cache/waha/' + faction + '.txt');
  const pages = [];
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = /^######## (.*)$/.exec(line);
    if (m) { pages.push({ where: 'Wahapedia ' + faction + ' § ' + m[1].trim(), section: m[1].trim(), lines: [] }); continue; }
    if (pages.length) pages[pages.length - 1].lines.push(line);
  }
  return makeDoc('waha:' + faction, 'Wahapedia ' + faction + ' (text)', f, pages, 'waha');
}

// Wahapedia HTML page flattened to lines (all of its text, including FAQ/errata spoilers and tooltip headers),
// for words the text extraction leaves out. The section is the last heading seen.
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr', 'param']);
const BLOCK = new Set(['div', 'p', 'br', 'li', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'table', 'ul', 'ol', 'tbody', 'thead', 'section']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', times: '×', deg: '°', middot: '·', bull: '•', shy: '' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (e.toLowerCase() in ENT ? ENT[e.toLowerCase()] : m));
function flattenHtml(html) {
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '');
  const out = [], heads = [];
  let cur = '', skip = 0;
  const stack = [];
  const flush = () => { if (cur.trim()) out.push(cur); cur = ''; };
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let m, headBuf = null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { if (!skip) { const t = decode(m[4]); cur += t; if (headBuf !== null) headBuf += t; } continue; }
    const close = m[1] === '/', name = m[2].toLowerCase(), attrs = m[3] || '';
    if (!close) {
      const selfClose = VOID.has(name) || /\/\s*$/.test(attrs);
      const drop = /class="[^"]*\b(page_ads\w*|NavDropdown|DetFilterCols)\b/.test(attrs);
      if (BLOCK.has(name) && !skip) flush();
      if (/^h[1-4]$/.test(name) && !skip) headBuf = '';
      if (!selfClose) { stack.push({ name, drop }); if (drop) skip++; }
    } else {
      // pop to the matching tag (tolerates unclosed tags)
      let k = stack.length - 1; while (k >= 0 && stack[k].name !== name) k--;
      if (k >= 0) { while (stack.length > k) { const t = stack.pop(); if (t.drop) skip--; } }
      if (BLOCK.has(name) && !skip) flush();
      if (/^h[1-4]$/.test(name) && headBuf !== null) { heads.push({ at: out.length, text: headBuf.replace(/\s+/g, ' ').trim() }); headBuf = null; }
    }
  }
  flush();
  return { lines: out.map(l => l.replace(/[ \t\u00A0]+/g, ' ').trim()).filter(Boolean), heads };
}
function loadWahaHtml(id, file, label) {
  const f = must(file, 'run: sh verify/fetch.sh');
  const { lines, heads } = flattenHtml(fs.readFileSync(f, 'utf8'));
  // pages = runs of lines under one heading
  const pages = [];
  let hi = 0, curHead = '(top)';
  let page = { where: label + ' § ' + curHead, lines: [] };
  lines.forEach((l, i) => {
    while (hi < heads.length && heads[hi].at <= i) { curHead = heads[hi].text || curHead; hi++; if (page.lines.length) pages.push(page); page = { where: label + ' § ' + curHead, lines: [] }; }
    page.lines.push(l);
  });
  if (page.lines.length) pages.push(page);
  // (and its FAQ and errata alone, as its own document FAQ_OF[id]: where a "Wahapedia … errata" line and a Wahapedia FAQ must be found.
  // They are the page's FAQ / errata spoilers under a rule, and its FAQ and errata blocks elsewhere (a faction page's FAQ section): each
  // <div> of class faqErrataSpoiler, faq (one question and its answer), errata_H or errata (an errata's heading and its change), whole;
  // nothing of the rules around them)
  const html = fs.readFileSync(f, 'utf8'), blocks = [];
  for (const m of html.matchAll(/<div class="(?:faqErrataSpoiler|faq|errata_H|errata)[" ]/g)) {
    if (blocks.length && m.index < blocks[blocks.length - 1][1]) continue;   // (inside one already taken)
    let depth = 0; const re = /<(\/?)div\b[^>]*>/g; re.lastIndex = m.index;
    for (let t; (t = re.exec(html));) { depth += t[1] ? -1 : 1; if (!depth) { blocks.push([m.index, re.lastIndex]); break; } }
  }
  const fl = flattenHtml(blocks.map(([a, b]) => html.slice(a, b)).join('<div></div>'));
  FAQ_OF[id] = 'wahafaq:' + id;
  makeDoc(FAQ_OF[id], label + ' (its FAQ and errata)', f, [{ where: label + ' § FAQ / Errata', lines: fl.lines }], 'wahafaq');
  // (and each errata block alone, its heading and its change: <div class="errata_H">heading</div> then <div class="errata">…</div>, whole;
  // where a "Wahapedia … errata (ref)" line must be found: in the change of an errata whose heading carries ref's section, ERRATA_OF[id])
  ERRATA_OF[id] = [];
  for (const m of html.matchAll(/<div class="errata_H">([\s\S]*?)<\/div>\s*(?=<div class="errata">)/g)) {
    const at = m.index + m[0].length; let depth = 0, end = -1; const re = /<(\/?)div\b[^>]*>/g; re.lastIndex = at;
    for (let t; (t = re.exec(html));) { depth += t[1] ? -1 : 1; if (!depth) { end = re.lastIndex; break; } }
    if (end < 0) continue;
    const heading = flattenHtml(m[1]).lines.join(' '), k = ERRATA_OF[id].length, eid = 'wahaerrata:' + id + '#' + k;
    // (the section it is printed under: the last section number before it on the page, a heading's or a tooltip's)
    const nums = [...html.slice(0, m.index).matchAll(/class="h_number">(\d\d\.\d\d(?:\.\d\d)*)<|class="tooltip_header">(\d\d\.\d\d(?:\.\d\d)*) /g)], sec = nums.length ? nums[nums.length - 1][1] || nums[nums.length - 1][2] : '';
    makeDoc(eid, label + ' errata “' + heading + '”', f, [{ where: label + ' § Errata ' + heading, lines: flattenHtml(html.slice(at, end)).lines }], 'wahaerrata');
    ERRATA_OF[id].push({ doc: eid, heading, sec });
  }
  return makeDoc(id, label, f, pages, 'wahahtml');
}
const FAQ_OF = {};   // a Wahapedia page's id → the id of its FAQ and errata alone
const ERRATA_OF = {};   // a Wahapedia page's id → its errata blocks: [{ doc (the id of its change alone), heading }]
// does an errata block carry the section a "Wahapedia … errata (ref)" line names: a heading with a section number, by that number
// ("12.08 - Consolidation Move, After Moving Section, …": ref "12.08 …", not "13.09 Consolidation Move"); one with none, by ref's name
// before any ";", the whole heading ("CP Generated by a Warlord", not "Warlord"), and, where ref has a number, the section the block is
// printed under ("07.01, CP Generated by a Warlord": the block under 07.01, not "13.09, CP Generated by a Warlord")
const refSection = ref => { const r = String(ref || '').split(';')[0], num = /\b\d\d\.\d\d(?:\.\d\d)*\b/.exec(r);
  return { num: num ? num[0] : '', name: norm((num ? r.replace(num[0], ' ') : r).replace(/^[\s,.:-]+|[\s,.:-]+$/g, '')) }; };
const headingCarries = (e, ref) => { const { num, name } = refSection(ref), heading = typeof e === 'string' ? e : e.heading, sec = typeof e === 'string' ? '' : e.sec || '',
  hn = /^\s*(\d\d\.\d\d(?:\.\d\d)*)\b/.exec(heading);
  if (hn) return num === hn[1];
  return name.length >= 4 && norm(heading).replace(/[\s.:]+$/, '') === name && (!num || sec === num || sec.startsWith(num + '.')); };
const faqDocs = ids => ids.map(id => FAQ_OF[id]).filter(Boolean);

function loadPacket() {
  const f = must(path.join(VERIFY, 'sources', 'packet', 'core-stratagems.txt'));
  const pages = fs.readFileSync(f, 'utf8').split('\f').map((t, i) => ({ where: 'packet core-stratagems p' + (i + 1), lines: t.split('\n') }));
  return makeDoc('packet', 'Packet core stratagems (Wahapedia print, 10/3/26)', f, pages, 'packet');
}


/* ------------------------------------------------------------------ load */
global.window = {};
require(DATA);
const D = window.WH_DATA;
const FACTIONS = Object.keys(D.factions);
// GW's rules site (verify/gw-site.js): Detachment Points and enhancement points of a faction whose page is saved (factions.json gwSite)
// are the site's; where Wahapedia has not caught up, the difference is declared (verify/gw-behind.js, verify/deviations-gw-site.json)
const FJX = JSON.parse(fs.readFileSync(path.join(VERIFY, 'sources', 'factions.json'), 'utf8'));
const GSITE = require('./gw-site')(ROOT, { cache: CACHE }), BEHIND = require('./gw-behind')(ROOT, ['dp', 'enhancement']);
const siteDet = (fk, name, det) => (FJX[fk] || {}).gwSite ? GSITE.detachment(FJX[fk].gwSite, name) || (det && det.waha && GSITE.detachment(FJX[fk].gwSite, det.waha)) || (det && det.nr && GSITE.detachment(FJX[fk].gwSite, det.nr)) || null : null;
const siteEnh = (sd, name) => { const k = x => norm(String(x).replace(/\s*\(aura\)$/i, '')); return sd ? sd.enhancements.find(e => norm(e.name) === norm(name)) || sd.enhancements.find(e => k(e.name) === k(name)) || null : null; };
const siteWhere = (fk, line) => GSITE.faction(FJX[fk].gwSite).file + ':' + line;
for (const id of Object.keys(GWFILES)) if (id.startsWith('pack:') && !D.factions[id.slice(5)]) { delete GWFILES[id]; delete GWLABEL[id]; }   // only the packs of factions in data.js

for (const id of Object.keys(GWFILES)) loadPdf(id);
// GW's rules site (verify/sources/gw-site.json, saved by hand: verify/gw-site.js): its Core Rules with errata and FAQs (the newest GW
// wording, 9 Dec 2026: Super-Heavy Walker, [IGNORES COVER]) and the rules updates page of each faction on the site (factions.json gwSite:
// the errata of the factions with no 9 Dec 2026 Faction Pack, Adeptus Custodes, Dark Angels, Space Marines, Orks), GW documents like the PDFs
const GWSITE_IDS = [];
function loadSite(id, slug, label) {
  const f = path.join(CACHE, 'gw-site', slug + '.txt'); if (!fs.existsSync(f)) return;
  makeDoc(id, label, f, [{ where: 'GW rules site ' + slug, lines: fs.readFileSync(f, 'utf8').split('\n') }], 'gw'); GWSITE_IDS.push(id);
}
loadSite('gwsite:core', 'core-rules', 'GW rules site, Core Rules (9 Dec 2026)');
// (and its update log, a document of its own that only the note label “GW’s rules site, update log” reads (it repeats the factions' updates
// pages, which stay where the other checks find GW's words): a note quotes GW's own statement there, “The Tank Shock Stratagem is the same
// as the Crushing Impact stratagem.” (the Cerastus Knight Lancer's Shock Charge, 22 Dec 2026))
{ const f = path.join(CACHE, 'gw-site', 'update-log.txt'); if (fs.existsSync(f)) makeDoc('gwlog:update-log', 'GW rules site, update log', f, [{ where: 'GW rules site update-log', lines: fs.readFileSync(f, 'utf8').split('\n') }], 'gw'); }
// (and the pages gwSitePage names, the Dark Angels' Deathwatch page: its rules updates a GW document of the faction too)
for (const slug of [...new Set(FACTIONS.flatMap(f => [(FJX[f] || {}).gwSite].concat(Object.values((FJX[f] || {}).gwSitePage || {}))).filter(Boolean))]) loadSite('gwsite:' + slug + '-updates', slug + '-updates', 'GW rules site, ' + slug + ' rules updates (9 Dec 2026)');
for (const f of FACTIONS) loadWahaTxt(f);
for (const f of FACTIONS) loadWahaHtml('wahahtml:' + f, path.join(CACHE, 'waha', f + '.html'), 'Wahapedia ' + f);
loadWahaHtml('wahahtml:core', path.join(CACHE, 'waha', 'core.html'), 'Wahapedia core rules');
// the Wahapedia faction page of an allied faction no list has as its own (sources/factions.json "allies": Imperial Agents), whose army
// rule brings its units into a list (Assigned Agents): a source for RULES entries that RULE_SRC names, as a faction's own page is
const ALLY_PAGES = [...new Set(Object.entries(JSON.parse(fs.readFileSync(path.join(VERIFY, 'sources', 'factions.json'), 'utf8'))).filter(([k]) => k[0] !== '_')
  .flatMap(([, v]) => Object.values(v.allies || {})))].filter(f => !FACTIONS.includes(f) && fs.existsSync(path.join(CACHE, 'waha', f + '.html')));
for (const f of ALLY_PAGES) loadWahaHtml('wahahtml:' + f, path.join(CACHE, 'waha', f + '.html'), 'Wahapedia ' + f);
loadPacket();

if (process.argv.includes('--find')) {   // debugging aid: node verify/texts.js --find "some text" [--ctx 200]
  const q = norm(arg('--find')), ctx = +arg('--ctx', 200);
  for (const d of Object.values(DOCS)) {
    let i = d.N.indexOf(q);
    while (i >= 0) { console.log('[' + d.id + ' ' + where(d, i) + '] …' + d.N.slice(Math.max(0, i - ctx), i + q.length + ctx) + '…\n'); i = d.N.indexOf(q, i + 1); }
  }
  process.exit(0);
}

/* ------------------------------------------------------------------ results */
const checked = {};
const failures = [];
const prov = [];       // provenance rows
const appWritten = []; // app-written sentences found inside verbatim fields
const info = [];       // not failures: where the sources differ from each other and the app follows the right one
const count = (cat, n = 1) => { checked[cat] = (checked[cat] || 0) + n; };
function fail(cat, army, unit, field, app, source, where) { failures.push({ cat, army, unit, field, app, source, where }); }
function provRow(item, field, d, off, extra) {
  prov.push(Object.assign({ item, field, doc: d.label, file: d.file, sha256: d.sha256, where: off == null ? null : where(d, off) }, extra || {}));
}
// search a normalised needle in docs (in order), returns { d, off } of the first doc that has it
function locate(needle, docIds, prefer) {
  for (const id of docIds) {
    const d = DOCS[id]; if (!d) continue;
    const hits = findAll(d, needle);
    if (hits.length) {
      let off = hits[0];
      if (prefer && prefer.d === d) { const after = hits.find(h => h >= prefer.off); if (after != null) off = after; }
      return { d, off, n: hits.length };
    }
  }
  return null;
}
// the source text closest to an app sentence that was not found: longest prefix that is found
function nearest(needle, docIds) {
  let lo = 0, hi = needle.length, best = null;
  const raw = q => { for (const id of docIds) { const d = DOCS[id]; if (!d) continue; const i = d.N.indexOf(q); if (i >= 0) return { d, off: i }; } return null; };
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const r = raw(needle.slice(0, mid));
    if (r) { lo = mid; best = r; } else hi = mid - 1;
  }
  if (!best || lo < 12) return { text: '(no part of it found)', where: '' };
  const s = best.d.N.slice(best.off, best.off + Math.max(needle.length + 40, lo + 80));
  return { text: '…matches up to "' + needle.slice(Math.max(0, lo - 40), lo) + '" then source has: "' + best.d.N.slice(best.off + lo, best.off + lo + 120) + '"', where: where(best.d, best.off), full: s };
}

/* ------------------------------------------------------------------ line classes */
// Lines of a rules text, by what they claim to be:
//   appnote   "*App note, not rules text: …*"                  the app's own words: a failure (appNote)
//   wfaq      "*Wahapedia FAQ: <question>? <answer>*"          Wahapedia FAQ (question and answer checked)
//   werrata   "*Wahapedia … errata (…): …*"                    Wahapedia errata (in its FAQ / errata; not GW's printed words)
//   packfaq   "*FAQ (Faction Pack …): …*"                       the Faction Pack's FAQ
//   gsite     "*GW rules site errata (…): …*", "… FAQ (…)"     GW's rules site (errata and FAQ printed beside the rule it amends)
//   appsec    "**NN.NN Title (app):** text"                    Wahapedia rules appendix
//   sec       "**NN.NN Title:** text"                          a Core Rules section, quoted with its number
//   text      anything else (italic lines included)            word for word from the field's source
function classify(line) {
  const t = line.trim();
  let m;
  if (/^\*App note\b/.test(t)) return { kind: 'appnote', body: t };
  if ((m = /^\*Wahapedia FAQ:\s*(.*)\*$/.exec(t))) return { kind: 'wfaq', body: m[1] };
  if ((m = /^\*Wahapedia ([^:]*?)errata \(([^)]*)\):\s*(.*)\*$/.exec(t))) return { kind: 'werrata', body: m[3], ref: m[2] };
  if ((m = /^\*FAQ \(Faction Pack[^)]*\):\s*(.*)\*$/.exec(t))) return { kind: 'packfaq', body: m[1] };
  // an errata or FAQ line of GW's rules site, marked as such ("*GW rules site errata (12.08 Consolidation Move, …): …*")
  if ((m = /^\*GW rules site (?:errata|FAQ) \(([^)]*)\):\s*(.*)\*$/.exec(t))) return { kind: 'gsite', body: m[2], ref: m[1] };
  // a line only Wahapedia's core rules print, marked as such ("*Wahapedia core rules (not in GW’s Core Rules PDF, 01-06): …*")
  if ((m = /^\*Wahapedia core rules \(([^)]*)\):\s*(.*)\*$/.exec(t))) return { kind: 'wcore', body: m[2], ref: m[1] };
  if ((m = /^\*\*(?:(\d\d\.\d\d(?:\.\d\d)?) )?([^*]+?) \(app\):\*\*\s*(.*)$/.exec(t))) return { kind: 'appsec', num: m[1] || '', title: m[2], body: m[3] };
  if ((m = /^\*\*(\d\d\.\d\d(?:\.\d\d)?) ([^*]+?):\*\*\s*(.*)$/.exec(t))) return { kind: 'sec', num: m[1], title: m[2], body: m[3] };
  return { kind: 'text', body: t };
}
// the documents a text was looked for in, named so that adding a faction (and its pack) leaves the message as it was
const docsLabel = docs => { const upd = d => /^gwsite:.*-updates$/.test(d), named = docs.filter(d => !d.startsWith('pack:') && !upd(d)), packs = docs.filter(d => d.startsWith('pack:')).length;
  return named.concat(packs ? ['the Faction Packs'] : [], docs.some(upd) ? ['GW’s rules site updates pages'] : []).join(', '); };
// (Wahapedia's core rules page also carries the rules-appendix passages the app labels "(app)")
const WAHA_CORE = ['wahahtml:core'];
const GW_ALL = ['core', 'uru'].concat(Object.keys(GWFILES).filter(k => k.startsWith('pack:')), GWSITE_IDS);

// check one line's body against docs: the whole line, word for word (after normalisation)
//  - fallback "label colon": the app writes a heading or a table cell that the source prints on its own as
//    "Label: text"; accepted when the source has the label immediately followed by the text (label up to 100 characters)
function checkLine(body, docs, lessDocs, prev) {
  const n = normApp(body);
  if (!n) return { ok: true };
  let r = locate(n, docs, prev);
  if (r) return { ok: true, at: r };
  const lc = /^([^:]{2,100}): (.+)$/.exec(n);
  if (lc && (r = locate(lc[1] + ' ' + lc[2], docs, prev))) return { ok: true, at: r, labelColon: true };
  if (/^[^:]{2,100}:$/.test(n) && (r = locate(n.slice(0, -1), docs, prev))) return { ok: true, at: r, labelColon: true };
  // not in the authoritative documents: is it in a less authoritative one?
  if (lessDocs && lessDocs.length) {
    const l = locate(n, lessDocs) || (lc && locate(lc[1] + ' ' + lc[2], lessDocs));
    if (l) return { ok: false, less: l, n };
  }
  const miss = sentences(n).filter(x => !locate(x, docs) && !(lessDocs && locate(x, lessDocs)));
  return { ok: false, n, miss, near: nearest(n, docs) };
}
const labelColons = [];

/* ------------------------------------------------------------------ check: texts made of lines */
// Every line of a rules text must be found word for word (after normalisation) in the documents its class allows.
// A plain line after a "**NN.NN Title:**" line belongs to that section (same documents) until the next such line.
// gwDocs: the authoritative documents for plain lines; wahaDocs: where Wahapedia lines (FAQ, errata, appendix) live.
// special(lineNorm) can claim a line (e.g. a table the app writes as a list) and return a result itself.
function checkLines(cat, army, unit, field, text, gwDocs, wahaDocs, opts = {}) {
  let prev = null, block = null;
  const item = [army, unit, field].join(' / ');
  for (const raw of String(text || '').split('\n')) {
    if (!raw.trim()) continue;
    let c = classify(raw);
    if (c.kind === 'appsec' || c.kind === 'sec') block = c.kind;
    else if (c.kind === 'text' && block) c = { kind: block, body: c.body, inherited: true };
    count(cat);
    // (an app note, "*App note, not rules text: …*", is the app's own words in GW's: none, appNote fails)
    if (c.kind === 'appnote') { count('appNote'); fail('appNote', army, unit, field, raw.trim().slice(0, 120), 'the app\'s own words in a rules text: GW\'s words only', ''); continue; }
    if (opts.special) { const sp = opts.special(raw); if (sp) { if (sp.ok) { if (sp.at) provRow(item, field, sp.at.d, sp.at.off, { text: raw.trim().slice(0, 80), how: sp.how }); } else fail(cat, army, unit, field, raw.trim(), sp.source, sp.where || ''); continue; } }
    let docs = gwDocs, less = wahaDocs, parts = [c.body];
    if (c.kind === 'gsite') { docs = GWSITE_IDS; less = null; }
    else if (c.kind === 'wcore') { docs = WAHA_CORE; less = null;
      // (a line only Wahapedia's core rules print: not GW's printed words, as an errata line is not; one GW's documents print says nothing
      // of Wahapedia's own)
      const nb = normApp(c.body), g = nb && locate(nb, opts.printed || GW_ALL);
      if (g) fail(cat, army, unit, field, raw.trim(), 'a "Wahapedia core rules" line that GW’s printed text already says (' + g.d.label + '): such a line is Wahapedia’s words alone', where(g.d, g.off)); }
    else if (c.kind === 'wfaq') {
      docs = faqDocs(wahaDocs); less = null;   // (a Wahapedia FAQ: in the FAQ / errata of its pages)
      const q = /^(.*?\?)\s+(.*)$/.exec(c.body);
      parts = q ? [q[1], q[2]] : [c.body];
    } else if (c.kind === 'werrata') {
      // an errata line is Wahapedia's errata (or FAQ): found in the FAQ / errata of the Wahapedia pages it may come from, and not GW's
      // printed words: one GW's documents print as it is amends nothing (a line restating the text it amends)
      // (and in the change of an errata block, errata_H / errata, not a FAQ, whose heading carries the section its (…) names: ERRATA_OF)
      const tied = [...new Set(wahaDocs.flatMap(id => (ERRATA_OF[id] || []).filter(e => headingCarries(e, c.ref)).map(e => e.doc)))];
      docs = tied; less = null;
      if (!tied.length) fail(cat, army, unit, field, raw.trim(), 'a Wahapedia errata line whose (' + c.ref + ') names no errata block of ' + docsLabel(wahaDocs) + ' (no errata heading carries its section number or name)', '');
      // (and not the words of the text it amends: a line of the same text, the original the change quotes, restated as its errata)
      const nb0 = normApp(c.body), own = (opts.amends || String(text || '').split('\n')).filter(l => l.trim() && classify(l).kind === 'text').map(l => normApp(l.trim()));
      if (nb0 && own.some(l => l.includes(nb0))) fail(cat, army, unit, field, raw.trim(), 'a Wahapedia errata line that restates the text it amends: an errata line differs from the text it amends', '');
      const g = locate(normApp(c.body), (opts.printed || GW_ALL).concat(gwDocs));
      if (g) fail(cat, army, unit, field, raw.trim(), 'a Wahapedia errata line that GW’s printed text already says (' + g.d.label + '): an errata line differs from the text it amends', where(g.d, g.off));
    } else if (c.kind === 'appsec') { docs = wahaDocs.concat(gwDocs); less = null; }
    else if (c.kind === 'packfaq') {
      docs = opts.packDocs || gwDocs; less = wahaDocs;
      const q = /^(.*?\?)\s+(.*)$/.exec(c.body);   // "<question>? <answer>": both word for word (the pack prints "Q: … A: …")
      parts = q ? [q[1], q[2]] : [c.body];
      // and the answer is the one printed right after that question ("…? A: …"), not words found anywhere else in the pack
      if (q && !locate(normApp(q[1] + ' A: ' + q[2]), docs)) fail(cat, army, unit, field, raw.trim(), 'the answer is not printed right after its question ("Q: … A: …") in ' + docsLabel(docs), '');
    }
    if ((c.kind === 'appsec' || c.kind === 'sec') && !c.inherited) {
      // the quoted section heading must exist as "Title NN.NN" or "NN.NN Title"
      const hdocs = c.kind === 'appsec' ? wahaDocs : gwDocs;
      const hd = c.num ? [norm(c.title + ' ' + c.num), norm(c.num + ' ' + c.title)] : [norm(c.title), norm(c.title)];
      const h = locate(hd[0], hdocs) || locate(hd[1], hdocs);
      if (!h) {
        const hl = c.kind === 'sec' ? (locate(hd[0], wahaDocs) || locate(hd[1], wahaDocs)) : null;
        fail(cat, army, unit, field + ' (heading)', c.num + ' ' + c.title,
          hl ? 'heading only in the less authoritative ' + hl.d.label + '; ' + docsLabel(hdocs) + ' has no "' + c.title + ' ' + c.num + '"'
             : 'no heading "' + c.title + ' ' + c.num + '" in ' + docsLabel(hdocs), hl ? where(hl.d, hl.off) : '');
      }
    }
    for (const part of parts) {
      const r = checkLine(part, docs, less, prev);
      if (r.ok) {
        if (r.at) { provRow(item, field, r.at.d, r.at.off, { text: raw.trim().slice(0, 80) }); prev = r.at; }
        if (r.labelColon) labelColons.push(item + ': ' + raw.trim().slice(0, 60));
        continue;
      }
      if (r.less) {
        fail(cat, army, unit, field, raw.trim(), 'only in the less authoritative ' + r.less.d.label + ' (not in ' + docsLabel(docs) + ')', where(r.less.d, r.less.off));
        provRow(item, field, r.less.d, r.less.off, { text: raw.trim().slice(0, 80), lessAuthoritative: true });
        continue;
      }
      appWritten.push({ army, unit, field, text: raw.trim(), marked: false, missing: r.miss });
      fail(cat, army, unit, field, raw.trim(), r.near.text + (r.miss && r.miss.length ? ' | sentences not found: ' + JSON.stringify(r.miss) : ''), r.near.where);
    }
  }
}

/* ------------------------------------------------------------------ D.rules */
// Starting Strength: the Core Rules print a table (columns: starting strength of 1 / of 2 or more;
// rows: below starting strength / at half-strength / below half-strength); the app writes it as two lists.
// Each app row "Row label: cell" is checked against the cell of that row and column.
function startingStrengthTable() {
  const d = DOCS.core;
  const a = d.N.indexOf('unit strength starting strength of 1 starting strength of 2 or more');
  if (a < 0) return null;
  const b = d.N.indexOf('example:', a);
  const t = d.N.slice(a, b);
  const rows = ['below starting strength', 'at half-strength', 'below half-strength'];
  const out = {};
  rows.forEach((r, i) => {
    const s = t.indexOf(r + ' ', i ? t.indexOf(rows[i - 1] + ' ') + rows[i - 1].length : 0);
    const e = i + 1 < rows.length ? t.indexOf(rows[i + 1] + ' ', s + r.length) : t.length;
    const cells = t.slice(s + r.length, e).trim().split(/(?<=\.) /);
    out[r] = { cells, off: a + s };
  });
  return out;
}
const SS = startingStrengthTable();
function ssSpecial() {
  let col = null;
  return raw => {
    const n = normApp(raw);
    if (n === 'starting strength of 1:') { col = 0; return { ok: true, at: { d: DOCS.core, off: DOCS.core.N.indexOf('starting strength of 1') }, how: 'table column' }; }
    if (n === 'starting strength of 2 or more:') { col = 1; return { ok: true, at: { d: DOCS.core, off: DOCS.core.N.indexOf('starting strength of 2 or more') }, how: 'table column' }; }
    const m = /^(below starting strength|at half-strength|below half-strength): (.*)$/.exec(n);
    if (!m || col == null) return null;
    if (!SS) return { ok: false, source: 'Starting Strength table not found in the Core Rules' };
    const cell = SS[m[1]].cells[col];
    return cell === m[2] ? { ok: true, at: { d: DOCS.core, off: SS[m[1]].off }, how: 'table cell' }
      : { ok: false, source: 'table row "' + m[1] + '", column ' + (col ? '2 or more' : '1') + ': "' + cell + '"', where: where(DOCS.core, SS[m[1]].off) };
  };
}
for (const [key, text] of Object.entries(D.rules))   // a faction term (D.ruleSrc) comes from its faction's pages, as detachment texts do
  checkLines('rules', 'core', 'rule:' + key, 'text', text, (D.ruleSrc || {})[key] ? GW_ALL.concat(FACTIONS.concat(ALLY_PAGES).map(f => 'wahahtml:' + f)) : GW_ALL, WAHA_CORE, key === 'Starting Strength' ? { special: ssSpecial() } : {});

/* ------------------------------------------------------------------ source parsers: stratagems */
// Lines of a document (page range) as { text, page, line }; the PDF extraction keeps each text frame together.
function docLines(d, p0 = 0, p1 = d.pages.length - 1) {
  const out = [];
  for (let pi = p0; pi <= p1 && pi < d.pages.length; pi++)
    d.pages[pi].lines.forEach((t, li) => {
      const c = t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/\*\*/g, '').replace(/~~/g, '').trim();
      if (c) out.push({ text: c, page: pi, line: li, struck: struckOf(t) });
    });
  return out;
}
// struck-through words (Wahapedia's ~~x~~: a keyword that does not exist in that faction); compared on their own,
// since the normalisation drops the markers
const struckOf = t => [...String(t || '').matchAll(/~~(.+?)~~/g)].map(m => norm(m[1].replace(/\*\*/g, '')));
const sameStruck = (appText, lines) => struckOf(appText).join('|') === lines.flatMap(l => l.struck || []).join('|');
// (Wahapedia's "RESTRICTION:", one restriction, is the RESTRICTIONS field: Fury Unleashed)
const LABEL = /^(WHEN|TARGET|EFFECT|RESTRICTIONS?):\s*(.*)$/;
const labelKey = k => k.toLowerCase().replace(/^restriction$/, 'restrictions');
const isCaps = t => t.length >= 10 && / /.test(t) && !/[a-z]/.test(t) && /[A-Z]{3}/.test(t);
// Stratagem blocks: header (name, cp), then flavour text, then WHEN/TARGET/EFFECT/RESTRICTIONS fields.
// headerAt(lines, i) -> { name, cp } when line i starts a stratagem (or { stop: true } for a non-stratagem heading)
function parseStrats(lines, headerAt, stopAt) {
  const out = [];
  let cur = null, field = null;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text;
    const h = headerAt(lines, i);
    if (h) { cur = h.stop ? null : { name: h.name, cp: h.cp, num: h.num, fields: {}, at: lines[i] }; if (cur) out.push(cur); field = null; i += h.skip || 0; continue; }
    if (!cur) continue;
    const m = LABEL.exec(t);
    if (m) { field = labelKey(m[1]); cur.fields[field] = [m[2]]; cur.struck = cur.struck || {}; cur.struck[field] = [].concat(lines[i].struck || []); continue; }
    if (stopAt(t, lines, i)) { cur = null; field = null; continue; }
    if (field) { cur.fields[field].push(t); cur.struck[field].push(...(lines[i].struck || [])); }
  }
  for (const s of out) for (const k of Object.keys(s.fields)) s.fields[k] = s.fields[k].filter(Boolean);
  return out;
}
// (a bullet line in capitals, "▪ [SUSTAINED HITS 1].", is part of the field; so is a bullet's wrapped last line that is a weapon ability
// in brackets, "[LETHAL HITS].", Avenge the Masters!)
const stopPdf = t => !/STRATAGEM$/.test(t) && !/^[▪■•]/.test(t) && !/^\[[A-Z0-9 :+\-]+\]\.?$/.test(t) && (/^\d+$/.test(t) || /^\+?\d?CP$/.test(t) || /^\+\+/.test(t) || /^(ENHANCEMENTS|NECRODERMAL BINDING ABILITIES|DETACHMENT RULES?|STRATAGEMS)$/.test(t) || isCaps(t));
// GW Core Rules section 15: "COMMAND RE-ROLL 15.02 1CP"
const coreHeader = (L, i) => {
  const m = /^([A-Z][A-Z’'\- !?]+?) (1[56]\.\d\d)(?: (\d)CP)?$/.exec(L[i].text);
  if (!m) return null;
  return m[3] ? { name: m[1], cp: +m[3], num: m[2] } : { stop: true };
};
// Faction Packs: "SCORN THE WITCH 1CP" / "NOBLE SACRIFICE" followed by "<DETACHMENT> ... STRATAGEM"
const packHeader = (L, i) => {
  const next = L[i + 1] && L[i + 1].text;
  if (!next || !/STRATAGEM$/.test(next) || /STRATAGEM$/.test(L[i].text)) return null;
  const m = /^(.*?\S)(?: (\d)CP)?$/.exec(L[i].text);
  return { name: m[1], cp: m[2] ? +m[2] : null };
};
// Wahapedia text: "CRAZED RAMPAGE" / "1CP" / "Dread Mob Stratagem"
const wahaHeader = (L, i) => {
  const a = L[i + 1] && L[i + 1].text, b = L[i + 2] && L[i + 2].text;
  if (a && /^\dCP$/.test(a) && b && /Stratagem$/.test(b) && !/[a-z]/.test(L[i].text)) return { name: L[i].text, cp: +a[0], skip: 2 };
  return null;
};
const stopWaha = (t, L, i) => /^(Enhancements|Necrodermal Binding Abilities|Stratagems|Detachment Rules?|FAQ|Errata|FAQ \/ Errata|Show)$/.test(t) || /^\dCP$/.test(t) || /Stratagem$/.test(t) || !!wahaHeader(L, i);


// first difference between two normalised strings, for the report
function diffAt(a, b) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return '';
  const k = Math.max(0, i - 30);
  return 'differs at "…' + a.slice(k, i) + '[' + a.slice(i, i + 40) + '…]" vs source "…' + b.slice(k, i) + '[' + b.slice(i, i + 40) + '…]"';
}
// compare one app field with one source field (both ways: equal after normalisation)
function sameField(appText, srcLines) {
  const a = normField(appText), b = joinNorm(srcLines);
  return { ok: a === b, a, b, diff: a === b ? '' : diffAt(a, b) };
}
// is the app field, with its label, word for word in a (less authoritative) document?
function inDoc(id, label, appText) {
  const d = DOCS[id]; if (!d) return null;
  const n = (label ? label + ': ' : '') + normField(appText);
  const h = findAll(d, n);
  return h.length ? { d, off: h[0] } : null;
}
const FIELDS = ['when', 'target', 'effect', 'restrictions'];

/* ------------------------------------------------------------------ core stratagems */
{
  const src = [];
  // (PDF p55 repeats two of them as an example; the section itself, later in the document, wins)
  for (const s of parseStrats(docLines(DOCS.core), coreHeader, stopPdf)) { const k = src.findIndex(x => norm(x.name) === norm(s.name)); if (k >= 0) src[k] = s; else src.push(s); }
  // the packet (Wahapedia print): names, numbers and CP from its header lines
  const packet = [];
  DOCS.packet.pages.forEach((p, pi) => p.lines.forEach(l => {
    const m = /^\s*([A-Z][A-Z’'\- !?]+?) (15\.\d\d)\s+(\d)CP\s*$/.exec(l);
    if (m) packet.push({ name: m[1].trim(), num: m[2], cp: +m[3], page: pi });
  }));
  const app = D.coreStratagems;
  for (const s of src) {
    count('coreStrat');
    if (!app.some(a => norm(a.name) === norm(s.name))) fail('coreStrat', 'core', 'stratagem:' + s.name, 'missing', '', s.name + ' (' + s.cp + 'CP) is in the Core Rules but not in D.coreStratagems', DOCS.core.pages[s.at.page].where);
  }
  for (const s of packet) {
    count('coreStrat');
    if (!app.some(a => norm(a.name) === norm(s.name))) fail('coreStrat', 'core', 'stratagem:' + s.name, 'missing', '', s.name + ' ' + s.num + ' (' + s.cp + 'CP) is in the packet but not in D.coreStratagems', DOCS.packet.pages[s.page].where);
  }
  for (const a of app) {
    const item = 'core / coreStratagem:' + a.id;
    const s = src.find(x => norm(x.name) === norm(a.name));
    const pk = packet.find(x => norm(x.name) === norm(a.name));
    count('coreStrat');
    if (!s) { fail('coreStrat', 'core', 'coreStratagem:' + a.id, 'name', a.name, 'no core stratagem of this name in the Core Rules (section 15)' + (pk ? '; the packet has it' : ''), ''); continue; }
    const wh = DOCS.core.pages[s.at.page].where + ' (' + s.num + ')';
    provRow(item, 'name', DOCS.core, DOCS.core.starts[0], { where: wh });
    count('coreStrat');
    if (a.cp !== s.cp) fail('coreStrat', 'core', 'coreStratagem:' + a.id, 'cp', String(a.cp), s.cp + 'CP', wh);
    if (pk && pk.cp !== s.cp) fail('coreStrat', 'core', 'coreStratagem:' + a.id, 'cp (packet)', String(a.cp), 'packet prints ' + pk.cp + 'CP, the Core Rules ' + s.cp + 'CP', wh);
    for (const f of FIELDS) {
      if (a[f] == null && !s.fields[f]) continue;
      count('coreStrat');
      const r = sameField(a[f] || '', s.fields[f] || []);
      prov.push({ item, field: f, doc: DOCS.core.label, file: DOCS.core.file, sha256: DOCS.core.sha256, where: wh });
      if (r.ok) continue;
      const w = inDoc('wahahtml:core', f, a[f] || '');
      fail('coreStrat', 'core', 'coreStratagem:' + a.id, f, a[f] || '(none)',
        (w ? 'matches the less authoritative Wahapedia core rules, not the Core Rules: ' : '') + (s.fields[f] ? s.fields[f].join(' ') : '(no ' + f + ' section)') + ' | ' + r.diff, wh);
    }
  }
}

/* ------------------------------------------------------------------ source parsers: detachments */
// (a heading can end in GW's "(AURA)": the Chaos Daemons' enhancement SLAUGHTERTHIRST (AURA))
const isHead = t => !/[a-z]/.test(t) && /[A-Z]{3}/.test(t) && !/^\d/.test(t) && !/\dCP$/.test(t) && (!/[.,:;)\]]$/.test(t) || /[A-Z]{3}.* \(AURA\)$/.test(t));
// (the Necrons' Pantheon of Woe heads its enhancements "Necrodermal Binding Abilities", as verify/from-json.js reads it)
const SEGHEAD = /^(Detachment Rules?|Enhancements|Necrodermal Binding Abilities|Stratagems)$/;
const NOTEHEAD = /^(FAQ|Errata|FAQ \/ Errata)$/;
function wahaSection(faction, title) {
  const d = DOCS['waha:' + faction];
  const pi = d.pages.findIndex(p => p.section && norm(p.section).replace(/ \d+dp$/, '') === norm(title));
  return pi < 0 ? null : { d, pi, page: d.pages[pi] };
}
// the names of the detachments' rules, as the Wahapedia faction page's contents list them under "Detachment Rule" (Blood Legion:
// Murdercall, Blood Tainted): a detachment can have more than one; a rule's heading starts the next and ends a spoiler before it
const RULEHEADS = {};
function wahaRuleHeads(faction) {
  if (RULEHEADS[faction]) return RULEHEADS[faction];
  const f = path.join(__dirname, '.cache/waha', faction + '.html'), out = new Set();
  if (fs.existsSync(f)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/class="cnClrInv">Detachment Rules?<\/a><\/div>((?:<div class="[^"]*\bi50\b[^"]*"[^>]*><a href="[^"]*" class="cnClrInv">[^<]+<\/a><\/div>)+)/g))
    for (const x of m[1].matchAll(/class="cnClrInv">([^<]+)</g)) out.add(norm(x[1].replace(/&rsquo;|&#8217;/g, '’')));
  return (RULEHEADS[faction] = out);
}
// Wahapedia detachment: "Detachment Rule(s)" name + body (each of its rules: rules), "Enhancements" "- Name N pts" + body, "Stratagems" blocks
function wahaDetachment(faction, name) {
  const sec = wahaSection(faction, name); if (!sec) return null;
  const L = docLines(sec.d, sec.pi, sec.pi);
  const dp = /(\d+)DP$/.exec(sec.page.section);
  const res = { dp: dp ? +dp[1] : null, where: sec.page.where, d: sec.d, rule: null, rules: [], enh: [], strats: [] };
  let seg = null, cur = null, inNote = false;
  const heads = wahaRuleHeads(faction);
  for (let i = 0; i < L.length; i++) {
    const t = L[i].text;
    if (SEGHEAD.test(t)) { seg = /^Detachment/.test(t) ? 'rule' : /^(Enhancements|Necrodermal Binding Abilities)$/.test(t) ? 'enh' : 'strat'; cur = null; inNote = false; if (seg === 'rule') { res.rule = { name: null, body: [] }; res.rules = [res.rule]; } continue; }
    if (seg === 'rule' && res.rule.name && heads.has(norm(t)) && !res.rules.some(r => norm(r.name) === norm(t))) {   // (a table headed with the rule's own name is not another rule: Try Dat Button!)
    res.rule = { name: t, body: [], at: L[i] }; res.rules.push(res.rule); inNote = false; continue; }
    if (NOTEHEAD.test(t)) { inNote = true; continue; }
    // (the codex's preamble, "If your Army Faction is …, you can use this … Detachment rule.": no rule's name or words)
    if (seg === 'rule' && /^If your Army Faction is .+, you can use this .+ Detachment rules?\.$/.test(t.replace(/\*\*/g, ''))) continue;
    // (a stratagem's heading in the rule's part, no "Stratagems" heading before it: Madcap Meks' Vindictive Artillerists (Orks), between its
    // rule's table and its Enhancements; parseStrats reads it as a stratagem, and it is no line of the rule)
    if (seg === 'rule' && res.rule.name && wahaHeader(L, i)) seg = 'strat';
    if (seg === 'rule') { if (inNote) continue; if (!res.rule.name) { res.rule.name = t; res.rule.at = L[i]; } else res.rule.body.push(L[i]); }
    else if (seg === 'enh') {
      const m = /^- (.+?)\s*(UPGRADE)?\s*(\d+) pts$/.exec(t);
      // a limit printed after the name ("Memento Moritoi (one per army)UPGRADE 30 pts") is not part of the name, which New Recruit and
      // BSData print without it: it is the enhancement's limit, checked against the app's `limit`
      const lim = m && /^(.*?)\s*\((one per army)\)$/i.exec(m[1].trim());
      if (m) { cur = { name: lim ? lim[1] : m[1].trim(), limit: lim ? lim[2] : null, upgrade: !!m[2], pts: +m[3], body: [], at: L[i] }; res.enh.push(cur); inNote = false; continue; }
      if (cur && !inNote) cur.body.push(L[i]);
    }
  }
  res.strats = parseStrats(L, wahaHeader, stopWaha);
  // (a stratagem name Wahapedia misprints: the app's corrected name, the stratagem then checked word for word as Wahapedia prints it)
  for (const st of res.strats) { const k = faction + '|' + norm(st.name), fx = STRAT_NAME_TYPOS[k];
    if (fx) { usedNameTypos.add(k); info.push({ army: faction, unit: 'detachment:' + slugT(name) + '/stratagem:' + fx.app, field: 'name', note: 'Typo fixed: ' + fx.why, wahapedia: st.name }); st.name = fx.app; } }
  res.rule = res.rules[0] || null;   // (its first rule)
  return res;
}
// Wahapedia's stratagem names with a misprint the app corrects (as TITLE_TYPOS and verify/deviations-texts.json "Typo fixed"), by
// "<faction>|<Wahapedia's name, normalised>": the app's name and why; one Wahapedia no longer prints is a failure (stale)
const STRAT_NAME_TYPOS = {
  'imperial-knights|squires ofthe hunt': { app: 'Squires of the Hunt', why: 'Wahapedia prints the title "SQUIRES OFTHE HUNT" (verify/.cache/waha/imperial-knights.txt line 303; wahapedia.ru live prints the same), "of the" run together; no GW document in the cache prints Spearhead-At-Arms (the 9 Dec Faction Pack has only its Rules Updates); review next|decision-typos' },
  'emperors-children|onto the next': { app: 'On to the Next', why: 'GW’s name: GW’s Faction Pack Emperor’s Children 1.4 (9 Dec 2026) Rules Updates print "On to the Next Stratagem" (verify/.cache/gw/eng_09-12_warhammer_40000_faction_pack_emperor_s_children-o6qrh1sdv7-x6x4lzlllh.txt line 388) and GW’s rules site the same (verify/.cache/gw-site/emperors-children-updates.txt); Wahapedia’s heading is "ONTO THE NEXT" (verify/.cache/waha/emperors-children.txt line 170), its errata box "On to the Next Stratagem" (the hand file catalog-emperors-children.json)' } };
const usedNameTypos = new Set();
const slugT = s => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Faction Pack: the contents page names the detachments it prints; each starts on the page whose first line is its name
function packContents(d) {
  const toc = [];
  let group = null;
  for (const raw of d.pages[0].lines) {
    const t = raw.replace(/[\x00-\x1F�]/g, ' ').replace(/\s+/g, ' ').trim();
    const m = /^(.+?) ?(\d+)$/.exec(t);
    if (!m) continue;
    if (/^(Detachments|Datasheets|Imperial Armour Datasheets|Rules Updates|Legends Datasheets)$/.test(m[1])) { group = m[1]; toc.push({ name: m[1], page: +m[2], group: 'top' }); continue; }
    // ("Index: Chaos Daemons 2": the pack prints every datasheet of the faction from there, its contents naming none: the Datasheets
    // group, each datasheet found by the page its name opens)
    if (/^Index: \S/.test(m[1])) { group = 'Datasheets'; toc.push({ name: m[1], page: +m[2], group: 'top', index: true }); continue; }
    toc.push({ name: m[1], page: +m[2], group });
  }
  return toc;
}
const squash = t => norm(t).replace(/[^a-z0-9]/g, '');
function packDetachment(faction, name) {
  const d = DOCS['pack:' + faction]; if (!d) return null;
  const toc = packContents(d);
  const k = toc.findIndex(e => e.group === 'Detachments' && norm(e.name) === norm(name));
  if (k < 0) return null;
  const p0 = d.pages.findIndex((p, pi) => pi > 0 && p.lines.some(l => l.trim()) && squash(p.lines.find(l => l.trim())) === squash(name));
  if (p0 < 0) return { error: 'detachment ' + name + ' is in the contents but no page starts with its name', d };
  const p1 = p0 + (toc[k + 1].page - toc[k].page) - 1;
  const L = docLines(d, p0, p1);
  const res = { d, pages: [p0, p1], where: d.label + ' PDF p' + (p0 + 1) + (p1 > p0 ? '-' + (p1 + 1) : ''), rule: null, rules: [], enh: [], strats: [] };
  let seg = null, cur = null;
  const heads = wahaRuleHeads(faction);
  for (let i = 0; i < L.length; i++) {
    const t = L[i].text;
    if (/^DETACHMENT RULES?$/.test(t)) { seg = 'rule'; res.rule = { name: null, body: [] }; res.rules = [res.rule]; continue; }
    // (the Necrons' Pantheon of Woe heads its enhancements NECRODERMAL BINDING ABILITIES, GW's points page ENHANCEMENTS)
    if (t === 'ENHANCEMENTS' || t === 'NECRODERMAL BINDING ABILITIES') { seg = 'enh'; cur = null; continue; }
    if (packHeader(L, i) || /STRATAGEM$/.test(t) || /^\d+$/.test(t) || /^\dCP$/.test(t)) { seg = null; continue; }
    if (seg === 'rule') {
      if (!res.rule.name) { res.rule.name = t; res.rule.at = L[i]; continue; }
      // (a title set on two lines, "EXPERIMENTAL" / "AUGMENTATIONS", Creations of Bile: one, when the Wahapedia page's contents name the two)
      if (!res.rule.body.length && isHead(t) && heads.has(norm(res.rule.name + ' ' + t))) { res.rule.name += ' ' + t; continue; }
      // (a battle-size table's heading in the rule, "BATTLE SIZE NUMBER OF UNITS", Warp Portals: the rule's, its rows after it)
      if (/^BATTLE SIZE\b/.test(t)) { res.rule.body.push(L[i]); continue; }
      // (the detachment's next rule, a heading the Wahapedia page's contents name as one: BLOOD TAINTED after MURDERCALL)
      if (isHead(t) && heads.has(norm(t)) && !res.rules.some(r => norm(r.name || '') === norm(t))) { res.rule = { name: t, body: [], at: L[i] }; res.rules.push(res.rule); continue; }
      if (isHead(t)) { seg = null; continue; }
      res.rule.body.push(L[i]);
    } else if (seg === 'enh') {
      if (isHead(t)) { const m = /^(.*?)( UPGRADE)?$/.exec(t); cur = { name: m[1], upgrade: !!m[2], body: [], at: L[i] }; res.enh.push(cur); continue; }
      if (cur) cur.body.push(L[i]);
    }
  }
  res.strats = parseStrats(L, packHeader, stopPdf);
  res.rule = res.rules[0] || null;   // (its first rule)
  // CP: on the name line ("SCORN THE WITCH 1CP"); else, when every CP badge on these pages is the same, that value
  const badges = [...new Set(L.filter(l => /^\dCP$/.test(l.text)).map(l => +l.text[0]))];
  for (const st of res.strats) if (st.cp == null && badges.length === 1) { st.cp = badges[0]; st.cpFrom = 'the CP badges on these pages (all ' + badges[0] + 'CP)'; }
  return res;
}


/* ------------------------------------------------------------------ source parsers: Faction Pack Rules Updates */
// Entries: [section header] title line(s), an instruction ("Change to:", "Change first paragraph to:", "Add new ability:",
// "Change 9" to 8".") and, after a colon, the new text (quoted: up to the closing quote; unquoted: up to the next title).
const isCapsHeader = t => /^(ARMY RULES|DATASHEETS|UPDATES|FAQS|[A-Z][A-Z’' \-]+ DETACHMENT)$/.test(t);
const isInstr = t => /^([▪■]\s*)?(Change\b|Add new\b|Add ['‘]|Add the following\b|Replace with\b|Remove ['‘])/.test(t) || /^[▪■]\s*[A-Z][\w ,–-]*:\s*(Change\b|Add ['‘]|Remove ['‘])/.test(t);
function packUpdates(fk) {
  const d = DOCS['pack:' + fk]; if (!d) return [];
  const p0 = d.pages.findIndex(p => p.lines.some(l => l.trim() === 'RULES UPDATES'));
  if (p0 < 0) return [];
  let p1 = d.pages.findIndex((p, i) => i > p0 && p.lines.some(l => /WARHAMMER L E G E N D S/.test(l)));
  p1 = (p1 < 0 ? d.pages.length : p1) - 1;
  const L = docLines(d, p0, p1);
  const start = L.findIndex(l => l.text === 'UPDATES'), stop = L.findIndex(l => l.text === 'FAQS');
  const out = [];
  let section = null, title = [], cur = null, mode = null;
  for (let i = start + 1; i < (stop < 0 ? L.length : stop); i++) {
    const t = L[i].text;
    if (mode === 'text') {
      // the text ends at a section header, before a title (a line followed by an instruction), or at its closing quote
      // (some quoted texts in the packs have no closing quote, some have no opening one: a line that closes a quote
      // is the text's last line, not the next entry's title)
      const n1 = L[i + 1] && L[i + 1].text, n2 = L[i + 2] && L[i + 2].text;
      const prevEnds = cur.text.length > 0 && /[.’'"]$/.test(cur.text[cur.text.length - 1]);
      if (isCapsHeader(t) || isInstr(t) || (n1 && isInstr(n1) && !/\.['’]$/.test(t)) ||
          (!cur.quoted && prevEnds && n2 && isInstr(n2) && !isInstr(n1 || '') && !/[.’']$/.test(t)) ||   // two-line title
          // (a quote GW leaves unclosed, the Thousand Sons pack's Immaterial Flare: it ends at the next entry's title, "Lord of Change,
          // Ranged Weapons" before "▪ Change the Bolt of Change profiles to:")
          (cur.quoted && prevEnds && /^[A-Z][^.:]*, [A-Z][^.:]*$/.test(t) && n1 && (isInstr(n1) || /^[▪■]\s*Change\b/.test(n1) || (/^[▪■]\s*$/.test(n1) && /^Change\b/.test(n2 || ''))))) mode = null;
      else {
        if (cur.quoted == null) cur.quoted = /^([▪■]\s*)?['‘]/.test(t);
        cur.text.push(t);
        if (cur.quoted && /['’]\.?$/.test(t) && cur.text.join(' ').replace(/[▪■'‘’\s]/g, '').length > 0) mode = null;
        continue;
      }
    }
    if (isCapsHeader(t)) { section = t; title = []; continue; }
    if (isInstr(t)) {
      // a title with its new text and no instruction, before this entry's title: the Thousand Sons pack's "Bray Lord Enhancement /
      // SORCERER or INFERNAL MASTER model only. The bearer has the / Scouts 6" ability." then "Twisted Mirage Stratagem, Effect
      // Section / ▪ Change 3" to 6"." is read as a "Change to:" of the first title (its text: the lines up to the one ending a sentence)
      const k0 = title.findIndex((l, k) => k < title.length - 2 && /\b(Enhancement|Stratagem|Ability|Detachment Rule)$/.test(l));
      const k1 = k0 < 0 ? -1 : title.findIndex((l, k) => k > k0 && /\.$/.test(l));
      if (k0 >= 0 && k1 > k0 && k1 < title.length - 1) {
        out.push({ section, title: title.slice(0, k0 + 1).join(' '), instr: 'Change to:', implicit: true, text: title.slice(k0 + 1, k1 + 1), quoted: false, at: L[i - (title.length - k0 - 1)], d });
        title = title.slice(k1 + 1);
      }
      // "Change <part> to:" right after another entry, with no title of its own, is under that entry's title
      // ("Doctrina Imperatives / Change Protector Imperative to: … / Change Conqueror Imperative to: …")
      const prev = out[out.length - 1];
      // (and so is a "▪ Change 9" to 8"." bullet right after another bullet: Twisted Mirage Stratagem, Effect Section)
      const cont = !title.length && prev && prev.section === section && (/^Change .+ to:$/.test(t) || (/^[▪■]/.test(t) && /^[▪■]/.test(prev.instr)));
      cur = { section, title: cont ? prev.title : title.join(' '), instr: t, text: [], quoted: null, at: L[i], d };
      out.push(cur); title = [];
      const m = /:\s*(.*)$/.exec(t);
      if (m) { mode = 'text'; if (m[1]) { cur.quoted = /^['‘]/.test(m[1]); cur.text.push(m[1]); if (cur.quoted && /['’]\.?$/.test(m[1]) && m[1].replace(/[▪■'‘’\s]/g, '').length > 0) mode = null; } }
      continue;
    }
    title.push(t);
  }
  for (const e of out) {
    // the new text without its enclosing quotes; "TARGET: …" / "EFFECT: …" sections split out
    let txt = e.text.join('\n').replace(/^([▪■]\s*)?['‘]\s*/, '').replace(/['’](\.)?\s*$/, (m0, dot) => dot ? '.' : '');
    e.newText = txt;
    e.where = d.label + ' ' + d.pages[e.at.page].where + ', Rules Updates: ' + (e.section || '') + ' / ' + e.title;
    const parts = {}; let k = null;
    for (const line of txt.split('\n')) { const m = LABEL.exec(line.trim()); if (m) { k = labelKey(m[1]); parts[k] = [m[2]]; } else if (k) parts[k].push(line); }
    e.fields = parts;
  }
  return out;
}

if (process.argv.includes('--debug-updates')) {
  for (const fk of FACTIONS) for (const e of packUpdates(fk)) console.log('[' + fk + '] {' + e.section + '} ' + e.title + ' || ' + e.instr + '\n    ' + JSON.stringify(e.newText).slice(0, 300));
  process.exit(0);
}
if (process.argv.includes('--debug-dets')) {
  const show = (r) => { if (!r) return console.log('  (none)'); console.log('  where', r.where, 'dp', r.dp); if (r.rule) console.log('  RULE', r.rule.name, '::', r.rule.body.map(l => l.text).join(' | ')); for (const e of r.enh) console.log('  ENH', e.name, e.pts, '::', e.body.map(l => l.text).join(' | ')); for (const st of r.strats) { console.log('  STRAT', st.name, st.cp); for (const [k, v] of Object.entries(st.fields)) console.log('     ', k, ':', v.join(' | ')); } };
  for (const [fk, f] of Object.entries(D.factions)) for (const [id, det] of Object.entries(f.detachments)) {
    console.log('=== ' + fk + ' / ' + det.name + ' — WAHAPEDIA'); show(wahaDetachment(fk, det.name));
    console.log('=== ' + fk + ' / ' + det.name + ' — PACK'); show(packDetachment(fk, det.name));
  }
  process.exit(0);
}

/* ------------------------------------------------------------------ factions: helpers */
const armiesOf = fk => D.armies.filter(a => a.faction === fk);
// the DATASHEETS rows no list has (a faction catalogue's, verify/from-bsdata.js), one list per faction, army "catalog": the Faction Pack's
// datasheet updates are checked on them as on a list's units
const CATALOG = (() => { const T = require('./tables'), R = T.read(fs.readFileSync(DATA, 'utf8')), listed = new Set(R.A.value.flatMap(a => a.units.flatMap(u => [].concat(u.ds || [])))), by = {};
  for (const [sid, S] of Object.entries(R.S ? R.S.value : {})) { if (listed.has(sid)) continue; (by[S.faction] = by[S.faction] || { id: 'catalog', faction: S.faction, detachments: [], units: [] }).units.push({ id: sid, name: S.name, abilities: S.abilities || [], rules: S.rules || [], kw: S.kw || [], partialRules: S.partialRules }); }
  return Object.values(by); })();
const armiesPlus = fk => armiesOf(fk).concat(CATALOG.filter(a => a.faction === fk));
const armyIdsOf = fk => fk;   // faction rules are reported under the faction, so adding a list of it changes no report line
const usedDetachments = fk => [...new Set(armiesOf(fk).flatMap(a => a.detachments))];
// (the detachments whose words are checked: the lists', and every one of a catalogued faction, an import can place: one a catalogue
// added (not read, or read without a list: the Adeptus Custodes ones read on 7 Dec 2026), and a read catalogue's, aiRead, docs/catalog.md)
const checkedDetachments = fk => [...new Set(usedDetachments(fk).concat(Object.keys((D.factions[fk] || {}).detachments || {}).filter(k => D.factions[fk].detachments[k].aiStatus === 'not-read' || CATALOGUED.includes(fk))))];
const CATALOGUED = (() => { const dir = path.join(ROOT, 'verify/sources/catalog'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')) : []; })();
const UPD = {}; for (const fk of FACTIONS) UPD[fk] = packUpdates(fk);
// --updates <faction>: the Faction Pack's Rules Updates as read here, as JSON (verify/from-bsdata.js applies the datasheet ones to a
// faction catalogue's rows; this file then checks them as for a list)
if (process.argv.includes('--updates')) {
  const fk = process.argv[process.argv.indexOf('--updates') + 1];
  process.stdout.write(JSON.stringify((UPD[fk] || []).map(e => ({ section: e.section, title: e.title, instr: e.instr, newText: e.newText, where: e.where })), null, 1) + '\n');
  process.exit(0);
}
const usedUpdates = new Set();
// Rules Updates titles that misname the ability they change: the World Eaters pack's "Chaos Terminators, Blood Fury Ability"
// changes the datasheet's Bloody Fury (Wahapedia, BSData and New Recruit name it so; the new text is that ability's)
// (and the Maulerfiend's "Scent Of Blood Ability", the datasheet's The Scent of Blood, as Wahapedia names it)
const TITLE_TYPOS = { 'chaos terminators, blood fury ability': 'chaos terminators, bloody fury ability', 'maulerfiend, scent of blood ability': 'maulerfiend, the scent of blood ability' };
// (an ARMY RULES title naming the rule with its kind, the Necrons pack's "Reanimation Protocols Army Rule": the rule's name)
const titleN = e => { const t = norm(e.title).replace(/['"]/g, '').replace(/ army rule$/, '').replace(/^[^,]+ detachment, /, '');   // ("Crusher Stampede Detachment, Untrammelled Ferocity Stratagem": the detachment's own section already says it)
 return TITLE_TYPOS[t] || t; };
// a datasheet name in a Rules Updates title: at its start or after a separator, not the end of a longer name
// ("Eightbound" is not in "Exalted Eightbound, Rend and Tear Ability")
const nameInTitle = (n, t) => new RegExp('(^|[,–-]|(?<!\\p{L}) |(?<=\\band) )' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(,| –| -|$)', 'u').test(t);
const nameN = t => norm(t).replace(/['"]/g, '').replace(/\.\.\.$/, '').trim();
// app text vs the pack's "Change to" text: equal after normalisation
function checkUpdate(cat, army, unit, field, appText, e, part) {
  usedUpdates.add(e);
  const src = part != null ? part : e.newText;
  const a = normField(appText), b = joinNorm(String(src).split('\n'));
  count(cat);
  prov.push({ item: [army, unit, field].join(' / '), field, doc: e.d.label, file: e.d.file, sha256: e.d.sha256, where: e.where });
  if (a !== b) fail(cat, army, unit, field, appText, 'Rules Updates "' + e.instr + '": ' + b + ' | ' + diffAt(a, b), e.where);
  return a === b;
}
// "Change 9" to 8"." on an app text: the new value is there and the old one is not
function checkChangeValue(cat, army, unit, field, appText, e) {
  const m = /^(?:[▪■]\s*)?Change (\S+) to (\S+?)\.?$/.exec(e.instr);
  if (!m) return false;
  usedUpdates.add(e);
  count(cat);
  const a = normField(appText), from = norm(m[1]), to = norm(m[2]);
  prov.push({ item: [army, unit, field].join(' / '), field, doc: e.d.label, file: e.d.file, sha256: e.d.sha256, where: e.where });
  if (!a.includes(to) || a.includes(from)) fail(cat, army, unit, field, appText, 'Rules Updates: "' + e.instr + '"', e.where);
  return true;
}
// the pack prints flavour text and then the rule; the app's text must be the end of that block, starting at a sentence
function suffixOf(appText, bodyLines) {
  const a = normField(appText), b = joinNorm(bodyLines.map(l => l.text));
  if (b.endsWith(a)) { const pre = b.slice(0, b.length - a.length).trim(); if (!pre || /[.!?]$/.test(pre)) return { ok: true }; }
  // show where it goes wrong: longest common suffix
  let i = 0; while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return { ok: false, msg: 'source: "' + b + '" | the app text ' + (i === a.length ? 'starts mid-sentence' : 'differs before "…' + a.slice(a.length - i, a.length - i + 40) + '": app "' + a.slice(Math.max(0, a.length - i - 50), a.length - i) + '" vs source "' + b.slice(Math.max(0, b.length - i - 50), b.length - i) + '"') };
}
// the pack's block has flavour text before the rule, so a missing first sentence would still be a suffix: Wahapedia
// (no flavour text) shows where the rule starts; when its text is in the pack and is longer, the app has lost the start
function lostStart(appText, wahaLines, packBody) {
  if (!wahaLines || !wahaLines.length) return null;
  const a = normField(appText), w = joinNorm(wahaLines.map(l => l.text));
  if (w === a || !w.endsWith(a) || !suffixOf(wahaLines.map(l => l.text).join('\n'), packBody).ok) return null;
  return 'the source rule starts "' + w.slice(0, w.length - a.length).trim() + '" (in both the Faction Pack and Wahapedia); the app text starts later';
}
// Wahapedia weapon table inside an enhancement ("RANGED WEAPONS / RANGE / A / BS / S / AP / D / name+keywords / values")
function wahaWeapon(body) {
  const k = body.findIndex(l => /^(RANGED|MELEE) WEAPONS$/.test(l.text));
  if (k < 0) return null;
  const rest = body.slice(k + 1).map(l => l.text);
  const heads = []; let i = 0;
  while (i < rest.length && /^(RANGE|A|BS|WS|S|AP|D)$/.test(rest[i])) heads.push(rest[i++]);
  const names = []; while (i < rest.length && !/^(\d|-|Melee|N\/A)/.test(rest[i])) names.push(rest[i++]);
  const vals = rest.slice(i, i + heads.length);
  // (and the words after the weapon: a weapon ability the enhancement defines, Auriferous Orb's "[BLINDING LIGHT]: …")
  return { prose: body.slice(0, k), after: body.slice(k + 1 + i + heads.length), heads, nameKw: names[0] || '', vals, line: body[k] };
}
const WEAPON_LINE = /^(.+?): (\S+) A(\S+) (BS|WS)(\S+) S(\S+) AP(\S+) D(\S+) \[(.*)\]$/;

/* ------------------------------------------------------------------ factions: detachments */
for (const fk of FACTIONS) {
  const F = D.factions[fk];
  const army = armyIdsOf(fk);
  for (const detId of checkedDetachments(fk)) {
    const det = F.detachments[detId];
    const U = 'detachment:' + detId;
    if (!det) { fail('detachment', army, U, 'missing', '', 'an army uses detachment ' + detId + ' but D.factions.' + fk + ' has no such detachment', ''); continue; }
    const W = wahaDetachment(fk, det.waha || det.name);   // (waha: Wahapedia's heading where GW's documents name it otherwise)
    const P = packDetachment(fk, det.name);
    if (P && P.error) fail('detachment', army, U, 'source', det.name, P.error, P.d.label);
    let pack = P && !P.error ? P : null;
    count('detachment');
    if (!W) { fail('detachment', army, U, 'name', det.name, 'no Wahapedia section of this name in ' + DOCS['waha:' + fk].label, ''); continue; }
    // the pack prints a detachment of this name that has nothing in common with Wahapedia's (another rule, no enhancement and no
    // stratagem of the same name: the Adeptus Custodes pack's Might of the Moritoi): two detachments, not two wordings of one. That is a
    // failure to declare; the app's detachment is then checked against Wahapedia's
    if (pack) {
      const share = (a, b) => a.some(x => b.some(y => norm(x.name) === norm(y.name)));
      if (!(pack.rule && W.rule && norm(pack.rule.name || '') === norm(W.rule.name || '')) && !share(pack.enh, W.enh) && !share(pack.strats, W.strats)) {
        fail('detachment', army, U, 'source (Faction Pack)', det.name, 'the Faction Pack prints another detachment of this name (rule ' + (pack.rule && pack.rule.name) + '; enhancements ' +
          pack.enh.map(e => e.name).join(', ') + '; stratagems ' + pack.strats.map(x => x.name).join(', ') + '), nothing in common with ' + W.where + ', which the app is checked against', pack.where);
        pack = null;
      }
    }
    const where = (pack ? pack.where + '; ' : '') + W.where;
    provRow(army + ' / ' + U, 'name', W.d, W.d.starts[0], { where: W.where });
    count('detachment');
    const SD = siteDet(fk, det.name, det);
    if ((FJX[fk] || {}).gwSite) {
      if (!SD) fail('detachment', army, U, 'dp', String(det.dp), 'GW’s rules site (' + GSITE.faction(FJX[fk].gwSite).file + ') prints no detachment ' + det.name, '');
      else {
        if (det.dp !== SD.dp) fail('detachment', army, U, 'dp', String(det.dp), SD.dp + 'DP', siteWhere(fk, SD.dpLine));
        const b = W.dp != null && BEHIND.differ('dp', fk + '/' + detId, W.dp, SD.dp, siteWhere(fk, SD.dpLine) + ' (' + SD.name + ')');
        if (b) fail('detachment', army, U, 'dp (Wahapedia behind GW)', String(det.dp), b, W.where);
      }
    } else if (det.dp != null && W.dp != null && det.dp !== W.dp) fail('detachment', army, U, 'dp', String(det.dp), W.dp + 'DP', W.where);
    const upd = UPD[fk].filter(e => e.section && norm(e.section) === norm(det.name + ' detachment'));

    /* rules: each of the detachment's rules (rule, then moreRules) against the source's, in order; one missing on either side fails */
    const appRules = detRules_(det), srcRules = ((pack ? pack.rules : W.rules) || []).filter(r => r.name);
    for (let ri = 0; ri < Math.max(appRules.length, srcRules.length, 1); ri++) {
    const R = appRules[ri] || {};
    const srcRule = srcRules[ri];
    const Wr = (W.rules || [])[ri];
    const UR = U + '/rule' + (ri ? ':' + (R.name || (srcRule && srcRule.name) || ri) : '');
    count('detachment');
    if (!srcRule || !srcRule.name) fail('detachment', army, UR, 'name', R.name || '', 'no detachment rule found in the source', where);
    else if (norm(R.name || '') !== norm(srcRule.name)) fail('detachment', army, UR, 'name', R.name || '', srcRule.name, where);
    const ruleUpd = upd.find(e => titleN(e) === nameN(R.name + ' detachment rule'));
    // "Change Unnatural Fortitude to:": one named part of the rule ("- **Unnatural Fortitude:** …" and the bullets under it)
    const partOf = (text, name) => { const L = String(text).split('\n'), k = L.findIndex(l => nameN(l.replace(/^-\s+/, '').replace(/\*\*/g, '')).startsWith(nameN(name) + ':'));
      if (k < 0) return null; const out = [L[k].replace(/^-\s+/, '').replace(/^\*\*[^*]+:\*\*\s*|^[^:]+:\s*/, '')];
      for (let j = k + 1; j < L.length && /^-\s+(?!\*\*)/.test(L[j]); j++) out.push(L[j]); return out.join('\n'); };
    const ruleNamed = ruleUpd && /^Change (.+) to:$/.exec(ruleUpd.instr);
    // ("Change to:" on a rule that gives an ability of its own name, "**Brazen Fury:** …": that ability's words, Possessed Slaughterbound)
    const selfPart = ruleUpd && /^Change to:$/.test(ruleUpd.instr) && R.name ? partOf(R.text, R.name) : null;
    if (ruleNamed && partOf(R.text, ruleNamed[1]) != null) checkUpdate('detachment', army, UR, 'text, ' + ruleNamed[1] + ' (Rules Updates)', partOf(R.text, ruleNamed[1]), ruleUpd);
    else if (selfPart != null) checkUpdate('detachment', army, UR, 'text, ' + R.name + ' (Rules Updates)', selfPart, ruleUpd);
    else if (ruleUpd) {
      // a Rules Update of the rule changes its text, not the KEYWORDS section after it (Warpmeld Pact): that part is checked against
      // Wahapedia's KEYWORDS lines
      const kw = String(R.text).split('\n'), kAt = kw.findIndex(l => /^KEYWORDS$/.test(l.trim()));
      checkUpdate('detachment', army, UR, 'text (Rules Updates)', kAt < 0 ? R.text : kw.slice(0, kAt).join('\n'), ruleUpd);
      if (kAt >= 0) {
        count('detachment');
        const wb = Wr ? Wr.body : [], wAt = wb.findIndex(l => /^KEYWORDS$/.test(l.text.trim()));
        const probs = wAt < 0 ? [{ app: 'KEYWORDS', msg: 'no KEYWORDS section in the source' }] : compareWahaBody(kw.slice(kAt).join('\n'), null, wb.slice(wAt), '');
        prov.push({ item: army + ' / ' + UR, field: 'text (KEYWORDS)', doc: W.d.label, file: W.d.file, sha256: W.d.sha256, where: W.where });
        for (const pr of probs) fail('detachment', army, UR, 'text (KEYWORDS)', pr.app || '', pr.msg + (pr.src ? ': ' + pr.src : ''), W.where);
      }
    }
    if (srcRule && srcRule.name) {
      count('detachment');
      if (pack && Wr && !suffixOf(Wr.body.map(l => l.text).join('\n'), srcRule.body).ok)
        info.push({ army, unit: UR, field: 'text', note: 'the Faction Pack and Wahapedia differ; the app is checked against the pack', wahapedia: joinNorm(Wr.body.map(l => l.text)) });
      if (pack) {
        const r = suffixOf(R.text, srcRule.body);
        provRow(army + ' / ' + UR, 'text', pack.d, null, { where: pack.where });
        const ls = r.ok && lostStart(R.text, Wr && Wr.body, srcRule.body);
        if (ls) fail('detachment', army, UR, 'text', R.text, ls, pack.where);
        if (!r.ok) {
          const w = compareWahaBody(R.text, R.table, Wr ? Wr.body : [], Wr ? Wr.name : '');
          fail('detachment', army, UR, 'text', R.text, (w.length ? '' : 'matches the less authoritative Wahapedia text, not the Faction Pack: ') + r.msg, pack.where);
        }
      } else if (!ruleUpd) {
        const probs = compareWahaBody(R.text, R.table, srcRule.body, srcRule.name);
        prov.push({ item: army + ' / ' + UR, field: 'text', doc: W.d.label, file: W.d.file, sha256: W.d.sha256, where: W.where });
        for (const pr of probs) fail('detachment', army, UR, pr.app != null ? 'text' : 'text (missing)', pr.app || '', pr.msg + (pr.src ? ': ' + pr.src : ''), W.where);
        if (!sameStruck(R.text, srcRule.body)) fail('detachment', army, UR, 'text (struck through)', R.text, 'struck-through words differ from the source', W.where);
      }
    }
    }

    /* enhancements: both ways */
    const srcEnh = pack ? pack.enh : W.enh;
    for (const se of srcEnh) {
      count('detachment');
      if (!(det.enhancements || []).some(e => norm(e.name) === norm(se.name)))
        fail('detachment', army, U + '/enhancement:' + se.name, 'missing', '', se.name + ' is in ' + (pack ? pack.where : W.where) + ' but not in the app', pack ? pack.where : W.where);
    }
    for (const e of det.enhancements || []) {
      const I = U + '/enhancement:' + e.name;
      const se = srcEnh.find(x => norm(x.name) === norm(e.name));
      // (Wahapedia can leave GW's (Aura) tag out of an enhancement's name: "Cankerblight", GW's "CANKERBLIGHT (AURA)")
      const we = W.enh.find(x => norm(x.name) === norm(e.name)) || W.enh.find(x => norm(x.name) === norm(e.name.replace(/\s*\(Aura\)$/i, '')));
      count('detachment');
      if (!se) { fail('detachment', army, I, 'name', e.name, 'not an enhancement of ' + det.name + ' in ' + (pack ? pack.where : W.where), ''); continue; }
      count('detachment');
      prov.push({ item: army + ' / ' + I, field: 'pts', doc: W.d.label, file: W.d.file, sha256: W.d.sha256, where: W.where });
      if (SD) {
        const sx = siteEnh(SD, e.name);
        if (!sx) fail('detachment', army, I, 'pts', String(e.pts), 'not an enhancement of ' + SD.name + ' on GW’s rules site', siteWhere(fk, SD.line));
        else {
          if (e.pts !== sx.pts) fail('detachment', army, I, 'pts', String(e.pts), sx.pts + ' pts', siteWhere(fk, sx.line));
          const b = we && BEHIND.differ('enhancement', fk + '/' + detId + '/' + e.name, we.pts, sx.pts, siteWhere(fk, sx.line) + ' (' + sx.raw + ')');
          if (b) fail('detachment', army, I, 'pts (Wahapedia behind GW)', String(e.pts), b, W.where);
        }
      } else if (!we) fail('detachment', army, I, 'pts', String(e.pts), 'not on Wahapedia (the only source with points)', W.where);
      else if (e.pts !== we.pts) fail('detachment', army, I, 'pts', String(e.pts), we.pts + ' pts', W.where);
      if (we && norm(e.limit || '') !== norm(we.limit || '')) fail('detachment', army, I, 'limit', e.limit || '', we.limit ? '(' + we.limit + ') after its name' : 'no limit after its name', W.where);
      const eu = upd.find(x => titleN(x) === nameN(e.name + ' enhancement'));
      // (a value's change, "Change 9" to 8"." (the Grey Knights' Sigil of Exigence): the new value there and the old one not, as a stratagem's)
      if (eu && !checkChangeValue('detachment', army, I, 'text (Rules Updates)', e.text, eu)) checkUpdate('detachment', army, I, 'text (Rules Updates)', e.text, eu);
      count('detachment');
      if (pack && we && !suffixOf(we.body.map(l => l.text).join('\n'), se.body).ok)
        info.push({ army, unit: I, field: 'text', note: 'the Faction Pack and Wahapedia differ; the app is checked against the pack', wahapedia: joinNorm(we.body.map(l => l.text)) });
      if (pack) {
        const r = suffixOf(e.text, se.body);
        provRow(army + ' / ' + I, 'text', pack.d, null, { where: pack.where });
        const ls = r.ok && lostStart(e.text, we && we.body, se.body);
        if (ls) fail('detachment', army, I, 'text', e.text, ls, pack.where);
        if (!r.ok) {
          const wOk = we && normField(e.text) === joinNorm(we.body.map(l => l.text));
          fail('detachment', army, I, 'text', e.text, (wOk ? 'matches the less authoritative Wahapedia text, not the Faction Pack: ' : '') + r.msg, pack.where);
        }
      } else if (!eu) {
        prov.push({ item: army + ' / ' + I, field: 'text', doc: W.d.label, file: W.d.file, sha256: W.d.sha256, where: W.where });
        const wt = wahaWeapon(se.body);
        if (wt) {
          // prose, then the weapon written as one line "Name: 24" A6 BS4+ S7 AP-2 D2 [KEYWORDS]"
          const lines = String(e.text).split('\n');
          const wl = lines.findIndex(l => WEAPON_LINE.test(stripMarkup(l).trim()));
          const prose = lines.filter((l, i) => i !== wl).join('\n');
          const a = normField(prose), b = joinNorm(wt.prose.concat(wt.after).map(l => l.text));
          if (a !== b) fail('detachment', army, I, 'text', prose, b + ' | ' + diffAt(a, b), W.where);
          count('detachment');
          const m = wl >= 0 ? WEAPON_LINE.exec(stripMarkup(lines[wl]).trim()) : null;
          const app = m ? { name: m[1], RANGE: m[2], A: m[3], [m[4]]: m[5], S: m[6], AP: m[7], D: m[8], kw: m[9] } : null;
          const src = {}; wt.heads.forEach((h, i) => { src[h] = wt.vals[i]; });
          const probs = [];
          if (!app) probs.push('no weapon line');
          else {
            for (const h of wt.heads) if (norm(app[h] || '') !== norm(src[h] || '')) probs.push(h + ' ' + app[h] + ' vs ' + src[h]);
            const nk = norm(wt.nameKw), an = norm(app.name);
            if (!nk.startsWith(an)) probs.push('name "' + app.name + '" vs "' + wt.nameKw + '"');
            else if (norm(app.kw.replace(/,\s*/g, ' ')) !== nk.slice(an.length).trim()) probs.push('keywords "' + app.kw + '" vs "' + wt.nameKw.slice(app.name.length).trim() + '"');
          }
          if (probs.length) fail('detachment', army, I, 'text (weapon)', wl >= 0 ? lines[wl] : '', probs.join('; '), W.where);
        } else {
          const a = normField(e.text), b = joinNorm(se.body.map(l => l.text));
          if (a !== b) fail('detachment', army, I, 'text', e.text, b + ' | ' + diffAt(a, b), W.where);
        }
        if (!sameStruck(e.text, se.body)) fail('detachment', army, I, 'text (struck through)', e.text, 'struck-through words differ from the source', W.where);
      }
    }

    /* stratagems: both ways */
    const srcStr = pack ? pack.strats : W.strats;
    for (const ss of srcStr) {
      count('detachment');
      if (!(det.stratagems || []).some(x => norm(x.name) === norm(ss.name)))
        fail('detachment', army, U + '/stratagem:' + ss.name, 'missing', '', ss.name + ' (' + ss.cp + 'CP) is in ' + (pack ? pack.where : W.where) + ' but not in the app', pack ? pack.where : W.where);
    }
    for (const st of det.stratagems || []) {
      const I = U + '/stratagem:' + st.id;
      const ss = srcStr.find(x => norm(x.name) === norm(st.name));
      const ws = W.strats.find(x => norm(x.name) === norm(st.name));
      count('detachment');
      if (!ss) { fail('detachment', army, I, 'name', st.name, 'not a stratagem of ' + det.name + ' in ' + (pack ? pack.where : W.where), ''); continue; }
      const sWhere = (pack ? pack.d.label + ' ' + pack.d.pages[ss.at.page].where : W.where) + ' (' + ss.name + ')';
      count('detachment');
      const cp = ss.cp != null ? ss.cp : ws && ws.cp;
      if (st.cp !== cp) fail('detachment', army, I, 'cp', String(st.cp), cp + 'CP' + (ss.cpFrom ? ' (' + ss.cpFrom + ')' : ''), sWhere);
      if (pack && ws) for (const f of FIELDS) if ((ss.fields[f] || ws.fields[f]) && joinNorm(ss.fields[f] || []) !== joinNorm(ws.fields[f] || []))
        info.push({ army, unit: I, field: f, note: 'the Faction Pack and Wahapedia differ; the app is checked against the pack', pack: joinNorm(ss.fields[f] || []), wahapedia: joinNorm(ws.fields[f] || []) });
      const su = upd.filter(x => titleN(x).startsWith(nameN(st.name + ' stratagem')));
      // "Change 3" to 6"." titled by the stratagem alone, no section (Rapid Manifestation): the field that has the new value
      for (const x of su.filter(x => !Object.keys(x.fields).length && !/ sections?$/i.test(String(x.title).trim()) && /^(?:[▪■]\s*)?Change (\S+) to (\S+?)\.?$/.test(x.instr))) {
        const to = norm(/^(?:[▪■]\s*)?Change (\S+) to (\S+?)\.?$/.exec(x.instr)[2]), f = FIELDS.find(k => st[k] && normField(st[k]).includes(to)) || 'effect';
        checkChangeValue('detachment', army, I, f + ' (Rules Updates)', st[f] || '', x); }
      for (const f of FIELDS) {
        if (st[f] == null && !ss.fields[f]) continue;
        count('detachment');
        // an update titled by its section ("…, When Section", "…, Target Section") with no field labels of its own is that field
        const us = su.filter(x => x.fields[f] || (new RegExp('\\b' + f + ' section', 'i').test(x.title) && !Object.keys(x.fields).length)), u = us[0];
        // "Change 9" to 8"." (Harrying Hounds' Target): the new value is there and the old one is not (each of them, when the section
        // has several: Twisted Mirage's "Change 3" to 6"." and "Change 9" to 8".")
        if (u && !u.fields[f] && us.every(x => !x.fields[f]) && us.map(x => checkChangeValue('detachment', army, I, f + ' (Rules Updates)', st[f] || '', x)).every(Boolean)) continue;
        if (u) { checkUpdate('detachment', army, I, f + ' (Rules Updates)', st[f] || '', u, u.fields[f] ? u.fields[f].join('\n') : undefined); continue; }
        const r = sameField(st[f] || '', ss.fields[f] || []);
        prov.push({ item: army + ' / ' + I, field: f, doc: pack ? pack.d.label : W.d.label, file: pack ? pack.d.file : W.d.file, sha256: pack ? pack.d.sha256 : W.d.sha256, where: sWhere });
        const sk = (ss.struck && ss.struck[f]) || [];
        if (struckOf(st[f]).join('|') !== sk.join('|')) fail('detachment', army, I, f + ' (struck through)', st[f] || '', 'struck-through words: app [' + struckOf(st[f]).join(', ') + '], source [' + sk.join(', ') + ']', sWhere);
        if (r.ok) continue;
        const wOk = pack && ws && sameField(st[f] || '', ws.fields[f] || []).ok;
        fail('detachment', army, I, f, st[f] || '(none)', (wOk ? 'matches the less authoritative Wahapedia text, not the Faction Pack: ' : '') + (ss.fields[f] ? ss.fields[f].join(' ') : '(no ' + f + ' section)') + ' | ' + r.diff, sWhere);
      }
    }
  }
}


/* ------------------------------------------------------------------ factions: army rules */
// Wahapedia "Army Rules": a rule starts at a short name line ("Waaagh!", "Code Chivalric") that is followed by a long
// line; its body runs to the next name line, without its "FAQ"/"Errata" spoilers. A short line followed by bullet
// points is a heading inside the rule (Doctrina Imperatives: "Protector Imperative", then its bullets), not a new rule.
// A short line the page draws as a sub-heading (<span class="hi_custom">, the Adeptus Custodes' "Favoured Ka’tah" inside
// Martial Ka’tah) and not as a rule's own heading (<h3>) is a heading inside the rule above it; a line the page draws as a
// rule's heading is a rule's name even when its text starts with bullet points (Daughters of the Abyss).
function wahaHeads(fk) {
  const h = rawHtml(fk), h3 = new Set(), sub = new Set();
  for (const m of h.matchAll(/<h3\b[^>]*>([^<]+)</g)) h3.add(norm(decode(m[1])));
  for (const m of h.matchAll(/<span class="hi_custom">([^<]+)</g)) sub.add(norm(decode(m[1])));
  return { h3, sub: new Set([...sub].filter(t => !h3.has(t))) };
}
function wahaArmyRules(fk) {
  const sec = wahaSection(fk, 'Army Rules'); if (!sec) return null;
  const L = docLines(sec.d, sec.pi, sec.pi);
  const HEADS = wahaHeads(fk);
  const isName = i => { const t = L[i].text, n = L[i + 1] && L[i + 1].text; return t.length < 50 && /^[A-Z]/.test(t) && /[a-z]/.test(t) && !/[.:,;]/.test(t) && !/ Army Rule$/.test(t) && !/^(Errata|FAQ|Show|FAQ \/ Errata)$/.test(t) && !!n && n.length >= 35 && (!/^- /.test(n) || HEADS.h3.has(norm(t))) && !HEADS.sub.has(norm(t)); };
  const rules = []; let cur = null, note = false;
  for (let i = 0; i < L.length; i++) {
    if (isName(i)) { cur = { name: L[i].text, at: L[i], body: [] }; rules.push(cur); note = false; continue; }
    if (NOTEHEAD.test(L[i].text)) { note = true; continue; }
    if (cur && !note) cur.body.push(L[i]);
  }
  return { sec, rules, where: sec.page.where };
}
const RAW_HTML = {};
const rawHtml = fk => RAW_HTML[fk] || (RAW_HTML[fk] = fs.readFileSync(path.join(CACHE, 'waha', fk + '.html'), 'utf8'));
// World Eaters Blessings: the dice a Blessing needs are drawn with CSS classes (cruD1w = a 1, cruPlusw = "+", cruORw = "or")
function weDice(fk, name) {
  const h = rawHtml(fk), i = h.indexOf('>' + name.toUpperCase() + '<');
  if (i < 0) return null;
  const j = h.indexOf('cruWEwrapAll', i), k = h.indexOf('</p>', j);
  if (j < 0 || j - i > 400) return null;
  const cls = (h.slice(j, k).match(/cru(D\d|Plus|OR)w/g) || []);
  const groups = [[]]; for (const c of cls) { if (c === 'cruORw') groups.push([]); else groups[groups.length - 1].push(c); }
  return groups.map(g => { const ds = g.filter(c => /D\d/.test(c)); const n = ds.length, f = ds[0] ? ds[0][4] : '?'; return (n === 2 ? 'double' : n === 3 ? 'triple' : n + '×') + ' ' + f + (g.includes('cruPlusw') ? '+' : ''); }).join(' or ');
}
// Chaos Knights Dread abilities: the D6 result that selects one is a dice icon next to its name (cruD6wrap: cruD3 = a 3), or "N/A"
function ckDice(fk, name) {
  const h = rawHtml(fk), i = h.indexOf('<span>' + name.toUpperCase() + '</span>');
  if (i < 0) return null;
  const m = /^<span><div class="cruD6wrap">(?:N\/A|<div class="cruD(\d)"><\/div>)<\/div><\/span>/.exec(h.slice(i + name.length + 13, i + name.length + 120));
  return m ? (m[1] || 'n/a') : null;
}
// Imperial Knights Oath tables: the D6 column is dice images (d1.png …) in the row of that text
function ikDice(fk, rowStart) {
  // the page without its tags (dice images and row ends kept), so that the row's text can be found
  const h = RAW_HTML[fk + ':text'] || (RAW_HTML[fk + ':text'] = decode(rawHtml(fk).replace(/<(?!img\b|\/tr>)[^>]*>/g, '')));
  const i = h.indexOf(rowStart); if (i < 0) return null;
  const e = h.indexOf('</tr>', i);
  const imgs = (h.slice(i, e).match(/img\/d(\d)\.png/g) || []).map(x => x.match(/d(\d)/)[1]);
  return imgs.length ? imgs.join('-') : null;
}

for (const fk of FACTIONS) {
  const F = D.factions[fk], army = armyIdsOf(fk);
  const W = wahaArmyRules(fk);
  if (!W) { fail('armyRule', army, 'armyRules', 'source', '', 'no "Army Rules" section on Wahapedia', ''); continue; }
  const upd = UPD[fk].filter(e => e.section === 'ARMY RULES');
  const claimed = new Set(), SRC = new Map();
  // first find every app rule's source (a rule printed inside another one claims its line from that one)
  for (const R of F.armyRules) {
    const U = 'armyRule:' + R.name;
    let src = W.rules.find(r => norm(r.name) === norm(R.name));
    if (!src) {
      // a rule printed inside another one: "**War Cry (Once per battle, per army):** At the start …"
      for (const r of W.rules) for (const l of r.body) {
        const m = new RegExp('^' + R.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?: \\(([^)]*)\\))?:\\s*(.*)$').exec(l.text);
        if (m && !src) { src = { name: R.name, at: l, body: [{ text: m[2], page: l.page, line: l.line }], inline: m[1] }; claimed.add(l); }
      }
      if (src && src.inline && R.tag && norm(src.inline) !== norm(R.tag)) fail('armyRule', army, U, 'tag', R.tag, '(' + src.inline + ')', W.where);
    }
    SRC.set(R, src);
  }
  for (const r of W.rules) if (![...SRC.values()].includes(r))
    info.push({ army, unit: 'armyRules', note: 'Wahapedia lists an army rule the app leaves out (not a failure: a rule a unit uses must resolve, see unitRules)', wahapedia: r.name });
  for (const R of F.armyRules) {
    const U = 'armyRule:' + R.name;
    const src = SRC.get(R);
    count('armyRule');
    // (an army rule the Faction Pack's Rules Updates add, "ARMY RULES / Add the following: ‘Strategic Commander …’" (9 Dec 2026): its words
    // are the update's, its name the quote's first words. Where Wahapedia prints it too, the pack's words win, as for a "Change to:"
    // update below; Wahapedia's differing words are noted, not failed: it prints "gain 1 CP" where GW's pack prints "gain 1CP")
    { const add = upd.find(e => /^Add the following/.test(e.instr) && norm(e.newText).replace(/^['‘’"]\s*/, '').startsWith(norm(R.name)));
      if (add && norm(add.newText).includes(normField(R.text))) { usedUpdates.add(add); provRow(army + ' / ' + U, 'text', add.d, null, { where: add.where });
        if (src) { const a = normField(R.text), b = joinNorm(src.body.filter(l => !claimed.has(l)).map(l => l.text)); if (a !== b) info.push({ army, unit: U, note: 'Wahapedia main text differs from the Faction Pack Rules Update the app follows', diff: diffAt(a, b) }); }
        continue; } }
    if (!src) { fail('armyRule', army, U, 'name', R.name, 'no army rule of this name in ' + W.where, W.where); continue; }
    const whereR = W.where + ' (' + src.name + ')';
    provRow(army + ' / ' + U, 'text', W.sec.d, null, { where: whereR });
    // the app's lines: rules text, and its own marked lines (FAQ, errata, app notes) checked on their own
    const own = [], prose = [];
    for (const raw of String(R.text || '').split('\n')) { if (!raw.trim()) continue; const c = classify(raw); if (c.kind === 'text') prose.push(raw); else own.push(raw); }
    checkLines('armyRule', army, U, 'text (marked lines)', own.join('\n'), ['pack:' + fk], ['wahahtml:' + fk, 'waha:' + fk].concat(WAHA_CORE), { packDocs: ['pack:' + fk], amends: prose });
    // source lines, without the table rows the app has in its table
    const body = src.body.filter(l => !claimed.has(l)).map(l => ({ text: l.text, n: norm(l.text.replace(/^-\s+/, '')), used: false, l }));
    let section = null;
    for (const x of body) { if (/^(deed|quality)$/.test(x.n)) { section = x.n; x.used = true; } else if (/^d6$/.test(x.n)) x.used = true; x.section = section; }
    for (const [label, text] of R.table || []) {
      count('armyRule');
      const parts = label.split(' · ');
      const rowU = U + '/row:' + parts[0];
      const t = normApp(text);
      // the row in the source: a name line (World Eaters, Thousand Sons), then the text; or the text alone (Imperial Knights)
      const kName = body.findIndex(x => !x.used && nameN(x.n) === nameN(parts[0]));
      let kText = -1, extra = [];
      if (kName >= 0) {
        body[kName].used = true;
        let k = kName + 1;
        if (body[k] && body[k].n === 'warp charge') { extra.push('warp charge ' + (body[k + 1] ? body[k + 1].n : '?')); body[k].used = true; if (body[k + 1]) body[k + 1].used = true; k += 2; }
        else if (body[k] && body[k].n === 'n/a') { body[k].used = true; k += 1; }   // Chaos Knights: Deathly Terror's D6 column
        kText = k < body.length ? k : -1;
      } else kText = body.findIndex(x => !x.used && x.n === t);
      // the row's update: titled with the row, or under the rule's title naming the row ("Change Protector Imperative to:")
      const ru = upd.find(e => titleN(e) === nameN(parts[0]) || titleN(e) === nameN(R.name + ', ' + parts[0]) ||
        (parts[1] && titleN(e).startsWith(nameN(R.name) + ', ') && titleN(e).includes(nameN(parts[1]).replace(/^\.\.\./, ''))) ||
        (titleN(e) === nameN(R.name) && nameN((/^Change (.+) to:$/.exec(e.instr) || [])[1] || '') === nameN(parts[0])) ||
        new RegExp('^' + nameN(R.name + ', ' + parts[0].replace(/ \(aura\)$/i, '')).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' [a-z]+ ability$').test(titleN(e)));
      if (kText < 0) { fail('armyRule', army, rowU, 'text', text, 'no such row in ' + whereR, whereR); continue; }
      // a row of several lines (an Imperative's bullet points) is that many source lines after its name
      const nRow = kName >= 0 ? String(text).split('\n').filter(l => l.trim()).length : 1;
      const rowLines = body.slice(kText, kText + nRow);
      rowLines.forEach(x => { x.used = true; });
      const rowSrc = nRow > 1 ? { n: joinNorm(rowLines.map(x => x.text)), text: rowLines.map(x => x.text).join('\n') } : body[kText];
      const tr = nRow > 1 ? normField(text) : t;
      if (!ru) prov.push({ item: army + ' / ' + rowU, field: 'text', doc: W.sec.d.label, file: W.sec.d.file, sha256: W.sec.d.sha256, where: whereR });
      if (ru) {
        checkUpdate('armyRule', army, rowU, 'text', text, ru);
        if (rowSrc.n !== tr) info.push({ army, unit: rowU, note: 'Wahapedia main text differs from the Faction Pack Rules Update the app follows', wahapedia: rowSrc.text });
      } else if (rowSrc.n !== tr) fail('armyRule', army, rowU, 'text', text, rowSrc.text + ' | ' + diffAt(tr, rowSrc.n), whereR);
      // label: name (+ Warp Charge / dice / table)
      count('armyRule');
      const rest = parts.slice(1).map(p => norm(p));
      if (kName < 0) {
        // Imperial Knights: "Deed 1–2 · We vow to lay low the tyrant…": the oath line (HTML) right before the text, its table and dice
        const m = /^(deed|quality) (\d)-(\d)$/.exec(norm(parts[0]));
        const oath = parts[1] ? nameN(parts[1]) : '';
        const hd = DOCS['wahahtml:' + fk];
        // the oath line, then (after "..." at most) the row's text
        const core = oath.replace(/^\.+/, '').replace(/\.+$/, '').trim();
        let okOath = false;
        for (let at = core ? hd.N.indexOf(core) : -1; at >= 0 && !okOath; at = hd.N.indexOf(core, at + 1))
          okOath = hd.N.slice(at + core.length, at + core.length + 6 + 40).replace(/^\.*\s*/, '').startsWith(t.slice(0, 40));
        const dice = ikDice(fk, body[kText].text.slice(0, 70));
        const probs = [];
        if (!m) probs.push('label is not "Deed|Quality N–N"');
        else {
          if (body[kText].section !== m[1]) probs.push('row is in the ' + body[kText].section + ' table');
          if (dice !== m[2] + '-' + m[3]) probs.push('the D6 column shows ' + dice);
        }
        if (!okOath) probs.push('the oath line "' + (parts[1] || '') + '" is not printed right before this text (Wahapedia HTML)');
        if (probs.length) fail('armyRule', army, rowU, 'label', label, probs.join('; '), whereR);
      } else {
        const probs = [];
        for (const r of rest) {
          if (/^warp charge/.test(r)) { if (!extra.includes(r)) probs.push('"' + r + '" vs ' + (extra[0] || 'no Warp Charge')); continue; }
          if (/^(double|triple)/.test(r)) { const dice = weDice(fk, parts[0]); if (norm(dice || '') !== r) probs.push('dice "' + r + '" vs the page\'s dice icons: ' + dice); continue; }
          if (/^(n\/a|[1-6])$/.test(r)) { const dice = ckDice(fk, parts[0]); if (dice !== r) probs.push('D6 "' + r + '" vs the page\'s dice icon: ' + dice); continue; }
          probs.push('label part "' + r + '" not checked');
        }
        if (probs.length) fail('armyRule', army, rowU, 'label', label, probs.join('; '), whereR);
      }
    }
    // the rest of the body is the rule's prose: equal to the app's prose (both ways)
    count('armyRule');
    const srcProse = body.filter(x => !x.used).map(x => x.text);
    const a = normField(prose.join('\n')), b = joinNorm(srcProse);
    const whole = upd.find(e => titleN(e) === nameN(R.name) && /^Change to:/.test(e.instr));
    const first = upd.find(e => titleN(e) === nameN(R.name) && /^Change first paragraph to:/.test(e.instr));
    if (whole) {
      checkUpdate('armyRule', army, U, 'text', prose.join('\n'), whole);
      if (a !== b) info.push({ army, unit: U, note: 'Wahapedia main text differs from the Faction Pack Rules Update the app follows', diff: diffAt(a, b) });
    } else {
      if (first) {
        const ok = checkUpdate('armyRule', army, U, 'text (first paragraph)', prose[0] || '', first);
        if (!ok && normApp(prose[0] || '') === norm(srcProse[0] || '')) {
          const f = failures[failures.length - 1]; f.source = 'matches the less authoritative Wahapedia main text, not the Faction Pack: ' + f.source;
        }
      }
      if (a !== b) fail('armyRule', army, U, 'text', prose.join('\n'), b + ' | ' + diffAt(a, b), whereR);
    }
  }
}

/* ------------------------------------------------------------------ units: texts that are not datasheet abilities, rule names */
// the app's own rule lookup (app.html ruleFor): faction aliases, army rules, the army's detachment rules, core aliases, core rules
function ruleText(a, label) {
  const f = D.factions[a.faction];
  let clean = String(label).replace(/^\[|\]$/g, '').replace(/\*$/, '').trim();
  for (const [re, key] of f.aliases || []) if (re.test(clean)) { clean = key; break; }
  const lc = clean.toLowerCase();
  const ar = f.armyRules.find(r => r.name.toLowerCase() === lc); if (ar) return { text: ar.text, src: 'army rule ' + ar.name };
  for (const d of a.detachments.map(x => f.detachments[x]).filter(Boolean)) for (const r of detRules_(d)) if (r.name.toLowerCase() === lc) return { text: r.text, src: 'detachment rule ' + r.name };
  for (const [re, key] of D.ruleAliases) if (re.test(clean)) return { text: D.rules[key], src: ((D.ruleSrc || {})[key] || 'core rule') + ' ' + key };
  if (D.rules[clean]) return { text: D.rules[clean], src: 'core rule ' + clean };
  return null;
}
for (const a of D.armies) {
  const f = D.factions[a.faction];
  const dets = a.detachments.map(x => f.detachments[x]).filter(Boolean);
  const enhs = dets.flatMap(d => (d.enhancements || []).map(e => Object.assign({ det: d.name }, e)));
  // abilities a detachment rule gives to units: "**Protean Purpose:** (Once per battle, per unit) …"
  const given = [];
  for (const d of dets) for (const l of detRules_(d).map(r => r.text || '').join('\n').split('\n')) { const m = /^\*\*([^*]+?):\*\*\s*(.*)$/.exec(l.trim()); if (m) given.push({ name: m[1], text: m[2], det: d.name }); }
  for (const u of a.units) {
    // the enhancement the unit takes is one of its army's detachments' enhancements
    if (u.enhancement) {
      count('unitText');
      if (!enhs.some(e => norm(e.name) === norm(u.enhancement))) fail('unitText', a.id, u.id, 'enhancement', u.enhancement, 'not an enhancement of ' + dets.map(d => d.name).join(' / '), '');
    }
    for (const ab of u.abilities || []) {
      const e = enhs.find(x => norm(x.name) === norm(ab.name));
      const g = given.find(x => norm(x.name) === norm(ab.name));
      const r = f.armyRules.find(x => norm(x.name) === norm(ab.name));
      const ref = e ? { text: e.text, what: 'enhancement ' + e.name + ' (' + e.det + ')' } : g ? { text: g.text, what: 'detachment rule ability ' + g.name + ' (' + g.det + ')' } : r ? { text: r.text, what: 'army rule ' + r.name } : null;
      if (!ref) continue;
      count('unitText');
      prov.push({ item: a.id + ' / ' + u.id + ' / ability:' + ab.name, field: 'text', doc: 'data.js', file: 'data.js', sha256: null, where: 'same text as the ' + ref.what + ' (whose source is recorded under that item)' });
      if (e && norm((e.upgrade ? u.upgrade : u.enhancement) || '') !== norm(e.name)) fail('unitText', a.id, u.id, 'ability:' + ab.name, ab.name, 'the unit has the ' + e.name + ' enhancement text but its enhancement is ' + (u.enhancement || '(none)'), '');
      // a "**[X]:** …" definition line of the enhancement may live in the unit's glossary rule X instead
      // (as New Recruit prints it: the enhancement text, then the rule under Rules); the rule must be
      // one of the unit's rules and its glossary text must be that line, word for word
      const defs = String(ref.text).split('\n').filter(l => { const m = /^\*\*\[([^\]]+)\]:\*\*\s*(.*)$/.exec(l.trim()); if (!m) return false;
        const rt = ruleText(a, m[1]); return (u.rules || []).some(x => norm(x) === norm(m[1])) && rt && normField(rt.text) === normField(m[2]); });
      const refBody = defs.length && normField(ab.text) !== normField(ref.text) ? String(ref.text).split('\n').filter(l => !defs.includes(l)).join('\n') : ref.text;
      if (normField(ab.text) !== normField(refBody)) fail('unitText', a.id, u.id, 'ability:' + ab.name + '.text', ab.text, 'the ' + ref.what + ' reads: ' + ref.text + ' | ' + diffAt(normField(ab.text), normField(ref.text)), '');
    }
    for (const name of u.rules || []) {
      count('unitRules');
      const r = ruleText(a, name);
      if (!r || !String(r.text || '').trim()) fail('unitRules', a.id, u.id, 'rules', name, 'no rule text: not in D.rules (or its aliases), the army rules or the army\'s detachment rules', '');
    }
    for (const w of [...(u.ranged || []), ...(u.melee || [])]) for (const k of w.kw || []) {
      count('unitRules');
      const r = ruleText(a, k);
      if (!r || !String(r.text || '').trim()) fail('unitRules', a.id, u.id, 'weapon ' + w.name + ' keyword', k, 'no rule text for this weapon keyword', '');
    }
  }
}

/* ------------------------------------------------------------------ units: the Faction Packs' datasheet updates and datasheets */
// The datasheet name an ability belongs to: its "who" (a model of an attached unit) or the unit's name.
// A who that names a choice on the unit's own datasheet ("Wrathful Presence: pick one") is not another datasheet.
const dsName = (u, ab) => (ab.who && !/: pick (?:one|up to \w+)$/.test(ab.who)) ? ab.who : u.name;
for (const a of D.armies.concat(CATALOG)) {
  const fk = a.faction;
  const upd = UPD[fk].filter(e => e.section === 'DATASHEETS');
  for (const u of a.units) for (const ab of u.abilities || []) {
    const ds = nameN(dsName(u, ab)), an = nameN(ab.name);
    for (const e of upd) {
      const t = titleN(e);
      const unitHit = nameInTitle(ds, t);
      if (!unitHit) continue;
      let hit = false, part;
      // ("<unit>, <ability> Ability / Replace with the following: ‘Tactical Leader (Once per battle round, per army): …’" (9 Dec 2026): the
      // unit has the new ability, its name, tag and words the quote's, and not the old one)
      if (/^Replace with/.test(e.instr)) {
        const m = /^['‘]?\s*([^:(]+?)(?:\s*\(([^)]*)\))?:\s*([\s\S]*?)['’]?$/.exec(String(e.newText).trim());
        if (m && nameN(m[1]) === an) { usedUpdates.add(e); if (m[2] && norm(m[2]) !== norm(ab.tag || '')) fail('packUpdate', a.id, u.id, 'ability:' + ab.name + ' (tag)', ab.tag || '', '(' + m[2] + ')', e.where); checkUpdate('packUpdate', a.id, u.id, 'ability:' + ab.name, ab.text, Object.assign({}, e, { instr: 'Change to:' }), m[3]); }
        else if (t.includes(', ' + an + ' ability') || t.includes('– ' + an + ' ability') || t.includes('- ' + an + ' ability')) fail('packUpdate', a.id, u.id, 'ability:' + ab.name, ab.text, 'GW’s Rules Updates replace this ability: ' + e.instr + ' ' + String(e.newText).slice(0, 120), e.where);
        continue;
      }
      // (GW's title can name a plural ability in the singular: "Biovores, Seed Spore Mine Ability" for Seed Spore Mines)
      if (/s$/.test(an) && t.endsWith(', ' + an.slice(0, -1) + ' ability')) hit = true;
      else if (t.includes(', ' + an + ' ability') || t.includes('– ' + an + ' ability') || t.includes('- ' + an + ' ability') || t.includes('– ' + an + ' wargear ability') || t.includes('- ' + an + ' wargear ability')) hit = true;
      else if (/damaged section$/.test(t) && /^damaged/.test(an)) hit = true;
      else if (/abilities section$/.test(t) && /^Add new ability:/.test(e.instr)) { const m = /^([^:]+):\s*([\s\S]*)$/.exec(e.newText); if (m && nameN(m[1]) === an) { hit = true; part = m[2]; } }
      // (an ability of a box GW prints as one ability with its options in bold, "**Driven by Ultimate Rage (Aura):** …" in Angron's
      // Wrathful Presence, as a catalogue row reads the page: the update's title names the option; its words are the option's)
      if (!hit && /^Change to:/.test(e.instr)) { const opts = String(ab.text || '').split(/\n(?=\*\*[^*\n]+:\*\*)/);
        for (const o of opts) { const m = /^\*\*([^*:(]+?)(?:\s*\(([^)]*)\))?:\*\*\s*([\s\S]*)$/.exec(o); if (!m) continue; const on = nameN(m[1]);
          if (t.includes(', ' + on + ' ability') || t.includes('– ' + on + ' ability') || t.includes('- ' + on + ' ability')) checkUpdate('packUpdate', a.id, u.id, 'ability:' + ab.name + ' › ' + m[1].trim(), m[3], e); } }
      if (!hit) continue;
      const I = u.id, F = 'ability:' + ab.name + (ab.who ? ' (' + ab.who + ')' : '');
      // a new text that opens with the ability's own name and tag ("Warp Rift Firepower (Once per battle, per unit): In your …"): its text
      if (part == null && /^Change to:/.test(e.instr)) { const m = /^([^:(]+?)(?:\s*\(([^)]*)\))?:\s*([\s\S]*)$/.exec(e.newText); if (m && nameN(m[1]) === an && (!m[2] || norm(m[2]) === norm(ab.tag || ''))) part = m[3]; }
      // (a new text that opens with the ability's tag alone, "(Once per turn, per unit) In the Fight phase, …": the Helbrute's Frenzy)
      if (part == null && /^Change to:/.test(e.instr) && ab.tag) { const m = /^\(([^)]*)\)\s*([\s\S]*)$/.exec(String(e.newText).trim()); if (m && norm(m[1]) === norm(ab.tag)) part = m[2]; }
      if (/^Change to:|^Add new ability:/.test(e.instr)) checkUpdate('packUpdate', a.id, I, F, ab.text, e, part);
      else if (!checkChangeValue('packUpdate', a.id, I, F, ab.text, e)) fail('packUpdate', a.id, I, F, ab.text, 'Rules Updates entry not checked mechanically: ' + e.instr, e.where);
    }
  }
}
// "<datasheets> – Faction Abilities section" (or Core Abilities) "Add 'X'.": each of those datasheets in the lists has X
// in its unit's rules list (Adeptus Mechanicus: Doctrina Imperatives on Belisarius Cawl, Cybernetica Datasmith, …)
for (const a of D.armies.concat(CATALOG)) {
  for (const e of UPD[a.faction].filter(x => x.section === 'DATASHEETS' && /abilities section$/.test(titleN(x)))) {
    // (or "Remove 'Leader', add 'Support'.": it has the one added and not the one removed)
    const rm = /^Remove ['‘]([^'’]+)['’], add ['‘]([^'’]+)['’]\.?$/i.exec(e.instr);
    const m = rm ? [null, rm[2]] : /^Add ['‘]([^'’]+)['’]\.?$/.exec(e.instr); if (!m) continue;
    const t = titleN(e);
    for (const u of a.units) {
      const names = [...new Set([u.name, ...(u.abilities || []).filter(ab => ab.who && !/: pick (?:one|up to \w+)$/.test(ab.who)).map(ab => ab.who)])];
      for (const n of names) {
        if (!new RegExp('(^|[ ,–-])' + nameN(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(,| –| -|$)').test(t)) continue;
        usedUpdates.add(e); count('packUpdate');
        prov.push({ item: a.id + ' / ' + u.id + ' / rules', field: 'rules', doc: e.d.label, file: e.d.file, sha256: e.d.sha256, where: e.where });
        if (!(u.rules || []).some(r => norm(r) === norm(m[1]))) fail('packUpdate', a.id, u.id, 'rules (' + n + ')', (u.rules || []).join(', '), 'Rules Updates: "' + e.instr + '"', e.where);
        // (the removed one: not on that datasheet, unless another part of the unit has it itself)
        if (rm && (u.partialRules || {})[rm[1]] === n) fail('packUpdate', a.id, u.id, 'rules (' + n + ')', (u.rules || []).join(', '), 'Rules Updates: "' + e.instr + '"', e.where);
      }
    }
  }
}
// "<datasheets> – Keywords Section" "Add 'X'.": each of those datasheets (a list's unit, a catalogue row) has the keyword X
// (Tyranids: "Mawloc, Raveners, Trygon – Keywords Section / Add 'VANGUARD INVADER'.")
for (const a of D.armies.concat(CATALOG)) {
  for (const e of UPD[a.faction].filter(x => x.section === 'DATASHEETS' && /keywords(?: section)?$/.test(titleN(x)))) {
    const m = /^Add ['‘]([^'’]+)['’]\.?$/i.exec(String(e.instr).trim()); if (!m) continue;
    const t = titleN(e);
    for (const u of a.units) {
      if (!nameInTitle(nameN(u.name), t)) continue;
      usedUpdates.add(e); count('packUpdate');
      if (!(u.kw || []).some(k => norm(k) === norm(m[1]) || norm(k) === norm('Faction: ' + m[1]))) fail('packUpdate', a.id, u.id, 'kw', (u.kw || []).join(', '), 'Rules Updates: "' + e.title + ': ' + e.instr + '"', e.where);
    }
  }
}
// weapon abilities the Rules Updates rewrite ("Norn Assimilator, [HARPOONED] Weapon Ability") are core-rule entries in the app
for (const fk of FACTIONS) for (const e of UPD[fk]) {
  const m = /\[([^\]]+)\] weapon ability$/.exec(titleN(e));
  if (!m || e.section !== 'DATASHEETS') continue;
  const key = Object.keys(D.rules).find(k => norm(k) === m[1]);
  if (!key) continue;
  const t = /^([^:]+):\s*([\s\S]*)$/.exec(e.newText);
  checkUpdate('packUpdate', 'core', 'rule:' + key, 'text', D.rules[key], e, t && norm(t[1]) === m[1] ? t[2] : undefined);
}
// Datasheets the Faction Pack prints in full (pages whose first line is the datasheet name): each ability text of
// that unit must be in those pages word for word ("Name: text", or the DAMAGED / INVULNERABLE SAVE boxes); a catalogue row too
for (const a of D.armies.concat(CATALOG)) {
  const d = DOCS['pack:' + a.faction]; if (!d) continue;
  const all = packContents(d), toc = all.filter(e => e.group === 'Datasheets' || e.group === 'Imperial Armour Datasheets'), index = all.find(e => e.index);
  // (a contents heading that names no datasheet under it, "Imperial Armour Datasheets 7" (the Grey Knights pack, its Thunderhawk Gunship):
  // its datasheets are found by the page their name opens, as an index's)
  // (each a page range: from its page to the next heading's; a page outside them, Legends Datasheets or Rules Updates, is none of them)
  const tops = all.filter(x => x.group === 'top').sort((x, y) => x.page - y.page), rangeOf = h => { const nx = tops.find(x => x.page > h.page); return [h.page - 1, nx ? nx.page - 1 : d.pages.length]; };
  const inR = (h, pi) => { const [r0, r1] = rangeOf(h); return pi >= r0 && pi < r1; };
  const heads = all.filter(x => x.group === 'top' && /^(?:Datasheets|Imperial Armour Datasheets)$/.test(x.name) && !all.some(y => y.group === x.name));
  const dsHeads = all.filter(x => x.group === 'top' && (/^(?:Datasheets|Imperial Armour Datasheets)$/.test(x.name) || x.index));
  for (const u of a.units) {
    const p0 = d.pages.findIndex((p, pi) => pi > 0 && squash(p.lines.find(l => l.trim()) || '') === squash(u.name));
    const e = toc.find(x => norm(x.name) === norm(u.name)) || index || (p0 >= 0 ? heads.find(h => inR(h, p0)) : null);
    // (a datasheet the pack prints under a datasheets heading that no contents entry leads to: said, never skipped in silence)
    if (!e) { if (p0 >= 0 && dsHeads.some(h => inR(h, p0))) fail('packDatasheet', a.id, u.id, 'datasheet', u.name, 'the Faction Pack prints this datasheet (PDF p' + (p0 + 1) + ') but its contents lead to it under no heading texts.js reads: not checked', d.label); continue; }
    if (p0 < 0) continue;
    const [s0, s1] = pageRange(d, p0, p0 + 1);
    const wh = d.label + ' PDF p' + (p0 + 1) + '-' + (p0 + 2) + ' (' + u.name + ' datasheet)';
    // (the datasheet's KEYWORDS line, its CORE line and the Aura / Psychic tags GW prints in an ability's name: the row has them; a
    // datasheet whose keywords GW prints per model, "KEYWORDS – ALL MODELS: …", is checked by its abilities only)
    { const L = [].concat(...d.pages.slice(p0, p0 + 2).map(pg => pg.lines)), seg = x => x.trim().split(/\s{4,}/)[0].trim();
      // (a catalogue row: a list's unit carries its list's choices, a Warlord, an allegiance, its attached unit's keywords)
      const ki = a.id === 'catalog' ? L.findIndex(l => /^\s*KEYWORDS:/.test(l)) : -1;
      if (ki >= 0) {
        let kt = seg(L[ki].replace(/^\s*KEYWORDS:\s*/, '').replace(/FACTION KEYWORDS:.*$/, ''));
        for (let j = ki + 1; /,$/.test(kt) && j < L.length; j++) kt += ' ' + seg(L[j]);
        // (a model's own keywords after a bar, "Masters of the Maelstrom | GARLON SOULEATER: Psyker": the row has them, kwOnly naming the model)
        const [kt0, ...own] = kt.replace(/,$/, '').split(/\s*\|\s*/), ownKw = [];
        for (const o of own) { const m = /^(.+?):\s*(.+)$/.exec(o); if (!m) { ownKw.push('?' + o); continue; }
          for (const k of m[2].split(/\s*,\s*/).filter(Boolean)) { ownKw.push(norm(k)); const who = Object.entries(u.kwOnly || ((D.datasheets || {})[u.id] || {}).kwOnly || {}).find(([x]) => norm(x) === norm(k));
            count('packDatasheet');
            if (!who || !norm(who[1]).split(' and ').includes(norm(m[1]))) fail('packDatasheet', a.id, u.id, 'kwOnly', JSON.stringify(u.kwOnly || ((D.datasheets || {})[u.id] || {}).kwOnly || {}), 'KEYWORDS: ' + m[1] + ': ' + k + ' (that model only)', wh); } }
        const gwKw = [...new Set(kt0.split(/\s*,\s*/).map(x => norm(x)).filter(Boolean).concat(ownKw))].sort(), appKw = (u.kw || []).filter(k => !/^Faction: /.test(k)).map(x => norm(x)).sort();
        count('packDatasheet');
        if (gwKw.join('|') !== appKw.join('|')) fail('packDatasheet', a.id, u.id, 'kw', (u.kw || []).join(', '), 'KEYWORDS: ' + kt, wh);
      }
      const ci = a.id === 'catalog' ? L.findIndex(l => /\bCORE: /.test(l)) : -1;
      if (ci >= 0) {
        const gwCore = L[ci].replace(/^.*\bCORE: /, '').trim().split(/\s*,\s*/).map(x => norm(x)).filter(Boolean), appR = new Set((u.rules || []).map(x => norm(x)));
        count('packDatasheet');
        const miss = gwCore.filter(x => !appR.has(x));
        if (miss.length) fail('packDatasheet', a.id, u.id, 'rules', (u.rules || []).join(', '), 'CORE: ' + L[ci].replace(/^.*\bCORE: /, '').trim() + ' (the row lacks ' + miss.join(', ') + ')', wh);
      }
      const page = norm(L.join(' ').replace(/\s+/g, ' '));
      for (const ab of a.id === 'catalog' ? u.abilities || [] : []) {
        if (ab.who && norm(ab.who) !== norm(u.name)) continue;
        const esc = norm(ab.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), m = new RegExp('(?:^|[^a-z’\'])' + esc + '\\s*(\\(([^)]*)\\))?:').exec(page);
        if (!m) continue;
        for (const tg of ['aura', 'psychic']) { const gw = new RegExp('\\b' + tg + '\\b').test(m[2] || ''), app = new RegExp('\\b' + tg + '\\b').test(norm(ab.tag || ''));
          count('packDatasheet');
          if (gw !== app) fail('packDatasheet', a.id, u.id, 'ability:' + ab.name + ' (tag)', ab.tag || '', 'GW prints "' + (m[0].replace(/^[^a-z]/, '')) + '"', wh); } } }
    for (const ab of u.abilities || []) {
      if (ab.who && norm(ab.who) !== norm(u.name)) continue;
      if (enhNames(a).has(norm(ab.name))) continue;
      // (a row a rule of the list gives the unit, Knights of Legend's Feel No Pain 6+: not the datasheet's; its words are the rule's or the
      // core rule's, checked with them)
      if (a.id !== 'catalog' && (() => { const F = (D.factions || {})[a.faction]; return F && require(path.join(__dirname, '..', 'builder.js')).ruleOfRow(F, (a.detachments || []).map(k => (F.detachments || {})[k]), ab, D); })()) continue;
      if (/^invulnerable save/.test(norm(ab.name))) continue;   // a box ("INVULNERABLE SAVE* 5+ * Against ranged attacks only"), not text
      // (LEADER, and SUPPORT (Core Rules 25.04): GW prints "This model can be attached to the following unit(s):" and a "■ Name" line per unit; the app writes them in one
      // line, "…: BLOODLETTERS, FLAMERS": the same units, compared as a list)
      const lm = /^(leader|support)$/.test(norm(ab.name)) && /attached to the following units?:\s*([\s\S]+)$/i.exec(String(ab.text).replace(/\*\*/g, ''));
      if (lm) {
        count('packDatasheet');
        const want = lm[1].split(/\s*,\s*|\n/).map(x => norm(x.replace(/^[-■]\s*/, ''))).filter(Boolean).sort();
        const got = []; for (const pg of d.pages.slice(p0, p0 + 2)) { const L = pg.lines; for (let i = 0; i < L.length; i++) if (/can be attached to the following units?:/i.test(L[i])) {
          // (pdftotext -raw: the box's lines in order; the names may start on the sentence's own line, "…the following units: Chosen,",
          // Huron Blackheart, and end at the box's end: a line ending in a full stop, or the next heading, KEYWORDS or a page's title in
          // capitals, "HYPERADAPTED RAVENERS")
          const first = L[i].replace(/^.*following units?:/i, '').trim(), stopL = x => !x.trim() || /^(FACTION )?KEYWORDS\b|^WARGEAR OPTIONS\b/.test(x.trim()) || isCaps(x.trim());
          // (a "■ Name" line per unit)
          if (!first && /^■/.test((L[i + 1] || '').trim())) for (let j = i + 1; j < L.length && /^■/.test(L[j].trim()); j++) got.push(norm(L[j].trim().replace(/^■\s*/, '')));
          // (or a sentence of names, "Hormagaunts, Termagants, Tyranid Warriors / with Melee Bio-weapons, …." over its lines)
          else { const ls = [first];
            for (let j = i + 1; j < L.length && !/\.$/.test(ls[ls.length - 1]) && !stopL(L[j]); j++) ls.push(L[j].trim());
            got.push(...ls.filter(Boolean).join(' ').replace(/\.$/, '').split(/\s*,\s*/).map(x => norm(x)).filter(Boolean)); } } }
        prov.push({ item: a.id + ' / ' + u.id + ' / ability:' + ab.name, field: 'text', doc: d.label, file: d.file, sha256: d.sha256, where: wh });
        if (got.sort().join('|') !== want.join('|')) fail('packDatasheet', a.id, u.id, 'ability:' + ab.name, ab.text, ab.name.toUpperCase() + ': ' + (got.join(', ') || '(no unit list found)'), wh);
        continue;
      }
      count('packDatasheet');
      const n = normField(ab.text);
      const hits = findAll(d, n, s0, s1);
      prov.push({ item: a.id + ' / ' + u.id + ' / ability:' + ab.name, field: 'text', doc: d.label, file: d.file, sha256: d.sha256, where: wh });
      if (!hits.length) {
        const nm = norm(ab.name);
        const alt = /^damaged/.test(nm) || /^invulnerable/.test(nm);
        fail('packDatasheet', a.id, u.id, 'ability:' + ab.name, ab.text, (alt ? '(box) ' : '') + nearest(n, [d.id]).text, wh);
      } else if (!/^(damaged|invulnerable)/.test(norm(ab.name)) && !findAll(d, norm(ab.name) + ': ' + n, s0, s1).length && !findAll(d, norm(ab.name) + ' ' + n, s0, s1).length &&
                 !(ab.tag && findAll(d, norm(ab.name + ' (' + ab.tag + '):') + ' ' + n, s0, s1).length))
        fail('packDatasheet', a.id, u.id, 'ability:' + ab.name + ' (name)', ab.name, 'the text is on the datasheet, but not under this name', wh);
    }
  }
}
function enhNames(a) { const f = D.factions[a.faction]; return new Set(a.detachments.flatMap(x => (f.detachments[x] && f.detachments[x].enhancements || []).map(e => norm(e.name)))); }

/* ------------------------------------------------------------------ Rules Updates that concern the lists but matched no app text */
for (const fk of FACTIONS) {
  const army = armyIdsOf(fk);
  const dets = checkedDetachments(fk).map(id => D.factions[fk].detachments[id]).filter(Boolean).map(d => norm(d.name + ' detachment'));
  const names = new Set(); for (const a of armiesPlus(fk)) for (const u of a.units) { names.add(nameN(u.name)); for (const ab of u.abilities || []) if (ab.who) names.add(nameN(ab.who)); }
  for (const e of UPD[fk]) {
    if (usedUpdates.has(e)) continue;
    const t = titleN(e);
    let concerns = e.section === 'ARMY RULES' || dets.includes(norm(e.section || ''));
    if (e.section === 'DATASHEETS') for (const n of names) if (nameInTitle(n, t) && /ability$|abilities section$|damaged section$/.test(t)) concerns = true;
    // a wargear ability is on a unit only with that wargear: its update concerns the list only when a unit has the ability
    // (Jakhals without an Icon of Khorne)
    const wg = / - (.+) wargear ability$/.exec(t);
    if (concerns && wg && !armiesPlus(fk).some(a => a.units.some(u => (u.abilities || []).some(ab => nameN(ab.name) === wg[1])))) concerns = false;
    if (!concerns) continue;
    // a datasheet update for an ability the list's unit does not have (another datasheet of the same name) is fine only if no unit has that ability
    count('packUpdate');
    fail('packUpdate', army, 'rulesUpdate', e.section + ' / ' + e.title, '', 'this Rules Update concerns the list but no app text was matched to it: ' + e.instr + ' ' + e.newText.slice(0, 200), e.where);
  }
}
// Wahapedia rule body (with an optional table) vs the app's text + table: line by line, both ways
function compareWahaBody(appText, appTable, body, ruleName) {
  const src = body.map(l => ({ n: norm(l.text.replace(/^-\s+/, '')), raw: l.text, used: false }));
  const probs = [];
  let pos = -1;
  for (const line of String(appText || '').split('\n')) {
    const n = normApp(line); if (!n) continue;
    const k = src.findIndex(x => !x.used && x.n === n);
    if (k < 0) { probs.push({ app: line, msg: 'not a line of the source' + nearLine(n, src) }); continue; }
    if (k < pos) probs.push({ app: line, msg: 'out of order' });
    src[k].used = true; pos = k;
  }
  for (const [label, text] of appTable || []) {
    const name = nameN(label.split(' · ')[0]), t = normApp(text);
    const kn = src.findIndex(x => !x.used && nameN(x.n) === name), kt = src.findIndex(x => !x.used && x.n === t);
    if (kn >= 0 && kt >= 0) { src[kn].used = src[kt].used = true; continue; }
    const glued = (name + t).replace(/\s/g, '');
    const kg = src.findIndex(x => !x.used && x.n.replace(/\s/g, '') === glued);
    if (kg >= 0) { src[kg].used = true; continue; }
    probs.push({ app: label + ' | ' + text, msg: 'table row not in the source' + (kn < 0 ? ' (no row "' + name + '")' : '') + (kt < 0 ? ' (text differs' + nearLine(t, src) + ')' : '') });
  }
  for (const x of src) if (!x.used && !/^d6 ?result$/.test(x.n) && nameN(x.n) !== nameN(ruleName)) probs.push({ src: x.raw, msg: 'source line missing from the app' });
  return probs;
}
function nearLine(n, src) {
  let best = null, bl = 0;
  for (const x of src) { let i = 0; while (i < n.length && n[i] === x.n[i]) i++; if (i > bl) { bl = i; best = x; } }
  return best && bl > 10 ? '; closest source line differs at "…' + n.slice(Math.max(0, bl - 25), bl) + '[' + n.slice(bl, bl + 30) + '…]" vs "[' + best.n.slice(bl, bl + 30) + '…]"' : '';
}
/* ------------------------------------------------------------------ quotes in the app's notes */
// A note (on an army or detachment rule, a stratagem or an ability) is the app's own sentence, a judgement signed off in
// verify/helpers.js; the words it puts in quotation marks (“…”) are rules text. Each quote is found word for word in GW's
// documents or Wahapedia, a piece at a time where it leaves words out ("…"), or in the text of the item the note is on
// (its rule or stratagem, the unit's abilities), which the other checks verify.
const ALL_DOCS = GW_ALL.concat(WAHA_CORE, Object.keys(DOCS).filter(k => !GW_ALL.includes(k) && !WAHA_CORE.includes(k) && !k.startsWith('wahafaq:') && !k.startsWith('wahaerrata:') && !k.startsWith('gwlog:')));   // GW's first
// (and, for a note on a unit's ability, the unit's Wahapedia datasheets: a Designer's Note GW prints under an ability, verify/.cache/waha/ds)
// (a page is "<faction>_<Datasheet>.html" as verify/fetch.sh names it from sources/waha-datasheets.txt: the list's faction first, then
// its Wahapedia id in sources/factions.json, then any other, an ally's)
const WAHA_ID = (() => { try { return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(VERIFY, 'sources', 'factions.json'), 'utf8'))).filter(([k, v]) => k[0] !== '_' && v && v.waha).map(([k, v]) => [k, v.waha])); } catch (e) { return {}; } })();
const dsDocIds = (faction, names) => {
  const dir = path.join(CACHE, 'waha', 'ds'), key = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const want = new Set(names.filter(Boolean).map(key)), out = [], pre = [faction, WAHA_ID[faction]].filter(Boolean);
  const files = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => f.endsWith('.html') && f.includes('_') && want.has(key(f.slice(f.indexOf('_') + 1, -5))));
  const rank = f => { const i = pre.indexOf(f.slice(0, f.indexOf('_'))); return i < 0 ? pre.length : i; };
  // (per name: the list's faction's and its Wahapedia id's pages when there are any, else another faction's, an ally's: a Chaos
  // Spawn or Daemon Prince of another faction is not this unit's datasheet)
  const byName = new Map(); for (const f of files) { const k = key(f.slice(f.indexOf('_') + 1, -5)); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(f); }
  for (const f of [...byName.values()].flatMap(grp => { const own = grp.filter(x => rank(x) < pre.length); return (own.length ? own : grp).sort((a, b) => rank(a) - rank(b)); })) {
    const id = 'wahads:' + f.slice(0, -5);
    if (!DOCS[id]) loadWahaHtml(id, path.join(dir, f), 'Wahapedia datasheet ' + f.slice(f.indexOf('_') + 1, -5));
    out.push(id);
  }
  return out;
};
// A note is GW's words alone, each quoted under a fixed source label: "{label}: “…” “…”", one or more such segments, nothing else
// (noteForm; no app prose, no number of the app's). The label is one of NOTE_LABELS, which says which documents its quotes are in:
// gw (GW's Core Rules, Universal Rules Updates, Faction Packs) or waha (Wahapedia: its core rules, faction pages, datasheet pages); each
// quote is found word for word there (noteQuote), a piece at a time where it leaves words out ("…").
const NOTE_LABELS = {
  'Wahapedia FAQ': 'waha', 'Wahapedia errata': 'waha', 'Wahapedia core rules, 25.04 Fill Your Army Roster': 'waha',
  'Designer’s Note (Wahapedia’s datasheet, under the codex wording)': 'waha',
  'FAQ (Faction Pack 1.2)': 'gw', 'Faction Pack datasheets': 'gw', 'FAQ (Faction Pack 1.3)': 'gw', 'FAQ (Faction Pack 1.4)': 'gw', 'FAQ (Faction Pack 1.5)': 'gw', 'Faction Pack FAQ': 'gw',
  'Designer’s Note (Faction Pack 1.2, Pink Horrors datasheet)': 'gw', 'Designer’s Note (Faction Pack 1.3, Pink Horrors datasheet)': 'gw',
  'FAQ (GW’s rules site, Adeptus Custodes v1.7)': 'gw',
  // (a Faction Pack datasheet's words the app follows literally where another source names a thing otherwise: the Cerastus Knight Lancer's
  // Shock Charge, “the Tank Shock Stratagem”, with GW's rules site's update log and Wahapedia's datasheet words quoted, 22 Dec 2026)
  'GW’s rules site, update log': 'gwlog', 'Wahapedia’s datasheet': 'waha'
};
// (and what the label says of its document, held to where its first quote is found (noteLabel): "Faction Pack 1.3" the pack's VERSION line;
// "Pink Horrors datasheet" the quote on that datasheet: on its two pages, the page whose first line is its name and the next, as the
// packDatasheet check reads a datasheet (a Wahapedia datasheet page: the page of that name); "FAQ" a question ("Q:") right before the quote; "errata" and "Designer's Note" those words right before it;
// a Wahapedia FAQ or errata in that page's FAQ / errata)
function labelGaps(label, r, n, docs) {
  const d = typeof r.d === 'string' ? DOCS[r.d] : r.d, N = d ? d.N : '', before = n => N.slice(Math.max(0, r.off - n), r.off), out = [];
  const v = /Faction Pack (\d+\.\d+)/.exec(label);
  if (v) { const m = /\bversion (\d+\.\d+)/.exec(N); if (!m || m[1] !== v[1]) out.push('the document is ' + (m ? 'version ' + m[1] : 'no versioned Faction Pack') + ', not ' + v[0]); }
  // ("X datasheet" anywhere in the label, at its start or after "(" or ",": "(Faction Pack 1.2, Pink Horrors datasheet)" and "Faction Pack
  // 1.2, Pink Horrors datasheet" alike; not a possessive, "Wahapedia’s datasheet", nor "datasheets")
  const ds = /(?:^|[(,]\s*)([A-Z][A-Za-z’' -]*?[A-Za-z])(?<![’']s) datasheet\b/.exec(label);
  if (ds && d) {
    const name = squash(ds[1]), pg = [];
    if (d.kind === 'wahahtml' && /^wahads:/.test(d.id)) { if (squash(d.label.replace(/^Wahapedia datasheet /, '')) === name) pg.push(...d.pages.keys()); }
    else { const p0 = d.pages.findIndex((p, i) => i > 0 && squash(p.lines.find(l => l.trim()) || '') === name); if (p0 >= 0) pg.push(p0, Math.min(p0 + 1, d.pages.length - 1)); }
    if (!pg.length) out.push('the document has no ' + ds[1] + ' datasheet');
    else { const [s0, s1] = pageRange(d, pg[0], pg[pg.length - 1]);
      if (!findAll(d, n || "", s0, s1).length) out.push('its first quote is not on the ' + ds[1] + ' datasheet (' + d.label + ' p' + (pg[0] + 1) + (pg.length > 1 ? '-' + (pg[pg.length - 1] + 1) : '') + ')'); }
  }
  // (a FAQ of GW's rules site: the faction's rules updates page, its question under the "FAQs" heading of that version (12 Dec 2026, the
  // owner: the Custodes site v1.7 FAQs quoted as notes on their rows); the site prints no "Q:")
  const sv = /^FAQ \(GW’s rules site, (.+) v(\d+\.\d+)\)$/.exec(label);
  if (sv) { const pre = N.slice(0, r.off), vs = [...pre.matchAll(/\bv(\d+\.\d+) - /g)], last = vs[vs.length - 1];
    if (!d || d.id !== 'gwsite:' + sv[1].toLowerCase().replace(/\s+/g, '-') + '-updates') out.push('its first quote is not on GW’s rules site ' + sv[1] + ' rules updates page');
    else if (!last || last[1] !== sv[2]) out.push('its first quote is not under version ' + sv[2] + ' (' + (last ? 'v' + last[1] : 'no version') + ')');
    else if (!/\bfaqs\b/.test(pre.slice(last.index))) out.push('its first quote is not under the "FAQs" heading of v' + sv[2]); }
  else if (/\bFAQ\b/.test(label) && !/\bq:\s*$/.test(before(40).trim() + ' ') && !/\bq:\s*\S*$/.test(before(12))) out.push('its first quote is no FAQ question ("Q:" before it)');
  if (/\berrata\b/.test(label) && !/errata/.test(before(250))) out.push('no "errata" right before its first quote');
  // ("GW’s rules site, update log": its quote on that saved page, verify/.cache/gw-site/update-log.txt)
  if (label === 'GW’s rules site, update log' && (!d || d.id !== 'gwlog:update-log')) out.push('its first quote is not on GW’s rules site update log');
  if (/^Wahapedia (?:FAQ|errata)$/.test(label) && !locate(n || '', faqDocs((docs || []).map(k => k.replace(/^waha:/, 'wahahtml:')))))
    out.push('its first quote is in no FAQ / errata of the Wahapedia pages it may come from');
  if (/Designer’s Note/.test(label) && !/designer'?s note/.test(before(400).replace(/[’]/g, "'"))) out.push('no "Designer\'s Note" right before its first quote');
  return out;
}
const LABELS_LONG = Object.keys(NOTE_LABELS).sort((a, b) => b.length - a.length);
// a note's segments: [{ label, kind, qs }], or { bad: where its words leave the form }
function noteSegments(note) {
  const out = []; let t = String(note || '');
  while (t.length) {
    const L = LABELS_LONG.find(l => t.startsWith(l + ': '));
    if (!L) return { bad: t.slice(0, 90) };
    t = t.slice(L.length + 2);
    const qs = []; let m;
    while ((m = /^“([^”]+)”/.exec(t))) { qs.push(m[1]); t = t.slice(m[0].length); if (t.startsWith(' ')) t = t.slice(1); else break; }
    if (!qs.length) return { bad: L + ': ' + t.slice(0, 80) };
    out.push({ label: L, kind: NOTE_LABELS[L], qs });
    // (segments may be set apart with " · ")
    if (t.startsWith('· ')) t = t.slice(2);
  }
  return out.length ? { segs: out } : { bad: '(empty)' };
}
const WAHA_DOCS = () => ALL_DOCS.filter(k => !GW_ALL.includes(k));
function checkQuotes(army, unit, note, own, extra) {
  count('noteForm');
  const S = noteSegments(note);
  if (S.bad) { fail('noteForm', army, unit, 'note', String(note).slice(0, 120), 'not GW’s words under a fixed source label (' + LABELS_LONG.join(' | ') + '): “' + S.bad + '”', ''); return; }
  for (const seg of S.segs) for (const q of seg.qs) {
    for (const piece of q.split(/…|\.\.\./)) {
      const n = norm(stripMarkup(piece)).replace(/^[\s.,;:]+|[\s,;:]+$/g, '');
      if (!/[a-z0-9]/.test(n)) continue;
      count('noteQuote');
      const docs = seg.kind === 'gw' ? GW_ALL : seg.kind === 'gwlog' ? ['gwlog:update-log'] : WAHA_DOCS().concat(extra || []);
      const r = locate(n, docs);
      if (r) { provRow(army + ' / ' + unit, 'note', r.d, r.off, { text: piece.trim().slice(0, 80) });
        if (q === seg.qs[0] && piece === q.split(/…|\.\.\./)[0]) { count('noteLabel'); for (const g of labelGaps(seg.label, r, n, docs)) fail('noteLabel', army, unit, 'note', seg.label, g + ' (' + ((typeof r.d === 'string' ? DOCS[r.d] : r.d) || {}).label + ')', ''); }
        continue; }
      fail('noteQuote', army, unit, 'note', '“' + q.slice(0, 80) + '”', 'quoted words under “' + seg.label + '” not in ' + (seg.kind === 'gw' ? 'GW’s documents' : seg.kind === 'gwlog' ? 'GW’s rules site update log' : 'Wahapedia') + ': "' + piece.trim() + '"' + (nearest(n, docs).text ? ' | ' + nearest(n, docs).text : ''), '');
    }
  }
}
const stratOwn = s => [s.when, s.target, s.effect, s.restrictions].filter(Boolean);
for (const s of D.coreStratagems) if (s.note) checkQuotes('core', 'coreStratagem:' + s.id, s.note, stratOwn(s));
for (const fk of FACTIONS) {
  const F = D.factions[fk];
  for (const r of F.armyRules) if (r.note) checkQuotes(fk, 'armyRule:' + r.name, r.note, [r.text].concat((r.table || []).map(t => t[1])));
  for (const [dk, d] of Object.entries(F.detachments || {})) {
    for (const r of detRules_(d)) if (r.note) checkQuotes(fk, 'detachment:' + dk + '/rule' + (r === d.rule ? '' : ':' + r.name), r.note, [r.text]);
    for (const s of d.stratagems || []) if (s.note) checkQuotes(fk, 'detachment:' + dk + '/stratagem:' + s.id, s.note, stratOwn(s));
  }
}
// refQuote: a reference sheet's quote (ARMIES.units ref: { by, rule, quote } or { strat, rule, quote }) is GW's words of the rule it names,
// verbatim: the ability of that name of the unit by names (by its id), or the stratagem of that id (its EFFECT); by, rule and strat must
// name what the list has
for (const a of D.armies) for (const u of (a.units || []).concat(a.refs || [])) if (u.ref) {
  count('refQuote');
  const r = u.ref, by = r.by ? a.units.find(x => x.id === r.by) : null;
  const allSt = D.coreStratagems.concat(a.detachments.flatMap(id => ((D.factions[a.faction].detachments || {})[id] || {}).stratagems || []));
  const st = r.strat ? allSt.find(x => x.id === r.strat) : null;
  const src = by ? (by.abilities || []).find(x => x.name === r.rule) : st && st.name === r.rule ? st : null;
  if (r.by && !by) { fail('refQuote', a.id, u.id, 'ref.by', r.by, 'no unit of the list has this id', ''); continue; }
  if (r.strat && !st) { fail('refQuote', a.id, u.id, 'ref.strat', r.strat, 'no stratagem of the list has this id', ''); continue; }
  if (!src) { fail('refQuote', a.id, u.id, 'ref.rule', r.rule, (by ? by.name + ' has no ability' : 'its stratagem is not') + ' of this name', ''); continue; }
  const text = src.effect !== undefined ? src.effect : src.text;
  if (!normField(text).includes(normField(r.quote))) fail('refQuote', a.id, u.id, 'ref.quote', r.quote, 'not GW\'s words of ' + r.rule + ' (' + (by ? by.name : 'stratagem') + '), verbatim', '');
}
// (a list's unit's own note, ARMIES.units note: none today)
for (const a of D.armies) for (const u of a.units) if (u.note) checkQuotes(a.id, u.id, u.note, [], dsDocIds(a.faction, [u.name]));
// (a DATASHEETS row no list has, a faction catalogue's: its notes' form and quotes too, against its faction's datasheet pages)
for (const [sid, S0] of Object.entries(D.datasheets || {})) for (const ab of S0.abilities || []) if (ab.note && !D.armies.some(a => a.units.some(u => [].concat(u.ds || []).includes(sid))))
  checkQuotes('catalog', sid + ' / ability:' + ab.name, ab.note, [], dsDocIds(S0.faction, [S0.name]));
for (const a of D.armies) for (const u of a.units) for (const ab of u.abilities || []) if (ab.note) {
  const f = D.factions[a.faction], dets = a.detachments.map(x => f.detachments[x]).filter(Boolean);
  // the unit's abilities, and the rules of its list (Enraged Behemoths' words in a note on Singular Purpose)
  const own = (u.abilities || []).map(x => x.text).concat(f.armyRules.map(r => r.text), dets.flatMap(d => detRules_(d).map(r => r.text)));
  // (a reference sheet's: also the sheet it is from and the unit whose rule adds it, the Pink Horrors' Designer's Note on the Brimstone Horrors)
  const by = u.ref && a.units.find(x => x.id === u.ref.by), names = x => [x.name, x.leads].concat((x.also || []).map(c => c.name));
  checkQuotes(a.id, u.id + ' / ability:' + ab.name, ab.note, own, dsDocIds(a.faction, names(u).concat(u.ref ? [u.ref.of] : [], by ? names(by) : [])));
}

/* ------------------------------------------------------------------ the rule tables' own columns, by mechanical checks */
// alias      RULE_ALIASES / FACTIONS.aliases [pattern, rule]: the rule it opens exists (RULES, or the faction's army or detachment rule); a pattern
//            that reads the rule's own name ("Feel No Pain" for /^feel no pain/i, its value aside) is mechanical, any other is a player's word
//            for it, reviewed (verify/helpers.js rule-alias)
// allies     FACTIONS.allies { New Recruit's ally name: rule }: the rule exists, and for every unit of the faction's lists in that role ("Allies: X")
//            the rule's words name one of its keywords in bold (its Faction keyword, AGENTS OF THE IMPERIUM; KILL TEAM); an entry no unit uses fails
// coreTwin   an army rule's core ability of the same name: a RULES entry whose name is the army rule's, case aside
// ruleSrc    a RULES entry's source label (RULE_SRC) is verify/derive.js ruleSrcOf's template, below
// tableAt    where a rule's table is in its words: the number of its text lines Wahapedia's faction page prints before the table's first row
//            (none: after them all), for every army or detachment rule with a table the page prints
// ruleSrc   RULE_SRC, where a RULES entry that is no core rule comes from: verify/derive.js ruleSrcOf's template over its place in the tables
{ const Dv = require('./derive'); for (const [k, v] of Object.entries(D.ruleSrc || {})) { count('ruleSrc'); const w = Dv.ruleSrcOf(D, k);
  if (!w) fail('ruleSrc', 'core', 'ruleSrc:' + k, 'source', v, 'no ally\'s rule, weapon keyword or term in bold of the tables is this entry: no label', '');
  else if (v !== w) fail('ruleSrc', 'core', 'ruleSrc:' + k, 'source', v, 'its place in the tables gives “' + w + '”', ''); } }
// coreLabel  a RULES entry with no RULE_SRC is shown as a "Core rule" (its popup's head, the rules search, a unit's Rules row): it must be one,
//            its name in rules/core-rules.md as a heading's own name (after its number and before its section number: "### Armies 01.01",
//            "### 1. Hit Roll 05.01"; or one of the names of an "X and Y" heading), an ability's head ("HOVER24.17"), [NAME], **Name** (its
//            -s or -ed form: **battle-shocked**; not a fragment before a slash, "**hit**/**wound rolls**"), or a
//            keyword ability's own line in capitals ("to have the MOBILE keyword"); any other names its source in RULE_SRC (the review of 19 Dec
//            2026, rl-1219-2|harpooned-source: Harpooned, a Tyranids Faction Pack weapon ability, was headed CORE RULE). A word of a longer
//            heading ("Fire" of "Plunging Fire", "Fight" of "Fight Phase") or a keyword in capitals on any other line ("INFANTRY/BEASTS/SWARM",
//            "the PSYKER keyword") is no core rule (calc-1219-3|corelabel-loose): fixed cases Fire, Fight, Swarm and Psyker must fail
{ const CR = fs.readFileSync(path.join(ROOT, 'rules/core-rules.md'), 'utf8').split('\n'), rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // (a heading's own names: its text without the leading "1. " and the trailing section number, and each side of an " and ")
  const heads = CR.filter(l => /^#+ /.test(l)).map(l => l.replace(/^#+\s+/, '').replace(/^\d+\.\s+/, '').replace(/\s+\d+(\.\d+)*\s*$/, '').trim().toLowerCase());
  const headNames = new Set(heads.flatMap(h => [h].concat(h.split(/\s+and\s+/))));
  const inCore = k => { const e = rx(k), re = new RegExp('^' + e + '\\s*\\d+\\.\\d+|\\[' + e + '\\]|\\*\\*' + e + '(s|ed)?\\*\\*(?!\\/)', 'i'), up = new RegExp('\\bto have the ' + rx(k.toUpperCase()) + ' keyword\\b');
    return headNames.has(k.toLowerCase()) || CR.some(l => re.test(l) || up.test(l)); };
  for (const [k, ok] of [['Fire', false], ['Fight', false], ['Hit', false], ['Swarm', false], ['Psyker', false], ['Harpooned', false], ['Synapse', false], ['Shadow in the Warp', false], ['Mobile', true], ['Plunging Fire', true], ['Hit Roll', true], ['Precision', true]]) {
    count('coreLabel'); if (inCore(k) !== ok) fail('fixture', 'texts.js', 'coreLabel fixture', 'rule', k, ok ? 'a fixed case that should pass fails' : 'a fixed case that should fail passes', ''); }
  for (const k of Object.keys(D.rules || {})) { count('coreLabel'); if (!(D.ruleSrc || {})[k] && !inCore(k)) fail('coreLabel', 'core', 'rule:' + k, 'source', 'Core rule', 'shown as a Core rule, but rules/core-rules.md has no ' + k + ': name its source in RULE_SRC (verify/derive.js ruleSrcOf)', ''); } }
const ruleIn = (F, name) => (F.armyRules || []).concat(Object.values(F.detachments || {}).flatMap(detRules_)).find(r => r && r.name === name);
for (const [re, k] of D.ruleAliases || []) { count('alias'); if (!D.rules[k]) fail('alias', 'core', String(re), 'rule', k, 'no RULES entry of this name', ''); else if (re.test(k)) count('aliasName'); }
for (const fk of FACTIONS) for (const [re, k] of D.factions[fk].aliases || []) { count('alias'); if (!D.rules[k] && !ruleIn(D.factions[fk], k)) fail('alias', fk, String(re), 'rule', k, 'no rule of this name', ''); else if (re.test(k)) count('aliasName'); }
for (const fk of FACTIONS) for (const [ally, k] of Object.entries(D.factions[fk].allies || {})) {
  count('allies');
  const r = ruleIn(D.factions[fk], k), text = r ? [r.text].concat((r.table || []).map(t => t.join(' '))).join('\n') : D.rules[k];
  if (!text) { fail('allies', fk, 'allies:' + ally, 'rule', k, 'no rule of this name', ''); continue; }
  const bold = [...String(text).matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1].trim().toUpperCase());
  const us = D.armies.filter(a => a.faction === fk).flatMap(a => a.units).filter(u => u.role === 'Allies: ' + ally);
  // (a faction with lists: one of them shows the allies rule at work; a catalogued faction with none (Imperial Knights since 13 Dec 2026): its
  // import names the rule when it refuses an allied unit (builder.js), noted here)
  if (!us.length && D.armies.some(a => a.faction === fk)) fail('allies', fk, 'allies:' + ally, 'rule', k, 'no unit of the faction\'s lists is in the role "Allies: ' + ally + '"', '');
  else if (!us.length) info.push({ army: fk, unit: 'allies:' + ally, note: 'no list of the faction: the allies rule ' + k + ' is not shown at work by one' });
  for (const u of us) if (!u.kw.some(x => bold.includes(String(x).replace(/^Faction: /, '').toUpperCase()))) fail('allies', fk, u.id, 'allies:' + ally, k, 'its words name none of the unit\'s keywords in bold (' + u.kw.join(', ') + ')', '');
}
for (const fk of FACTIONS) for (const r of D.factions[fk].armyRules || []) if (r.coreTwin !== undefined) {
  count('coreTwin');
  if (!D.rules[r.coreTwin] || String(r.coreTwin).toLowerCase() !== String(r.name).toLowerCase()) fail('coreTwin', fk, r.name, 'coreTwin', r.coreTwin, 'not a RULES entry of the army rule\'s name, case aside', '');
}
{ const nl = t => norm(stripMarkup(String(t || ''))).replace(/[–—]/g, '-').toLowerCase();
  for (const fk of FACTIONS) { const W = WAHA_ID[fk] || fk, file = path.join(CACHE, 'waha', W + '.txt'); if (!fs.existsSync(file)) continue;
    const L = fs.readFileSync(file, 'utf8').split('\n'), LN = L.map(nl);
    for (const r of (D.factions[fk].armyRules || []).concat(Object.values(D.factions[fk].detachments || {}).flatMap(detRules_))) { if (!r || !r.table) continue;
      const at0 = LN.findIndex(l => l === nl(r.name)); if (at0 < 0) { if (r.tableAt != null) fail('tableAt', fk, r.name, 'tableAt', r.tableAt, 'the rule is not on its Wahapedia faction page: nothing to hold it to', ''); continue; }
      const lines = String(r.text || '').split('\n'), pos = lines.map(x => { const n0 = nl(x).slice(0, 60); let j = at0 + 1; while (j < L.length && j < at0 + 80 && !LN[j].includes(n0)) j++; return j < at0 + 80 ? j : -1; });
      const c0 = nl(r.table[0][0]).replace(/\s*·.*$/, '').slice(0, 20); let tj = at0 + 1; while (tj < L.length && tj < at0 + 80 && !LN[tj].startsWith(c0)) tj++;
      if (pos.some(x => x < 0) || tj >= at0 + 80) { if (r.tableAt != null) fail('tableAt', fk, r.name, 'tableAt', r.tableAt, 'its words or its table are not found on its Wahapedia faction page', ''); continue; }
      count('tableAt');
      const before = pos.filter(x => x < tj).length, want = before === lines.length ? undefined : before;
      if ((r.tableAt == null ? undefined : r.tableAt) !== want) fail('tableAt', fk, r.name, 'tableAt', r.tableAt, 'Wahapedia\'s page prints ' + before + ' of its ' + lines.length + ' text lines before the table', '');
    } } }

/* ------------------------------------------------------------------ fixed cases of the line classes */
// [line, the documents of its plain lines, its Wahapedia pages, passes?]: GW's and Wahapedia's words as cached, checked as a Core Rules
// text is; their failures, counts and provenance are not kept (a mismatch is a failure of its own)
// (the GW documents of the Wahapedia-line cases are GW's PDFs, GW_PDF: GW's rules site prints some of their lines since 9 Dec 2026, which
// the gsite cases hold)
const GW_PDF = GW_ALL.filter(id => !GWSITE_IDS.includes(id));
const LINE_FIXTURES = [
  ['*Wahapedia core rules errata (12.08 Consolidation Move, After Moving, Ongoing Consolidation): Each model that started this move engaged with an enemy unit must still be engaged with that enemy unit. If one or more enemy units engaged with your unit have not been selected to fight this phase, your opponent must select each of those units, one at a time; when each is selected, it becomes eligible to fight and is selected to fight*', GW_PDF, WAHA_CORE, true],
  ['*Wahapedia core rules errata (07.01, CP Generated by a Warlord; not in GW’s printed Core Rules): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_PDF, WAHA_CORE, true],
  ['*Wahapedia core rules errata (Pact of Sorcery): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_PDF, WAHA_CORE, false],
  ['*Wahapedia core rules errata (13.09 Consolidation Move): Each model that started this move engaged with an enemy unit must still be engaged with that enemy unit. If one or more enemy units engaged with your unit have not been selected to fight this phase, your opponent must select each of those units, one at a time; when each is selected, it becomes eligible to fight and is selected to fight*', GW_PDF, WAHA_CORE, false],
  ['*Wahapedia core rules errata (12.08 Consolidation Move): For example, if an ability gave a unit +1 OC until the end of the turn, at the end of the turn, that unit would still have +1 OC.*', GW_PDF, WAHA_CORE, false],
  ['*Wahapedia core rules errata (12.08 Consolidation Move): Consolidation Move, After Moving Section, Ongoing Consolidation*', GW_PDF, WAHA_CORE, false],
  // (a numbered ref is the section an unnumbered heading is printed under; a name is the whole heading; the original it quotes is no errata)
  ['*Wahapedia core rules errata (13.09, CP Generated by a Warlord): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_PDF, WAHA_CORE, false],
  ['*Wahapedia core rules errata (07.01, Warlord): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_PDF, WAHA_CORE, false],
  ['At the start of the battle round, if a model with this ability is your **WARLORD**, gain 1CP.\n*Wahapedia core rules errata (07.01, CP Generated by a Warlord; not in GW’s printed Core Rules): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_PDF.concat(['wahahtml:orks']), WAHA_CORE, true],
  ['At the start of the battle round, if a model with this ability is your **WARLORD**, gain 1CP.\n*Wahapedia core rules errata (07.01, CP Generated by a Warlord; not in GW’s printed Core Rules): At the start of the battle round, if a model with this ability is your **WARLORD**, gain 1CP.*', GW_PDF.concat(['wahahtml:orks']), WAHA_CORE, false],
  // ("Wahapedia core rules (…)": Wahapedia's core rules, and not GW's Core Rules PDF)
  ['*Wahapedia core rules (12.08, not in GW’s Core Rules PDF, 01-06): Your unit must be unengaged and within range of the selected objective.*', GW_PDF, WAHA_CORE, true],
  ['*Wahapedia core rules (12.08, not in GW’s Core Rules PDF, 01-06): Each model that is moved must end its move within range of the selected objective if possible, or closer to it if not.*', GW_PDF, WAHA_CORE, false],
  // ("GW rules site errata / FAQ (…)": on GW's rules site; a Wahapedia line GW's site prints is no Wahapedia line)
  ['*GW rules site errata (12.08 Consolidation Move, After Moving Section, Ongoing Consolidation): Each model that started this move engaged with an enemy unit must still be engaged with that enemy unit. If one or more enemy units engaged with your unit have not been selected to fight this phase, your opponent must select each of those units, one at a time; when each is selected, it becomes eligible to fight and is selected to fight*', GW_ALL, WAHA_CORE, true],
  ['*GW rules site FAQ (CP Generated by a Warlord): you do not gain the 1CP while your **WARLORD** is **destroyed**.*', GW_ALL, WAHA_CORE, true],
  ['*GW rules site errata (12.08 Consolidation Move): Each model that is moved can end its move anywhere it likes.*', GW_ALL, WAHA_CORE, false],
  ['*Wahapedia core rules (12.08, not in GW’s Core Rules PDF, 01-06): Your unit must be unengaged and within range of the selected objective.*', GW_ALL, WAHA_CORE, false]];
{ const f0 = failures.length, p0 = prov.length, a0 = appWritten.length, l0 = labelColons.length, c0 = Object.assign({}, checked), bad = [];
  for (const [line, gw, waha, ok] of LINE_FIXTURES) { const n0 = failures.length; checkLines('fixture', 'fixture', 'fixture', 'text', line, gw, waha, { printed: gw }); if ((failures.length === n0) !== ok) bad.push([line, ok]); }
  failures.splice(f0); prov.splice(p0); appWritten.splice(a0); labelColons.splice(l0); for (const k of Object.keys(checked)) delete checked[k]; Object.assign(checked, c0);
  for (const [line, ok] of bad) fail('fixture', 'texts.js', 'line fixture', 'text', line, ok ? 'a fixed case that should pass fails' : 'a fixed case that should fail passes', ''); }
// [a note label, its first quote (GW's words), held?]: what the label says of its datasheet, in either form, is held to where the quote is
{ const PH = 'While this unit contains one or more PINK HORROR models, the Sullen Malevolence and Exploding Horrors abilities from the BLUE HORRORS datasheet do not apply to this unit.';
  const LABEL_FIXTURES = [['Designer’s Note (Faction Pack 1.2, Pink Horrors datasheet)', PH, true], ['Designer’s Note (Faction Pack 1.2, Flamers datasheet)', PH, false],
    ['Faction Pack 1.2, Pink Horrors datasheet', PH, true], ['Faction Pack 1.2, Flamers datasheet', PH, false], ['Flamers datasheet', PH, false],
    ['Designer’s Note (Wahapedia’s datasheet, under the codex wording)', PH, null]];
  for (const [label, q, held] of LABEL_FIXTURES) { const n = norm(q), r = locate(n, GW_ALL), gaps = r ? labelGaps(label, r, n, GW_ALL).filter(g => /datasheet/.test(g)) : ['quote not found'];
    if (held === null ? gaps.length : held !== !gaps.length) fail('fixture', 'texts.js', 'label fixture', 'note', label, held === false ? 'a datasheet label on another datasheet’s quote is not caught' : 'a fixed case that should hold fails: ' + gaps.join('; '), ''); } }

let STRUCK_NO_NEEDLE = 0;
/* ------------------------------------------------------------------ STRUCK: words GW's Faction Packs strike through (deleted)
   verify/sources/gw-struck.json (verify/gw-pack-struck.py): each run of words a 9 Dec 2026 pack prints struck through, with the words
   around it on its line. The owner's decision of 13 Dec 2026: where the pack and GW's rules site disagree, the app follows the pack, its
   struck words read as deleted. A run is found in its faction's texts (its markup taken off) by its words with those before it or after it
   (or alone, three words or more; a run of one or two words with the words on both sides), at least 12 characters; a weapon's struck keyword ("Darkflame Lance [IGNORES
   COVER, TORRENT]") on any row of that weapon's name (or its twin's). Each hit fails, and so does a run of a faction the app has that
   gives no needle (counted in the report); a fixed case puts [BLAST] back on the Harpy's Twin heavy venom cannon and must fail. The pack's sha256 is held to the cached PDF where the cache has it. */
{ const SF = path.join(__dirname, 'sources', 'gw-struck.json');
  if (!fs.existsSync(SF)) fail('struck', 'gw', 'verify/sources/gw-struck.json', 'missing', '', 'no struck-words file: python3 -I verify/gw-pack-struck.py --write', '');
  else {
    const SJ = JSON.parse(fs.readFileSync(SF, 'utf8')), crypto = require('crypto');
    const unq = t => norm(String(t || '').replace(/\*\*|~~/g, '')).replace(/^['"‘’]+|['"‘’]+$/g, '').trim();
    // (a pack's words are its faction's: held to that faction's texts, its FACTIONS entry, DATASHEETS rows and lists (factions.json pack);
    // a pack of a faction the app has no lists of, an allies rule's (Imperial Agents: Assigned Agents), to data.js RULES)
    const FJ0 = JSON.parse(fs.readFileSync(path.join(__dirname, 'sources', 'factions.json'), 'utf8'));
    const facOf = file => Object.keys(FJ0).find(k => FJ0[k] && FJ0[k].pack && FJ0[k].pack.file === file) || null;
    const textOf = o => { const out = []; JSON.stringify(o, (k, v) => { if (typeof v === 'string' && v.length > 3) out.push(unq(v)); return v; }); return '\n' + out.join('\n') + '\n'; };
    // (and every pack's to data.js RULES as well: the Chaos Daemons pack to Daemonic Pact and Reverberating Summons)
    const corpusOf = fk => textOf([fk ? [D.factions[fk], Object.values(D.datasheets || {}).filter(S => S.faction === fk), (D.armies || []).filter(a => a.faction === fk)] : [], D.rules]);
    // (a weapon's rows by its name, its group's, or its twin's: the pack's "Heavy Venom Cannon [BLAST, TWIN‑LINKED]" is the Harpy's "Twin heavy
    // venom cannon")
    const isW = (r, n) => norm(r.group || r.name) === n || norm(r.name) === n || norm(r.name) === 'twin ' + n;
    const rowsOf = (n, fk, D0 = D) => { const out = []; for (const S of Object.values(D0.datasheets || {})) if (S.faction === fk) for (const r of (S.ranged || []).concat(S.melee || [])) if (isW(r, n)) out.push([S, r]);
      for (const a of D0.armies || []) if (a.faction === fk) for (const u of a.units) for (const r of (u.ranged || []).concat(u.melee || [])) if (isW(r, n)) out.push([{ name: a.id + '/' + u.name, faction: a.faction }, r]); return out; };
    // (a struck weapon keyword on a weapon's rows: each row that keeps it)
    const kwHits = (r, fk, D0 = D) => { const kws = r.struck.replace(/^\[|[,\]]\s*$/g, '').split(/,\s*/).map(x => norm(x)).filter(Boolean);
      return rowsOf(norm(r.before), fk, D0).map(([S, row]) => [S, row, (row.kw || []).map(x => norm(x)).filter(x => kws.includes(x))]).filter(x => x[2].length); };
    // (the fixed case: [BLAST] put back on the Harpy's Twin heavy venom cannon fails, the pack's "Heavy Venom Cannon [BLAST, TWIN‑LINKED]")
    { const D1 = JSON.parse(JSON.stringify({ datasheets: D.datasheets, armies: [] })), H = D1.datasheets['tyranids/harpy'], w = H && (H.ranged || []).find(x => x.name === 'Twin heavy venom cannon');
      if (!w) fail('fixture', 'texts.js', 'STRUCK fixture', 'row', '', 'no Twin heavy venom cannon on tyranids/harpy to test with', '');
      else { w.kw = ['BLAST', 'TWIN-LINKED']; count('struck');
        if (!kwHits({ struck: '[BLAST,', before: 'Heavy Venom Cannon' }, 'tyranids', D1).some(([S]) => S === H)) fail('fixture', 'texts.js', 'STRUCK fixture', 'kw', 'BLAST, TWIN-LINKED', 'BLAST on the Harpy’s Twin heavy venom cannon does not fail STRUCK', ''); } }
    let noNeedle = 0;
    for (const [file, F] of Object.entries(SJ.files || {})) {
      if (!/^eng_09-12_/.test(file)) continue;   // (an older pack's strikes are its own iteration's; the 9 Dec packs are GW's current text)
      // (a pack of a faction the app does not have is not its: skipped, but an allied faction's of a faction it has (factions.json allies:
      // Imperial Agents for Imperial Knights), held to data.js RULES, where its allies rule is)
      const ally = Object.keys(FJ0).filter(k => D.factions[k]).some(k => Object.values((FJ0[k] || {}).allies || {}).some(w => file.includes('_faction_pack_' + w.replace(/-/g, '_') + '-')));
      const fk = facOf(file); if (fk ? !D.factions[fk] : !ally) continue;
      const C = corpusOf(fk);
      const pdf = path.join(CACHE, 'gw', file);
      if (fs.existsSync(pdf) && crypto.createHash('sha256').update(fs.readFileSync(pdf)).digest('hex') !== F.sha256) fail('struck', 'gw', file, 'sha256', '', 'the cached PDF is not the one verify/sources/gw-struck.json was read from: python3 -I verify/gw-pack-struck.py --write', file);
      let prevR = null;
      for (const r of F.struck) {
        count('struck');
        const r0 = prevR; prevR = r;
        const st = unq(r.struck), b = unq(r.before), a = unq(r.after), where = file + ' p' + r.page + ' (struck: “' + r.struck + '”)';
        if (/^\[/.test(r.struck) && b) { for (const [S, row, has] of kwHits(r, fk)) fail('struck', S.faction || '', S.name, row.name + ' kw', (row.kw || []).join(', '), 'GW’s pack strikes ' + has.join(', ').toUpperCase() + ' on ' + r.before + ' (deleted): ' + where, where); continue; }
        // (a run of one or two words, "ranged": with the words on both sides of it, where it has both)
        const short = st.split(' ').length < 3 && b && a;
        const needles = (short ? [b + ' ' + st + ' ' + a] : [b && (b + ' ' + st), a && (st + ' ' + a), st.split(' ').length >= 3 && st]).filter(x => x && x.length >= 12);
        // (a short run that is a whole struck line next below another whole struck line of the page, one block struck through: an FAQ's
        // "A: Yes." under its struck question, the pack's p39: with the line above it)
        if (!needles.length && !b && !a && r0 && r0.page === r.page && !unq(r0.after) && r.y > r0.y && r.y - r0.y <= 12) needles.push(unq(r0.struck) + ' ' + st);
        // (a run of a faction the app has that gives no needle is not checked: it fails, never passed silently)
        if (!needles.length) { noNeedle++; fail('struck', fk || 'rules', 'gw-struck.json', 'needle', r.struck, 'a struck run gives no needle to look for (too short, no words around it): ' + where, where); continue; }
        for (const hit of needles.filter(n => C.includes(n)).slice(0, 1)) { const i = C.indexOf(hit), line = C.slice(C.lastIndexOf('\n', i) + 1, C.indexOf('\n', i)); fail('struck', fk || 'rules', 'app text', 'text', line.slice(Math.max(0, line.indexOf(hit) - 60), line.indexOf(hit) + hit.length + 60), 'holds words GW’s pack strikes through (deleted): “' + hit + '”, ' + where, where); }
      } }
    STRUCK_NO_NEEDLE = noNeedle; } }

/* ------------------------------------------------------------------ deviations, output, provenance */
let devs = [];
if (fs.existsSync(DEVS)) devs = JSON.parse(fs.readFileSync(DEVS, 'utf8'));
const KEYS = ['army', 'unit', 'field', 'app', 'source'];
const usedDev = new Set();
const remaining = [];
for (const f of failures) {
  const k = devs.findIndex(d => KEYS.every(x => d[x] === f[x]));
  if (k >= 0) usedDev.add(k); else remaining.push(f);
}
for (const k of Object.keys(STRAT_NAME_TYPOS)) if (!usedNameTypos.has(k)) remaining.push({ cat: 'deviation', army: k.split('|')[0], unit: '', field: 'STRAT_NAME_TYPOS', app: STRAT_NAME_TYPOS[k].app, source: 'stale: Wahapedia no longer prints the stratagem name "' + k.split('|')[1] + '" (verify/texts.js STRAT_NAME_TYPOS)', where: 'verify/texts.js' });
for (const b of BEHIND.stale()) remaining.push({ cat: 'deviation', army: 'gw-site', unit: '', field: 'deviations-gw-site', app: '', source: b, where: 'verify/deviations-gw-site.json' });
if (BEHIND.declare) { const r = BEHIND.write(); console.log('verify/deviations-gw-site.json: ' + r.written + ' dp and enhancement declarations written, ' + r.dropped + ' dropped'); }
devs.forEach((d, k) => { if (!usedDev.has(k)) remaining.push({ cat: 'deviation', army: d.army, unit: d.unit, field: d.field, app: d.app, source: 'stale deviation: no failure matches this entry of ' + rel(DEVS), where: rel(DEVS) }); });
for (const d of devs) for (const x of KEYS.concat(['reason', 'evidence'])) if (!(x in d)) remaining.push({ cat: 'deviation', army: d.army, unit: d.unit, field: d.field, app: d.app || '', source: 'deviation entry has no "' + x + '"', where: rel(DEVS) });

// (an errata block is part of its page, whose file is listed: not a document of its own here)
const docList = Object.values(DOCS).filter(d => d.kind !== 'wahaerrata').map(d => ({ id: d.id, label: d.label, file: d.file, sha256: d.sha256 }));
const out = {
  checked,
  failures: remaining.map(f => ({ army: f.army, unit: f.unit, field: f.field, app: f.app, source: f.source, where: f.where })),
  deviations: usedDev.size,
  categories: remaining.reduce((m, f) => (m[f.cat] = (m[f.cat] || 0) + 1, m), {}),
  // the app's own lines it marks as such (not checked), and lines of verbatim fields that are in no source (failures)
  appNotes: appWritten.filter(a => a.marked).map(a => ({ army: a.army, unit: a.unit, field: a.field, text: a.text })),
  notInAnySource: appWritten.filter(a => !a.marked).map(a => ({ army: a.army, unit: a.unit, field: a.field, text: a.text })),
  sourceDifferences: info,
  labelColon: labelColons,
  sources: docList
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
// provenance: every checked text -> document, page/section, sha256 of the document
const byLabel = {}; for (const d of docList) byLabel[d.label] = d.id;
const provOut = {
  generatedBy: 'verify/texts.js',
  documents: docList,
  texts: prov.map(p => ({ item: p.item, field: p.field, text: p.text, doc: byLabel[p.doc] || p.doc, where: p.where, sha256: p.sha256, lessAuthoritative: p.lessAuthoritative || undefined, how: p.how || undefined }))
};
fs.writeFileSync(PROV, JSON.stringify(provOut, null, 1) + '\n');

const total = Object.values(checked).reduce((a, b) => a + b, 0);
console.log(remaining.length + ' failure(s) in ' + total + ' checked facts, ' + usedDev.size + ' deviation(s) used; ' + rel(OUT) + ', ' + rel(PROV));
console.log('struck (verify/sources/gw-struck.json): ' + (checked.struck || 0) + ' runs of the app’s factions checked, ' + STRUCK_NO_NEEDLE + ' with no needle');
if (!QUIET) {
  console.log('checked ' + JSON.stringify(checked));
  for (const f of remaining) console.log('FAIL [' + f.cat + '] ' + f.army + ' / ' + f.unit + ' / ' + f.field + '\n  app:    ' + String(f.app).split('\n').join('\n          ') + '\n  source: ' + f.source + (f.where ? '\n  where:  ' + f.where : ''));
}
process.exit(remaining.length ? 1 : 0);
