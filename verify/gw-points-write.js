#!/usr/bin/env node
/* verify/gw-points-write.js <faction> [--write]: a faction's points as GW's rules site gives them (verify/gw-site.js; the faction's page,
   verify/sources/factions.json gwSite), written where data.js and the faction's catalogue hold them:
     - each catalogue row's points (verify/sources/catalog/<faction>.json datasheets[*].points: its unit costs and "per <item>" wargear
       costs as the site prints them), then verify/tables.js --write puts them in DATASHEETS;
     - each detachment's Detachment Points and each enhancement's points (data.js FACTIONS, and the catalogue's detachments and
       detachmentRows where it has them);
     - each detachment's Force Dispositions (verify/dispositions.js --write, which reads GW's site for a faction on it);
     - the faction's lists: verify/gw-reprice.js --write (each unit's points, gwPoints, pointsUsed, illegal).
   Without --write it prints what would change. A detachment, enhancement or catalogue row the site does not print is named and left as it
   is (the gate then fails on it, never silently). */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), DATA = path.join(ROOT, 'data.js');
const fac = process.argv[2], write = process.argv.includes('--write');
const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/factions.json'), 'utf8'));
if(!fac || !FJ[fac]) { console.error('usage: node verify/gw-points-write.js <faction> [--write]'); process.exit(2); }
const slug = FJ[fac].gwSite; if(!slug){ console.error(fac + ': no gwSite in verify/sources/factions.json'); process.exit(2); }
const GS = require('./gw-site')(ROOT), { loadData } = require('./lib'), D = loadData(DATA), F = D.factions[fac];
const names = FJ[fac].gwSiteNames || {}, lc = GS.lc, out = [], missing = [];
const stable = v => JSON.stringify(v);
// 1. catalogue rows
const CF = path.join(ROOT, 'verify/sources/catalog', fac + '.json'), cat = fs.existsSync(CF) ? JSON.parse(fs.readFileSync(CF, 'utf8')) : null;
if(cat) for(const [k, R] of Object.entries(cat.datasheets)){
  const sl = (FJ[fac].gwSitePage || {})[R.name] || slug, c = GS.costs(sl, names[R.name] || R.name);   // (gwSitePage: another page of the site prices it)
  if(!c){ missing.push('catalogue row ' + k + ' (' + R.name + '): not on GW’s site page ' + sl); continue; }
  if(stable(c) !== stable(R.points)){ out.push('points ' + k + ': ' + stable(R.points) + ' → ' + stable(c)); R.points = c; }
}
// 2. detachments and enhancements (data.js text, and the catalogue's detachments / detachmentRows)
let src = fs.readFileSync(DATA, 'utf8');
const F0 = src.indexOf('const FACTIONS = {'), fStart = [src.indexOf('\n  ' + fac + ': {', F0), src.indexOf("\n  '" + fac + "': {", F0)].filter(x => x >= 0).sort((a, b) => a - b)[0] ?? -1;
if(fStart < 0) throw new Error('data.js: no faction ' + fac);
const fEnd = (() => { const m = /\n  (?:'[a-z-]+'|[a-z]+): \{\n    name:/g; m.lastIndex = fStart + 5; const r = m.exec(src); const e = src.indexOf('\n};', fStart); return r && r.index < e ? r.index : e; })();
let fsrc = src.slice(fStart, fEnd);
for(const [id, d] of Object.entries(F.detachments)){
  const sd = GS.detachment(slug, d.name) || (d.nr && GS.detachment(slug, d.nr)) || (d.waha && GS.detachment(slug, d.waha));
  if(!sd){ missing.push('detachment ' + d.name + ': not on GW’s site page ' + slug); continue; }
  const a = fsrc.indexOf("\n      '" + id + "': {"); if(a < 0){ missing.push('detachment ' + id + ': its block not found in data.js'); continue; }
  const b = (() => { const m = /\n      '[a-z0-9-]+': \{/g; m.lastIndex = a + 5; const r = m.exec(fsrc); return r ? r.index : fsrc.length; })();
  let blk = fsrc.slice(a, b);
  if(d.dp !== sd.dp){ out.push('dp ' + d.name + ': ' + d.dp + ' → ' + sd.dp); blk = blk.replace(/(name:'[^']*'(?:, nr:'[^']*')?(?:, waha:'[^']*')?, dispositions:\[[^\]]*\], dp:)\d+/, '$1' + sd.dp); }
  for(const e of d.enhancements || []){
    const k = x => lc(String(x).replace(/\s*\(aura\)$/i, '')), se = sd.enhancements.find(x => lc(x.name) === lc(e.name)) || sd.enhancements.find(x => k(x.name) === k(e.name)) || (e.nr && sd.enhancements.find(x => lc(x.name) === lc(e.nr)));
    if(!se){ missing.push('enhancement ' + d.name + ' / ' + e.name + ': not on GW’s site (' + sd.enhancements.map(x => x.raw).join(', ') + ')'); continue; }
    if(e.pts !== se.pts){ out.push('enhancement ' + d.name + ' / ' + e.name + ': ' + e.pts + ' → ' + se.pts);
      const esc = String(e.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "\\\\'");
      const re = new RegExp("(\\{ name:'" + esc + "'(?:, nr:'[^']*')?[^\\n]*?, pts:)" + e.pts + '\\b');
      if(!re.test(blk)){ missing.push('enhancement ' + e.name + ': its pts not found in data.js'); continue; }
      blk = blk.replace(re, '$1' + se.pts); }
    if(!!e.upgrade !== se.upgrade) missing.push('enhancement ' + d.name + ' / ' + e.name + ': GW’s site ' + (se.upgrade ? 'marks it (Upgrade)' : 'does not mark it (Upgrade)') + ', data.js ' + (e.upgrade ? 'does' : 'does not') + ' (not written: read it)');
  }
  for(const se of sd.enhancements) if(!(d.enhancements || []).some(e => lc(e.name) === lc(se.name) || lc(String(e.name).replace(/\s*\(aura\)$/i, '')) === lc(se.name.replace(/\s*\(aura\)$/i, '')) || (e.nr && lc(e.nr) === lc(se.name)))) missing.push('enhancement ' + d.name + ' / ' + se.raw + ': on GW’s site, not in data.js');
  fsrc = fsrc.slice(0, a) + blk + fsrc.slice(b);
  if(cat){ const ORDER = require('./dispositions').ORDER, disp = ORDER.filter(o => sd.dispositions.includes(o.toUpperCase()));
    for(const x of cat.detachments || []) if(lc(x.name) === lc(d.name)){ if(x.dp != null) x.dp = sd.dp; if(x.dispositions) x.dispositions = disp; }
    const r = (cat.detachmentRows || {})[id]; if(r){ r.dp = sd.dp; if(r.dispositions) r.dispositions = disp; for(const e of r.enhancements || []){ const se = sd.enhancements.find(x => lc(x.name) === lc(e.name)); if(se) e.pts = se.pts; } } }
}
src = src.slice(0, fStart) + fsrc + src.slice(fEnd);
console.log(fac + ': ' + out.length + ' changes\n' + out.map(x => '  ' + x).join('\n') + (missing.length ? '\nnot written (read them):\n' + missing.map(x => '  ' + x).join('\n') : ''));
if(!write) process.exit(0);
fs.writeFileSync(DATA, src);
if(cat) fs.writeFileSync(CF, JSON.stringify(cat, null, 1) + '\n');
const run = (...a) => { const r = spawnSync(process.execPath, a.map((x, i) => i ? x : path.join(ROOT, x)), { cwd:ROOT, encoding:'utf8' }); console.log((r.stdout + r.stderr).trim().split('\n').slice(-3).join('\n')); return r.status; };
run('verify/tables.js', '--write');
run('verify/dispositions.js', '--write');
run('verify/gw-reprice.js', '--write', ...D.armies.filter(a => a.faction === fac).map(a => a.id));
