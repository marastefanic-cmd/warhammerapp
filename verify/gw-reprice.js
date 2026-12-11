#!/usr/bin/env node
/* verify/gw-reprice.js: a list's points at GW's prices (verify/gw-price.js: GW's rules site for a faction on it, verify/sources/factions.json
   gwSite). GW changes its points (9 Dec 2026); an owner's list keeps every choice it was exported with, and gets GW's points:
     - each unit's pts (and an attached unit's ptsNote, its parts' names kept) are GW's;
     - gwPoints names each unit whose points are not the export's: { id, unit, export, gw } (and exportNote, the export's ptsNote), the
       export's side kept from an earlier run (verify/nr.js and import.js read the export's side from it);
     - pointsUsed is GW's total;
     - illegal: a list GW's points put over its battle size's limit says so ({ kind:'points', text }), never changed or hidden (the app
       shows it on the list's header and on the picker; verify/points.js holds it to the numbers).
   A unit whose copies GW prices differently (the 3rd copy of a datasheet in another band) cannot be one entry with copies: refused, named.
   A part GW's site does not price is left as it is and named (verify/points.js fails it, or its declaration in deviations-points.json).
     node verify/gw-reprice.js [<list> …]           what would change (every list of a faction on GW's site when none is named)
     node verify/gw-reprice.js --write [<list> …]   write it into data.js (then verify/tables.js --write, which puts it in table form)
   verify/from-json.js runs it on the list it writes, so verify/reimport.js gives the same data.js. */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), DATA = path.join(ROOT, 'data.js');
const argv = process.argv.slice(2), write = argv.includes('--write'), want = argv.filter(a => !a.startsWith('--'));

function plan(D, RAW, ids){
  const PR = require('./gw-price')(D, RAW), out = [];
  for(const a of D.armies){
    if(ids.length ? !ids.includes(a.id) : !PR.siteOf(a.faction)) continue;
    const old = new Map((a.gwPoints || []).map(g => [g.id, g])), res = { id:a.id, units:[], gwPoints:[], problems:[], total:0 };
    for(const r of PR.price(a)){
      const u = r.u;
      if(r.error || r.parts.some(P => P.want == null)){ res.problems.push(u.id + ': ' + (r.error || r.parts.filter(P => P.want == null).map(P => P.part + ': ' + P.why).join('; ')) + ' (left as it is)'); res.total += u.pts * (u.copies || 1); continue; }
      const copies = u.copies || 1, nParts = r.keys.length, per = [];
      for(let c = 0; c < copies; c++) per.push(r.parts.filter(P => P.copy === c).map(P => P.want));
      if(per.some(x => JSON.stringify(x) !== JSON.stringify(per[0]))){ res.problems.push(u.id + ': GW prices its ' + copies + ' copies differently (' + per.map(x => x.join('+')).join(', ') + '): the list must hold them as separate units (not done: an owner decision)'); res.total += u.pts * copies; continue; }
      const gw = per[0].reduce((t, x) => t + x, 0);
      // (the ptsNote: each part's points, the names of the parts after the first as the note has them)
      const names = nParts > 1 ? String(u.ptsNote).split(/\s*\+\s*/).slice(1).map(x => x.replace(/\s*\d+\s*$/, '')) : [];
      const note = nParts > 1 ? per[0][0] + names.map((n, i) => ' + ' + n + ' ' + per[0][i + 1]).join('') : null;
      const was = old.get(u.id), exp = was ? was.export : u.pts, expNote = was ? was.exportNote : u.ptsNote;
      res.units.push({ id:u.id, pts:gw, ptsNote:note, from:u.pts });
      if(gw !== exp) res.gwPoints.push(Object.assign({ id:u.id, unit:u.name + (u.leads ? ' + ' + u.leads : ''), export:exp, gw }, nParts > 1 && expNote ? { exportNote:expNote } : {}));
      res.total += gw * copies;
    }
    // (and a restriction the list breaks since GW's changes, kind restriction, as builder.js builds an owner's list and verify/dispositions.js
    // checks it: written here too, for a list of a faction with no catalogue, which verify/from-json.js writes without builder.js)
    const B = require(path.join(ROOT, 'builder.js')), parts = B.hasRestrictions(D, a.faction, a.detachments || []) ? B.armyParts(D, a) : null;
    const rs = parts ? B.restrictionErrors(D, a.faction, a.detachments || [], a.battleSize, parts).map(m => B.restrictionIllegal(m)) : [];
    res.illegal = (a.illegal || []).filter(x => x.kind !== 'points' && x.kind !== 'restriction').concat(rs);
    if(a.points && res.total > a.points) res.illegal.unshift({ kind:'points', text:'The list’s units cost ' + res.total + ' pts at GW’s points, over the ' + a.battleSize + ' limit of ' + a.points + ' pts (Core Rules 25.03).' });
    out.push(res);
  }
  return out;
}

const lit = v => JSON.stringify(v).replace(/"([A-Za-z_$][\w$]*)":/g, '$1:').replace(/'/g, "\\'").replace(/"((?:[^"\\]|\\.)*)"/g, (m, x) => "'" + x.replace(/\\"/g, '"') + "'");
function apply(src, res){
  const s0 = src.indexOf("{\n  id:'" + res.id + "',"); if(s0 < 0) throw new Error('data.js: no list ' + res.id);
  const e0 = src.indexOf('\n}', s0); let blk = src.slice(s0, e0);
  blk = blk.replace(/pointsUsed:\d+/, 'pointsUsed:' + res.total);
  for(const u of res.units){
    const i = blk.indexOf("\n      id:'" + u.id + "',"); if(i < 0) throw new Error('data.js: ' + res.id + ' has no unit ' + u.id);
    const j = blk.indexOf('\n      models:', i), head = blk.slice(i, j < 0 ? blk.indexOf('\n    }', i) : j);
    let h = head.replace(/\bpts:\d+/, 'pts:' + u.pts);
    if(u.ptsNote != null) h = h.replace(/ptsNote:'[^']*'/, 'ptsNote:' + lit(u.ptsNote));
    blk = blk.slice(0, i) + h + blk.slice(i + head.length);
  }
  // the army's gwPoints and illegal: one line each before its units (verify/tables.js --write puts them in table form)
  blk = blk.replace(/\n  gwPoints:\[[\s\S]*?\n?  \],|\n  gwPoints:\[[^\n]*\],/, '').replace(/\n  illegal:\[[\s\S]*?\n?  \],|\n  illegal:\[[^\n]*\],/, '');
  const at = blk.indexOf('\n  units:[');
  const add = (res.gwPoints.length ? '\n  gwPoints:' + lit(res.gwPoints) + ',' : '') + (res.illegal.length ? '\n  illegal:' + lit(res.illegal) + ',' : '');
  blk = blk.slice(0, at) + add + blk.slice(at);
  return src.slice(0, s0) + blk + src.slice(e0);
}

if(require.main === module){
  const { loadData } = require('./lib'), D = loadData(DATA);
  const RAW = (() => { const w = {}; new Function('window', fs.readFileSync(DATA, 'utf8').replace(/\nreturn \{ version:VERSION,/, '\nreturn { RAW:{ ARMIES }, version:VERSION,'))(w); return w.WH_DATA.RAW.ARMIES; })();
  const P = plan(D, RAW, want);
  let src = fs.readFileSync(DATA, 'utf8'), changed = 0;
  for(const r of P){
    const a = D.armies.find(x => x.id === r.id), ch = r.units.filter(u => u.pts !== u.from);
    const same = JSON.stringify(a.gwPoints || []) === JSON.stringify(r.gwPoints) && JSON.stringify(a.illegal || []) === JSON.stringify(r.illegal) && a.pointsUsed === r.total && !ch.length;
    console.log(r.id + ': ' + a.pointsUsed + ' → ' + r.total + ' pts' + (ch.length ? '; ' + ch.map(u => u.id + ' ' + u.from + '→' + u.pts).join(', ') : '') + (r.illegal.length ? '; ILLEGAL: ' + r.illegal.map(x => x.text).join(' ') : '') + (r.problems.length ? '\n  ' + r.problems.join('\n  ') : ''));
    if(write && !same){ src = apply(src, r); changed++; }
  }
  if(write && changed){ fs.writeFileSync(DATA, src);
    const t = spawnSync(process.execPath, [path.join(ROOT, 'verify/tables.js'), '--write'], { cwd:ROOT, encoding:'utf8' });
    if(t.status !== 0){ console.error(t.stdout + t.stderr); process.exit(1); }
    console.log('data.js: ' + changed + ' list(s) repriced'); }
}
module.exports = { plan, apply };
