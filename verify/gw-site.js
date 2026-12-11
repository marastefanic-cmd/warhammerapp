#!/usr/bin/env node
/* verify/gw-site.js: GW's Warhammer 40,000 rules site (https://40k-rules.warhammer-community.com/en, "Rules, Updates and Points", the
   Munitorum Field Manual's replacement since 9 Dec 2026), as the page text a browser showed (the site answers a bot check, not curl:
   verify/sources/gw-site.json says how each page was saved, and its sha256). The pages are cached in verify/.cache/gw-site/<slug>.txt:
     <slug>.txt          a faction's points page (FACTION POINTS): each unit's costs per model count and per copy (YOUR 1ST TO 2ND UNITS
                         COST …), its WARGEAR OPTIONS ("per <item>"), its LEADER / SUPPORT units, each detachment's Detachment Points,
                         Force Dispositions, tag (UNIQUE: …) and enhancements with their points
     <slug>-updates.txt  the faction's rules updates (errata and FAQs)
     core-rules.txt      the Core Rules with their FAQs;  update-log.txt  every change, by month
   GW's site is the points' source of truth (verify/points.js, verify/catalog.js): Wahapedia transcribes it later.

   As a library: require('./gw-site')(ROOT) → { page(slug), faction(slug) → { units, detachments, file }, costs(slug, name, { allied }),
   detachment(slug, name), check() }. A value's evidence is its file and line ("verify/.cache/gw-site/orks.txt:142").
     node verify/gw-site.js             checks every cached page against verify/sources/gw-site.json (present, sha256) and parses it
     node verify/gw-site.js <slug>      prints what it reads of a faction's points page */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DISPOSITIONS = ['TAKE AND HOLD', 'PURGE THE FOE', 'PRIORITY ASSETS', 'RECONNAISSANCE', 'DISRUPTION'];
const lc = s => String(s).toLowerCase().replace(/[’‘]/g, "'").replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' ').trim();
// a price line: "85 pts", "▼ (-5) 25 pts", "▲ (+10) 170 pts"
const PRICE = /^(?:[▲▼] \(([+-]\d+)\) )?(\d+) pts$/;
const BAND = /^YOUR (?:(\d+)(?:ST|ND|RD|TH)(?: TO (\d+)(?:ST|ND|RD|TH))? ?(\+)? )?UNITS? COSTS?$/;

module.exports = function(ROOT, opts){
  const CACHE = (opts && opts.cache) || (process.env.VERIFY_CACHE ? path.resolve(process.env.VERIFY_CACHE) : path.join(ROOT, 'verify/.cache'));
  const DIR = path.join(CACHE, 'gw-site'), SRC = path.join(ROOT, 'verify/sources/gw-site.json');
  const rel = f => path.relative(ROOT, f).split(path.sep).join('/');
  const pages = {}, parsed = {};
  const page = slug => { if(pages[slug] !== undefined) return pages[slug]; const f = path.join(DIR, slug + '.txt');
    return (pages[slug] = fs.existsSync(f) ? { file:rel(f), lines:fs.readFileSync(f, 'utf8').split('\n').map(l => l.replace(/\s+$/, '')) } : null); };
  // a faction's points page, read: { units:[{ name, section, line, costs:[{ from, to, models:[{ models, pts, line, change }] }],
  //   wargear:[{ name, pts, line }], leader:[…], support:[…] }], detachments:[{ name, line, dp, dispositions, tag, enhancements:[{ name,
  //   upgrade, leader, pts, line, change }] }], file }
  function faction(slug){
    if(parsed[slug] !== undefined) return parsed[slug];
    const P = page(slug); if(!P){ parsed[slug] = null; return null; }
    const L = P.lines, out = { file:P.file, units:[], detachments:[] };
    let i = L.findIndex(l => l === 'UNITS'), section = null;
    const end = L.findIndex(l => l === 'Terms of Website Use');
    const stop = end < 0 ? L.length : end, at = n => ({ file:P.file, line:n + 1 });
    if(i < 0) throw new Error(P.file + ': no UNITS heading (not a points page?)');
    const isMark = s => /^[▲▼]+$/.test(s);
    // units
    for(i++; i < stop && L[i] !== 'DETACHMENTS'; i++){
      const name = L[i].trim(); if(!name) continue;
      let j = i + 1; if(isMark(L[j])) j++;
      if(!BAND.test(L[j] || '')){ section = name; continue; }   // a heading of the page ("ANATHEMA PSYKANA", "EVERY MODEL HAS THE IMPERIUM KEYWORD")
      const u = { name, section, line:i + 1, costs:[], wargear:[], leader:null, support:null };
      let cur = null, wg = null;
      for(; j < stop; j++){
        const b = BAND.exec(L[j]);
        if(b){ const from = b[1] ? +b[1] : 1; cur = { from, to:b[2] ? +b[2] : b[3] ? null : b[1] ? from : null, models:[] }; u.costs.push(cur); wg = null; continue; }
        const m = /^(\d+) models?$/.exec(L[j]), p = PRICE.exec(L[j + 1] || '');
        if(m && cur && p){ cur.models.push({ models:+m[1], pts:+p[2], line:j + 2, change:p[1] ? +p[1] : 0 }); j++; continue; }
        if(L[j] === 'WARGEAR OPTIONS'){ wg = []; cur = null; continue; }
        const w = /^per (.+)$/.exec(L[j]), wp = PRICE.exec(L[j + 1] || '');
        if(wg && w && wp){ u.wargear.push({ name:w[1].trim(), pts:+wp[2], line:j + 2, change:wp[1] ? +wp[1] : 0 }); j++; continue; }
        if(L[j] === 'LEADER' || L[j] === 'SUPPORT'){ u[L[j] === 'LEADER' ? 'leader' : 'support'] = L[j + 1].split(/,\s*/).map(s => s.trim()); u[(L[j] === 'LEADER' ? 'leader' : 'support') + 'Line'] = j + 2; j++; continue; }
        if(L[j] === 'UPDATED' || L[j] === 'BODYGUARD UNITS UPDATED'){ u.bodyguardUpdated = true; continue; }
        break;
      }
      out.units.push(u); i = j - 1;
    }
    // detachments
    let flags = [];
    for(i++; i < stop; i++){
      const name = L[i].trim(); if(!name) continue;
      // (GW's marks of what changed on 9 Dec 2026, before the detachment's name: "UPDATED", "FORCE DISPOSITION(S) CHANGED", "UNIQUE TAG UPDATED")
      if(name === 'UPDATED' || /^(FORCE DISPOSITION\(S\) CHANGED|UNIQUE TAG UPDATED|[A-Z ()]+ (CHANGED|UPDATED))$/.test(name)){ if(name !== 'UPDATED') flags.push(name); continue; }
      const dp = /^(\d+)DP(?: ([▲▼]))?$/.exec(L[i + 1] || '');
      if(!dp) throw new Error(P.file + ':' + (i + 1) + ': "' + name + '" is not followed by its Detachment Points');
      const d = { name, line:i + 1, dp:+dp[1], dpLine:i + 2, dpChange:dp[2] || null, flags, dispositions:[], tag:null, enhancements:[] }; flags = [];
      let j = i + 2;
      for(; DISPOSITIONS.includes(L[j]); j++) d.dispositions.push(L[j]);
      const t = /^UNIQUE: (.+)$/.exec(L[j] || ''); if(t){ d.tag = t[1].trim(); d.tagLine = j + 1; j++; }
      if(L[j] === 'ENHANCEMENTS') for(j++; j < stop; ){
        const p = PRICE.exec(L[j + 1] || ''); if(!p) break;
        const raw = L[j].trim(), e = { raw, name:raw.replace(/\s*\((?:Upgrade|one per army)\)/gi, '').trim(), upgrade:/\(Upgrade\)/i.test(raw), oncePerArmy:/\(one per army\)/i.test(raw), pts:+p[2], line:j + 2, change:p[1] ? +p[1] : 0 };
        j += 2;
        // (an enhancement for one kind of unit: "LEADER:KOMMANDOS", "SUPPORT:LOKHUST HEAVY DESTROYERS, …")
        const ld = /^(LEADER|SUPPORT):(.+)$/.exec(L[j] || ''); if(ld){ e[ld[1].toLowerCase()] = ld[2].trim(); j++; }
        d.enhancements.push(e);
      }
      out.detachments.push(d); i = j - 1;
    }
    parsed[slug] = out; return out;
  }
  // a unit of the page by name (GW's capitals; ‑ and - alike, ’ and ' alike); allied: the page's "EVERY MODEL HAS THE IMPERIUM KEYWORD"
  // section (an Imperial Agents unit in another Imperium army: Assigned Agents) where the page has it
  const unit = (slug, name, o) => { const F = faction(slug); if(!F) return null;
    const hit = F.units.filter(u => lc(u.name) === lc(name)); if(!hit.length) return null;
    const al = hit.find(u => u.section && /IMPERIUM KEYWORD/.test(u.section)), own = hit.find(u => !u.section || !/IMPERIUM KEYWORD/.test(u.section));
    return (o && o.allied ? al || own : own || al) || null; };
  // the costs of a unit in the form verify/catalog.js gwCosts gives ({ costs:[{ from, to, models:[{ models, pts }] }], wargear? })
  const costs = (slug, name, o) => { const u = unit(slug, name, o); if(!u) return null;
    const c = { costs:u.costs.map(g => ({ from:g.from, to:g.to, models:g.models.map(m => ({ models:m.models, pts:m.pts })) })) };
    if(u.wargear.length) c.wargear = u.wargear.map(w => ({ name:w.name, pts:w.pts }));
    return c; };
  const detachment = (slug, name) => { const F = faction(slug); return F ? F.detachments.find(d => lc(d.name) === lc(name)) || null : null; };
  // the cached pages against verify/sources/gw-site.json: every page listed is there with its sha256, and every page there is listed
  function check(){
    const S = JSON.parse(fs.readFileSync(SRC, 'utf8')), fails = [], seen = new Set();
    for(const [slug, v] of Object.entries(S.pages || {})){
      seen.add(slug); const f = path.join(DIR, slug + '.txt');
      if(!fs.existsSync(f)){ fails.push(rel(f) + ': missing (save it as verify/sources/gw-site.json says)'); continue; }
      const h = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
      if(h !== v.sha256) fails.push(rel(f) + ': sha256 ' + h + ', verify/sources/gw-site.json records ' + v.sha256 + ' (GW changed the page: read the changes, then record it)');
      if(v.kind === 'points') try { faction(slug); } catch(e){ fails.push(e.message); }
    }
    if(fs.existsSync(DIR)) for(const f of fs.readdirSync(DIR)) if(f.endsWith('.txt') && !seen.has(f.replace(/\.txt$/, ''))) fails.push(rel(path.join(DIR, f)) + ': not listed in verify/sources/gw-site.json');
    return fails;
  }
  return { DIR, page, faction, unit, costs, detachment, check, lc };
};

if(require.main === module){
  const ROOT = path.resolve(__dirname, '..'), G = module.exports(ROOT), slug = process.argv.slice(2).find(a => !a.startsWith('--'));
  if(slug){ console.log(JSON.stringify(G.faction(slug), null, 1)); process.exit(0); }
  const f = G.check();
  if(f.length){ console.log('FAIL gw-site: ' + f.length + ' problem(s)\n' + f.map(x => ' - ' + x).join('\n')); process.exit(1); }
  console.log('gw-site: the ' + Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/gw-site.json'), 'utf8')).pages).length + ' saved pages of GW’s rules site (points, rules updates, Core Rules, update log) are the ones verify/sources/gw-site.json records (sha256), and every points page reads');
}
