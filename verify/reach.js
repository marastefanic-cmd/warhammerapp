/* verify/reach.js: every keyword a faction's rules name reaches a datasheet of the faction (part of the gate step catalog,
   verify/catalog.js), for a faction whose name keywords are read (factions.json nameKeywordsFromLinks): its army rules, and each
   detachment's rules, enhancements and stratagems (TARGET, WHEN, EFFECT) are read for their bold keywords ("**APOTHECARY BIOLOGIS**",
   "**DEATHWING INFANTRY**": DEATHWING and INFANTRY, both); each must be the keywords of at least one datasheet row of the faction
   (DATASHEETS, with the keywords its army rules give by keyword, GRANTS), and each stratagem's needs (the app's own targeting) met by one.
   A keyword no row can have is listed with its reason in factions.json keywordsNotReached ({ KEYWORD: why }), or fails: a rule that
   names a datasheet by a keyword it does not carry would silently not reach it. WARLORD is the list's (Core Rules), never a datasheet's.
     const R = require('./reach'); R.check(D, faction) → { items, groups, misses:[…], exempt:[…] } */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const LIST_KEYWORDS = { WARLORD:'the Warlord is the list’s choice (Core Rules), no datasheet’s keyword' };

function check(D, faction){
  const FJ = require('./waha-catalog')(ROOT).FJ, B = require('../builder.js');
  const F = D.factions[faction], n = s => String(s).toLowerCase().replace(/[’']/g, "'").replace(/^faction: /, '');
  const exemptOf = Object.assign({}, LIST_KEYWORDS, (FJ[faction] || {}).keywordsNotReached || {});
  const grants = (D.grants || []).filter(g => g.rule.startsWith(F.name + ' army rule · ') && g.type === 'keyword or weapon ability' && g.to && typeof g.to === 'object');
  const kwOf = S => { const k = S.kw.slice(); for(let i = 0; i < 2; i++) for(const g of grants) if(B.meetsTo(g.to, k) && !k.some(x => n(x) === n(g.grants))) k.push(g.grants); return k; };
  const rows = Object.values(D.datasheets || {}).filter(S => S.faction === faction && Array.isArray(S.kw)).map(S => ({ name:S.name, kw:kwOf(S) })).map(r => Object.assign(r, { set:new Set(r.kw.map(n)) }));
  const known = new Set(rows.flatMap(r => [...r.set]));
  // (a bold group as keywords one after another, the longest first: "ADEPTUS ASTARTES INFANTRY"; a plural one's singular, "MONSTERS")
  const one = w => known.has(w) ? w : known.has(w.replace(/s$/, '')) ? w.replace(/s$/, '') : null;
  const seg = g => { const w = n(g).split(/\s+/), out = []; for(let i = 0; i < w.length;){ let j = w.length, hit = null; for(; j > i; j--) if((hit = one(w.slice(i, j).join(' ')))) break; if(!hit) return null; out.push(hit); i = j; } return out; };
  const items = [];
  for(const r of F.armyRules || []) items.push({ where:'army rule · ' + r.name, text:r.text });
  for(const d of Object.values(F.detachments || {})){
    for(const r of [d.rule].concat(d.moreRules || []).filter(Boolean)) items.push({ where:d.name + ' rule · ' + r.name, text:r.text || (r.lines || []).join('\n') });
    for(const e of d.enhancements || []) items.push({ where:d.name + ' enhancement · ' + e.name, text:e.text });
    for(const s of d.stratagems || []) items.push({ where:d.name + ' stratagem · ' + s.name, text:[s.target, s.when, s.effect].join('\n'), needs:s.needs });
  }
  const misses = [], exempt = []; let groups = 0;
  for(const it of items){
    for(const m of String(it.text || '').matchAll(/\*\*([A-Z][A-Z’' \/-]*[A-Z])\*\*/g)) for(const alt of m[1].split('/')){
      const g = alt.trim(); if(g.length < 3) continue; groups++;
      const why = exemptOf[g.toUpperCase()]; if(why){ exempt.push(it.where + ': ' + g + ' (' + why + ')'); continue; }
      const s = seg(g);
      if(!s) misses.push(it.where + ': ' + g + ' is no keyword of any datasheet of the faction');
      else if(!rows.some(r => s.every(k => r.set.has(k)))) misses.push(it.where + ': no datasheet of the faction has ' + s.map(x => x.toUpperCase()).join(' and '));
    }
    if(it.needs && typeof it.needs === 'object' && !rows.some(r => B.meetsTo(it.needs, r.kw))) misses.push(it.where + ': its needs ' + JSON.stringify(it.needs) + ' meet no datasheet of the faction');
  }
  return { items:items.length, groups, misses:[...new Set(misses)], exempt:[...new Set(exempt)] };
}
module.exports = { check };
if(require.main === module){ global.window = {}; require(path.join(ROOT, 'data.js')); const r = check(window.WH_DATA, process.argv[2]); console.log(JSON.stringify(r, null, 1)); }
