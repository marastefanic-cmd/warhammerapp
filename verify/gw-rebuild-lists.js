#!/usr/bin/env node
/* verify/gw-rebuild-lists.js [<list> …]: a catalogued faction's built-in list again as builder.js builds it from its New Recruit export and
   data.js's tables (as verify/from-json.js's last step does, builtIn: a list GW's points put over its limit says so), its source line kept;
   for when the tables changed under it (GW's datasheet changes of 9 Dec 2026: verify/gw-dec9-rows.js). Then verify/tables.js --write,
   verify/derive.js --write, verify/effects-migrate.js --write and verify/build-index.js --write, as verify/from-json.js runs them.
   No list named: every list of a catalogued faction that has an export. */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), DATA = path.join(ROOT, 'data.js');
const loadRaw = () => { const w = {}; new Function('window', fs.readFileSync(DATA, 'utf8').replace(/\nreturn \{ version:VERSION,/, '\nreturn { RAW:{ ARMIES }, version:VERSION,'))(w); return w.WH_DATA; };
const E = require('../effects.js'); globalThis.WH_EFFECTS = E;
const B = require('../builder.js'), { lit } = require('./waha-words').writer;
const run = (...a) => { const r = spawnSync(process.execPath, a.map((x, i) => i ? x : path.join(ROOT, x)), { cwd:ROOT, encoding:'utf8' }); return (r.stdout + r.stderr).trim().split('\n').pop(); };
let D = loadRaw();
const want = process.argv.slice(2).filter(a => !a.startsWith('--'));
const lists = D.RAW.ARMIES.filter(a => B.catalogued(D, a.faction) && fs.existsSync(path.join(ROOT, 'verify/sources/nr-json', a.id + '.json')) && (!want.length || want.includes(a.id))).map(a => a.id);
console.log(run('verify/build-index.js', '--write'));
D = loadRaw();
let src = fs.readFileSync(DATA, 'utf8'), n = 0;
for(const id of lists){
  const have = D.RAW.ARMIES.find(a => a.id === id), j = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/nr-json', id + '.json'), 'utf8'));
  const r = B.build(j, D, { id, builtIn:true, ownerList:true });
  if(!r.ok){ console.log(id + ': builder.js refuses it: ' + r.errors.join('; ')); continue; }
  const built = Object.assign({}, r.army, { source:have.source });
  if(JSON.stringify(built) === JSON.stringify(have)){ console.log(id + ': the same'); continue; }
  const s0 = src.indexOf("{\n  id:'" + id + "',"), e0 = src.indexOf('\n},\n', s0);
  src = src.slice(0, s0) + lit(built) + src.slice(e0 + 2); n++;
  console.log(id + ': rebuilt');
}
if(n){ fs.writeFileSync(DATA, src);
  for(const s of [['verify/tables.js', '--write'], ['verify/derive.js', '--write'], ['verify/effects-migrate.js', '--write'], ['verify/build-index.js', '--write']]) console.log(run(...s)); }
