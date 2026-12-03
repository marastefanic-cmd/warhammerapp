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
    const C = sec('UNIT COMPOSITION'), W = sec('WARGEAR OPTIONS');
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
  // Warhammer Legends is the faction's, whichever book Wahapedia marks it with
  function current(faction, x, F){
    const fj = FJ[faction] || {}, own = fj.wahaDs || fj.waha || faction, lc = s => String(s).toLowerCase().replace(/[’‘]/g, "'");
    return x.pageFaction === own && !x.legends && (!!fj.wahaChapter || !x.source || lc(x.source).includes(lc(F.name)));
  }
  // the keywords GW's words name a datasheet by, for a faction whose factions.json says nameKeywordsFromLinks: each bold keyword of a rule
  // on the faction page or of a datasheet page's LEADER / SUPPORT section that Wahapedia links to a datasheet's page ("APOTHECARY
  // BIOLOGIS model only.", "PHOBOS CAPTAIN"), as GW prints it: Map { lower-case page address → [keyword, …] } (empty for another faction)
  function linkKeywords(faction){
    const out = new Map(); if(!(FJ[faction] || {}).nameKeywordsFromLinks) return out;
    const dir = path.join((process.env.VERIFY_CACHE ? path.resolve(process.env.VERIFY_CACHE) : path.join(ROOT, 'verify/.cache')), 'waha');
    const files = [path.join(dir, faction + '.html')].concat(fs.existsSync(path.join(dir, 'ds')) ? fs.readdirSync(path.join(dir, 'ds')).filter(f => f.startsWith(faction + '_')).sort().map(f => path.join(dir, 'ds', f)) : []);
    for(const f of files){ if(!fs.existsSync(f)) continue; const h = fs.readFileSync(f, 'utf8');
      for(const m of h.matchAll(/<a class="kwbOne" href="\/wh40k11ed\/factions\/[a-z-]+\/([^"#]+)">([\s\S]*?)<\/a>/g)){
        const t = txt(m[2]); if(!/^[A-Z][A-Z’' -]*[A-Z]$/.test(t)) continue;
        const k = String(m[1]).toLowerCase(); if(!out.has(k)) out.set(k, []); if(!out.get(k).includes(t)) out.get(k).push(t); } }
    return out;
  }
  return { index, detachments, sheet, current, linkKeywords, n, sing, FJ };
};
module.exports.n = n; module.exports.sing = sing;
