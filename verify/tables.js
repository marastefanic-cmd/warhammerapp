#!/usr/bin/env node
/* verify/tables.js: data.js as tables (docs/tables.md).
   A list's unit entry names its datasheet (DATASHEETS, one per faction + datasheet name) and holds only what the list
   chose: models, wargear, points, enhancement, warlord, attachment, copies, its notes and footnotes. The datasheet holds
   the datasheet's facts: stats, weapon profiles, abilities and their texts, keywords, core-rule line. data.js resolves the
   entries at load (resolveArmies, written into data.js from RESOLVER below), so the app sees each unit as it always did.

     node verify/tables.js               the gate: data.js is in table form exactly as --write would write it (a list
                                         added in the old form, a stale RULE_OPTIONS / GRANTS, fail), every column is in
                                         verify/columns.json; writes verify/out/tables.md (the datasheet conflicts)
     node verify/tables.js --fingerprints   the gate: every AI-written column (gist and the placement summaries sumAtk, sumDef, sumSt, sumFoe, sumOv) and every reading (mods, aura,
                                         guard; a rule's, stratagem's or ability's reading columns, READ_COLS) carries the
                                         fingerprint of the text it was written or read from, and that text has not changed
     node verify/tables.js --write       converts data.js: every unit entry written in full (the old form, as
                                         import-nr.js writes a list) becomes a reference to its datasheet; DATASHEETS,
                                         RULE_OPTIONS, GRANTS and the resolver are written again, and every reading goes
                                         to the row of the rule it reads (DATASHEETS, the FACTIONS row of an army or
                                         detachment rule or an enhancement; the list's own, and a reading two lists have
                                         otherwise, on the entry). Re-runnable: the same data.js gives the same file.
     node verify/tables.js --expand      writes data.js back in the old form (every unit in full, no DATASHEETS), the form
                                         the text-editing tools (write-grants.js, army-blocks.js) work on; --write after
     node verify/tables.js --stamp       writes the fingerprint of every gist / def / reading that has none (after
                                         checking it against its text); --restamp also replaces the stale ones (after
                                         a person has read it again from the new text)
   Where two lists' copies of one datasheet differ in a datasheet fact, the datasheet leaves that fact out and each list
   keeps its own value in `over` on its entry or row, until the owner decides (verify/out/tables.md lists them). The same
   for a reading: two lists reading one ability otherwise keep theirs on their entries (verify/out/tables.md, Reading
   conflicts). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { parse, lit, key, q } = require('./literal');
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data.js');

const ROWS = ['stats', 'ranged', 'melee', 'abilities'];
// a datasheet's facts on the unit itself (with the rows above); everything else on a unit entry is the list's
const DS_UNIT = ['name', 'role', 'rules', 'kw', 'kwOnly', 'partialRules', 'srcNote'];
const STAT_FIELDS = ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InSv', 'base'];
// a faction catalogue's columns (verify/from-bsdata.js, docs/catalog.md): on DATASHEETS, not copied onto a list's units
// (GW's points per model count, composition and wargear choices; loadout: GW's WARGEAR OPTIONS as verify/waha-loadout.js reads them, a
// catalogue from verify/from-waha.js; aiStatus: 'not-read' on a row no list has, whose AI layers, readings and When targeted lines, are
// not written yet)
const CAT_COLS = ['points', 'composition', 'options', 'loadout', 'aiStatus'];
// the catalogue rows (verify/sources/catalog/<faction>.json, written by verify/from-bsdata.js --write), by DATASHEETS id
function catalogRows(){
  const dir = path.join(ROOT, 'verify/sources/catalog'), out = new Map();
  if(!fs.existsSync(dir)) return out;
  for(const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()){
    const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for(const [id, row] of Object.entries(c.datasheets || {})) out.set(id, row);
  }
  return out;
}
// the rows the owner's built-in lists held, kept after the lists left the app (verify/sources/rows/<faction>.json, 11 Dec 2026: the owner's
// "lists only, keep factions"): each as a list's row was, read, at GW's 9 Dec 2026 state
function keptRows(){
  const dir = path.join(ROOT, 'verify/sources/rows'), out = new Map();
  if(!fs.existsSync(dir)) return out;
  for(const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()){
    const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for(const [id, row] of Object.entries(c.datasheets || {})) out.set(id, row);
  }
  return out;
}
// the unit database (the owner's ruling of 18 Dec 2026: “that should be in the unit database. In no scenario ever do inbuilt lists impact
// that”): verify/sources/rows/<faction>.json holds every read DATASHEETS row (no aiStatus) of a faction whose catalogue is not read
// (verify/catalog-armies.js readFactions), its summaries (sumAtk, sumDef, sumSt, sumFoe, sumOv with their fingerprints) and labels
// included, as --write wrote it. --write adds a row there whenever a list holds it, and refreshes it while one does; it never takes one out.
// A row no list holds is that file's (keptRows, above), so a list that drops a unit, or a list removed, cannot drop the row's summaries;
// the gate (ledgerFails) fails where DATASHEETS and the file part
const LEDGER_DIR = () => path.join(ROOT, 'verify/sources/rows');
const LEDGER_SKIP = ['points', 'composition', 'options', 'loadout', 'aiStatus'];   // (the catalogue's columns: verify/sources/catalog's)
const LEDGER_AB = ['sumAtk', 'sumAtkOf', 'sumDef', 'sumDefOf', 'sumSt', 'sumStOf', 'sumFoe', 'sumFoeOf', 'sumOv', 'sumOvOf', 'tag', 'ph', 'turn', 'turns'];
const ledgerRow = row => { const o = {}; for(const k of Object.keys(row)) if(!LEDGER_SKIP.includes(k)) o[k] = JSON.parse(JSON.stringify(row[k])); return o; };
const ledgerFaction = f => !require('./catalog-armies').readFactions().includes(f);
const ledgerFile = f => path.join(LEDGER_DIR(), f + '.json');
const LEDGER_ABOUT = 'The unit database of the faction (the owner, 18 Dec 2026: “that should be in the unit database. In no scenario ever do inbuilt lists impact that”): every read DATASHEETS row of the faction, its facts, summaries (with their fingerprints) and labels, as verify/tables.js --write wrote it; the catalogue’s columns (points, composition, options, loadout) are verify/sources/catalog’s. --write adds a row here whenever a list holds it and refreshes it while one does, and never takes one out; a row no list holds is kept in DATASHEETS from here (its catalogue’s columns from verify/sources/catalog), so a built-in list that drops a unit, or is removed, cannot drop the row or its summaries. The gate (verify/tables.js) fails where DATASHEETS and this file part. The first rows are those of the lists removed on 11 Dec 2026 (DATASHEETS at c8d8df2, at GW’s 9 Dec 2026 state).';
// the read rows a list holds now (the rows --write refreshes), from data.js's text
function ledgerHeld(src){
  const R = read(src), S = R.S ? R.S.value : {}, held = new Set(R.A.value.flatMap(a => a.units.flatMap(u => [].concat(u.ds || []))));
  return Object.entries(S).filter(([id, row]) => held.has(id) && !row.aiStatus && ledgerFaction(row.faction));
}
function writeLedger(src){
  const byF = new Map(), changed = [];
  for(const [id, row] of ledgerHeld(src)){ if(!byF.has(row.faction)) byF.set(row.faction, []); byF.get(row.faction).push([id, row]); }
  for(const [f, rows] of byF){
    const file = ledgerFile(f), c = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { faction:f, datasheets:{} };
    let n = 0;
    for(const [id, row] of rows){ const v = ledgerRow(row); if(c.datasheets[id] && ledgerLosses(id, c.datasheets[id], v).length) continue; if(stable(c.datasheets[id]) !== stable(v)){ c.datasheets[id] = v; n++; } }
    if(!n && c._about === LEDGER_ABOUT) continue;
    const out = { _about:LEDGER_ABOUT, faction:f, from:c.from || 'verify/tables.js --write', datasheets:c.datasheets };
    fs.mkdirSync(LEDGER_DIR(), { recursive:true }); fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n'); changed.push(f + ' ' + n);
  }
  return changed;
}
// the gate: every read row a list holds is in the unit database as DATASHEETS has it, and every row there is read in DATASHEETS with the
// file's summaries and labels (a list change that would drop them fails here, never silently)
// a Rules line with every entry of the unit database's kept: each missing one after the entry before it there (its order), else first
function mergeRules(now, db){
  const out = now.slice();
  db.forEach((r, i) => { if(out.includes(r)) return; let at = 0; for(let j = i - 1; j >= 0; j--){ const k = out.indexOf(db[j]); if(k >= 0){ at = k + 1; break; } } out.splice(at, 0, r); });
  return out;
}
// what a new row would take out of its unit database row: a Rules line entry, a weapon, a weapon's keyword or a characteristic of its
// profile (the review of 18 Dec 2026, n1218-2|ledger-weapon-keywords: a list taking [BLAST] off the Exocrine's bio-plasmic cannon), an
// ability, an ability's summary or label (an ability's only where its GW text is the same: a changed text, another fingerprint, voids
// them), unless verify/sources/rows-removals.json records the removal with its reason
const LEDGER_REMOVALS = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/rows-removals.json'), 'utf8')).removals || []; } catch(e){ return []; } };
function ledgerLosses(id, old, now){
  const out = [], names = k => new Set((now[k] || []).map(r => r.name + '\0' + (r.group || '')));
  for(const r of old.rules || []) if(!(now.rules || []).includes(r)) out.push('the Rules line entry ' + r);
  for(const k of ['ranged', 'melee']){ const h = names(k);
    for(const r of old[k] || []){ if(!h.has(r.name + '\0' + (r.group || ''))){ out.push('the ' + k + ' weapon ' + r.name); continue; }
      const w = (now[k] || []).find(x => x.name === r.name && (x.group || '') === (r.group || ''));
      for(const kw of r.kw || []) if(!(w.kw || []).includes(kw)) out.push('the ' + k + ' weapon ' + r.name + '’s keyword ' + kw);
      for(const f of Object.keys(r)) if(f !== 'kw' && r[f] != null && r[f] !== '' && (w[f] == null || w[f] === '')) out.push('the ' + k + ' weapon ' + r.name + '’s ' + f); } }
  for(const a of old.abilities || []){
    const b = (now.abilities || []).find(x => x.name === a.name);
    if(!b){ out.push('the ability ' + a.name); continue; }
    if(fp(a.text || '') !== fp(b.text || '')) continue;
    for(const k of LEDGER_AB) if(a[k] !== undefined && stable(a[k]) !== stable(b[k])) out.push('the ability ' + a.name + '’s ' + k);
  }
  const ok = LEDGER_REMOVALS().filter(x => x.datasheet === id && x.reason);
  return out.filter(w => !ok.some(x => x.what === w));
}
// what a new row would add to its unit database row that the datasheet has not: a weapon (a list's weapon of another name, the review
// of 18 Dec 2026, n1218-2|list-adds-weapon: the Exocrine's “Powerful limbs” renamed “Powerful limb” on a list). The owner's ruling (18 Dec
// 2026): built-in lists never add or remove anything from the unit database; a weapon a datasheet gains comes from GW's datasheet, its row
// written from it
function ledgerAdds(id, old, now){
  const out = [], names = k => new Set((old[k] || []).map(r => r.name + '\0' + (r.group || '')));
  for(const k of ['ranged', 'melee']){ const h = names(k); for(const r of now[k] || []) if(!h.has(r.name + '\0' + (r.group || ''))) out.push('the ' + k + ' weapon ' + r.name); }
  return out;
}
// (the list units holding a datasheet whose rows name a weapon: "the Exocrine of Norns go Choo Choo")
function ledgerHolders(src, id, weapon){
  const R = read(src), out = [];
  for(const a of R.A.value) for(const u of a.units) if([].concat(u.ds || []).includes(id)){
    const rows = [].concat(u.ranged || [], u.melee || []);
    if(!rows.length || rows.some(r => (typeof r === 'string' ? r : r && r.name) === weapon)) out.push((u.name || ((R.S || { value:{} }).value[id] || {}).name || u.id) + ' (' + u.id + ') of ' + a.name); }
  return out;
}
const ledgerAddFails = src => { const K = keptRows(); return ledgerHeld(src).flatMap(([id, row]) => K.has(id) ? ledgerAdds(id, K.get(id), ledgerRow(row)).map(w => {
  const wn = w.replace(/^the (?:ranged|melee) weapon /, ''), by = ledgerHolders(src, id, wn);
  return 'a list would add ' + w + ' to the unit database row ' + id + ' (verify/sources/rows/' + row.faction + '.json), which its datasheet does not have' + (by.length ? ': the unit ' + by.join(', the unit ') : '') + ' (a weapon of another name than GW’s?)'; }) : []); };
// (and a list change cannot take anything out of a row, nor add a weapon to it: the cases, on the unit database's own rows)
function ledgerLossFixture(src){
  const out = [], K = keptRows(), ht = K.get('tyranids/hive-tyrant');
  if(!ht) return ['the unit database has no tyranids/hive-tyrant row (the loss cases are written on it)'];
  const cut = JSON.parse(JSON.stringify(ht)), sumAb = (ht.abilities || []).find(a => a.sumAtk);
  cut.rules = cut.rules.filter(r => r !== 'Blast'); cut.ranged = cut.ranged.slice(1); cut.abilities = cut.abilities.filter(a => a !== cut.abilities.find(x => x.name === 'Tactical Leader'));
  if(sumAb){ const b = cut.abilities.find(a => a.name === sumAb.name); delete b.sumAtk; }
  const got = ledgerLosses('tyranids/hive-tyrant', ht, cut), want = ['the Rules line entry Blast', 'the ranged weapon ' + ht.ranged[0].name, 'the ability Tactical Leader'].concat(sumAb ? ['the ability ' + sumAb.name + '’s sumAtk'] : []);
  if(stable(got) !== stable(want)) out.push('ledgerLosses: a row with its Blast, first weapon, Tactical Leader and a summary taken out gives ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  if(sumAb){ const ch = JSON.parse(JSON.stringify(ht)), b = ch.abilities.find(a => a.name === sumAb.name); b.text = b.text + ' (changed)'; delete b.sumAtk;
    if(ledgerLosses('tyranids/hive-tyrant', ht, ch).length) out.push('ledgerLosses: a summary whose GW text changed is reported lost'); }
  // (a weapon keyword taken out, the Exocrine's bio-plasmic cannon without [BLAST], and a characteristic, its AP: each reported)
  { const ex = K.get('tyranids/exocrine'), w0 = ex && (ex.ranged || []).find(w => (w.kw || []).includes('BLAST'));
    if(!w0) out.push('the unit database has no tyranids/exocrine row with a [BLAST] weapon (the keyword loss case is written on it)');
    else { const c = JSON.parse(JSON.stringify(ex)), w = c.ranged.find(x => x.name === w0.name && (x.group || '') === (w0.group || '')); w.kw = w.kw.filter(k => k !== 'BLAST'); delete w.AP;
      const got = ledgerLosses('tyranids/exocrine', ex, c), want = ['the ranged weapon ' + w0.name + '’s keyword BLAST', 'the ranged weapon ' + w0.name + '’s AP'];
      if(stable(got) !== stable(want)) out.push('ledgerLosses: the Exocrine’s ' + w0.name + ' without [BLAST] and its AP gives ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
      // (a list's weapon of another name, "Powerful limb" for GW's "Powerful limbs": an addition, refused, and the old name a loss)
      const r = JSON.parse(JSON.stringify(ex)), m = (r.melee || [])[0];
      if(!m) out.push('the unit database has no tyranids/exocrine melee weapon (the addition case is written on it)');
      else { const nm = m.name.replace(/s$/, '') === m.name ? m.name + 's' : m.name.replace(/s$/, ''); m.name = nm;
        const add = ledgerAdds('tyranids/exocrine', ex, r), lost = ledgerLosses('tyranids/exocrine', ex, r);
        if(stable(add) !== stable(['the melee weapon ' + nm]) || !lost.includes('the melee weapon ' + ex.melee[0].name)) out.push('ledgerAdds: the Exocrine’s ' + ex.melee[0].name + ' renamed ' + nm + ' gives ' + JSON.stringify({ add, lost })); } } }
  // (the list's unit loses the Stranglethorn cannon, and the row its Blast in data.js: --write gives the row its Blast back)
  const H = constant(src, 'DATASHEETS'), node = H && H.nodes.find(n => stable(n.path) === stable(['tyranids/hive-tyrant', 'rules']) && src[n.pos] === '[');
  if(node){ const lit0 = src.slice(node.pos, node.end), cutLit = lit0.replace(/,\s*'Blast'/, '');
    if(cutLit !== lit0){ const t = tableForm(src.slice(0, node.pos) + cutLit + src.slice(node.end)), r = ((read(t.text).S || { value:{} }).value['tyranids/hive-tyrant'] || {}).rules || [];
      if(!r.includes('Blast')) out.push('--write with the Hive Tyrant row’s Blast taken out of data.js does not give it back from the unit database: ' + JSON.stringify(r)); } }
  return out;
}
// (and the proof that no list change can drop them: data.js with every built-in list taken out, as --write would write it, keeps every row
// of the unit database read, with its summaries and labels, and every row read now still read)
function ledgerFixture(src){
  const A = constant(src, 'ARMIES'), none = src.slice(0, A.start) + 'const ARMIES = [];' + src.slice(A.stop);
  const t = tableForm(none), S0 = (read(src).S || { value:{} }).value, S1 = (read(t.text).S || { value:{} }).value, out = [];
  for(const f of ledgerFails(t.text)) out.push('with no built-in list: ' + f);
  for(const [id, row] of Object.entries(S0)) if(!row.aiStatus && ledgerFaction(row.faction) && (!S1[id] || S1[id].aiStatus))
    out.push('with no built-in list: the row ' + id + ' would be ' + (S1[id] ? 'marked aiStatus ' + JSON.stringify(S1[id].aiStatus) : 'gone') + ' (its summaries and labels dropped)');
  return out;
}
function ledgerFails(src){
  const fails = [], S = (read(src).S || { value:{} }).value, K = keptRows();
  for(const [id, row] of ledgerHeld(src)) if(K.has(id)) for(const w of ledgerLosses(id, K.get(id), ledgerRow(row))) fails.push('the list would remove ' + w + ' from the unit database row ' + id + ' (verify/sources/rows/' + row.faction + '.json; a removal GW’s changed text does not explain needs its reason in verify/sources/rows-removals.json)');
  for(const [id, row] of ledgerHeld(src)) if(stable(K.get(id)) !== stable(ledgerRow(row)))
    fails.push('the unit database (verify/sources/rows/' + row.faction + '.json) ' + (K.has(id) ? 'has the row ' + id + ' otherwise than DATASHEETS' : 'lacks the row ' + id + ', which a list holds') + ' (node verify/tables.js --write)');
  for(const [id, L] of K){
    const row = S[id];
    if(!row){ fails.push('the unit database row ' + id + ' is not in DATASHEETS (node verify/tables.js --write)'); continue; }
    if(row.aiStatus) fails.push('the unit database row ' + id + ' is marked aiStatus ' + JSON.stringify(row.aiStatus) + ' in DATASHEETS: its summaries and labels are dropped');
    for(const a of L.abilities || []){
      const b = (row.abilities || []).find(x => x.name === a.name);
      for(const k of LEDGER_AB) if(a[k] !== undefined && stable(a[k]) !== stable(b && b[k])) fails.push('the unit database row ' + id + ' · ' + a.name + ' · ' + k + ': ' + JSON.stringify(a[k]) + ', DATASHEETS ' + JSON.stringify(b ? b[k] : '(no such ability)'));
    }
  }
  return fails;
}
const WEAPON_FIELDS = ['range', 'A', 'BS', 'WS', 'S', 'AP', 'D'];
// AI-written columns and the column holding the fingerprint of the text each was written from
// (sumAtk / sumDef / sumSt / sumOv: an ability's, enhancement's, army or detachment rule's summary for each place a unit's screens show it, under
// its weapons, When targeted, under its profile, on the Overview, labelled AI: the owner's decision, 4 Nov 2026, docs/summaries.md)
const FINGERPRINT = { gist:'gistOf', sumAtk:'sumAtkOf', sumDef:'sumDefOf', sumSt:'sumStOf', sumFoe:'sumFoeOf', sumOv:'sumOvOf' };
const SUM_COLS = ['sumAtk', 'sumDef', 'sumSt', 'sumFoe', 'sumOv'];   // (def, the When targeted line, is retired: a unit's When targeted lines are its defence boxes, BOXES d)
// the readings: the app's interpretations of rule text into numbers and lines. A unit's footnotes (mods), what it gives other
// units (aura) and their "When targeted" help (guard) are rows of readings, each on the row of the rule it reads (DATASHEETS for a
// datasheet's ability, FACTIONS for an army or detachment rule or an enhancement, the list's entry for what is the list's own);
// each reading carries readOf, the fingerprint of the exact text it was read from, and readBy:'derive' when verify/derive.js's
// fixed rules give it from that text (then --write writes it again from the text). READ_COLS: the reading columns a row of
// FACTIONS, CORE_STRATAGEMS or an ability row holds itself (the app reads them there); the row's readOf fingerprints them all.
// (mods and aura, the footnotes and auras, and guard, the When targeted help, are retired: a unit's footnotes and When targeted lines are its
// boxes, data.js BOXES b and d; no reading table is left, the machinery stays for none)
const READ = [];
const READ_FP = 'readOf', READ_BY = 'readBy', READ_WHY = 'listWhy';   // (listWhy: a reading the list's own, and why: it stays on the entry)
const READ_COLS = {
  // (the Damage tab's own reading columns, calcMods, calcNc, both, limit, are retired: its boxes are BOXES, made by script, "derived")
  // (and mod, help, riled, the footnote columns: retired, a unit's footnotes are its boxes; calcDefs, defCalc, calcDef, defAlways, react,
  // weaponKw, lasts, calcNote, fightOnDeath, comeback: the Damage tab's, retired with them)
  rule:[],   // (parts and statNote, the stat notes, are retired: a rule's stat boxes, BOXES st)
  strat:[],   // (shield, defPick: retired with the When targeted readings, BOXES d and dreach)
  ability:[],
};
const FP_KEYS = Object.values(FINGERPRINT).concat(READ_FP, READ_BY, READ_WHY);   // hidden from the app, and from the helpers' keys
const fp = s => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
// GW's order of what a datasheet prints (verify/gw-order.js: by position on its Wahapedia page), loaded on first use
let GWO_ = null; const GWO = () => GWO_ || (GWO_ = require('./gw-order')(ROOT));
// the lists' rows in GW's order (weapon rows, a weapon's keywords, abilities, the Rules line), with each row's comments moved with it
function gwOrder(R){
  const before = R.armies.map(a => a.units.map(u => Object.fromEntries(ROWS.map(k => [k, Array.isArray(u[k]) ? u[k].slice() : null]))));
  GWO().units(R.armies);
  const C = {};
  for(const [pk, c] of Object.entries(R.comments)){
    const p = JSON.parse(pk);
    if(p[1] === 'units' && p.length >= 5 && ROWS.includes(p[3]) && typeof p[4] === 'number'){
      const was = before[p[0]] && before[p[0]][p[2]] && before[p[0]][p[2]][p[3]], now = R.armies[p[0]].units[p[2]][p[3]];
      if(was && now && was[p[4]]) p[4] = now.indexOf(was[p[4]]);
    }
    C[JSON.stringify(p)] = c;
  }
  R.comments = C;
}
// GW's words (verify/gw-order.js gwWords): each ability of every list's unit has its datasheet page's text, and its name where GW spells it
// otherwise (Berzerker Frenzy), but where verify/deviations-words.json declares GW's own document's words over the page's, or a hand file's
// texts put them in; a text equal to the page's after markup normalisation stays as it is. verify/words.js checks it
function gwWords(R){
  R.words = [];
  R.armies.forEach(a => a.units.forEach(u => { for(const c of GWO().gwWords(a.faction, u)) R.words.push(Object.assign({ army:a.id, unit:u.id }, c)); }));
}
// the lists, the order of their rows, keywords and Rules line aside (what --write may change: GW's order, gwOrder)
const ORDERED = ['ranged', 'melee', 'abilities', 'kw', 'rules'];
// (--write: the keywords' content too, which GW's datasheets give: verify/keywords.js checks it; and the keywords note, kwNote, by its fixed
// templates over them: verify/gw-order.js kwNoteOf; and srcNote, srcNoteOf)
const noKw = A => A.map(a => Object.assign({}, a, { units:a.units.map(u => Object.assign({}, u, { kw:null, kwNote:null, srcNote:null })) }));
const unordered = A => { const un = x => Array.isArray(x) ? x.map(un) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, ORDERED.includes(k) && Array.isArray(y) ? un(y).map(z => stable(z)).sort() : un(y)])) : x;
  return un(JSON.parse(JSON.stringify(A, (k, x) => FP_KEYS.includes(k) || k === 'own' ? undefined : x))); };   // (the fingerprints aside first: they are no part of a row)

const MARK = {
  sheets:['// ---- DATASHEETS: written by verify/tables.js --write (edit a datasheet here; --write keeps the table in shape) ----', '// ---- end of DATASHEETS ----'],
  rules:['// ---- RULE_OPTIONS, GRANTS: written by verify/tables.js --write from verify/derive.js (do not edit) ----', '// ---- end of RULE_OPTIONS, GRANTS ----'],
  resolver:['// ---- resolveArmies: written by verify/tables.js --write (do not edit) ----', '// ---- end of resolveArmies ----'],
};

// ------------------------------------------------------------------------------------------------------------------
// the resolver: the same code runs in data.js (written from this text) and here
// ------------------------------------------------------------------------------------------------------------------
const RESOLVER = `// Each unit entry of ARMIES names its datasheet (ds: an id of DATASHEETS; a list of them for an attached unit: the leader,
// the other characters, the bodyguard) and holds only what the list chose. The app gets each unit as one object: the
// datasheet's columns, then the entry's own (an entry's value replaces the datasheet's; null: the list has none). Rows
// (stats, ranged, melee, abilities) name a row of the datasheet (a stats row by its model's name, without "×N"): the
// datasheet's row, then the entry row's own fields. An entry without its rows takes all of the datasheet's; a row the
// datasheet does not have (an enhancement's ability) is the list's own. over: a datasheet fact this list has otherwise
// than another list (verify/out/tables.md), kept per list until it is decided. why: the reason a value of the entry (or
// its row) is not the datasheet's: the rule, Warlord, enhancement or wargear that gives it (the value is the list's). of: which datasheet of an attached unit a
// row is from, when its who does not say. Hidden from the app: ds, over, of, a datasheet's faction, and the
// fingerprints (gistOf, defOf) of AI-written columns.
// The readings (mods: footnotes; aura: what the unit gives other units; guard: their "When targeted" help) are each on the row of
// the rule they read, in this order: the army rules on the unit's Rules line, each datasheet of the unit, its enhancement (or
// upgrade), the detachment rules of the list whose needs it meets; then the entry's own. An entry's list of them with names in it is
// the whole list, in its order: a name stands for the readings of that name the rows give. null: none. Hidden: readOf (the
// fingerprint of the text a reading was read from), readBy and listWhy.
function resolveArmies(armies, sheets, order, factions, opts){
  opts = opts || {}; factions = factions || {};
  var ROWS = ['stats', 'ranged', 'melee', 'abilities'], READ = [];
  var FPK = ${JSON.stringify(FP_KEYS)}, RHIDE = ['${READ_FP}', '${READ_BY}', '${READ_WHY}'].filter(function(k){ return (opts.keep || []).indexOf(k) < 0; });
  var HIDE = ['ds', 'over', 'of', 'why', 'own', 'faction'].concat(FPK, ${JSON.stringify(CAT_COLS)}).filter(function(k){ return (opts.keep || []).indexOf(k) < 0; });
  function put(o, x){ for(var k in x) if(HIDE.indexOf(k) < 0){ if(x[k] === null) delete o[k]; else o[k] = x[k]; } return o; }
  function copy(x){ return JSON.parse(JSON.stringify(x)); }   // each unit its own copy of a datasheet's values
  function sorted(o, keys){ var out = {}, i, k; for(i = 0; i < keys.length; i++) if(keys[i] in o) out[keys[i]] = o[keys[i]]; for(k in o) if(!(k in out)) out[k] = o[k]; return out; }
  function rowOf(part, kind, name, group){ var rows = (part && part[kind]) || [], j; for(j = 0; j < rows.length; j++) if(rows[j].name === name && (group === undefined || (rows[j].group || null) === group)) return j; return -1; }
  function find(parts, kind, r){
    var name = kind === 'stats' ? String(r.name).replace(/ ×\\d+$/, '') : r.name, i, j;
    // (a row by its name and, where its datasheet has two rows of the name, the group the entry names: the Bloodthirster's "strike" of its
    // Great axe of Khorne, not of its Axe of Khorne)
    var g = kind === 'stats' ? undefined : r.group;
    if(r.of !== undefined) return { p:r.of, j:rowOf(parts[r.of], kind, name, g) };
    for(i = 0; i < parts.length; i++) if(parts[i].name === r.who && (j = rowOf(parts[i], kind, name, g)) >= 0) return { p:i, j:j };
    for(i = 0; i < parts.length; i++) if((j = rowOf(parts[i], kind, name, g)) >= 0) return { p:i, j:j };
    return { p:-1, j:-1 };
  }
  // names alike in case and apostrophe (New Recruit's "Martial Ka'tah", Wahapedia's "Martial Ka’tah")
  function nm(s){ return String(s).toLowerCase().replace(/[’‘]/g, "'"); }
  function has(list, x){ for(var i = 0; i < (list || []).length; i++) if(nm(list[i]) === nm(x)) return true; return false; }
  function meets(n, u){ return !n || (!n.all || n.all.every(function(k){ return has(u.kw, k); })) && (!n.any || n.any.some(function(k){ return has(u.kw, k); }))
    && !(n.none || []).some(function(k){ return has(u.kw, k); }) && (!n.rule || n.rule.some(function(r){ return has(u.rules, r); })); }
  // the readings of one kind a unit has: the rows' (each with where it is from, for the trace), then the entry's
  function readings(a, u, out, ids, parts, kind){
    var F = factions[a.faction] || {}, dets = (a.detachments || []).map(function(d){ return (F.detachments || {})[d]; }).filter(Boolean), t = [], enh = null;
    function take(x, at){ ((x && x[kind]) || []).forEach(function(m, j){ t.push({ m:m, at:at, j:j }); }); }
    (F.armyRules || []).forEach(function(r){ if(has(out.rules, r.name)) take(r, null); });
    parts.forEach(function(p, i){ take(p, ids[i]); });
    dets.forEach(function(d){ (d.enhancements || []).forEach(function(e){ if(!enh && (e.name === out.enhancement || e.name === out.upgrade)) take(enh = e, null); }); });
    dets.forEach(function(d){ [d.rule].concat(d.moreRules || []).forEach(function(r){ if(r && meets(r.needs, out)) take(r, null); }); });
    var own = u[kind], list = [];
    if(own === null) list = [];
    else if(!own) list = t;
    else if(own.some(function(x){ return typeof x === 'string'; })) own.forEach(function(x, e){ if(typeof x !== 'string') list.push({ m:x, at:null, e:e }); else t.forEach(function(y, i){ if(y.m.from === x) list.push(i === t.findIndex(function(z){ return z.m.from === x; }) ? Object.assign({ e:e }, y) : y); }); });
    else list = t.concat(own.map(function(x, e){ return { m:x, at:null, e:e }; }));
    return list.map(function(y, n){ var m = copy(y.m); RHIDE.forEach(function(k){ delete m[k]; }); if(opts.trace) opts.trace(a, u, kind, n, y.at, y.at ? y.j : -1, y.e); return m; });
  }
  return armies.map(function(a){
    return Object.assign({}, a, { units:a.units.map(function(u){
      if(!u.ds) return u;
      var ids = [].concat(u.ds), parts = ids.map(function(id){ if(!sheets[id]) throw new Error('data.js: ' + a.id + '/' + u.id + ' names no datasheet ' + id); return sheets[id]; });
      var out = {}, k, rest = {};
      for(k in parts[0]) if(ROWS.indexOf(k) < 0 && READ.indexOf(k) < 0 && HIDE.indexOf(k) < 0) out[k] = copy(parts[0][k]);
      for(k in u) if(ROWS.indexOf(k) < 0 && READ.indexOf(k) < 0) rest[k] = u[k];
      put(out, rest); if(u.over) put(out, u.over);
      ROWS.forEach(function(kind){
        var list;
        if(kind in u){ if(u[kind] === null){ delete out[kind]; return; } list = u[kind]; }
        else if(parts.length === 1 && parts[0][kind]) list = parts[0][kind].map(function(r){ return { name:r.name }; });
        else return;
        out[kind] = list.map(function(r, n){
          var at = find(parts, kind, r);
          if(at.j < 0){ if(opts.trace) opts.trace(a, u, kind, n, null, -1); return put({}, r); }
          if(opts.trace) opts.trace(a, u, kind, n, ids[at.p], at.j);
          var ds = parts[at.p][kind][at.j], row = put({}, copy(ds)); put(row, r); if(r.over) put(row, r.over);
          // (for --expand: the datasheet's own value of a stat a rule of the list changed, own, so --write gives it back)
          if((kind === 'stats' || kind === 'ranged' || kind === 'melee') && r.from && (opts.keep || []).indexOf('own') >= 0){ var own = {}, f; for(f in r.from) if(f in ds && ds[f] !== r[f]) own[f] = ds[f]; for(f in own){ row.own = own; break; } }
          return sorted(row, order[kind] || []);
        });
      });
      READ.forEach(function(kind){ var l = readings(a, u, out, ids, parts, kind); if(l.length) out[kind] = l; });
      return sorted(out, order.unit || []);
    }) });
  });
}`;
const resolveArmies = new Function(RESOLVER + '\nreturn resolveArmies;')();

// ------------------------------------------------------------------------------------------------------------------
// reading data.js
// ------------------------------------------------------------------------------------------------------------------
const stable = v => JSON.stringify(v, (k, x) => x instanceof RegExp ? String(x) : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x);
const eq = (a, b) => stable(a) === stable(b);
// the lists as the app sees them are the same: equal, but for the fingerprints of AI-written columns, which the table form hides
// and the old form (every unit in full, --expand) keeps on its rows
const noFp = v => JSON.parse(JSON.stringify(v, (k, x) => FP_KEYS.includes(k) || k === 'own' ? undefined : x));
const sameLists = (a, b) => eq(noFp(a), noFp(b));
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const baseName = n => String(n).replace(/ ×\d+$/, '');
const rowKey = (kind, n) => kind === 'stats' ? baseName(n) : n;

// a `const NAME = <literal>;` of data.js: where it is, its value and its comments
function constant(src, name){
  const head = 'const ' + name + ' = ';
  const at = src.indexOf('\n' + head);
  if(at < 0) return null;
  const r = parse(src, at + 1 + head.length);
  if(src[r.end] !== ';') throw new Error('data.js: ' + name + ' does not end with ";"');
  return Object.assign(r, { start:at + 1, stop:r.end + 1 });
}
// the text between two markers (the markers included, with the line break after), or null
function marked(src, m){ const i = src.indexOf(m[0]), j = src.indexOf(m[1]); return i >= 0 && j > i ? { start:i, stop:j + m[1].length + 1 } : null; }

// data.js as it is: the lists in their old form (each unit in full), the comments of each place in them, and the rest
function read(src){
  const A = constant(src, 'ARMIES');
  if(!A) throw new Error('data.js: no ARMIES');
  const S = constant(src, 'DATASHEETS'), O = constant(src, 'TABLE_ORDER'), B = constant(src, 'NR_IDS');
  const sheets = S ? S.value : {}, order = O ? O.value : {};
  // resolve, and trace where each row came from (to put each comment of the datasheet table on every place it shows)
  const tr = new Map();   // "ai/ui/kind" -> [{ sid, j }] per row (per reading: { sid, j } of a datasheet's, { e } of the entry's own)
  const aIndex = new Map(A.value.map((a, i) => [a, i]));
  const D = evaluate(src);
  const armies = resolveArmies(A.value, sheets, order, D.factions, { keep:FP_KEYS.concat('own'), trace:(a, u, kind, n, sid, j, e) => {
    const k = aIndex.get(a) + '/' + a.units.indexOf(u) + '/' + kind;
    if(!tr.has(k)) tr.set(k, []);
    tr.get(k)[n] = { sid, j, e };
  } });
  // comments: the lists' own as they are; a datasheet's on every place that shows it
  const C = {};
  const add = (p, c) => { const k = JSON.stringify(p); const x = C[k] = C[k] || { above:[], inline:[] }; x.above.push(...c.above); x.inline.push(...c.inline); };
  for(const [pk, c] of Object.entries(A.comments)){
    const p = JSON.parse(pk);
    if(p[1] === 'units' && p.length >= 4){
      const u = A.value[p[0]].units[p[2]];
      if(u.ds){
        if(p[3] === 'ds'){ add(p.slice(0, 3).concat('name'), c); continue; }
        if(p[3] === 'over'){ add(p.length > 4 ? p.slice(0, 3).concat(p[4]) : p.slice(0, 3), c); continue; }
        if(ROWS.includes(p[3]) && p.length > 5){ add(p.slice(0, 5), c); continue; }
        // a comment on one of the entry's own readings (or on a name in its list): on that reading of the unit
        if(READ.includes(p[3]) && p.length > 4){
          const n = (tr.get(p[0] + '/' + p[2] + '/' + p[3]) || []).findIndex(t => t && t.e === p[4]);
          add(n >= 0 ? p.slice(0, 4).concat(n) : p.slice(0, 4), c); continue;
        }
      }
    }
    add(p, c);
  }
  if(S) for(const [pk, c] of Object.entries(S.comments)){
    const p = JSON.parse(pk);
    if(!p.length) continue;
    const sid = p[0];
    A.value.forEach((a, ai) => a.units.forEach((u, ui) => {
      if(!u.ds) return;
      const ids = [].concat(u.ds);
      if(p.length >= 3 && (ROWS.includes(p[1]) || READ.includes(p[1]))){
        (tr.get(ai + '/' + ui + '/' + p[1]) || []).forEach((t, n) => { if(t && t.sid === sid && t.j === p[2]) add([ai, 'units', ui, p[1], n], c); });
      } else if(ids[0] === sid){
        if(p.length === 1) add([ai, 'units', ui, 'name'], c);
        else if(!(p[1] in u)) add([ai, 'units', ui, p[1]], c);
      }
    }));
  }
  // the rules in force and what they give units (GRANTS, as verify/derive.js reads them from the words): the reasons a list's unit
  // has a keyword its datasheet does not
  let G = null;
  return { src, A, S, O, armies, comments:C, order, nrIds:B ? B.value : {}, factions:D.factions, D, get grants(){ return G || (G = require('./derive').ruleTables(D).grants); } };
}

// ------------------------------------------------------------------------------------------------------------------
// the tables: datasheets from the lists' units, and each list's entries
// ------------------------------------------------------------------------------------------------------------------
// the order keys are listed in: the one data.js has, if every object fits it; else by majority, as the objects have them
// (the fingerprints, gistOf, defOf, readOf, readBy, last, in that order: they are no part of the order of what they fingerprint)
function keyOrder(seqs0, prev0){
  const fpl = FP_KEYS.filter(k => seqs0.some(s => s.includes(k)) || (prev0 || []).includes(k));
  if(fpl.length) return keyOrder(seqs0.map(s => s.filter(k => !FP_KEYS.includes(k))), prev0 && prev0.filter(k => !FP_KEYS.includes(k))).concat(fpl);
  const seqs = seqs0, prev = prev0;
  const fits = o => seqs.every(s => { const t = s.filter(k => o.includes(k)); return t.every((k, i) => !i || o.indexOf(t[i - 1]) < o.indexOf(k)); });
  if(prev && fits(prev)) return prev.concat([...new Set(seqs.flat())].filter(k => !prev.includes(k)));
  const keys = [...new Set(seqs.flat())], cnt = new Map();
  for(const s of seqs) for(let i = 0; i < s.length; i++) for(let j = i + 1; j < s.length; j++){ const k = s[i] + '\0' + s[j]; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const before = (a, b) => (cnt.get(a + '\0' + b) || 0) > (cnt.get(b + '\0' + a) || 0);
  const pos = {}; for(const k of keys){ let t = 0, n = 0; for(const s of seqs){ const i = s.indexOf(k); if(i >= 0){ t += i / s.length; n++; } } pos[k] = t / n; }
  const out = [], left = new Set(keys);
  while(left.size){
    const free = [...left].filter(k => ![...left].some(o => o !== k && before(o, k)));
    const pick = (free.length ? free : [...left]).sort((a, b) => pos[a] - pos[b] || (a < b ? -1 : 1))[0];
    out.push(pick); left.delete(pick);
  }
  return out;
}

// the abilities the rules a list has in force give its units (see ruleAbility in build): builder.js ruleAbilities, the one reading of them
// (the app's, the gate's and from-json's): [{ name, rule, to, row }]; a list of { faction, detachments } (ids)
const BUILDER = () => require(path.join(ROOT, 'builder.js'));
function ruleAbilitiesFull(factions, grants, options, a, core){
  const F = (factions || {})[a.faction];
  return BUILDER().ruleAbilities(grants, options, F, (a.detachments || []).map(k => F && (F.detachments || {})[k]).filter(Boolean), core);
}
const ruleAbilities = (factions, grants, options, a, core) => ruleAbilitiesFull(factions, grants, options, a, core).rows;
const meetsTo = (to, kw, rules) => BUILDER().meetsTo(to, kw, rules);
// a list's row a rule in force gives (builder.js ruleOfRow): the rule's words, read as the rule's
const ruleGiven = (D, a, ab) => { const F = (D.factions || {})[a.faction]; return !!F && !!BUILDER().ruleOfRow(F, (a.detachments || []).map(k => (F.detachments || {})[k]), ab, D); };
// the gate: every list's unit has, for each part, exactly the rows the rules in force give it (in GW's order, after the part's datasheet
// abilities), and no rule's words fail to resolve, in a list or in any detachment of a faction (never guessed: the gate fails)
function ruleAbilityFails(D){
  const fails = [], dsOf = (fac, n) => { const all = Object.values(D.datasheets || {}).filter(S => S.name === n); return all.find(S => S.faction === fac) || all[0]; };
  for(const [fk, F] of Object.entries(D.factions || {})){
    const RA = ruleAbilitiesFull(D.factions, D.grants, D.ruleOptions, { faction:fk, detachments:Object.keys(F.detachments || {}) }, D);
    for(const e of RA.errors) fails.push(F.name + ': ' + e.error);
  }
  for(const a of D.armies || []){
    const RA = ruleAbilitiesFull(D.factions, D.grants, D.ruleOptions, a, D), names = new Set(RA.rows.map(x => x.name).concat((D.grants || []).filter(g => g.type === 'ability' && / rule · /.test(g.rule)).map(g => g.grants)));
    for(const u of a.units){
      if(u.ref) continue;
      const parts = u.leads ? [u.name].concat((u.also || []).map(x => x.name), [u.leads]) : [u.name], multi = parts.length > 1;
      for(const pn of parts){
        const S = dsOf(a.faction, pn); if(!S){ fails.push(a.id + '/' + u.id + ': no datasheet ' + pn); continue; }
        for(const e of BUILDER().ruleAbilityErrorsOf(RA, S.kw, S.rules)) fails.push(a.id + '/' + u.id + ' ' + pn + ': ' + e.error);
        const mine = (u.abilities || []).filter(ab => !multi || ab.who === pn), own = S.abilities || [];
        const want = BUILDER().ruleAbilitiesOf(RA, S.kw, own, S.rules).map(x => JSON.stringify(x.row));
        const got = mine.filter(ab => names.has(ab.name) && !own.some(x => x.name === ab.name)).map(ab => { const o = Object.assign({}, ab); delete o.who; return JSON.stringify(o); });
        if(JSON.stringify(got) !== JSON.stringify(want)) fails.push(a.id + '/' + u.id + ' ' + pn + ': the abilities the list\'s rules give it are ' + (want.join(', ') || 'none') + '; the list has ' + (got.join(', ') || 'none'));
        const last = Math.max(-1, ...mine.map((ab, i) => own.some(x => x.name === ab.name) ? i : -1)), first = mine.findIndex(ab => want.some(w => JSON.parse(w).name === ab.name));
        if(first >= 0 && first < last) fails.push(a.id + '/' + u.id + ' ' + pn + ': an ability a rule gives it is before one of its datasheet\'s (GW\'s order: the datasheet\'s, then the rules\', then an enhancement\'s)');
      }
    }
  }
  return fails;
}
function build(R){
  const armies = R.armies, nrIds = R.nrIds || {}, C = R.comments;
  const order = { unit:keyOrder(armies.flatMap(a => a.units.map(u => Object.keys(u).filter(k => k !== 'ds'))), R.order.unit) };
  for(const kind of ROWS) order[kind] = keyOrder(armies.flatMap(a => a.units.flatMap(u => (u[kind] || []).map(r => Object.keys(r)))), R.order[kind]);
  const sheets = new Map(), units = [], notes = [];
  // a stats row that names no part of an attached unit: the bodyguard's, unless its models carry only weapons of one other part
  // (the six models of the Wardens of Ultramar Marneus Calgar's unit is supported by: their models lines' gear is the Wardens')
  // (models lines are in the parts' order: a line whose weapons more than one part has, Veteran Sergeant Metaurus's heavy bolt pistol and
  // master-crafted power weapon, is the part of the line before it when that part has them)
  const partByGear = (u, names, rowName) => {
    const key = n => String(n).toLowerCase().replace(/\s*\(.*\)$/, '').replace(/s$/, '');
    const weapons = [...(u.ranged || []), ...(u.melee || [])];
    let cur = 0, hit = -1;
    (u.models || []).forEach((m, i) => {
      // the parts that have every weapon of the line
      let whos = null;
      for(const g of (u.gear || [])[i] || []){ const ws = new Set(weapons.filter(w => (w.group || w.name) === g && w.who).map(w => names.indexOf(w.who)).filter(p => p >= 0)); if(ws.size) whos = whos ? new Set([...whos].filter(p => ws.has(p))) : ws; }
      const ps = [...(whos || [])].sort((x, y) => x - y);
      if(ps.length === 1) cur = ps[0]; else if(ps.length && !whos.has(cur)) cur = ps.find(p => p > cur) ?? ps[0];
      if(hit < 0 && key(String(m).replace(/^\d+×\s*/, '')) === key(rowName) && ps.length) hit = cur;
    });
    return hit > 0 && hit < names.length - 1 ? hit : names.length - 1;
  };
  // an ability a rule of the list gives the unit, not its datasheet (the list's own row, as builder.js adds it): an army rule of the list's
  // faction or a rule of one of its detachments that gives units "the following ability" (GRANTS, type ability, in force with no
  // condition, to units of these keywords) and defines its words (RULE_OPTIONS: the option of that name): Talons of the Norn Queen's
  // Protean Purpose, on its Norn units only in a list that takes the detachment
  // (GRANTS and RULE_OPTIONS as verify/derive.js reads them from the words: the old form, --expand's, has neither table)
  let RA0 = null; const ruleTabs = () => RA0 || (RA0 = require('./derive').ruleTables(R.D));
  const ruleAbility = (a, u, name) => BUILDER().ruleAbilitiesOf(ruleAbilitiesFull(R.D.factions, ruleTabs().grants, ruleTabs().options, a, R.D), u.kw, [], u.rules).some(x => x.name === name);
  armies.forEach((a, ai) => a.units.forEach((u, ui) => {
    if(u.ds) throw new Error(a.id + '/' + u.id + ': not resolved');
    const names = u.leads ? [u.name].concat((u.also || []).map(x => x.name), [u.leads]) : [u.name];
    const ids = names.map(n => a.faction + '/' + slug(n));
    names.forEach((n, i) => {
      if(!sheets.has(ids[i])) sheets.set(ids[i], { id:ids[i], name:n, faction:a.faction, rows:Object.fromEntries(ROWS.map(k => [k, new Map()])), unitObs:[], all:[] });
      const s = sheets.get(ids[i]);
      if(s.name !== n) throw new Error('two datasheets have the id ' + ids[i] + ': ' + s.name + ', ' + n);
    });
    const U = { ai, ui, a, u, ids, names, multi:names.length > 1, rows:{}, forced:new Set() };
    units.push(U);
    sheets.get(ids[0]).all.push(U);
    if(!U.multi) sheets.get(ids[0]).unitObs.push(U);
    for(const kind of ROWS){
      if(!Array.isArray(u[kind])) continue;
      U.rows[kind] = u[kind].map((r, k) => {
        let part = 0;
        if((kind === 'abilities' && (/\b(Enhancement|Upgrade)\b/.test(r.tag || '') || ruleAbility(a, u, r.name))) || ((kind === 'ranged' || kind === 'melee') && r.enh)) part = -1;   // the list's choice, not the datasheet's (an enhancement's ability, or the weapon it gives: Da Gobshot Thunderbuss; an ability a rule of the list gives, Protean Purpose)
        else if(U.multi){
          if(kind === 'stats'){ const i = names.indexOf(baseName(r.name)); part = i >= 0 ? i : partByGear(u, names, baseName(r.name)); }
          else { part = names.indexOf(r.who); if(part < 0){ part = -1; notes.push(a.id + '/' + u.id + ' ' + kind + ' ' + r.name + ': its who (' + r.who + ') names no part of the unit; kept as the list\'s own row'); } }
        }
        const o = { U, kind, k, r, part };
        if(part >= 0){
          const s = sheets.get(ids[part]), rk = rowKey(kind, r.name);
          if(!s.rows[kind].has(rk)) s.rows[kind].set(rk, { key:rk, obs:[] });
          o.R = s.rows[kind].get(rk); o.R.obs.push(o); o.sheet = s;
        }
        return o;
      });
    }
  }));
  // which fields of a row are the list's (for this place): the key, a part's who, counts, the values a rule of the list changed
  const listLevel = (o, k) => {
    const r = o.r, from = r.from || {};
    if(k === 'name' || (o.why && k in o.why)) return true;
    if(k === 'who') return o.kind !== 'abilities' || o.U.multi;
    if(k === 'na') return true;   // why it does nothing in this list
    if(o.kind === 'stats') return k === 'from' || k === 'printed' || k === 'own' || k in from;
    if(o.kind === 'ranged' || o.kind === 'melee') return ['n', 'from', 'enh', 'own'].includes(k) || k in from || (k === 'kw' && Object.keys(from).some(x => !WEAPON_FIELDS.includes(x)));
    return false;
  };
  const conflicts = [];
  // a datasheet's value of a fact: what every place that has it as a datasheet fact agrees on; else a conflict
  const decide = (obs, val, has, voting, where, field, quiet) => {
    const votes = obs.filter(o => voting(o) && !(FP_KEYS.includes(field) && !has(o)));
    if(!votes.length) return { none:true };
    const vs = votes.map(o => has(o) ? stable(val(o)) : '\0absent');
    if(vs.every(v => v === vs[0])) return vs[0] === '\0absent' ? { none:true } : { value:val(votes[0]) };
    if(quiet) return { conflict:true };
    const by = new Map(); votes.forEach((o, i) => { if(!by.has(vs[i])) by.set(vs[i], []); by.get(vs[i]).push(o); });
    conflicts.push({ where, field, values:[...by.values()].map(os => ({ value:has(os[0]) ? val(os[0]) : null, lists:os.map(o => (o.U || o).a.id + '/' + (o.U || o).u.id) })) });
    return { conflict:true };
  };
  // ---- why a list's value is not its datasheet's (the list's fact, with its reason) ----
  const lc = x => String(x).toLowerCase();
  const matchNeeds = (to, u) => { const has = k => (u.kw || []).some(x => lc(x) === lc(k));
    if(!to || typeof to !== 'object' || Object.keys(to).some(k => !['all', 'any', 'none'].includes(k))) return !to;
    return (to.all || []).every(has) && (!to.any || to.any.some(has)) && !(to.none || []).some(has); };
  const ownAbilities = u => (u.abilities || []).filter(x => /\b(Enhancement|Upgrade)\b/.test(x.tag || ''));
  // always the list's: the Warlord keyword, a keyword a rule in force gives (GRANTS), a rule an enhancement or upgrade gives
  const unitWhy = U => {
    const u = U.u, a = U.a, F = (R.factions || {})[a.faction] || {}, why = {};
    const put = (f, k, r) => { (why[f] = why[f] || {})[k] = r; };
    const kwOf = k => (u.kw || []).find(x => lc(x) === lc(k));
    if(u.warlord && kwOf('Warlord')) put('kw', kwOf('Warlord'), 'Warlord');
    // (a keyword a rule gives that a datasheet of the unit already has, GW's datasheet page prints it: no reason, it is the datasheet's;
    // the Forgefiend's DAEMON, which Soul Forge Boons also gives HERETIC ASTARTES VEHICLE units)
    const pages = GWO().partsOf(u, a.faction).map(p => p.page).filter(Boolean), nk = x => lc(String(x).replace(/\s*:\s*$/, ''));
    const nativeRule = r => pages.some(P => [].concat(P.labels['CORE ABILITIES'] || [], P.labels['ARMY RULES'] || []).some(x => lc(x) === lc(r)));
    const native = k => pages.some(P => [].concat(P.unitKeywords, ...Object.values(P.modelKeywords || {}), P.factionKeywords).some(x => nk(x) === lc(k)));
    const inForce = [F.name + ' army rule · '].concat(a.detachments.map(d => F.name + ' · ' + ((F.detachments || {})[d] || {}).name + ' rule · '));
    for(const g of R.grants || []){
      if(!/keyword/.test(g.type) || g.to === 'this unit / model' || !inForce.some(p => g.rule.startsWith(p)) || !matchNeeds(g.to, u)) continue;
      const k = kwOf(g.grants); if(k && !(why.kw && why.kw[k]) && !native(k)) put('kw', k, g.option || g.rule.split(' · ').pop());
    }
    // a keyword the unit's enhancement or upgrade gives by name ("Models in the bearer's unit have the **SOUL FORGE** keyword")
    for(const ab of ownAbilities(u)){
      for(const m of String(ab.text || '').matchAll(/\b(?:have|has|gains?) the \*\*([^*]+)\*\* keyword/gi)){ const k = kwOf(m[1]); if(k && !(why.kw && why.kw[k]) && !native(k)) put('kw', k, ab.name); }
    }
    // a keyword the list selected for the unit, as its models line names it ("1× Daemon Prince of Chaos (Khorne)"): the ability of the
    // datasheet that names the keyword (Daemonic Allegiance), with the selection
    for(const m of u.models || []) for(const x of (/\(([^()]*)\)$/.exec(m) || [, ''])[1].split(/,\s*/)){
      const k = kwOf(x); if(!k || (why.kw && why.kw[k])) continue;
      const ab = (u.abilities || []).find(y => (y.text || '').includes('**' + k.toUpperCase() + '**'));
      put('kw', k, (ab ? ab.name + ': ' : 'its selection ') + x);
    }
    // (and the one BSData's entry for one choice of a Daemonic Allegiance datasheet names, "Tzeentch Soul Grinder": that ability, with it)
    { const g = /^(Khorne|Tzeentch|Nurgle|Slaanesh) /.exec(u.name || ''), k = g && kwOf(g[1]);
      const ab = k && !(why.kw && why.kw[k]) && (u.abilities || []).find(y => y.name === 'Daemonic Allegiance' && (y.text || '').includes('**' + k.toUpperCase() + '**'));
      if(ab) put('kw', k, ab.name + ': ' + g[1]); }
    if(why.kw && why.kw.Battleline && u.role === 'Battleline') put('role', 'Battleline', why.kw.Battleline);
    // (a reference sheet's role, Reference, is the list's: the datasheet is a buyable one, Blue Horrors' Battleline)
    if(u.ref && u.role === 'Reference') put('role', 'Reference', 'a reference sheet (ref)');
    const own = ownAbilities(u);
    for(const r of u.rules || []){
      if(nativeRule(r)) continue;   // (a rule the datasheet itself has: the Sorcerer in Terminator Armour's Deep Strike, not Umbralefic Crystal's)
      const esc = lc(r).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const ab = own.find(x => new RegExp('\\*\\*' + esc + '\\*\\*|\\[' + esc + '[\\]\\s-]').test(lc(x.text)));   // it gives the rule by name
      if(ab){ put('rules', r, ab.name); continue; }
      for(const w of [].concat(u.ranged || [], u.melee || [])) for(const k of w.kw || []){
        const by = w.from && w.from[k] && [].concat(w.from[k]).find(n => own.some(x => x.name === n));
        if(by && lc(k).startsWith(lc(r)) && !(why.rules && why.rules[r])) put('rules', r, by);
      }
    }
    return why;
  };
  for(const U of units) U.why = unitWhy(U);
  // keywords in GW's order: the KEYWORDS line, then FACTION KEYWORDS, the list's own (Warlord, a rule's: why.kw) last
  // (and their content: GW's KEYWORDS and FACTION KEYWORDS, and of the unit's own only what GW prints or the list takes, verify/gw-order.js
  // gwKeywords; verify/keywords.js checks it)
  // (and the keywords note, kwNote, by its fixed templates over the pages and the reasons (verify/gw-order.js kwNoteOf): before the keywords,
  // whose own it names, and after them, of the keywords the unit has)
  const kwNote = U => { const parts = GWO().partsOf(U.u, U.a.faction), k = GWO().kwNoteOf(U.u, U.a.faction, U.why, R.grants, GWO().partCats(nrIds, U.a.id + '/' + U.u.id, parts));
    if(k) U.u.kwNote = k; else delete U.u.kwNote; };
  for(const U of units) if(!U.u.ref) kwNote(U);
  // (and where the sources disagree about it, srcNote: a model Wahapedia prints on a datasheet of its own, verify/gw-order.js srcNoteOf)
  for(const U of units) if(!U.u.ref){ const sn = GWO().srcNoteOf(U.u, U.a.faction); if(sn) U.u.srcNote = sn; else delete U.u.srcNote; }
  for(const U of units){ const parts = GWO().partsOf(U.u, U.a.faction), own = Object.keys((U.why || {}).kw || {});
    const kw = GWO().gwKeywords(U.u, parts, own, GWO().partCats(nrIds, U.a.id + '/' + U.u.id, parts)); if(kw) U.u.kw = kw.slice();
    GWO().orderKw(U.u, parts, own, kw && kw.names); }
  for(const U of units) if(!U.u.ref) kwNote(U);
  // the readings, each to the row it reads (readingTables); the list's own keep their reason
  const RT = readingTables(R, units, conflicts);
  for(const U of units){
    for(const [k, w] of Object.entries(U.readWhy)) U.why[k] = w;
    // the list's own notes: which unit it leads (kwNote), the points of its parts (ptsNote)
    const u = U.u;
    if(u.kwNote){ const m = / comes? from (?:the )?(.+?)(?:\.$| \(|;)/.exec(u.kwNote); U.why.kwNote = u.leads ? (u.support ? 'supports ' : 'leads ') + u.leads + (u.also && u.also.length ? ' (with ' + u.also.map(x => x.name).join(', ') + ')' : '') : m ? m[1] : 'the list'; }
    if(u.ptsNote) U.why.ptsNote = 'the points of its parts as the list has them' + (u.leads ? ' (' + u.name + (u.also || []).map(x => ' + ' + x.name).join('') + ' + ' + u.leads + ')' : '');
  }
  // the list's only where lists differ: a value an ability of the unit gives (Kustom Force Field: 4+* InSv), a weapon ability
  // on the Rules line from the wargear taken
  const rowWhy = (o, f) => {
    // (an ability's note that names a detachment rule of the list, Singular Purpose's "With Enraged Behemoths’ …" in Crusher Stampede:
    // the list's, not the datasheet's)
    if(o.kind === 'abilities' && f === 'note'){
      const F = (R.factions || {})[o.U.a.faction] || {}, note = String(o.r.note || '');
      const names = o.U.a.detachments.flatMap(d => { const x = (F.detachments || {})[d] || {}; return [x.rule].concat(x.moreRules || []).filter(Boolean).map(r => r.name); });
      return names.find(n => n && note.includes(n)) || null;
    }
    if(o.kind !== 'stats' || f !== 'InSv') return null;
    const v = String(o.r[f] || '').replace('*', '');
    if(!/^\d\+$/.test(v)) return null;
    const re = new RegExp('(^|\\W)' + v.replace('+', '\\+') + ' \\*\\*InSv\\*\\*');
    const ab = (o.U.u.abilities || []).find(x => re.test(x.text));
    return ab ? ab.name : null;
  };
  const wargearWhy = U => {
    const out = {}, kws = [].concat(U.u.ranged || [], U.u.melee || []).flatMap(w => (w.kw || []).map(k => [k, w.name]));
    for(const r of U.u.rules || []){ if(U.why.rules && U.why.rules[r]) continue; const hit = kws.find(([k]) => lc(k).startsWith(lc(r))); if(hit) out[r] = 'its wargear (' + hit[1] + ')'; }
    return out;
  };
  const strip = (U, f) => { const w = (U.why || {})[f]; return w && Array.isArray(U.u[f]) ? U.u[f].filter(x => !(x in w)) : U.u[f]; };
  for(const s of sheets.values()){
    for(const kind of ROWS) for(const R of s.rows[kind].values()){
      R.ds = { name:R.key }; R.conflict = new Set();
      const fields = []; for(const o of R.obs) for(const k of Object.keys(o.r)) if(!listLevel(o, k) && !fields.includes(k)) fields.push(k);
      for(const f of keyOrder([fields], order[kind]).filter(f => fields.includes(f))){
        const args = [R.obs, o => o.r[f], o => f in o.r, o => !listLevel(o, f), s.id + ' · ' + kind + ' · ' + R.key, f];
        if(decide(...args, true).conflict){
          const ex = R.obs.map(o => !listLevel(o, f) && rowWhy(o, f));
          if(ex.some(Boolean)){
            R.obs.forEach((o, i) => { if(ex[i]) (o.why = o.why || {})[f] = ex[i]; });
            if(decide(...args, true).conflict) R.obs.forEach((o, i) => { if(ex[i]) delete o.why[f]; });
          }
        }
        const d = decide(...args);
        if(d.conflict) R.conflict.add(f); else if(!d.none) R.ds[f] = d.value;
      }
      // a stat every list has changed by a rule (the Deathwatch Terminator Sergeant's W 4 from its Storm Shield): the datasheet's own
      // value, from the lists' `own` (from-json.js: GW's datasheet), when they agree
      if(['stats', 'ranged', 'melee'].includes(kind)) for(const f of [...new Set(R.obs.flatMap(o => Object.keys(o.r.own || {})))]){
        if(f in R.ds || R.conflict.has(f)) continue;
        const vs = [...new Set(R.obs.filter(o => o.r.own && f in o.r.own).map(o => o.r.own[f]))];
        if(vs.length === 1) R.ds[f] = vs[0]; else conflicts.push({ where:s.id + ' · ' + kind + ' · ' + R.key, field:'own.' + f, values:vs.map(v => ({ value:v })) });
      }
    }
    s.ds = { name:s.name, faction:s.faction };
    s.uconf = new Set();
    for(const f of DS_UNIT.slice(1)){
      const args = [s.unitObs, U => strip(U, f), U => f in U.u, U => !(f === 'role' && U.why.role), s.id, f];
      if(f === 'rules' && decide(...args, true).conflict){
        const add = s.unitObs.map(wargearWhy);
        const keep = s.unitObs.map(U => U.why.rules);
        s.unitObs.forEach((U, i) => { if(Object.keys(add[i]).length) U.why.rules = Object.assign({}, U.why.rules, add[i]); });
        if(decide(...args, true).conflict) s.unitObs.forEach((U, i) => { if(keep[i]) U.why.rules = keep[i]; else delete U.why.rules; });
      }
      const d = decide(...args);
      if(d.conflict) s.uconf.add(f); else if(!d.none) s.ds[f] = d.value;
    }
  }
  // the faction catalogues (verify/sources/catalog, docs/catalog.md): every catalogue row is a datasheet. A row a list has keeps the
  // facts its lists decide (signed off), and gets from the catalogue what it lacks: a fact no list shows as the datasheet's (an OC every
  // list changes with Vexilla, a Rules line only attached units show), a weapon or ability no list took (after its own rows), and the
  // catalogue's columns. A row no list has is the catalogue's, marked aiStatus 'not-read' (no readings yet). verify/catalog.js checks
  // every difference between a list's row and its catalogue row.
  // (first the rows the owner's removed lists held, verify/sources/rows: a list's row where no list holds the datasheet now, read, no mark)
  for(const [id, c] of keptRows()){
    // (a row a list holds keeps every entry of its Rules line the unit database has (the owner's ruling of 18 Dec 2026): a list whose
    // unit carries other wargear, the Norns go Choo Choo Hive Tyrant's heavy venom cannon, never takes the Stranglethorn cannon's Blast
    // off the datasheet; that unit's own line is its entry's, as builder.js gives it for its weapons)
    if(sheets.has(id)){ const s = sheets.get(id); if(Array.isArray(s.ds.rules) && Array.isArray(c.rules)) s.ds.rules = mergeRules(s.ds.rules, c.rules); continue; }
    const s = { id, name:c.name, faction:c.faction, rows:Object.fromEntries(ROWS.map(k => [k, new Map()])), unitObs:[], all:[], uconf:new Set(), catalog:'kept' };
    s.ds = {}; for(const f of Object.keys(c)) if(!ROWS.includes(f)) s.ds[f] = JSON.parse(JSON.stringify(c[f]));
    for(const kind of ROWS) for(const r of c[kind] || []){ let rk = rowKey(kind, r.name); if(s.rows[kind].has(rk)) rk = rk + '\0' + (r.group || ''); s.rows[kind].set(rk, { key:rk, obs:[], ds:JSON.parse(JSON.stringify(r)), conflict:new Set(), catalog:true }); }
    sheets.set(id, s);
  }
  for(const [id, c] of catalogRows()){
    let s = sheets.get(id);
    if(!s){
      s = { id, name:c.name, faction:c.faction, rows:Object.fromEntries(ROWS.map(k => [k, new Map()])), unitObs:[], all:[], uconf:new Set(), catalog:'only' };
      s.ds = { name:c.name, faction:c.faction };
      sheets.set(id, s);
    } else s.catalog = 'shared';
    // (a unit fact the catalogue fills on a row a list has: an attached unit's entry keeps its own, as before, catFilled)
    s.catFilled = new Set();
    for(const f of DS_UNIT.slice(1).concat(CAT_COLS)) if(c[f] !== undefined && !(f in s.ds) && !s.uconf.has(f)){ s.ds[f] = c[f]; if(s.catalog === 'shared') s.catFilled.add(f); }
    // (not a catalogue whose AI layers are written, aiRead: its rows are read, verify/catalog-armies.js places them)
    if(s.catalog === 'only' && !require('./catalog-armies').readFactions().includes(c.faction)) s.ds.aiStatus = 'not-read';
    for(const kind of ROWS) for(const r of c[kind] || []){
      // (a weapon profile of another group under the same name, the Bloodthirster's "strike" of its Axe of Khorne next to a list's Great axe
      // of Khorne one: a row of its own; the lists' rows find theirs first, by name, as before)
      let rk = rowKey(kind, r.name), R = s.rows[kind].get(rk);
      if(R && (kind === 'ranged' || kind === 'melee') && (R.ds.group || null) !== (r.group || null)){ rk = rk + '\0' + (r.group || ''); R = s.rows[kind].get(rk); }
      if(!R){
        // (a catalogue row's ability no list has: GW's words, as a list's, gwWords)
        const ds = Object.assign({}, r);
        if(kind === 'abilities'){ const w = GWO().gwWordsOf(c.faction, { name:c.name, abilities:c.abilities }, ds); if(w){ ds.text = w.text; if(w.name !== ds.name){ ds.name = w.name; rk = rowKey(kind, ds.name); } } }
        s.rows[kind].set(rk, { key:rk, obs:[], ds, conflict:new Set(), catalog:true }); continue;
      }
      for(const f of Object.keys(r)) if(!(f in R.ds) && !R.conflict.has(f)) R.ds[f] = r[f];
    }
  }
  // each datasheet's rows in GW's order (verify/gw-order.js), whichever list shows them first, a faction catalogue's rows too (after the
  // catalogue's rows are in: they sit where GW's page has them, not after the lists'); a catalogue row's keywords and Rules line likewise:
  // GW's keywords (gwKeywords: BSData's categories for its name keyword) in GW's order, as a list's unit's
  for(const s of sheets.values()){
    const g = GWO().sheet(s.id, Object.assign({ name:s.name, faction:s.faction }, Object.fromEntries(ROWS.map(k => [k, [...s.rows[k].values()].map(R => Object.assign({}, R.obs.length ? R.obs[0].r : R.ds, { _k:R.key }))]))));
    for(const kind of ['ranged', 'melee', 'abilities']){
      const rs = g[kind].map(r => s.rows[kind].get(r._k));
      s.rows[kind] = new Map(rs.map(R => [R.key, R]));
    }
    if(s.catalog === 'only' || (s.catFilled && (s.catFilled.has('kw') || s.catFilled.has('rules')))) GWO().catalogSheet(s.ds, s.id, [...s.rows.abilities.values()].map(R => R.ds));
    // (and its Rules line: every weapon ability of all its weapon options, weaponRules)
    // (and the weapon abilities a datasheet ability always gives its attacks, abilityWeaponKw: "This unit’s attacks have [SUSTAINED HITS 1]."
    // (Watch Captain Artemis' Tactical Instinct), Press the Attack's first bullet; the owner's rule, a Rules line lists every weapon ability
    // the unit carries, a rule's included)
    if(Array.isArray(s.ds.rules)) s.ds.rules = withWeaponRules(R.D, s.ds.rules, ['ranged', 'melee'].flatMap(k => [...s.rows[k].values()].map(x => x.ds)).concat(abilityWeaponKw([...s.rows.abilities.values()].map(x => x.ds))));
  }
  // comments on rows: on the datasheet's row when every place that shows it has the same; else on the lists' rows
  const SC = {}, AC = {};
  const addC = (M, p, c) => { const k = JSON.stringify(p); const x = M[k] = M[k] || { above:[], inline:[] }; x.above.push(...c.above); x.inline.push(...c.inline); };
  const rowC = new Map(), fieldC = [], readC = [];
  for(const [pk, c] of Object.entries(C)){
    const p = JSON.parse(pk);
    if(p[1] !== 'units' || p.length < 4){ addC(AC, p, c); continue; }
    const U = units.find(x => x.ai === p[0] && x.ui === p[2]), f = p[3];
    if(ROWS.includes(f) && p.length >= 5){
      const o = U.rows[f][p[4]];
      if(o.part < 0){ U.forced.add(f); addC(AC, p.slice(0, 5), c); continue; }
      if(!rowC.has(o)) rowC.set(o, { above:[], inline:[] });
      rowC.get(o).above.push(...c.above); rowC.get(o).inline.push(...c.inline);
    } else if(ROWS.includes(f) || DS_UNIT.includes(f)) fieldC.push({ U, f, c, p });
    else if(READ.includes(f)) readC.push({ U, f, n:p.length >= 5 ? p[4] : null, c });
    else addC(AC, p, c);
  }
  for(const s of sheets.values()) for(const kind of ROWS) for(const R of s.rows[kind].values()){
    const cs = R.obs.map(o => rowC.get(o));
    if(!cs.some(Boolean)) continue;
    if(cs.every(c => c && stable(c) === stable(cs[0]))){ R.comment = cs[0]; continue; }
    R.obs.forEach((o, i) => { if(cs[i]){ o.U.forced.add(o.kind); addC(AC, [o.U.ai, 'units', o.U.ui, o.kind, o.k], cs[i]); } });
  }
  // each list's entry
  const sheetOf = id => sheets.get(id);
  const findPart = (U, kind, e) => {   // as the resolver finds a row
    const rk = rowKey(kind, e.name), has = i => sheetOf(U.ids[i]).rows[kind].has(rk);
    for(let i = 0; i < U.ids.length; i++) if(U.names[i] === e.who && has(i)) return i;
    for(let i = 0; i < U.ids.length; i++) if(has(i)) return i;
    return -1;
  };
  const rowEntry = o => {
    if(o.part < 0){
      if(findPart(o.U, o.kind, o.r) >= 0) throw new Error(o.U.a.id + '/' + o.U.u.id + ': its own row ' + o.r.name + ' has the name of a datasheet row');
      return { e:o.r, plain:false };
    }
    const R = o.R, e = { name:o.r.name }, over = {};
    for(const k of Object.keys(o.r)){
      if(k === 'name' || k === 'own') continue;   // own: the datasheet's (below)
      if(listLevel(o, k)) e[k] = o.r[k];
      else if(R.conflict.has(k)) over[k] = o.r[k];
    }
    for(const k of Object.keys(R.ds)) if(k !== 'name' && !(k in o.r) && !FP_KEYS.includes(k)) e[k] = null;
    for(const k of R.conflict) if(!(k in o.r) && !listLevel(o, k) && !FP_KEYS.includes(k)) over[k] = null;
    if(findPart(o.U, o.kind, e) !== o.part) e.of = o.part;
    // (a datasheet with two rows of this name, of two weapons: the entry names its row's group, as the resolver finds it by both)
    if(o.kind !== 'stats' && [...o.sheet.rows[o.kind].values()].some(x => x !== R && String(x.key).split('\0')[0] === R.ds.name)) e.group = R.ds.group || null;
    if(o.why) e.why = o.why;
    if(Object.keys(over).length) e.over = over;
    return { e, plain:Object.keys(e).length === 1 && e.name === R.key };
  };
  const entries = units.map(U => {
    const u = U.u, s0 = sheetOf(U.ids[0]), e = { id:u.id, ds:U.multi ? U.ids : U.ids[0] }, over = {};
    for(const k of order.unit){
      if(!(k in u) || k === 'id' || k === 'name') continue;
      if(ROWS.includes(k) || READ.includes(k)) continue;
      if(DS_UNIT.includes(k)){
        if(!U.multi){ if(s0.uconf.has(k)) over[k] = u[k]; else if((U.why[k] || k === 'rules') && !eq(u[k], s0.ds[k])) e[k] = u[k]; }
        else if(!eq(u[k], s0.ds[k]) || (s0.catFilled && s0.catFilled.has(k))) e[k] = u[k];
      } else e[k] = u[k];
    }
    for(const k of Object.keys(u)) if(!(k in e) && !order.unit.includes(k) && !READ.includes(k)) e[k] = u[k];
    for(const k of READ) if(k in U.readEntry) e[k] = U.readEntry[k];
    for(const k of DS_UNIT.slice(1)){
      if(k in u) continue;
      if(U.multi){ if(k in s0.ds) e[k] = null; }
      else if(s0.uconf.has(k)) over[k] = null;
    }
    for(const kind of ROWS){
      const def = !U.multi && s0.rows[kind].size;
      if(!Array.isArray(u[kind])){ if(def) e[kind] = null; continue; }
      const rs = U.rows[kind].map(rowEntry);
      const same = !U.multi && !U.forced.has(kind) && rs.length === s0.rows[kind].size && rs.every(x => x.plain) && [...s0.rows[kind].keys()].every((k, i) => rs[i].e.name === k);
      if(!same) e[kind] = rs.map(x => x.e);
    }
    const why = Object.fromEntries(Object.entries(U.why).filter(([k]) => k in e));
    if(Object.keys(why).length) e.why = why;
    if(Object.keys(over).length) e.over = over;
    // the entry's keys: id, ds, then as resolved units list them, over last
    const out = { id:e.id, ds:e.ds };
    for(const k of order.unit.concat(ROWS)) if(k in e && !(k in out)) out[k] = e[k];
    for(const k of Object.keys(e)) if(!(k in out) && k !== 'over' && k !== 'why') out[k] = e[k];
    if(e.why) out.why = e.why;
    if(e.over) out.over = e.over;
    U.entry = out;
    return out;
  });
  // comments on readings: on the entry's own (its key, its own reading, the name standing for a row's); on the datasheet's reading (or
  // its key) when every unit that shows it has the same; else on the entry's first line
  const tableLater = [], keyC = [], elC = new Map();
  const toName = (U, c) => addC(AC, [U.ai, 'units', U.ui, 'id'], c);   // (its first line: a datasheet's name comment would not come back from --expand)
  for(const x of readC){
    const U = x.U, e = U.entry, kind = x.f;
    if(x.n === null){ if(e[kind]) addC(AC, [U.ai, 'units', U.ui, kind], x.c); else if(kind in e) toName(U, x.c); else keyC.push(x); continue; }
    const r = U.read[kind][x.n];
    if(!r){ toName(U, x.c); continue; }
    if(!(r.g && r.g.agreed)){ const i = (e[kind] || []).indexOf(r.m); if(i >= 0) addC(AC, [U.ai, 'units', U.ui, kind, i], x.c); else toName(U, x.c); continue; }
    const j = r.g.obs.get(U).indexOf(r), k = r.g.key + '\0' + j;
    if(!elC.has(k)) elC.set(k, { g:r.g, j, kind, by:new Map() });
    const m = elC.get(k).by.get(U) || { above:[], inline:[] }; m.above.push(...x.c.above); m.inline.push(...x.c.inline); elC.get(k).by.set(U, m);
  }
  for(const { g, j, kind, by } of elC.values()){
    const cs = [...g.obs.keys()].map(U => by.get(U));
    if(g.cls === 'ds' && cs.every(c => c && stable(c) === stable(cs[0]))){ const J = RT.rowRead('ds\0' + g.sid, kind).findIndex(y => y.g === g) + j; tableLater.push([[g.sid, kind, J], cs[0]]); continue; }
    for(const [U, c] of by){ const i = (U.entry[kind] || []).indexOf(g.from); if(i >= 0) addC(AC, [U.ai, 'units', U.ui, kind, i], c); else toName(U, c); }
  }
  { const bySid = new Map(); for(const x of keyC){ const k = x.U.ids[0] + '\0' + x.f; if(!bySid.has(k)) bySid.set(k, new Map()); const m = bySid.get(k).get(x.U) || { above:[], inline:[] }; m.above.push(...x.c.above); m.inline.push(...x.c.inline); bySid.get(k).set(x.U, m); }
    for(const [k, by] of bySid){ const [sid, kind] = k.split('\0'); const all = units.filter(U => U.ids[0] === sid && !(kind in U.entry)), cs = all.map(U => by.get(U));
      if(RT.rowRead('ds\0' + sid, kind).length && cs.every(c => c && stable(c) === stable(cs[0]))) tableLater.push([[sid, kind], cs[0]]);
      else for(const [U, c] of by) toName(U, c); } }
  // comments on a unit's datasheet facts: on its entry when it lists them, on the datasheet when every unit of it has the same
  const fc = new Map();
  for(const x of fieldC){
    if(x.f in x.U.entry){ addC(AC, x.p.slice(0, 4), x.c); continue; }
    if(x.U.entry.over && x.f in x.U.entry.over){ addC(AC, x.p.slice(0, 3).concat('over'), x.c); continue; }
    const k = x.U.ids[0] + '\0' + x.f;
    if(!fc.has(k)) fc.set(k, []);
    fc.get(k).push(x);
  }
  for(const [k, xs] of fc){
    const [sid, f] = k.split('\0'), s = sheetOf(sid);
    const all = s.all.filter(U => !(f in U.entry) && !(U.entry.over && f in U.entry.over));
    const merged = new Map(); for(const x of xs){ const m = merged.get(x.U) || { above:[], inline:[] }; m.above.push(...x.c.above); m.inline.push(...x.c.inline); merged.set(x.U, m); }
    // (a unit a new list just added in full, with no comment on the field: the others' one comment stays on the datasheet)
    const cs = all.map(U => merged.get(U)), said = cs.filter(Boolean);
    if(said.length && said.every(c => stable(c) === stable(said[0]))){ (s.fieldComments = s.fieldComments || {})[f] = said[0]; continue; }
    for(const [U, c] of merged) addC(AC, [U.ai, 'units', U.ui, 'ds'], c);
  }
  // the datasheets: by faction (FACTIONS' order), then as the lists first show them
  const factionOrder = [...new Set(armies.map(a => a.faction).concat([...sheets.values()].map(s => s.faction)))];
  const list = [...sheets.values()].sort((x, y) => factionOrder.indexOf(x.faction) - factionOrder.indexOf(y.faction));
  const table = {}, tableC = {};
  for(const s of list){
    const d = Object.assign({}, s.ds);
    for(const kind of READ){ const rr = RT.rowRead('ds\0' + s.id, kind); if(rr.length) d[kind] = rr.map(y => y.o); }
    for(const kind of ROWS) if(s.rows[kind].size) d[kind] = [...s.rows[kind].values()].map(R => R.ds);
    const o = { name:d.name, faction:d.faction };
    for(const k of order.unit.concat(ROWS)) if(k in d && !(k in o)) o[k] = d[k];
    for(const k of Object.keys(d)) if(!(k in o)) o[k] = d[k];
    table[s.id] = o;
    for(const kind of ROWS) [...s.rows[kind].values()].forEach((R, j) => { if(R.comment) addC(tableC, [s.id, kind, j], R.comment); });
    for(const [f, c] of Object.entries(s.fieldComments || {})) addC(tableC, [s.id, f], c);
  }
  for(const [p, c] of tableLater) addC(tableC, p, c);
  const armiesNew = armies.map((a, ai) => Object.assign({}, a, { units:units.filter(U => U.ai === ai).map(U => U.entry) }));
  return { armies:armiesNew, sheets:table, order, armyComments:AC, sheetComments:tableC, conflicts, notes, RT, shared:list.filter(s => s.all.length + 0 > 1 || s.rows.stats.size && [...s.rows.stats.values()].some(R => new Set(R.obs.map(o => o.U)).size > 1)).length };
}

// ------------------------------------------------------------------------------------------------------------------
// the readings: each on the row of the rule it reads (docs/tables.md, "Readings")
// ------------------------------------------------------------------------------------------------------------------
const nmR = s => String(s).toLowerCase().replace(/[’‘]/g, "'");
const hasN = (list, x) => (list || []).some(y => nmR(y) === nmR(x));
const NEEDS_KEYS = ['all', 'any', 'none', 'rule'];   // the needs the resolver reads (a detachment rule's, for its readings)
const meetsN = (n, u) => !n || (!n.all || n.all.every(k => hasN(u.kw, k))) && (!n.any || n.any.some(k => hasN(u.kw, k))) && !(n.none || []).some(k => hasN(u.kw, k)) && (!n.rule || n.rule.some(r => hasN(u.rules, r)));
const detRulesOf = d => d && d.rule ? [d.rule].concat(d.moreRules || []) : [];
const unFp = v => JSON.parse(JSON.stringify(v, (k, x) => FP_KEYS.includes(k) ? undefined : x));
const isOwnRow = ab => /\b(Enhancement|Upgrade)\b/.test(ab.tag || '');
// a core rule a unit's Rules line or one of its weapons names ("Damaged 5", Conversion): the glossary entry, with the name for one
// with its value in its name (as verify/helpers.js cites it)
function coreText(D, name){
  if(D.rules[name]) return D.rules[name];
  const k = ((D.ruleAliases || []).find(([re]) => re.test(name)) || [])[1];
  return k && D.rules[k] && /\d/.test(name) ? name + ': ' + D.rules[k] : null;
}
// the exact text a reading of a unit was read from: the unit's ability of that name (or the ability with an option of that name,
// "**Shroudpsalm (Aura):**"), the army or detachment rule it names, the enhancement, a core rule, a stratagem
function readSource(D, a, u, m){
  const F = D.factions[a.faction] || {}, dets = (a.detachments || []).map(d => (F.detachments || {})[d]).filter(Boolean);
  const rn = m.rule || m.from;
  const rule = (F.armyRules || []).find(r => r.name === rn) || dets.flatMap(detRulesOf).find(r => r.name === rn);
  if(m.rule && rule) return ruleText(rule);
  const ab = (u.abilities || []).find(x => x.name === m.from) || (u.abilities || []).find(x => String(x.text || '').includes('**' + m.from));
  if(ab) return ab.text;
  if(rule) return ruleText(rule);
  const e = dets.flatMap(d => d.enhancements || []).find(x => x.name === m.from); if(e) return e.text;
  const c = coreText(D, m.from); if(c) return c;
  const st = dets.flatMap(d => d.stratagems || []).concat(D.coreStratagems).find(x => x.name === m.from || x.id === m.from);
  return st ? stratText(st) : null;
}
// every text a reading of a unit uses, the one it reads first (readSource), then: the rule an ability's tag names that says how it is
// used (a Bondsman Duty: the Bondsman army rule's pick, 12", until your next Command phase); for a value it sets outright on a weapon
// (Possessed Lord's A 10, not Battle Protocols' +2), what gave that weapon its value in the list (its from: Relentless Rage, an
// enhancement). Its readOf is their fingerprints in that order, joined with "+".
function readSources(D, a, u, m){
  const main = readSource(D, a, u, m);
  if(main == null) return null;
  const F = D.factions[a.faction] || {}, dets = (a.detachments || []).map(d => (F.detachments || {})[d]).filter(Boolean);
  const rules = (F.armyRules || []).concat(dets.flatMap(detRulesOf)), out = [{ name:m.rule || m.from, text:main }];
  const put = (name, text) => { if(text != null && !out.some(x => x.name === name)) out.push({ name, text }); };
  const named = n => { const r = rules.find(x => x.name === n); if(r) return ruleText(r); const e = dets.flatMap(d => d.enhancements || []).find(x => x.name === n); if(e) return e.text;
    const ab = (u.abilities || []).find(x => x.name === n); return ab ? ab.text : null; };
  const ab = (u.abilities || []).find(x => x.name === m.from) || (u.abilities || []).find(x => String(x.text || '').includes('**' + m.from));
  if(ab) for(const t of String(ab.tag || '').split(' · ')){ const r = rules.find(x => x.name === t); if(r) put(r.name, ruleText(r)); }
  if(m.weapon && m.set){ const w = [].concat(u.ranged || [], u.melee || []).find(x => x.name === m.weapon || x.group === m.weapon);
    for(const [k, v] of Object.entries(m.set)) if(!/^[+-]/.test(String(v)) && w && w.from && w.from[k]) for(const n of [].concat(w.from[k])) put(n, named(n)); }
  return out;
}
const readFp = srcs => srcs.map(x => fp(x.text)).join('+');
// verify/derive.js's fixed rules for readings, loaded on first use (derive.js loads this file)
let deriveReadings_ = null;
const deriveReadings = (text, name) => (deriveReadings_ || (deriveReadings_ = require('./derive').readingsOf))(text, name);

function readingTables(R, units, conflicts){
  const D = R.D, prevSheets = R.S ? R.S.value : {}, F = fk => D.factions[fk] || {};
  // where a reading of a unit is from: { cls:'ds', p (the part) } | { cls:'rule', path } | { cls:'enh', path } | { cls:'own', why }
  const enhPath = U => { const u = U.u, a = U.a, f = F(a.faction);
    for(const dk of a.detachments) for(const [i, e] of (((f.detachments || {})[dk] || {}).enhancements || []).entries()) if(e.name === u.enhancement || e.name === u.upgrade) return { path:[a.faction, 'detachments', dk, 'enhancements', i], e };
    return null; };
  const ruleOf = (U, rn) => { const a = U.a, f = F(a.faction);
    const i = (f.armyRules || []).findIndex(r => r.name === rn);
    if(i >= 0) return { path:[a.faction, 'armyRules', i], r:f.armyRules[i], army:true };
    for(const dk of a.detachments){ const d = (f.detachments || {})[dk]; if(!d) continue;
      if(d.rule && d.rule.name === rn) return { path:[a.faction, 'detachments', dk, 'rule'], r:d.rule };
      const j = (d.moreRules || []).findIndex(r => r.name === rn); if(j >= 0) return { path:[a.faction, 'detachments', dk, 'moreRules', j], r:d.moreRules[j] }; }
    return null; };
  const ruleApplies = (U, x) => x.army ? hasN(U.u.rules, x.r.name) : (!x.r.needs || Object.keys(x.r.needs).every(k => NEEDS_KEYS.includes(k))) && meetsN(x.r.needs, U.u);
  const partOfAbility = (U, name) => {
    const rs = U.rows.abilities || [], hit = rs.find(o => o.r.name === name) || rs.find(o => String(o.r.text || '').includes('**' + name));
    return hit ? { part:hit.part, row:hit.r } : null; };
  const coreOf = (U, name) => !U.multi && (hasN(U.u.rules, name) || [].concat(U.u.ranged || [], U.u.melee || []).some(w => (w.kw || []).some(k => nmR(k).startsWith(nmR(name))))) && coreText(D, name);
  function classify(U, m){
    if(m[READ_WHY]) return { cls:'own', why:m[READ_WHY] };   // the list's own, with its reason (a bodyguard's weapons, an enhancement)
    const rn = m.rule || m.from, rule = ruleOf(U, rn);
    if(m.rule && rule){ if(ruleApplies(U, rule)) return { cls:'rule', path:rule.path, rule:rule.r }; return { cls:'own', why:null, cant:'the rule it names (' + rn + ') does not reach this unit as the resolver places a rule\'s readings' }; }
    const ab = partOfAbility(U, m.from);
    if(ab && ab.part >= 0) return { cls:'ds', p:ab.part };
    if(ab){
      const e = enhPath(U);
      if(e && e.e.name === m.from && isOwnRow(ab.row)) return { cls:'enh', path:e.path, enh:e.e };
      return { cls:'own', why:'its ' + (ab.row.tag || 'own ability') + ' ' + ab.row.name + ' (a row of this list only)' };
    }
    if(rule){ if(ruleApplies(U, rule)) return { cls:'rule', path:rule.path, rule:rule.r }; return { cls:'own', why:null, cant:'the rule ' + rn + ' does not reach this unit as the resolver places a rule\'s readings' }; }
    const e = enhPath(U); if(e && e.e.name === m.from) return { cls:'enh', path:e.path, enh:e.e };
    if(coreOf(U, m.from)) return { cls:'ds', p:0, core:true };
    return { cls:'own', why:null, cant:'nothing of the unit or the list it is from is named ' + m.from };
  }
  const gkey = (U, kind, c, from) => kind + '\0' + (c.cls === 'ds' ? 'ds\0' + U.ids[c.p] : c.cls + '\0' + JSON.stringify(c.path)) + '\0' + from;
  const groups = new Map(), owns = [];
  for(const U of units){
    U.read = {};
    for(const kind of READ){
      U.read[kind] = (U.u[kind] || []).map((m, n) => {
        const c = classify(U, m), x = { U, kind, n, m, c };
        if(c.cls === 'own'){ owns.push(x); return x; }
        const k = gkey(U, kind, c, m.from);
        if(!groups.has(k)) groups.set(k, { key:k, kind, from:m.from, cls:c.cls, sid:c.cls === 'ds' ? U.ids[c.p] : null, path:c.path || null, src:c, obs:new Map() });
        x.g = groups.get(k);
        return x;
      });
    }
  }
  // who each group is for, as the resolver places it: every unit with that datasheet whose part has the ability (or core rule);
  // every unit the rule reaches; the bearer of the enhancement
  for(const g of groups.values()){
    for(const U of units){
      let on = false;
      if(g.cls === 'ds'){ const p = U.ids.indexOf(g.sid); if(p >= 0){ const ab = partOfAbility(U, g.from); on = ab ? ab.part === p : (p === 0 && !!coreOf(U, g.from)); } }
      else if(g.cls === 'rule'){ if(U.a.faction === g.path[0]){ const x = ruleOf(U, g.src.rule.name); on = !!x && JSON.stringify(x.path) === JSON.stringify(g.path) && ruleApplies(U, x); } }
      else { const e = enhPath(U); on = !!e && JSON.stringify(e.path) === JSON.stringify(g.path); }
      if(on) g.obs.set(U, U.read[g.kind].filter(x => x.g === g));
    }
  }
  // a group every unit it is for has alike goes on its row; else it is a conflict: each list keeps its own
  const readConflicts = [], derived = [];
  const whereOf = g => g.cls === 'ds' ? g.sid : g.path[0] + ' · ' + g.path.slice(1).join(' · ');
  for(const g of groups.values()){
    // (a unit with its own reading of this, for a reason of the list (listWhy), does not vote: it shows its own)
    const voters = [...g.obs.entries()].filter(([U]) => !U.read[g.kind].some(x => x.c.cls === 'own' && x.m[READ_WHY] && x.m.from === g.from));
    const vals = voters.map(([U, xs]) => ({ U, v:stable(unFp(xs.map(x => x.m))) }));
    if(vals.length && vals.every(v => v.v === vals[0].v)){
      g.agreed = true;
      const first = voters.map(([, xs]) => xs).find(xs => xs.length);
      if(!first){ g.agreed = false; continue; }
      g.list = first.map((x, j) => { const o = JSON.parse(JSON.stringify(x.m)); for(const k of [READ_FP, READ_BY]){ const w = voters.map(([, xs]) => xs[j] && xs[j].m[k]).find(v => v !== undefined); if(w !== undefined) o[k] = w; else delete o[k]; } return o; });
      // readings verify/derive.js's fixed rules give from the text: written from it (readBy:'derive'); one whose text changed is
      // written again from the new text
      if(g.cls === 'ds' || g.cls === 'enh'){
        const [U0, xs0] = [...g.obs.entries()].find(([, xs]) => xs.length);
        const text = readSource(D, U0.a, U0.u, xs0[0].m), d = text != null ? deriveReadings(text, g.from) : null, want = d && d[g.kind] ? d[g.kind] : null;
        const was = g.list.some(o => o[READ_BY] === 'derive');
        const dfp = o => readFp(readSources(D, U0.a, U0.u, o) || [{ text }]);
        if(want && stable(want) === stable(unFp(g.list))){ g.list = g.list.map(o => Object.assign(unFp(o), { [READ_FP]:dfp(o), [READ_BY]:'derive' })); derived.push(g); }
        else if(was){ g.list = (want || []).map(o => Object.assign({}, o, { [READ_FP]:dfp(o), [READ_BY]:'derive' })); g.rederived = true; if(want) derived.push(g); }
      }
    } else {
      g.agreed = false;
      const by = new Map(); for(const v of vals){ if(!by.has(v.v)) by.set(v.v, []); by.get(v.v).push(v.U); }
      readConflicts.push({ where:whereOf(g), field:g.kind + ' · ' + g.from, values:[...by.entries()].map(([v, us]) => ({ value:JSON.parse(v), lists:us.map(U => U.a.id + '/' + U.u.id) })) });
    }
  }
  // each row's readings, in the order the lists show them (the one data.js has, where it fits)
  const rowLists = new Map();   // "ds\0sid" | JSON path -> { kind: [group] }
  const rowKeyOf = g => g.cls === 'ds' ? 'ds\0' + g.sid : JSON.stringify(g.path);
  for(const g of groups.values()) if(g.agreed && g.list.length){ const k = rowKeyOf(g); if(!rowLists.has(k)) rowLists.set(k, {}); (rowLists.get(k)[g.kind] = rowLists.get(k)[g.kind] || []).push(g); }
  const prevFroms = (k, kind) => { const row = k.startsWith('ds\0') ? prevSheets[k.slice(3)] : JSON.parse(k).reduce((o, x) => o && o[x], D.factions);
    return row && Array.isArray(row[kind]) ? [...new Set(row[kind].map(m => m.from))] : null; };
  for(const [k, m] of rowLists) for(const kind of Object.keys(m)){
    const seqs = units.map(U => [...new Set(U.read[kind].filter(x => x.g && rowKeyOf(x.g) === k && x.g.agreed).map(x => x.g.from))]).filter(s => s.length);
    const ord = keyOrder(seqs, prevFroms(k, kind));
    m[kind].sort((x, y) => ord.indexOf(x.from) - ord.indexOf(y.from));
  }
  const rowRead = (k, kind) => ((rowLists.get(k) || {})[kind] || []).flatMap(g => g.list.map(o => ({ o, g })));
  // each unit: the readings the rows give it (as the resolver orders them), its own after; where that is not the list's order, the
  // whole list with names for the rows' readings
  for(const U of units){
    const a = U.a, u = U.u, f = F(a.faction), e = enhPath(U);
    U.readEntry = {}; U.readWhy = {};
    for(const kind of READ){
      const t = [];
      (f.armyRules || []).forEach((r, i) => { if(hasN(u.rules, r.name)) t.push(...rowRead(JSON.stringify([a.faction, 'armyRules', i]), kind)); });
      U.ids.forEach(id => t.push(...rowRead('ds\0' + id, kind)));
      if(e) t.push(...rowRead(JSON.stringify(e.path), kind));
      for(const dk of a.detachments){ const d = (f.detachments || {})[dk]; if(!d) continue;
        if(d.rule && meetsN(d.rule.needs, u)) t.push(...rowRead(JSON.stringify([a.faction, 'detachments', dk, 'rule']), kind));
        (d.moreRules || []).forEach((r, j) => { if(meetsN(r.needs, u)) t.push(...rowRead(JSON.stringify([a.faction, 'detachments', dk, 'moreRules', j]), kind)); }); }
      const actual = U.read[kind], own = actual.filter(x => !(x.g && x.g.agreed));
      for(const x of own) if(x.c.cls === 'own' && x.c.why) (U.readWhy[kind] = U.readWhy[kind] || {})[x.m.from] = x.c.why;
      const shown = xs => stable(unFp(xs));
      // (a group written again from its new text: the unit shows what its row now gives)
      const act = actual.flatMap(x => x.g && x.g.rederived ? (x === actual.find(y => y.g === x.g) ? x.g.list : []) : [x.g && x.g.agreed ? x.g.list[x.g.obs.get(U).indexOf(x)] : x.m]);
      const ownM = own.map(x => x.m);
      if(!act.length && !t.length) continue;
      if(!act.length){ U.readEntry[kind] = null; continue; }
      if(shown(t.map(y => y.o).concat(ownM)) === shown(act)){ if(ownM.length) U.readEntry[kind] = ownM; continue; }
      // the whole list: a name for each group of the rows' readings, the list's own in full
      const full = [], done = new Set();
      for(const x of actual){
        if(x.g && x.g.agreed){ if(!done.has(x.g.from)){ done.add(x.g.from); full.push(x.g.from); } }
        else full.push(x.m);
      }
      const exp = full.flatMap(y => typeof y === 'string' ? t.filter(z => z.o.from === y).map(z => z.o) : [y]);
      if(!full.some(y => typeof y === 'string') || shown(exp) !== shown(act)) throw new Error(U.a.id + '/' + U.u.id + ' ' + kind + ': its readings cannot be written as the rows\' readings and its own');
      U.readEntry[kind] = full;
    }
  }
  const cant = owns.filter(x => x.c.cant).map(x => ({ where:x.U.a.id + '/' + x.U.u.id + ' · ' + x.kind + ' · ' + x.m.from, why:x.c.cant }));
  return { groups, rowLists, rowRead, readConflicts, derived, cant, owns };
}

// ------------------------------------------------------------------------------------------------------------------
// writing
// ------------------------------------------------------------------------------------------------------------------
const HEAD = ['id', 'ds', 'name', 'short', 'role', 'pts', 'copies', 'ptsNote', 'enhancement', 'enhOn', 'upgrade', 'warlord', 'warlordOn'];
const ATTACH = ['leads', 'support', 'also'];
const ARMY_HEAD = [['id', 'name', 'faction', 'points', 'pointsUsed'], ['battleSize', 'disposition']];
function writer(C){
  const lines = [];
  const cm = p => C[JSON.stringify(p)];
  // one line: its text, the paths of what starts on it (their comments: above it, and at its end)
  const line = (indent, text, paths) => {
    const above = [], inline = [];
    for(const p of paths){ const c = cm(p); if(c){ above.push(...c.above); inline.push(...c.inline); } }
    for(const a of above) lines.push(indent + '//' + a);
    lines.push(indent + text + (inline.length ? ' //' + inline.join(' //') : ''));
  };
  const isBlock = v => Array.isArray(v) && v.length > 0 && v.every(x => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof RegExp));
  // an object's keys, a few to a line (head groups), arrays of objects one row to a line
  function fields(o, p, indent, groups){
    const keys = Object.keys(o), done = new Set(), out = [];
    for(const k of keys){
      if(done.has(k)) continue;
      const g = groups.find(g => g.includes(k));
      if(g && !isBlock(o[k])){
        const ks = keys.filter(x => g.includes(x) && !done.has(x) && !isBlock(o[x]));
        ks.forEach(x => done.add(x));
        out.push({ text:ks.map(x => key(x) + ':' + lit(o[x])).join(', '), paths:ks.map(x => p.concat(x)) });
      } else {
        done.add(k);
        if(isBlock(o[k])) out.push({ block:k, rows:o[k], path:p.concat(k) });
        else out.push({ text:key(k) + ':' + lit(o[k]), paths:[p.concat(k)] });
      }
    }
    out.forEach((x, i) => {
      const comma = i < out.length - 1 ? ',' : '';
      if(x.text !== undefined) return line(indent, x.text + comma, x.paths);
      line(indent, key(x.block) + ':[', [x.path]);
      x.rows.forEach((r, j) => line(indent + '  ', lit(r) + (j < x.rows.length - 1 ? ',' : ''), [x.path.concat(j)].concat(deeper(x.path.concat(j)))));
      lines.push(indent + ']' + comma);
    });
  }
  // comments deeper inside a row written on one line: on that line
  const deeper = p => { const s = JSON.stringify(p).slice(0, -1) + ','; return Object.keys(C).filter(k => k.startsWith(s)).map(k => JSON.parse(k)); };
  return { lines, line, fields };
}
function armiesText(armies, C){
  const W = writer(C);
  W.lines.push('const ARMIES = [');
  armies.forEach((a, ai) => {
    W.line('', '{', [[ai]]);
    const head = Object.assign({}, a); delete head.units;
    W.fields(head, [ai], '  ', ARMY_HEAD);
    W.lines[W.lines.length - 1] += ',';
    W.line('  ', 'units:[', [[ai, 'units']]);
    a.units.forEach((u, ui) => {
      W.line('    ', '{', [[ai, 'units', ui]]);
      W.fields(u, [ai, 'units', ui], '      ', [HEAD, ATTACH]);
      W.lines.push('    }' + (ui < a.units.length - 1 ? ',' : ''));
    });
    W.lines.push('  ]');
    W.lines.push('},');
  });
  W.lines.push('];');
  return W.lines.join('\n');
}
function sheetsText(sheets, C){
  const W = writer(C);
  W.lines.push('const DATASHEETS = {');
  const ids = Object.keys(sheets);
  ids.forEach((id, i) => {
    W.line('', q(id) + ':{', [[id]]);
    W.fields(sheets[id], [id], '  ', [['name', 'faction', 'role']]);
    W.lines.push('}' + (i < ids.length - 1 ? ',' : ''));
  });
  W.lines.push('};');
  return W.lines.join('\n');
}
function orderText(order){
  return 'const TABLE_ORDER = {\n' + Object.entries(order).map(([k, v]) => '  ' + k + ':' + lit(v)).join(',\n') + '\n};';
}
function ruleTablesText(T){
  const rows = (name, rs) => 'const ' + name + ' = [\n' + rs.map(r => '  ' + lit(r)).join(',\n') + '\n];';
  return [MARK.rules[0], '// RULE_OPTIONS: the options inside a rule or ability (Blessings of Khorne\'s, Try Dat Button!\'s), each with the phases its',
    '// text gives: trigger (when it is used) and used (where its effect is used); phases = both. GRANTS: a rule or option giving',
    '// units an ability or keyword ("BLOOD LEGIONS units from your army gain the Blessings of Khorne ability"), to whom (needs) and',
    '// while what. Derived from the words by verify/derive.js\'s rule tables; derive.js checks them against the words every run.',
    rows('RULE_OPTIONS', T.options), rows('GRANTS', T.grants), MARK.rules[1]].join('\n');
}

// FACTIONS with each rule's and enhancement's readings (mods, aura, guard: the rows readingTables gives), as it is otherwise
function factionsText(src, RT){
  const c = constant(src, 'FACTIONS'), edits = [], same = (p, q) => p.length === q.length && p.every((x, i) => x === q[i]);
  const props = p => c.nodes.filter(n => n.prop && n.path.length === p.length + 1 && same(n.path.slice(0, -1), p));
  const rows = [];
  for(const [fk, f] of Object.entries(c.value)){
    (f.armyRules || []).forEach((r, i) => rows.push([fk, 'armyRules', i]));
    for(const [dk, d] of Object.entries(f.detachments || {})){
      if(d.rule) rows.push([fk, 'detachments', dk, 'rule']);
      (d.moreRules || []).forEach((r, i) => rows.push([fk, 'detachments', dk, 'moreRules', i]));
      (d.enhancements || []).forEach((r, i) => rows.push([fk, 'detachments', dk, 'enhancements', i]));
    }
  }
  for(const p of rows){
    const row = p.reduce((o, x) => o[x], c.value), ps = props(p);
    for(const kind of READ){
      const want = RT.rowRead(JSON.stringify(p), kind).map(y => y.o), at = ps.findIndex(n => n.path[n.path.length - 1] === kind);
      if(at >= 0 && !want.length){ const n = ps[at]; edits.push(at > 0 ? { at:ps[at - 1].end, del:n.end - ps[at - 1].end, text:'' } : { at:n.pos, del:(ps[1] ? ps[1].pos : n.end) - n.pos, text:'' }); }
      else if(at >= 0 && stable(row[kind]) !== stable(want)){ const v = c.nodes.find(n => !n.prop && same(n.path, p.concat(kind))); edits.push({ at:v.pos, del:v.end - v.pos, text:lit(want) }); }
      else if(at < 0 && want.length){ const last = ps.reduce((x, n) => !x || n.end > x.end ? n : x, null); edits.push({ at:last.end, del:0, text:', ' + kind + ':' + lit(want) }); }
    }
  }
  edits.sort((a, b) => b.at - a.at);
  for(const e of edits) src = src.slice(0, e.at) + e.text + src.slice(e.at + e.del);
  return src;
}

const RETURN_RE = /\nreturn \{ version:VERSION[^\n]*\};\n/;
// a unit's Rules line names every weapon ability of the weapons it carries, a datasheet row's every weapon ability of all its weapon
// options (the owner's decision, 19 Dec 2026: “all it carries”; the Exocrine's bio-plasmic cannon gives it Blast and Heavy): each weapon
// keyword of GW's weapon profiles (the rows' kw, numbers held to GW's by verify/numbers.js) by the name of its rule in the glossary (data.js
// RULES: “SUSTAINED HITS 1” is Sustained Hits, “ANTI-INFANTRY 4+” Anti), or the keyword's own name where an alias of the glossary names it
// (“PISTOL”: Pistol); added after the entries the line has, in the weapons' order. A keyword with no rule in the glossary (ONE SHOT,
// CONVERSION) is no entry: its weapon shows it
function weaponRules(D, weapons){
  const names = Object.keys(D.rules || {}), al = D.ruleAliases || [], out = [];
  const title = k => String(k).toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/-Linked$/, '-linked');
  for(const w of weapons || []) for(const k of w.kw || []){
    const u = String(k).toUpperCase().replace(/:.*$/, '').trim();
    let r = names.filter(n => u === n.toUpperCase() || u.startsWith(n.toUpperCase() + ' ') || u.startsWith(n.toUpperCase() + '-')).sort((a, b) => b.length - a.length)[0] || null;
    if(!r){ const head = u.replace(/\s+(?:\d+\+?|D\d+(?:[+-]\d+)?)$/, ''); if(al.some(([re]) => re.test(head))) r = title(head); }
    if(r && !out.includes(r)) out.push(r);
  }
  return out;
}
// the weapon abilities a datasheet ability gives its unit's (or model's) attacks with no condition: a line of the ability's words that is
// all of it, "This unit’s [ranged|melee] attacks have **[X]**." (as the first line, or as a bullet of an ability that is bullets only:
// Nazdreg’s Know-wotz, Strategic Knowledge), or a plain bullet "- **[X]**." under the ability's first line "This unit’s melee attacks have:"
// (Press the Attack's first bullet; not "- Or: If …", not "- If …"); an ability with a tag (once per battle, …) or any other wording
// (a condition before or after: "If this unit made a charge move …", "… if any of the following apply:") gives none. As weapons for
// weaponRules: [{ kw:[X] }]
const abilityWeaponKw = abilities => {
  const out = [], GR = /^(?:- )?This (?:unit|model)[’']s (?:(?:ranged|melee) )?attacks have \*\*\[([^\]]+)\]\*\*\.$/i, HEAD = /^This (?:unit|model)[’']s (?:(?:ranged|melee) )?attacks have:$/i, BUL = /^- \*\*\[([^\]]+)\]\*\*\.$/;
  for(const a of abilities || []){
    if(!a || a.tag || !a.text) continue;
    const L = String(a.text).split('\n').map(l => l.trim()).filter(Boolean), allBullets = L.every(l => /^- /.test(l));
    L.forEach((l, i) => { const m = GR.exec(l); if(m && (i === 0 || allBullets)) out.push({ kw:[m[1]] }); });
    if(HEAD.test(L[0] || '')) for(const l of L.slice(1)){ const m = BUL.exec(l); if(m) out.push({ kw:[m[1]] }); }
  }
  return out;
};
const withWeaponRules = (D, rules, weapons) => { const lcN = x => String(x).toLowerCase().replace(/[’‘]/g, "'"), has = r => (rules || []).some(x => lcN(x) === lcN(r));
  const add = weaponRules(D, weapons).filter(r => !has(r)); return add.length ? (rules || []).concat(add) : rules; };
// data.js in table form, from data.js in any form
function tableForm(src, opts){
  opts = opts || {};
  const R = read(src);
  // (every list unit's Rules line: the weapon abilities of the weapons it carries, weaponRules)
  for(const a of R.armies) for(const u of a.units) if(Array.isArray(u.rules)){ const r = withWeaponRules(R.D, u.rules, [].concat(u.ranged || [], u.melee || [])); if(r !== u.rules) u.rules = r; }
  gwOrder(R);
  gwWords(R);
  if(opts.stampRows) opts.stampRows(R.armies, R.D);
  const B = build(R);
  // the parts of data.js outside the tables, as they are (FACTIONS with its rows' readings)
  let out = factionsText(src, B.RT);
  for(const m of [MARK.sheets, MARK.rules, MARK.resolver]){ const r = marked(out, m); if(r) out = out.slice(0, r.start) + out.slice(r.stop); }
  const A = constant(out, 'ARMIES');
  const sheetsBlock = MARK.sheets[0] + '\n' + sheetsText(B.sheets, B.sheetComments) + '\n' + MARK.sheets[1];
  out = out.slice(0, A.start) + armiesText(B.armies, B.armyComments) + '\n\n' + sheetsBlock + '\n' + out.slice(A.stop).replace(/^\n+/, '\n');
  const ret = RETURN_RE.exec(out);
  if(!ret) throw new Error('data.js: the return line not found');
  const before = out.slice(0, ret.index).replace(/\n+$/, '\n'), after = out.slice(ret.index + ret[0].length);
  const compose = T => before + (T ? '\n' + ruleTablesText(T) + '\n' : '') + '\n' + MARK.resolver[0] + '\n' + orderText(B.order) + '\n' + RESOLVER + '\n' + MARK.resolver[1] + '\n' + returnLine(ret[0], true, !!T) + after;
  // RULE_OPTIONS and GRANTS: what verify/derive.js reads from the words of the rules and abilities of these lists
  const { ruleTables } = require('./derive');
  const T = ruleTables(evaluate(compose(null)));
  return { text:compose({ options:T.options, grants:T.grants }), B, R };
}
function returnLine(l, tables, rules){
  l = l.replace(/armies:(?:ARMIES|resolveArmies\(ARMIES, DATASHEETS, TABLE_ORDER(?:, FACTIONS)?\))/, tables ? 'armies:resolveArmies(ARMIES, DATASHEETS, TABLE_ORDER, FACTIONS)' : 'armies:ARMIES')
    .replace(/, datasheets:DATASHEETS|, ruleOptions:RULE_OPTIONS|, grants:GRANTS/g, '');
  return l.replace(/ \};\n$/, (tables ? ', datasheets:DATASHEETS' : '') + (rules ? ', ruleOptions:RULE_OPTIONS, grants:GRANTS' : '') + ' };\n');
}
// data.js in the old form: every unit in full, no tables (the comments of the datasheets on every unit that shows them)
function oldForm(src){
  const R = read(src);
  let out = src;
  for(const m of [MARK.sheets, MARK.rules, MARK.resolver]){ const r = marked(out, m); if(r) out = out.slice(0, r.start) + out.slice(r.stop); }
  const A = constant(out, 'ARMIES');
  out = out.slice(0, A.start) + armiesText(R.armies, R.comments) + out.slice(A.stop);
  const ret = RETURN_RE.exec(out);
  return out.slice(0, ret.index) + returnLine(ret[0], false, false) + out.slice(ret.index + ret[0].length);
}

function evaluate(text){
  const ctx = { window:{} }; vm.createContext(ctx); vm.runInContext(text, ctx);
  return ctx.window.WH_DATA;
}

// ------------------------------------------------------------------------------------------------------------------
// AI-written columns: each gist and def carries the fingerprint (gistOf, defOf: 8 hex of its sha256) of the text it summarises
// ------------------------------------------------------------------------------------------------------------------
const stratText = s => ['WHEN: ' + s.when, 'TARGET: ' + s.target, 'EFFECT: ' + s.effect, s.restrictions ? 'RESTRICTIONS: ' + s.restrictions : ''].filter(Boolean).join('\n');
const ruleText = r => r.text + (r.table ? '\n' + r.table.map(t => t.join(': ')).join('\n') : '');
// every AI-written value: { table, path (in that constant), where, col, has (its fingerprint), source (the text it summarises) }
function sites(D, armies, unlisted){
  const out = [];
  const each = (table, path, where, o, source) => { for(const [col, f] of Object.entries(FINGERPRINT)) if(typeof o[col] === 'string') out.push({ table, path, where, col, fpKey:f, has:o[f], source }); };
  D.coreStratagems.forEach((x, i) => each('CORE_STRATAGEMS', [i], 'Core · ' + x.name, x, stratText(x)));
  for(const [fk, f] of Object.entries(D.factions)){
    const rule = (path, where, r) => { each('FACTIONS', path, where, r, ruleText(r)); (r.parts || []).forEach((p, i) => each('FACTIONS', path.concat('parts', i), where + ' · ' + p.name, p, ruleText(r))); };
    (f.armyRules || []).forEach((r, i) => rule([fk, 'armyRules', i], f.name + ' army rule · ' + r.name, r));
    for(const [dk, d] of Object.entries(f.detachments || {})){
      if(d.rule) rule([fk, 'detachments', dk, 'rule'], f.name + ' · ' + d.name + ' rule · ' + d.rule.name, d.rule);
      (d.moreRules || []).forEach((r, i) => rule([fk, 'detachments', dk, 'moreRules', i], f.name + ' · ' + d.name + ' rule · ' + r.name, r));
      (d.stratagems || []).forEach((x, i) => each('FACTIONS', [fk, 'detachments', dk, 'stratagems', i], f.name + ' · ' + d.name + ' · ' + x.name, x, stratText(x)));
      (d.enhancements || []).forEach((x, i) => each('FACTIONS', [fk, 'detachments', dk, 'enhancements', i], f.name + ' · ' + d.name + ' enhancement · ' + x.name, x, x.text));
    }
  }
  const seen = new Set();
  armies.forEach(a => a.units.forEach(u => (u.abilities || []).forEach(ab => {
    const k = ab.name + '\n' + ab.text + '\n' + ab.def; if(seen.has(k)) return; seen.add(k);
    each('ARMIES', null, a.id + ' · ' + u.name + ' · ' + ab.name, ab, ab.text);
  })));
  // the readings: a row's own reading columns (READ_COLS) under one readOf, the text of the row; every reading of a unit (mods, aura,
  // guard: on DATASHEETS, FACTIONS or the entry) its own readOf, the text it was read from (readSource)
  // (a row's readOf with none of its reading columns left, the readings retired: still the fingerprint of its text, held as one)
  const rowSite = (table, path, where, o, source, cols) => { const c = Object.keys(o).filter(k => cols.includes(k) && o[k] !== undefined).pop();
    if(c || o[READ_FP] !== undefined) out.push({ table, path, where, col:c || READ_FP, fpKey:READ_FP, has:o[READ_FP], source, reading:true }); };
  D.coreStratagems.forEach((x, i) => rowSite('CORE_STRATAGEMS', [i], 'Core · ' + x.name, x, stratText(x), READ_COLS.strat));
  for(const [fk, f] of Object.entries(D.factions)){
    (f.armyRules || []).forEach((r, i) => rowSite('FACTIONS', [fk, 'armyRules', i], f.name + ' army rule · ' + r.name, r, ruleText(r), READ_COLS.rule));
    for(const [dk, d] of Object.entries(f.detachments || {})){
      if(d.rule) rowSite('FACTIONS', [fk, 'detachments', dk, 'rule'], f.name + ' · ' + d.name + ' rule · ' + d.rule.name, d.rule, ruleText(d.rule), READ_COLS.rule);
      (d.moreRules || []).forEach((r, i) => rowSite('FACTIONS', [fk, 'detachments', dk, 'moreRules', i], f.name + ' · ' + d.name + ' rule · ' + r.name, r, ruleText(r), READ_COLS.rule));
      (d.stratagems || []).forEach((x, i) => rowSite('FACTIONS', [fk, 'detachments', dk, 'stratagems', i], f.name + ' · ' + d.name + ' · ' + x.name, x, stratText(x), READ_COLS.strat));
    }
  }
  const seenR = new Set();
  armies.forEach(a => a.units.forEach(u => {
    for(const ab of u.abilities || []){ const k = ab.name + '\n' + ab.text + '\n' + stable(READ_COLS.ability.map(c => ab[c])) + '\n' + ab[READ_FP]; if(seenR.has(k)) continue; seenR.add(k);
      rowSite('ARMIES', null, a.id + ' · ' + u.name + ' · ' + ab.name, ab, ab.text, READ_COLS.ability); }
    for(const kind of READ) for(const m of u[kind] || []){
      const srcs = readSources(D, a, u, m), k = stable(unFp(m)) + '\n' + stable(srcs) + '\n' + m[READ_FP]; if(seenR.has(k)) continue; seenR.add(k);
      out.push({ table:'ARMIES', path:null, where:a.id + ' · ' + u.name + ' · ' + kind + ' · ' + m.from + (m.when ? ' (' + m.when + ')' : ''), col:kind, fpKey:READ_FP, has:m[READ_FP], source:srcs && srcs[0].text, sources:srcs, want:srcs && readFp(srcs), reading:true, derived:m[READ_BY] === 'derive' });
    }
  }));
  // the DATASHEETS rows no list has (a faction catalogue's, docs/catalog.md): every AI-written column and reading on them too, though no
  // unit shows it yet (an ability's def and reading columns; a row's mods / aura / guard read from the ability, or core rule, they name)
  for(const [sid, S] of Object.entries(unlisted || {})){
    for(const ab of S.abilities || []){
      each('DATASHEETS', null, sid + ' · ' + ab.name, ab, ab.text);
      rowSite('DATASHEETS', null, sid + ' · ' + ab.name, ab, ab.text, READ_COLS.ability);
    }
    for(const kind of READ) for(const m of S[kind] || []){
      const ab = (S.abilities || []).find(x => x.name === m.from), text = ab ? ab.text : coreText(D, m.from);
      out.push({ table:'DATASHEETS', path:null, where:sid + ' · ' + kind + ' · ' + m.from, col:kind, fpKey:READ_FP, has:m[READ_FP], source:text, sources:text == null ? null : [{ name:m.from, text }], want:text == null ? undefined : fp(text), reading:true, derived:m[READ_BY] === 'derive' });
    }
  }
  return out;
}
// write the missing fingerprints (and with restamp the stale ones) into CORE_STRATAGEMS and FACTIONS (the units' through stampRows)
function stampConstants(src, D, restamp){
  const edits = [];
  for(const name of ['CORE_STRATAGEMS', 'FACTIONS']){
    const c = constant(src, name);
    const node = (p, prop) => c.nodes.find(n => !!n.prop === prop && JSON.stringify(n.path) === JSON.stringify(p));
    for(const x of sites(D, []).filter(x => x.table === name)){
      const want = fp(x.source);
      if(x.has === undefined){ const n = node(x.path.concat(x.col), true); edits.push({ at:n.end, del:0, text:', ' + x.fpKey + ':' + q(want) }); }
      else if(x.source == null) continue;
      else if(restamp && x.has !== want){ const n = node(x.path.concat(x.fpKey), false); edits.push({ at:n.pos, del:n.end - n.pos, text:q(want) }); }
    }
  }
  edits.sort((a, b) => b.at - a.at);
  for(const e of edits) src = src.slice(0, e.at) + e.text + src.slice(e.at + e.del);
  return { src, n:edits.length };
}
const stampRows = restamp => (armies, D) => {
  let n = 0;
  const need = (o, k, src) => src != null && (o[k] === undefined || (restamp && o[k] !== fp(src)));
  for(const a of armies) for(const u of a.units){
    for(const ab of u.abilities || []){
      if(typeof ab.def === 'string' && need(ab, 'defOf', ab.text)){ ab.defOf = fp(ab.text); n++; }
      for(const [c, f] of Object.entries(FINGERPRINT)) if(typeof ab[c] === 'string' && need(ab, f, ab.text)){ ab[f] = fp(ab.text); n++; }
      if(READ_COLS.ability.some(c => ab[c] !== undefined) && need(ab, READ_FP, ab.text)){ ab[READ_FP] = fp(ab.text); n++; }
    }
    // (a reading's readOf covers every text it uses: one with fewer fingerprints than texts gets the rest; --restamp: all again)
    for(const kind of READ) for(const m of u[kind] || []){ const srcs = readSources(D, a, u, m); if(!srcs) continue; const want = readFp(srcs), has = m[READ_FP];
      const fewer = has !== undefined && has.split('+').length < srcs.length && want.startsWith(has + '+');
      if(has === undefined || fewer || (restamp && has !== want)){ m[READ_FP] = want; n++; } }
  }
  return n;
};

// ------------------------------------------------------------------------------------------------------------------
// the column registry (verify/columns.json): where every column's values come from
// ------------------------------------------------------------------------------------------------------------------
const COLUMNS = path.join(ROOT, 'verify/columns.json');
// every table of data.js and the columns its rows have, from data.js as written (the lists' entries as entries)
function columnsInData(src){
  const D = evaluate(src), A = constant(src, 'ARMIES').value, S = (constant(src, 'DATASHEETS') || { value:{} }).value;
  const T = {}, add = (t, o) => { if(!o || typeof o !== 'object' || Array.isArray(o)) return; const m = T[t] = T[t] || new Set(); for(const k of Object.keys(o)) m.add(k); };
  D.coreStratagems.forEach(x => add('CORE_STRATAGEMS', x));
  for(const f of Object.values(D.factions)){
    add('FACTIONS', f);
    (f.armyRules || []).forEach(r => add('FACTIONS.armyRules', r));
    for(const d of Object.values(f.detachments || {})){
      add('FACTIONS.detachments', d); if(d.rule) add('FACTIONS.detachments.rule', d.rule); (d.moreRules || []).forEach(r => add('FACTIONS.detachments.moreRules', r));
      (d.stratagems || []).forEach(x => add('FACTIONS.detachments.stratagems', x)); (d.enhancements || []).forEach(x => add('FACTIONS.detachments.enhancements', x));
    }
    // the readings on its rule and enhancement rows (one table: they are the lists' readings, on the row they read)
    for(const r of (f.armyRules || []).concat(Object.values(f.detachments || {}).flatMap(d => detRulesOf(d).concat(d.enhancements || []))))
      for(const k of READ) (r[k] || []).forEach(m => add('FACTIONS.readings', m));
  }
  for(const a of A){
    add('ARMIES', a);
    for(const u of a.units){
      add('ARMIES.units', u);
      for(const k of ROWS) (u[k] || []).forEach(r => add('ARMIES.units.' + k, r));
      for(const k of READ) (u[k] || []).forEach(r => { if(typeof r !== 'string') add('ARMIES.units.' + k, r); });
    }
  }
  for(const s of Object.values(S)){ add('DATASHEETS', s); for(const k of ROWS.concat(READ)) (s[k] || []).forEach(r => add('DATASHEETS.' + k, r)); }
  (D.ruleOptions || []).forEach(r => add('RULE_OPTIONS', r)); (D.grants || []).forEach(r => add('GRANTS', r));
  // the Damage tab's boxes (verify/effects-migrate.js --write) and each box's columns
  for(const o of Object.values(D.boxes || {})){ add('BOXES', o); (o.b || []).forEach(b => add('BOXES.b', b)); (o.d || []).forEach(b => add('BOXES.d', b)); }
  add('NR_IDS', D.nrIds);
  // what builder.js reads on the phone beyond the other tables (verify/build-index.js --write): one object, its parts the columns
  add('BUILD_INDEX', D.buildIndex);
  // which boxes two readings confirm (verify/agree.js --write, the two-reader rule): one object, its part the column
  add('AGREE', D.agree);
  return Object.fromEntries(Object.entries(T).map(([k, v]) => [k, [...v]]));
}
// the tables of data.js's return line that columnsInData does not read (VERSION: one value; CHECKLIST: its columns are app.html's HW_CK, held
// by verify/render.js and verify/derive.js)
const UNREAD_TABLES = ['VERSION', 'CHECKLIST'];
function unregistered(src){
  const reg = JSON.parse(fs.readFileSync(COLUMNS, 'utf8')).tables, out = [];
  // (every table of data.js's return line is a table here, or one of UNREAD_TABLES: a new one, BUILD_INDEX, cannot pass unregistered)
  const seen = new Set(Object.keys(columnsInData(src)).map(t => t.split('.')[0]).concat(Object.keys(reg)));
  for(const t of Object.keys(dataTables(src))) if(!seen.has(t) && !UNREAD_TABLES.includes(t)) out.push(t + ' (a table of data.js no column of which is read here)');
  for(const [t, cols] of Object.entries(columnsInData(src))){
    if(!reg[t]){ out.push(t + ' (the table)'); continue; }
    for(const c of cols) if(!reg[t].columns[c]) out.push(t + '.' + c);
  }
  for(const [t, x] of Object.entries(reg)) for(const [c, v] of Object.entries(x.columns || {})) if(!SOURCES.includes(v.source)) out.push(t + '.' + c + ': source "' + v.source + '" is none of ' + SOURCES.join(', '));
  // the AI layers are what the gate fingerprints, no more, no less: ai-reading exactly the readings (a reading table's columns but its
  // fingerprint, readBy and listWhy; mods / aura / guard; a row's READ_COLS; def), ai-summary exactly gist (the app's How screen shows these)
  for(const [t, x] of Object.entries(reg)) for(const [c, v] of Object.entries(x.columns || {})){
    const want = layerOf(t, c);
    if(want && v.source !== want) out.push(t + '.' + c + ': source "' + v.source + '", but the gate fingerprints it as ' + want);
    if(!want && (v.source === 'ai-reading' || v.source === 'ai-summary')) out.push(t + '.' + c + ': source "' + v.source + '", but nothing fingerprints it');
  }
  return out;
}
// ---- the end state: no line a unit or stratagem screen writes stands on a judgement. The columns those screens read (every property name the
// code of app.html's screenUnit, stratItem and showStrat reads, with every top-level function of app.html they call, found by name as
// verify/damage-node.js finds them) are each from a source a script holds to GW's words (gw, wahapedia, bsdata, newrecruit, derived); gist
// is the one AI layer (ai-summary: labelled "AI", fingerprinted, the rules as written a tap away; the owner's decision); a column that stays
// hand says why in verify/columns.json (declared: an id, a name the list gives, a fact no list has today), and one derived but for some rows
// names each of them (declared: [{ at, why, evidence }]), each such row held here to what verify/derive.js cannot read
const SCREENS = ['screenUnit', 'stratItem', 'showStrat'];
// What the screens' code reads, in every form JavaScript has:
//   props    a column read by its name: x.short, x?.short, x['short'], const { short, kwNote:k } = x, ({ srcNote }) =>, and a name the code
//            holds as a string ('short' in u, const KEYS = ['M', 'T'] then s[k]): a string of the code is a key it can read
//   whole    a read of a row whose columns are not named: a computed key (x[k], k not a string of the code), Object.entries / values /
//            keys / assign / getOwnPropertyNames / getOwnPropertyDescriptors, Reflect.ownKeys, for … in, an object spread ({ ...x }, and
//            an object rest, const { a, ...rest } = x), JSON.stringify, structuredClone: each site, as "fn: code"; which rows it reads is
//            not in the code, so any one of them reads every column of every table (today's screens have such reads: the How screen's
//            tables, D.rules[key], Object.assign({ src }, s), so every column is read and each hand one must say why, each derived one
//            name the script that holds it)
//   tables   the tables the code reaches (D.ruleAliases, 'ruleAliases', or D read whole: D[k], Object.values(D)); a table whose rows are
//            not objects (RULE_ALIASES' [pattern, rule], RULES' name → text, CONCEPTS' terms) is read by position, every column of it
//            (const [re, key] = row, row[1], [...row])
function screenReads(html, opts){
  opts = opts || {};
  html = html == null ? fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8') : html;
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0] || '';
  const lines = script.split('\n'), START = /^(?:async )?function ([\w$]+)\(|^(?:const|let) ([\w$]+)\s*=/, ENDS = /^(?:(?:async )?function |const |let |var |\/\/|\/\*|[\w$.]+\s*\(|if\s*\(|for\s*\(|try\b)/;
  const decl = new Map(); for(let i = 0; i < lines.length; i++){ const m = START.exec(lines[i]); if(!m) continue; let j = i + 1; while(j < lines.length && !ENDS.test(lines[j])) j++; decl.set(m[1] || m[2], lines.slice(i, j).join('\n')); }
  // (and the page's other scripts, <script src> of this folder: the code the screens call into, builder.js and import.js's list import,
  // calc2.js, effects.js; each read whole, all of it reached; not data.js and verified.js, which are data)
  // (every <script> tag's src, in any form: defer, async, type="module", single quotes, a query or hash, "./"; and every import('./x.js')
  // of the page's code and of the scripts it loads, its name a string literal; a local one the scan cannot read is missed: the gate fails)
  const missed = [];
  const PAGE = opts.page != null ? opts.page : pageScripts(html, opts.files, missed);
  for(const f of PAGE) decl.set('@' + f, typeof f === 'string' && opts.files && opts.files[f] != null ? opts.files[f] : fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const uncomment = x => x.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  const STR = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g;
  const code = x => uncomment(x).replace(STR, "''");
  const need = new Set(), todo = SCREENS.concat(PAGE.map(f => '@' + f)), props = new Set(), whole = [], tables = new Set();
  let wholeD = false;
  while(todo.length){ const n = todo.pop(); if(need.has(n) || !decl.has(n)) continue; need.add(n); const raw = uncomment(decl.get(n)), c = code(decl.get(n));
    for(const m of c.matchAll(/\.\s*([A-Za-z_$][\w$]*)/g)) props.add(m[1]);
    // (every string of the code that is a name: a literal key, u['short'], and a key held to read with, 'short' in u, KEYS = ['M', 'T'])
    for(const m of raw.matchAll(STR)){ const v = m[0].slice(1, -1); if(/^[A-Za-z_$][\w$]*$/.test(v)) props.add(v); }
    // (template strings' fixed parts: `${x}.short` is no read, but `short` as a key is)
    for(const m of raw.matchAll(/`([^`]*)`/g)) for(const v of m[1].replace(/\$\{[^}]*\}/g, ' ').match(/[A-Za-z_$][\w$]*/g) || []) props.add(v);
    // (destructuring: const { short, kwNote:k } = u, ({ srcNote }) =>; a rest element, { a, ...rest }, is an object spread: wholeReads)
    for(const m of c.matchAll(/\{([^{}()]*)\}\s*(?:=(?![=>])|\)\s*=>|\s+of\b|,)/g)) for(const x of m[1].split(',')){ const k = /^\s*(\.\.\.)?\s*([A-Za-z_$][\w$]*)/.exec(x); if(k && !k[1]) props.add(k[2]); }
    for(const site of wholeReads(c)){ whole.push(n + ': ' + site.text); if(/^(?:D|WH_DATA|window\.WH_DATA)$/.test(site.of)) wholeD = true; }
    for(const id of new Set(c.replace(/(?<!\.)\.\s*[A-Za-z_$][\w$]*/g, ' ').replace(/[A-Za-z_$][\w$]*:(?!:)/g, ' ').match(/[A-Za-z_$][\w$]*/g))) if(decl.has(id) && !need.has(id)) todo.push(id); }
  return { fns:need, props, whole, wholeD, missed };
}
// the page's own scripts (this folder's, not data.js and verified.js, which are data): their names, as the page loads them; one named but
// not found, or a tag whose src is no plain name, is pushed to missed (its tag or call, said)
// the vendor/ files sw.js's CORE lists (the bundled third-party SDK): the only files of this folder the scan does not read
let VENDOR_SET = null;
const VENDOR = () => VENDOR_SET || (VENDOR_SET = (() => { const t = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), core = /\bconst\s+CORE\s*=\s*\[([^\]]*)\]/.exec(t);
  return new Set(core ? [...core[1].matchAll(/['"](?:\.\/)?(vendor\/[^'"]+)['"]/g)].map(m => m[1]) : []); })());
function pageScripts(html, files, missed){
  const out = [], seen = new Set(), has = f => (files && files[f] != null) || fs.existsSync(path.join(ROOT, f));
  const local = (raw, how) => {
    if(/^(?:[a-z][\w+.-]*:|\/\/)/i.test(raw)) return;   // (another site's, or data:)
    const f = path.posix.normalize(raw.replace(/[?#].*$/, '').replace(/^\.\//, ''));
    if(!f || f.startsWith('..') || f.startsWith('/')){ missed.push(how + ' (not a file of this folder)'); return; }
    if(['data.js', 'verified.js'].includes(f) || seen.has(f)) return;
    if(VENDOR().has(f)) return;   // (a third-party library sw.js's CORE lists under vendor/, the bundled SDK: no code of the app's, not read; any other vendor/ file is read)
    seen.add(f);
    if(!has(f)){ missed.push(how + ' (' + f + ' not found)'); return; }
    out.push(f); };
  const dyn = (code, where) => { for(const m of code.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"\\])\/\/[^\n]*/g, '$1').matchAll(/\bimport\s*\(\s*(?:(['"`])([^'"`$]+)\1|([^)]*))/g)){
      if(m[2] != null){ if(/\.m?js(?:[?#]|$)/.test(m[2])) local(m[2], where + ' import(' + m[1] + m[2] + m[1] + ')'); }
      else missed.push(where + ' import(' + String(m[3]).slice(0, 40) + ') (its name is no string literal)'); } };
  // (a module's static import / export … from, and import './x.js': in an inline <script type="module"> and in a module the page loads;
  // and a script element made in code, document.createElement('script'), its src tied to that element: X = document.createElement('script')
  // then X.src = '<literal>' / X.setAttribute('src', '<literal>') (every src X is given, each a literal, read), or
  // Object.assign(document.createElement('script'), { src:'<literal>' }) as that call's own argument; anything else is missed: no src set
  // on X, a src on X that is no literal, a script element made any other way (a src set on another element is not its src))
  const LIT = String.raw`(['"\`])([^'"\`$\\\n]*)\1(?=\s*(?:[;,)}\n]|$))`;
  const stat = (code, where) => { const c = code.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"\\])\/\/[^\n]*/g, '$1');
    for(const m of c.matchAll(/(?:^|[;\n{}])\s*(?:import|export)\s+(?:[\w$*{}\s,]+?\s+from\s+)?(['"])([^'"]+)\1/g)) local(m[2], where + ' import ' + m[1] + m[2] + m[1]);
    const CE = String.raw`document\s*\.\s*createElement\(\s*(?:'script'|"script"|\`script\`)\s*\)`, how = where + ' createElement(\'script\')', done = new Set();
    for(const m of c.matchAll(new RegExp(String.raw`\bObject\.assign\(\s*` + CE + String.raw`\s*,\s*\{([^{}]*)\}\s*\)`, 'g'))){
      done.add(m.index + m[0].indexOf('document'));
      const sm = new RegExp(String.raw`(?:^|,)\s*(?:src|'src'|"src")\s*:\s*` + LIT).exec(m[1]);
      if(sm) local(sm[2], how + ' src ' + sm[2]); else missed.push(how + ' in Object.assign (its src is no string literal of that call\'s own argument)'); }
    for(const m of c.matchAll(new RegExp(String.raw`(?:\b(?:const|let|var)\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*=\s*` + CE, 'g'))){
      done.add(m.index + m[0].indexOf('document'));
      const X = m[1].replace(/[.$]/g, '\\$&'), sets = [...c.matchAll(new RegExp(String.raw`(?<![\w$.])` + X + String.raw`\s*(?:\.\s*src\s*=(?!=)|\[\s*['"]src['"]\s*\]\s*=(?!=)|\.\s*setAttribute\(\s*['"]src['"]\s*,)`, 'g'))];
      if(!sets.length){ missed.push(how + ' ' + m[1] + ' (no src set on it)'); continue; }
      for(const x of sets){ const v = new RegExp('^\\s*' + LIT).exec(c.slice(x.index + x[0].length)), ok = v && (/setAttribute/.test(x[0]) ? /^\s*\)/.test(c.slice(x.index + x[0].length + v[0].length)) : true);
        if(ok) local(v[2], how + ' ' + m[1] + '.src ' + v[2]); else missed.push(how + ' ' + m[1] + ' (a src set on it is no string literal)'); } }
    for(const m of c.matchAll(/\b(?:document\s*\.\s*)?createElement\(\s*(['"`])script\1\s*\)/gi)) if(!done.has(m.index)) missed.push(how + ' (made where its src cannot be tied to it)'); };
  for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) if(!/\bsrc\s*=/i.test(m[1])) stat(m[2], 'app.html inline script');
  for(const m of html.matchAll(/<script\b([^>]*)>/gi)){
    const at = m[1]; if(!/\bsrc\s*=/i.test(at)) continue;
    const x = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(at);
    if(!x || /\$\{|<%|\{\{/.test(x[1] ?? x[2] ?? x[3] ?? '')){ missed.push('<script' + at + '> (its src is no plain name)'); continue; }
    local(x[1] ?? x[2] ?? x[3], '<script' + at + '>'); }
  dyn(html, 'app.html');
  for(let k = 0; k < out.length; k++){ const f = out[k], code = files && files[f] != null ? files[f] : fs.readFileSync(path.join(ROOT, f), 'utf8'); dyn(code, f); stat(code, f); }
  return out;
}
// the page-script scan's own fixtures: [the page's script tags and code, the scripts read, how many missed]
const PAGE_FIXTURES = [
  ['<script src="builder.js"></script>', 'builder.js', 0], ['<script src="./builder.js"></script>', 'builder.js', 0],
  ['<script defer src="builder.js"></script>', 'builder.js', 0], ['<script src="builder.js" defer></script>', 'builder.js', 0],
  ['<script src="builder.js?v=3"></script>', 'builder.js', 0], ['<script type="module" src="builder.js"></script>', 'builder.js', 0],
  ["<script src='builder.js'></script>", 'builder.js', 0], ["<script>\nconst m = () => import('./builder.js' + (B ? '?v=' + B : ''));\n</script>", 'builder.js', 0],
  ['<script src="https://example.com/x.js"></script><script src="data.js"></script>', '', 0],
  ['<script src="no-such-file.js"></script>', '', 1], ['<script>\nimport(name);\n</script>', '', 1],
  ['<script type="module">\nimport \'./builder.js\';\n</script>', 'builder.js', 0], ['<script type="module">\nimport { build } from "./builder.js";\n</script>', 'builder.js', 0],
  ["<script>\nconst s = document.createElement('script'); s.src = 'builder.js'; document.head.appendChild(s);\n</script>", 'builder.js', 0],
  ["<script>\nconst s = document.createElement('script'); s.src = NAME; document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\ndocument.head.appendChild(Object.assign(document.createElement('script'), { src:'builder.js' }));\n</script>", 'builder.js', 0],
  ["<script>\nconst s = document.createElement('script'); s.setAttribute('src', 'builder.js'); document.head.appendChild(s);\n</script>", 'builder.js', 0],
  // (a src set on another element is not the script's: the icon's, then the script's own made in code)
  ["<script>\nconst cs = document.createElement('script'); const ic = new Image(); ic.src = 'icon-192.png'; cs.src = ['calc', 'js'].join('.'); document.head.appendChild(cs);\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); other.src = 'builder.js'; s.src = NAME; document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); s.src = 'builder' + '.js'; document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); s.src = 'builder.js' + Q; document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); s.setAttribute('src', 'builder.js', Q); document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); s.src = 'builder.js'; cs.src = 'calc.js'; document.head.appendChild(s);\n</script>", 'builder.js', 0],
  ["<script>\ndocument.head.appendChild(Object.assign(document.createElement('script'), opts, { src:'builder.js' }));\n</script>", '', 1],
  ["<script>\nconst o = { src:'builder.js' }; document.head.appendChild(Object.assign(document.createElement('script'), o));\n</script>", '', 1],
  ["<script>\ndocument.head.appendChild(document.createElement('script')).src = 'builder.js';\n</script>", '', 1],
  ["<script>\nconst s = document.createElement('script'); document.head.appendChild(s);\n</script>", '', 1],
  ["<script>\ndocument.head.appendChild(Object.assign(document.createElement('script'), { async:true }));\n</script>", '', 1],
  ["<script>\ndocument.head.appendChild(Object.assign(document.createElement('script'), { src:NAME }));\n</script>", '', 1],
  // (vendor/: only the files sw.js's CORE lists are not read)
  ['<script type="module">\nimport { Anthropic } from "./vendor/anthropic-sdk-0.131.0.mjs";\n</script>', '', 0],
  ['<script type="module">\nimport { x } from "./vendor/lib.mjs";\n</script>', '', 1],
  // (a module the page loads, read in its turn: its static import, its script elements)
  ['<script type="module" src="m.js"></script>', 'm.js,builder.js', 0, { 'm.js':"import './builder.js';", 'builder.js':'' }],
  ['<script type="module" src="m.js"></script>', 'm.js', 1, { 'm.js':"const s = document.createElement('script'); s.src = NAME; document.head.appendChild(s);" }]];
function pageFixtures(){
  const out = [];
  for(const [html, want, nMissed, files] of PAGE_FIXTURES){ const missed = [], got = pageScripts(html, files || null, missed).join(',');
    if(got !== want || missed.length !== nMissed) out.push('page-script fixture ' + html.replace(/\n/g, ' ').slice(0, 80) + ': reads ' + (got || 'none') + ', ' + missed.length + ' missed (want ' + (want || 'none') + ', ' + nMissed + ')'); }
  return out;
}
// the reads in code c (strings blanked) that name no column: [{ text, of }] (of: the object read, when it is a plain name)
function wholeReads(c){
  const out = [], KEYWORD = /^(?:const|let|var|return|typeof|in|of|case|delete|void|throw|new|else|do|yield|await|instanceof)$/;
  // where the bracket that encloses c[i] opens: '(', '[' or '{' (null at the top)
  const opener = i => { let d = 0; for(let k = i - 1; k >= 0; k--){ const ch = c[k]; if(')]}'.includes(ch)) d++; else if('([{'.includes(ch)){ if(!d) return { ch, at:k }; d--; } } return null; };
  const close = i => { let d = 0; for(let k = i; k < c.length; k++){ const ch = c[k]; if('([{'.includes(ch)) d++; else if(')]}'.includes(ch)){ d--; if(!d) return k; } } return c.length; };
  const before = i => { const m = /([\w$.]+|[)\]])\s*$/.exec(c.slice(Math.max(0, i - 80), i)); return m ? m[1] : ''; };
  for(let i = c.indexOf('['); i >= 0; i = c.indexOf('[', i + 1)){
    // (a computed key: x[k], f()[k], a[0][k]; not an array literal, nor a number or string key: those are x[0], a tuple's, and x['short'])
    const b = before(i); if(!b || KEYWORD.test(b.split('.').pop())) continue;
    const e = close(i), k = c.slice(i + 1, e).trim();
    if(/^(?:\d+|''|-?\d+\s*[-+]\s*\d+)$/.test(k)) continue;
    out.push({ text:b.split('.').slice(-2).join('.') + '[' + k.slice(0, 40) + ']', of:b });
  }
  for(const m of c.matchAll(/\b(Object\.(?:entries|values|keys|assign|getOwnPropertyNames|getOwnPropertyDescriptors)|Reflect\.ownKeys|JSON\.stringify|structuredClone)\s*\(/g)){
    const e = close(m.index + m[0].length - 1), args = c.slice(m.index + m[0].length, e);
    out.push({ text:m[1] + '(' + args.slice(0, 40) + ')', of:args.trim() });
  }
  for(const m of c.matchAll(/\bfor\s*\(\s*(?:const|let|var)?\s*[\w$]+\s+in\s+([^)]*)\)/g)) out.push({ text:'for … in ' + m[1].slice(0, 40), of:m[1].trim() });
  for(const m of c.matchAll(/\.\.\.\s*([\w$.]+(?:\([^()]*\))?)/g)){ const o = opener(m.index); if(o && o.ch === '{') out.push({ text:'{ ...' + m[1].slice(0, 40) + ' }', of:m[1] }); }
  return out;
}
// the tables of data.js as the app has them (D.key) and how their rows are: { NAME: { key, positional } } (positional: rows that are not
// objects, read by position: an array's, a value's, a string's)
const dataTables = src => returnMembers(src).tables;
// data.js's return line, member by member: { tables (as dataTables), unknown:[a member that is neither a table nor a function, said] }.
// Each member is one of three forms, or unknown (the gate fails on it: tables.js reads no table it does not know): a constant, key:NAME; a
// call over one, key:fn(NAME, …) (armies:resolveArmies(ARMIES, …)); a function, key:function(…){ … } (resolve), no table. NAME must be a
// top-level constant of data.js.
function returnMembers(src){
  const out = {}, unknown = [], at = src.lastIndexOf('\nreturn {');
  if(at < 0) return { tables:out, unknown:['no return line ("\\nreturn {")'] };
  // (the object's top-level members, brackets, strings and regular expression literals balanced: a member may be a function,
  // resolve:function(a){ … }, holding a quote in a regular expression)
  const members = []; let depth = 0, cur = '', q = null, ended = false;
  // (a "/" opens a regular expression after an operator, a bracket or a keyword, not after a value: a / b)
  const regexAt = () => { const t = cur.replace(/\s+$/, ''); return !t || /[(,=:[!&|?{};+\-*%<>~^]$/.test(t) || /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|delete|throw|new|yield|await)$/.test(t); };
  for(let i = at + '\nreturn {'.length; i < src.length; i++){
    const ch = src[i];
    if(q){ cur += ch; if(ch === '\\'){ cur += src[++i]; } else if(ch === q) q = null; continue; }
    if(ch === '\'' || ch === '"' || ch === '`'){ q = ch; cur += ch; continue; }
    if(ch === '/' && src[i + 1] === '/'){ const e = src.indexOf('\n', i); i = e < 0 ? src.length : e - 1; continue; }
    if(ch === '/' && src[i + 1] === '*'){ const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if(ch === '/' && regexAt()){ let cls = false, j = i + 1; for(; j < src.length && src[j] !== '\n'; j++){ const c = src[j]; if(c === '\\'){ j++; continue; } if(c === '[') cls = true; else if(c === ']') cls = false; else if(c === '/' && !cls) break; }
      cur += src.slice(i, j + 1); i = j; continue; }
    if('([{'.includes(ch)) depth++;
    if(')]}'.includes(ch)){ if(!depth){ members.push(cur); ended = true; break; } depth--; }
    if(ch === ',' && !depth){ members.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if(!ended) unknown.push('the return line does not close');
  for(const m of members){
    if(!m.trim()) continue;
    // (a function member is no table, by design, whatever it returns: resolve:function(a){ … }; key:function(){ return ARMIES; } is no
    // second key over ARMIES either: the app calls it, and its result is no table the screens read by D.key)
    if(/^\s*[\w$]+\s*:\s*function\b[^]*\}\s*$/.test(m)) continue;
    // (a table: a constant, NAME, or a call over one, resolveArmies(ARMIES, …))
    const x = /^\s*([\w$]+)\s*:\s*(?:([A-Z][A-Z0-9_]*)|[\w$]+\(\s*([A-Z][A-Z0-9_]*)\b[^]*\))\s*$/.exec(m);
    if(!x){ unknown.push(m.trim().slice(0, 80)); continue; }
    // (one key per constant: a second key over one already listed, n:ARMIES or units:pick(ARMIES), is unknown, as tables.js models one)
    const key = x[1], name = x[2] || x[3]; if(out[name]){ unknown.push(m.trim().slice(0, 80) + ' (a second key over ' + name + ', already ' + out[name].key + ')'); continue; }
    const c = constant(src, name); if(!c){ unknown.push(m.trim().slice(0, 80) + ' (no constant ' + name + ' in data.js)'); continue; }
    const rows = Array.isArray(c.value) ? c.value : c.value && typeof c.value === 'object' ? Object.values(c.value) : [];
    out[name] = { key, positional:rows.length > 0 && rows.every(r => !r || typeof r !== 'object' || Array.isArray(r) || r instanceof RegExp) };
  }
  return { tables:out, unknown };
}
// the return line's own fixtures: [the return line, its tables, its unknown members]
const RETURN_FIXTURES = [
  ['return { version:VERSION, armies:resolveArmies(ARMIES, DATASHEETS), resolve:function(a){ return a; } };', 'VERSION,ARMIES', 0],
  ["return { version:VERSION, resolve:function(a){ return /[\"']/.test(a) ? a : 'x'; }, armies:ARMIES };", 'VERSION,ARMIES', 0],
  ['return { version:VERSION, newt:VERSION || {} };', 'VERSION', 1], ['return { version:VERSION, newt:ARMIES.a };', 'VERSION', 1],
  ['return { version:VERSION, newt:NOSUCH };', 'VERSION', 1], ['return { version:VERSION, armies:ARMIES, n:ARMIES };', 'VERSION,ARMIES', 1],
  ['return { version:VERSION, units:String(DATASHEETS), datasheets:DATASHEETS };', 'VERSION,DATASHEETS', 1], ['return { version:VERSION, newt:() => ARMIES };', 'VERSION', 1]];
function returnFixtures(src){
  const out = [], head = src.slice(0, src.lastIndexOf('\nreturn {') + 1);
  for(const [ret, tables, unknown] of RETURN_FIXTURES){ const r = returnMembers(head + ret + '\n})();'), got = Object.keys(r.tables).join(',');
    if(got !== tables || r.unknown.length !== unknown) out.push('return line fixture “' + ret.slice(0, 70) + '”: tables ' + (got || 'none') + ', ' + r.unknown.length + ' unknown (want ' + tables + ', ' + unknown + ')'); }
  return out;
}
// every column of verify/columns.json a screen reads, and how: { 'T.c': 'by name' | 'by position (…)' | 'whole (…)' }
function screenColumns(reg, src, html, ro){
  const R = screenReads(html, ro), T = dataTables(src), out = {};
  for(const [t, x] of Object.entries(reg)) for(const c of Object.keys(x.columns || {})){
    const top = T[t.split('.')[0]];
    if(!t.includes('.') && top && top.positional){
      if(R.props.has(top.key) || R.wholeD) out[t + '.' + c] = 'by position, D.' + top.key + ' (' + Object.keys(x.columns).join(', ') + ')';
      continue; }
    if(R.props.has(c)) out[t + '.' + c] = 'by name';
    else if(R.whole.length) out[t + '.' + c] = 'whole (' + R.whole[0] + (R.whole.length > 1 ? ', and ' + (R.whole.length - 1) + ' more' : '') + ')';
  }
  return { cols:out, R, T };
}
// a derived column's derivers: the scripts it names (its by, and every .js its note names, verify/ unless it is the app's own)
const derivers = v => [...new Set([].concat(v.by || [], [...String(v.note || '').matchAll(/\b((?:verify\/)?[\w-]+\.js)\b/g)].map(m => m[1]))
  .map(f => f.includes('/') || fs.existsSync(path.join(ROOT, f)) ? f : 'verify/' + f))];
// the names a script reads a column by: its key; a table read by position (RULE_SRC), the table's D key or its name
const keysOf = (t, c, T) => { const top = T[t.split('.')[0]]; return !t.includes('.') && top && top.positional ? [top.key, t.split('.')[0]] : [c]; };
// does a script's code (its comments aside) read one of keys: x.key, x?.key, 'key', key:, { key }
const references = (file, keys) => { const code = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:'"\\])\/\/[^\n]*/g, '$1');
  return keys.some(k => new RegExp('(?:\\.|\\?\\.)' + k + '\\b|[\'"`]' + k + '[\'"`]|\\b' + k + '\\s*:|[{,]\\s*' + k + '\\s*[,}=]').test(code)); };
// a detachment stratagem's id (derived): its name as verify/from-json.js makes it, slug(name), with its detachment's id after it where an
// earlier stratagem (CORE_STRATAGEMS, then FACTIONS in order) already has that one (Guardians of the Throne's Superhuman Focus)
function stratIds(D){
  const seen = new Set(D.coreStratagems.map(x => x.id)), out = [];
  for(const [fk, f] of Object.entries(D.factions)) for(const [dk, d] of Object.entries(f.detachments || {})) for(const x of d.stratagems || []){
    // (and, where that id is another faction's detachment of the same name's too, a Space Marines Chapter's Gladius Task Force: the faction's
    // after it, as verify/from-waha.js writes it)
    const w0 = seen.has(slug(x.name)) ? slug(x.name) + '-' + dk : slug(x.name), want = seen.has(w0) ? w0 + '-' + fk : w0;
    if(x.id !== want) out.push('the stratagem id of ' + fk + ' · ' + d.name + ' · ' + x.name + ' is "' + x.id + '", its name gives "' + want + '"');
    seen.add(x.id); }
  return out;
}
// the scan's own fixtures: a screen reading a column zzz (a table ZZZ's, of object rows) or RULE_ALIASES' pattern in each form is seen
// reading it, and one that does not read it is not; [form, screenUnit's body, the column, read?]
const SCAN_FIXTURES = [
  ['property', 'return u.zzz;', 'ZZZ.zzz', true], ['optional chain', 'return u?.zzz;', 'ZZZ.zzz', true],
  ['literal key', "return u['zzz'];", 'ZZZ.zzz', true], ['template', 'return `<b>${u.zzz}</b>`;', 'ZZZ.zzz', true],
  ['destructured', 'const { zzz } = u; return zzz;', 'ZZZ.zzz', true], ['destructured, renamed', 'const { zzz:z } = u; return z;', 'ZZZ.zzz', true],
  ['parameter destructured', 'return [u].map(({ zzz }) => zzz);', 'ZZZ.zzz', true],
  ['key held as a string', "return 'zzz' in u;", 'ZZZ.zzz', true],
  ['computed key', 'return u[k];', 'ZZZ.zzz', true], ['for … in', 'let n = 0; for(const k in u) n++; return n;', 'ZZZ.zzz', true],
  ['Object.values', 'return Object.values(u).join();', 'ZZZ.zzz', true], ['Object.entries', 'return Object.entries(u).map(e => e[1]);', 'ZZZ.zzz', true],
  ['Object.keys', 'return Object.keys(u).length;', 'ZZZ.zzz', true], ['Object.assign', 'return Object.assign({}, u);', 'ZZZ.zzz', true],
  ['object spread', 'return { ...u, n:1 };', 'ZZZ.zzz', true], ['object rest', 'const { name, ...rest } = u; return rest;', 'ZZZ.zzz', true],
  ['JSON.stringify', 'return JSON.stringify(u);', 'ZZZ.zzz', true], ['through a called function', 'return show(u);', 'ZZZ.zzz', true],
  ['array destructured (a tuple table)', 'for(const [re, key] of D.ruleAliases) if(re.test(u)) return key;', 'RULE_ALIASES.pattern', true],
  ['index (a tuple table)', 'return D.ruleAliases[0][0];', 'RULE_ALIASES.pattern', true],
  ['find, then index (a tuple table)', 'return (D.ruleAliases.find(([re]) => re.test(u)) || [])[1];', 'RULE_ALIASES.pattern', true],
  ['array spread (a tuple table)', 'return D.ruleAliases.map(r => [...r]);', 'RULE_ALIASES.pattern', true],
  ['the data read whole', "return Object.values(D).length;", 'RULE_ALIASES.pattern', true],
  ['in a page script the screens load (builder.js)', 'return u.name;', 'ZZZ.zzz', true, { 'builder.js':'function build(u){ return u.zzz; }' }],
  ['the data under a function member (data.js: resolve:function(a){ … })', 'for(const [re, key] of D.ruleAliases) return key;', 'RULE_ALIASES.pattern', true, null,
    "return { version:VERSION, resolve:function(a){ return resolveArmies([a], DATASHEETS, TABLE_ORDER, FACTIONS)[0]; }, ruleAliases:RULE_ALIASES };\n})();"],
  ['not read (control)', 'return u.name + D.rules.x;', 'ZZZ.zzz', false], ['not read (control, a tuple table)', 'return u.name;', 'RULE_ALIASES.pattern', false]];
function scanFixtures(src){
  const reg = { ZZZ:{ columns:{ name:{ source:'gw' }, zzz:{ source:'hand' } } }, RULE_ALIASES:{ columns:{ pattern:{ source:'hand' }, rule:{ source:'derived' } } } }, out = [];
  for(const [form, body, col, want, files, ret] of SCAN_FIXTURES){
    const html = (files ? Object.keys(files).map(f => '<script src="' + f + '"></script>\n').join('') : '') +
      '<script>\nfunction screenUnit(u, k){\n  ' + body + '\n}\nfunction show(x){\n  return Object.values(x);\n}\nfunction stratItem(){}\nfunction showStrat(){}\n</script>';
    // (ret: data.js with its return line as given)
    const s2 = ret ? src.slice(0, src.lastIndexOf('\nreturn {') + 1) + ret : src;
    const how = screenColumns(reg, s2, html, files ? { files } : undefined).cols[col];
    if(!!how !== want) out.push(form + ': ' + (want ? col + ' not seen read' : col + ' seen read (' + how + ') where nothing reads it'));
  }
  return out;
}
// literal.js's own fixtures: a regular expression at the very end of the text, and one with flags, parse (run in a child with a time limit: a
// loop that never ends is a failure, not a gate that never ends)
function literalFixtures(){
  const out = [], CASES = [['/x/', '/x/'], ['/ab+c/gi', '/ab+c/gi'], ['[/a/i, 1]', '/a/i,1'], ['{ re:/[/]/ }', '[object Object]']];
  const r = require('child_process').spawnSync(process.execPath, ['-e', 'const { parse } = require(' + JSON.stringify(path.join(__dirname, 'literal.js')) + '); process.stdout.write(JSON.stringify(' + JSON.stringify(CASES.map(c => c[0])) + '.map(t => String(parse(t, 0).value))))'], { encoding:'utf8', timeout:10000 });
  if(r.error || r.status !== 0){ out.push('literal.js parse does not end on ' + CASES.map(c => c[0]).join(' ; ') + ' (' + (r.error ? r.error.code : String(r.stderr).split('\n').find(Boolean)) + ')'); return out; }
  const got = JSON.parse(r.stdout); CASES.forEach(([t, want], k) => { if(got[k] !== want) out.push('literal.js parses ' + t + ' as ' + got[k] + ', not ' + want); });
  return out;
}
// a script's references to other files of this folder: what it requires (require('./x'), require(path.join(ROOT, 'x.js')),
// require(ROOT + '/x.js')) and what it runs (spawn / spawnSync / execFileSync of node on path.join(ROOT | __dirname, 'x.js'); alone:
// with no other argument, so it can run by itself as it is run there)
function codeRefs(f){
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8'), dir = path.dirname(path.join(ROOT, f)), rel = g => path.relative(ROOT, g);
  const requires = [], spawns = [];
  for(const m of src.matchAll(/require\(\s*(?:ROOT \+ )?['"](\.{0,2}\/[\w./-]+?)(?:\.js)?['"]\s*\)/g)) requires.push(rel(m[1].startsWith('/') ? path.join(ROOT, m[1] + '.js') : path.resolve(dir, m[1] + '.js')));
  for(const m of src.matchAll(/require\(\s*path\.join\(\s*(ROOT|__dirname)\s*,\s*'([\w./-]+\.js)'\s*\)\s*\)/g)) requires.push(rel(path.join(m[1] === 'ROOT' ? ROOT : dir, m[2])));
  for(const m of src.matchAll(/\b(?:spawnSync|spawn|execFileSync)\(\s*process\.execPath\s*,\s*\[\s*path\.join\(\s*(ROOT|__dirname)\s*,\s*'([\w./-]+\.js)'\s*\)\s*(\]|,)/g))
    spawns.push({ file:rel(path.join(m[1] === 'ROOT' ? ROOT : dir, m[2])), alone:m[3] === ']' });
  return { requires, spawns };
}
// the scripts the gate runs: verify/run.js's steps and every file of this folder they require or run, by name
let GATE_RUNS = null;
function gateRuns(){
  if(GATE_RUNS) return GATE_RUNS;
  const out = new Set(), todo = [...fs.readFileSync(path.join(ROOT, 'verify/run.js'), 'utf8').matchAll(/\bstep\('[^']*', \['([^']+\.js)'/g)].map(m => m[1]).concat('build.js', 'app.html');
  while(todo.length){ const f = todo.pop(); if(out.has(f) || !fs.existsSync(path.join(ROOT, f))) continue; out.add(f);
    if(f.endsWith('.js')){ const r = codeRefs(f); todo.push(...r.requires, ...r.spawns.map(x => x.file)); } }
  return (GATE_RUNS = out);
}
function screenJudgements(D, opts){
  opts = opts || {};
  const reg = opts.reg || JSON.parse(fs.readFileSync(COLUMNS, 'utf8')).tables, out = [];
  const { cols, R:{ fns }, T } = screenColumns(reg, opts.src || fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'), opts.html);
  if(!SCREENS.every(n => fns.has(n))) out.push('app.html has no ' + SCREENS.filter(n => !fns.has(n)).join(', '));
  for(const [t, x] of Object.entries(reg)) for(const [c, v] of Object.entries(x.columns || {})){
    const how = cols[t + '.' + c]; if(!how) continue;
    if(['gw', 'wahapedia', 'newrecruit'].includes(v.source)) continue;
    if(v.source === 'ai-summary' && (c === 'gist' || SUM_COLS.includes(c))) continue;
    if(v.source === 'derived'){ for(const d of v.declared || []) if(!d.at || !d.why || !d.evidence) out.push(t + '.' + c + ': a declared row without its at, why and evidence');
      // (and it names the script that derives or holds it (by, or its note), one the gate runs (a step of verify/run.js, or a file one
      // requires) whose code reads its key; that a change of its value fails that script's step is verify/derived-proof.js's, the gate's
      // "derived" step)
      const files = derivers(v), run = files.filter(f => gateRuns().has(f)), keys = keysOf(t, c, T);
      if(!run.length) out.push(t + '.' + c + ' is "derived" but its note names no script the gate runs (' + (files.join(', ') || 'none') + ')');
      else if(!run.some(f => references(f, keys))) out.push(t + '.' + c + ' is "derived" but no script it names reads it (' + keys.join(' or ') + ' in none of ' + run.join(', ') + ')');
      continue; }
    if(v.source === 'hand' && typeof v.declared === 'string' && v.declared.trim()) continue;
    out.push(t + '.' + c + ' is "' + v.source + '"' + (v.source === 'hand' ? ' with no declared reason' : '') + ' (read ' + how + ')');
  }
  // (a rule's needs: derived, verify/derive.js ruleNeeds; a stored value it cannot read is one of the declared rows, and each declared row is one)
  { const Dv = require('./derive'), items = Dv.derive(D).filter(i => i.kind === 'rule-needs' && i.status === 'not-derivable' && i.stored);
    const dec = ['FACTIONS.armyRules', 'FACTIONS.detachments.rule', 'FACTIONS.detachments.moreRules'].flatMap(t => ((reg[t] || {}).columns || {}).needs ? reg[t].columns.needs.declared || [] : []);
    for(const i of items) if(!dec.some(d => d.at === i.where && stable(d.value) === stable(i.stored))) out.push('the needs of ' + i.where + ' (' + JSON.stringify(i.stored) + ') are not what verify/derive.js reads, and not declared');
    for(const d of dec) if(!items.some(i => i.where === d.at && stable(d.value) === stable(i.stored))) out.push('the declared needs of ' + d.at + ' match no stored value verify/derive.js cannot read: stale'); }
  return out;
}
// a column's AI layer, by what the gate fingerprints (null: neither)
const READ_KIND = { 'CORE_STRATAGEMS':'strat', 'FACTIONS.detachments.stratagems':'strat', 'FACTIONS.armyRules':'rule', 'FACTIONS.detachments.rule':'rule',
  'FACTIONS.detachments.moreRules':'rule', 'DATASHEETS.abilities':'ability', 'ARMIES.units.abilities':'ability' };
function layerOf(t, c){
  if(/\.(mods|aura|guard|readings)$/.test(t)) return [READ_FP, READ_BY, READ_WHY].includes(c) ? null : 'ai-reading';
  if(c === 'gist' || SUM_COLS.includes(c)) return 'ai-summary';
  if(READ.includes(c) || (READ_KIND[t] && READ_COLS[READ_KIND[t]].includes(c))) return 'ai-reading';
  return null;
}
const SOURCES = ['wahapedia', 'gw', 'newrecruit', 'derived', 'hand', 'ai-summary', 'ai-reading'];

// ------------------------------------------------------------------------------------------------------------------
// the report: the datasheets and every fact two lists have differently
// ------------------------------------------------------------------------------------------------------------------
// the readings by where they are: rows (datasheets, army rules, detachment rules, enhancements), the lists' entries; derived ones
function readingStats(t){
  const RT = t.B.RT, by = { ds:'datasheets', army:'army rules', det:'detachment rules', enh:'enhancements' }, rows = {};
  const kindOf = g => g.cls === 'ds' ? 'ds' : g.cls === 'enh' ? 'enh' : g.path[1] === 'armyRules' ? 'army' : 'det';
  for(const g of RT.groups.values()) if(g.agreed && g.list.length){ const k = kindOf(g), r = rows[k] = rows[k] || { what:by[k], n:0, copies:0 }; r.n += g.list.length; r.copies += [...g.obs.values()].reduce((n, xs) => n + xs.length, 0); }
  const conflictObs = [...RT.groups.values()].filter(g => !g.agreed).reduce((n, g) => n + [...g.obs.values()].reduce((m, xs) => m + xs.length, 0), 0);
  const derived = RT.derived.reduce((n, g) => n + g.list.length, 0), rules = {};
  const derivedList = RT.derived.map(g => { const r = (g.list[0] && require('./derive').readingsOf(readSource(t.R.D, [...g.obs.keys()][0].a, [...g.obs.keys()][0].u, g.list[0]) || '', g.from)) || {}; rules[r.rule] = (rules[r.rule] || 0) + g.list.length;
    return (g.cls === 'ds' ? g.sid : g.path.join(' · ')) + ' · ' + g.kind + ' · ' + g.from + ' (' + r.rule + '): ' + g.list.map(o => o.when + ': ' + o.note).join('; '); });
  return { rows:['ds', 'army', 'det', 'enh'].filter(k => rows[k]).map(k => rows[k]), own:RT.owns.length + conflictObs, ownWhy:RT.owns.filter(x => x.c.why).length, ownConflict:conflictObs + RT.owns.filter(x => !x.c.why).length,
    derived, derivedRules:Object.entries(rules).map(([k, n]) => k + ' ' + n).join(', ') || 'none', derivedList };
}
function report(t){
  const B = t.B, sheets = Object.keys(B.sheets), units = B.armies.reduce((n, a) => n + a.units.length, 0);
  const users = {}; for(const a of B.armies) for(const u of a.units) for(const id of [].concat(u.ds)) (users[id] = users[id] || new Set()).add(a.id);
  const shared = sheets.filter(id => users[id] && users[id].size > 1);
  const show = v => v === null ? '(none)' : '`' + (typeof v === 'string' ? v : JSON.stringify(v)).replace(/`/g, '\'').replace(/\n/g, '\\n') + '`';
  const lines = ['# Datasheets and their conflicts', '', B.armies.length + ' lists, ' + units + ' unit entries, ' + sheets.length + ' datasheets (' + shared.length + ' used by more than one list: ' + shared.join(', ') + ').', '',
    '## Conflicts (' + B.conflicts.length + ')', '',
    'Facts of one datasheet that two lists have differently. Neither is picked: the datasheet leaves the fact out and each list keeps its own',
    'value in `over` (on its entry, or on its row), as before. To decide one: put the value on the datasheet in DATASHEETS, delete the `over`s, run',
    '`node verify/tables.js --write` and the gate.', ''];
  for(const c of B.conflicts){
    lines.push('- **' + c.where + '** · `' + c.field + '`');
    for(const v of c.values) lines.push('  - ' + show(v.value) + ': ' + v.lists.join(', '));
  }
  const whys = [];
  for(const a of B.armies) for(const u of a.units){
    for(const [f, m] of Object.entries(u.why || {})) if(typeof m === 'string') whys.push('- ' + a.id + '/' + u.id + ' · `' + f + '`: ' + m); else for(const [v, r] of Object.entries(m)) whys.push('- ' + a.id + '/' + u.id + ' · `' + f + '` ' + show(v) + ': ' + r);
    for(const k of ROWS) for(const r of Array.isArray(u[k]) ? u[k] : []) for(const [f, why] of Object.entries(r.why || {})) whys.push('- ' + a.id + '/' + u.id + ' · ' + k + ' · ' + r.name + ' · `' + f + '` ' + show(r[f]) + ': ' + why);
  }
  lines.push('', '## The lists\' own values, with their reason (' + whys.length + ')', '', 'Values a list has that its datasheet does not, because of the list: the Warlord, a rule in force (GRANTS), an enhancement or',
    'upgrade, an ability its wargear gives, the weapons it took. On the entry as the list\'s value; `why` names the reason (written by --write).', '', ...whys);
  // the readings: on which rows, derived, conflicts, what stays on the lists
  const RS = readingStats(t);
  lines.push('', '## Readings', '', 'Each reading (a footnote `mods`, an `aura`, a `guard` line) is on the row of the rule it reads: ' + RS.rows.map(r => r.n + ' on ' + r.what + ' (' + r.copies + ' unit copies)').join(', ') +
    '; ' + RS.own + ' on the lists\' entries (' + RS.ownWhy + ' the list\'s own, with `why`; ' + RS.ownConflict + ' kept per list, conflicts below). ' + RS.derived + ' of them are derived from their text by verify/derive.js (`readBy`): ' + RS.derivedRules + '.', '');
  lines.push('### Reading conflicts (' + B.RT.readConflicts.length + ')', '', 'Readings of one ability (or rule, or enhancement) that two lists have otherwise. Neither is picked: the row has none of them and each list',
    'keeps its own on its entry. To decide one: read the rule against GW\'s text, make the lists\' readings alike (in the old form, `--expand`), `--write`, the gate.', '');
  for(const c of B.RT.readConflicts){ lines.push('- **' + c.where + '** · `' + c.field + '`'); for(const v of c.values) lines.push('  - ' + show(v.value) + ': ' + v.lists.join(', ')); }
  lines.push('', '### Readings that stay on the lists (' + B.RT.owns.length + ')', '', ...B.RT.owns.map(x => '- ' + x.U.a.id + '/' + x.U.u.id + ' · ' + x.kind + ' · ' + x.m.from + ': ' + (x.c.why || 'cannot be moved: ' + x.c.cant)));
  lines.push('', '### Derived readings (' + RS.derived + ')', '', ...RS.derivedList.map(x => '- ' + x));
  if(B.notes.length) lines.push('', '## Notes', '', ...B.notes.map(n => '- ' + n));
  return lines.join('\n') + '\n';
}

module.exports = { weaponRules, withWeaponRules, abilityWeaponKw, keptRows, ledgerFails, writeLedger, returnMembers, pageScripts, ruleAbilities, ruleAbilitiesFull, ruleAbilityFails, ruleGiven, meetsTo, codeRefs, screenJudgements, screenReads, screenColumns, scanFixtures, derivers, keysOf, references, gateRuns, wholeReads, dataTables, readSources, readFp, readingStats, RESOLVER, resolveArmies, read, build, tableForm, oldForm, evaluate, stable, eq, fp, sites, columnsInData, FINGERPRINT, FP_KEYS, READ, READ_FP, READ_BY, READ_COLS, readSource, ROWS, DS_UNIT, MARK };

if(require.main === module){
  let src = fs.readFileSync(DATA, 'utf8');
  const arg = process.argv.slice(2), has = a => arg.includes(a);
  if(has('--expand')){ fs.writeFileSync(DATA, oldForm(src)); console.log('tables: data.js written in the old form (every unit in full); node verify/tables.js --write puts it back'); process.exit(0); }
  if(has('--fingerprints')){
    const D = evaluate(src), R = read(src), bad = [];
    const listed = new Set(R.A.value.flatMap(a => a.units.flatMap(u => [].concat(u.ds || []))));
    const all = sites(D, R.armies, Object.fromEntries(Object.entries(R.S ? R.S.value : {}).filter(([k]) => !listed.has(k))));
    for(const x of all){
      const what = x.reading ? 'reading' : 'summary';
      if(x.reading && x.source == null && !x.want) bad.push('NO TEXT ' + x.where + ': nothing of its unit or list is the text it reads (' + x.col + '); name the rule it reads (from / rule)');
      else if(x.has === undefined) bad.push('NO FINGERPRINT ' + x.where + ' · ' + x.col + ': ' + (x.reading ? 'read from which text? check the reading against its text' : 'written from which text? check it against its text') + ', then node verify/tables.js --stamp');
      else if(x.sources){
        // a reading: each text it uses against its part of readOf
        const hs = x.has.split('+'), cs = x.sources.map((s, i) => ({ s, now:fp(s.text), was:hs[i] }));
        const missing = cs.filter(c => c.was === undefined), changed = cs.filter(c => c.was !== undefined && c.was !== c.now);
        if(changed.length) bad.push('STALE ' + x.where + ' (readOf ' + x.has + '): ' + changed.map(c => 'the text of ' + c.s.name + ' changed (' + c.was + ' → ' + c.now + ')').join('; ') + '; read it again from the new text, then node verify/tables.js --restamp');
        if(missing.length) bad.push('NO FINGERPRINT ' + x.where + ' for ' + missing.map(c => c.s.name).join(', ') + ' (a text it also uses): check the reading against it, then node verify/tables.js --stamp');
        if(!changed.length && !missing.length && hs.length > cs.length) bad.push('STALE ' + x.where + ' (readOf ' + x.has + '): it fingerprints ' + hs.length + ' texts, it uses ' + cs.length + ' (' + cs.map(c => c.s.name).join(', ') + '); node verify/tables.js --restamp after checking it');
      }
      else if(x.has !== fp(x.source)) bad.push('STALE ' + x.where + ' · ' + x.col + ' (' + x.fpKey + ' ' + x.has + ', its text now ' + fp(x.source) + '): the text the ' + what + ' ' + (x.reading ? 'reads' : 'summarises') + ' changed; ' + (x.reading ? 'read it again from the new text' : 'rewrite it from the new text') + ', then node verify/tables.js --restamp');
    }
    const ai = all.filter(x => !x.reading), rd = all.filter(x => x.reading), ok = xs => xs.filter(x => x.source != null && x.has === (x.want || fp(x.source))).length;
    console.log('fingerprints: ' + ok(ai) + ' of ' + ai.length + ' AI-written values (' + Object.keys(FINGERPRINT).map(c => c + ' ' + ai.filter(x => x.col === c).length).join(', ') + ') and ' + ok(rd) + ' of ' + rd.length + ' readings (' + rd.filter(x => x.derived).length + ' derived) match the text they were written or read from' + (bad.length ? '; ' + bad.length + ' do not' : ''));
    bad.forEach(b => console.log('  ' + b));
    process.exit(bad.length ? 1 : 0);
  }
  if(has('--write') || has('--stamp') || has('--restamp')){
    const restamp = has('--restamp'), stamp = restamp || has('--stamp');
    let n = 0;
    if(stamp){ const s1 = stampConstants(src, evaluate(src), restamp); src = s1.src; n += s1.n; }
    let t = tableForm(src, stamp ? { stampRows:(A, D) => { n += stampRows(restamp)(A, D); } } : {});
    // (a rule's or enhancement's readings moved onto its row by this run: their fingerprints are written there too)
    if(stamp){ const s2 = stampConstants(t.text, evaluate(t.text), restamp); if(s2.n){ n += s2.n; t = tableForm(s2.src); } }
    const before = evaluate(src), after = evaluate(t.text);
    // (GW's words, gwWords: the other difference allowed; the lists before, in GW's words, are what is compared)
    before.armies.forEach(a => a.units.forEach(u => GWO().gwWords(a.faction, u)));
    // (and every unit's Rules line with the weapon abilities of the weapons it carries, weaponRules: the other difference allowed)
    { before.armies.forEach(a => a.units.forEach(u => { if(Array.isArray(u.rules)) u.rules = withWeaponRules(before, u.rules, [].concat(u.ranged || [], u.melee || [])); })); }
    // (a derived reading whose words changed is written again from them: the one difference allowed)
    const re = [...t.B.RT.groups.values()].filter(g => g.rederived), skip = new Map();
    for(const g of re) for(const U of g.obs.keys()) skip.set(U.a.id + '/' + U.u.id, (skip.get(U.a.id + '/' + U.u.id) || new Set()).add(g.kind + '\0' + g.from));
    const drop = A => A.map(a => Object.assign({}, a, { units:a.units.map(u => { const sk = skip.get(a.id + '/' + u.id); if(!sk) return u; const v = Object.assign({}, u); for(const k of READ) if(v[k]) v[k] = v[k].filter(m => !sk.has(k + '\0' + m.from)); return v; }) }));
    if(!sameLists(unordered(noKw(drop(before.armies))), unordered(noKw(drop(after.armies))))){ console.log('tables: NOT written: the lists would resolve otherwise than they are (a bug in verify/tables.js)'); process.exit(1); }
    if(t.R.words.length){ const W = t.R.words; console.log('tables: GW\'s words (verify/gw-order.js gwWords): ' + W.filter(c => c.to !== undefined).length + ' ability texts and ' + W.filter(c => c.name).length + ' names of the lists\' units written from their datasheet pages: ' + [...new Set(W.map(c => c.name ? c.ability + ' → ' + c.name : c.ability))].join('; '));
      fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive:true }); fs.writeFileSync(path.join(ROOT, 'verify/out/words-write.json'), JSON.stringify(W, null, 1)); }
    if(re.length) console.log('tables: written again from their changed words (derived readings, verify/derive.js): ' + re.map(g => (g.sid || g.path.join(' · ')) + ' · ' + g.from + (g.list.length ? '' : ' (no longer derivable: none now)')).join('; '));
    { const K = keptRows(), lost = ledgerHeld(t.text).flatMap(([id, row]) => K.has(id) ? ledgerLosses(id, K.get(id), ledgerRow(row)).map(w => w + ' from ' + id) : []);
      if(lost.length){ console.log('tables: NOT written: the lists would remove ' + lost.join('; ') + ' (the unit database, verify/sources/rows; a removal GW’s changed text does not explain needs its reason in verify/sources/rows-removals.json)'); process.exit(1); } }
    // (nor add a weapon its datasheet has not: refused, the unit and the weapon named, n1218-2|list-adds-weapon)
    { const add = ledgerAddFails(t.text); if(add.length){ console.log('tables: NOT written: ' + add.join('; ')); process.exit(1); } }
    fs.writeFileSync(DATA, t.text);
    { const lc = writeLedger(t.text); if(lc.length) console.log('tables: the unit database (verify/sources/rows) written: ' + lc.join(', ') + ' rows'); }
    fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive:true }); fs.writeFileSync(path.join(ROOT, 'verify/out/tables.md'), report(t));
    console.log('tables: data.js written: ' + Object.keys(t.B.sheets).length + ' datasheets, ' + t.B.conflicts.length + ' conflicts kept per list (verify/out/tables.md)' + (stamp ? '; ' + n + ' fingerprints written' : '') + '; ' + Buffer.byteLength(src) + ' → ' + Buffer.byteLength(t.text) + ' bytes');
    process.exit(0);
  }
  // the gate
  const fails = [];
  const t = tableForm(src);
  if(t.text !== src){
    const a = src.split('\n'), b = t.text.split('\n'); let i = 0; while(i < a.length && a[i] === b[i]) i++;
    fails.push('data.js is not in table form as node verify/tables.js --write writes it (first difference at line ' + (i + 1) + ': ' + JSON.stringify((a[i] || '').slice(0, 100)) + ' → ' + JSON.stringify((b[i] || '').slice(0, 100)) + '): a list added in the old form, a datasheet edited, or RULE_OPTIONS / GRANTS out of date; run node verify/tables.js --write and read the diff');
  }
  const D0 = evaluate(src);
  if(!sameLists(D0.armies, evaluate(t.text).armies)) fails.push('the lists resolve otherwise than --write would write them');
  // the old form round-trips: --expand then --write gives this data.js again, and the same lists
  { const old = oldForm(src), back = tableForm(old).text;
    if(back !== src) fails.push('node verify/tables.js --expand then --write does not give this data.js back');
    if(!sameLists(evaluate(old).armies, D0.armies)) fails.push('data.js in the old form (--expand) resolves to other lists'); }
  for(const u of ledgerFails(src)) fails.push(u);
  for(const u of ledgerAddFails(src)) fails.push(u);
  for(const u of ledgerFixture(src)) fails.push(u);
  for(const u of ledgerLossFixture(src)) fails.push(u);
  for(const u of unregistered(src)) fails.push('not in verify/columns.json: ' + u + ' (say where its values come from)');
  for(const u of screenJudgements(D0)) fails.push('a unit or stratagem screen reads a judgement: ' + u);
  for(const u of scanFixtures(src)) fails.push('the end-state scan does not see a read: ' + u);
  for(const u of literalFixtures()) fails.push(u);
  for(const u of returnMembers(src).unknown) fails.push('a member of data.js\'s return line that is no table and no function (say it as key:NAME, key:fn(NAME, …) or key:function(…){ … }): ' + u);
  for(const u of returnFixtures(src)) fails.push(u);
  for(const u of screenReads().missed) fails.push('a script of the page the end-state scan does not read: ' + u);
  for(const u of pageFixtures()) fails.push(u);
  for(const u of stratIds(D0)) fails.push(u);
  for(const u of ruleAbilityFails(D0)) fails.push('an ability a rule gives: ' + u);
  // (a GRANTS row whose units are not read, "that unit" with no selection before it: never given to the bearer by default)
  for(const g of D0.grants || []) if(g.to && g.to.unread) fails.push('GRANTS: ' + g.rule + ' gives ' + g.grants + ' to "' + g.to.unread + '", whose antecedent is not read (verify/derive.js grantRows)');
  fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive:true }); fs.writeFileSync(path.join(ROOT, 'verify/out/tables.md'), report(t));
  const B = t.B, units = B.armies.reduce((n, a) => n + a.units.length, 0);
  console.log('tables: ' + (fails.length ? fails.length + ' failure(s); ' : '') + units + ' unit entries in ' + B.armies.length + ' lists over ' + Object.keys(B.sheets).length + ' datasheets, ' + (D0.ruleOptions || []).length + ' rule options, ' + (D0.grants || []).length + ' grants; ' + B.conflicts.length + ' datasheet facts kept per list (verify/out/tables.md); every column has a source (verify/columns.json)');
  fails.forEach(f => console.log('  FAIL ' + f));
  process.exit(fails.length ? 1 : 0);
}
