/* verify/waha-catalog.js: what GW prints about a faction's datasheets that a faction catalogue (verify/sources/catalog, docs/catalog.md)
   stands on, read from Wahapedia's cached pages (verify/.cache/waha) and nothing else:
     index(faction)        the faction page's datasheet index: [{ name, page (the datasheet's address), pageFaction, source (the book
                           Wahapedia marks it with), legends }] (a Warhammer Legends datasheet is marked "(Warhammer Legends)")
     detachments(faction)  the faction page's detachments: [{ name, dp, dispositions }] (verify/dispositions.js reads the same headings)
     sheet(WW, name, faction)  a datasheet page's UNIT COMPOSITION and WARGEAR OPTIONS:
                           { file, models:[{ model, min, max }], equipped:[sentences], options:[lines], lines:{ composition, options } }
     items(text)           the wargear a line names, in lower case, singular ("1 Praesidium Shield; 1 Pyrithite Spear" → two items)
   BSData is not used (the owner's decision, 22 Nov 2026). */
'use strict';
const fs = require('fs'), path = require('path');
const txt = s => String(s).replace(/<[^>]+>/g, '').replace(/&rsquo;|&#8217;|&apos;|&#39;/g, '’').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const n = s => String(s).toLowerCase().replace(/[’‘']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
const sing = s => n(s).split(' ').map(w => w.replace(/ies$/, 'y').replace(/(?<=[a-z])xes$/, 'x').replace(/(?<!s)s$/, '')).join(' ');

module.exports = ROOT => {
  const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/factions.json'), 'utf8'));
  const html = faction => fs.readFileSync(path.join((process.env.VERIFY_CACHE ? path.resolve(process.env.VERIFY_CACHE) : path.join(ROOT, 'verify/.cache')), 'waha', faction + '.html'), 'utf8');
  function index(faction){
    const h = html(faction), out = [], seen = new Set();
    for(const m of h.matchAll(/((?:<img class="tooltip logo2" title="([^"]*)"[^>]*>)?)<a href="\/wh40k11ed\/factions\/([^\/"]+)\/([^"#\/?]+)" class="cnClr">([^<]*)<\/a>/g)){
      const key = m[3] + '/' + m[4]; if(seen.has(key)) continue; seen.add(key);
      out.push({ name:txt(m[5]), page:m[4], pageFaction:m[3], source:txt(m[2] || ''), legends:/Warhammer Legends/i.test(m[2] || '') });
    }
    return out;
  }
  function detachments(faction){
    const out = [];
    for(const m of html(faction).matchAll(/<h2 id="[^"]*" class="outline_header">((?:<img[^>]*>)*[^<]*)<span class="dpPts">([\s\S]*?)<\/span><\/h2>/g)){
      const dp = /(\d+)DP\s*$/.exec(txt(m[2]));
      out.push({ name:txt(m[1]), dp:dp ? +dp[1] : null, source:txt((/title="([^"]*)"/.exec(m[1]) || [, ''])[1]), dispositions:[...m[2].matchAll(/<img title="Force Disposition: ([^"]+)"/g)].map(x => txt(x[1])) });
    }
    return out;
  }
  function sheet(WW, name, faction){
    const pg = WW.wahaPage(name, faction); if(!pg) return null;
    const L = WW.markup(pg.tokens, pg.P, 0, pg.P.s.length - 1).split('\n').map(l => l.replace(/\*\*/g, '').trim()).filter(Boolean);
    const sec = head => { const a = L.indexOf(head), o = []; if(a < 0) return o;
      for(let k = a + 1; k < L.length && !/^[A-Z][A-Z’' ]{3,}$/.test(L[k]) && !/^YOUR /.test(L[k]) && !/^KEYWORDS/.test(L[k]); k++) o.push(L[k]); return o; };
    // (an "equipped with:" line the page wraps, "This model is equipped with: 1 chastiser gatling cannon;" / "1 frag bombard; …": one line)
    // (a page with no WARGEAR OPTIONS of its own whose costs have GW's "WARGEAR OPTIONS" cost heading, "per Banner of Macragge" / "15" (the
    // Victrix Honour Guard, Ultramarines): those lines are a cost (verify/catalog.js gwCosts), no wargear option)
    const W0 = sec('WARGEAR OPTIONS'), W = W0.length && W0.every((l, i) => i % 2 ? /^\d+$/.test(l) : /^per \S/.test(l)) ? [] : W0;
    const C = sec('UNIT COMPOSITION').reduce((o, l) => { const p = o[o.length - 1]; if (p && /equipped with:.*;$/i.test(p) && !/^- /.test(l) && !/equipped with:/i.test(l)) o[o.length - 1] = p + ' ' + l; else o.push(l); return o; }, []);
    // (a line of several models, "- 1 Jakhal Pack Leader, 1 Dishonoured and 8 Jakhals", and its alternatives after "or:": each model, its
    // numbers from the fewest to the most the alternatives give, 0 where an alternative has none)
    const alts = [[]];
    for (const l of C) { if (/^or:?$/i.test(l)) { alts.push([]); continue; } const m = /^- (.+)$/.exec(l); if (!m) continue;
      for (const seg of m[1].split(/,\s*(?=\d)|\s+and\s+(?=\d)/)) { const x = /^(\d+)(?:-(\d+))? (.+?)(?: models?)?(?:\s+[–-]\s+EPIC HERO)?$/.exec(seg.trim()); if (x) alts[alts.length - 1].push({ model:x[3].replace(/\s+[–-]\s+EPIC HERO$/, ''), min:+x[1], max:+(x[2] || x[1]) }); } }
    const models = [];
    for (const a of alts) for (const x of a) { const c = models.find(y => sing(y.model) === sing(x.model)); if (c) { c.min = Math.min(c.min, x.min); c.max = Math.max(c.max, x.max); } else models.push(Object.assign({}, x)); }
    if (alts.length > 1) for (const c of models) if (alts.some(a => !a.some(x => sing(x.model) === sing(c.model)))) c.min = 0;
    return { file:pg.file, models, equipped:C.filter(l => /equipped with:/i.test(l)), options:W, lines:{ composition:C, options:W } };
  }
  // the faction's current datasheets of the page's index: of its own pages, not Warhammer Legends, and with no other faction's book. A
  // Space Marines Chapter (factions.json wahaChapter) is Wahapedia's Space Marines page filtered to that Chapter: its index lists exactly
  // the datasheets an army of the Chapter can take (Codex: Space Marines', the Chapter's own, Forge World's, and the Deathwatch's that
  // the Deathwatch Support detachment lets in, "DEATHWATCH ALLIES"; another Chapter's are not on it), so every one of them not marked
  // Warhammer Legends is the faction's, whichever book Wahapedia marks it with; but one Wahapedia marks with another Chapter's book
  // ("App. Blood Angels (11th edition)": since 12 Dec 2026 the page filtered to the Dark Angels lists the Blood Angels Chaplain with
  // Jump Pack, which GW's rules site does not price for the Dark Angels) is that Chapter's (the Deathwatch is no Chapter here)
  const CHAPTERS = ['black templars', 'blood angels', 'blood ravens', 'dark angels', 'imperial fists', 'iron hands', 'raven guard', 'salamanders', 'ultramarines', 'white scars', 'space wolves'];
  function current(faction, x, F){
    const fj = FJ[faction] || {}, own = fj.wahaDs || fj.waha || faction, lc = s => String(s).toLowerCase().replace(/[’‘]/g, "'");
    const otherChapter = !!fj.wahaChapter && CHAPTERS.some(c => c !== lc(F.name) && lc(x.source).includes(c));
    return x.pageFaction === own && !x.legends && !otherChapter && (!!fj.wahaChapter || !x.source || lc(x.source).includes(lc(F.name)));
  }
  // the keywords GW's words name a datasheet by, for a faction whose factions.json says nameKeywordsFromLinks: each bold keyword of a
  // matched-play rule on the faction page, or of a datasheet page's LEADER / SUPPORT section (or its own detachments' text), that
  // Wahapedia links to a datasheet's page ("APOTHECARY BIOLOGIS model only.", "INCURSOR SQUAD"), as GW prints it: Map { lower-case page
  // address → [keyword, …] } (empty for another faction). Not read: the Boarding Actions expansion, by the page's own structure: every
  // element of it carries Wahapedia's show/hide class sShowBoardingActions (and sShowCoreStratagemsBA, its stratagems; sShowCrusade…,
  // Crusade's), and on the faction page it is the top-level section (h2.outline_header) titled "Expansion. Boarding Actions …", up to the
  // next such h2 or the page's end of content (<!--noindex-->). Its "Mustering a Boarding Patrol" lists name units by old names (PHOBOS CAPTAIN,
  // TERMINATOR ANCIENT, TERMINATOR CHAPLAIN) that no current datasheet prints. linkKeywords(f, true): the links of those sections only
  // (verify/keywords.js fails a row that has a keyword only they give)
  const OTHER_MODE = /\bsShow(?:BoardingActions|CoreStratagemsBA|Crusade[A-Za-z]*)\b/;
  const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);
  // (each kwbOne link of a page, with whether it is in another game mode's text: an ancestor of that class, or the faction page's section)
  function pageLinks(h, factionPage){
    const out = [], st = [];
    const secs = []; if(factionPage){ for(const m of h.matchAll(/<h2[^>]*class="[^"]*outline_header[^"]*"[^>]*>([\s\S]*?)<\/h2>/g)) secs.push({ at:m.index, other:/title="Expansion\. Boarding Actions|>\s*Boarding Actions\s*$/.test(m[1]) });
      const end = h.indexOf('<!--noindex-->', secs.length ? secs[secs.length - 1].at : 0); secs.push({ at:end < 0 ? h.length : end, other:false }); }
    const inOtherSec = at => { let o = false; for(const x of secs) if(x.at <= at) o = x.other; return o; };
    for(const m of h.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g)){
      const close = m[1], tag = m[2].toLowerCase(), attrs = m[3];
      if(VOID.has(tag) || /\/$/.test(attrs)) continue;
      if(close){ for(let i = st.length - 1; i >= 0; i--) if(st[i].tag === tag){ st.length = i; break; } continue; }
      const cls = (/class="([^"]*)"/.exec(attrs) || [, ''])[1];
      if(tag === 'a' && /\bkwbOne\b/.test(cls)){ const hm = /href="\/wh40k11ed\/factions\/[a-z-]+\/([^"#]+)"/.exec(attrs), e = h.indexOf('</a>', m.index);
        if(hm && e > 0) out.push({ page:String(hm[1]).toLowerCase(), text:txt(h.slice(m.index + m[0].length, e)), other:st.some(x => OTHER_MODE.test(x.cls)) || inOtherSec(m.index) }); }
      st.push({ tag, cls });
    }
    return out;
  }
  function linkKeywords(faction, otherModes){
    const out = new Map(); if(!(FJ[faction] || {}).nameKeywordsFromLinks) return out;
    const dir = path.join((process.env.VERIFY_CACHE ? path.resolve(process.env.VERIFY_CACHE) : path.join(ROOT, 'verify/.cache')), 'waha');
    const files = [path.join(dir, faction + '.html')].concat(fs.existsSync(path.join(dir, 'ds')) ? fs.readdirSync(path.join(dir, 'ds')).filter(f => f.startsWith(faction + '_')).sort().map(f => path.join(dir, 'ds', f)) : []);
    files.forEach((f, fi) => { if(!fs.existsSync(f)) return;
      for(const l of pageLinks(fs.readFileSync(f, 'utf8'), fi === 0)){
        if(!!l.other !== !!otherModes || !/^[A-Z][A-Z’' -]*[A-Z]$/.test(l.text)) continue;
        if(!out.has(l.page)) out.set(l.page, []); const x = out.get(l.page);
        if(!x.includes(l.text)) x.push(l.text); if(!x.files) x.files = []; if(!x.files.includes(path.basename(f))) x.files.push(path.basename(f)); } });
    return out;
  }
  return { index, detachments, sheet, current, linkKeywords, n, sing, FJ };
};
module.exports.n = n; module.exports.sing = sing;
