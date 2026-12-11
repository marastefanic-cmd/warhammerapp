/* verify/gw-behind.js: Wahapedia behind GW's rules site. Since 9 Dec 2026 GW's rules site (verify/gw-site.js) is the source of truth for
   points, Detachment Points, Force Dispositions and enhancement points; Wahapedia, which the gate also reads, catches up later. Where the
   two differ for a faction on GW's site (verify/sources/factions.json gwSite), the app has GW's value and the difference is declared in
   verify/deviations-gw-site.json: { kind, item (or datasheet), waha, gw, reason, evidence (the site page and line) }. A declaration
   nothing matches any more fails (Wahapedia caught up: drop it). Each gate step checks its own kinds:
     points (verify/points.js), dp and enhancement (verify/texts.js), dispositions (verify/dispositions.js).
   As a library: const B = require('./gw-behind')(ROOT, ['dp', 'enhancement']); B.differ(kind, item, waha, gw, evidence) → null (declared)
   or a failure text; B.stale() → failure texts of the kinds' declarations nothing matched; with --declare in argv, B.write() writes the
   undeclared differences of these kinds into the file (and drops the stale ones). */
'use strict';
const fs = require('fs'), path = require('path');
module.exports = function(ROOT, kinds){
  const F = path.join(ROOT, 'verify/deviations-gw-site.json');
  const all = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : [], used = new Set(), fresh = [];
  const declare = process.argv.includes('--declare');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const REASON = 'GW’s rules site of 9 Dec 2026 (which replaced the Munitorum Field Manual); Wahapedia has not caught up yet: drop this when it shows GW’s';
  function differ(kind, item, waha, gw, evidence){
    if(same(waha, gw)) return null;
    const i = all.findIndex(d => d.kind === kind && d.item === item);
    if(i >= 0 && same(all[i].waha, waha) && same(all[i].gw, gw)){ used.add(i); return null; }
    fresh.push({ kind, item, waha, gw, reason:REASON, evidence });
    return declare ? null : kind + ' ' + item + ': GW’s rules site ' + JSON.stringify(gw) + ' (' + evidence + '), Wahapedia ' + JSON.stringify(waha) + ': not declared in verify/deviations-gw-site.json (run with --declare after reading it)';
  }
  const mine = d => kinds.includes(d.kind);
  const stale = () => declare ? [] : all.map((d, i) => mine(d) && !used.has(i) ? 'verify/deviations-gw-site.json: nothing matches the ' + d.kind + ' declaration for ' + (d.item || d.datasheet) + ' (Wahapedia caught up, or GW changed it again)' : null).filter(Boolean);
  function write(){
    // (re-read: another step may have written its kinds since)
    const now = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : [];
    const keepMine = all.filter((d, i) => mine(d) && used.has(i)), others = now.filter(d => !mine(d));
    const out = others.concat(keepMine, fresh).sort((x, y) => (x.kind + '|' + (x.datasheet || x.item || '')).localeCompare(y.kind + '|' + (y.datasheet || y.item || '')));
    fs.writeFileSync(F, JSON.stringify(out, null, 1) + '\n');
    return { written:fresh.length, dropped:all.filter((d, i) => mine(d) && !used.has(i)).length };
  }
  return { differ, stale, write, declare, used:() => used.size };
};
