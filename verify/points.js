#!/usr/bin/env node
/* verify/points.js: the gate step points. Every list unit's points are GW's: for a faction whose GW rules-site page is saved
   (verify/sources/factions.json gwSite, the page verify/sources/gw-site.json records; read by verify/gw-site.js), the site's points
   (GW's source of truth for points since 9 Dec 2026: "YOUR UNIT COSTS" / "YOUR 1ST TO 2ND UNITS COST" / "YOUR 3RD + UNIT COSTS", each
   unit size priced; WARGEAR OPTIONS "per <item> N"); for any other faction, its datasheet page on Wahapedia (verify/catalog.js gwCosts).
   For each unit of each list (a reference sheet has no points), each part of it (an attached unit's parts by its ptsNote,
   "<leader> + <Bodyguard> <pts>"):
     the part's points, less the enhancement it bears (the list's detachments' rows: an enhancement on its bearer's part, an Upgrade on
     the bodyguard), are GW's price for that copy of the datasheet in the list (the k-th unit of it, in the list's order) and its
     number of models (the models lines whose model is a profile or UNIT COMPOSITION line of that datasheet), plus each "per <item> N"
     row for every such item the part's models lines carry (an item of that name, or a bundle naming it, names in the singular:
     builder.js wargearOf, the in-app build's own matcher). An allied unit's price is the "Assigned Agent" one where GW prints both
     (the site's "EVERY MODEL HAS THE IMPERIUM KEYWORD" section, Wahapedia's "Assigned Agents" heading).
   A list whose points are GW's where its export's are not names both (ARMIES gwPoints, verify/nr.js holds the export's side), and a
   list GW's points put over its battle size's limit says so (ARMIES illegal): both are checked here against the prices.
   A difference fails, unless verify/deviations-points.json declares it ({ list, unit, part, app, gw, reason, evidence }); a declaration
   nothing matches fails. A part whose page or price cannot be read fails too (never passed in silence).
   Wahapedia behind GW: for a faction on GW's site, every DATASHEETS row's costs on the site are compared with its Wahapedia page; each
   difference is declared in verify/deviations-gw-site.json ({ kind:'points', datasheet, waha, gw, reason, evidence: the site page and
   line }), so that it is dropped when Wahapedia catches up (a declaration nothing matches fails).
     node verify/points.js             writes verify/out/points.json
     node verify/points.js --declare   writes the Wahapedia-behind declarations of the points into verify/deviations-gw-site.json
   VERIFY_CACHE=<dir>: read the pages from another cache (verify/currency.js: today's pages). */
'use strict';
const fs = require('fs'), path = require('path');
const { ROOT, loadData, readJSON, writeJSON } = require('./lib');
const CAT = require('./catalog');
const D = loadData();
const RAW = (() => { const w = {}; new Function('window', fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8').replace(/\nreturn \{ version:VERSION,/, '\nreturn { RAW:{ ARMIES }, version:VERSION,'))(w); return w.WH_DATA.RAW.ARMIES; })();
const DEVF = path.join(ROOT, 'verify/deviations-points.json'), DEVS = readJSON(DEVF, []), used = new Set();
const PR = require('./gw-price')(D, RAW), { siteOf, siteFor, siteName, wahaCosts, GS, lc } = PR;
const fails = [], notes = [], counts = { parts:0, copies:0, wargear:0, lists:0 };
for(const a of D.armies){
  counts.lists++;
  for(const r of PR.price(a)){
    const u = r.u, where = a.id + '/' + u.id, copies = u.copies || 1;
    if(r.error){ fails.push(where + ': ' + r.error); continue; }
    for(const P of r.parts){
      counts.parts++; counts.wargear += P.took.length;
      const have = r.pp[P.pi], dev = DEVS.findIndex(d => d.list === a.id && d.unit === u.id && d.part === P.part);
      const differ = (gw, why) => { if(dev >= 0 && DEVS[dev].app === have && String(DEVS[dev].gw) === String(gw)){ used.add(dev); notes.push(where + ' · ' + P.part + ': declared'); return; }
        fails.push(where + ' · ' + P.part + (copies > 1 ? ' (copy ' + (P.copy + 1) + ')' : '') + ': ' + have + ' pts' + (P.enh ? ' with its ' + P.enh + '-pt enhancement' : '') + ', ' + why); };
      if(P.want == null){ differ(null, P.why); continue; }
      counts.copies++;
      if(P.want !== have) differ(P.want - P.enh, P.say);
    }
  }
}
// a list's points as GW prices them (gwPoints: the export's where they differ; pointsUsed GW's total) and its limit (illegal: over it)
for(const a of D.armies){
  const total = a.units.reduce((t, u) => t + (u.ref ? 0 : (u.pts || 0) * (u.copies || 1)), 0);
  if(total !== a.pointsUsed) fails.push(a.id + ': pointsUsed ' + a.pointsUsed + ', its units add up to ' + total);
  for(const g of a.gwPoints || []){ const u = a.units.find(x => x.id === g.id);
    if(!u) fails.push(a.id + ': gwPoints names unit ' + g.id + ', which the list does not have');
    else if(u.pts !== g.gw) fails.push(a.id + '/' + g.id + ': gwPoints gives GW’s ' + g.gw + ' pts, the unit has ' + u.pts);
    else if(g.export === g.gw) fails.push(a.id + '/' + g.id + ': gwPoints names the same points twice (' + g.gw + ')'); }
  const over = (a.illegal || []).filter(x => x.kind === 'points');
  if(a.points && total > a.points){ const want = 'The list’s units cost ' + total + ' pts at GW’s points, over the ' + a.battleSize + ' limit of ' + a.points + ' pts (Core Rules 25.03).';
    if(over.length !== 1 || over[0].text !== want) fails.push(a.id + ': over its limit, and its illegal entry (kind points) does not say “' + want + '”'); }
  else if(over.length) fails.push(a.id + ': within its limit (' + total + ' of ' + a.points + ' pts), yet an illegal entry says it is over');
}
// Wahapedia behind GW's site: every DATASHEETS row of a faction on GW's site, its site costs against its Wahapedia page
const BEHIND = require('./gw-behind')(ROOT, ['points']);
counts.wahaBehind = 0;
for(const [k, S] of Object.entries(D.datasheets)){
  const slug = siteFor(S.faction, S.name); if(!slug) continue;
  const u = GS.unit(slug, siteName(S.faction, S.name)), w = wahaCosts(S, S.faction);
  if(!u || !w || !w.g) continue;
  counts.wahaBehind++;
  // (wargear names as each prints them: GW's site "Macro plasma incinerator", Wahapedia "Macro Plasma Incinerator")
  const text = c => CAT.costsText({ costs:c.costs, wargear:(c.wargear || []).map(x => ({ name:lc(x.name), pts:x.pts })).sort((x, y) => x.name.localeCompare(y.name)) });
  const f = BEHIND.differ('points', k, text(w.g), text(GS.costs(slug, siteName(S.faction, S.name))), GS.faction(slug).file + ':' + u.line + ' (' + u.name + ')');
  if(f) fails.push(f);
}
fails.push(...BEHIND.stale());
if(BEHIND.declare){ const r = BEHIND.write(); console.log('verify/deviations-gw-site.json: ' + r.written + ' points declarations written, ' + r.dropped + ' dropped'); }
DEVS.forEach((d, i) => { if(!used.has(i)) fails.push('verify/deviations-points.json: nothing matches the declaration for ' + d.list + '/' + d.unit + ' · ' + d.part); });
writeJSON(process.env.VERIFY_OUT ? path.resolve(process.env.VERIFY_OUT, 'points.json') : path.join(ROOT, 'verify/out/points.json'), { checked:counts, declared:used.size, failures:fails });
if(fails.length){ console.log('FAIL points: ' + fails.length + ' problem(s)\n' + fails.map(x => ' - ' + x).join('\n')); process.exit(1); }
console.log('points: the points of ' + counts.copies + ' unit parts in ' + counts.lists + ' lists (each copy; an attached unit’s parts by its ptsNote), less their enhancements, are GW’s costs on their datasheet pages for that copy and unit size, with ' + counts.wargear + ' “per <item>” wargear costs' + (used.size ? '; ' + used.size + ' declared' : '') + '; ' + counts.wahaBehind + ' datasheets of the factions on GW’s site compared with Wahapedia (' + BEHIND.used() + ' differences declared: Wahapedia behind GW)');
