#!/usr/bin/env node
/* verify/import-test.js: the in-app list import (import.js, the same file the app runs) against the lists in data.js.
   1. data.js's NR_IDS table is exactly what verify/import-ids.js writes from the New Recruit exports now.
   2. Every New Recruit JSON export in verify/sources/nr-json/ whose list name is a list in data.js imports to exactly
      that list (a list GW's points put over its limit, data.js illegal, is refused, the total named), field for field (units, points, models, weapons, abilities, keywords, leads, warlord,
      enhancements, detachments, disposition), except the differences listed in INTENDED; the export kept on the
      phone (import.js slim) imports to the same. An export that differs from the New Recruit PDF the app's list
      was made from is listed in EXPORT_DIFFERS with the exact messages the import gives (and fails if it ever
      imports, or says anything else). An export that matches no list must fail with NO_LIST's message.
   3. Changed exports fail with the right messages: a faction the app does not have, a unit renamed, a detachment changed, an unknown enhancement,
      an extra weapon, and more (NEGATIVE).
   4. A list made of units of two lists with the same faction, detachments and config imports from both.
   7. A detachment's Restrictions (verify/sources/restrictions.json): one refusal per kind of check, built and copied, and a list within them.
   8. An army rule's limits (verify/sources/restrictions.json armyRules): one refusal per kind of check, its exceptions, and lists within them.
   Exit 0 only when everything holds. */
'use strict';
const fs = require('fs'), path = require('path');
const { ROOT, loadData } = require('./lib');
const I = require(path.join(ROOT, 'import.js'));
let D = loadData();
const DL = D;   // (data.js's own: the app's lists, read by the cases below that are about them, the Norns go Choo Choo IRONBUILT export)
// (builder.js keeps the window it was first loaded with, data.js's (verify/lib loadData's): effects.js goes on it too, as the page has it)
const WIN0 = global.window; globalThis.WH_EFFECTS = require(path.join(ROOT, 'effects.js')); if(WIN0) WIN0.WH_EFFECTS = globalThis.WH_EFFECTS;
const DIR = path.join(ROOT, 'verify/sources/nr-json');
// (the owner's lists the app no longer has, removed on 11 Dec 2026 (“Clean wipe, only leave in Norns go Choo Choo and Healybois”): a
// test-only fixture no screen shows, data.js as it was that day (verify/sources/fixtures/lists-2026-12-11.data.js, c8d8df2) and those
// lists' exports (verify/sources/fixtures/nr-json). Section 2 holds the app's own lists to data.js and each fixture export to the fixture's
// list; sections 3 to 8, written on those lists, run on the fixture, so what they check of import.js and builder.js stays checked)
const FIXTURE = path.join(ROOT, 'verify/sources/fixtures/lists-2026-12-11.data.js'), FIXDIR = path.join(ROOT, 'verify/sources/fixtures/nr-json');
const fails = []; let checks = 0;
const ok = (cond, msg) => { checks++; if(!cond) fails.push(msg); };
const clone = o => JSON.parse(JSON.stringify(o));
const DATE = '23 Oct 2026';
// a list built from an export of a given total at GW's points: that total, and each unit GW prices otherwise named (gwPoints: export → gw)
const gwTotal = (r, exp) => exp + ((r.army || {}).gwPoints || []).reduce((t, g) => t + (g.gw - g.export) * (((r.army.units || []).find(u => u.id === g.id) || {}).copies || 1), 0);

// the only differences between an imported list and the built-in list it equals
const INTENDED = {
  id: (a, b, A) => b === 'import-' + A.name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),   // its own id: import- and the list's name (the built-in one keeps its id)
  // the JSON export carries no export date; an IRONBUILT export's list says IRONBUILT (Norns go Choo Choo)
  source: (a, b) => { const m = /^(New Recruit|IRONBUILT), exported /.exec(a); return !!m && b === m[1] + ', imported ' + DATE; },
  imported: (a, b) => a === undefined && b === true        // marks a list kept on the phone (it can be removed)
};
// exports that differ from the PDF the app's list was made from (verify/sources/nr/<id>.txt): what the import says
const EXPORT_DIFFERS = {
  // none: the owner confirmed the exports of shooty, princes, standard and big-demons-baby as the current lists (23 Oct 2026),
  // and data.js has them; their older PDFs' differences are declared in verify/deviations-nr.json ("superseded")
};
// exports of lists the app does not have: the import must fail, saying this first
const NO_LIST = {};

function diff(a, b, p, out){
  if(JSON.stringify(a) === JSON.stringify(b)) return out;
  if(a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)){
    for(const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], p ? p + '.' + k : k, out);
  } else out.push({ p, a, b });
  return out;
}
const and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const run = (j, o) => I.resolve(j, D, Object.assign({ date:DATE }, o || {}));
const report = [];

/* 1. the table */
{
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'import-ids.js')], { encoding:'utf8' });
  ok(r.status === 0, 'NR_IDS: ' + (r.stdout + r.stderr).trim());
}

/* 2. every export */
const listName = j => I.nn(String((j.roster || {}).name || '').replace(/'/g, '’'));
let same = 0, differs = 0, none = 0;
const byArmy = {};
// (an Upgrade GW's Faction Pack heads "<NAME> UPGRADE" (BUILD_INDEX.upgrades) the fixture's lists hold as an enhancement: builder.js tags it
// an Upgrade since 11 Dec 2026, Synaptoprescience)
const upgradeNow = (x, A) => /^units\.\d+\.(enhancement|upgrade)$/.test(x.p) && [x.a, x.b].some(v => v && ((D.buildIndex || {}).upgrades || {})[v]);
const upgradeTag = (x, A) => /^units\.\d+\.abilities\.\d+\.tag$/.test(x.p) && /^Enhancement\b/.test(String(x.a)) && /^Upgrade\b/.test(String(x.b));
for(const [dir, fixture] of [[DIR, false], [FIXDIR, true]]){
if(fixture){ D = loadData(FIXTURE); }
for(const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()){
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const a = D.armies.find(x => I.nn(x.name) === listName(j));
  // (IRONBUILT's export has no entryId on most selections: no New Recruit export for the strict copy, import.js resolve, which refuses it;
  // the phone builds it, import.js make (builder.js), as every list of a catalogued faction; make's own mark of a phone-built list, built,
  // set aside as resolve's imported is)
  const ib = /^IRONBUILT$/i.test(String((j.roster || {}).generatedBy || '')), mkL = x => { const m = I.make(I.slim(x), D, { id:'import-' + listName(x).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), date:DATE }); if(m.ok){ m.army = Object.assign({}, m.army); delete m.army.built; m.army.imported = true; } return m; };
  const r = ib ? mkL(j) : run(j), rs = ib ? mkL(JSON.parse(JSON.stringify(I.slim(j)))) : run(JSON.parse(JSON.stringify(I.slim(j))));
  ok(JSON.stringify(r) === JSON.stringify(rs), f + ': the slim copy kept on the phone imports differently');
  if(!a){
    none++;
    ok(!r.ok, f + ': matches no list in data.js but imported');
    if(NO_LIST[f]) ok(!r.ok && r.errors[0] === NO_LIST[f], f + ': first message ' + JSON.stringify(r.errors && r.errors[0]) + ', want ' + JSON.stringify(NO_LIST[f]));
    report.push(f + ': no list of this name in the app; not imported: ' + (r.errors || []).join('; '));
    continue;
  }
  byArmy[a.id] = j;
  const known = EXPORT_DIFFERS[a.id];
  if(known){
    differs++;
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(known.errors), f + ': want the messages ' + JSON.stringify(known.errors) + ', got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push(a.id + ': export differs from the app’s list (' + known.why + '): ' + (r.errors || []).join('; '));
    continue;
  }
  // (a built-in list GW's points put over its limit, ARMIES illegal: shown so in the app, never changed; its export, imported on the phone,
  // is refused as any list over the limit is, the total at GW's points named)
  if((a.illegal || []).some(x => x.kind === 'points')){
    const want = 'points total ' + a.pointsUsed + ' not recognized: over the ' + a.battleSize + ' limit of ' + a.points + ' pts';
    ok(!r.ok && r.errors.includes(want), f + ': ' + a.id + ' is over its limit at GW’s points (data.js illegal); its import must be refused with “' + want + '”, got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    // (and read as the gate reads an owner's list, builtIn: the same list as data.js's, but for what only the built-in list says, illegal)
    const r2 = run(j, { builtIn:true }), d2 = r2.ok ? diff(clone(a), r2.army, '', []).filter(x => !(INTENDED[x.p] && INTENDED[x.p](x.a, x.b, a)) && !/^illegal\b/.test(x.p)) : null;
    ok(r2.ok && !d2.length, f + ': read builtIn, not data.js’s list: ' + JSON.stringify(r2.ok ? d2.slice(0, 3) : r2.errors));
    report.push(a.id + ': over its limit at GW’s points (data.js illegal), so its export is refused: ' + (r.errors || []).join('; ') + '; read builtIn, the list data.js has');
    continue;
  }
  ok(r.ok, f + ': does not import: ' + (r.errors || []).join('; '));
  if(!r.ok) continue;
  const d = diff(clone(a), r.army, '', []);
  const bad = d.filter(x => !(INTENDED[x.p] && INTENDED[x.p](x.a, x.b, a)) && !(fixture && (upgradeNow(x, a) || upgradeTag(x, a))));
  for(const x of bad) ok(false, a.id + ': ' + x.p + ' is ' + JSON.stringify(x.b) + ' in the import, ' + JSON.stringify(x.a) + ' in data.js');
  for(const k of Object.keys(INTENDED)) ok(d.some(x => x.p === k), a.id + ': expected difference ' + k + ' missing');
  if(!bad.length){ same++; report.push(a.id + ': identical to data.js (' + r.army.units.length + ' units) except ' + d.map(x => x.p).join(', ')); }
}
}
const missing = D.armies.filter(a => !byArmy[a.id]).map(a => a.id);
report.push('lists without an export (the fixture’s): ' + (missing.length ? missing.join(', ') : 'none'));

/* 3. changed exports */
const NEGATIVE = [];
// neg(name, list the change starts from, change, the messages wanted)
const neg = (name, from, change, want) => NEGATIVE.push({ name, from, change, want });
const units = j => j.roster.forces[0].selections.filter(s => s.type !== 'upgrade');
const tops = j => j.roster.forces[0].selections.filter(s => s.type === 'upgrade');
const byName = (j, n, k) => units(j).filter(s => s.name === n)[k || 0];
const cost = s => (s.costs || []).reduce((t, c) => t + (c.name === 'pts' ? c.value : 0), 0) + (s.selections || []).reduce((t, c) => t + cost(c), 0);
const sels = j => j.roster.forces[0].selections;
// take a unit out (and what it costs), put one in (from another export, a fresh id, unattached unless kept)
const drop = (j, n, k) => { const s = byName(j, n, k); sels(j).splice(sels(j).indexOf(s), 1); j.roster.costs[0].value -= cost(s); return s; };
const add = (j, s, id) => { const c = Object.assign(clone(s), { id }); if(!c.keepAssoc) delete c.associations; sels(j).push(c); j.roster.costs[0].value += cost(c); return c; };
const L = id => byArmy[id];
const PL = 'points total 2375 not recognized: over the Strike Force limit of 2000 pts';
if(L('lite-knights'))
  neg('a faction the app does not have', 'lite-knights', j => { const F = j.roster.forces[0]; F.catalogueId = '0000-aaaa-bbbb-cccc'; F.catalogueName = 'Imperium - Astra Militarum'; },
    // (one refusal, the faction named and the factions of the data.js it ran on: nothing of it resolved, 11 Dec 2026)
    e => e.length === 1 && e[0] === 'faction Astra Militarum is not in the app yet: the app imports ' + and(Object.values(D.factions).map(f => f.name).sort()) + ' lists');
if(L('6-bigs')){
  neg('a unit renamed', '6-bigs', j => { byName(j, 'Knight Errant').name = 'Knight Errant Mk II'; }, ['unit Knight Errant Mk II not recognized']);
  neg('a unit of another datasheet id', '6-bigs', j => { const s = byName(j, 'Knight Errant'); s.entryId = s.entryId.replace(/[^:]+$/, '0000-0000-0000-0000'); }, ['unit Knight Errant not recognized']);
  neg('a detachment changed', '6-bigs', j => { const d = tops(j).find(s => s.name === 'Detachment').selections[0]; d.name = 'Questor Forgepact'; d.entryId = d.entryId.replace(/[^:]+$/, '1111-2222-3333-4444'); }, ['detachment Questor Forgepact not recognized']);
  neg('a detachment of another faction', '6-bigs', j => { const d = tops(j).find(s => s.name === 'Detachment').selections[0]; const id = Object.keys(D.nrIds.detachments).find(k => D.nrIds.detachments[k] === 'orks/war-horde'); d.name = 'War Horde'; d.entryId = d.entryId.replace(/[^:]+$/, id); }, ['detachment War Horde not recognized']);
  neg('a detachment listed twice', '6-bigs', j => { const d = tops(j).find(s => s.name === 'Detachment'); d.selections.push(clone(d.selections[0])); }, ['detachment Freeblade Company twice not recognized']);
  neg('two Detachment selections', '6-bigs', j => { sels(j).unshift(clone(tops(j).find(s => s.name === 'Detachment'))); }, ['detachment selection Detachment twice not recognized']);
  neg('an unknown enhancement', '6-bigs', j => { byName(j, 'Knight Warden').selections.push({ id:'x1', name:'Mythic Hero', entryId:'e9f3-6605-87c9-89c6::9999-aaaa-bbbb-cccc', number:1, type:'upgrade', group:'Enhancements::Freeblade Company Enhancements', costs:[{ name:'pts', value:0 }] }); },
    ['enhancement Mythic Hero not recognized (on Knight Warden)']);
  neg('an extra weapon', '6-bigs', j => { const d = byName(j, 'Knight Destrier'); const m = byName(j, 'Knight Errant').selections.find(s => s.name === 'Meltagun'); d.selections.push(Object.assign(clone(m), { id:'x2' })); },
    ['option Meltagun on unit Knight Destrier not recognized']);
  neg('a weapon taken three times', '6-bigs', j => { byName(j, 'Knight Errant').selections.find(c => c.name === 'Meltagun').number = 3; }, ['option 3× Meltagun on unit Knight Errant not recognized']);
  neg('a weapon swapped for an unknown one', '6-bigs', j => { const s = byName(j, 'Knight Paladin').selections.find(x => x.name === 'Rapid-fire battle cannon'); s.name = 'Conflagration cannon'; s.entryId = s.entryId.replace(/[^:]+$/, '5555-6666-7777-8888'); },
    ['option Conflagration cannon on unit Knight Paladin not recognized', 'unit Knight Paladin without Rapid-fire battle cannon not recognized']);
  neg('a weapon renamed', '6-bigs', j => { byName(j, 'Knight Paladin').selections.find(x => x.name === 'Meltagun').name = 'Melta gun'; }, ['option Melta gun on unit Knight Paladin not recognized']);
  neg('the Warlord moved to a unit the app has no Warlord of', '6-bigs', j => { const w = byName(j, 'Knight Warden').selections; const k = w.findIndex(x => x.name === 'Warlord'); byName(j, 'Knight Errant').selections.push(w.splice(k, 1)[0]); },
    ['warlord Knight Errant not recognized (the app has no such unit as Warlord in this faction)', 'unit Knight Warden without Warlord not recognized']);
  neg('the Warlord selection ×2', '6-bigs', j => { byName(j, 'Knight Warden').selections.find(c => c.name === 'Warlord').number = 2; }, ['warlord ×2 on unit Knight Warden not recognized']);
  neg('the Warlord unit taken twice', '6-bigs', j => { drop(j, 'Knight Paladin'); add(j, byName(L('6-bigs'), 'Knight Warden'), 'w2'); }, ['warlord not recognized: 2 units are the Warlord (Knight Warden and Knight Warden)']);
  neg('no Warlord', '6-bigs', j => { const w = byName(j, 'Knight Warden').selections; w.splice(w.findIndex(x => x.name === 'Warlord'), 1); },
    ['unit Knight Warden without Warlord not recognized']);
  neg('points changed', '6-bigs', j => { byName(j, 'Knight Errant').costs[0].value = 350; j.roster.costs[0].value = 1995; }, ['points of unit Knight Errant not recognized: 350 pts in the export, 355 in the app']);
  neg('the points limit changed', '6-bigs', j => { j.roster.costLimits[0].value = 123456; }, ['points limit 123456 not recognized: Strike Force is 2000 pts']);
  neg('over the points limit', '6-bigs', j => { add(j, byName(L('6-bigs'), 'Knight Paladin'), 'p3'); }, [PL]);
  // an export that names no points limit (no costLimits, as fellhammer-siege-task-force's): the battle size's limit still holds
  neg('over the points limit, no costLimits in the export', '6-bigs', j => { delete j.roster.costLimits; add(j, byName(L('6-bigs'), 'Knight Paladin'), 'p3'); }, [PL]);
  neg('two battle sizes', '6-bigs', j => { const b = tops(j).find(s => s.name === 'Battle Size'); b.selections.push(clone(b.selections[0])); },
    ['battle size Strike Force (2000 Point limit) not recognized (a list has one battle size)']);
  neg('an unknown battle size', '6-bigs', j => { const b = tops(j).find(s => s.name === 'Battle Size').selections[0]; b.name = 'Apocalypse'; b.entryId = b.entryId.replace(/[^:]+$/, 'aaaa-0000-0000-0000'); },
    ['battle size Apocalypse not recognized']);
  neg('a disposition the detachment does not allow', '6-bigs', j => { const d = tops(j).find(s => s.name === 'Force Disposition').selections[0]; const fc = D.factions['imperial-knights'].detachments['freeblade-company'].dispositions;
    // (Disruption: a disposition no known export has shown, found by its name)
    const other = ['dddd-0000-0000-0001', 'Disruption']; if(fc.includes(other[1])) throw new Error('Freeblade Company allows Disruption: the test tests nothing'); d.name = other[1]; d.entryId = d.entryId.replace(/[^:]+$/, other[0]); },
    ['disposition Disruption not recognized for Freeblade Company']);
  neg('two dispositions (one not allowed)', '6-bigs', j => { const d = tops(j).find(s => s.name === 'Force Disposition'); const dis = Object.entries(D.nrIds.dispositions).find(([, n]) => n === 'Disruption') || ['dddd-0000-0000-0001'];
    d.selections.unshift({ id:'x5', name:'Disruption', entryId:dis[0], type:'upgrade', number:1, group:'Force Disposition' }); },
    ['disposition Purge the Foe not recognized (a list has one Force Disposition)', 'disposition Disruption not recognized for Freeblade Company']);
  neg('Code Chivalric left out', '6-bigs', j => { const r = j.roster.forces[0]; r.selections = r.selections.filter(s => s.name !== 'Code Chivalric'); },
    ['detachment Freeblade Company not recognized: the app’s Imperial Knights lists have Freeblade Company (Code Chivalric Deed, Quality)']);
  neg('an unknown Code Chivalric choice', '6-bigs', j => { tops(j).find(s => s.name === 'Code Chivalric').selections[0].name = 'Oath'; }, ['selection Oath in Code Chivalric not recognized']);
  neg('a unit hidden under Show/Hide Options', '6-bigs', j => { tops(j).find(s => s.name === 'Show/Hide Options').selections.push({ id:'x6', name:'Knight Castellan', entryId:'zzz', type:'model', number:1, costs:[{ name:'pts', value:0 }] }); },
    ['selection Knight Castellan in Show/Hide Options not recognized']);
  neg('an unknown top-level selection', '6-bigs', j => { sels(j).unshift({ id:'x3', name:'Crusade Force', entryId:'abcd-abcd-abcd-abcd', number:1, type:'upgrade', selections:[{ id:'x4', name:'Yes', entryId:'abcd-abcd-abcd-abce', number:1, type:'upgrade' }] }); }, ['selection Crusade Force not recognized']);
  neg('two forces', '6-bigs', j => { j.roster.forces.push(clone(j.roster.forces[0])); }, ['a list with 2 forces not recognized (the app takes one Army Roster)']);
  neg('not JSON', '6-bigs', () => '{ this is not json', ['not a New Recruit JSON export (the text is not JSON)']);
  const cat = Object.keys(D.nrIds.factions)[0];
  neg('a null selection', '6-bigs', () => ({ roster:{ forces:[{ catalogueId:cat, selections:[null] }] } }), ['not a New Recruit JSON export (a selection is malformed)']);
  neg('selections a string', '6-bigs', () => ({ roster:{ forces:[{ catalogueId:cat, selections:'abc' }] } }), ['not a New Recruit JSON export (the force has no selections)']);
  neg('a name that is no text', '6-bigs', () => ({ roster:{ forces:[{ catalogueId:'x', selections:[{ type:'model', name:{}, entryId:'a', number:1 }] }] } }), ['not a New Recruit JSON export (a selection is malformed)']);
  neg('a count that is no number', '6-bigs', j => { byName(j, 'Knight Errant').number = '1'; }, ['not a New Recruit JSON export (a selection is malformed)']);
  neg('no roster', '6-bigs', () => ({ list:[] }), ['not a New Recruit JSON export (no roster)']);
}
if(L('4-megas-and-a-destrier'))
  neg('a bundle of weapons taken twice', '4-megas-and-a-destrier', j => { byName(j, 'Knight Crusader').selections.find(c => c.name === 'Rapid-fire battlecannon and Questoris heavy stubber').number = 2; },
    ['option 2× Rapid-fire battlecannon and Questoris heavy stubber on unit Knight Crusader not recognized']);
if(L('defilers-and-friends')){
  neg('two excruciator cannons ×2', 'defilers-and-friends', j => { for(const d of units(j).filter(s => s.name === 'Defiler')) for(const c of d.selections) if(c.name === 'Two excruciator cannons'){ c.number = 2; return; } },
    ['option 2× Two excruciator cannons on unit Defiler not recognized']);
  neg('a leader detached from its bodyguard', 'defilers-and-friends', j => { delete byName(j, 'Lucius the Eternal').associations; },
    ['unit Lucius the Eternal on its own not recognized (the app has it only in an attached unit)', 'unit Flawless Blades on its own not recognized (the app has it only in an attached unit)']);
  neg('several things at once (all listed)', 'defilers-and-friends', j => { byName(j, 'Defiler').name = 'Defiler Mk II'; byName(j, 'Maulerfiend').selections[0].name = 'Big fists'; },
    ['unit Defiler Mk II not recognized', 'option Big fists on unit Maulerfiend not recognized']);
  neg('a leader attached to a unit inside another', 'defilers-and-friends', j => { const l = byName(j, 'Lucius the Eternal'); l.associations[0].to = byName(j, 'Defiler').selections[0].id; },
    ['leader attachment of Lucius the Eternal not recognized (what it leads is not a unit of the list)', 'unit Lucius the Eternal on its own not recognized (the app has it only in an attached unit)', 'unit Flawless Blades on its own not recognized (the app has it only in an attached unit)']);
}
if(L('princes') && L('standard')){
  neg('two leaders swapped between their bodyguards', 'princes', j => { const k = byName(j, 'Khârn the Betrayer'), l = byName(j, 'Lord on Juggernaut'); const t = k.associations[0].to; k.associations[0].to = l.associations[0].to; l.associations[0].to = t; },
    null);
  neg('two leaders on one bodyguard', 'princes', j => { byName(j, 'Lord on Juggernaut').associations[0].to = byName(j, 'Khârn the Betrayer').associations[0].to; },
    null);
  neg('no Warlord (the Daemon Prince that is taken out)', 'princes', j => { drop(j, 'Daemon Prince of Khorne'); }, ['warlord not recognized: no unit is the Warlord']);
  neg('an enhancement on two characters', 'standard', j => { drop(j, 'Forgefiend'); drop(j, 'Forgefiend'); add(j, byName(L('princes'), 'Daemon Prince of Khorne', 1), 'g2'); },
    ['enhancement Berzerker Glaive ×2 not recognized (GW’s rules allow 1 per list)']);
  neg('a second Warlord from another list', 'standard', j => { drop(j, 'Forgefiend'); drop(j, 'Forgefiend'); add(j, byName(L('princes'), 'Daemon Prince of Khorne', 0), 'w3'); },
    ['warlord not recognized: 2 units are the Warlord (Angron and Daemon Prince of Khorne)']);
}
if(L('purge-goes-the-foe'))
  neg('an Epic Hero twice', 'purge-goes-the-foe', j => { drop(j, 'Skorpius Disintegrator'); drop(j, 'Skorpius Disintegrator'); add(j, byName(L('purge-goes-the-foe'), 'Thulia Ghuld'), 't2'); },
    ['unit Thulia Ghuld ×2 not recognized (GW’s rules allow 1 per list)']);

for(const n of NEGATIVE){
  const j = clone(byArmy[n.from]);
  const out = n.change(j);
  const r = run(out === undefined ? j : out);
  if(n.want === null){ ok(!r.ok, 'negative "' + n.name + '": imported'); }   // the messages depend on which unit is closest: any refusal
  else if(typeof n.want === 'function') ok(!r.ok && n.want(r.errors), 'negative "' + n.name + '": got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
  else ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(n.want), 'negative "' + n.name + '": want ' + JSON.stringify(n.want) + ', got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
  report.push('negative: ' + n.name + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
}

/* 4. lists the app has no copy of, made of its units: accepted */
if(L('6-bigs') && L('4-megas-and-a-destrier')){
  // 6 bigs with its two Knight Destriers (2 × 265) swapped for the Knight Crusader of 4 megas and a destrier (435): 1905 pts
  const j = clone(L('6-bigs')); drop(j, 'Knight Destrier'); drop(j, 'Knight Destrier'); add(j, byName(L('4-megas-and-a-destrier'), 'Knight Crusader'), 'c1'); j.roster.name = 'Five bigs';
  const r = run(j);
  const want = D.armies.find(a => a.id === '4-megas-and-a-destrier').units.find(u => u.id === 'knight-crusader');
  ok(r.ok && JSON.stringify(r.army.units.find(u => u.name === 'Knight Crusader')) === JSON.stringify(want) && r.army.units.length === 4 && r.army.pointsUsed === 1905,
    'mixed list: 6 bigs, its Destriers swapped for 4 megas’ Knight Crusader: ' + JSON.stringify(r.ok ? r.army.units.map(u => u.id) : r.errors));
  report.push('accepted: 6 bigs, its Destriers swapped for 4 megas’ Knight Crusader → ' + (r.ok ? r.army.units.map(u => u.id + (u.copies ? ' ×' + u.copies : '')).join(', ') : r.errors.join('; ')));
  // a third Knight Destrier for the Knight Errant (BSData allows 3): the unit as a copy more than 6 bigs has
  const k = clone(L('6-bigs')); drop(k, 'Knight Errant'); add(k, byName(L('6-bigs'), 'Knight Destrier'), 'd3');
  const r2 = run(k), d = r2.ok && r2.army.units.find(u => u.id === 'knight-destrier');
  ok(r2.ok && d && d.copies === 3, 'three Knight Destriers: ' + JSON.stringify(r2.ok ? r2.army.units.map(u => u.id + ' ×' + (u.copies || 1)) : r2.errors));
  report.push('accepted: 6 bigs with a third Knight Destrier for its Knight Errant → ' + (r2.ok ? r2.army.units.map(u => u.id + (u.copies ? ' ×' + u.copies : '')).join(', ') : r2.errors.join('; ')));
  // a name that is markup stays text (the app escapes it)
  const h = clone(L('6-bigs')); h.roster.name = '<img src=x onerror=alert(1)>';
  const r3 = run(h);
  ok(r3.ok && r3.army.name === '<img src=x onerror=alert(1)>' && r3.army.id === 'import-img-src-x-onerror-alert-1', 'a name that is markup: ' + JSON.stringify(r3.ok ? [r3.army.name, r3.army.id] : r3.errors));
}

/* 5. ids and names: a selection whose id no known export has shown is found by its exact New Recruit name, or refused, named */
if(L('6-bigs')){
  const UNK = k => 'ffff-0000-0000-' + String(k).padStart(4, '0');
  const reId = (s, k) => { s.entryId = s.entryId.replace(/[^:]+$/, UNK(k)); };
  // every top-level selection and its choice under ids the app has never seen, their names kept: the same list
  const j = clone(L('6-bigs')); let k = 0;
  for(const t of tops(j)){ reId(t, ++k); for(const c of t.selections || []) reId(c, ++k); }
  j.roster.forces[0].catalogueId = UNK(999);
  const r = run(j), base = run(clone(L('6-bigs')));
  ok(r.ok && base.ok && JSON.stringify(r.army) === JSON.stringify(base.army), 'unknown ids, exact names: the faction, battle size, detachment, disposition and options by name give the same list: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
  report.push('accepted: 6 bigs with every top-level id unknown, by exact name → ' + (r.ok ? 'the same list' : r.errors.join('; ')));
  // an unknown id and a name that is nothing of the app's: refused, named
  const j2 = clone(L('6-bigs')), d2 = tops(j2).find(s => s.name === 'Detachment').selections[0]; reId(d2, 1); d2.name = 'Freeblade Compani';
  const r2 = run(j2);
  ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(['detachment Freeblade Compani not recognized']), 'unknown id, a name that is no detachment: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
  report.push('negative: an unknown id with a name that is no detachment → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
  // a known id under another name is not that thing (an id never stands in for a name)
  const j3 = clone(L('6-bigs')), d3 = tops(j3).find(s => s.name === 'Force Disposition').selections[0]; d3.name = 'Take and Hold';
  const r3 = run(j3);
  ok(!r3.ok, 'a known id under another name: ' + JSON.stringify(r3.ok ? 'imported' : r3.errors));
  report.push('negative: a known disposition id under another name → ' + (r3.ok ? 'IMPORTED' : r3.errors.join('; ')));
  // a known id under another name, for every top-level thing (the reviewer's cases): a battle size, the faction, a config and an info parent
  const ren = (what, f, want) => { const j5 = clone(L('6-bigs')); f(j5); const r5 = run(j5);
    ok(!r5.ok && (!want || JSON.stringify(r5.errors) === JSON.stringify(want)), 'a known id under another name (' + what + '): ' + JSON.stringify(r5.ok ? 'imported' : r5.errors) + (want ? ', want ' + JSON.stringify(want) : ''));
    report.push('negative: a known id under another name (' + what + ') → ' + (r5.ok ? 'IMPORTED' : r5.errors.join('; '))); };
  ren('the Strike Force id named Incursion (1000 Point limit)', j5 => { tops(j5).find(s => s.name === 'Battle Size').selections[0].name = 'Incursion (1000 Point limit)'; }, ['battle size Incursion (1000 Point limit) not recognized']);
  ren('the catalogue id with the name Xenos - Necrons', j5 => { j5.roster.forces[0].catalogueName = 'Xenos - Necrons'; }, null);
  ren('Code Chivalric X', j5 => { tops(j5).find(s => s.name === 'Code Chivalric').name = 'Code Chivalric X'; }, null);
  ren('Show/Hide Options X', j5 => { tops(j5).find(s => s.name === 'Show/Hide Options').name = 'Show/Hide Options X'; }, null);
  // a unit under an id no export has shown (a faction with no catalogue: its units are copied by their ids' signature): refused, named
  const j4 = clone(L('6-bigs')); reId(byName(j4, 'Knight Errant'), 7);
  const r4 = run(j4);
  ok(!r4.ok && r4.errors.includes('unit Knight Errant not recognized'), 'a unit under an unknown id: ' + JSON.stringify(r4.ok ? 'imported' : r4.errors));
}

/* 6. made-up exports of a catalogued faction (verify/sources/import-madeup: units and detachments no list of the owner's has, their ids
   made up, found by exact name), built as the phone builds them (import.js make, builder.js) */
{ // (the boxes as the phone counts them: effects.js where builder.js reads it, the page's window here, verify/lib loadData's)
  const EF = require(path.join(ROOT, 'effects.js')); globalThis.WH_EFFECTS = EF; if(global.window) global.window.WH_EFFECTS = EF;
  // (builtIn: an owner's export these cases change, which GW's points of 9 Dec 2026 put over its limit, is read for what each case tests;
  // section 2 holds that such an export is refused on the phone, the total named)
  const MD = path.join(ROOT, 'verify/sources/import-madeup'), mk = j => I.make(I.slim(j), D, { id:'local-test', date:DATE, builtIn:true });
  const M = f => JSON.parse(fs.readFileSync(path.join(MD, f), 'utf8'));
  if(fs.existsSync(path.join(MD, 'brazen-engines.json'))){
    // Brazen Engines: a Chaos Land Raider with Murder-Forged Entity ("This unit has DAEMON."): the keyword and its note, so Rampaging Terrors'
    // Terror of Khorne and the DAEMON VEHICLE stratagems are its; a Defiler with both excruciator cannons replaced with 2 magma cutters
    // (GW: "This model’s excruciator cannons can be replaced with 2 magma cutters.", every one the default has)
    const r = mk(M('brazen-engines.json')), lr = r.ok && r.army.units.find(u => u.id === 'chaos-land-raider'), df = r.ok && r.army.units.find(u => u.id === 'defiler');
    ok(r.ok && lr && lr.kw.includes('Daemon') && /^Daemon comes from Murder-Forged Entity /.test(lr.kwNote || '') && lr.abilities.some(a => a.name === 'Terror of Khorne'),
      'made up: Murder-Forged Entity gives DAEMON (and Terror of Khorne): ' + JSON.stringify(r.ok ? lr && [lr.kw, lr.kwNote, lr.abilities.map(a => a.name)] : r.errors));
    ok(r.ok && df && JSON.stringify(df.gear) === JSON.stringify([['Hades battle cannon', 'Magma cutters', 'Magma cutters', 'Heavy missile launcher', 'Heavy baleflamer', 'Shearing claws']]),
      'made up: a Defiler with both excruciator cannons replaced: ' + JSON.stringify(r.ok ? df && df.gear : r.errors));
    report.push('accepted (made up): Brazen Engines, Land Raider with Murder-Forged Entity, Defiler with 2 magma cutters → ' + (r.ok ? r.army.units.map(u => u.id).join(', ') : r.errors.join('; ')));
    // the same export naming the detachment Possessed Slaughterband (Wahapedia's heading, New Recruit's data's name; GW's Possessed
    // Slaughterbound), without the Brazen Engines upgrade
    const j2 = clone(M('brazen-engines.json')), top = n => j2.roster.forces[0].selections.find(x => x.name === n);
    top('Detachment').selections[0].name = 'Possessed Slaughterband'; top('Force Disposition').selections[0].name = 'Purge the Foe';
    const lr2 = j2.roster.forces[0].selections.find(x => x.name === 'Chaos Land Raider'); lr2.selections = lr2.selections.filter(c => c.name !== 'Murder-Forged Entity');
    const r2 = mk(j2);
    ok(r2.ok && JSON.stringify(r2.army.detachments) === JSON.stringify(['possessed-slaughterbound']), 'made up: Possessed Slaughterband is Possessed Slaughterbound: ' + JSON.stringify(r2.ok ? r2.army.detachments : r2.errors));
    report.push('accepted (made up): the detachment named Possessed Slaughterband → ' + (r2.ok ? r2.army.detachments.join(', ') : r2.errors.join('; ')));
  }
  if(fs.existsSync(path.join(MD, 'vessels-gateways.json'))){
    // Vessels of Wrath: a Daemon Prince of Khorne with Gateways to Glory ("This model has: - MOBILE. - +1 to charge rolls."): MOBILE and its note
    const r = mk(M('vessels-gateways.json')), dp = r.ok && r.army.units.find(u => u.id === 'daemon-prince-of-khorne');
    ok(r.ok && dp && dp.kw.includes('Mobile') && /^Mobile comes from Gateways to Glory /.test(dp.kwNote || ''), 'made up: Gateways to Glory gives MOBILE: ' + JSON.stringify(r.ok ? dp && [dp.kw, dp.kwNote] : r.errors));
    report.push('accepted (made up): Vessels of Wrath, Daemon Prince of Khorne with Gateways to Glory → ' + (r.ok ? dp.kw.join(', ') : r.errors.join('; ')));
  }
  if(fs.existsSync(path.join(MD, 'brazen-engines-half-swap.json'))){
    // one excruciator cannon kept and 2 magma cutters taken: not what GW's datasheet allows
    const r = mk(M('brazen-engines-half-swap.json'));
    const want = ['unit Defiler not imported: Defiler with Hades battle cannon, Excruciator cannon, Magma cutters, Magma cutters, Heavy missile launcher, Heavy baleflamer and Shearing claws is not what GW’s datasheet Defiler allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)'];
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: a Defiler with one excruciator cannon and 2 magma cutters refused: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('negative (made up): a Defiler with one excruciator cannon and 2 magma cutters → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
  }
  // Dark Angels (the catalogue's datasheets and detachments, made up from The Risen's export): Gladius Task Force with Artificer Armour on the
  // Apothecary (its bearer and points; its words, "This model has: - 2+ Sv. - Feel No Pain 5+.", are its boxes, not the stats row), the Assault Terminator Sergeant and four Terminators with Twin Lightning
  // Claws (GW: "Any number of models can each have their Twin Lightning Claws replaced with 1 Storm Shield and 1 Thunder Hammer.": the
  // default kept), the Eradicators without a Multi-melta, the Intercessor Sergeant's Chainsword; Inner Circle Task Force and Assault
  // Brethren with a Captain in Terminator Armour (GW's and New Recruit's casing; Wahapedia's heading capitalises "In") with a Relic Fist, a
  // Combi-weapon and Champion of the Deathwing, and a Deathwing Terminator Squad with a Cyclone Missile Launcher (+10 pts)
  if(fs.existsSync(path.join(MD, 'dark-angels-gladius.json'))){
    const r = mk(M('dark-angels-gladius.json')), U = id => r.ok && r.army.units.find(u => u.id === id);
    const ap = U('azrael-apothecary-inner-circle-companions'), tas = U('belial-terminator-assault-squad'), er = U('eradicator-squad-with-melta-rifles'), is = U('intercessor-squad');
    ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['gladius-task-force']) && r.army.pointsUsed === gwTotal(r, 1940) && ap && ap.enhancement === 'Artificer Armour' && ap.enhOn === 'Apothecary' && ap.pts === 390
      && tas && tas.pts === 510 && JSON.stringify(tas.gear) === JSON.stringify([['Master-crafted storm bolter', 'The Sword of Silence'], ['Twin Lightning Claws'], ['Thunder Hammer'], ['Twin Lightning Claws']])
      && er && JSON.stringify(er.gear) === JSON.stringify([['Bolt pistol', 'Ceramite Fists', 'Melta rifle'], ['Bolt pistol', 'Ceramite Fists', 'Melta rifle']])
      && is && JSON.stringify(is.gear[0]) === JSON.stringify(['Bolt pistol', 'Bolt Rifle', 'Chainsword']),
      'made up: Dark Angels in Gladius Task Force (Artificer Armour, Twin Lightning Claws, no Multi-melta, a Chainsword) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, ap && [ap.enhancement, ap.enhOn, ap.pts], tas && [tas.pts, tas.gear], er && er.gear, is && is.gear] : r.errors));
    report.push('accepted (made up): Dark Angels, Gladius Task Force, Artificer Armour, Twin Lightning Claws, Eradicators without a Multi-melta, a Chainsword → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
  }
  if(fs.existsSync(path.join(MD, 'dark-angels-inner-circle.json'))){
    const r = mk(M('dark-angels-inner-circle.json')), U = id => r.ok && r.army.units.find(u => u.id === id);
    const cap = U('captain-in-terminator-armour'), dw = U('deathwing-terminator-squad');
    ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['inner-circle-task-force', 'assault-brethren']) && r.army.pointsUsed === gwTotal(r, 1895)
      && cap && cap.enhancement === 'Champion of the Deathwing' && cap.pts === 110 && JSON.stringify(cap.gear) === JSON.stringify([['Relic Fist', 'Combi-weapon']])
      && dw && dw.pts === 200 && JSON.stringify(dw.gear) === JSON.stringify([['Power Fist', 'Storm Bolter'], ['Power Fist', 'Storm Bolter'], ['Power Fist', 'Storm Bolter', 'Cyclone Missile Launcher']]),
      'made up: Dark Angels in Inner Circle Task Force and Assault Brethren (a Captain in Terminator Armour with Champion of the Deathwing, Deathwing Terminators with a Cyclone Missile Launcher) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, cap && [cap.enhancement, cap.pts, cap.gear], dw && [dw.pts, dw.gear]] : r.errors));
    report.push('accepted (made up): Dark Angels, Inner Circle Task Force + Assault Brethren, a Captain in Terminator Armour with Champion of the Deathwing, Deathwing Terminators with a Cyclone Missile Launcher → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
  }
  // Belial and a Terminator Assault Squad all of whose ten models took a Thunder Hammer and a Storm Shield: no Twin-linked on its Rules
  // line (it is the Twin Lightning Claws' weapon ability, and none carries them; the datasheet's rules list has its default loadout's),
  // where the Gladius list's squad with Twin Lightning Claws has it; and the Impulsor with Shield Dome ("This unit has 5+ InSv."), whose
  // InSv New Recruit does not print: GW's 5+, marked Shield Dome, never "–"
  if(fs.existsSync(path.join(MD, 'dark-angels-inner-circle.json')) && fs.existsSync(path.join(MD, 'dark-angels-gladius.json'))){
    const a = mk(M('dark-angels-inner-circle.json')), g = mk(M('dark-angels-gladius.json')), U = (r, id) => r.ok && r.army.units.find(u => u.id === id);
    const bt = U(a, 'belial-terminator-assault-squad'), gt = U(g, 'belial-terminator-assault-squad'), im = U(a, 'impulsor');
    const insv = im && (im.stats || []).find(x => x.name === 'Impulsor');
    ok(bt && !(bt.rules || []).includes('Twin-linked') && (bt.rules || []).includes('Devastating Wounds') && gt && (gt.rules || []).includes('Twin-linked')
      && insv && insv.InSv === '5+' && JSON.stringify(insv.from) === JSON.stringify({ InSv:'Shield Dome' }),
      'made up: Belial + Terminator Assault Squad with Thunder Hammers only has no Twin-linked, with Twin Lightning Claws has it; the Impulsor with Shield Dome has InSv 5+ (Shield Dome): ' + JSON.stringify([bt && bt.rules, gt && gt.rules, im && im.stats]));
    report.push('accepted (made up): Belial + Terminator Assault Squad with Thunder Hammers only → Rules ' + (bt ? (bt.rules || []).join(', ') : 'NOT BUILT') + '; with Twin Lightning Claws → ' + (gt ? (gt.rules || []).join(', ') : 'NOT BUILT') + '; Impulsor with Shield Dome → InSv ' + (insv ? insv.InSv + ' (' + JSON.stringify(insv.from) + ')' : 'NOT SET'));
  }
  // The Deathwing and The Ravenwing (Dark Angels army rules, GW: "The following friendly ADEPTUS ASTARTES units have DEATHWING: TERMINATOR
  // units (excluding DEATHWATCH TERMINATOR SQUAD).", GW's errata of 9 Dec 2026, "… have RAVENWING: … VEHICLE FLY units."): a Deathwatch
  // Terminator Squad, excluded, has no DEATHWING; a Corvus Blackstar, whose datasheet prints neither, has RAVENWING, after its Faction
  // keywords (as verify/gw-order.js orders a rule's), with a note quoting the rule; Lion
  // El'Jonson (no TERMINATOR) has neither. In Deathwatch Support, whose words allowed DEATHWATCH units (up to 500 pts) until GW's Deathwatch
  // Allies of 9 Dec 2026 (one DEATHWATCH KILL TEAM and one DEATHWATCH CHARACTER unit: no Corvus Blackstar): built as the gate builds an
  // owner's list (ownerList), the broken restriction marked; the same list in Wrath of the Rock, dark-angels-deathwatch.json, breaks its
  // Restrictions and is refused (section 7)
  if(fs.existsSync(path.join(MD, 'dark-angels-deathwatch-support.json'))){
    const r = I.make(I.slim(M('dark-angels-deathwatch-support.json')), D, { id:'local-test', date:DATE, builtIn:true, ownerList:true }), U = id => r.ok && r.army.units.find(u => u.id === id);
    const dt = U('deathwatch-terminator-squad'), cb = U('corvus-blackstar'), li = U('lion-eljonson');
    ok(r.ok && r.army.pointsUsed === gwTotal(r, 1945) && (r.army.illegal || []).some(x => x.kind === 'restriction') && dt && JSON.stringify(dt.kw) === JSON.stringify(['Infantry', 'Kill Team', 'Terminator', 'Imperium', 'Deathwatch Terminator Squad', 'Faction: Adeptus Astartes', 'Faction: Deathwatch'])
      && !dt.kwNote
      && cb && JSON.stringify(cb.kw) === JSON.stringify(['Vehicle', 'Transport', 'Fly', 'Imperium', 'Smoke', 'Faction: Adeptus Astartes', 'Faction: Deathwatch', 'Ravenwing'])
      && cb.kwNote === 'Ravenwing comes from The Ravenwing (“The following friendly ADEPTUS ASTARTES units have RAVENWING: VEHICLE FLY units.”).'
      && li && !li.kw.includes('Deathwing') && !li.kw.includes('Ravenwing'),
      'made up: The Deathwing gives a Deathwatch Terminator Squad no DEATHWING since GW’s errata of 9 Dec 2026 (“TERMINATOR units (excluding DEATHWATCH TERMINATOR SQUAD)”), The Ravenwing a Corvus Blackstar RAVENWING, noted: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, dt && [dt.kw, dt.kwNote], cb && [cb.kw, cb.kwNote], li && li.kw] : r.errors));
    report.push('accepted (made up): Dark Angels with a Deathwatch Terminator Squad and a Corvus Blackstar → ' + (r.ok ? (dt ? dt.kwNote : 'no Deathwatch Terminators') + ' ' + (cb ? cb.kwNote : 'no Corvus Blackstar') : r.errors.join('; ')));
  }
  // Narthecis Gauntlet (Gravis Siege Force, GW: "APOTHECARY BIOLOGIS model only.") on an Apothecary Biologis supporting Eradicators: its
  // datasheet carries APOTHECARY BIOLOGIS, the keyword GW's words name it by (factions.json nameKeywordsFromLinks), so it builds
  if(fs.existsSync(path.join(MD, 'dark-angels-biologis.json'))){
    const r = mk(M('dark-angels-biologis.json')), u = r.ok && r.army.units.find(x => x.id === 'apothecary-biologis-eradicator-squad-with-melta-rifles');
    ok(r.ok && r.army.pointsUsed === gwTotal(r, 1965) && u && u.enhancement === 'Narthecis Gauntlet' && u.support === true && u.pts === 190 && (u.kw || []).includes('Apothecary Biologis'),
      'made up: an Apothecary Biologis with Narthecis Gauntlet supporting Eradicators builds: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, u && [u.enhancement, u.pts, u.kw]] : r.errors));
    report.push('accepted (made up): Dark Angels, Gravis Siege Force, an Apothecary Biologis with Narthecis Gauntlet → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
  }
  if(fs.existsSync(path.join(MD, 'dark-angels-two-multi-meltas.json'))){
    // two Multi-meltas in an Eradicator Squad of 3: GW allows one for every 3 models
    const r = mk(M('dark-angels-two-multi-meltas.json'));
    const want = ['unit Eradicator Squad with Melta Rifles not imported: its wargear (Eradicator with Multi-melta with Bolt pistol, Ceramite Fists and Multi-melta; Eradicator Sergeant with Bolt pistol, Ceramite Fists and Melta rifle; Eradicator with Multi-melta with Bolt pistol, Ceramite Fists and Multi-melta) is more than GW’s datasheet Eradicator Squad with Melta Rifles allows a unit of 3 models (“For every 3 models in this unit, 1 Eradicator model can have their Melta Rifle replaced with 1 Multi-melta.”)'];
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: an Eradicator Squad of 3 with two Multi-meltas refused: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('negative (made up): an Eradicator Squad of 3 with two Multi-meltas → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
  }
  // the Helbrute's WARGEAR OPTIONS (GW): "This model’s multi-melta can be replaced with one of the following: 1 plasma cannon; 1 twin
  // autocannon; 1 twin heavy bolter; 1 twin lascannon; 1 Helbrute fist", "This model’s missile launcher can be replaced with one of the
  // following: 1 Helbrute fist; 1 Helbrute hammer; 1 power scourge", "For each Helbrute fist this model is equipped with, it can be equipped
  // with one of the following: 1 combi-bolter; 1 heavy flamer". Each loadout is the armoury export's Helbrute with those weapons only (each
  // weapon's selection as New Recruit holds it); every option and their mixes build at GW's 120 pts, the others are refused, named
  if(fs.existsSync(path.join(MD, 'helbrute-armoury.json'))){
    const A = M('helbrute-armoury.json'), lib = A.roster.forces[0].selections.find(x => x.name === 'Helbrute').selections;
    const helb = gear => { const j = clone(A), h = j.roster.forces[0].selections.find(x => x.name === 'Helbrute'), c = {}; for(const g of gear) c[g] = (c[g] || 0) + 1;
      h.selections = Object.entries(c).map(([g, n]) => Object.assign(clone(lib.find(x => x.name === g)), { number:n })); return mk(j); };
    const ML = 'Missile launcher', MM = 'Multi-melta', CCW = 'Close combat weapon', F = 'Helbrute fist', CB = 'Combi-bolter', HF = 'Heavy flamer';
    const legal = [[ML, MM, CCW], [ML, 'Plasma cannon', CCW], [ML, 'Twin autocannon', CCW], [ML, 'Twin heavy bolter', CCW], [ML, 'Twin lascannon', CCW], [ML, F, CCW],
      [F, MM, CCW], ['Helbrute hammer', MM, CCW], ['Power scourge', MM, CCW], [ML, F, CCW, CB], [F, MM, CCW, HF], [F, F, CCW, CB, HF], [F, F, CCW, CB, CB], [F, F, CCW, HF], [F, F, CCW],
      ['Helbrute hammer', 'Twin lascannon', CCW], ['Power scourge', F, CCW, HF]];
    for(const g of legal){ const r = helb(g), h = r.ok && r.army.units.find(u => u.id === 'helbrute');
      ok(r.ok && h && h.pts === 120 && JSON.stringify(h.gear) === JSON.stringify([g]), 'made up: a Helbrute with ' + g.join(', ') + ' builds at 120 pts: ' + JSON.stringify(r.ok ? h && [h.pts, h.gear] : r.errors)); }
    report.push('accepted (made up): ' + legal.length + ' Helbrute loadouts, every option and their mixes, each at 120 pts');
    const PER = ' (“For each Helbrute fist this model is equipped with, it can be equipped with one of the following”)', MIX = 'no mix of its WARGEAR OPTIONS gives all of it at once';
    const illegal = [[[ML, MM, CCW, CB], '1 of combi-bolter or heavy flamer for 0 Helbrute fists' + PER], [[ML, F, CCW, CB, HF], '2 of combi-bolter or heavy flamer for 1 Helbrute fist' + PER],
      [[F, F, CCW, CB, CB, HF], '3 of combi-bolter or heavy flamer for 2 Helbrute fists' + PER], [[ML, 'Helbrute hammer', CCW], MIX], [['Twin lascannon', MM, CCW], MIX],
      [[ML, MM, 'Twin lascannon', CCW], MIX], [[ML, MM], MIX], [['Twin lascannon', 'Twin lascannon', CCW], MIX]];
    for(const [g, why] of illegal){ const r = helb(g), want = ['unit Helbrute not imported: Helbrute with ' + (g.length < 2 ? g.join('') : g.slice(0, -1).join(', ') + ' and ' + g[g.length - 1]) + ' is not what GW’s datasheet Helbrute allows (its UNIT COMPOSITION and WARGEAR OPTIONS: ' + why + ')'];
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: a Helbrute with ' + g.join(', ') + ' refused: ' + JSON.stringify(r.ok ? 'imported' : r.errors) + ', want ' + JSON.stringify(want));
      report.push('negative (made up): a Helbrute with ' + g.join(', ') + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
  }
  // a value of the export's other than GW's that no rule of the list could change: every rule reaching the unit read through (each sentence
  // a box, words not counted or a reading that it changes no value: BOXES ox; no box falling back unless both readers say it changes no
  // value of the profile, AGREE nv), none of its readings, conditions or not, changing that field, no index entry, no words naming it
  // (builder.js couldTouch): the export's own data (New Recruit's), GW's value built, marked on the row (gwx, "‡") and said in the list's
  // note. Lord Invocatus's Bolt pistol at BS 2+ (GW: 4+), the friend's report
  { const prof = (sel, n, v) => { (function f(x){ for(const p0 of x.profiles || []) for(const c of p0.characteristics || []) if(c.name === n) c.$text = v; for(const y of x.selections || []) f(y); })(sel); };
    const top = (j, n) => j.roster.forces[0].selections.find(x => x.name === n), sub = (sel, re) => { let w = null; (function f(xs){ for(const x of xs || []){ if(!w && re.test(x.name)) w = x; f(x.selections); } })([sel]); return w; };
    // (cult-of-blood-helbrute-no-blood-legions.json: the made-up Cult of Blood list without its Bloodletters and Bloodcrushers, which GW's
    // army rule Pact of Blood refuses there (section 7); the Bloodletters case: the same list in Khorne Daemonkin, whose words let it
    // include BLOOD LEGIONS units (its disposition Reconnaissance, the Daemon Prince without Brazen Form, a Cult of Blood enhancement))
    const CB = 'cult-of-blood-helbrute-no-blood-legions.json';
    const inKD = j => { top(j, 'Force Disposition').selections[0].name = 'Reconnaissance'; const dp = top(j, 'Daemon Prince of Khorne with Wings'); dp.selections = dp.selections.filter(x => x.name !== 'Brazen Form');
      const d = top(j, 'Detachment'); d.selections = d.selections.map(x => x.name === 'Cult of Blood' ? Object.assign({}, x, { id:'madeup-kd', name:'Khorne Daemonkin', entryId:'madeup::Khorne Daemonkin' }) : x); return j; };
    if(fs.existsSync(path.join(MD, CB)) && fs.existsSync(path.join(MD, 'cult-of-blood-helbrute.json'))){
      // (in a Cult of Blood list a value New Recruit does not print is refused: Idols of Khorne, its detachment rule, has a stat box that
      // falls back (Idol of Burning Wrath: Move, Advance and Charge; reader2 does not read it), so it could change a value. BS 2+, New
      // Recruit's own value for the Bolt pistol (BUILD_INDEX gw, verify/sources/nr-values.json, since Murderband is a built-in list), is no
      // rule at work: built with GW's 4+ and the note, as the owner's lists' declared values)
      const j = M(CB); prof(sub(top(j, 'Lord Invocatus'), /^Bolt pistol$/), 'BS', '3+');
      const r = mk(j);
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(['unit Lord Invocatus: Bolt pistol BS is changed by a rule the app cannot name: not imported']),
        'made up: Lord Invocatus’s Bolt pistol at BS 3+ in Cult of Blood (Idols of Khorne falls back) refused: ' + JSON.stringify(r.ok ? r.army.gwValues || 'imported' : r.errors));
      report.push('negative (made up): Lord Invocatus’s Bolt pistol at BS 3+ in Cult of Blood (Idols of Khorne has a box that falls back) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
      const j1 = M(CB); prof(sub(top(j1, 'Lord Invocatus'), /^Bolt pistol$/), 'BS', '2+');
      const r1 = mk(j1), bp1 = r1.ok && ((r1.army.units.find(u => u.id === 'lord-invocatus') || {}).ranged || []).find(w => w.name === 'Bolt pistol');
      ok(r1.ok && bp1 && bp1.BS === '4+' && !bp1.gwx && JSON.stringify(r1.army.gwValues) === JSON.stringify([{ unit:'Lord Invocatus', row:'Bolt pistol', field:'BS', export:'2+', gw:'4+' }]),
        'made up: Lord Invocatus’s Bolt pistol at BS 2+ (New Recruit’s, declared) in Cult of Blood: built with GW’s 4+ and the note: ' + JSON.stringify(r1.ok ? [bp1, r1.army.gwValues] : r1.errors));
      report.push('accepted (made up): Lord Invocatus’s Bolt pistol at BS 2+ in Cult of Blood (New Recruit’s, declared) → ' + (r1.ok ? 'GW’s ' + (bp1 && bp1.BS) + ', noted: ' + (r1.army.gwValues || []).map(g => g.row + ' ' + g.field + ' ' + g.export + ' (GW ' + g.gw + ')').join('; ') : r1.errors.join('; ')));
      // a rule of the unit that sets the value (Daemonic Icon: "a Leadership characteristic of 6+") and a value it does not give: refused
      const j2 = inKD(M('cult-of-blood-helbrute.json')), bl = top(j2, 'Bloodletters');
      bl.selections.push({ id:'icon1', name:'Daemonic Icon', entryId:'madeup::Daemonic Icon', type:'upgrade', number:1, from:'entry', profiles:[{ name:'Daemonic Icon', typeName:'Abilities', characteristics:[{ name:'Description', $text:'Models in the bearer’s unit have a Leadership characteristic of 6+.' }] }] });
      prof(bl, 'LD', '5+');
      const r2 = mk(j2), want2 = ['unit Bloodletters: Bloodletters Ld is 5+ in the export; GW’s 7+ with Daemonic Icon is 6+: not imported'];
      ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(want2), 'made up: Bloodletters with a Daemonic Icon at Ld 5+ (Khorne Daemonkin) refused: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
      report.push('negative (made up): Bloodletters with a Daemonic Icon at Ld 5+ (Khorne Daemonkin) → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
      // (and that list in Khorne Daemonkin, the Daemonic Icon's Ld as GW's words give it: built, so the refusal above is the Ld's)
      const j3 = inKD(M('cult-of-blood-helbrute.json')); const r3 = mk(j3);
      ok(r3.ok, 'made up: the Cult of Blood list in Khorne Daemonkin (Bloodletters and Bloodcrushers) builds: ' + JSON.stringify(r3.ok ? r3.army.pointsUsed : r3.errors));
    }
    // a rule of the unit no reader has read (a Keeper of Secrets of the Chaos Daemons catalogue, not read: Daemon Lord of Slaanesh (Aura),
    // "improve the Armour Penetration of melee weapons in that unit by 1", reaches its own unit, Core Rules 22.01) and the export's melee AP
    // one better than GW's: refused, never GW's in its place (the reviewer's case, rev-tests kos.js, in tzeentch-keeper-of-secrets.json)
    if(fs.existsSync(path.join(MD, 'tzeentch-keeper-of-secrets.json'))){
      const r = mk(M('tzeentch-keeper-of-secrets.json')), want = ['Ritual knife', 'Snapping claws', 'Witstealer sword'].map(w => 'unit Keeper of Secrets: ' + w + ' AP is changed by a rule the app cannot name: not imported');
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: a Keeper of Secrets with its melee AP one better (an unread aura of its own) refused: ' + JSON.stringify(r.ok ? r.army.gwValues || 'imported' : r.errors));
      report.push('negative (made up): a Keeper of Secrets, melee AP one better than GW’s → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    }
    // an aura that reaches its own unit, read (Daemon Lord of Tzeentch: "each time a model in that unit makes a ranged attack, add 1 to the
    // Strength characteristic of that attack", aura 6"): a Lord of Change's ranged S one more in the export: refused, as its box changes S
    if(L('tzeeeeentch')){
      const j = clone(L('tzeeeeentch')); (function f(x){ for(const p0 of x.profiles || []) if(p0.typeName === 'Ranged Weapons') for(const c of p0.characteristics || []) if(c.name === 'S' && /^\d+$/.test(c.$text)) c.$text = String(+c.$text + 1); for(const y of x.selections || []) f(y); })(top(j, 'Lord of Change'));
      const r = mk(j);
      ok(!r.ok && r.errors.length && r.errors.every(e => /^unit Lord of Change: .+ S is changed by a rule the app cannot name: not imported$/.test(e)), 'a Lord of Change with its ranged S one more (its own aura) refused: ' + JSON.stringify(r.ok ? r.army.gwValues || 'imported' : r.errors));
      report.push('negative: a Lord of Change, ranged S one more (Daemon Lord of Tzeentch reaches its own unit) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    }
    // (the Tzeentch Soul Grinder's Daemonic Allegiance (GW's heading, its text "When you select this model to include in your army, you must
    // select one of the keywords below. …"): its Tzeentch category replaced by Khorne refused, quoting its TZEENTCH line, never a KHORNE
    // Soul Grinder with warp gaze; no god noted refused, the ability named outside the quote)
    if(L('tzeeeeentch')){
      const sg = f => { const j = clone(L('tzeeeeentch')); (function w(x){ for(const c of x.selections || []){ if(c.name === 'Tzeentch Soul Grinder') c.categories = f(c.categories || []); w(c); } })(j.roster.forces[0]); return mk(j); };
      const rk = sg(cs => cs.map(c => c.name === 'Tzeentch' ? Object.assign({}, c, { name:'Khorne' }) : c)), r0 = sg(cs => cs.filter(c => c.name !== 'Tzeentch'));
      ok(!rk.ok && JSON.stringify(rk.errors) === JSON.stringify(['unit Tzeentch Soul Grinder not imported: GW’s datasheet Tzeentch Soul Grinder is the TZEENTCH one (“TZEENTCH – This model is additionally equipped with: warp gaze”), and the export notes KHORNE']),
        'a Tzeentch Soul Grinder noted KHORNE refused, quoting its TZEENTCH line: ' + JSON.stringify(rk.ok ? 'imported' : rk.errors));
      ok(!r0.ok && JSON.stringify(r0.errors) === JSON.stringify(['unit Tzeentch Soul Grinder not imported: GW’s datasheet Tzeentch Soul Grinder, under Daemonic Allegiance, says “When you select this model to include in your army, you must select one of the keywords below.” (KHORNE, TZEENTCH, NURGLE, SLAANESH), and the export notes none']),
        'a Tzeentch Soul Grinder noting no god refused, GW’s words quoted: ' + JSON.stringify(r0.ok ? 'imported' : r0.errors));
      report.push('negative: Tzeentch Soul Grinder noted KHORNE → ' + (rk.ok ? 'IMPORTED' : rk.errors.join('; ')) + ' · none → ' + (r0.ok ? 'IMPORTED' : r0.errors.join('; ')));
    }
    // a value under what a rule that adds to it gives (Relentless Rage, Berzerker Warband: "Friendly WORLD EATERS units’ melee attacks have
    // +1 A"): Lord Invocatus's Coward’s Bane at A 6 in the Murderband export (GW's 7, with Relentless Rage 8): refused, the unit named, never
    // GW's value in its place. (A 7, GW's own value, is the datasheet's: no rule at work in the export's profile, built unmarked, and the
    // Damage tab counts Relentless Rage's box on it as for any unit the rule reaches)
    if(L('murderband')){
      const j = clone(L('murderband')); prof(sub(top(j, 'Lord Invocatus'), /^Coward[’']s Bane$/), 'A', '6');
      const r = mk(j), want = ['unit Lord Invocatus: Coward’s Bane A is 6 in the export; GW’s 7 with Relentless Rage is 8: not imported'];
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'Murderband’s Coward’s Bane at A 6 (Relentless Rage gives 8) refused: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative: Murderband’s Coward’s Bane at A 6, under GW’s 7 with Relentless Rage (8) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    }
    // an upgrade on the unit that changes the field (Gore-stained Veterans: "This unit’s melee attacks have +1 WS") and a value it does not
    // give: refused, never GW's value in its place
    if(L('super-terminators')){
      const j = clone(L('super-terminators')); prof(sub(top(j, 'Chaos Terminators'), /Chainfist/), 'WS', '1+');
      const r = mk(j), want = ['unit Chaos Terminators: Chainfist WS is 1+ in the export; GW’s 4+ with Gore-stained Veterans is 3+: not imported'];
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'Chaos Terminators with Gore-stained Veterans, a Chainfist at WS 1+, refused: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative: super terminators’ Chainfist at WS 1+ (Gore-stained Veterans gives 3+) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    }
  }
  // the friend's export (verify/sources/import-friend/murderband.json, New Recruit's, not a list of the owner's; the same file is the built-in
  // list Murderband's export, verify/sources/nr-json/murderband.json, which section 2 holds identical to it): built as the phone builds it,
  // every value GW's with the list's rules (Relentless Rage's +1 A on the melee weapons, Gore-stained Veterans' +1 WS on the Chaos
  // Terminators), and the one value New Recruit prints otherwise than GW, Lord Invocatus's Bolt pistol at BS 2+ (GW's 4+): declared New
  // Recruit's own (BUILD_INDEX gw, verify/sources/nr-values.json), so GW's 4+ and the list's note, no "‡" on the row
  { const FD = path.join(ROOT, 'verify/sources/import-friend', 'murderband.json');
    if(fs.existsSync(FD)){
      const FJ = JSON.parse(fs.readFileSync(FD, 'utf8')), note = [{ unit:'Lord Invocatus', row:'Bolt pistol', field:'BS', export:'2+', gw:'4+' }];
      const mkD = (j, d) => I.make(I.slim(j), d, { id:'local-test', date:DATE, builtIn:true });
      const check = (r, gwx) => { const U = id => r.ok && r.army.units.find(u => u.id === id), W = (id, n) => { const u = U(id); return u && (u.ranged || []).concat(u.melee || []).find(w => w.name === n); };
        const bp = W('lord-invocatus', 'Bolt pistol'), cb = W('lord-invocatus', 'Coward’s Bane'), bh = W('lord-invocatus', 'Bladed horn'), cf = W('chaos-terminators', 'Chainfist'), jc = W('jakhals', 'Chainblades'), ec = W('slaughterbound-exalted-eightbound', 'Chainblades');
        return { ok:!!(r.ok && r.army.built && r.army.pointsUsed === gwTotal(r, 2000) && JSON.stringify(r.army.gwValues) === JSON.stringify(note) && bp && bp.BS === '4+' && JSON.stringify(bp.gwx || null) === JSON.stringify(gwx)
          && cb.A === '8' && cb.from.A === 'Relentless Rage' && bh.A === '5' && bh.from.A === 'Relentless Rage' && cf.WS === '3+' && cf.from.WS === 'Gore-stained Veterans' && jc.A === '4' && jc.S === '3' && ec.A === '5' && ec.S === '8'),
          got:r.ok ? [r.army.pointsUsed, r.army.gwValues, bp, cb, bh] : r.errors }; };
      const r = mk(FJ), c = check(r, null);
      ok(c.ok, 'the friend’s Murderband: built at 2000 pts, GW’s values with its rules, Bolt pistol BS 4+ (New Recruit’s 2+ declared) in the note, no ‡: ' + JSON.stringify(c.got));
      report.push('accepted (the friend’s export): Murderband → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts, noted: ' + (r.army.gwValues || []).map(g => g.unit + ' ' + g.row + ' ' + g.field + ' ' + g.export + ' (GW ' + g.gw + ')').join('; ') : r.errors.join('; ')));
      // (and the same export with that value not declared, BUILD_INDEX gw without Lord Invocatus: no rule of the list could change it
      // (builder.js couldTouch), so it is the export's own data: GW's 4+ built, marked on the row (gwx, "‡") and said in the list's note)
      const D2 = Object.assign({}, D, { buildIndex:Object.assign({}, D.buildIndex, { gw:Object.fromEntries(Object.entries(D.buildIndex.gw).filter(([k]) => k !== 'world-eaters/lord-invocatus')) }) });
      const r2 = mkD(FJ, D2), c2 = check(r2, { BS:'2+' });
      ok(D.buildIndex.gw['world-eaters/lord-invocatus'] && c2.ok, 'the friend’s Murderband with Lord Invocatus’s BS 2+ undeclared: built with GW’s 4+, the row marked ‡ (gwx) and the note: ' + JSON.stringify(c2.got));
      report.push('accepted (the friend’s export, its BS 2+ undeclared): Murderband → ' + (r2.ok ? 'Bolt pistol gwx ' + JSON.stringify(((r2.army.units.find(u => u.id === 'lord-invocatus') || {}).ranged || []).map(w => w.gwx || null)) + ', noted: ' + (r2.army.gwValues || []).map(g => g.row + ' ' + g.field + ' ' + g.export + ' (GW ' + g.gw + ')').join('; ') : r2.errors.join('; ')));
    }
  }
  // Adeptus Custodes in Solar Watch, read without a list since 7 Dec 2026 (a friend's Solar Dreads was refused while it was not read): the
  // owner's Lite Knights export in Solar Watch (Reconnaissance), its Might of the Moritoi enhancements gone (the Galatus's Warblade GW's
  // again), the Caladius and the second Telemon out, a Shield-Captain with a Guardian Spear and Sally Forth (GW: "ADEPTUS CUSTODES
  // SHIELD-CAPTAIN model only.", 30 pts) and Custodian Guard with Auric Eagle (GW: "ADEPTUS CUSTODES INFANTRY/MOUNTED unit only
  // (excluding TERMINATOR units).", an Upgrade, 15 pts); its stratagems and rule the list's, Talon Sortie's +2" Move with Calistus said
  // under each ADEPTUS CUSTODES profile, Auric Eagle's +1 to Advance and Charge rolls under the Custodian Guard's
  if(fs.existsSync(path.join(MD, 'custodes-solar-watch.json'))){
    const r = mk(M('custodes-solar-watch.json')), U = id => r.ok && r.army.units.find(u => u.id === id), sc = U('shield-captain'), cg = U('custodian-guard-sodality');
    ok(D.factions['adeptus-custodes'].detachments['solar-watch'].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['solar-watch']) && r.army.disposition === 'Reconnaissance' && r.army.pointsUsed === gwTotal(r, 1845)
      && sc && sc.enhancement === 'Sally Forth' && sc.pts === 210 && sc.abilities.some(a => a.name === 'Sally Forth' && a.tag === 'Enhancement')
      && cg && cg.upgrade === 'Auric Eagle' && cg.pts === 245 && cg.abilities.some(a => a.name === 'Auric Eagle' && a.tag === 'Upgrade'),
      'made up: Adeptus Custodes in Solar Watch (Sally Forth on a Shield-Captain, Auric Eagle on Custodian Guard) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.disposition, r.army.pointsUsed, sc && [sc.enhancement, sc.pts], cg && [cg.upgrade, cg.pts]] : r.errors));
    report.push('accepted (made up): Adeptus Custodes, Solar Watch, a Shield-Captain with Sally Forth, Custodian Guard with Auric Eagle → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    // a wargear ability only with its wargear (review result-solar-watch.json): GW's Shield-Captain "This model’s Pyrithite Spear and
    // Praesidium Shield can be replaced with one of the following: Castellan Axe; Guardian Spear", so the fixture's Guardian Spear captain
    // has no Praesidium Shield ("Attacks allocated to this model have -1 D", its box a|4r16qh dmgMinus 1): neither the ability nor a
    // −1 Damage box on it; GW's "Pyrithite Spear can be replaced with 1 Eternity-pattern Paragon Blade" keeps the shield, so a captain
    // with New Recruit's "Paragon Blade & Praesidium Shield" (25 pts, GW's "per Praesidium Shield 25") has both
    const ck = require('./derive').ckHash, dmgOf = u => (u && u.abilities || []).filter(a => ((D.boxes['a|' + ck(a.name + '\n' + a.text)] || {}).d || []).some(b => (b.df || []).some(f => f[0] === 'dmgMinus'))).map(a => a.name);
    ok(r.ok && sc && !sc.abilities.some(a => a.name === 'Praesidium Shield') && !dmgOf(sc).length && JSON.stringify(sc.gear) === JSON.stringify([['Guardian Spear']]),
      'made up: the Guardian Spear Shield-Captain has no Praesidium Shield and no −1 Damage: ' + JSON.stringify(r.ok ? sc && [sc.gear, sc.abilities.map(a => a.name), dmgOf(sc)] : r.errors));
    report.push('accepted (made up): Solar Watch, the Shield-Captain with a Guardian Spear → ' + (r.ok && sc ? 'abilities ' + sc.abilities.map(a => a.name).join(', ') + '; −1 Damage from: ' + (dmgOf(sc).join(', ') || 'none') : r.errors.join('; ')));
    const jp = clone(M('custodes-solar-watch.json')), cp = jp.roster.forces[0].selections.find(x => x.name === 'Shield-Captain');
    cp.selections = cp.selections.map(c => c.name !== 'Guardian Spear' ? c : { id:'pbps', name:'Paragon Blade & Praesidium Shield', entryId:'madeup::Paragon Blade & Praesidium Shield', type:'upgrade', number:1,
      profiles:[{ id:'pbps-m', name:'Eternity-pattern Paragon Blade', typeName:'Melee Weapons', characteristics:[['Range', 'Melee'], ['A', '6'], ['WS', '2+'], ['S', '10'], ['AP', '-3'], ['D', '3'], ['Keywords', 'Precision']].map(([name, t]) => ({ name, $text:t })) }],
      costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:25 }], selections:[] });
    jp.roster.costs[0].value += 25;
    const rp = mk(jp), scp = rp.ok && rp.army.units.find(u => u.id === 'shield-captain');
    ok(rp.ok && rp.army.pointsUsed === gwTotal(rp, 1870) && scp && scp.pts === 245 && JSON.stringify(scp.gear) === JSON.stringify([['Eternity-pattern Paragon Blade']]) && scp.abilities.some(a => a.name === 'Praesidium Shield') && JSON.stringify(dmgOf(scp)) === JSON.stringify(['Praesidium Shield']),
      'made up: the Paragon Blade & Praesidium Shield Shield-Captain has the Praesidium Shield and its −1 Damage: ' + JSON.stringify(rp.ok ? scp && [rp.army.pointsUsed, scp.pts, scp.gear, scp.abilities.map(a => a.name), dmgOf(scp)] : rp.errors));
    report.push('accepted (made up): Solar Watch, the Shield-Captain with Paragon Blade & Praesidium Shield → ' + (rp.ok && scp ? scp.pts + ' pts, abilities ' + scp.abilities.map(a => a.name).join(', ') + '; −1 Damage from: ' + (dmgOf(scp).join(', ') || 'none') : rp.errors.join('; ')));
  }
  // the owner's friend's export of 7 Dec 2026 (Solar Dreads, byte for byte as the owner sent it): the list that was refused while Solar
  // Watch was not read. Solar Watch + Lions of the Emperor + Might of the Moritoi, Take and Hold, 2000 pts at GW's costs of 7 Dec (2055 at
  // GW's points of 9 Dec 2026: Trajann's unit 550, Galatus 230 (+30), Telemon 290 + Augury Uplink 40; over its limit): Trajann Valoris
  // (Warlord, 265) leading Allarus Custodians ×3 (270), Allarus Custodians ×3 (270), Prosecutors ×4 (45), 2 Witchseekers ×5 (60 each),
  // a Caladius Annihilator (250), Contemptor-Galatus Dreadnoughts 220 + Memento Moritoi 30 and 220, a Telemon (280) + Augury Uplink 30.
  // The Allarus loadout point (GW: "Every model is equipped with: 1 Balistus Grenade Launcher; 1 Guardian Spear." "All models in this unit
  // can each have their Guardian Spear replaced with 1 Castellan Axe." "1 model can be equipped with 1 Vexilla."): Trajann's squad with
  // Castellan Axes, the other with Guardian Spears, each with the Vexilla (+1 OC) and no other wargear ability. Memento Moritoi ("This
  // model’s melee attacks have +1 A, S and D."): the Warblade's melee 9/11/4 from GW's 8/10/3, marked; Augury Uplink (Feel No Pain 5+) on
  // the Telemon
  if(fs.existsSync(path.join(MD, 'friend-solar-dreads-7dec.json'))){
    const r = mk(M('friend-solar-dreads-7dec.json')), U = id => r.ok && r.army.units.find(u => u.id === id), names = u => (u && u.abilities || []).map(a => a.name);
    const tr = U('trajann-valoris-allarus-custodians'), al = U('allarus-custodians'), g1 = U('contemptor-galatus-dreadnought'), g2 = U('contemptor-galatus-dreadnought-2'), te = U('telemon-heavy-dreadnought'), ws = U('witchseeker-squad');
    const mw = u => ((u && u.melee) || []).map(w => w.name + ' ' + [w.A, w.S, w.AP, w.D].join('/') + (w.from ? ' ' + JSON.stringify(w.from) : ''));
    ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['solar-watch', 'lions-of-the-emperor', 'might-of-the-moritoi']) && r.army.disposition === 'Take and Hold' && r.army.pointsUsed === 2055 && (r.army.illegal || []).some(x => x.kind === 'points')
      && r.army.units.reduce((t, u) => t + u.pts * (u.copies || 1), 0) === 2055 && tr && tr.pts === 550 && al && al.pts === 270 && ws && ws.copies === 2 && ws.pts === 60
      && JSON.stringify(tr.gear) === JSON.stringify([['Eagle’s Scream', 'Watcher’s Axe'], ['Balistus grenade launcher', 'Castellan axe'], ['Balistus grenade launcher', 'Castellan axe']])
      && JSON.stringify(al.gear) === JSON.stringify([['Balistus grenade launcher', 'Guardian Spear'], ['Balistus grenade launcher', 'Guardian Spear']])
      && JSON.stringify(names(al)) === JSON.stringify(['Slayer of Tyrants', 'Vexilla']) && names(tr).includes('Vexilla')
      && g1 && g1.upgrade === 'Memento Moritoi' && g1.pts === 260 && JSON.stringify(mw(g1)) === JSON.stringify(['Warblade 9/11/-2/4 {"A":"Memento Moritoi","S":"Memento Moritoi","D":"Memento Moritoi"}'])
      && g2 && g2.pts === 230 && JSON.stringify(mw(g2)) === JSON.stringify(['Warblade 8/10/-2/3']) && te && te.upgrade === 'Augury Uplink' && te.pts === 330 && names(te).includes('Augury Uplink'),
      'the friend’s Solar Dreads export of 7 Dec 2026 builds (2055 pts at GW’s points of 9 Dec 2026, over its limit and marked so, Allarus with Castellan Axes and with Guardian Spears, Memento Moritoi and Augury Uplink): ' + JSON.stringify(r.ok ? [r.army.pointsUsed, r.army.units.map(u => u.id + ' ' + u.pts + (u.copies ? '×' + u.copies : '')), tr && tr.gear, al && al.gear, names(al), mw(g1), mw(g2), names(te)] : r.errors));
    report.push('accepted (the friend’s export of 7 Dec 2026): Solar Dreads → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
  }
  // the same in another faction: the Dark Angels Captain (GW: "This model’s Master-crafted Bolter can be replaced with 1 Relic Shield (this
  // model’s Master-crafted Power Weapon cannot be replaced)."; Relic Shield: "This model has +1 W."), with GW's default loadout: no Relic
  // Shield; with the Relic Shield choice as the catalogue names it: the ability. And the Thunderhawk Gunship, whose page equips it with
  // a Hellstrike Missile Battery and no cluster bombs yet prints "This model’s Thunderhawk cluster bombs can be replaced with 1
  // hellstrike missile battery." and the Thunderhawk Cluster Bombs ability: the export cannot say whether it has them, so it is refused,
  // the ability named (never guessed). Made up from the catalogue's export-shaped roster (verify/out/catalog/dark-angels.roster.json)
  if(fs.existsSync(path.join(MD, 'dark-angels-captain.json'))){
    const j = M('dark-angels-captain.json'), r = mk(j);
    const want = ['unit Thunderhawk Gunship not imported: its export does not say whether Thunderhawk Gunship has its Thunderhawk cluster bombs, the wargear of its Thunderhawk Cluster Bombs ability (GW’s datasheet Thunderhawk Gunship: “This model’s Thunderhawk cluster bombs can be replaced with 1 hellstrike missile battery.”)'];
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: a Thunderhawk Gunship refused, its Thunderhawk Cluster Bombs named: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('negative (made up): Dark Angels with a Thunderhawk Gunship → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    const noTh = () => { const x = clone(j); x.roster.forces[0].selections = x.roster.forces[0].selections.filter(s => s.name !== 'Thunderhawk Gunship'); x.roster.costs[0].value -= 850; return x; };
    const r1 = mk(noTh()), c1 = r1.ok && r1.army.units.find(u => u.id === 'captain');
    ok(r1.ok && c1 && JSON.stringify(c1.gear) === JSON.stringify([['Heavy Bolt Pistol', 'Master-crafted Bolter', 'Master-crafted Power Weapon']]) && !c1.abilities.some(a => a.name === 'Relic Shield'),
      'made up: a Dark Angels Captain with GW’s default loadout has no Relic Shield: ' + JSON.stringify(r1.ok ? c1 && [c1.gear, c1.abilities.map(a => a.name)] : r1.errors));
    report.push('accepted (made up): a Dark Angels Captain with GW’s default loadout → abilities ' + (r1.ok && c1 ? c1.abilities.map(a => a.name).join(', ') : r1.errors.join('; ')));
    const j2 = noTh(), c2s = j2.roster.forces[0].selections.find(s => s.name === 'Captain');
    c2s.selections = c2s.selections.map(s => s.name === 'Master-crafted Bolter' ? { id:'relic', name:'Relic Shield (this model’s Master-crafted Power Weapon cannot be replaced)', entryId:'madeup::Relic Shield', type:'upgrade', number:1, profiles:[], selections:[] } : s);
    const r2 = mk(j2), c2 = r2.ok && r2.army.units.find(u => u.id === 'captain');
    ok(r2.ok && c2 && c2.abilities.some(a => a.name === 'Relic Shield' && a.sumSt === '+1 W'), 'made up: a Dark Angels Captain with the Relic Shield has it: ' + JSON.stringify(r2.ok ? c2 && c2.abilities.map(a => a.name) : r2.errors));
    report.push('accepted (made up): a Dark Angels Captain with the Relic Shield → abilities ' + (r2.ok && c2 ? c2.abilities.map(a => a.name).join(', ') : r2.errors.join('; ')));
  }
  // the other Adeptus Custodes detachments read without a list (7 Dec 2026): the Solar Watch export in each, under the name New Recruit
  // gives it (Shadow Keepers, GW's Shadowkeepers), Sally Forth and Auric Eagle out (1800 pts), the Shield-Captain with an enhancement of
  // the detachment its words allow ("ADEPTUS CUSTODES model only."): each builds, the enhancement on the Shield-Captain at GW's points
  if(fs.existsSync(path.join(MD, 'custodes-solar-watch.json'))){
    const CASES = [
      ['auric-champions', 'Auric Champions', 'Purge the Foe', 'Shroud of the Hidden Blade', 20],
      ['aquilan-shield', 'Aquilan Shield', 'Take and Hold', 'Pareldor’s Caducatrix', 30],
      ['emissaries-imperatus', 'Emissaries Imperatus', 'Priority Assets', 'Edge of the Blade', 15],
      ['shadowkeepers', 'Shadow Keepers', 'Purge the Foe', 'Genalchemic Warding', 30],
      ['null-maiden-vigil', 'Null Maiden Vigil', 'Disruption', null, 0]
    ];
    for(const [dk, name, disp, en, pts] of CASES){
      const j = clone(M('custodes-solar-watch.json')), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name, id:'madeup-' + dk, entryId:'madeup::' + name });
      Object.assign(top('Force Disposition').selections[0], { name:disp, entryId:'madeup::' + disp });
      const sc = top('Shield-Captain'), cg = top('Custodian Guard Sodality'), e0 = sc.selections.find(c => c.name === 'Sally Forth');
      sc.selections = sc.selections.filter(c => c !== e0); cg.selections = cg.selections.filter(c => c.name !== 'Auric Eagle');
      if(en) sc.selections.push(Object.assign(clone(e0), { id:'madeup-e-' + dk, name:en, entryId:'madeup::' + en, costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:pts }, { name:'Enhancements', typeId:'f759-1bc4-cb3a-f0d2', value:1 }] }));
      j.roster.costs[0].value = 1800 + pts;
      const r = mk(j), u = r.ok && r.army.units.find(x => x.id === 'shield-captain');
      ok(D.factions['adeptus-custodes'].detachments[dk].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify([dk]) && r.army.pointsUsed === gwTotal(r, 1800 + pts)
        && u && (en ? u.enhancement === en && u.pts === 180 + pts : !u.enhancement && u.pts === 180),
        'made up: Adeptus Custodes in ' + name + (en ? ' (' + en + ' on a Shield-Captain)' : '') + ' builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, u && [u.enhancement, u.pts]] : r.errors));
      report.push('accepted (made up): Adeptus Custodes, ' + name + (en ? ', a Shield-Captain with ' + en : '') + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    }
  }
  // an enhancement that gives a weapon (the coordinator's decision of 8 Dec 2026): Emissaries Imperatus's Auriferous Orb ("This model has
  // the following weapon: Auriferous Orb: 12" A3 BS2+ S1 AP0 D1 [ANTI-non-MONSTER/VEHICLE 2+, BLINDING LIGHT, DEVASTATING WOUNDS]", 20 pts)
  // and Guardians of the Throne's Emperor's Light (a melee weapon, 15 pts) on the Solar Watch export's Shield-Captain. The export not
  // printing the weapon: built, GW's profile from the enhancement's words, the row marked gwEnh (the enhancement) and on the captain's
  // models line; printing it: its row, as before, not marked; the enhancement's weapon line unreadable (a test copy of data.js): refused,
  // the weapon named, never left out in silence
  if(fs.existsSync(path.join(MD, 'custodes-solar-watch.json'))){
    const ORB = ['12"', '3', '2+', '1', '0', '1', 'Anti-non-Monster/Vehicle 2+, Blinding Light, Devastating Wounds'];
    const orbJ = (dk, name, disp, en, pts, prof) => { const j = clone(M('custodes-solar-watch.json')), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name, id:'madeup-' + dk, entryId:'madeup::' + name });
      Object.assign(top('Force Disposition').selections[0], { name:disp, entryId:'madeup::' + disp });
      const sc = top('Shield-Captain'), cg = top('Custodian Guard Sodality'), e0 = sc.selections.find(c => c.name === 'Sally Forth');
      sc.selections = sc.selections.filter(c => c !== e0); cg.selections = cg.selections.filter(c => c.name !== 'Auric Eagle');
      const e = Object.assign(clone(e0), { id:'madeup-e-' + dk, name:en, entryId:'madeup::' + en, costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:pts }, { name:'Enhancements', typeId:'f759-1bc4-cb3a-f0d2', value:1 }] });
      if(prof) e.profiles = (e.profiles || []).concat({ characteristics:['Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'].map((n, k) => ({ $text:prof[k], name:n })), id:'madeup-p-' + dk, name:en, typeName:'Ranged Weapons' });
      sc.selections.push(e); j.roster.costs[0].value = 1800 + pts; return j; };
    const capOf = r => r.ok && r.army.units.find(x => x.id === 'shield-captain');
    { const r = mk(orbJ('emissaries-imperatus', 'Emissaries Imperatus', 'Priority Assets', 'Auriferous Orb', 20)), u = capOf(r), w = u && (u.ranged || []).find(x => x.name === 'Auriferous Orb');
      ok(r.ok && u && u.enhancement === 'Auriferous Orb' && !!w && w.gwEnh === 'Auriferous Orb' && w.range === '12"' && w.A === '3' && w.BS === '2+' && w.S === '1' && w.AP === '0' && w.D === '1'
        && JSON.stringify(w.kw) === JSON.stringify(['ANTI-NON-MONSTER/VEHICLE 2+', 'BLINDING LIGHT', 'DEVASTATING WOUNDS']) && (u.gear || []).some(g => g.includes('Auriferous Orb')),
        'made up: the Auriferous Orb not printed in the export: built, GW’s profile from the enhancement, marked gwEnh: ' + JSON.stringify(r.ok ? u && [u.ranged, u.gear] : r.errors));
      report.push('accepted (made up): Emissaries Imperatus, the Auriferous Orb on a Shield-Captain, its weapon not in the export → ' + (r.ok && w ? 'Auriferous Orb ' + [w.range, 'A' + w.A, 'BS' + w.BS, 'S' + w.S, 'AP' + w.AP, 'D' + w.D].join(' ') + ' [' + w.kw.join(', ') + '], gwEnh ' + w.gwEnh : r.ok ? 'NO ORB ROW' : r.errors.join('; '))); }
    { const r = mk(orbJ('emissaries-imperatus', 'Emissaries Imperatus', 'Priority Assets', 'Auriferous Orb', 20, ORB)), u = capOf(r), w = u && (u.ranged || []).find(x => x.name === 'Auriferous Orb');
      ok(r.ok && !!w && !w.gwEnh && w.A === '3' && w.BS === '2+', 'made up: the Auriferous Orb printed in the export: its row, not marked gwEnh: ' + JSON.stringify(r.ok ? u && u.ranged : r.errors));
      report.push('accepted (made up): the Auriferous Orb printed in the export → its row' + (w && !w.gwEnh ? ', not marked' : ' MARKED')); }
    { const r = mk(orbJ('guardians-of-the-throne', 'Guardians of the Throne', 'Priority Assets', 'Emperor’s Light', 15)), u = capOf(r), w = u && (u.melee || []).find(x => x.name === 'Emperor’s Light');
      ok(r.ok && !!w && w.gwEnh === 'Emperor’s Light' && w.A === '3' && w.WS === '2+' && w.S === '5' && w.AP === '-2' && w.D === '2' && JSON.stringify(w.kw) === JSON.stringify(['EXTRA ATTACKS']),
        'made up: Emperor’s Light not printed in the export: built, GW’s profile from the enhancement, marked gwEnh: ' + JSON.stringify(r.ok ? u && u.melee : r.errors));
      report.push('accepted (made up): Guardians of the Throne, Emperor’s Light on a Shield-Captain, its weapon not in the export → ' + (r.ok && w ? 'Emperor’s Light A' + w.A + ' WS' + w.WS + ' S' + w.S + ' AP' + w.AP + ' D' + w.D + ', gwEnh ' + w.gwEnh : r.ok ? 'NO ROW' : r.errors.join('; '))); }
    { const AC = D.factions['adeptus-custodes'], EI = AC.detachments['emissaries-imperatus'];
      const EI2 = Object.assign({}, EI, { enhancements:EI.enhancements.map(x => x.name === 'Auriferous Orb' ? Object.assign({}, x, { text:x.text.replace('Auriferous Orb: 12" A3 BS2+', 'Auriferous Orb: 12" A3 BS 2+') }) : x) });
      const D2 = Object.assign({}, D, { factions:Object.assign({}, D.factions, { 'adeptus-custodes':Object.assign({}, AC, { detachments:Object.assign({}, AC.detachments, { 'emissaries-imperatus':EI2 }) }) }) });
      const r = I.make(I.slim(orbJ('emissaries-imperatus', 'Emissaries Imperatus', 'Priority Assets', 'Auriferous Orb', 20)), D2, { id:'local-test', date:DATE });
      const want = 'unit Shield-Captain not imported: its export does not print the Auriferous Orb, the weapon of its enhancement Auriferous Orb, and the app cannot read GW’s profile from its words (“Auriferous Orb: 12" A3 BS 2+ S1 AP0 D1 [ANTI-non-MONSTER/VEHICLE 2+, BLINDING LIGHT, DEVASTATING WOUNDS]”)';
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify([want]), 'made up: the Auriferous Orb not printed, its words unreadable (a test copy): refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative (made up): the Auriferous Orb not printed and its profile unreadable (a test copy of data.js) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
  }
  // Guardians of the Throne (verify/sources/import-madeup/custodes-guardians-of-the-throne.json): the Shield-Captain with Eagle's Eye (GW:
  // "This model has +1 W." and, once per battle, "3+ InSv", 30 pts), its profile GW's datasheet's (W 8, InSv 4+). The +1 W is counted (the
  // owner's coordinator's decision of 8 Dec 2026, verify/sources/counted-marks.json, BUILD_INDEX counted and marks): built with W 9 marked
  // Eagle's Eye, as the Impulsor's Shield Dome's InSv; the same export printing W 9: built, W 9 marked Eagle's Eye (explained, not
  // refused); printing W 10: refused, GW's 8 with Eagle's Eye named; printing InSv 3+ (the once-per-battle InSv, not counted): refused, the
  // unit named, never guessed
  if(fs.existsSync(path.join(MD, 'custodes-guardians-of-the-throne.json'))){
    const scOf = r => r.ok && r.army.units.find(u => u.id === 'shield-captain'), w9 = st => !!st && st.W === '9' && st.InSv === '4+' && JSON.stringify(st.from) === JSON.stringify({ W:'Eagle’s Eye' });
    const r = mk(M('custodes-guardians-of-the-throne.json')), sc = scOf(r), st = sc && sc.stats[0];
    ok(D.factions['adeptus-custodes'].detachments['guardians-of-the-throne'].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['guardians-of-the-throne']) && r.army.pointsUsed === gwTotal(r, 1830)
      && sc && sc.enhancement === 'Eagle’s Eye' && sc.pts === 210 && D.datasheets['adeptus-custodes/shield-captain'].stats[0].W === '8' && w9(st),
      'made up: Guardians of the Throne, Eagle’s Eye on a Shield-Captain at GW’s W 8, builds with W 9 marked Eagle’s Eye: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, sc && [sc.enhancement, sc.pts, st]] : r.errors));
    report.push('accepted (made up): Adeptus Custodes, Guardians of the Throne, a Shield-Captain with Eagle’s Eye (W 8 in the export) → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts, the Shield-Captain W ' + (st && st.W) + ' (' + JSON.stringify(st && st.from) + ')' : r.errors.join('; ')));
    const withV = (f, v) => { const j = M('custodes-guardians-of-the-throne.json'), sc0 = j.roster.forces[0].selections.find(x => x.name === 'Shield-Captain');
      sc0.profiles.find(p => p.typeName === 'Unit').characteristics.find(c => c.name === f).$text = v; return mk(j); };
    { const r2 = withV('W', '9'), st2 = scOf(r2) && scOf(r2).stats[0];
      ok(r2.ok && w9(st2), 'made up: Eagle’s Eye with the Shield-Captain’s W 9 in the export: built, W 9 marked Eagle’s Eye: ' + JSON.stringify(r2.ok ? st2 : r2.errors));
      report.push('accepted (made up): Eagle’s Eye, the Shield-Captain’s W 9 in the export → ' + (r2.ok ? 'W ' + st2.W + ' (' + JSON.stringify(st2.from) + ')' : r2.errors.join('; '))); }
    for(const [f, v, want] of [['W', '10', 'unit Shield-Captain: Shield-Captain W is 10 in the export; GW’s 8 with Eagle’s Eye is 9: not imported'], ['InSv', '3+', 'unit Shield-Captain: Shield-Captain InSv is changed by a rule the app cannot name: not imported']]){
      const r2 = withV(f, v);
      ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify([want]), 'made up: Eagle’s Eye with the Shield-Captain’s ' + f + ' ' + v + ' in the export refused, named: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
      report.push('negative (made up): Eagle’s Eye, the Shield-Captain’s ' + f + ' ' + v + ' in the export → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
    }
  }
  // the Tyranids and Chaos Daemons detachments read without a list (9 Dec 2026), as the Adeptus Custodes ones: a made-up export per
  // faction in one of them (verify/sources/import-madeup), and that export in each other one read the same way, its enhancement out and
  // one of the detachment's its words allow on a unit of the list (New Recruit's Upgrade on the unit), each built at GW's points.
  // detCase(fixture, the fixture's enhancement taken out, detachment key, name, Force Disposition, [unit name, nth, enhancement, pts],
  // { drop:[units taken out, by name], warlord:the unit that becomes the Warlord })
  const detCase = (file, out, dk, name, disp, put, more) => { const j = clone(M(file)), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n), det = D.factions[dk.split('/')[0]].detachments[dk.split('/')[1]];
    const tot = x => (x.costs || []).filter(c => c.name === 'pts').reduce((t, c) => t + c.value, 0) + (x.selections || []).reduce((t, c) => t + tot(c), 0);
    if(more && more.warlord){ const wl = s.map(x => (x.selections || []).find(c => c.name === 'Warlord') && x).find(Boolean), w = wl.selections.find(c => c.name === 'Warlord');
      wl.selections = wl.selections.filter(c => c !== w); top(more.warlord).selections.push(w); }
    for(const n of (more && more.drop) || []){ const x = top(n); j.roster.costs[0].value -= tot(x); s.splice(s.indexOf(x), 1); }
    Object.assign(top('Detachment').selections[0], { name, id:'madeup-' + dk.split('/')[1], entryId:'madeup::' + name, costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:det.dp }] });
    Object.assign(top('Force Disposition').selections[0], { name:disp, id:'madeup-' + disp.toLowerCase().replace(/ /g, '-'), entryId:'madeup::' + disp });
    let less = 0; for(const x of s) if(x.selections){ const e = x.selections.find(c => c.name === out); if(e){ less = e.costs.find(c => c.name === 'pts').value; x.selections = x.selections.filter(c => c !== e); } }
    if(put){ const [un, nth, en, pts] = put, u = s.filter(x => x.name === un)[nth - 1];
      u.selections.push({ profiles:[], costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:pts }, { name:'Enhancements', typeId:'f759-1bc4-cb3a-f0d2', value:1 }], id:'madeup-e-' + dk.split('/')[1], name:en, entryId:'madeup::' + en, number:1, type:'upgrade', from:'group', group:'Enhancements' }); }
    j.roster.costs[0].value += (put ? put[3] : 0) - less; const r = mk(j); return { r, want:gwTotal(r, j.roster.costs[0].value) }; };   // (want: the export's total at GW's points)
  const detOk = (fk, dk, name, r, want, put) => { const u = put && r.ok && r.army.units.find(x => x.enhancement === put[2] || x.upgrade === put[2]);
    ok(D.factions[fk].detachments[dk].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify([dk]) && r.army.pointsUsed === want
      && (!put || (u && u.abilities.some(a => a.name === put[2] && /^(Enhancement|Upgrade)$/.test(a.tag)))),
      'made up: ' + D.factions[fk].name + ' in ' + name + (put ? ' (' + put[2] + ' on ' + put[0] + ')' : '') + ' builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, u && [u.id, u.enhancement || u.upgrade, u.pts]] : r.errors));
    report.push('accepted (made up): ' + D.factions[fk].name + ', ' + name + (put ? ', ' + put[0] + ' with ' + put[2] : '') + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); };
  // Tyranids: the owner's Basic Bitch export (Invasion Fleet) in Synaptic Nexus (tyranids-synaptic-nexus.json: Disruption, Von Ryan's
  // Leapers out, the Hive Tyrant with Synaptic Control, GW: "TYRANIDS SYNAPSE model only.", 20 pts: 1965 pts, the Hive Tyrant and its
  // Tyrant Guard 195 + 20 + 170)
  if(fs.existsSync(path.join(MD, 'tyranids-synaptic-nexus.json'))){
    const TY = 'tyranids-synaptic-nexus.json';
    { const r = mk(M(TY)), u = r.ok && r.army.units.find(x => x.enhancement === 'Synaptic Control');
      ok(D.factions.tyranids.detachments['synaptic-nexus'].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['synaptic-nexus']) && r.army.disposition === 'Disruption' && r.army.pointsUsed === 1965
        && u && u.id === 'hive-tyrant-tyrant-guard' && u.pts === 385 && u.abilities.some(a => a.name === 'Synaptic Control' && a.tag === 'Enhancement'),
        'made up: Tyranids in Synaptic Nexus (Synaptic Control on a Hive Tyrant) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.disposition, r.army.pointsUsed, u && [u.id, u.pts]] : r.errors));
      report.push('accepted (made up): Tyranids, Synaptic Nexus, a Hive Tyrant with Synaptic Control → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
    const CASES = [
      ['unending-swarm', 'Unending Swarm', 'Take and Hold', ['Hive Tyrant', 1, 'Piercing Talons', 25]],
      ['vanguard-onslaught', 'Vanguard Onslaught', 'Reconnaissance', ['Hive Tyrant', 1, 'Neuronode', 20]],
      ['warrior-bioform-onslaught', 'Warrior Bioform Onslaught', 'Take and Hold', ['Tyranid Prime with Lash Whip', 1, 'Elevated Might', 30]],
      ['subterranean-assault', 'Subterranean Assault', 'Reconnaissance', ['Hive Tyrant', 1, 'Synaptic Strategy', 15]],
      ['ambush-predators', 'Ambush Predators', 'Disruption', ['Neurolictor', 1, 'Encircling Horrors', 20]]
    ];
    for(const [dk, name, disp, put] of CASES){ const { r, want } = detCase(TY, 'Synaptic Control', 'tyranids/' + dk, name, disp, put); detOk('tyranids', dk, name, r, want, put); }
    // (Warrior Bioform Onslaught's Leader-beasts gives TYRANID WARRIORS units BATTLELINE, which doubles their unit limit (Core Rules 25.03):
    // tyranids-warrior-bioform-warriors.json, the Synaptic Nexus fixture in Warrior Bioform Onslaught with four Tyranid Warriors with Melee
    // Bio-weapons units (the catalogue's GW datasheet, three models each) for its Tyrannofex and Maleceptor, builds; the same export in
    // Synaptic Nexus, where they are no BATTLELINE, is refused at Strike Force's 3)
    if(fs.existsSync(path.join(MD, 'tyranids-warrior-bioform-warriors.json'))){
      const r = mk(M('tyranids-warrior-bioform-warriors.json'));
      ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['warrior-bioform-onslaught']) && r.army.pointsUsed === 1885 && (r.army.units.find(u => u.id === 'tyranid-warriors-with-melee-bio-weapons') || {}).copies === 4,
        'made up: four Tyranid Warriors with Melee Bio-weapons units in Warrior Bioform Onslaught (BATTLELINE by Leader-beasts) build: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, r.army.units.map(u => u.id + '×' + (u.copies || 1))] : r.errors));
      report.push('accepted (made up): Warrior Bioform Onslaught, four Tyranid Warriors with Melee Bio-weapons units → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
      const j = M('tyranids-warrior-bioform-warriors.json'), top = n => j.roster.forces[0].selections.find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name:'Synaptic Nexus', id:'madeup-synaptic-nexus', entryId:'madeup::Synaptic Nexus', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:2 }] });
      Object.assign(top('Force Disposition').selections[0], { name:'Disruption', id:'madeup-disruption', entryId:'madeup::Disruption' });
      const r2 = mk(j), want = ['4× Tyranid Warriors with Melee Bio-Weapons not imported: Strike Force’s unit limit for Tyranid Warriors with Melee Bio-Weapons is 3 (Core Rules 25.03)'];
      ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(want), 'made up: the same four Tyranid Warriors units in Synaptic Nexus refused at the unit limit: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
      report.push('negative (made up): Synaptic Nexus, four Tyranid Warriors with Melee Bio-weapons units → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
    }
    // (Warrior Bioform Onslaught's Leader-beasts: "TYRANID WARRIORS/TYRANID PRIME WITH LASH WHIP/WINGED TYRANID PRIME models from your
    // army have 5+ InSv.", counted by the owner's coordinator's decision of 9 Dec 2026 (verify/sources/counted-marks.json rules, BUILD_INDEX
    // counted): the Tyranid Prime's InSv is 5+, marked Leader-beasts, whether the export prints GW's none or 5+; another value is refused,
    // GW's value with Leader-beasts named)
    for(const [v, want] of [[null, null], ['5+', null], ['4+', ['unit Tyranid Prime with Lash Whip + Hormagaunts: Tyranid Prime with Lash Whip InSv is 4+ in the export; GW’s – with Leader-beasts is 5+: not imported']]]){
      const j = clone(M(TY)), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name:'Warrior Bioform Onslaught', id:'madeup-warrior-bioform-onslaught', entryId:'madeup::Warrior Bioform Onslaught', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:1 }] });
      Object.assign(top('Force Disposition').selections[0], { name:'Take and Hold', id:'madeup-take-and-hold', entryId:'madeup::Take and Hold' });
      for(const x of s) if(x.selections) x.selections = x.selections.filter(c => c.name !== 'Synaptic Control'); j.roster.costs[0].value -= 20;
      if(v) top('Tyranid Prime with Lash Whip').profiles.find(p => p.typeName === 'Unit').characteristics.find(c => c.name === 'InSv').$text = v;
      const r = mk(j), pr = r.ok && D.resolve(r.army).units.find(u => /^tyranid-prime-with-lash-whip/.test(u.id)), st = pr && pr.stats.find(x => x.name === 'Tyranid Prime with Lash Whip');
      if(want){ ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: Warrior Bioform Onslaught with the Prime’s InSv ' + v + ' in the export: refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
        report.push('negative (made up): Warrior Bioform Onslaught, the Tyranid Prime’s InSv ' + v + ' in the export → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
      else { ok(r.ok && st && st.InSv === '5+' && JSON.stringify(st.from) === JSON.stringify({ InSv:'Leader-beasts' }), 'made up: Warrior Bioform Onslaught with the Prime’s InSv ' + (v || 'not printed') + ' in the export: built, InSv 5+ marked Leader-beasts: ' + JSON.stringify(r.ok ? st : r.errors));
        report.push('accepted (made up): Warrior Bioform Onslaught, the Tyranid Prime’s InSv ' + (v || 'not printed') + ' in the export → ' + (r.ok && st ? 'InSv ' + st.InSv + ' (' + JSON.stringify(st.from) + ')' : r.ok ? 'NO ROW' : r.errors.join('; '))); }
    }
  }
  // Chaos Daemons: the owner's Tzeeeeentch export (Cavalcade of Chaos and Scintillating Legion) in Daemonic Incursion
  // (chaos-daemons-daemonic-incursion.json: Disruption, its enhancements out and the Daemon Prince of Chaos with wings, whose printed
  // profile carries Neverblade's, out; the first Lord of Change with The Everstave, GW: "TZEENTCH LEGIONES DAEMONICA model only.", 25 pts:
  // 1745 pts in the export, the Lord of Change 320 + 25; at GW's points of 9 Dec 2026 1695, the Lord of Change 310 + 25)
  if(fs.existsSync(path.join(MD, 'chaos-daemons-daemonic-incursion.json'))){
    const CD = 'chaos-daemons-daemonic-incursion.json';
    { const r = mk(M(CD)), u = r.ok && r.army.units.find(x => x.enhancement === 'The Everstave');
      ok(D.factions['chaos-daemons'].detachments['daemonic-incursion'].aiStatus === undefined && r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['daemonic-incursion']) && r.army.disposition === 'Disruption' && r.army.pointsUsed === gwTotal(r, 1745)
        && u && u.id === 'lord-of-change-the-everstave' && u.pts === 335 && u.abilities.some(a => a.name === 'The Everstave' && a.tag === 'Enhancement'),
        'made up: Chaos Daemons in Daemonic Incursion (The Everstave on a Lord of Change) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.disposition, r.army.pointsUsed, u && [u.id, u.pts]] : r.errors));
      report.push('accepted (made up): Chaos Daemons, Daemonic Incursion, a Lord of Change with The Everstave → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
    const CASES = [
      ['legion-of-excess', 'Legion of Excess', 'Priority Assets', null],
      ['plague-legion', 'Plague Legion', 'Take and Hold', null],
      // (Shadow Legion: its EPIC HERO units out, which Thralls of the First Prince forbids (section 7), the Warlord on the Lord of Change;
      // Leaping Shadows, "SHADOW LEGION model only.", the keyword Thralls of the First Prince gives LEGIONES DAEMONICA units)
      ['shadow-legion', 'Shadow Legion', 'Purge the Foe', ['Lord of Change', 1, 'Leaping Shadows', 25], { warlord:'Lord of Change', drop:['Kairos Fateweaver', 'The Blue Scribes', 'The Changeling'] }],
      // (Lords of the Warp: Swollen with Power, an Upgrade, "LEGIONES DAEMONICA CHARACTER model only (excluding MONSTER units). This model
      // has +2 W.", on the Fluxmaster, its W GW's in the export: the +2 W is not counted, so an export printing it is refused, never guessed)
      ['lords-of-the-warp', 'Lords of the Warp', 'Take and Hold', ['Fluxmaster', 1, 'Swollen with Power', 10]]
    ];
    for(const [dk, name, disp, put, more] of CASES){ const { r, want } = detCase(CD, 'The Everstave', 'chaos-daemons/' + dk, name, disp, put, more); detOk('chaos-daemons', dk, name, r, want, put); }
    // (Swollen with Power's "This model has +2 W.", counted by the owner's coordinator's decision of 9 Dec 2026 (counted-marks.json, as Eagle's
    // Eye's +1 W): the Fluxmaster's W 6 (GW's 4 + 2) whether the export prints 4 or 6, marked Swollen with Power; W 7 refused, named)
    for(const [v, want] of [['4', null], ['6', null], ['7', ['unit Fluxmaster + Pink Horrors: Fluxmaster W is 7 in the export; GW’s 4 with Swollen with Power is 6: not imported']]]){
      const j = clone(M(CD)), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name:'Lords of the Warp', id:'madeup-lords-of-the-warp', entryId:'madeup::Lords of the Warp', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:1 }] });
      Object.assign(top('Force Disposition').selections[0], { name:'Take and Hold', id:'madeup-take-and-hold', entryId:'madeup::Take and Hold' });
      for(const x of s) if(x.selections) x.selections = x.selections.filter(c => c.name !== 'The Everstave');
      const f = top('Fluxmaster'); f.selections.push({ profiles:[], costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:10 }, { name:'Enhancements', typeId:'f759-1bc4-cb3a-f0d2', value:1 }], id:'madeup-e-swollen', name:'Swollen with Power', entryId:'madeup::Swollen with Power', number:1, type:'upgrade', from:'group', group:'Enhancements' });
      f.profiles.find(p => p.typeName === 'Unit').characteristics.find(c => c.name === 'W').$text = v; j.roster.costs[0].value = 1730;
      const r = mk(j), fu = r.ok && D.resolve(r.army).units.find(u => /^fluxmaster/.test(u.id)), st = fu && fu.stats.find(x => x.name === 'Fluxmaster');
      if(want){ ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: Lords of the Warp, Swollen with Power with the Fluxmaster’s W ' + v + ' in the export: refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
        report.push('negative (made up): Lords of the Warp, Swollen with Power, the Fluxmaster’s W ' + v + ' in the export → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
      else { ok(r.ok && st && st.W === '6' && JSON.stringify(st.from) === JSON.stringify({ W:'Swollen with Power' }), 'made up: Lords of the Warp, Swollen with Power with the Fluxmaster’s W ' + v + ' in the export: built, W 6 marked: ' + JSON.stringify(r.ok ? st : r.errors));
        report.push('accepted (made up): Lords of the Warp, Swollen with Power, the Fluxmaster’s W ' + v + ' in the export → ' + (r.ok && st ? 'W ' + st.W + ' (' + JSON.stringify(st.from) + ')' : r.ok ? 'NO ROW' : r.errors.join('; '))); }
    }
  }
  // a datasheet's own Warlord limit, "This model cannot be your WARLORD." (the coordinator's decision 6 of 9 Dec 2026): the Deathleaper's
  // Hunter Organism, lifted by Vanguard Onslaught's Vanguard Prime ("DEATHLEAPER loses the Hunter Organism rule and can be your WARLORD.").
  // tyranids-vanguard-deathleaper.json: the Synaptic Nexus fixture in Vanguard Onslaught, its enhancement and a Neurolictor out, a Deathleaper
  // (the catalogue's GW datasheet, ids made up) its Warlord: built, Hunter Organism not on its sheet; the same in Synaptic Nexus: refused,
  // the ability quoted. The Exalted Flamer's Manifestation of Destruction ("This model cannot be your Warlord and cannot be given
  // Enhancements."): the Daemonic Incursion fixture with one, its Warlord: refused; with The Everstave on it: refused
  if(fs.existsSync(path.join(MD, 'tyranids-vanguard-deathleaper.json'))){
    const r = mk(M('tyranids-vanguard-deathleaper.json')), dl = r.ok && r.army.units.find(u => u.id === 'deathleaper');
    ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['vanguard-onslaught']) && dl && dl.warlord && Array.isArray(dl.abilities) && !dl.abilities.some(a => a.name === 'Hunter Organism'),
      'made up: a Deathleaper Warlord in Vanguard Onslaught builds, without Hunter Organism: ' + JSON.stringify(r.ok ? dl && [dl.warlord, (dl.abilities || []).map(a => a.name)] : r.errors));
    report.push('accepted (made up): Vanguard Onslaught, the Deathleaper the Warlord → ' + (r.ok ? r.army.units.length + ' units, abilities ' + ((dl && dl.abilities) || []).map(a => a.name).join(', ') : r.errors.join('; ')));
    const j = M('tyranids-vanguard-deathleaper.json'), top = n => j.roster.forces[0].selections.find(x => x.name === n);
    Object.assign(top('Detachment').selections[0], { name:'Synaptic Nexus', id:'madeup-synaptic-nexus', entryId:'madeup::Synaptic Nexus' });
    Object.assign(top('Force Disposition').selections[0], { name:'Disruption', id:'madeup-disruption', entryId:'madeup::Disruption' });
    const r2 = mk(j), want = ['warlord Deathleaper not imported: GW’s datasheet Deathleaper says “Hunter Organism: This model cannot be your WARLORD.”'];
    ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(want), 'made up: a Deathleaper Warlord in Synaptic Nexus refused, Hunter Organism quoted: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
    report.push('negative (made up): Synaptic Nexus, the Deathleaper the Warlord → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
  }
  if(fs.existsSync(path.join(MD, 'chaos-daemons-daemonic-incursion.json'))){
    const EFL = {"id":"madeup-exalted-flamer","name":"Exalted Flamer","entryId":"waha:chaos-daemons/Exalted-Flamer","type":"model","number":1,"categories":[{"name":"Infantry","primary":false},{"name":"Character","primary":true},{"name":"Fly","primary":false},{"name":"Chaos","primary":false},{"name":"Daemon","primary":false},{"name":"Tzeentch","primary":false},{"name":"Exalted Flamer","primary":false},{"name":"Faction: Legiones Daemonica","primary":false}],"rules":[{"id":"w242","name":"Deep Strike"},{"id":"w243","name":"Leader"},{"id":"w244","name":"The Shadow of Chaos"}],"profiles":[{"id":"w230","name":"Exalted Flamer","typeName":"Unit","characteristics":[{"name":"M","$text":"9\""},{"name":"T","$text":"4"},{"name":"Sv","$text":"7+"},{"name":"W","$text":"6"},{"name":"LD","$text":"7+"},{"name":"OC","$text":"1"},{"name":"InSv","$text":"4+"},{"name":"Base","$text":""}]},{"id":"w239","name":"Blazing Warpfire (Psychic)","typeName":"Abilities","characteristics":[{"name":"Description","$text":"While this model is leading a unit, ranged weapons equipped by models in that unit have the [ASSAULT] ability."}]},{"id":"w240","name":"Flames of Change (Psychic)","typeName":"Abilities","characteristics":[{"name":"Description","$text":"In your Shooting phase, after this model has shot, select one enemy unit (excluding MONSTERS and VEHICLES) hit by one or more of those attacks, and roll one D6. On a 4+, until the end of your opponent’s next turn, that enemy unit is aflame. While a unit is aflame, subtract 2\" from its Move characteristic and subtract 2 from Advance and Charge rolls made for it."}]},{"id":"w241","name":"Manifestation of Destruction","typeName":"Abilities","characteristics":[{"name":"Description","$text":"This model cannot be your Warlord and cannot be given Enhancements."}]}],"costs":[{"name":"pts","value":65}],"selections":[{"id":"w231","name":"Fires of Tzeentch","type":"upgrade","number":1,"profiles":[{"id":"w232","name":"➤ Fires of Tzeentch - blue fire","typeName":"Ranged Weapons","characteristics":[{"name":"Range","$text":"18\""},{"name":"A","$text":"3"},{"name":"BS","$text":"3+"},{"name":"S","$text":"9"},{"name":"AP","$text":"-3"},{"name":"D","$text":"3"},{"name":"Keywords","$text":"ignores cover, psychic"}]},{"id":"w235","name":"➤ Fires of Tzeentch - pink fire","typeName":"Ranged Weapons","characteristics":[{"name":"Range","$text":"12\""},{"name":"A","$text":"2D6"},{"name":"BS","$text":"N/A"},{"name":"S","$text":"5"},{"name":"AP","$text":"-1"},{"name":"D","$text":"1"},{"name":"Keywords","$text":"ignores cover, psychic, torrent"}]}],"rules":[{"id":"w233","name":"Ignores Cover"},{"id":"w234","name":"Psychic"},{"id":"w236","name":"Torrent"}],"entryId":"madeup::Fires of Tzeentch"},{"id":"w237","name":"Flamer mouths","type":"upgrade","number":1,"profiles":[{"id":"w238","name":"Flamer mouths","typeName":"Melee Weapons","characteristics":[{"name":"Range","$text":"Melee"},{"name":"A","$text":"4"},{"name":"WS","$text":"4+"},{"name":"S","$text":"5"},{"name":"AP","$text":"0"},{"name":"D","$text":"1"},{"name":"Keywords","$text":""}]}],"entryId":"madeup::Flamer mouths"},{"categories":[{"id":"5c0e-4c31-d51b-e470","name":"Warlord","entryId":"5c0e-4c31-d51b-e470","primary":false}],"id":"zpu9sjr","name":"Warlord","entryId":"26bd-56be-f5be-19f7::fa97-7503-834a-beeb::13f1-2794-34e7-4bd6","number":1,"type":"upgrade","from":"entry"}]};
    const withEF = enh => { const j = M('chaos-daemons-daemonic-incursion.json'), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n), e = clone(EFL);
      const k = top('Kairos Fateweaver'), wl = k.selections.find(c => c.name === 'Warlord'); k.selections = k.selections.filter(c => c !== wl); e.selections.push(wl);
      if(enh){ const lc0 = top('Lord of Change'), ev = lc0.selections.find(c => c.name === 'The Everstave'); lc0.selections = lc0.selections.filter(c => c !== ev); e.selections.push(ev); }
      s.push(e); j.roster.costs[0].value += 65; return mk(j); };
    const EFQ = 'GW’s datasheet Exalted Flamer says “Manifestation of Destruction: This model cannot be your Warlord and cannot be given Enhancements.”';
    { const r = withEF(false), want = ['warlord Exalted Flamer not imported: ' + EFQ];
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: an Exalted Flamer Warlord refused, its ability quoted: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative (made up): Daemonic Incursion, an Exalted Flamer the Warlord → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
    { const r = withEF(true), want = ['warlord Exalted Flamer not imported: ' + EFQ, 'enhancement The Everstave on Exalted Flamer not imported: ' + EFQ];
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: an Exalted Flamer Warlord with The Everstave refused, both named: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative (made up): Daemonic Incursion, an Exalted Flamer the Warlord with The Everstave → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
  }
  // Subterranean Assault's "In the Muster Armies step, you can select up to 2 TRYGON models from your army. The selected units gain the
  // CHARACTER keyword." (the coordinator's decision 7 of 9 Dec 2026): a New Recruit export does not say which were selected, so a Trygon
  // as the Warlord, or with an enhancement (Trygon Prime, "TRYGON model only."), is refused naming Subterranean Assault, not Core Rules
  // 25.04 as before; a Trygon in the list otherwise builds. The Synaptic Nexus fixture in Subterranean Assault, Synaptic Control, the
  // Tyrannofex and the Maleceptor out, a Trygon (the catalogue's GW datasheet, inline, its ids made up) in
  if(fs.existsSync(path.join(MD, 'tyranids-synaptic-nexus.json'))){
    const TGS = {"id":"madeup-trygon","name":"Trygon","entryId":"waha:tyranids/Trygon","type":"model","number":1,"categories":[{"name":"Monster","primary":true},{"name":"Great Devourer","primary":false},{"name":"Vanguard Invader","primary":false},{"name":"Burrower","primary":false},{"name":"Trygon","primary":false},{"name":"Faction: Tyranids","primary":false}],"rules":[{"id":"w244","name":"Deep Strike"},{"id":"w245","name":"Synapse"}],"profiles":[{"id":"w236","name":"Trygon","typeName":"Unit","characteristics":[{"name":"M","$text":"10\""},{"name":"T","$text":"10"},{"name":"Sv","$text":"3+"},{"name":"W","$text":"14"},{"name":"LD","$text":"8+"},{"name":"OC","$text":"4"},{"name":"InSv","$text":""},{"name":"Base","$text":""}]},{"id":"w242","name":"Subterranean Tunnels","typeName":"Abilities","characteristics":[{"name":"Description","$text":"In your Movement phase, when this model is set up on the battlefield using the Deep Strike ability, it can use a subterranean tunnel. If it does, this model can be set up anywhere on the battlefield that is more than 6\" horizontally away from all enemy units, but until the end of the turn, it is not eligible to declare a charge."}]},{"id":"w243","name":"Damaged: 1-5 Wounds Remaining","typeName":"Abilities","characteristics":[{"name":"Description","$text":"While this model has 1-5 wounds remaining, each time this model makes an attack, subtract 1 from the Hit roll."}]}],"costs":[{"name":"pts","value":135}],"selections":[{"id":"w237","name":"Bio-electric pulse","type":"upgrade","number":1,"profiles":[{"id":"w238","name":"Bio-electric pulse","typeName":"Ranged Weapons","characteristics":[{"name":"Range","$text":"12\""},{"name":"A","$text":"6"},{"name":"BS","$text":"3+"},{"name":"S","$text":"5"},{"name":"AP","$text":"0"},{"name":"D","$text":"1"},{"name":"Keywords","$text":"sustained hits 2"}]}],"rules":[{"id":"w239","name":"Sustained Hits"}],"entryId":"madeup::Bio-electric pulse"},{"id":"w240","name":"Trygon scything talons","type":"upgrade","number":1,"profiles":[{"id":"w241","name":"Trygon scything talons","typeName":"Melee Weapons","characteristics":[{"name":"Range","$text":"Melee"},{"name":"A","$text":"12"},{"name":"WS","$text":"3+"},{"name":"S","$text":"9"},{"name":"AP","$text":"-2"},{"name":"D","$text":"3"},{"name":"Keywords","$text":""}]}],"entryId":"madeup::Trygon scything talons"}]};
    const SA = 'GW’s detachment Subterranean Assault says “In the Muster Armies step, you can select up to 2 TRYGON models from your army. The selected units gain the CHARACTER keyword.”, and the app cannot tell which TRYGON models were selected (the export does not say): Trygon is not read as a CHARACTER, never guessed';
    const sa = mode => { const j = M('tyranids-synaptic-nexus.json'), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n), t = clone(TGS);
      Object.assign(top('Detachment').selections[0], { name:'Subterranean Assault', id:'madeup-subterranean-assault', entryId:'madeup::Subterranean Assault', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:3 }] });
      Object.assign(top('Force Disposition').selections[0], { name:'Reconnaissance', id:'madeup-reconnaissance', entryId:'madeup::Reconnaissance' });
      for(const x of s) if(x.selections) x.selections = x.selections.filter(c => c.name !== 'Synaptic Control');
      for(const n of ['Tyrannofex', 'Maleceptor']) s.splice(s.indexOf(top(n)), 1); s.push(t);
      if(mode === 'warlord'){ const sw = top('The Swarmlord'), wl = sw.selections.find(c => c.name === 'Warlord'); sw.selections = sw.selections.filter(c => c !== wl); t.selections.push(wl); }
      if(mode === 'enh') t.selections.push({ profiles:[], costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:20 }, { name:'Enhancements', typeId:'f759-1bc4-cb3a-f0d2', value:1 }], id:'madeup-e-trygon-prime', name:'Trygon Prime', entryId:'madeup::Trygon Prime', number:1, type:'upgrade', from:'group', group:'Enhancements' });
      j.roster.costs[0].value = 1965 - 20 - 170 - 180 + 135 + (mode === 'enh' ? 20 : 0); return mk(j); };
    { const r = sa('plain'); ok(r.ok && r.army.units.some(u => u.id === 'trygon'), 'made up: Subterranean Assault with a Trygon builds: ' + JSON.stringify(r.ok ? r.army.pointsUsed : r.errors));
      report.push('accepted (made up): Subterranean Assault, a Trygon → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
    for(const [mode, want] of [['warlord', ['warlord Trygon not imported: ' + SA]], ['enh', ['enhancement Trygon Prime on Trygon not imported: ' + SA]]]){ const r = sa(mode);
      ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'made up: Subterranean Assault, a Trygon ' + (mode === 'warlord' ? 'the Warlord' : 'with Trygon Prime') + ': refused naming the detachment: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
      report.push('negative (made up): Subterranean Assault, a Trygon ' + (mode === 'warlord' ? 'the Warlord' : 'with Trygon Prime') + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
  }
  // a datasheet's own "If this model is in your army, it must be your WARLORD." (Supreme Commander) and Core Rules 25.04 (Select Units):
  // "Some units have a rule on their datasheet stating that they must be your WARLORD. If you want to include one or more of these units in
  // your army, you must select one of them to be your WARLORD. Rules that state that a model cannot be your WARLORD take precedence over ones
  // that require it to be your WARLORD." Built: The Risen (Lion El'Jonson its Warlord) builds; its Warlord moved to Azrael, and Standard's
  // from Angron to the Lord on Juggernaut, refused, the ability quoted. Two in one list (no catalogued faction has two such datasheets, so the
  // copied Purge goes the foe, Belisarius Cawl its Warlord and Thulia Ghuld in it): it builds; its parts (armyParts) with the Warlord on
  // Thulia Ghuld: none; on the Tech-Priest Enginseer: refused, both named, 25.04 quoted. Parts given: words in another form, a Warlord the
  // list does not place, and an allies rule's unit (Be'lakor in a Chaos Knights list, Daemonic Pact): "the app cannot …"
  {
    const B = require(path.join(ROOT, 'builder.js'));
    const moveWl = (j, from, to) => { const s = j.roster.forces[0].selections, f = s.find(x => x.name === from), w = f.selections.find(c => c.name === 'Warlord');
      f.selections = f.selections.filter(c => c !== w); s.find(x => x.name === to).selections.push(w); return j; };
    const SCQ = n => 'GW’s datasheet ' + n + ' says “Supreme Commander: If this model is in your army, it must be your WARLORD.”';
    const sc = (what, r, want) => { ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'Supreme Commander: ' + what + ' refused, quoted: ' + JSON.stringify(r.ok ? 'imported' : r.errors) + ', want ' + JSON.stringify(want));
      report.push('negative (Supreme Commander): ' + what + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); };
    const said = (what, got, want) => { ok(JSON.stringify(got) === JSON.stringify(want), 'Supreme Commander: ' + what + ': ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
      report.push((want.length ? 'negative' : 'accepted') + ' (Supreme Commander): ' + what + ' → ' + (got.length ? got.join('; ') : 'none')); };
    if(L('the-risen')){
      const r = mk(clone(L('the-risen'))), li = r.ok && r.army.units.find(u => u.name === 'Lion El’Jonson');
      ok(r.ok && r.army.built && li && li.warlord, 'Supreme Commander: The Risen, Lion El’Jonson its Warlord, builds: ' + JSON.stringify(r.ok ? li && li.warlord : r.errors));
      report.push('accepted (Supreme Commander): The Risen, Lion El’Jonson the Warlord → ' + (r.ok ? r.army.units.length + ' units, built' : r.errors.join('; ')));
      sc('The Risen with Azrael the Warlord', mk(moveWl(clone(L('the-risen')), 'Lion El\'Jonson', 'Azrael')), ['unit Lion El’Jonson not imported: ' + SCQ('Lion El’Jonson') + ', and the list’s Warlord is Azrael']);
    }
    if(L('standard')) sc('Standard with the Lord on Juggernaut the Warlord', mk(moveWl(clone(L('standard')), 'Angron', 'Lord on Juggernaut')), ['unit Angron not imported: ' + SCQ('Angron') + ', and the list’s Warlord is Lord on Juggernaut']);
    if(L('purge-goes-the-foe')){
      const r = mk(clone(L('purge-goes-the-foe')));
      ok(r.ok && r.army.copied, 'Supreme Commander: Purge goes the foe (Belisarius Cawl the Warlord, Thulia Ghuld in it, copied) imports: ' + JSON.stringify(r.ok ? 'copied' : r.errors));
      report.push('accepted (Supreme Commander): Purge goes the foe, Belisarius Cawl the Warlord and Thulia Ghuld (copied) → ' + (r.ok ? r.army.units.length + ' units' : r.errors.join('; ')));
      const a = D.armies.find(x => x.id === 'purge-goes-the-foe'), P = B.armyParts(D, a), wlOn = n => P.map(p => Object.assign({}, p, { warlord:p.name === n }));
      said('Purge goes the foe’s parts with Thulia Ghuld the Warlord', B.mustWarlordErrors(D, a.faction, a.detachments, wlOn('Thulia Ghuld')), []);
      said('Purge goes the foe’s parts with the Tech-Priest Enginseer the Warlord', B.mustWarlordErrors(D, a.faction, a.detachments, wlOn('Tech-Priest Enginseer')),
        ['units Belisarius Cawl and Thulia Ghuld not imported: GW’s datasheets Belisarius Cawl and Thulia Ghuld each say “Supreme Commander: If this model is in your army, it must be your Warlord.”, and Core Rules 25.04 (Select Units) says “Some units have a rule on their datasheet stating that they must be your WARLORD. If you want to include one or more of these units in your army, you must select one of them to be your WARLORD.”: the list’s Warlord is Tech-Priest Enginseer']);
    }
    { const part = (name, kw, ab, o) => Object.assign({ name, dsKw:kw, kw, facKw:kw, pts:100, warlord:false, enh:[], abilities:ab ? [ab] : [] }, o || {});
      const cap = part('Captain', ['Infantry', 'Character', 'Faction: Adeptus Astartes', 'Faction: Dark Angels'], null, { warlord:true });
      const odd = part('Made-up Lord', ['Infantry', 'Character', 'Faction: Dark Angels'], { name:'Made-up Command', text:'If your army includes a **DEATHWING** unit, this model must be your **WARLORD**.' });
      said('words in another form (made up)', B.mustWarlordErrors(D, 'dark-angels', ['gladius-task-force'], [cap, odd]), ['unit Made-up Lord not imported: GW’s datasheet Made-up Lord says “Made-up Command: If your army includes a DEATHWING unit, this model must be your WARLORD.”, and the app cannot check this rule']);
      const lion = part('Lion El’Jonson', ['Character', 'Epic Hero', 'Faction: Dark Angels'], D.datasheets['dark-angels/lion-eljonson'].abilities.find(x => x.name === 'Supreme Commander'), { warlord:'?' });
      said('a Warlord the list does not place (parts given)', B.mustWarlordErrors(D, 'dark-angels', ['gladius-task-force'], [cap, lion]), ['unit Lion El’Jonson not imported: ' + SCQ('Lion El’Jonson') + ', and the app cannot tell whether Lion El’Jonson is the list’s Warlord (the list does not say which model of its unit is)']);
      // (a copied list's Warlord unit whose model it does not place, a Captain leading a Lieutenant's unit both '?', no such model in it;
      // Roboute Guilliman in another unit, not the Warlord: refused, review result-supreme-commander.json)
      const rg = D.datasheets['ultramarines/roboute-guilliman'], gui = part(rg.name, rg.kw, rg.abilities.find(x => x.name === 'Supreme Commander'));
      const cq = part('Captain', ['Infantry', 'Character', 'Faction: Adeptus Astartes', 'Faction: Ultramarines'], null, { warlord:'?' }), lq = part('Lieutenant', ['Infantry', 'Character', 'Faction: Adeptus Astartes', 'Faction: Ultramarines'], null, { warlord:'?' });
      said('Roboute Guilliman not in the Warlord’s unit, whose model the list does not place (parts given)', B.mustWarlordErrors(D, 'ultramarines', ['assault-brethren'], [cq, lq, gui]),
        ['unit Roboute Guilliman not imported: GW’s datasheet Roboute Guilliman says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is a model of Captain and Lieutenant (the list does not say which)']);
      const bk = D.datasheets['chaos-daemons/belakor'], bel = part(bk.name, bk.kw, bk.abilities.find(x => x.name === 'Supreme Commander')), kn = part('Knight Abominant', ['Vehicle', 'Character', 'Faction: Chaos Knights'], null, { warlord:true });
      said('Be’lakor in a Chaos Knights list, not its Warlord (parts given)', B.mustWarlordErrors(D, 'chaos-knights', ['infernal-lance'], [kn, bel]),
        ['unit Be’lakor not imported: GW’s datasheet Be’lakor says “Supreme Commander: If this model is in your army, it must be your Warlord.”, and Core Rules 25.04 (Select Units) says “Rules that state that a model cannot be your WARLORD take precedence over ones that require it to be your WARLORD.”: the app cannot check whether GW’s allies rule Daemonic Pact is such a rule for Be’lakor']);
    }
  }
  // the owner's own Healybois export of 22 Nov 2026 (git e66098a verify/sources/nr-json/healybois.json; the list has changed since): its Hive
  // Tyrant with Parasitic Biomorphology, an enhancement no list of the owner's holds now ("Add 1 to the Strength characteristic of melee
  // weapons equipped by models in the bearer’s unit"). Its boxes are read with every enhancement of a read detachment
  // (verify/catalog-armies.js), so the export's S one more on the three melee weapons is Parasitic Biomorphology's, built and marked
  if(fs.existsSync(path.join(MD, 'healybois-22nov.json'))){
    const r = mk(M('healybois-22nov.json')), ht = r.ok && r.army.units.find(u => u.enhancement === 'Parasitic Biomorphology');
    const got = ht && (ht.melee || []).map(w => w.name + ' S ' + w.S + ' ' + JSON.stringify(w.from || null));
    const want = ['Monstrous bonesword and lash whip S 10 {"S":"Parasitic Biomorphology"}', 'Monstrous scything talons S 8 {"S":"Parasitic Biomorphology"}', 'Bone cleaver, lash whip and rending claws S 6 {"S":"Parasitic Biomorphology"}'];
    ok(r.ok && r.army.pointsUsed === gwTotal(r, 2000) && JSON.stringify(got) === JSON.stringify(want), 'the 22 Nov Healybois export: built, the Hive Tyrant’s Parasitic Biomorphology +1 S marked: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, got] : r.errors));
    report.push('accepted (the owner’s old export): Healybois of 22 Nov 2026 → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts; ' + (got || []).join('; ') : r.errors.join('; ')));
  }
  // the owner's IRONBUILT export of 11 Dec 2026 (verify/sources/ironbuilt/norns-go-choo-choo-11dec.json, byte for byte; the list's source
  // until the export of 18 Dec 2026, below), a BattleScribe roster JSON
  // as New Recruit's but with no entryId on most selections, Enhanced Senses and Synaptoprescience in a group "Upgrades", no group on its
  // wargear, "-" for no weapon keywords, its core abilities as Abilities profiles and the Venomthropes' profile named "Venomthrope": built
  // on data.js's own tables (the list was the app's from 11 to 18 Dec 2026, nr-json/norns-go-choo-choo.json with its name and Old One Eye
  // leading the Carnifexes). As exported ("Untitled List", no attachment) it builds: its source line says IRONBUILT, 2000 pts at GW's
  // points, and the Carnifexes' four ranged weapons at BS 3+, GW's 4+ with Enhanced Senses' "+1 BS", marked; and its Venomthropes as the
  // built-in list had them on 11 Dec 2026 (1877ad9): no list holds them since 18 Dec 2026, but their row is the unit database's
  // (verify/sources/rows, the owner's ruling of 18 Dec 2026: lists never add or remove anything of it), so Foul Spores keeps its tag,
  // labels and When targeted summary, and their Rules line its two rules and the weapon ability of the weapons they carry (Anti)
  { const IB = path.join(ROOT, 'verify/sources/ironbuilt/norns-go-choo-choo-11dec.json');
    if(fs.existsSync(IB)){
      const raw = JSON.parse(fs.readFileSync(IB, 'utf8')), r = I.make(I.slim(raw), DL, { id:'local-test', date:DATE }), cx = r.ok && r.army.units.find(u => u.name === 'Carnifexes');
      const bs = cx ? (cx.ranged || []).map(w => w.name + ' ' + w.BS + ' ' + JSON.stringify(w.from || null)) : null;
      const want = ['Bio-plasma 3+ {"BS":"Enhanced Senses"}', 'Heavy venom cannon 3+ {"BS":"Enhanced Senses"}', 'Spine banks 3+ {"BS":"Enhanced Senses"}', 'Stranglethorn cannon 3+ {"BS":"Enhanced Senses"}'];
      ok(r.ok && r.army.source === 'IRONBUILT, imported ' + DATE && r.army.pointsUsed === 2000 && !(r.army.illegal || []).length && JSON.stringify(bs) === JSON.stringify(want),
        'the IRONBUILT export of Norns go Choo Choo of 11 Dec 2026 as exported: ' + JSON.stringify(r.ok ? [r.army.source, r.army.pointsUsed, r.army.illegal, bs] : r.errors));
      const vt = r.ok && r.army.units.find(u => u.name === 'Venomthropes'), fs0 = vt && (vt.abilities || []).find(a => a.name === 'Foul Spores');
      const vGot = vt ? [fs0 ? ['tag', 'ph', 'turn', 'turns', 'text', 'sumDef'].map(k => fs0[k]) : null, vt.rules] : null;
      const vWant = [['Aura', ['movement', 'shooting'], 'your', { shooting:'opp' }, 'While a friendly **TYRANIDS** unit is within 6" of this unit, that unit is shrouded:\n- While a unit is shrouded, when an enemy unit is selected to shoot, friendly shrouded units more than 12" from that enemy unit have **Stealth** until that unit has shot.',
        'Within 6" of the Venomthropes: Stealth vs an enemy unit shooting from more than 12" away, until it has shot'], ['Stealth', 'Synapse', 'Anti']];   // (Anti: its toxic lashes' [ANTI-…], the weapon abilities of the weapons it carries, the owner's decision of 19 Dec 2026)
      ok(JSON.stringify(vGot) === JSON.stringify(vWant), 'the 11 Dec export’s Venomthropes, no list holding them: Foul Spores as on 11 Dec 2026 (tag, labels, When targeted summary) and their Rules line: ' + JSON.stringify(vGot));
      // (and its Hive Tyrant, with a Stranglethorn cannon [BLAST 2]: Blast on its Rules line, as on 11 Dec 2026; the datasheet row keeps it
      // whatever the built-in list's Hive Tyrant carries, the unit database; the list's Hive Tyrant, a heavy venom cannon, has none)
      const ht11 = r.ok && r.army.units.find(u => u.name === 'Hive Tyrant'), htL = (DL.armies.find(a => a.id === 'norns-go-choo-choo') || { units:[] }).units.find(u => u.id === 'hive-tyrant');
      ok(ht11 && (ht11.rules || []).slice(-2).join() === 'Twin-linked,Blast' && htL && !(htL.rules || []).includes('Blast') && (DL.datasheets['tyranids/hive-tyrant'].rules || []).includes('Blast'),
        'the 11 Dec export’s Stranglethorn Hive Tyrant has Blast on its Rules line, the list’s heavy venom cannon one none, the datasheet row keeps it: ' + JSON.stringify([ht11 && ht11.rules, htL && htL.rules, DL.datasheets['tyranids/hive-tyrant'].rules]));
      report.push('accepted (the owner’s old IRONBUILT export as exported): Untitled List of 11 Dec 2026 → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts, ' + r.army.source + '; Carnifexes ' + (bs || []).join('; ') : r.errors.join('; ')));
    } }
  // the owner's IRONBUILT export of 18 Dec 2026 (verify/sources/ironbuilt/norns-go-choo-choo.json, byte for byte), the list's source since
  // then (nr-json/norns-go-choo-choo.json with its name and Old One Eye leading the Carnifexes, which section 2 holds identical to it): both
  // Carnifexes with a Stranglethorn cannon, the Hive Tyrant with a Heavy venom cannon and Monstrous Nemesis (IRONBUILT's group "Enhancements"
  // and its "Enhancement: Monstrous Nemesis" profile, none of GW's abilities), a second Von Ryan's Leapers, no Venomthropes. As exported
  // ("Untitled List", no attachment) it builds: IRONBUILT, 2000 pts at GW's points, nothing illegal, the Carnifexes' three ranged weapons
  // at BS 3+ marked Enhanced Senses, the Hive Tyrant's Monstrous Nemesis its Enhancement in GW's words
  { const IB = path.join(ROOT, 'verify/sources/ironbuilt/norns-go-choo-choo.json');
    if(fs.existsSync(IB)){
      const raw = JSON.parse(fs.readFileSync(IB, 'utf8')), r = I.make(I.slim(raw), DL, { id:'local-test', date:DATE }), cx = r.ok && r.army.units.find(u => u.name === 'Carnifexes');
      const ht = r.ok && r.army.units.find(u => u.enhancement === 'Monstrous Nemesis'), mn = ht && (ht.abilities || []).find(a => a.name === 'Monstrous Nemesis');
      const gwMN = DL.factions.tyranids.detachments['crusher-stampede'].enhancements.find(e => e.name === 'Monstrous Nemesis');
      const bs = cx ? (cx.ranged || []).map(w => w.name + ' ' + w.BS + ' ' + JSON.stringify(w.from || null)) : null;
      const want = ['Bio-plasma 3+ {"BS":"Enhanced Senses"}', 'Spine banks 3+ {"BS":"Enhanced Senses"}', 'Stranglethorn cannon 3+ {"BS":"Enhanced Senses"}'];
      const htGot = ht ? [ht.name, ht.pts, !!ht.warlord, (ht.ranged || []).map(w => w.name), mn && mn.tag, mn && mn.text === gwMN.text] : null;
      ok(r.ok && r.army.source === 'IRONBUILT, imported ' + DATE && r.army.pointsUsed === 2000 && !(r.army.illegal || []).length && JSON.stringify(bs) === JSON.stringify(want)
        && JSON.stringify(htGot) === JSON.stringify(['Hive Tyrant', 230, true, ['Heavy venom cannon'], 'Enhancement', true]) && !r.army.units.some(u => u.name === 'Venomthropes')
        && r.army.units.filter(u => u.name === 'Von Ryan’s Leapers').reduce((t, u) => t + (u.copies || 1), 0) === 2,
        'the IRONBUILT export of Norns go Choo Choo of 18 Dec 2026 as exported: ' + JSON.stringify(r.ok ? [r.army.source, r.army.pointsUsed, r.army.illegal, bs, htGot] : r.errors));
      report.push('accepted (the owner’s IRONBUILT export as exported): Untitled List of 18 Dec 2026 → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts, ' + r.army.source + '; Carnifexes ' + (bs || []).join('; ') + '; Hive Tyrant ' + JSON.stringify(htGot) : r.errors.join('; ')));
    } }
  // (the enhancements of a read detachment no read row can bear, verify/catalog-armies.js unplaced: exactly these, and none of them has
  // boxes, so a value of an export it could change is refused, builder.js couldTouch "no readings", never guessed)
  // (Imperial Knights, catalogued since 13 Dec 2026, is held on this data.js, below: the fixture has its lists' rows of 11 Dec, not its catalogue)
  // (Chaos Knights, catalogued since 13 Dec 2026, the same: every enhancement of its read detachments placed on this data.js)
  { const CA = require('./catalog-armies'), ck = require('./derive').ckHash, un = CA.unplaced(D).filter(x => !['imperial-knights', 'chaos-knights', 'thousand-sons', 'chaos-space-marines', 'emperors-children', 'necrons', 'adeptus-mechanicus', 'orks', 'ultramarines'].includes(x.faction));
    // (Chaos Space Marines, catalogued since 14 Dec 2026: every enhancement placed. Pactbound Zealots' three marked ones, "HERETIC ASTARTES
    // TZEENTCH model only." and the like, on a datasheet with no mark of its own, that mark its Marks of Chaos keyword; Murdertalon Raiders'
    // two, "CHAOS LORD WITH JUMP PACK model only.", by the owner's ruling of 14 Dec 2026 (nameMeans), held in 7b'''')
    { const csU = CA.unplaced(DL).filter(x => x.faction === 'chaos-space-marines').map(x => x.detachment + '/' + x.enhancement);
      ok(!csU.length, 'the unread enhancements of the Chaos Space Marines’ read detachments: none, got ' + JSON.stringify(csU)); }
    // (Emperor's Children, catalogued since 20 Dec 2026: every enhancement of its ten read detachments placed, Coterie of the Conceited's four
    // Pledges and Warp Walker's "EMPEROR’S CHILDREN or KEEPER OF SECRETS model only." among them)
    { const ecU = CA.unplaced(DL).filter(x => x.faction === 'emperors-children').map(x => x.detachment + '/' + x.enhancement);
      ok(!ecU.length, 'the unread enhancements of the Emperor’s Children’s read detachments: none, got ' + JSON.stringify(ecU)); }
    // (Necrons, catalogued since 20 Dec 2026: every enhancement of its twelve read detachments placed, Pantheon of Woe's four Necrodermal
    // Bindings on their C’tan among them)
    { const neU = CA.unplaced(DL).filter(x => x.faction === 'necrons').map(x => x.detachment + '/' + x.enhancement);
      ok(!neU.length, 'the unread enhancements of the Necrons’ read detachments: none, got ' + JSON.stringify(neU)); }
    // (Adeptus Mechanicus, catalogued since 20 Dec 2026: every enhancement of its ten read detachments placed, Cohort Cybernetica's and
    // Eradication Cohort's eight (restored as approved) among them, Inloaded Lethality's "TECH-PRIEST DOMINUS or TECH-PRIEST MANIPULUS model
    // only." on a Tech-priest Dominus)
    { const amU = CA.unplaced(DL).filter(x => x.faction === 'adeptus-mechanicus').map(x => x.detachment + '/' + x.enhancement);
      ok(!amU.length, 'the unread enhancements of the Adeptus Mechanicus’ read detachments: none, got ' + JSON.stringify(amU)); }
    // (Orks, catalogued since 21 Dec 2026: every enhancement of its fifteen read detachments placed, the six restored as approved among them,
    // Kill Kommanda's and Kaptin's Hat's "LEADER: …" lines on a Big Mek)
    { const okU = CA.unplaced(DL).filter(x => x.faction === 'orks').map(x => x.detachment + '/' + x.enhancement);
      ok(!okU.length, 'the unread enhancements of the Orks’ read detachments: none, got ' + JSON.stringify(okU)); }
    // (Ultramarines, catalogued since 21 Dec 2026: every enhancement of its seventeen read detachments placed, Blade of Ultramar's four and the
    // Space Marines codex's the Dark Angels' catalogue has too among them)
    { const umU = CA.unplaced(DL).filter(x => x.faction === 'ultramarines').map(x => x.detachment + '/' + x.enhancement);
      ok(!umU.length, 'the unread enhancements of the Ultramarines’ read detachments: none, got ' + JSON.stringify(umU)); }
    { const ckU = CA.unplaced(DL).filter(x => x.faction === 'chaos-knights');
      ok(!ckU.length, 'the unread enhancements of the Chaos Knights’ read detachments: none, got ' + JSON.stringify(ckU.map(x => x.detachment + '/' + x.enhancement))); }
    // (Thousand Sons, catalogued since 13 Dec 2026: every enhancement placed; Servants of Change's Thicket of Bladed Bone, "SPAWN unit only.",
    // on the Chaos Spawn by the owner's ruling of 13 Dec 2026 (its row's kwMeans SPAWN → CHAOS SPAWN), and on no other datasheet)
    { const tsU = CA.unplaced(DL).filter(x => x.faction === 'thousand-sons'), B0 = require(path.join(ROOT, 'builder.js'));
      const th = DL.factions['thousand-sons'].detachments['servants-of-change'].enhancements.find(x => x.name === 'Thicket of Bladed Bone');
      const onSpawn = B0.enhAllows(th, DL.datasheets['thousand-sons/chaos-spawn'].kw, []), onTzaangors = B0.enhAllows(th, DL.datasheets['thousand-sons/tzaangors'].kw, []);
      ok(!tsU.length && onSpawn === true && onTzaangors === false, 'the unread enhancements of the Thousand Sons’ read detachments: none (Thicket of Bladed Bone on the Chaos Spawn, not on Tzaangors), got ' + JSON.stringify([tsU.map(x => x.detachment + '/' + x.enhancement), onSpawn, onTzaangors])); }
    { const ik = CA.unplaced(DL).filter(x => x.faction === 'imperial-knights'), e = ik[0] && DL.factions[ik[0].faction].detachments[ik[0].detachment].enhancements.find(y => y.name === ik[0].enhancement);
      // (Questor Forgepact's Magos Questoris, "TECH-PRIEST model only.": no Imperial Knights datasheet is a TECH-PRIEST; the Tech-Priests
      // Mechanicus Allies lets in are the Adeptus Mechanicus catalogue's (since 20 Dec 2026), which verify/catalog-armies.js does not place in
      // an Imperial Knights list)
      ok(JSON.stringify(ik.map(x => x.detachment + '/' + x.enhancement)) === JSON.stringify(['questor-forgepact/Magos Questoris']) && !DL.boxes['a|' + ck(e.name + '\n' + e.text)],
        'the unread enhancements of the Imperial Knights’ read detachments: ' + JSON.stringify(ik.map(x => x.enhancement)) + ', want ["Magos Questoris"], none with boxes'); }
    const enhOf = x => D.factions[x.faction].detachments[x.detachment].enhancements.find(e => e.name === x.enhancement);
    // (the Dark Angels' Narthecis Gauntlet, "APOTHECARY BIOLOGIS model only.", and Nightforged Battery, "LAND SPEEDER VENGEANCE unit only.",
    // place: their datasheets carry the name keywords GW's words name them by, factions.json nameKeywordsFromLinks)
    // (and since 9 Dec 2026 Subterranean Assault's Trygon Prime, "TRYGON model only.": the Trygon is a catalogue row not read; Daemonic
    // Incursion's Soulstealer, "SLAANESH LEGIONES DAEMONICA model only.", and Legion of Excess's four: no SLAANESH datasheet is read; Plague
    // Legion's Droning Shroud and Font of Spores, "LEGIONES DAEMONICA NURGLE MONSTER model only.": no NURGLE MONSTER is read)
    const want = ['adeptus-custodes/grav-assault-force/Combat Deployment', 'adeptus-custodes/lions-of-the-emperor/Lightning Descent', 'adeptus-custodes/lions-of-the-emperor/Leonine Ferocity', 'chaos-daemons/daemonic-incursion/Soulstealer',
      'chaos-daemons/legion-of-excess/False Majesty (Aura)', 'chaos-daemons/legion-of-excess/Dreaming Crown (Aura)', 'chaos-daemons/legion-of-excess/Avatar of Perfection', 'chaos-daemons/legion-of-excess/Soul Glutton',
      'chaos-daemons/plague-legion/Droning Shroud (Aura)', 'chaos-daemons/plague-legion/Font of Spores (Aura)',
      // (Enhanced Senses: GW's Faction Pack 1.4 replaces Null Nodules with it, 9 Dec 2026; not read yet on the fixture, data.js of 11 Dec
      // 2026 before Norns go Choo Choo, whose Carnifexes bear it)
      'tyranids/crusher-stampede/Enhanced Senses', 'tyranids/subterranean-assault/Trygon Prime'];
    ok(JSON.stringify(un.map(x => x.faction + '/' + x.detachment + '/' + x.enhancement)) === JSON.stringify(want) && un.every(x => { const e = enhOf(x); return !D.boxes['a|' + ck(e.name + '\n' + e.text)]; }),
      'the unread enhancements of read detachments: ' + JSON.stringify(un.map(x => x.enhancement)) + ', want ' + JSON.stringify(want.map(w => w.split('/')[2])) + ', none with boxes');
    report.push('unread (no read row their words allow): ' + un.map(x => x.enhancement + ' (' + x.why + ')').join('; ')); }
  // a detachment the app has not read yet (a catalogue's, aiStatus 'not-read': no readings or summaries of its rule, enhancements and
  // stratagems): the owner's Healybois export with Assimilation Swarm renamed Unending Swarm (an id no export has shown, found by its name)
  // is refused, the detachment named, never built with a sheet that shows nothing of what it does (review result-enhancements.json).
  // Unending Swarm is read since 9 Dec 2026 (without a list): the refusal is held on a test copy of data.js
  // with its mark put back; with data.js as it is, the same export builds
  if(L('healybois')){
    const j = clone(L('healybois')), ds = j.roster.forces[0].selections.find(x => x.name === 'Detachment').selections.find(x => x.name === 'Assimilation Swarm');
    Object.assign(ds, { name:'Unending Swarm', id:'madeup-us', entryId:'madeup::Unending Swarm' });
    const TF = D.factions.tyranids, D2 = Object.assign({}, D, { factions:Object.assign({}, D.factions, { tyranids:Object.assign({}, TF, { detachments:Object.assign({}, TF.detachments, { 'unending-swarm':Object.assign({}, TF.detachments['unending-swarm'], { aiStatus:'not-read' }) }) }) }) });
    const r = I.make(I.slim(clone(j)), D2, { id:'local-test', date:DATE }), want = ['detachment Unending Swarm not imported: the app has not read this detachment yet (its rules, enhancements and stratagems have no readings or summaries)'];
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'Healybois with Unending Swarm (marked not read, a test copy of data.js) refused, named: ' + JSON.stringify(r.ok ? 'imported, ' + r.army.units.length + ' units' : r.errors));
    report.push('negative: Healybois with Assimilation Swarm renamed Unending Swarm (marked not read, a test copy of data.js) → ' + (r.ok ? 'IMPORTED' : r.errors.join('; ')));
    const r2 = mk(clone(j));
    ok(D.factions.tyranids.detachments['unending-swarm'].aiStatus === undefined && r2.ok && JSON.stringify(r2.army.detachments) === JSON.stringify(['unending-swarm', 'talons-of-the-norn-queen']), 'Healybois with Unending Swarm (read) builds: ' + JSON.stringify(r2.ok ? r2.army.detachments : r2.errors));
    report.push('accepted: Healybois with Assimilation Swarm renamed Unending Swarm (read) → ' + (r2.ok ? r2.army.units.length + ' units, ' + r2.army.pointsUsed + ' pts' : r2.errors.join('; ')));
  }
  // the earlier made-up Cult of Blood list whose Helbrute swaps its multi-melta for a twin lascannon: refused while the Helbrute's options
  // were not read, built now; the same list with a Helbrute hammer for its multi-melta (the missile launcher's choice): refused, named
  // (the list without its Bloodletters and Bloodcrushers, which Pact of Blood refuses in Cult of Blood: section 7)
  if(fs.existsSync(path.join(MD, 'cult-of-blood-helbrute-no-blood-legions.json'))){
    const r = mk(M('cult-of-blood-helbrute-no-blood-legions.json')), h = r.ok && r.army.units.find(u => u.id === 'helbrute');
    ok(r.ok && h && JSON.stringify(h.gear) === JSON.stringify([['Missile launcher', 'Twin lascannon', 'Close combat weapon']]), 'made up: Cult of Blood with a twin lascannon Helbrute builds: ' + JSON.stringify(r.ok ? h && h.gear : r.errors));
    report.push('accepted (made up): Cult of Blood, a Helbrute with its multi-melta swapped for a twin lascannon → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    if(fs.existsSync(path.join(MD, 'helbrute-armoury.json'))){
      const j = M('cult-of-blood-helbrute-no-blood-legions.json'), h2 = j.roster.forces[0].selections.find(x => x.name === 'Helbrute'), lib = M('helbrute-armoury.json').roster.forces[0].selections.find(x => x.name === 'Helbrute').selections;
      h2.selections = h2.selections.map(c => c.name === 'Twin lascannon' ? Object.assign(clone(lib.find(x => x.name === 'Helbrute hammer')), { number:1 }) : c);
      const r2 = mk(j), want = ['unit Helbrute not imported: Helbrute with Missile launcher, Helbrute hammer and Close combat weapon is not what GW’s datasheet Helbrute allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)'];
      ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(want), 'made up: Cult of Blood with a Helbrute hammer for the multi-melta refused: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
      report.push('negative (made up): Cult of Blood, a Helbrute hammer for the Helbrute’s multi-melta → ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
    }
  }
}

/* 7. a detachment's Restrictions (GW's words on which units an army in it may include; data.js BUILD_INDEX restrictions, from
   verify/sources/restrictions.json): an export that breaks them is refused, the detachment, GW's words and the offending units named (the
   owner's decision, 7 Dec 2026: "Refuse, name rule"), one refusal per kind of check, built (builder.js) and copied (import.js) */
{
  const EF = require(path.join(ROOT, 'effects.js')); globalThis.WH_EFFECTS = EF; if(global.window) global.window.WH_EFFECTS = EF;
  // (builtIn: as in section 6, an export over its limit at GW's points read for what each case tests)
  const MD = path.join(ROOT, 'verify/sources/import-madeup'), mk = (j, D0) => I.make(I.slim(j), D0 || D, { id:'local-test', date:DATE, builtIn:true });
  const M = f => JSON.parse(fs.readFileSync(path.join(MD, f), 'utf8'));
  const RS = (D.buildIndex || {}).restrictions || {};
  const refused = (what, r, want) => { ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'restrictions: ' + what + ' refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors) + ', want ' + JSON.stringify(want));
    report.push('negative (restrictions): ' + what + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); };
  const WOTR = 'detachment Wrath of the Rock not imported: GW’s rule says “Restrictions: Your army can include DARK ANGELS units, but it cannot include any ADEPTUS ASTARTES units drawn from any other Chapter.”';
  const SMC = 'list not imported: GW’s army rule Space Marine Chapters says “If an ADEPTUS ASTARTES unit has a second Faction keyword on its datasheet, that Faction keyword is the name of that unit’s Chapter. For example, Marneus Calgar has both the ADEPTUS ASTARTES and ULTRAMARINES Faction keywords,and is therefore from the Ultramarines Chapter. You cannot include units from more than one Chapter in your army.”';
  const DA5 = 'Lion El’Jonson, Deathwing Knights, Azrael, Inner Circle Companions and Belial';
  const DWA = 'detachment Deathwatch Support not imported: GW’s rule says “You can include up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit in your army, even though they do not have the same Chapter faction keyword as other units in your army.”: ';
  // the table: every read detachment's restriction has its entry (verify/build-index.js holds the words); the ones this file tests are there
  ok(['dark-angels/wrath-of-the-rock', 'dark-angels/inner-circle-task-force', 'dark-angels/darkflight-pursuit', 'dark-angels/deathwatch-support', 'ultramarines/deathwatch-support', 'world-eaters/khorne-daemonkin', 'chaos-knights/houndpack-lance'].every(k => (RS[k] || []).length),
    'restrictions: data.js BUILD_INDEX restrictions has the detachments of GW’s Restrictions: ' + JSON.stringify(Object.keys(RS)));
  // exclude: Deathwatch units in Wrath of the Rock ("cannot include any ADEPTUS ASTARTES units drawn from any other Chapter"; GW's Space
  // Marine Chapters: a unit's second Faction keyword is its Chapter): refused, both named
  // (and the army rule Space Marine Chapters: Wrath of the Rock is no exception to it, section 8)
  if(fs.existsSync(path.join(MD, 'dark-angels-deathwatch.json')))
    refused('Dark Angels in Wrath of the Rock with a Deathwatch Terminator Squad and a Corvus Blackstar (made up)', mk(M('dark-angels-deathwatch.json')),
      [WOTR + ': the list includes Deathwatch Terminator Squad (DEATHWATCH) and Corvus Blackstar (DEATHWATCH)', SMC + ': the list includes units of DARK ANGELS (' + DA5 + ') and DEATHWATCH (Deathwatch Terminator Squad and Corvus Blackstar)']);
  if(fs.existsSync(path.join(MD, 'dark-angels-deathwatch-support.json'))){
    // allowed: the same units in Deathwatch Support but its Corvus Blackstar (GW's Deathwatch Allies of 9 Dec 2026: one DEATHWATCH KILL TEAM
    // unit, the Deathwatch Terminator Squad; the Warlord Lion El'Jonson; no enhancement on a DEATHWATCH unit)
    const noCorvus = () => { const j = M('dark-angels-deathwatch-support.json'); drop(j, 'Corvus Blackstar'); return j; };
    const r = mk(noCorvus());
    ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['deathwatch-support', 'assault-brethren']), 'restrictions: Dark Angels in Deathwatch Support with Deathwatch units within its words builds: ' + JSON.stringify(r.ok ? r.army.detachments : r.errors));
    report.push('accepted (restrictions): Dark Angels, Deathwatch Support + Assault Brethren, a Deathwatch Terminator Squad → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    // count: a second Deathwatch Terminator Squad for the Deathwing Knights: two DEATHWATCH KILL TEAM units; and the Corvus Blackstar, a
    // DEATHWATCH unit that is neither KILL TEAM nor CHARACTER
    { const j = noCorvus(); drop(j, 'Deathwing Knights'); add(j, byName(j, 'Deathwatch Terminator Squad'), 'dw2');
      refused('Deathwatch Support with two DEATHWATCH KILL TEAM units', mk(j), [DWA + 'the list has 2 DEATHWATCH KILL TEAM units (Deathwatch Terminator Squad and Deathwatch Terminator Squad), over Strike Force’s 1']); }
    refused('Deathwatch Support with a Corvus Blackstar', mk(M('dark-angels-deathwatch-support.json')), [DWA + 'the list includes Corvus Blackstar, a DEATHWATCH unit that is no KILL TEAM or CHARACTER unit']);
    // Damned Legionnaires (a catalogue row since Wahapedia's Dark Angels page listed it, 13 Dec 2026; GW's rules site prices it): built with
    // their default wargear (data.js's own catalogue: the 11 Dec fixture has no such row); with Furious Assault (an Upgrade) moved onto them, refused by their "Aid Unlooked For: This unit cannot be given
    // an enhancement, unless otherwise stated." (printed among their WARGEAR OPTIONS, which the app has not read)
    { const dl = () => { const j = noCorvus(), up = (name, n) => ({ id:'w' + name.replace(/\W/g, ''), name, number:n, type:'upgrade', from:'entry' });
        // (the fixture's other units but Lion El'Jonson and the Deathwatch Terminator Squad out: their weapons carry readings data.js's rows do not have)
        const fa = byName(j, 'Terminator Assault Squad').selections.find(s => /^Furious Assault/.test(s.name));
        for(const n of ['Deathwing Knights', 'Inner Circle Companions', 'Terminator Assault Squad', 'Azrael', 'Belial', 'Apothecary']) drop(j, n);
        const u = { id:'dl1', name:'Damned Legionnaires', type:'unit', number:1, from:'entry', costs:[{ name:'pts', typeId:'51b2-306e-1021-d207', value:165 }], categories:[{ id:'c1', name:'Infantry', primary:true }],
          selections:[{ id:'dls', name:'Legionnaire Sergeant', type:'model', number:1, from:'group', selections:[up('Bolt Pistol', 1), up('Chainsword', 1)] },
                      { id:'dlm', name:'Legionnaire', type:'model', number:9, from:'group', selections:[up('Boltgun', 9), up('Bolt Pistol', 9), up('Spectral Weapon', 9)] }] };
        sels(j).push(u); j.roster.costs[0].value += 165; return { j, u, fa }; };
      { const r = mk(dl().j, DL), x = r.ok && r.army.units.find(y => y.id === 'damned-legionnaires');
        ok(!!x, 'Damned Legionnaires with their default wargear build: ' + JSON.stringify(r.ok ? r.army.units.map(y => y.id) : r.errors)); }
      { const { j, u, fa } = dl(); u.selections.push(fa);
        refused('an Upgrade on Damned Legionnaires', mk(j, DL), ['enhancement Furious Assault on Damned Legionnaires not imported: GW’s datasheet Damned Legionnaires says “Aid Unlooked For: This unit cannot be given an enhancement, unless otherwise stated.” (the app has not read whether any rule states otherwise)']); } }
    // enhancements: Furious Assault (Assault Brethren's Upgrade) moved from the Terminator Assault Squad to the Deathwatch Terminator Squad
    { const j = noCorvus(), ta = byName(j, 'Terminator Assault Squad'), fa = ta.selections.find(s => /^Furious Assault/.test(s.name));
      ta.selections.splice(ta.selections.indexOf(fa), 1); byName(j, 'Deathwatch Terminator Squad').selections.push(fa);
      refused('Deathwatch Support with an Assault Brethren Upgrade on a DEATHWATCH unit', mk(j), ['detachment Deathwatch Support not imported: GW’s rule says “In addition DEATHWATCH units can only contain enhancements taken from this detachment.”: Deathwatch Terminator Squad, a DEATHWATCH unit, has Furious Assault, an enhancement of Assault Brethren']); }
  }
  // warlord and cap of Khorne Daemonkin ("No BLOOD LEGIONS model from your army can be your WARLORD."; Strike Force: up to 1000 pts):
  // Big demons baby (895 pts of BLOOD LEGIONS units) builds; with Skarbrand its Warlord, refused; with a second Bloodthirster for
  // Angron and the Warlord on the Daemon Prince of Khorne (1205 pts at GW’s points of 9 Dec 2026), refused
  if(L('big-demons-baby')){
    const KD = 'detachment Khorne Daemonkin not imported: GW’s rule says “';
    { const j = clone(L('big-demons-baby')), an = byName(j, 'Angron'), wl = an.selections.find(s => s.name === 'Warlord');
      an.selections.splice(an.selections.indexOf(wl), 1); byName(j, 'Skarbrand').selections.push(wl);
      // (and Angron's Supreme Commander: he is in the list, not its Warlord)
      refused('Khorne Daemonkin with Skarbrand the Warlord', mk(j), ['unit Angron not imported: GW’s datasheet Angron says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Skarbrand', KD + 'No BLOOD LEGIONS model from your army can be your WARLORD.”: the list’s Warlord, Skarbrand, is a BLOOD LEGIONS model']); }
    { const j = clone(L('big-demons-baby')), wl = byName(j, 'Angron').selections.find(s => s.name === 'Warlord'); drop(j, 'Angron');
      byName(j, 'Daemon Prince of Khorne').selections.push(wl); add(j, byName(j, 'Bloodthirster'), 'bt2');
      refused('Khorne Daemonkin with 1205 pts of BLOOD LEGIONS units', mk(j), [KD + 'You can include the BLOOD LEGIONS units in your army. The combined points cost of such units you can include in your army is: Incursion: Up to 500 pts; Strike Force: Up to 1000 pts; Onslaught: Up to 1500 pts”: the list’s BLOOD LEGIONS units cost 1205 pts, over Strike Force’s 1000 (Skarbrand 315, Bloodthirster 310, Lord on Juggernaut 120, Flesh Hounds 75, Flesh Hounds 75, Bloodthirster 310)']); }
  }
  // require (a copied list, Chaos Knights having no catalogue): Woof Woof down to two War Dog Brigands in Houndpack Lance ("Your army must
  // include three or more WAR DOG units.")
  if(L('woof-woof')){
    const j = clone(L('woof-woof')); while(units(j).length > 2) drop(j, units(j)[units(j).length - 1].name, units(j).filter(s => s.name === units(j)[units(j).length - 1].name).length - 1);
    refused('Houndpack Lance with two WAR DOG units (copied)', mk(j), ['detachment Houndpack Lance not imported: GW’s rule says “Your army must include three or more WAR DOG units.”: the list has 2 WAR DOG units (War Dog Brigand and War Dog Brigand)']);
  }
  // count (a copied list): Nerf when with a third Deathwatch Terminator Squad for its Impulsors and a Reiver Squad: GW's Deathwatch Allies of
  // 9 Dec 2026 ("up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit"), three KILL TEAM units, refused
  if(L('nerf-when')){
    const j = clone(L('nerf-when')); drop(j, 'Impulsor'); drop(j, 'Impulsor'); drop(j, 'Reiver Squad'); add(j, byName(j, 'Deathwatch Terminator Squad'), 'dw3');
    refused('Ultramarines Deathwatch Support with three DEATHWATCH KILL TEAM units (copied)', mk(j), ['detachment Deathwatch Support not imported: GW’s rule says “You can include up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit in your army, even though they do not have the same Chapter faction keyword as other units in your army.”: the list has 3 DEATHWATCH KILL TEAM units (Deathwatch Terminator Squad, Deathwatch Terminator Squad and Deathwatch Terminator Squad), over Strike Force’s 1']);
  }
  // tag and unchecked: no two detachments of one faction in data.js share a tag, and no restriction is unchecked; with a table that says
  // so (a test copy of data.js's), Brazen Engines (ONSLAUGHT) with Vessels of Wrath made an ONSLAUGHT detachment is refused, and an
  // unchecked restriction on Brazen Engines refuses its list, quoted
  if(fs.existsSync(path.join(MD, 'brazen-engines.json'))){
    const withR = add2 => Object.assign({}, D, { buildIndex:Object.assign({}, D.buildIndex, { restrictions:Object.assign({}, RS, add2) }) });
    const j = M('brazen-engines.json'), dets = tops(j).find(s => s.name === 'Detachment');
    dets.selections.push({ id:'madeup-vow', name:'Vessels of Wrath', entryId:'madeup::Vessels of Wrath', number:1, type:'upgrade', from:'group', group:'Detachment', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:1 }] });
    refused('Brazen Engines with another ONSLAUGHT detachment (a test table)', mk(j, withR({ 'world-eaters/vessels-of-wrath':[{ text:'(test) This detachment has the **ONSLAUGHT** tag.', check:{ kind:'tag', tag:'ONSLAUGHT' } }] })),
      ['detachment Brazen Engines not imported: GW’s rule says “This detachment has the ONSLAUGHT tag and cannot be taken with another ONSLAUGHT detachment.”: the list also has Vessels of Wrath, which has the ONSLAUGHT tag',
       'detachment Vessels of Wrath not imported: GW’s rule says “(test) This detachment has the ONSLAUGHT tag.”: the list also has Brazen Engines, which has the ONSLAUGHT tag']);
    ok(mk(j).ok, 'restrictions: Brazen Engines with Vessels of Wrath builds with data.js’s own table (no other ONSLAUGHT detachment): ' + JSON.stringify(mk(j).errors || 'built'));
    refused('Brazen Engines with a restriction the app cannot check (a test table)', mk(M('brazen-engines.json'), withR({ 'world-eaters/brazen-engines':[{ text:'(test) Your army must include **SOMETHING**.', check:{ kind:'unchecked' } }] })),
      ['detachment Brazen Engines not imported: GW’s rule says “(test) Your army must include SOMETHING.”, and the app cannot check this restriction']);
  }
  // Shadow Legion (Chaos Daemons, read 9 Dec 2026), Thralls of the First Prince: "When mustering your army, you cannot include any DAEMON
  // PRINCE, DAEMON PRINCE WITH WINGS or EPIC HERO units (excluding BE’LAKOR)" (none) and the HERETIC ASTARTES units it lets in, "The combined
  // points value of such units depends on your battle size" (cap). Built: the Daemonic Incursion fixture (the owner's Tzeeeeentch) in Shadow
  // Legion with its three EPIC HERO units: refused, each named. Parts given (no HERETIC ASTARTES unit can be imported into a Chaos Daemons
  // list: the catalogue has none, section 6): Be'lakor (EPIC HERO, the exception) allowed; a Daemon Prince of Chaos, with or without
  // wings, whose keyword DAEMON PRINCE OF CHAOS GW's words do not print, allowed (keywords read literally, the owner's decision of 9 Dec
  // 2026, restrictions.json); a DAEMON PRINCE and a DAEMON PRINCE WITH WINGS (exactly: World Eaters' and Emperor's Children's datasheets)
  // refused, named; HERETIC ASTARTES units over and at the cap. Built: the owner's The Exiled Legion export (Blood Legion and Warptide) in
  // Shadow Legion, its EPIC HERO units (Karanak, Skarbrand, Skulltaker), its enhancements and its two Bloodletters units (their printed
  // profiles carry Bane-forged weapons') with the Bloodmaster led one out, the Warlord on its Daemon Prince of Chaos
  { const B = require(path.join(ROOT, 'builder.js')), SLR = 'detachment Shadow Legion not imported: GW’s rule says “';
    const SLN = SLR + 'When mustering your army, you cannot include any DAEMON PRINCE, DAEMON PRINCE WITH WINGS or EPIC HERO units (excluding BE’LAKOR)”';
    const SLC = SLR + 'but you can include the following HERETIC ASTARTES units: CHAOS LORD; CHAOS LORD IN TERMINATOR ARMOUR; CHAOS LORD WITH JUMP PACK; CHAOS TERMINATOR SQUAD; CHOSEN; DAMNED units; DARK APOSTLE; HAVOCS; LEGIONARIES; MASTER OF POSSESSION; POSSESSED; RAPTORS; SORCERER; SORCERER IN TERMINATOR ARMOUR; WARP TALONS. The combined points value of such units depends on your battle size, as shown below. Incursion: Up to 500 pts; Strike Force: Up to 1000 pts; Onslaught: Up to 1500 pts”';
    ok((RS['chaos-daemons/shadow-legion'] || []).map(x => x.check.kind).join() === 'none,cap', 'restrictions: Shadow Legion has its two entries (none, cap): ' + JSON.stringify((RS['chaos-daemons/shadow-legion'] || []).map(x => x.check)));
    if(fs.existsSync(path.join(MD, 'chaos-daemons-daemonic-incursion.json'))){
      const j = M('chaos-daemons-daemonic-incursion.json'), top = n => tops(j).find(x => x.name === n);
      Object.assign(top('Detachment').selections[0], { name:'Shadow Legion', id:'madeup-shadow-legion', entryId:'madeup::Shadow Legion' });
      Object.assign(top('Force Disposition').selections[0], { name:'Purge the Foe', id:'madeup-purge-the-foe', entryId:'madeup::Purge the Foe' });
      for(const x of j.roster.forces[0].selections) if(x.selections) x.selections = x.selections.filter(c => c.name !== 'The Everstave'); j.roster.costs[0].value -= 25;
      refused('Chaos Daemons in Shadow Legion with Kairos Fateweaver, The Blue Scribes and The Changeling (made up)', mk(j), [SLN + ': the list includes Kairos Fateweaver (EPIC HERO), The Blue Scribes (EPIC HERO) and The Changeling (EPIC HERO)']);
    }
    if(fs.existsSync(path.join(DIR, 'the-exiled-legion.json'))){
      const j = JSON.parse(fs.readFileSync(path.join(DIR, 'the-exiled-legion.json'), 'utf8')), s = j.roster.forces[0].selections, top = n => s.find(x => x.name === n);
      const tot = x => (x.costs || []).filter(c => c.name === 'pts').reduce((t, c) => t + c.value, 0) + (x.selections || []).reduce((t, c) => t + tot(c), 0);
      const w = top('Skarbrand').selections.find(c => c.name === 'Warlord');
      for(const n of ['Karanak', 'Skarbrand', 'Skulltaker', 'Bloodletters', 'Bloodletters', 'Bloodmaster']){ const x = top(n); j.roster.costs[0].value -= tot(x); s.splice(s.indexOf(x), 1); }
      for(const x of s) if(x.selections) x.selections = x.selections.filter(c => { if(c.group !== 'Enhancements') return true; j.roster.costs[0].value -= c.costs.find(k => k.name === 'pts').value; return false; });
      top('Daemon Prince of Chaos').selections.push(w);
      top('Detachment').selections = [Object.assign(top('Detachment').selections[0], { name:'Shadow Legion', id:'madeup-shadow-legion', entryId:'madeup::Shadow Legion', costs:[{ name:'Detachment Points', typeId:'82ae-1066-5107-6ae0', value:D.factions['chaos-daemons'].detachments['shadow-legion'].dp }] })];
      const r = mk(j), dp = r.ok && r.army.units.find(u => /^daemon-prince-of-chaos/.test(u.id));
      ok(r.ok && JSON.stringify(r.army.detachments) === JSON.stringify(['shadow-legion']) && r.army.pointsUsed === gwTotal(r, j.roster.costs[0].value) && dp,
        'restrictions: The Exiled Legion in Shadow Legion with its Daemon Prince of Chaos (DAEMON PRINCE OF CHAOS, the owner’s decision) builds: ' + JSON.stringify(r.ok ? [r.army.detachments, r.army.pointsUsed, dp && dp.id] : r.errors));
      report.push('accepted (restrictions): The Exiled Legion in Shadow Legion, its Daemon Prince of Chaos the Warlord → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    }
    const DS = k => D.datasheets[k], RA = B.ruleAbilities(D.grants, D.ruleOptions, D.factions['chaos-daemons'], [D.factions['chaos-daemons'].detachments['shadow-legion']], D);
    const part = (k, o) => { const kw = B.keywordsOf(RA, DS(k).kw); return Object.assign({ name:DS(k).name, dsKw:DS(k).kw, kw, facKw:DS(k).kw, pts:100, warlord:false, enh:[] }, o || {}); };
    const ha = (name, pts) => ({ name, dsKw:['Infantry', 'Chaos', 'Faction: Heretic Astartes'], kw:['Infantry', 'Chaos', 'Faction: Heretic Astartes', 'SHADOW LEGION', 'UNDIVIDED'], facKw:['Infantry', 'Chaos', 'Faction: Heretic Astartes'], pts, warlord:false, enh:[] });
    const SL = (what, parts, want, bs) => { const got = B.restrictionErrors(D, 'chaos-daemons', ['shadow-legion'], bs || 'Strike Force', parts);
      ok(JSON.stringify(got) === JSON.stringify(want), 'restrictions: ' + what + ': ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
      report.push((want.length ? 'negative' : 'accepted') + ' (restrictions): ' + what + ' → ' + (got.join('; ') || 'none')); };
    SL('Shadow Legion with Be’lakor (EPIC HERO, the exception) and Bloodletters (parts given)', [part('chaos-daemons/belakor', { warlord:true, pts:350 }), part('chaos-daemons/bloodletters')], []);
    SL('Shadow Legion with Skarbrand (EPIC HERO) (parts given)', [part('chaos-daemons/skarbrand', { warlord:true })], [SLN + ': the list includes Skarbrand (EPIC HERO)']);
    SL('Shadow Legion with a Daemon Prince of Chaos and a Daemon Prince of Chaos with wings (DAEMON PRINCE OF CHAOS, the owner’s decision) (parts given)', [part('chaos-daemons/daemon-prince-of-chaos', { warlord:true }), part('chaos-daemons/daemon-prince-of-chaos-with-wings')], []);
    SL('Shadow Legion with a Daemon Prince of Khorne (DAEMON PRINCE) (parts given)', [part('world-eaters/daemon-prince-of-khorne', { warlord:true })], [SLN + ': the list includes Daemon Prince of Khorne (DAEMON PRINCE)']);
    SL('Shadow Legion with a Daemon Prince of Slaanesh with Wings (DAEMON PRINCE WITH WINGS) and a Daemon Prince of Chaos (parts given)', [part('emperors-children/daemon-prince-of-slaanesh-with-wings', { warlord:true }), part('chaos-daemons/daemon-prince-of-chaos')], [SLN + ': the list includes ' + DS('emperors-children/daemon-prince-of-slaanesh-with-wings').name + ' (DAEMON PRINCE WITH WINGS)']);
    SL('Shadow Legion with 1000 pts of HERETIC ASTARTES units in Strike Force (parts given)', [ha('Chaos Lord', 400), ha('Legionaries', 600)], []);
    SL('Shadow Legion with 1010 pts of HERETIC ASTARTES units in Strike Force (parts given)', [ha('Chaos Lord', 410), ha('Legionaries', 600)], [SLC + ': the list’s HERETIC ASTARTES units cost 1010 pts, over Strike Force’s 1000 (Chaos Lord 410, Legionaries 600)']);
    SL('Shadow Legion with 600 pts of HERETIC ASTARTES units in Incursion (parts given)', [ha('Legionaries', 600)], [SLC + ': the list’s HERETIC ASTARTES units cost 600 pts, over Incursion’s 500 (Legionaries 600)'], 'Incursion');
  }
}

/* 8. an army rule's limits on what an army includes (data.js BUILD_INDEX restrictions by faction, from verify/sources/restrictions.json
   armyRules; the owner's decision, 8 Dec 2026: "Yes, refuse those too"): refused as a detachment's Restrictions are, GW's army rule
   quoted (and the Core Rules sentence it stands on) and the units named; an exception only where a detachment of the list states one */
{
  const B = require(path.join(ROOT, 'builder.js'));
  // (builtIn: an owner's export these cases change, which GW's points of 9 Dec 2026 put over its limit, is read for what each case tests;
  // section 2 holds that such an export is refused on the phone, the total named)
  const MD = path.join(ROOT, 'verify/sources/import-madeup'), mk = j => I.make(I.slim(j), D, { id:'local-test', date:DATE, builtIn:true });
  const M = f => JSON.parse(fs.readFileSync(path.join(MD, f), 'utf8'));
  const RS = (D.buildIndex || {}).restrictions || {};
  const refused = (what, r, want) => { ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'army rules: ' + what + ' refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors) + ', want ' + JSON.stringify(want));
    report.push('negative (army rules): ' + what + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); };
  const said = (what, got, want) => { ok(JSON.stringify(got) === JSON.stringify(want), 'army rules: ' + what + ': ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
    report.push((want.length ? 'negative' : 'accepted') + ' (army rules): ' + what + ' → ' + (got.length ? got.join('; ') : 'none')); };
  const accepted = (what, r) => { ok(r.ok, 'army rules: ' + what + ' builds: ' + JSON.stringify(r.ok ? r.army.pointsUsed : r.errors));
    report.push('accepted (army rules): ' + what + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); };
  const SMC = 'list not imported: GW’s army rule Space Marine Chapters says “If an ADEPTUS ASTARTES unit has a second Faction keyword on its datasheet, that Faction keyword is the name of that unit’s Chapter. For example, Marneus Calgar has both the ADEPTUS ASTARTES and ULTRAMARINES Faction keywords,and is therefore from the Ultramarines Chapter. You cannot include units from more than one Chapter in your army.”';
  const AP = 'list not imported: GW’s army rule Anathema Psykana says “When mustering your army, unless otherwise stated: You cannot select ANATHEMA PSYKANA as your army faction. You cannot select an ANATHEMA PSYKANA model to be your WARLORD.”';
  const PACT = (r, kw) => 'list not imported: GW’s army rule ' + r + ' says “When mustering your army, unless specifically stated otherwise, you cannot select ' + kw + ' as your Army Faction.”';
  const C2504 = ', and Core Rules 25.04 (Select Units) says “You can only select units with your faction keyword and units available to your army faction.”';
  // the table: the army rules with limits, by faction
  ok(['dark-angels', 'ultramarines', 'adeptus-custodes', 'thousand-sons', 'emperors-children', 'world-eaters'].every(k => (RS[k] || []).length) && (D.factions['world-eaters'].armyRules || []).some(r => r.name === 'Pact of Blood'),
    'army rules: data.js BUILD_INDEX restrictions has the army rules with limits (and World Eaters has Pact of Blood): ' + JSON.stringify(Object.keys(RS).filter(k => !k.includes('/'))));
  // chapters (built): the Deathwatch Support list without Deathwatch Support (Assault Brethren alone, no Restrictions line): DEATHWATCH
  // units with DARK ANGELS units, refused, each Chapter's units named
  if(fs.existsSync(path.join(MD, 'dark-angels-deathwatch-support.json'))){
    const j = M('dark-angels-deathwatch-support.json'), d = j.roster.forces[0].selections.find(s => s.name === 'Detachment');
    d.selections = d.selections.filter(x => x.name !== 'Deathwatch Support');
    refused('Dark Angels in Assault Brethren alone with a Deathwatch Terminator Squad and a Corvus Blackstar (made up)', mk(j),
      [SMC + ': the list includes units of DARK ANGELS (Lion El’Jonson, Deathwing Knights, Azrael, Inner Circle Companions and Belial) and DEATHWATCH (Deathwatch Terminator Squad and Corvus Blackstar)']);
    // allowed: the same list in Deathwatch Support ("This an exception to the Space Marine Chapters Army Rules.")
    { const j = M('dark-angels-deathwatch-support.json'); drop(j, 'Corvus Blackstar');   // (no Corvus Blackstar: GW's Deathwatch Allies of 9 Dec 2026)
      accepted('Dark Angels in Deathwatch Support with a DEATHWATCH unit (Space Marine Chapters’ exception)', mk(j)); }
  }
  // chapters (copied, Ultramarines having no catalogue): Nerf when, its two Deathwatch Terminator Squads in Deathwatch Support, is refused since
  // GW's Deathwatch Allies of 9 Dec 2026 allow one DEATHWATCH KILL TEAM unit (data.js says so: illegal, kind restriction); its units as
  // armyParts reads them (Marneus Calgar's attached unit by the unit's keywords, its datasheets holding none), without Deathwatch Support: refused
  if(L('nerf-when')){
    refused('Ultramarines Nerf when, two DEATHWATCH KILL TEAM units in Deathwatch Support (copied)', mk(clone(L('nerf-when'))), ['detachment Deathwatch Support not imported: GW’s rule says “You can include up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit in your army, even though they do not have the same Chapter faction keyword as other units in your army.”: the list has 2 DEATHWATCH KILL TEAM units (Deathwatch Terminator Squad and Deathwatch Terminator Squad), over Strike Force’s 1']);
    const a = D.armies.find(x => x.id === 'nerf-when');
    said('Nerf when’s units without Deathwatch Support (copied: armyParts)', B.restrictionErrors(D, 'ultramarines', ['assault-brethren', 'terminator-storm-force'], a.battleSize, B.armyParts(D, a)),
      [SMC + ': the list includes units of ULTRAMARINES (Roboute Guilliman and Marneus Calgar (attached unit)) and DEATHWATCH (Deathwatch Terminator Squad)']);
  }
  // a Chapter's detachment Restrictions and Deathwatch Support (GW's Deathwatch faction updates v1.7, 9 Dec 2026, "Change to:": "This is an
  // exception to the Space Marine Chapters army rule, as well as to the specific Chapter restrictions listed in detachments."): Blade of
  // Ultramar with Deathwatch Support and a Deathwatch Veterans unit builds; without Deathwatch Support, refused as before; the Dark Angels'
  // Wrath of the Rock the same (parts given, data.js's own catalogue rows)
  { const P = (f, k, o) => { const R = DL.datasheets[f + '/' + k]; return Object.assign({ name:R.name, dsKw:R.kw, kw:R.kw, facKw:R.kw, pts:100, warlord:false, enh:[] }, o || {}); };
    const um = [P('ultramarines', 'captain', { warlord:true }), P('ultramarines', 'intercessor-squad'), P('ultramarines', 'deathwatch-veterans')];
    said('Blade of Ultramar with Deathwatch Support and Deathwatch Veterans', B.restrictionErrors(DL, 'ultramarines', ['blade-of-ultramar', 'deathwatch-support'], 'Strike Force', um), []);
    said('Blade of Ultramar with Deathwatch Veterans, no Deathwatch Support', B.restrictionErrors(DL, 'ultramarines', ['blade-of-ultramar'], 'Strike Force', um),
      ['detachment Blade of Ultramar not imported: GW’s rule says “Restrictions: Your army can include ULTRAMARINES units, but it cannot include any ADEPTUS ASTARTES units drawn from any other Chapter.”: the list includes Deathwatch Veterans (DEATHWATCH)']);
    const da = [P('dark-angels', 'captain', { warlord:true }), P('dark-angels', 'deathwatch-veterans')];
    said('Wrath of the Rock with Deathwatch Support and Deathwatch Veterans', B.restrictionErrors(DL, 'dark-angels', ['wrath-of-the-rock', 'deathwatch-support'], 'Strike Force', da), []);
    said('Wrath of the Rock with Deathwatch Veterans, no Deathwatch Support', B.restrictionErrors(DL, 'dark-angels', ['wrath-of-the-rock'], 'Strike Force', da),
      ['detachment Wrath of the Rock not imported: GW’s rule says “Restrictions: Your army can include DARK ANGELS units, but it cannot include any ADEPTUS ASTARTES units drawn from any other Chapter.”: the list includes Deathwatch Veterans (DEATHWATCH)']); }
  // warlord (built): Lite knights with the Warlord on a Prosecutor Squad: refused (and by Core Rules 25.04, no CHARACTER; and by Trajann
  // Valoris's Supreme Commander, "If this model is in your army, it must be your WARLORD.")
  if(L('lite-knights')){
    const j = clone(L('lite-knights')), t = byName(j, 'Trajann Valoris'), wl = t.selections.find(s => s.name === 'Warlord');
    t.selections.splice(t.selections.indexOf(wl), 1); byName(j, 'Prosecutor Squad').selections.push(wl);
    refused('Adeptus Custodes with a Prosecutor Squad the Warlord', mk(j),
      ['warlord Prosecutor Squad not imported: the Warlord must be a CHARACTER model (Core Rules 25.04, Select Units)', 'unit Trajann Valoris not imported: GW’s datasheet Trajann Valoris says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Prosecutor Squad', AP + ': the list’s Warlord, Prosecutor Squad, is an ANATHEMA PSYKANA model']);
  }
  // ANATHEMA PSYKANA units in a Custodes army, neither its Army Faction nor its Warlord: allowed. the friend’s Solar dreads (8 Dec) (a friend's export, byte for
  // byte: Trajann Valoris the Warlord, a Prosecutor Squad and two Witchseeker Squads; Solar Watch + Lions of the Emperor + Might of the
  // Moritoi): no army rule's message (Solar Watch, not read here, is its only refusal while it is not read); with Solar Watch made
  // Emperor's Chosen (read) it builds; with a Witchseeker Squad its Warlord, refused
  if(fs.existsSync(path.join(MD, 'friend-solar-dreads-8dec.json'))){
    const r0 = mk(M('friend-solar-dreads-8dec.json'));
    ok(r0.ok || !r0.errors.some(e => /army rule|Restrictions/.test(e)), 'army rules: the friend’s Solar dreads (8 Dec) (ANATHEMA PSYKANA units, Trajann Valoris the Warlord): no army rule refuses it: ' + JSON.stringify(r0.ok ? 'built' : r0.errors));
    report.push('accepted (army rules): the friend’s Solar dreads (8 Dec) as exported, by its army rules → ' + (r0.ok ? 'built' : r0.errors.join('; ')));
    const ec = j => { const d = j.roster.forces[0].selections.find(s => s.name === 'Detachment');
      d.selections = d.selections.map(x => x.name === 'Solar Watch' ? Object.assign({}, x, { id:'madeup-ec', name:'Emperor’s Chosen', entryId:'madeup::Emperor’s Chosen' }) : x); return j; };
    accepted('the friend’s Solar dreads (8 Dec) with Solar Watch made Emperor’s Chosen (a Prosecutor Squad and two Witchseeker Squads, ANATHEMA PSYKANA)', mk(ec(M('friend-solar-dreads-8dec.json'))));
    const j = ec(M('friend-solar-dreads-8dec.json')), t = byName(j, 'Trajann Valoris'), wl = t.selections.find(s => s.name === 'Warlord');
    t.selections.splice(t.selections.indexOf(wl), 1); byName(j, 'Witchseeker Squad').selections.push(wl);
    refused('the friend’s Solar dreads (8 Dec) (Emperor’s Chosen) with a Witchseeker Squad the Warlord', mk(j),
      ['warlord Witchseeker Squad not imported: the Warlord must be a CHARACTER model (Core Rules 25.04, Select Units)', 'unit Trajann Valoris not imported: GW’s datasheet Trajann Valoris says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Witchseeker Squad', AP + ': the list’s Warlord, Witchseeker Squad, is an ANATHEMA PSYKANA model']);
  }
  // warlord, the exception (Null Maiden Vigil, not read, so no list can have it yet: its parts given): "When mustering your army, you can
  // select a friendly ANATHEMA PSYKANA CHARACTER model to be your WARLORD." An ANATHEMA PSYKANA CHARACTER Warlord: allowed in Null Maiden
  // Vigil, refused in Emperor's Chosen; a Warlord that is no CHARACTER, refused in Null Maiden Vigil too
  { const part = (name, kw, o) => Object.assign({ name, dsKw:kw, kw, facKw:kw, pts:100, warlord:false, enh:[] }, o || {});
    const kc = part('Knight-Centura', ['Infantry', 'Character', 'Faction: Anathema Psykana'], { warlord:true }), ps = part('Prosecutor Squad', ['Infantry', 'Battleline', 'Faction: Anathema Psykana'], { warlord:true });
    said('an ANATHEMA PSYKANA CHARACTER Warlord in Null Maiden Vigil', B.restrictionErrors(D, 'adeptus-custodes', ['null-maiden-vigil'], 'Strike Force', [kc]), []);
    said('an ANATHEMA PSYKANA CHARACTER Warlord in Emperor’s Chosen', B.restrictionErrors(D, 'adeptus-custodes', ['emperors-chosen'], 'Strike Force', [kc]), [AP + ': the list’s Warlord, Knight-Centura, is an ANATHEMA PSYKANA model']);
    said('an ANATHEMA PSYKANA Warlord, no CHARACTER, in Null Maiden Vigil', B.restrictionErrors(D, 'adeptus-custodes', ['null-maiden-vigil'], 'Strike Force', [ps]), [AP + ': the list’s Warlord, Prosecutor Squad, is an ANATHEMA PSYKANA model']);
    // faction (copied): a part whose datasheet holds no keywords, read by its unit's (the unit named); a part with no keywords at all: not checked
    said('a LEGIONS OF EXCESS unit in Coterie of the Conceited (a copied part, its unit’s keywords)', B.restrictionErrors(D, 'emperors-children', ['coterie-of-the-conceited'], 'Strike Force',
      [part('Daemonettes', [], { facKw:['Infantry', 'Faction: Legions of Excess'], facOfUnit:'Daemonettes' })]), [PACT('Pact of Excess', 'LEGIONS OF EXCESS') + C2504 + ': the list includes Daemonettes (attached unit) (LEGIONS OF EXCESS), and none of its detachments states otherwise']);
    said('a unit whose keywords the app does not have in Coterie of the Conceited', B.restrictionErrors(D, 'emperors-children', ['coterie-of-the-conceited'], 'Strike Force', [part('Lord Exultant', [], { facKw:null })]),
      [PACT('Pact of Excess', 'LEGIONS OF EXCESS') + C2504 + ', and the app cannot check this restriction']);
    // armyFaction: no faction of data.js is one of these (an export naming one is "not recognized"); with a test copy whose Thousand Sons
    // are named Scintillating Legions, refused
    const D2 = Object.assign({}, D, { factions:Object.assign({}, D.factions, { 'thousand-sons':Object.assign({}, D.factions['thousand-sons'], { name:'Scintillating Legions' }) }) });
    said('Army Faction SCINTILLATING LEGIONS (a test copy of data.js)', B.restrictionErrors(D2, 'thousand-sons', ['grand-coven'], 'Strike Force', []), [PACT('Pact of Sorcery', 'SCINTILLATING LEGIONS') + ': the list’s Army Faction is SCINTILLATING LEGIONS']);
    said('Army Faction THOUSAND SONS, no SCINTILLATING LEGIONS unit', B.restrictionErrors(D, 'thousand-sons', ['grand-coven'], 'Strike Force', [part('Rubric Marines', ['Infantry', 'Faction: Thousand Sons'])]), []);
  }
  // faction (built): the made-up Cult of Blood list with Bloodletters and Bloodcrushers ("you cannot select BLOOD LEGIONS as your Army
  // Faction", Core Rules 25.04): refused; Big demons baby, BLOOD LEGIONS units in Khorne Daemonkin ("You can include the BLOOD LEGIONS
  // units in your army."): builds
  if(fs.existsSync(path.join(MD, 'cult-of-blood-helbrute.json')))
    refused('World Eaters in Cult of Blood with Bloodletters and Bloodcrushers (made up)', mk(M('cult-of-blood-helbrute.json')),
      [PACT('Pact of Blood', 'BLOOD LEGIONS') + C2504 + ': the list includes Bloodletters and Bloodcrushers (BLOOD LEGIONS), and none of its detachments states otherwise']);
  if(L('big-demons-baby')) accepted('World Eaters, BLOOD LEGIONS units in Khorne Daemonkin (Pact of Blood’s exception)', mk(clone(L('big-demons-baby'))));
  // the allies rules (data.js RULES, FACTIONS[…].allies), their numbers only (the owner's decision, 8 Dec 2026: "Check caps only"; the
  // opening "every model" condition deliberately not checked): Infernal lance (45 pts of LEGIONES DAEMONICA units, one BATTLELINE NURGLE
  // unit) and Navigator sounds op (one AGENTS OF THE IMPERIUM CHARACTER unit) build; one refusal per cap
  const DP = 'list not imported: GW’s Legiones Daemonica army rule Daemonic Pact says “';
  const AA = 'list not imported: GW’s Imperial Agents army rule Assigned Agents says “If your Army Faction is not AGENTS OF THE IMPERIUM, but every model in your army has the IMPERIUM keyword, you can include AGENTS OF THE IMPERIUM units in your army even if they do not have the Faction keyword you selected in the Select Army Faction step. In this case, the maximum number of AGENTS OF THE IMPERIUM units you can include in your army depends on the battle size, as shown below. Incursion: RETINUE units 1, CHARACTER units 1, REQUISITIONED units 1; Strike Force: RETINUE units 2, CHARACTER units 2, REQUISITIONED units 1; Onslaught: RETINUE units 3, CHARACTER units 3, REQUISITIONED units 2”';
  if(L('infernal-lance')){
    accepted('Chaos Knights Infernal lance, Nurglings by Daemonic Pact (copied)', mk(clone(L('infernal-lance'))));
    // cap: both Knight Ruinators out, twelve more Nurglings in (520 pts of LEGIONES DAEMONICA units at GW's 40 pts of 9 Dec 2026, Strike Force's 500)
    const j = clone(L('infernal-lance')); drop(j, 'Knight Ruinator'); drop(j, 'Knight Ruinator'); for(let i = 0; i < 12; i++) add(j, byName(j, 'Nurglings'), 'nurg' + i);
    refused('Infernal lance with 520 pts of LEGIONES DAEMONICA units (copied)', mk(j), [DP + 'If every model from your army has the CHAOS KNIGHTS or HERETIC ASTARTES keyword, you can include LEGIONES DAEMONICA units in your army, even if they do not have the Faction keyword you selected in the Select Army Faction step. The combined points cost of such units you can include depends on your battle size, as shown below. Incursion: Up to 250 pts; Strike Force: Up to 500 pts; Onslaught: Up to 750 pts”: the list’s LEGIONES DAEMONICA units cost 520 pts, over Strike Force’s 500 (' + Array(13).fill('Nurglings 40').join(', ') + ')']);
    // ratio (no other LEGIONES DAEMONICA datasheet a Chaos Knights list can name: two Beasts of Nurgle given as parts): two non-BATTLELINE
    // NURGLE units to one BATTLELINE
    const a = D.armies.find(x => x.id === 'infernal-lance'), bon = () => ({ name:'Beast of Nurgle', dsKw:[], kw:['Beast', 'Chaos', 'Daemon', 'Nurgle', 'Faction: Legiones Daemonica'], facKw:['Beast', 'Chaos', 'Daemon', 'Nurgle', 'Faction: Legiones Daemonica'], pts:65, warlord:false, enh:[] });
    said('Infernal lance’s units with two Beasts of Nurgle (parts given)', B.restrictionErrors(D, 'chaos-knights', a.detachments, a.battleSize, B.armyParts(D, a).concat([bon(), bon()])),
      [DP + 'In addition, for each of the following keywords, the number of non-BATTLELINE units with that keyword you include in this way cannot be greater than the number of BATTLELINE units with that keyword you include in this way: KHORNE; TZEENTCH; NURGLE; SLAANESH”: the list has 2 non-BATTLELINE NURGLE units (Beast of Nurgle and Beast of Nurgle) to 1 BATTLELINE (Nurglings)']);
  }
  if(L('navigator-sounds-op-ngl')){
    accepted('Imperial Knights Navigator sounds op, a Navigator by Assigned Agents (copied)', mk(clone(L('navigator-sounds-op-ngl'))));
    // count: the Knight Destrier out, two more Navigators in (3 CHARACTER units, Strike Force's 2)
    const j = clone(L('navigator-sounds-op-ngl')); drop(j, 'Knight Destrier'); for(let i = 0; i < 2; i++) add(j, byName(j, 'Navigator'), 'nav' + i);
    refused('Navigator sounds op with three Navigators (copied)', mk(j), [AA + ': the list has 3 AGENTS OF THE IMPERIUM CHARACTER units (Navigator, Navigator and Navigator), over Strike Force’s 2']);
    // a unit with two of the kinds (RETINUE and CHARACTER): not checked
    const a = D.armies.find(x => x.id === 'navigator-sounds-op-ngl'), kw = ['Infantry', 'Character', 'Retinue', 'Imperium', 'Faction: Agents of the Imperium'];
    said('an AGENTS OF THE IMPERIUM unit both RETINUE and CHARACTER (a part given)', B.restrictionErrors(D, 'imperial-knights', a.detachments, a.battleSize, [{ name:'Agent', dsKw:kw, kw, facKw:kw, pts:50, warlord:false, enh:[] }]),
      [AA + ', and the app cannot check this restriction']);
  }
}

/* 7. the factions whose lists left the app (11 Dec 2026, the owner's "ship lists first") and have no catalogue yet: a phone import of any of them (WH_IMPORT.make on
   this data.js, the app's own path) refused with one message that names the faction and says it is not in the app yet; no crash, nothing
   built. Their exports are the test-only fixtures (verify/sources/fixtures/nr-json) */
{ const IN_APP = 'Adeptus Custodes, Adeptus Mechanicus, Chaos Daemons, Chaos Knights, Chaos Space Marines, Dark Angels, Emperor’s Children, Grey Knights, Imperial Knights, Necrons, Orks, Thousand Sons, Tyranids, Ultramarines and World Eaters';
  ok(and(Object.values(DL.factions).map(f => f.name).sort()) === IN_APP, 'the factions the app imports are ' + IN_APP + ': got ' + and(Object.values(DL.factions).map(f => f.name).sort()));
  // (Emperor's Children back with its catalogue since 20 Dec 2026: its fixture export, defilers-and-friends, is held in 7b''''')
  // (Necrons back with its catalogue since 20 Dec 2026: its fixture export, u-w0t-m8, is held in 7b'''''' and is the built-in list again)
  // (Adeptus Mechanicus back with its catalogue since 20 Dec 2026: its fixture export, purge-goes-the-foe, is held in 7b''''''')
  // (Orks back with its catalogue since 21 Dec 2026: its fixture exports, shooty and simple-but-effective, are held in 7b'''''''')
  // (Ultramarines back with its catalogue since 21 Dec 2026: its fixture export, nerf-when, is held in 7b''''''''')
  // (Grey Knights with its catalogue since 21 Dec 2026, none of the owner's lists: a friend's export, templars-of-titan, is held in 7b-friend)
  for(const [id, fac] of []){
    const want = ['faction ' + fac + ' is not in the app yet: the app imports ' + IN_APP + ' lists'];
    let r; try { r = I.make(JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/fixtures/nr-json', id + '.json'), 'utf8')), DL, { id:'local-test', date:DATE }); } catch(e){ r = { ok:false, errors:['crashed: ' + e.message] }; }
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'not in the app yet: ' + id + ' (' + fac + '): want ' + JSON.stringify(want) + ', got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('not in the app yet: ' + id + ' → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); } }

/* 7b. a faction back with its 9 Dec 2026 catalogue: its fixture exports (the owner's lists of 11 Dec, test-only) imported on this data.js, as
   the phone does (the ids are data.js NR_IDS, learned for good from every export of the owner's: verify/sources/nr-ids.json): each builds
   at GW's points, or is refused naming the rule. Imperial Knights: 6-bigs (Freeblade Company) builds at 2000 pts; 4-megas-and-a-destrier
   has no Warlord; navigator-sounds-op-ngl's Navigator is an allied Imperial Agents unit (Assigned Agents), of which the app has no datasheets */
const FXEXP = id => JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/fixtures/nr-json', id + '.json'), 'utf8'));
const impOn = (DX, j) => { try { return I.make(I.slim(j), DX, { id:'local-test', date:DATE, builtIn:true }); } catch(e){ return { ok:false, errors:['crashed: ' + e.message] }; } };
{ for(const [id, want] of [['6-bigs', 2000],
    ['4-megas-and-a-destrier', ['warlord not recognized: no unit is the Warlord (Core Rules 25.04, Select Units: select one CHARACTER unit to be your Warlord’s unit)']],
    ['navigator-sounds-op-ngl', ['unit Navigator not imported: an allied unit of Imperial Agents (the Imperial Knights army may include it by Assigned Agents), and the app has no Imperial Agents datasheets yet']]]){
    const r = impOn(DL, FXEXP(id));
    if(typeof want === 'number') ok(r.ok && r.army.pointsUsed === want, 'catalogue import: ' + id + ' builds at ' + want + ' pts: ' + JSON.stringify(r.ok ? r.army.pointsUsed : r.errors));
    else ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'catalogue import: ' + id + ' refused, named: want ' + JSON.stringify(want) + ', got ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('catalogue import (Imperial Knights, 9 Dec): ' + id + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); } }

/* 7b'. every Imperial Knights detachment read (13 Dec 2026): 6-bigs moved to each (its detachment and Force Disposition by name, its
   enhancements left out) builds at 2000 pts; in Questor Forgepact (since 20 Dec 2026, the Adeptus Mechanicus catalogue back) the units
   Mechanicus Allies names are built from that catalogue (a Tech-Priest Dominus and Skitarii Rangers, a Knight Destrier out), over its 500
   points refused quoting it, and a unit it does not name (a Tech-Priest Enginseer), or a Tech-Priest Dominus in another detachment, not
   recognized; Spearhead-At-Arms taken with Throne-Bonded Outriders is refused, both named (UNIQUE: ARMIGERS, Spearhead-At-Arms' from GW's
   points page) */
{ const IKF = DL.factions['imperial-knights'], walkS = (s, f) => { f(s); (s.selections || []).forEach(c => walkS(c, f)); };
  const moved = dk => { const j = FXEXP('6-bigs'), F0 = j.roster.forces[0], d = IKF.detachments[dk];
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){
      if(/^Detachments?$/.test(t.name)) for(const c of t.selections) { c.name = d.name; c.entryId = 'test::det-' + dk; }
      if(t.name === 'Force Disposition') for(const c of t.selections) { c.name = d.dispositions[0]; c.entryId = 'test::disp-' + dk; } }
    for(const s of F0.selections) walkS(s, x => { x.selections = (x.selections || []).filter(c => !/Enhancement/.test(String(c.group || ''))); });
    return j; };
  for(const dk of Object.keys(IKF.detachments).filter(k => k !== 'freeblade-company')){
    const r = impOn(DL, moved(dk));
    ok(r.ok && r.army.pointsUsed === 2000 && JSON.stringify(r.army.detachments) === JSON.stringify([dk]), 'Imperial Knights ' + dk + ': 6-bigs in it builds at 2000 pts: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, r.army.detachments] : r.errors));
    report.push('Imperial Knights detachment read: ' + dk + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
  // (the Adeptus Mechanicus units as New Recruit exports them, with their GW datasheets' names and wargear, in a list moved to a detachment
  // with one or more of its Knights out)
  { let n = 0; const nid = () => 'ma' + (++n), sl = x => String(x).toLowerCase().replace(/\W+/g, '-'), AM = [{ name:'Faction: Adeptus Mechanicus' }];
    const wpn = (name, k) => ({ id:nid(), name, type:'upgrade', number:k || 1, entryId:'test::' + sl(name) });
    const model = (name, k, ws) => ({ id:nid(), name, type:'model', number:k, entryId:'test::m-' + sl(name), selections:ws.map(w => wpn(w, k)) });
    const dom = () => ({ id:nid(), name:'Tech-Priest Dominus', type:'model', number:1, entryId:'test::u-tpd', costs:[{ name:'pts', value:60 }], categories:AM.concat([{ name:'Character' }]), selections:['Macrostubber', 'Volkite blaster', 'Omnissian axe'].map(w => wpn(w)) });
    const eng = () => ({ id:nid(), name:'Tech-Priest Enginseer', type:'model', number:1, entryId:'test::u-tpe', costs:[{ name:'pts', value:65 }], categories:AM.concat([{ name:'Character' }]), selections:['Mechanicus pistol', 'Omnissian axe', 'Servo arm'].map(w => wpn(w)) });
    const rng = () => ({ id:nid(), name:'Skitarii Rangers', type:'unit', number:1, entryId:'test::u-rng', costs:[{ name:'pts', value:85 }], categories:AM.concat([{ name:'Battleline' }]), selections:[model('Skitarii Ranger Alpha', 1, ['Galvanic rifle', 'Close combat weapon']), model('Skitarii Ranger', 9, ['Galvanic rifle', 'Close combat weapon'])] });
    const fp = (dk, drop, add) => { const j = moved(dk), F0 = j.roster.forces[0]; for(const d of drop) F0.selections.splice(F0.selections.findIndex(x => x.name === d), 1); F0.selections.push(...add()); return impOn(DL, j); };
    const QF = 'Mechanicus Allies: You can include TECH-PRIEST DOMINUS/TECH-PRIEST MANIPULUS/MARSHAL/RANGERS/VANGUARD units in your army (see Codex: Adeptus Mechanicus). The combined points value of such units cannot exceed 500 points.';
    const r = fp('questor-forgepact', ['Knight Destrier'], () => [dom(), rng()]), am = r.ok ? r.army.units.filter(u => (u.kw || []).includes('Faction: Adeptus Mechanicus')) : [];
    ok(r.ok && JSON.stringify(am.map(u => u.id + ' ' + u.pts)) === JSON.stringify(['tech-priest-dominus 60', 'skitarii-rangers 85']) && am.every(u => (u.abilities || []).some(a => a.name === (u.id === 'skitarii-rangers' ? 'Objective Scouted' : 'Lord of the Machine Cult'))),
      'Questor Forgepact with a Tech-Priest Dominus and Skitarii Rangers (Mechanicus Allies) built from the Adeptus Mechanicus catalogue: ' + JSON.stringify(r.ok ? r.army.units.map(u => u.id + ' ' + u.pts + ' ' + (u.kw || []).filter(k => /^Faction/.test(k)).join('/')) : r.errors));
    const r2 = fp('questor-forgepact', ['Knight Paladin', 'Knight Paladin'], () => [dom(), rng(), rng(), rng(), rng(), rng(), rng()]);
    ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(['detachment Questor Forgepact not imported: GW’s rule says “' + QF + '”: the list’s TECH-PRIEST DOMINUS/TECH-PRIEST MANIPULUS/MARSHAL/RANGERS/VANGUARD units cost 570 pts, over 500 (Tech-priest Dominus 60, Skitarii Rangers 85, Skitarii Rangers 85, Skitarii Rangers 85, Skitarii Rangers 85, Skitarii Rangers 85, Skitarii Rangers 85)']),
      'Questor Forgepact with 570 pts of Mechanicus Allies refused, quoting it: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
    const r3 = fp('questor-forgepact', ['Knight Destrier'], () => [eng()]), r4 = fp('valourstrike-lance', ['Knight Destrier'], () => [dom()]);
    ok(!r3.ok && JSON.stringify(r3.errors) === JSON.stringify(['unit Tech-Priest Enginseer not recognized (no datasheet of the Imperial Knights catalogue is exactly this: none a known export has shown under this id, and not exactly one of this name)'])
      && !r4.ok && JSON.stringify(r4.errors) === JSON.stringify(['unit Tech-Priest Dominus not recognized (no datasheet of the Imperial Knights catalogue is exactly this: none a known export has shown under this id, and not exactly one of this name)']),
      'a Tech-Priest Enginseer in Questor Forgepact (Mechanicus Allies does not name it) and a Tech-Priest Dominus in Valourstrike Lance not recognized: ' + JSON.stringify([r3.ok ? 'imported' : r3.errors, r4.ok ? 'imported' : r4.errors]));
    report.push('Imperial Knights Questor Forgepact, Mechanicus Allies: ' + [r, r2, r3, r4].map(x => x.ok ? 'IMPORTED ' + x.army.pointsUsed + ' pts' : x.errors[0]).join(' | ')); }
  // (Spearhead-At-Arms with Throne-Bonded Outriders: both UNIQUE: ARMIGERS, the one by its rule's words, the other by GW's points page)
  { const j2 = moved('spearhead-at-arms'), T = j2.roster.forces[0].selections.find(x => x.type === 'upgrade' && /^Detachments?$/.test(x.name));
    T.selections.push(Object.assign(clone(T.selections[0]), { id:'det2', name:IKF.detachments['throne-bonded-outriders'].name, entryId:'test::det-throne-bonded-outriders' }));
    const r2 = impOn(DL, j2);
    ok(!r2.ok && r2.errors.some(e => /^detachment Spearhead-At-Arms not imported: GW’s points page \(Imperial Knights\) prints “UNIQUE: ARMIGERS” for it: the list also has Throne-Bonded Outriders/.test(e)) && r2.errors.some(e => /^detachment Throne-Bonded Outriders not imported: GW’s rule says “This detachment has the ARMIGERS tag/.test(e)),
      'Spearhead-At-Arms with Throne-Bonded Outriders refused, both named (UNIQUE: ARMIGERS): ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
    report.push('Imperial Knights ARMIGERS tag: Spearhead-At-Arms + Throne-Bonded Outriders → ' + (r2.ok ? 'imported' : r2.errors.join('; '))); } }

/* 7b''. Chaos Knights back with its 9 Dec 2026 catalogue (13 Dec 2026): infernal-lance as exported is refused at its allied Nurglings
   (Legiones Daemonica by Daemonic Pact: the app has their datasheets but does not build an allied unit into a list yet); woof-woof as
   exported builds at 2000 pts (Snarling Rivalry's [IGNORES COVER] on the War Dog Executioners' weapons named by its confirmed box); the War Dogs of woof-woof in Houndpack Lance alone (no
   Executioners, no enhancements) build at 2000 pts, the three units New Recruit marks "Houndpack Lance Character" CHARACTERs by Marked Prey's
   "select three WAR DOG units"; two marked, or the Warlord unmarked, refused, named; a DAMNED unit in Iconoclast Fiefdom refused naming
   Wretched Thralls (since 14 Dec 2026 the app has the Chaos Space Marines datasheets, and says it does not import such a unit yet) */
{ const CKF = DL.factions['chaos-knights'], walkS = (s, f) => { f(s); (s.selections || []).forEach(c => walkS(c, f)); }, ck = require('./derive').ckHash;
  { const r = impOn(DL, FXEXP('infernal-lance')), want = ['unit Nurglings not imported: an allied unit of Legiones Daemonica (the Chaos Knights army may include it by Daemonic Pact), and the app does not import allied units into a list yet'];
    ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(want), 'catalogue import: infernal-lance refused at its Nurglings: ' + JSON.stringify(r.ok ? 'imported' : r.errors));
    report.push('catalogue import (Chaos Knights, 9 Dec): infernal-lance → ' + (r.ok ? 'IMPORTED' : r.errors.join('; '))); }
  // (Snarling Rivalry's box, the [IGNORES COVER] it gives the Executioners' weapons, confirmed by the two-reader rule since 8e065e6)
  { const e = CKF.detachments['hunting-warpack'].enhancements.find(x => x.name === 'Snarling Rivalry'), key = 'a|' + ck(e.name + '\n' + e.text);
    const confirmed = (((DL.agree || {}).boxes || {})[key] || {}).b, r = impOn(DL, FXEXP('woof-woof'));
    ok(JSON.stringify(confirmed) === JSON.stringify(['A']) && r.ok && r.army.pointsUsed === 2000, 'catalogue import: woof-woof builds at 2000 pts (Snarling Rivalry’s box confirmed): ' + JSON.stringify([confirmed, r.ok ? r.army.pointsUsed : r.errors]));
        // (Marked Prey's three marked units: the CHARACTER keyword and the Strategic Commander army rule, as GW's bullet gives them; the
    // Warlord War Dog Brigand with both, so its "+1CP" line (Strategic Commander: "if a model with this ability is your WARLORD, gain 1CP") holds)
    { const wl = r.ok && r.army.units.find(x => x.warlord), sc = r.ok ? r.army.units.filter(x => (x.rules || []).includes('Strategic Commander') && (x.kw || []).includes('Character')) : [];
      ok(wl && wl.name === 'War Dog Brigand' && (wl.kw || []).includes('Character') && (wl.rules || []).includes('Strategic Commander') && sc.length === 3,
        'woof-woof: its Warlord War Dog Brigand and the other two marked War Dogs have CHARACTER and Strategic Commander: ' + JSON.stringify(r.ok ? [wl && wl.name, wl && wl.kw, wl && wl.rules, sc.length] : r.errors)); }
    report.push('catalogue import (Chaos Knights, 9 Dec): woof-woof → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
  const dogs = (dk, f) => { const j = FXEXP('woof-woof'), F0 = j.roster.forces[0], d = CKF.detachments[dk];
    F0.selections = F0.selections.filter(s => s.name !== 'War Dog Executioner');
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){
      if(/^Detachments?$/.test(t.name)) t.selections = [Object.assign(t.selections[0], { name:d.name, entryId:'test::det-' + dk })];
      if(t.name === 'Force Disposition') for(const c of t.selections) { c.name = d.dispositions[0]; c.entryId = 'test::disp-' + dk; } }
    for(const s of F0.selections) walkS(s, x => { x.selections = (x.selections || []).filter(c => !/Enhancement/.test(String(c.group || ''))); });
    if(f) f(F0.selections); return j; };
  const MARK = 'Houndpack Lance Character', marked = ss => ss.filter(s => (s.selections || []).some(c => c.name === MARK));
  { const r = impOn(DL, dogs('houndpack-lance'));
    ok(r.ok && r.army.pointsUsed === 2000 && JSON.stringify(r.army.detachments) === JSON.stringify(['houndpack-lance']), 'Houndpack Lance: woof-woof’s War Dogs, three marked, build at 2000 pts: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, r.army.detachments] : r.errors)); }
  { const r = impOn(DL, dogs('houndpack-lance', ss => { const m = marked(ss).find(s => !(s.selections || []).some(c => c.name === 'Warlord')); m.selections = m.selections.filter(c => c.name !== MARK); }));
    ok(!r.ok && r.errors.includes('detachment Houndpack Lance not imported: GW’s rule says “When mustering your army, select three WAR DOG units from your army. Until the end of the battle, those units have the CHARACTER keyword and the Strategic Commander army rule.”, and the export marks 2 units “Houndpack Lance Character”'),
      'Houndpack Lance with two units marked refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors)); }
  { const r = impOn(DL, dogs('houndpack-lance', ss => { const w = ss.find(s => (s.selections || []).some(c => c.name === 'Warlord')); w.selections = w.selections.filter(c => c.name !== MARK);
      const o = ss.find(s => s.name === 'War Dog Brigand' && s !== w && !marked(ss).includes(s)); o.selections.push({ id:'mk', name:MARK, type:'upgrade', number:1, entryId:'test::mark', selections:[] }); }));
    ok(!r.ok && r.errors.some(e => /^warlord War Dog Brigand not imported: GW’s detachment Houndpack Lance says “When mustering your army, select three WAR DOG units/.test(e) && /the export does not mark War Dog Brigand as selected/.test(e)),
      'Houndpack Lance with its Warlord unmarked refused, named: ' + JSON.stringify(r.ok ? 'imported' : r.errors)); }
  { const r = impOn(DL, dogs('iconoclast-fiefdom', ss => { ss.push({ id:'cm', name:'Cultist Mob', type:'unit', number:1, entryId:'test::cultist-mob', costs:[{ name:'pts', value:50 }], categories:[{ name:'Faction: Chaos Space Marines' }, { name:'Damned' }, { name:'Infantry' }], selections:[] }); }));
    ok(!r.ok && r.errors.includes('unit Cultist Mob not imported: Iconoclast Fiefdom’s Wretched Thralls lets it in (“You can include DAMNED units in your army (see Codex: Chaos Space Marines). The combined points cost of such units cannot exceed 500 points.”), and the app does not import a unit of another army it lets in yet (it has the Chaos Space Marines datasheets)'),
      'Iconoclast Fiefdom with a DAMNED unit refused, naming Wretched Thralls: ' + JSON.stringify(r.ok ? 'imported' : r.errors)); }
}

/* 7b'''. Thousand Sons back with its 9 Dec 2026 catalogue (13 Dec 2026): its two fixture exports (the owner's lists of 11 Dec) recognised
   unit by unit and model by model (New Recruit's names, "Rubric Marine w/ soulreaper cannon", learned from these exports), each refused only
   for values a rule changes that the app cannot name yet (enhancement boxes the two-reader rule does not confirm, New Recruit's
   pre-9-Dec values: refused, never guessed); a SCINTILLATING LEGIONS unit outside Changehost of Deceit refused by Pact of Sorcery */
{ for(const id of ['pubstomper', 'mucho-mutantes']){ const r = impOn(DL, FXEXP(id));
    ok(!r.ok && r.errors.length && r.errors.every(e => / is changed by a rule the app cannot name: not imported$/.test(e)), 'catalogue import: ' + id + ' recognised in full, refused only at values a rule changes: ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => !/ is changed by a rule the app cannot name/.test(e))));
    report.push('catalogue import (Thousand Sons, 9 Dec): ' + id + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  // (Pact of Sorcery on its parts, as the builder reads a list: a SCINTILLATING LEGIONS unit outside Changehost of Deceit refused, inside it let in)
  const B = require(path.join(ROOT, 'builder.js')), part = (name, kw) => ({ name, dsKw:kw, kw, facKw:kw, pts:100, warlord:false, enh:[] });
  const ts = part('Rubric Marines', ['Infantry', 'Rubric Marines', 'Faction: Thousand Sons']), ph = part('Pink Horrors', ['Infantry', 'Pink Horrors', 'Faction: Scintillating Legions']);
  const e1 = B.restrictionErrors(DL, 'thousand-sons', ['grand-coven'], 'Strike Force', [ts, ph]), e2 = B.restrictionErrors(DL, 'thousand-sons', ['changehost-of-deceit'], 'Strike Force', [ts, ph]);
  ok(e1.some(e => /Pact of Sorcery/.test(e) && /Pink Horrors/.test(e)) && !e2.some(e => /Pact of Sorcery/.test(e)), 'Thousand Sons: Pink Horrors refused by Pact of Sorcery in Grand Coven, let in by Changehost of Deceit: ' + JSON.stringify([e1, e2])); }

/* 7b''''. Chaos Space Marines back with its 9 Dec 2026 catalogue (14 Dec 2026): its fixture export (the owner's list of 11 Dec, Cult of the
   Arkifane and Devotees of Destruction) recognised unit by unit and model by model (New Recruit's "Cultist w/ autopistol and brutal assault
   weapon", "Havoc w/ lascannon", "Legionary w/ voice eater"), the Nemesis Claw's options read ("(duplicates are not allowed)"), refused only
   for values a rule changes that the app cannot name yet (boxes the two-reader rule does not confirm: Rain of Ruin's [HEAVY], Soul Forge
   Boons' 5+ InSv; New Recruit's pre-9-Dec values); Pactbound Zealots' Marks of Chaos read and held; the Nemesis Claw led by a Dark
   Apostle with a Master of Executions (Support since 9 Dec 2026) */
{ { const r = impOn(DL, FXEXP('fellhammer-siege-task-force'));
    ok(!r.ok && r.errors.length && r.errors.every(e => / is changed by a rule the app cannot name: not imported$/.test(e)), 'catalogue import: fellhammer-siege-task-force recognised in full, refused only at values a rule changes: ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => !/ is changed by a rule the app cannot name/.test(e))));
    report.push('catalogue import (Chaos Space Marines, 9 Dec): fellhammer-siege-task-force → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  // (a leader by the bodyguard's ATTACHED UNIT ability: Nemesis Claw's "If a CHARACTER unit from your army with the Leader ability (excluding
  // EPIC HEROes) can be attached to a LEGIONARIES unit, it can be attached to this unit instead." On a test copy whose Dark Apostle lists no
  // NEMESIS CLAW, the export's Dark Apostle + Master of Executions + Nemesis Claw is still attached (its list names LEGIONARIES), as the
  // Red Corsairs Reave-Captain leads one; with LEGIONARIES gone too, refused, naming Core Rules 19.01)
  { const lead = t => { const D2 = JSON.parse(JSON.stringify(DL)); D2.buildIndex = DL.buildIndex; D2.nrIds = DL.nrIds; const ab = D2.datasheets['chaos-space-marines/dark-apostle'].abilities.find(x => x.name === 'Leader'); ab.text = t; return impOn(D2, FXEXP('fellhammer-siege-task-force')); };
    const att = r => (r.errors || []).filter(e => /^leader attachment Dark Apostle \+ Nemesis Claw/.test(e));
    const r1 = lead('This model can be attached to the following units: ACCURSED CULTISTS, CHOSEN, CULTIST MOB, LEGIONARIES, NEGAVOLT CULTISTS, RED CORSAIRS RAIDERS');
    const r2 = lead('This model can be attached to the following units: ACCURSED CULTISTS, CHOSEN, CULTIST MOB, NEGAVOLT CULTISTS, RED CORSAIRS RAIDERS');
    ok(!att(r1).length && att(r2).length === 1 && /Core Rules 19\.01/.test(att(r2)[0]), 'Chaos Space Marines: a Leader of LEGIONARIES joins a Nemesis Claw by its ATTACHED UNIT ability; without LEGIONARIES, refused: ' + JSON.stringify([att(r1), att(r2)]));
    const B0 = require(path.join(ROOT, 'builder.js')), RC = DL.datasheets['chaos-space-marines/red-corsairs-reave-captain'], NC = DL.datasheets['chaos-space-marines/nemesis-claw'];
    report.push('Attached Unit: Red Corsairs Reave-Captain (Leader: ' + RC.abilities.find(x => x.name === 'Leader').text.replace(/^[^:]*: /, '') + ') + Nemesis Claw by “' + NC.abilities.find(x => x.name === 'Attached Unit').text.replace(/\*\*/g, '') + '”'); }
  const B = require(path.join(ROOT, 'builder.js')), part = (name, kw) => ({ name, dsKw:kw, kw, facKw:kw, pts:100, warlord:false, enh:[] });
  const leg = part('Legionaries', ['Infantry', 'Battleline', 'Legionaries', 'Faction: Heretic Astartes']);
  // (Pactbound Zealots' Marks of Chaos (14 Dec 2026, the owner's request): the mark each unit's export notes, "Marks of Chaos" / "Nurgle", is
  // its keyword; an export of the owner's list moved to the detachment (its units whose values its old detachments changed left out) imports
  // with its marks shown; a unit with none noted is refused, quoting "you must select one for that unit and note it on your Army Roster"; a
  // PSYKER with KHORNE selected and a leader whose mark is not its bodyguard's are refused, quoting the Restrictions; Veterans of the Long War
  // is not affected)
  { const pz = (marks, det) => { const j = FXEXP('fellhammer-siege-task-force'), F0 = j.roster.forces[0], walkS = (x, f) => { f(x); (x.selections || []).forEach(c => walkS(c, f)); };
      F0.selections = F0.selections.filter(x => !['Dark Apostle', 'Master of Executions', 'Nemesis Claw', 'Warpsmith', 'Havocs', 'Obliterators', 'Chaos Predator Annihilator', 'Chaos Predator Destructor', 'Chaos Vindicator'].includes(x.name));
      for(const t of F0.selections.filter(x => x.type === 'upgrade')) if(/^Detachments?$/.test(t.name)) t.selections = [Object.assign({}, t.selections[0], { name:det || 'Pactbound Zealots', entryId:'test::det-' + (det || 'pz') })];
      if(det) for(const t of F0.selections.filter(x => x.type === 'upgrade' && x.name === 'Force Disposition')) t.selections = [Object.assign({}, t.selections[0], { name:'Take and Hold', entryId:'test::disp-th' })];
      for(const x of F0.selections) walkS(x, y => { y.selections = (y.selections || []).filter(c => !/Enhancement/.test(String(c.group || ''))); });
      F0.selections.filter(x => x.type !== 'upgrade').forEach((x, i) => { const m = marks(x.name); if(m) (x.selections = x.selections || []).push({ id:'mk' + i, name:m, type:'upgrade', number:1, group:'Marks of Chaos', entryId:'test::mark-' + m.toLowerCase() }); });
      return impOn(DL, j); };
    const r1 = pz(n => n === 'Vashtorr the Arkifane' ? null : 'Nurgle'), shown = r1.ok ? r1.army.units.filter(u => (u.kw || []).includes('Nurgle')).map(u => u.name) : [];
    ok(r1.ok && JSON.stringify(shown) === JSON.stringify(['Lord Discordant on Helstalker', 'Cultist Mob', 'Forgefiend', 'Maulerfiend']) && r1.army.units.filter(u => u.kw).every(u => u.name === 'Vashtorr the Arkifane' || /Nurgle comes from Marks of Chaos/.test(u.kwNote || '')),
      'Pactbound Zealots: the export with its marks imports, NURGLE shown on its units (Vashtorr the Arkifane, an EPIC HERO, none): ' + JSON.stringify(r1.ok ? shown : r1.errors));
    report.push('Pactbound Zealots (marks noted): ' + (r1.ok ? r1.army.units.map(u => u.name + ((u.kw || []).includes('Nurgle') ? ' [NURGLE]' : '')).join(', ') : r1.errors.join('; ')));
    const r2 = pz(n => n === 'Vashtorr the Arkifane' || n === 'Cultist Mob' ? null : 'Nurgle');
    ok(!r2.ok && r2.errors.length === 1 && /you must select one for that unit and note it on your Army Roster/.test(r2.errors[0]) && /for Cultist Mob$/.test(r2.errors[0]), 'Pactbound Zealots: the Cultist Mob with no mark noted refused, quoting the rule: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
    report.push('Pactbound Zealots (no mark on the Cultist Mob): ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
    const r3 = pz(n => n === 'Vashtorr the Arkifane' ? null : n === 'Cultist Mob' ? 'Nurgle' : 'Mark of Khorne');
    ok(r3.ok, 'Pactbound Zealots: "Mark of Khorne" read as KHORNE: ' + JSON.stringify(r3.ok ? r3.army.units.map(u => (u.kw || []).filter(k => /Khorne|Nurgle/.test(k))) : r3.errors));
    // (a mark noted where GW has none selected: on an EPIC HERO, Vashtorr the Arkifane, refused quoting "if that unit is not an EPIC HERO";
    // in a list outside Pactbound Zealots, Veterans of the Long War, refused naming the rule, not dropped)
    const r4 = pz(() => 'Nurgle');
    ok(!r4.ok && r4.errors.length === 1 && /if that unit is not an EPIC HERO and does not already have one of the following keywords/.test(r4.errors[0]) && /notes NURGLE for Vashtorr the Arkifane, an EPIC HERO$/.test(r4.errors[0]),
      'Pactbound Zealots: NURGLE noted on Vashtorr the Arkifane (EPIC HERO) refused, quoting the rule: ' + JSON.stringify(r4.ok ? 'imported' : r4.errors));
    const r5 = pz(n => n === 'Vashtorr the Arkifane' ? null : 'Nurgle', 'Veterans of the Long War');
    ok(!r5.ok && r5.errors.length === 4 && r5.errors.every(e => /^option Nurgle on unit .+ not imported: a Mark of Chaos, which only Pactbound Zealots’ Marks of Chaos has a unit select \(“When mustering your army/.test(e) && /the list’s detachments are not Pactbound Zealots$/.test(e)),
      'Veterans of the Long War: a noted mark refused, naming Marks of Chaos: ' + JSON.stringify(r5.ok ? 'imported' : r5.errors));
    report.push('Marks noted where GW has none selected: ' + (r4.ok ? 'IMPORTED' : r4.errors[0].slice(-60)) + ' · ' + (r5.ok ? 'IMPORTED' : r5.errors[0]));
    // (the Heretic Astartes Daemon Prince's Daemonic Allegiance, "When you select this model to include in your army, you must select one of
    // the keywords below." (Khorne, Tzeentch, Nurgle, Slaanesh): read from the export, an Allegiance-group selection or the god category, as
    // New Recruit exports the Chaos Daemons prince (the-exiled-legion's, its model taken here, named for the Chaos Space Marines datasheet):
    // its keyword, shown; a KHORNE prince noted NURGLE in Pactbound Zealots refused ("of its own"); a KHORNE prince given Conduit of Chaos
    // ("(excluding KHORNE models)") refused; a prince with none refused, quoting GW)
    { const dp0 = (() => { let m = null; const w = x => { for(const c of x.selections || []){ if(c.name === 'Daemon Prince of Chaos' && c.type === 'model') m = c; w(c); } }; w(FXEXP('the-exiled-legion').roster.forces[0]); return m; })();
      // (the export's values as New Recruit prints them, its Khorne Allegiance's hellforged S 10 / 8, unless sv gives others: a Nurgle
      // prince's export, GW's base S 8 / 6 and T as given)
      const dp = (how, enh, god, sv, T) => { god = god || 'Khorne'; const m = JSON.parse(JSON.stringify(dp0)); m.id = 'hadp'; m.name = 'Heretic Astartes Daemon Prince'; m.entryId = 'test::hadp';
        m.categories = ['Faction: Heretic Astartes', 'Monster', 'Character', 'Chaos', 'Daemon', 'Heretic Astartes Daemon Prince'].concat(how === 'category' ? [god] : []).map(n => ({ name:n }));
        m.selections = m.selections.filter(c => !/Enhancement/.test(String(c.group || '')) && (how === 'group' || c.group !== 'Allegiance'));
        for(const c of m.selections) if(c.group === 'Allegiance') c.name = god;
        // (its profile named for this datasheet, the Chaos Daemons prince's abilities left out)
        m.profiles = (m.profiles || []).filter(x => x.name === 'Daemon Prince of Chaos').map(x => Object.assign({}, x, { name:'Heretic Astartes Daemon Prince' }));
        if(T) for(const x of m.profiles) for(const z of x.characteristics || []) if(z.name === 'T') z.$text = T;
        if(sv) for(const c of m.selections) for(const x of c.profiles || []){ const v = sv[(/ - (strike|sweep)$/.exec(x.name) || [])[1]]; if(v) for(const z of x.characteristics) if(z.name === 'S') z.$text = v; }
        if(enh) m.selections.push({ id:'en', name:enh, type:'upgrade', number:1, group:'Enhancements', entryId:'test::enh', costs:[{ name:'pts', value:20 }] }); return m; };
      const with_ = (det, disp, marks, m, DX) => { const j = FXEXP('fellhammer-siege-task-force'), F0 = j.roster.forces[0], walkS = (x, f) => { f(x); (x.selections || []).forEach(c => walkS(c, f)); };
        F0.selections = F0.selections.filter(x => !['Dark Apostle', 'Master of Executions', 'Nemesis Claw', 'Warpsmith', 'Havocs', 'Obliterators', 'Chaos Predator Annihilator', 'Chaos Predator Destructor', 'Chaos Vindicator'].includes(x.name));
        for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(/^Detachments?$/.test(t.name)) t.selections = [Object.assign({}, t.selections[0], { name:det, entryId:'test::det' })];
          if(t.name === 'Force Disposition') t.selections = [Object.assign({}, t.selections[0], { name:disp, entryId:'test::disp' })]; }
        for(const x of F0.selections) walkS(x, y => { y.selections = (y.selections || []).filter(c => !/Enhancement/.test(String(c.group || ''))); });
        F0.selections.push(m);
        F0.selections.filter(x => x.type !== 'upgrade').forEach((x, i) => { const k = marks(x.name); if(k) (x.selections = x.selections || []).push({ id:'mk' + i, name:k, type:'upgrade', number:1, group:'Marks of Chaos', entryId:'test::mark-' + k.toLowerCase() }); });
        return impOn(DX || DL, j); };
      const vet = how => with_('Veterans of the Long War', 'Take and Hold', () => null, dp(how)), vet0 = (...a) => with_('Veterans of the Long War', 'Take and Hold', () => null, dp(...a));
      const g1 = vet('group'), c1 = vet('category'), n1 = vet('none');
      const god = r => r.ok ? ((r.army.units.find(u => u.name === 'Heretic Astartes Daemon Prince') || {}).kw || []).filter(k => /^(Khorne|Tzeentch|Nurgle|Slaanesh)$/.test(k)) : r.errors;
      ok(g1.ok && JSON.stringify(god(g1)) === '["Khorne"]' && c1.ok && JSON.stringify(god(c1)) === '["Khorne"]', 'Heretic Astartes Daemon Prince: Allegiance Khorne (group, and category only) imports as KHORNE: ' + JSON.stringify([god(g1), god(c1)]));
      ok(!n1.ok && n1.errors.length === 1 && /Daemonic Allegiance: When you select this model to include in your army, you must select one of the keywords below\.” \(KHORNE, TZEENTCH, NURGLE, SLAANESH\), and the export notes none$/.test(n1.errors[0]), 'Heretic Astartes Daemon Prince with no Allegiance refused, quoting GW: ' + JSON.stringify(n1.ok ? 'imported' : n1.errors));
      const pk = with_('Pactbound Zealots', 'Priority Assets', n => n === 'Vashtorr the Arkifane' ? null : 'Nurgle', dp('group'));
      ok(!pk.ok && pk.errors.length === 1 && /notes NURGLE for Heretic Astartes Daemon Prince, which has KHORNE of its own$/.test(pk.errors[0]), 'Pactbound Zealots: a KHORNE Daemon Prince noted NURGLE refused: ' + JSON.stringify(pk.ok ? 'imported' : pk.errors));
      const cc = with_('Cabal of Chaos', 'Disruption', () => null, dp('group', 'Conduit of Chaos'));
      ok(!cc.ok && cc.errors.some(e => /^enhancement Conduit of Chaos on Heretic Astartes Daemon Prince not imported: GW’s enhancement says “HERETIC ASTARTES DAEMON model only \(excluding KHORNE models\)\./.test(e)), 'Cabal of Chaos: Conduit of Chaos on a KHORNE Daemon Prince refused: ' + JSON.stringify(cc.ok ? 'imported' : cc.errors));
      // (its god's characteristic modifier, "Khorne: Add 2 to the Strength characteristic of this model's hellforged weapons.": the export's
      // S 10 / 8 marked from Daemonic Allegiance; GW's 8 / 6 with KHORNE refused; a NURGLE prince with T 10 refused, quoting its line)
      const hf = r => r.ok ? (r.army.units.find(u => u.name === 'Heretic Astartes Daemon Prince') || {}) : null;
      const hfRows = r => { const u = hf(r); return u ? JSON.stringify(u).match(/"name":"(strike|sweep)"[^{}]*?"S":"\d+"[^{}]*\{[^{}]*\}/g) : r.errors; };
      const kS = JSON.stringify(hf(g1) || {});
      ok(g1.ok && /"name":"strike"[^{}]*"S":"10"[^{}]*"from":\{"S":"Daemonic Allegiance"\}/.test(kS) && /"name":"sweep"[^{}]*"S":"8"[^{}]*"from":\{"S":"Daemonic Allegiance"\}/.test(kS), 'Heretic Astartes Daemon Prince (KHORNE): the export’s hellforged S 10 / 8 imported, from Daemonic Allegiance: ' + JSON.stringify(hfRows(g1)));
      const kb = vet0('group', null, 'Khorne', { strike:'8', sweep:'6' });
      ok(!kb.ok && kb.errors.length === 2 && kb.errors.every(e => /^unit Heretic Astartes Daemon Prince: (strike|sweep) S is GW’s [86] in the export, but the model has KHORNE by Daemonic Allegiance, “Khorne: Add 2 to the Strength characteristic of this model's hellforged weapons\.” \((10|8)\): not imported$/.test(e)), 'Heretic Astartes Daemon Prince (KHORNE) with GW’s base S refused, quoting its line: ' + JSON.stringify(kb.ok ? 'imported' : kb.errors));
      const nb = vet0('category', null, 'Nurgle', { strike:'8', sweep:'6' }, '10'), n11 = vet0('category', null, 'Nurgle', { strike:'8', sweep:'6' }, '11');
      ok(!nb.ok && nb.errors.length === 1 && /T is GW’s 10 in the export, but the model has NURGLE by Daemonic Allegiance, “Nurgle: Add 1 to its Toughness characteristic\.” \(11\): not imported$/.test(nb.errors[0]) && n11.ok && JSON.stringify(god(n11)) === '["Nurgle"]',
        'Heretic Astartes Daemon Prince (NURGLE): T 10 refused, quoting its line; T 11 imported: ' + JSON.stringify([nb.ok ? 'imported' : nb.errors, n11.ok ? god(n11) : n11.errors]));
      // (a god line the app cannot read is refused, never a box that reaches no row: GW's line changed here, in memory only, to name a weapon
      // the datasheet has no row of ("hellforged weapon"), and to put an inch mark on Toughness ("Add 1\" to its Toughness"))
      const mut = (from, to) => { const k = 'chaos-space-marines/heretic-astartes-daemon-prince', S = DL.datasheets[k];
        return Object.assign({}, DL, { datasheets:Object.assign({}, DL.datasheets, { [k]:Object.assign({}, S, { abilities:S.abilities.map(a => a.name === 'Daemonic Allegiance' ? Object.assign({}, a, { text:a.text.replace(from, to) }) : a) }) }) }); };
      const mw = with_('Veterans of the Long War', 'Take and Hold', () => null, dp('group', null, 'Khorne', { strike:'8', sweep:'6' }), mut("hellforged weapons.", "hellforged weapon."));
      // (and words naming a grouped row by its own name, "strike", which scoped() reaches only by its group: unreadable too)
      const ms = with_('Veterans of the Long War', 'Take and Hold', () => null, dp('group', null, 'Khorne', { strike:'8', sweep:'6' }), mut("this model's hellforged weapons.", "this model's strike."));
      ok(!ms.ok && JSON.stringify(ms.errors) === JSON.stringify(['unit Heretic Astartes Daemon Prince: Daemonic Allegiance “Khorne: Add 2 to the Strength characteristic of this model\'s strike.”: the app cannot read what it changes: not imported']),
        'Daemonic Allegiance: a god line naming a grouped weapon row by its own name (strike) refused as unreadable: ' + JSON.stringify(ms.ok ? 'imported' : ms.errors));
      const mt = with_('Veterans of the Long War', 'Take and Hold', () => null, dp('category', null, 'Nurgle', { strike:'8', sweep:'6' }, '10'), mut('Add 1 to its Toughness', 'Add 1" to its Toughness'));
      ok(!mw.ok && JSON.stringify(mw.errors) === JSON.stringify(['unit Heretic Astartes Daemon Prince: Daemonic Allegiance “Khorne: Add 2 to the Strength characteristic of this model\'s hellforged weapon.”: the app cannot read what it changes: not imported'])
        && !mt.ok && JSON.stringify(mt.errors) === JSON.stringify(['unit Heretic Astartes Daemon Prince: Daemonic Allegiance “Nurgle: Add 1" to its Toughness characteristic.”: the app cannot read what it changes: not imported']),
        'Daemonic Allegiance: a god line naming no weapon of the datasheet, or an inch mark on Toughness, refused as unreadable: ' + JSON.stringify([mw.ok ? 'imported' : mw.errors, mt.ok ? 'imported' : mt.errors]));
      report.push('Daemonic Allegiance, changed line: "hellforged weapon" → ' + (mw.ok ? 'IMPORTED' : mw.errors.join('; ')) + ' · "Add 1\" to its Toughness" → ' + (mt.ok ? 'IMPORTED' : mt.errors.join('; ')));
      report.push('Daemonic Allegiance modifier: KHORNE ' + JSON.stringify(hfRows(g1)) + ' · base S → ' + (kb.ok ? 'IMPORTED' : kb.errors[0]) + ' · NURGLE T 10 → ' + (nb.ok ? 'IMPORTED' : nb.errors[0]));
      report.push('Daemonic Allegiance (Heretic Astartes Daemon Prince): group ' + JSON.stringify(god(g1)) + ', category ' + JSON.stringify(god(c1)) + '; none → ' + (n1.ok ? 'IMPORTED' : n1.errors[0])); }
    // (Renegade Warband: "When mustering your army, you cannot use the Cults of the Dark Gods rule.": a Plague Marines unit refused quoting it)
    { const j = FXEXP('fellhammer-siege-task-force'), F0 = j.roster.forces[0];
      for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(/^Detachments?$/.test(t.name)) t.selections = [Object.assign({}, t.selections[0], { name:'Renegade Warband', entryId:'test::det-rw' })]; }
      F0.selections.push({ id:'pm', name:'Plague Marines', type:'unit', number:1, entryId:'test::plague-marines', costs:[{ name:'pts', value:90 }], categories:[{ name:'Faction: Death Guard' }, { name:'Infantry' }], selections:[] });
      const r = impOn(DL, j), want = 'unit Plague Marines not imported: Renegade Warband says “When mustering your army, you cannot use the Cults of the Dark Gods rule.”, the rule that would let it in (Cult of the Dark Gods, Chaos Space Marines army rule)';
      ok(!r.ok && r.errors.includes(want), 'Renegade Warband: Plague Marines refused quoting its line: ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => /Plague/.test(e)))); } }
  const sor = Object.assign(part('Sorcerer', ['Infantry', 'Character', 'Psyker', 'Khorne', 'Sorcerer', 'Faction: Heretic Astartes']), { markSel:['Khorne'], unitIx:1, leader:true });
  const legN = Object.assign(part('Legionaries', ['Infantry', 'Battleline', 'Legionaries', 'Nurgle', 'Faction: Heretic Astartes']), { markSel:['Nurgle'], unitIx:1, leader:false });
  const lord = Object.assign(part('Chaos Lord', ['Infantry', 'Character', 'Chaos Lord', 'Nurgle', 'Faction: Heretic Astartes']), { markSel:['Nurgle'], unitIx:1, leader:true });
  const e1 = B.restrictionErrors(DL, 'chaos-space-marines', ['pactbound-zealots'], 'Strike Force', [sor, legN]), e2 = B.restrictionErrors(DL, 'chaos-space-marines', ['veterans-of-the-long-war'], 'Strike Force', [sor, legN, leg]);
  const e3 = B.restrictionErrors(DL, 'chaos-space-marines', ['pactbound-zealots'], 'Strike Force', [lord, legN]);
  // (Huron Blackheart, CHAOS UNDIVIDED of his own, noted NURGLE and leading NURGLE Legionaries: refused, quoting "does not already have one of the
  // following keywords")
  { const huron = Object.assign(part('Huron Blackheart', ['Infantry', 'Character', 'Epic Hero', 'Chaos', 'Chaos Undivided', 'Nurgle', 'Huron Blackheart', 'Faction: Heretic Astartes']), { markSel:['Nurgle'], markOwn:['Chaos Undivided'], unitIx:1, leader:true });
    const eh = B.restrictionErrors(DL, 'chaos-space-marines', ['pactbound-zealots'], 'Strike Force', [huron, legN]);
    ok(eh.length === 1 && /does not already have one of the following keywords/.test(eh[0]) && /notes NURGLE for Huron Blackheart, an EPIC HERO with CHAOS UNDIVIDED of its own$/.test(eh[0]), 'Pactbound Zealots: NURGLE noted on Huron Blackheart (CHAOS UNDIVIDED) refused, quoting the rule: ' + JSON.stringify(eh));
    // (and the same Huron as the datasheet has him, CHAOS UNDIVIDED, noting none: no refusal of his mark)
    const huron0 = Object.assign({}, huron, { kw:huron.kw.filter(k => k !== 'Nurgle'), markSel:[] }), eh0 = B.restrictionErrors(DL, 'chaos-space-marines', ['pactbound-zealots'], 'Strike Force', [huron0, Object.assign({}, legN, { kw:legN.kw.map(k => k === 'Nurgle' ? 'Chaos Undivided' : k), markSel:['Chaos Undivided'] })]);
    ok(!eh0.length, 'Pactbound Zealots: Huron Blackheart (CHAOS UNDIVIDED, no mark noted) with CHAOS UNDIVIDED Legionaries let in: ' + JSON.stringify(eh0)); }
  ok(e1.length === 2 && e1.some(e => /You cannot select the KHORNE keyword for a PSYKER unit/.test(e) && /Sorcerer \(PSYKER\)/.test(e)) && e1.some(e => /share the same keyword from the list above/.test(e) && /Sorcerer \(KHORNE\) \+ Legionaries \(NURGLE\)/.test(e)) && !e2.length && !e3.length,
    'Chaos Space Marines: a KHORNE PSYKER and a leader of another mark refused, quoting the Restrictions; a leader of its bodyguard’s mark let in; Veterans of the Long War not affected: ' + JSON.stringify([e1, e2, e3]));
  // (Cults of the Dark Gods: a KHORNE BERZERKERS unit in the export refused, naming the rule; the app has the World Eaters' datasheet)
  { const j = FXEXP('fellhammer-siege-task-force'); j.roster.forces[0].selections.push({ id:'kb', name:'Khorne Berzerkers', type:'unit', number:1, entryId:'test::khorne-berzerkers', costs:[{ name:'pts', value:90 }], categories:[{ name:'Faction: World Eaters' }, { name:'Infantry' }], selections:[] });
    const r = impOn(DL, j), want = 'unit Khorne Berzerkers not imported: Cult of the Dark Gods (Chaos Space Marines army rule) lets it in, and the app does not import a unit Cult of the Dark Gods lets in yet (its Khorne Berzerkers datasheet is the World Eaters army’s)';
    ok(!r.ok && r.errors.includes(want), 'Chaos Space Marines: Khorne Berzerkers refused naming Cult of the Dark Gods: ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => /Berzerkers/.test(e)))); }
  // (Murdertalon Raiders' "CHAOS LORD WITH JUMP PACK model only.": the Chaos Lord with Jump Pack datasheet, the owner's ruling of 14 Dec
  // 2026 (nameMeans), and no other datasheet of the faction)
  { const B0 = require(path.join(ROOT, 'builder.js')), MR = DL.factions['chaos-space-marines'].detachments['murdertalon-raiders'];
    for(const n of ['Shadowcowl Talisman', 'Pact of Cursed Pinions']){ const e = MR.enhancements.find(x => x.name === n);
      const on = Object.entries(DL.datasheets).filter(([k, S]) => S.faction === 'chaos-space-marines' && B0.enhAllows(e, S.kw || [], S.rules || [], S.name)).map(([k]) => k);
      ok(JSON.stringify(on) === JSON.stringify(['chaos-space-marines/chaos-lord-with-jump-pack']), 'Chaos Space Marines: ' + n + ' placed on the Chaos Lord with Jump Pack only: ' + JSON.stringify(on)); } }
  const mt = B.restrictionErrors(DL, 'chaos-space-marines', ['murdertalon-raiders', 'nightmare-hunt'], 'Strike Force', [leg]);
  ok(mt.some(e => /NIGHTMARE/.test(e)), 'Chaos Space Marines: Murdertalon Raiders with Nightmare Hunt refused (NIGHTMARE): ' + JSON.stringify(mt)); }

/* 7b'''''. Emperor's Children back with its 9 Dec 2026 catalogue (20 Dec 2026): its fixture export (the owner's Coterie of the Conceited list
   of 11 Dec) recognised unit by unit and model by model (New Recruit's "Tormentor w/ meltagun", its Maulerfiends' "Magma cutter") and built:
   its Infractors' [LETHAL HITS] from Perfectionists, the one rule of the list that gives it for certain (Pledges to the Dark Prince's "5+
   Pact points" row, gained during the battle, gives it too; builder.js, the review of 20 Dec 2026, result-ec.json ec-1220|import-test); and
   lists built by hand from GW's datasheets on that export (Daemonettes, Keepers of Secrets, Shalaxi Helbane, Fiends; Fulgrim; a Lord
   Exultant with Exalted Patron): Pact of Excess refuses a LEGIONS OF EXCESS unit but in Carnival of Excess, whose Legions of Excess
   paragraph caps them (1000 pts at Strike Force) and keeps their models from being the Warlord; Fulgrim's Supreme Commander; the Lord
   Exultant leads INFRACTORS and TORMENTORS only (Exalted Patron is the pack's, with no LEADER: FLAWLESS BLADES); Noise Marines in a Chaos
   Space Marines list refused naming Cult of the Dark Gods, its datasheet now the Emperor's Children's */
{ { const r = impOn(DL, FXEXP('defilers-and-friends')), inf = r.ok && r.army.units.find(u => (u.melee || []).some(w => w.name === 'Duelling sabre')), sab = inf && inf.melee.find(w => w.name === 'Duelling sabre');
    ok(r.ok && r.army.units.length === 9 && sab && (sab.kw || []).includes('LETHAL HITS') && (sab.from || {})['LETHAL HITS'] === 'Perfectionists', 'catalogue import: defilers-and-friends builds, its Infractors’ [LETHAL HITS] from Perfectionists: ' + JSON.stringify(r.ok ? [r.army.units.length, sab && sab.kw, sab && sab.from] : r.errors));
    report.push('catalogue import (Emperor’s Children, 9 Dec): defilers-and-friends → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  // (units as New Recruit exports them: models with their weapons, GW's datasheet's names)
  let n = 0; const nid = () => 'ec' + (++n), sl = x => String(x).toLowerCase().replace(/\W+/g, '-');
  const wpn = (name, k) => ({ id:nid(), name, type:'upgrade', number:k || 1, entryId:'test::' + sl(name) });
  const model = (name, k, ws) => ({ id:nid(), name, type:'model', number:k, entryId:'test::m-' + sl(name), selections:ws.map(w => wpn(w, k)) });
  const unit = (name, pts, models) => ({ id:nid(), name, type:'unit', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:models });
  const solo = (name, pts, ws) => ({ id:nid(), name, type:'model', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:ws.map(w => wpn(w)) });
  const walkS = (x, f) => { f(x); (x.selections || []).forEach(c => walkS(c, f)); };
  // (the fixture export in another detachment and disposition, its Coterie of the Conceited Pledges taken off elsewhere; units dropped for the points)
  const ec = (det, disp, drop, f) => { const j = FXEXP('defilers-and-friends'), F0 = j.roster.forces[0];
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(t.name === 'Detachment') t.selections = [Object.assign({}, t.selections[0], { name:det, entryId:'test::det-' + sl(det) })];
      if(t.name === 'Force Disposition') t.selections = [Object.assign({}, t.selections[0], { name:disp, entryId:'test::disp-' + sl(disp) })]; }
    if(det !== 'Coterie of the Conceited') for(const x of F0.selections) walkS(x, y => { y.selections = (y.selections || []).filter(c => !/^Pledge of /.test(c.name)); });
    F0.selections = F0.selections.filter(x => !drop.includes(x.name)); f(F0); return impOn(DL, j); };
  const dae = () => unit('Daemonettes', 90, [model('Alluress', 1, ['Slashing claws']), model('Daemonette', 9, ['Slashing claws'])]);
  const kos = () => solo('Keeper of Secrets', 265, ['Phantasmagoria', 'Snapping claws', 'Witstealer sword']), sha = () => solo('Shalaxi Helbane', 315, ['Lash of Slaanesh', 'Pavane of Slaanesh', 'Snapping claws', 'Soulpiercer']);
  const fie = () => unit('Fiends', 180, [model('Blissbringer', 1, ['Barbed tail and dissecting claws']), model('Fiend', 5, ['Barbed tail and dissecting claws'])]);
  const PACT = 'list not imported: GW’s army rule Pact of Excess says “When mustering your army, unless specifically stated otherwise, you cannot select LEGIONS OF EXCESS as your Army Faction.”, and Core Rules 25.04 (Select Units) says “You can only select units with your faction keyword and units available to your army faction.”: the list includes Daemonettes (LEGIONS OF EXCESS), and none of its detachments states otherwise';
  const r1 = ec('Coterie of the Conceited', 'Purge the Foe', ['Maulerfiend'], F0 => F0.selections.push(dae()));
  ok(!r1.ok && r1.errors.includes(PACT), 'Emperor’s Children: Daemonettes in Coterie of the Conceited refused by Pact of Excess: ' + JSON.stringify(r1.ok ? 'imported' : r1.errors.filter(e => !/changed by a rule/.test(e))));
  const r2 = ec('Carnival of Excess', 'Priority Assets', ['Maulerfiend', 'Lord Exultant'], F0 => F0.selections.push(dae()));
  ok(!r2.ok && r2.errors.every(e => / is changed by a rule the app cannot name: not imported$/.test(e)), 'Emperor’s Children: Daemonettes let in by Carnival of Excess, the list refused only at values a rule changes: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors.filter(e => !/changed by a rule/.test(e))));
  const r3 = ec('Carnival of Excess', 'Priority Assets', ['Maulerfiend', 'Defiler', 'Infractors', 'Lord Exultant'], F0 => F0.selections.push(kos(), kos(), sha(), fie()));
  ok(!r3.ok && r3.errors.some(e => /^detachment Carnival of Excess not imported: GW’s rule says “You can include LEGIONS OF EXCESS units in your army/.test(e) && /cost 1025 pts, over Strike Force’s 1000 \(Keeper of Secrets 265, Keeper of Secrets 265, Shalaxi Helbane 315, Fiends 180\)/.test(e)),
    'Emperor’s Children: LEGIONS OF EXCESS units over 1000 pts in a Strike Force Carnival of Excess refused, quoting the rule: ' + JSON.stringify(r3.ok ? 'imported' : r3.errors.filter(e => !/changed by a rule/.test(e))));
  const r4 = ec('Carnival of Excess', 'Priority Assets', ['Maulerfiend'], F0 => { const l = F0.selections.find(x => x.name === 'Lucius the Eternal'), w = l.selections.find(c => c.name === 'Warlord'); l.selections = l.selections.filter(c => c !== w); const k = kos(); k.selections.push(w); F0.selections.push(k); });
  ok(!r4.ok && r4.errors.includes('detachment Carnival of Excess not imported: GW’s rule says “No LEGIONS OF EXCESS models from your army can be your WARLORD.”: the list’s Warlord, Keeper of Secrets, is a LEGIONS OF EXCESS model'),
    'Emperor’s Children: a Keeper of Secrets Warlord in Carnival of Excess refused: ' + JSON.stringify(r4.ok ? 'imported' : r4.errors.filter(e => !/changed by a rule/.test(e))));
  const r5 = ec('Coterie of the Conceited', 'Purge the Foe', ['Maulerfiend', 'Defiler'], F0 => F0.selections.push(solo('Fulgrim', 315, ['Malefic lash', 'Daemonic blades', 'Serpentine tail'])));
  ok(!r5.ok && r5.errors.includes('unit Fulgrim not imported: GW’s datasheet Fulgrim says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Lucius the Eternal'),
    'Emperor’s Children: Fulgrim not the Warlord refused, quoting Supreme Commander: ' + JSON.stringify(r5.ok ? 'imported' : r5.errors.filter(e => !/changed by a rule/.test(e))));
  const r6 = ec('Court of the Phoenician', 'Purge the Foe', ['Maulerfiend'], F0 => { const fb = F0.selections.find(x => x.name === 'Flawless Blades'), l = F0.selections.find(x => x.name === 'Lucius the Eternal'), le = F0.selections.find(x => x.name === 'Lord Exultant'); delete l.associations;
    le.associations = [{ type:'outgoing', to:fb.id, associationId:'60d7-47a7-eb25-cfbb', name:'Leading', action:'group' }]; le.selections.push({ id:'en', name:'Exalted Patron', type:'upgrade', number:1, group:'Enhancements', entryId:'test::enh', costs:[{ name:'pts', value:15 }] }); });
  ok(!r6.ok && r6.errors.includes('leader attachment Lord Exultant + Flawless Blades not imported: Lord Exultant can be attached to INFRACTORS and TORMENTORS (Core Rules 19.01)'),
    'Emperor’s Children: a Lord Exultant with Exalted Patron leading Flawless Blades refused (the pack’s enhancement, no LEADER line): ' + JSON.stringify(r6.ok ? 'imported' : r6.errors.filter(e => !/changed by a rule/.test(e))));
  report.push('Emperor’s Children by hand: ' + [r1, r2, r3, r4, r5, r6].map(r => r.ok ? 'IMPORTED' : (r.errors.find(e => !/changed by a rule/.test(e)) || 'only values a rule changes')).join(' | '));
  { const j = FXEXP('fellhammer-siege-task-force'); j.roster.forces[0].selections.push({ id:'nm', name:'Noise Marines', type:'unit', number:1, entryId:'test::noise-marines', costs:[{ name:'pts', value:150 }], categories:[{ name:'Faction: Emperor\'s Children' }, { name:'Infantry' }], selections:[] });
    const r = impOn(DL, j), want = 'unit Noise Marines not imported: Cult of the Dark Gods (Chaos Space Marines army rule) lets it in, and the app does not import a unit Cult of the Dark Gods lets in yet (its Noise Marines datasheet is the Emperor’s Children army’s)';
    ok(!r.ok && r.errors.includes(want), 'Chaos Space Marines: Noise Marines refused naming Cult of the Dark Gods (the Emperor’s Children’s datasheet): ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => /Noise/.test(e)))); }
  // (Frenzied Host's HOST tag, the pack's sentence: the only HOST detachment of data.js, held as the other tags are)
  { const B = require(path.join(ROOT, 'builder.js')), p = { name:'Infractors', dsKw:['Infantry', 'Battleline', 'Faction: Emperor\'s Children'], kw:['Infantry', 'Battleline', 'Faction: Emperor\'s Children'], facKw:['Faction: Emperor\'s Children'], pts:90, warlord:false, enh:[] };
    const bi = DL.buildIndex.restrictions['emperors-children/frenzied-host'] || [];
    ok(bi.some(x => x.check && x.check.kind === 'tag' && x.check.tag === 'HOST') && !B.restrictionErrors(DL, 'emperors-children', ['frenzied-host'], 'Strike Force', [p]).length, 'Emperor’s Children: Frenzied Host has the HOST tag (BUILD_INDEX) and a list in it alone is not refused: ' + JSON.stringify(bi.map(x => x.check))); }
}

/* 7b''''''. Necrons back with its 9 Dec 2026 catalogue (20 Dec 2026): its fixture export (the owner's U w0t m8? of 28 Oct, Obeisance Phalanx and
   The Phaeron's Armoury, the built-in list again) recognised and built at GW's points, its Tesseract Vaults' M 14" marked Empowered Engines;
   and lists built by hand from GW's datasheets on that export: the DYNASTY tag (Awakened Dynasty by GW's points page, Hand of the Dynasty by
   its rule) and the HYPERCRYPT tag (Hypercrypt Legion by GW's points page, The Phaeron's Armoury by its rule), each detachment refused quoting
   GW; Pantheon of Woe built with no NECRONS MONSTER unit, and with a C’tan Shard refused, its RESTRICTIONS quoted as a restriction the app
   cannot check; The Silent King not the Warlord (Supreme
   Commander); a Technomancer attached to nothing (a Support unit must be, Core Rules 25.04); a Technomancer with Murdermind supporting
   Skorpekh Destroyers (the pack's enhancement, no SUPPORT line: the owner's Sorrowscent Vulture ruling); an Overlord with a tachyon arrow and
   a resurrection orb refused, with a voidscythe and an orb built (“If this model is not equipped with a tachyon arrow, it can be equipped with
   1 resurrection orb.”); Ophydian Destroyers with one Plasmacyte built, with two refused (“For every 3 models in this unit, this unit can have 1
   Plasmacyte.”) */
{ { const r = impOn(DL, FXEXP('u-w0t-m8')), tv = r.ok ? r.army.units.filter(u => /^tesseract-vault/.test(u.id)) : [];
    ok(r.ok && r.army.units.length === 11 && r.army.pointsUsed === 1995 && tv.length === 2 && tv.every(u => (u.stats || []).some(st => st.M === '14"' && (st.from || {}).M === 'Empowered Engines')),
      'catalogue import: u-w0t-m8 builds at 1995 pts, its Tesseract Vaults’ M 14" from Empowered Engines: ' + JSON.stringify(r.ok ? [r.army.units.length, r.army.pointsUsed, tv.map(u => u.stats)] : r.errors));
    report.push('catalogue import (Necrons, 9 Dec): u-w0t-m8 → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  let n = 0; const nid = () => 'nc' + (++n), sl = x => String(x).toLowerCase().replace(/\W+/g, '-');
  const wpn = (name, k) => ({ id:nid(), name, type:'upgrade', number:k || 1, entryId:'test::' + sl(name) });
  const model = (name, k, ws) => ({ id:nid(), name, type:'model', number:k, entryId:'test::m-' + sl(name), selections:ws.map(w => wpn(w, k)) });
  const unit = (name, pts, models) => ({ id:nid(), name, type:'unit', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:models });
  const solo = (name, pts, ws) => ({ id:nid(), name, type:'model', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:ws.map(w => wpn(w)) });
  // (the fixture export in other detachments and disposition; units dropped for the points)
  const nec = (dets, disp, drop, f) => { const j = FXEXP('u-w0t-m8'), F0 = j.roster.forces[0];
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(t.name === 'Detachment') t.selections = dets.map((d, i) => Object.assign({}, t.selections[0], { id:'det' + i, name:d, entryId:'test::det-' + sl(d) }));
      if(t.name === 'Force Disposition') t.selections = [Object.assign({}, t.selections[0], { name:disp, entryId:'test::disp-' + sl(disp) })]; }
    F0.selections = F0.selections.filter(x => !drop.includes(x.name)); f(F0); return impOn(DL, j); };
  const OP = ['Obeisance Phalanx', 'The Phaeron\'s Armoury'], other = e => !/changed by a rule/.test(e);
  const r1 = nec(['Awakened Dynasty', 'Hand of the Dynasty'], 'Take and Hold', [], () => {});
  ok(!r1.ok && r1.errors.includes('detachment Awakened Dynasty not imported: GW’s points page (Necrons) prints “UNIQUE: DYNASTY” for it: the list also has Hand of the Dynasty, which has the DYNASTY tag')
    && r1.errors.includes('detachment Hand of the Dynasty not imported: GW’s rule says “This detachment has the DYNASTY tag and cannot be taken with another DYNASTY detachment.”: the list also has Awakened Dynasty, which has the DYNASTY tag'),
    'Necrons: Awakened Dynasty with Hand of the Dynasty refused, both named (UNIQUE: DYNASTY): ' + JSON.stringify(r1.ok ? 'imported' : r1.errors.filter(other)));
  const r2 = nec(['Hypercrypt Legion', 'The Phaeron\'s Armoury'], 'Reconnaissance', [], () => {});
  ok(!r2.ok && r2.errors.includes('detachment Hypercrypt Legion not imported: GW’s points page (Necrons) prints “UNIQUE: HYPERCRYPT” for it: the list also has The Phaeron’s Armoury, which has the HYPERCRYPT tag')
    && r2.errors.includes('detachment The Phaeron’s Armoury not imported: GW’s rule says “This detachment has the HYPERCRYPT tag and cannot be taken with another HYPERCRYPT detachment.”: the list also has Hypercrypt Legion, which has the HYPERCRYPT tag'),
    'Necrons: Hypercrypt Legion with The Phaeron’s Armoury refused, both named (UNIQUE: HYPERCRYPT): ' + JSON.stringify(r2.ok ? 'imported' : r2.errors.filter(other)));
  // (Pantheon of Woe's RESTRICTIONS bind only NECRONS MONSTER units: the export, which has none (its Tesseract Vaults are VEHICLE TITANIC), is
  // built (with The Phaeron’s Armoury, whose Empowered Engines gives its Tesseract Vaults' M 14"); with a C’tan Shard of the Nightbringer (GW's datasheet: gaze of death, scythe of the Nightbringer, 360 pts) for its two Tesseract
  // Vaults, refused, the RESTRICTIONS quoted: the review of 20 Dec 2026, result-necrons-3 necrons-1220|pantheon-restrictions)
  const r3 = nec(['Pantheon of Woe', 'The Phaeron\'s Armoury'], 'Disruption', [], () => {});
  ok(r3.ok && r3.army.pointsUsed === 1995, 'Necrons: U w0t m8? in Pantheon of Woe with The Phaeron’s Armoury (its Empowered Engines the M 14"; no NECRONS MONSTER unit) built: ' + JSON.stringify(r3.ok ? r3.army.pointsUsed : r3.errors));
  const r3b = nec(['Pantheon of Woe', 'The Phaeron\'s Armoury'], 'Disruption', ['Tesseract Vault'], F0 => F0.selections.push(solo('C’tan Shard of the Nightbringer', 360, ['Gaze of death', 'Scythe of the Nightbringer'])));
  ok(!r3b.ok && r3b.errors.includes('detachment Pantheon of Woe not imported: GW’s rule says “When mustering your army, each NECRONS MONSTER unit from your army has the relevant Necrodermal Binding ability shown below, and you must increase the points cost of each of those units by the amount shown in the Munitorum Field Manual. If this causes your army to exceed the points limit for the battle you are playing, you cannot include that unit in your army.”, and the app cannot check this restriction'),
    'Necrons: Pantheon of Woe with a C’tan Shard of the Nightbringer refused, its RESTRICTIONS quoted (unchecked): ' + JSON.stringify(r3b.ok ? 'imported' : r3b.errors.filter(other)));
  const r4 = nec(OP, 'Priority Assets', [], F0 => { const s = F0.selections.find(x => x.name === 'The Silent King'), w = s.selections.find(c => c.name === 'Warlord'); s.selections = s.selections.filter(c => c !== w); F0.selections.find(x => x.name === 'Imotekh the Stormlord').selections.push(w); });
  ok(!r4.ok && r4.errors.includes('unit The Silent King not imported: GW’s datasheet The Silent King says “Supreme Commander: If this unit is in your army, it must be your Warlord.”, and the list’s Warlord is Imotekh the Stormlord'),
    'Necrons: The Silent King not the Warlord refused, quoting Supreme Commander: ' + JSON.stringify(r4.ok ? 'imported' : r4.errors.filter(other)));
  const r5 = nec(OP, 'Priority Assets', [], F0 => { delete F0.selections.find(x => x.name === 'Technomancer').associations; delete F0.selections.find(x => x.name === 'Immortals').incomingAssociations; });
  ok(!r5.ok && r5.errors.includes('unit Technomancer not imported: each support unit in your roster must be attached to a bodyguard unit (Core Rules 25.04)'),
    'Necrons: a Technomancer attached to no unit refused (Support, Core Rules 25.04): ' + JSON.stringify(r5.ok ? 'imported' : r5.errors.filter(other)));
  const r6 = nec(['Cursed Legion'], 'Purge the Foe', ['Tesseract Vault'], F0 => { const sk = unit('Skorpekh Destroyers', 90, [model('Skorpekh Destroyer', 3, ['Skorpekh hyperphase weapons'])]); F0.selections.push(sk);
    const t = F0.selections.find(x => x.name === 'Technomancer'); t.associations = [{ type:'outgoing', to:sk.id, associationId:'7f64-b5d7-c4df-fb56', name:'Supporting', action:'group' }]; delete F0.selections.find(x => x.name === 'Immortals').incomingAssociations;
    t.selections.push({ id:'enm', name:'Murdermind', type:'upgrade', number:1, group:'Enhancements', entryId:'test::murdermind', costs:[{ name:'pts', value:15 }] }); });
  ok(!r6.ok && r6.errors.includes('leader attachment Technomancer + Skorpekh Destroyers not imported: Technomancer can be attached to CANOPTEK WRAITHS, IMMORTALS and NECRON WARRIORS (Core Rules 19.01)'),
    'Necrons: a Technomancer with Murdermind supporting Skorpekh Destroyers refused (the pack’s enhancement, no SUPPORT line): ' + JSON.stringify(r6.ok ? 'imported' : r6.errors.filter(other)));
  const r7 = nec(OP, 'Priority Assets', ['Canoptek Spyders', 'Flayed Ones'], F0 => F0.selections.push(solo('Overlord', 90, ['Tachyon arrow', 'Overlord’s blade', 'Resurrection orb'])));
  ok(!r7.ok && r7.errors.includes('unit Overlord not imported: Overlord with Tachyon arrow, Overlord’s blade and Resurrection orb is not what GW’s datasheet Overlord allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)'),
    'Necrons: an Overlord with a tachyon arrow and a resurrection orb refused: ' + JSON.stringify(r7.ok ? 'imported' : r7.errors.filter(other)));
  const r8 = nec(OP, 'Priority Assets', ['Canoptek Spyders', 'Flayed Ones'], F0 => F0.selections.push(solo('Overlord', 90, ['Voidscythe', 'Resurrection orb'])));
  // (its Resurrection Orb, a wargear ability (Wahapedia's page marks it so), with its resurrection orb)
  const ov = r8.ok && r8.army.units.find(u => u.id === 'overlord');
  ok(r8.ok && r8.army.pointsUsed === 2000 && ov && (ov.abilities || []).some(a => a.name === 'Resurrection Orb'), 'Necrons: an Overlord with a voidscythe and a resurrection orb built, with Resurrection Orb: ' + JSON.stringify(r8.ok ? [r8.army.pointsUsed, ov && ov.gear, ov && (ov.abilities || []).map(a => a.name)] : r8.errors));
  const r9 = nec(OP, 'Priority Assets', [], F0 => F0.selections.find(x => x.name === 'Ophydian Destroyers').selections.push(wpn('Plasmacyte', 2)));
  ok(!r9.ok && r9.errors.includes('unit Ophydian Destroyers not imported: its wargear (3× Ophydian Destroyer with Ophydian hyperphase weapons; Plasmacyte; Plasmacyte) is more than GW’s datasheet Ophydian Destroyers allows a unit of 3 models (“For every 3 models in this unit, this unit can have 1 Plasmacyte.”)'),
    'Necrons: 3 Ophydian Destroyers with two Plasmacytes refused, quoting the option: ' + JSON.stringify(r9.ok ? 'imported' : r9.errors.filter(other)));
  const r10 = nec(OP, 'Priority Assets', [], F0 => F0.selections.find(x => x.name === 'Ophydian Destroyers').selections.push(wpn('Plasmacyte', 1)));
  ok(r10.ok && r10.army.pointsUsed === 1995, 'Necrons: 3 Ophydian Destroyers with one Plasmacyte built: ' + JSON.stringify(r10.ok ? r10.army.pointsUsed : r10.errors));
  report.push('Necrons by hand: ' + [r1, r2, r3, r3b, r4, r5, r6, r7, r8, r9, r10].map(r => r.ok ? 'IMPORTED' : (r.errors.find(other) || 'only values a rule changes')).join(' | '));
}

/* 7b'''''''. Adeptus Mechanicus back with its 9 Dec 2026 catalogue (20 Dec 2026): its fixture export (the owner's Purge goes the Foe of 11 Dec,
   Cohort Cybernetica and Eradication Cohort; not a built-in list: 2145 pts at GW's points of 9 Dec, over its Strike Force's 2000, decision
   admech|purge-not-built-in) built unit by unit and model by model (New Recruit's "Skitarii Ranger w/ arc rifle", "Ironstrider Ballistarius
   (Twin cognis lascannon)"), said to be over its points, its values a rule changes marked by that rule (Omnispex's [IGNORES COVER],
   Cyber-psalm Programming's +2" M; agreed since 7479450; its Rangers' Rules line with Ignores Cover); and lists built by hand from GW's datasheets on that export: the DATA-PSALM tag
   (Data-Psalm Conclave by GW's points page, Luminen Auto-choir by its rule), both refused quoting GW; Belisarius Cawl and Thulia Ghuld with a
   Tech-Priest Enginseer the Warlord (Supreme Commander, Core Rules 25.04); a Cybernetica Datasmith attached to nothing (a Support unit must be,
   Core Rules 25.04); Skitarii Rangers with two arc rifles refused (“1 Skitarii Ranger’s galvanic rifle can be replaced with 1 arc rifle.”), with
   an omnispex on a model with a galvanic rifle built, on a model with an arc rifle refused (“1 Skitarii Ranger equipped with a galvanic
   rifle can be equipped with one of the following: … 1 omnispex*”, “* That model’s galvanic rifle cannot be replaced.”) */
{ { const r = impOn(DL, FXEXP('purge-goes-the-foe')), U = id => r.ok ? r.army.units.find(u => u.id === id) : null;
    // (built since reader 2 and agree (7479450): at GW's points of 9 Dec, 2145 pts, over its Strike Force's 2000, said so (illegal); its
    // Cybernetica Datasmith and Kastelan Robots' M 8" from Cyber-psalm Programming, its Skitarii Rangers' [IGNORES COVER] from Omnispex; its
    // enhancements Necromechanic (40 pts) and Martial Signatum Amplificator (15 pts) on their bearers; Belisarius Cawl its Warlord)
    const dk = U('cybernetica-datasmith-kastelan-robots'), rg = U('skitarii-rangers'), en = U('tech-priest-enginseer'), cw = U('belisarius-cawl');
    ok(r.ok && r.army.pointsUsed === 2145 && JSON.stringify(r.army.detachments) === JSON.stringify(['cohort-cybernetica', 'eradication-cohort']) && (r.army.illegal || []).some(x => x.kind === 'points' && /2145 pts/.test(x.text))
      && dk && dk.pts === 355 && dk.enhancement === 'Martial Signatum Amplificator' && (dk.stats || []).length === 2 && dk.stats.every(st => st.M === '8"' && (st.from || {}).M === 'Cyber-psalm Programming')
      && rg && (rg.ranged || []).length === 5 && rg.ranged.every(w => (w.kw || []).includes('IGNORES COVER') && (w.from || {})['IGNORES COVER'] === 'Omnispex')
      // (and Ignores Cover on its Rules line: the owner's rule, every weapon ability it carries, one its wargear gives too; result-admech
      // admech-1221|rangers-rules-line)
      && (rg.rules || []).includes('Ignores Cover')
      && en && en.pts === 105 && en.enhancement === 'Necromechanic' && cw && cw.pts === 245 && cw.warlord,
      'catalogue import: purge-goes-the-foe builds at 2145 pts (over 2000, said so), its Cyber-psalm Programming M 8" and Omnispex [IGNORES COVER] marked, its enhancements on their bearers: ' + JSON.stringify(r.ok ? [r.army.pointsUsed, r.army.illegal, dk && [dk.pts, dk.enhancement, dk.stats], rg && (rg.ranged || []).map(w => [w.name, w.kw, w.from]), rg && rg.rules, en && [en.pts, en.enhancement], cw && [cw.pts, cw.warlord]] : r.errors));
    report.push('catalogue import (Adeptus Mechanicus, 9 Dec): purge-goes-the-foe → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  let n = 0; const nid = () => 'am' + (++n), sl = x => String(x).toLowerCase().replace(/\W+/g, '-');
  const wpn = (name, k) => ({ id:nid(), name, type:'upgrade', number:k || 1, entryId:'test::' + sl(name) });
  const model = (name, k, ws) => ({ id:nid(), name, type:'model', number:k, entryId:'test::m-' + sl(name), selections:ws.map(w => wpn(w, k)) });
  const unit = (name, pts, models) => ({ id:nid(), name, type:'unit', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:models });
  const walkS = (x, f) => { f(x); (x.selections || []).forEach(c => walkS(c, f)); };
  // (the fixture export in other detachments and disposition, its enhancements taken off; units dropped)
  const adm = (dets, disp, drop, f) => { const j = FXEXP('purge-goes-the-foe'), F0 = j.roster.forces[0];
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(t.name === 'Detachment') t.selections = dets.map((d, i) => Object.assign({}, t.selections[0], { id:'det' + i, name:d, entryId:'test::det-' + sl(d) }));
      if(t.name === 'Force Disposition') t.selections = [Object.assign({}, t.selections[0], { name:disp, entryId:'test::disp-' + sl(disp) })]; }
    for(const x of F0.selections) walkS(x, y => { y.selections = (y.selections || []).filter(c => !['Martial Signatum Amplificator', 'Necromechanic'].includes(c.name)); });
    F0.selections = F0.selections.filter(x => !drop.includes(x.name)); f(F0); return impOn(DL, j); };
  const other = e => !/changed by a rule/.test(e), gal = ['Galvanic rifle', 'Close combat weapon'];
  const r1 = adm(['Luminen Auto-choir', 'Data-Psalm Conclave'], 'Disruption', [], () => {});
  ok(!r1.ok && r1.errors.includes('detachment Luminen Auto-choir not imported: GW’s rule says “This detachment has the DATA-PSALM tag and cannot be taken with another DATA-PSALM detachment.”: the list also has Data-Psalm Conclave, which has the DATA-PSALM tag')
    && r1.errors.includes('detachment Data-Psalm Conclave not imported: GW’s points page (Adeptus Mechanicus) prints “UNIQUE: DATA-PSALM” for it: the list also has Luminen Auto-choir, which has the DATA-PSALM tag'),
    'Adeptus Mechanicus: Luminen Auto-choir with Data-Psalm Conclave refused, both named (UNIQUE: DATA-PSALM): ' + JSON.stringify(r1.ok ? 'imported' : r1.errors.filter(other)));
  const r2 = adm(['Cohort Cybernetica'], 'Take and Hold', [], F0 => { const c = F0.selections.find(x => x.name === 'Belisarius Cawl'), w = c.selections.find(x => x.name === 'Warlord'); c.selections = c.selections.filter(x => x !== w); F0.selections.find(x => x.name === 'Tech-Priest Enginseer').selections.push(w); });
  ok(!r2.ok && r2.errors.includes('units Belisarius Cawl and Thulia Ghuld not imported: GW’s datasheets Belisarius Cawl and Thulia Ghuld each say “Supreme Commander: If this model is in your army, it must be your Warlord.”, and Core Rules 25.04 (Select Units) says “Some units have a rule on their datasheet stating that they must be your WARLORD. If you want to include one or more of these units in your army, you must select one of them to be your WARLORD.”: the list’s Warlord is Tech-Priest Enginseer'),
    'Adeptus Mechanicus: Belisarius Cawl and Thulia Ghuld with a Tech-Priest Enginseer the Warlord refused, quoting Supreme Commander and 25.04: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors.filter(other)));
  const r3 = adm(['Cohort Cybernetica'], 'Take and Hold', [], F0 => { delete F0.selections.find(x => x.name === 'Cybernetica Datasmith').associations; for(const x of F0.selections) delete x.incomingAssociations; });
  ok(!r3.ok && r3.errors.includes('unit Cybernetica Datasmith not imported: each support unit in your roster must be attached to a bodyguard unit (Core Rules 25.04)'),
    'Adeptus Mechanicus: a Cybernetica Datasmith attached to no unit refused (Support, Core Rules 25.04): ' + JSON.stringify(r3.ok ? 'imported' : r3.errors.filter(other)));
  const r4 = adm(['Cohort Cybernetica'], 'Take and Hold', ['Skitarii Rangers'], F0 => F0.selections.push(unit('Skitarii Rangers', 85, [model('Skitarii Ranger Alpha', 1, gal), model('Skitarii Ranger w/ arc rifle', 2, ['Arc rifle', 'Close combat weapon']), model('Skitarii Ranger', 7, gal)])));
  ok(!r4.ok && r4.errors.some(e => /^unit Skitarii Rangers not imported: its wargear \(.*2× Skitarii Ranger w\/ arc rifle with Arc rifle and Close combat weapon.*\) is more than GW’s datasheet Skitarii Rangers allows a unit of 10 models \(.*“1 Skitarii Ranger’s galvanic rifle can be replaced with 1 arc rifle\.”/.test(e)),
    'Adeptus Mechanicus: Skitarii Rangers with two arc rifles refused, quoting the option: ' + JSON.stringify(r4.ok ? 'imported' : r4.errors.filter(other)));
  const r5 = adm(['Cohort Cybernetica'], 'Take and Hold', ['Skitarii Rangers'], F0 => F0.selections.push(unit('Skitarii Rangers', 85, [model('Skitarii Ranger Alpha', 1, gal), model('Skitarii Ranger w/ omnispex', 1, ['Galvanic rifle', 'Omnispex', 'Close combat weapon']), model('Skitarii Ranger', 8, gal)])));
  // (built: the export's enhancements taken off and its two Skitarii Rangers units replaced by this one, 2005 pts; the omnispex model's Omnispex
  // ability given, the Enhanced data-tether no model of it has not)
  const rg5 = r5.ok && r5.army.units.find(u => u.id === 'skitarii-rangers');
  ok(r5.ok && r5.army.pointsUsed === 2005 && rg5 && rg5.pts === 85 && JSON.stringify(rg5.models) === JSON.stringify(['1× Skitarii Ranger Alpha (Galvanic rifle, Close combat weapon)', '1× Skitarii Ranger w/ omnispex (Galvanic rifle, Omnispex, Close combat weapon)', '8× Skitarii Ranger (Galvanic rifle, Close combat weapon)'])
    && JSON.stringify((rg5.abilities || []).map(a => a.name)) === JSON.stringify(['Objective Scouted', 'Omnispex']),
    'Adeptus Mechanicus: Skitarii Rangers with an omnispex on a model with a galvanic rifle built, with Omnispex: ' + JSON.stringify(r5.ok ? [r5.army.pointsUsed, rg5 && rg5.models, rg5 && (rg5.abilities || []).map(a => a.name)] : r5.errors.filter(other)));
  const r6 = adm(['Cohort Cybernetica'], 'Take and Hold', ['Skitarii Rangers'], F0 => F0.selections.push(unit('Skitarii Rangers', 85, [model('Skitarii Ranger Alpha', 1, gal), model('Skitarii Ranger w/ omnispex', 1, ['Arc rifle', 'Omnispex', 'Close combat weapon']), model('Skitarii Ranger', 8, gal)])));
  ok(!r6.ok && r6.errors.includes('unit Skitarii Rangers not imported: Skitarii Ranger w/ omnispex with Arc rifle, Omnispex and Close combat weapon is not what GW’s datasheet Skitarii Rangers allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)'),
    'Adeptus Mechanicus: an omnispex on a Skitarii Ranger with an arc rifle refused (“* That model’s galvanic rifle cannot be replaced.”): ' + JSON.stringify(r6.ok ? 'imported' : r6.errors.filter(other)));
  report.push('Adeptus Mechanicus by hand: ' + [r1, r2, r3, r4, r5, r6].map(r => r.ok ? 'IMPORTED' : (r.errors.find(other) || 'only values a rule changes')).join(' | '));
}

/* 7b''''''''. Orks back with their 9 Dec 2026 catalogue (21 Dec 2026): their two fixture exports (the owner's Me shooty yer' booty and Simple but
   effective of 11 Dec, 2070 and 2030 pts at GW's points, so no built-in list) recognised unit by unit and model by model (New Recruit's names:
   "Deffkopta", "Killa Kan", "Twin Killsaw", the Flash Gitz' unit profile), each refused only for values a rule changes that the app cannot name
   yet (the two-reader rule: reader 2 and agree to be re-run); and lists built by hand from GW's datasheets on that export: Ghazghkull Thraka not
   the Warlord (Supreme Commander); a Mek attached to nothing (a Support unit must be, Core Rules 25.04); Kommandos with two Burnas refused,
   with one Burna, one Rokkit Launcha and two Kustom Shootas built ("1 Kommando model can be equipped with 1 Burna.", "Up to 2 Kommando models
   can each be equipped with 1 Kustom Shoota."); Tankbustas with two Pulsa Rokkits refused, with one built, with its Pulsa Rokkit ability
   ("1 Tankbusta model can be equipped with one of the following:"); a Warboss leading Kommandos with Kill Kommanda built ("LEADER: KOMMANDOS",
   GW's points page the same), without it refused (Core Rules 19.01) */
{ for(const id of ['shooty', 'simple-but-effective']){ const r = impOn(DL, FXEXP(id));
    ok(!r.ok && r.errors.length && r.errors.every(e => / is changed by a rule the app cannot name: not imported$/.test(e)), 'catalogue import: ' + id + ' recognised in full, refused only at values a rule changes: ' + JSON.stringify(r.ok ? 'imported' : r.errors.filter(e => !/ is changed by a rule the app cannot name: not imported$/.test(e))));
    report.push('catalogue import (Orks, 9 Dec): ' + id + ' → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.length + ' refusals: ' + r.errors.slice(0, 3).join('; '))); }
  let n = 0; const nid = () => 'ok' + (++n), sl = x => String(x).toLowerCase().replace(/\W+/g, '-');
  const wpn = (name, k) => ({ id:nid(), name, type:'upgrade', number:k || 1, entryId:'test::' + sl(name) });
  const model = (name, k, ws) => ({ id:nid(), name, type:'model', number:k, entryId:'test::m-' + sl(name), selections:ws.map(w => Array.isArray(w) ? wpn(w[0], w[1]) : wpn(w, k)) });
  const unit = (name, pts, models) => ({ id:nid(), name, type:'unit', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:models });
  const solo = (name, pts, ws) => ({ id:nid(), name, type:'model', number:1, entryId:'test::u-' + sl(name), costs:[{ name:'pts', value:pts }], categories:[], selections:ws.map(w => wpn(w)) });
  const warlord = s => { s.selections.push({ id:nid(), name:'Warlord', type:'upgrade', number:1, entryId:'test::warlord', categories:[{ name:'Warlord', primary:false }] }); return s; };
  const enh = (s, name, pts) => { s.selections.push({ id:nid(), name, type:'upgrade', number:1, group:'Enhancements', entryId:'test::' + sl(name), costs:[{ name:'pts', value:pts }] }); return s; };
  const lead = (c, b) => { const a = 'test-' + nid(); c.associations = [{ type:'outgoing', to:b.id, associationId:a, name:'Leading', action:'group' }]; b.incomingAssociations = [{ type:'incoming', from:c.id, amount:1, associationId:a, name:'Leading', action:'group' }]; };
  // (the Simple but effective export in other detachments and disposition, with only its plain Gretchin unit (no mark of a rule) and these units)
  const ork = (dets, disp, sels) => { const j = FXEXP('simple-but-effective'), F0 = j.roster.forces[0];
    for(const t of F0.selections.filter(x => x.type === 'upgrade')){ if(t.name === 'Detachment') t.selections = dets.map((d, i) => Object.assign({}, t.selections[0], { id:'det' + i, name:d, entryId:'test::det-' + sl(d) }));
      if(t.name === 'Force Disposition') t.selections = [Object.assign({}, t.selections[0], { name:disp, entryId:'test::disp-' + sl(disp) })]; }
    const gr = F0.selections.filter(x => x.name === 'Gretchin' && !JSON.stringify(x).includes('Extra Sneaky'))[0];
    F0.selections = F0.selections.filter(x => x.type === 'upgrade').concat([gr], sels); return impOn(DL, j); };
  const boss = () => solo('Warboss', 100, ['Kustom Shoota', 'Kustom Choppa']), other = e => !/changed by a rule/.test(e);
  const kom = ms => unit('Kommandos', 115, [model('Nob', 1, ['Choppa', 'Slugga'])].concat(ms || [model('Kommando', 9, ['Choppa', 'Slugga'])]));
  const tb = ms => unit('Tankbustas', 170, [model('Nob', 1, ['Choppa', ['Rokkit Pistol', 2]])].concat(ms));
  const r1 = ork(['War Horde'], 'Purge the Foe', [solo('Ghazghkull Thraka', 235, ['Gork’s Klaw', 'Mork’s Roar', 'Adamantine ’Eadbutt']), warlord(boss())]);
  ok(!r1.ok && r1.errors.includes('unit Ghazghkull Thraka not imported: GW’s datasheet Ghazghkull Thraka says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Warboss'),
    'Orks: Ghazghkull Thraka not the Warlord refused, quoting Supreme Commander: ' + JSON.stringify(r1.ok ? 'imported' : r1.errors.filter(other)));
  const r2 = ork(['War Horde'], 'Purge the Foe', [warlord(boss()), solo('Mek', 45, ['Kustom Mega-slugga', 'Mek’s Toolz'])]);
  ok(!r2.ok && r2.errors.includes('unit Mek not imported: each support unit in your roster must be attached to a bodyguard unit (Core Rules 25.04)'),
    'Orks: a Mek attached to no unit refused (Support, Core Rules 25.04): ' + JSON.stringify(r2.ok ? 'imported' : r2.errors.filter(other)));
  const r3 = ork(['Taktikal Brigade'], 'Take and Hold', [warlord(boss()), kom([model('Kommando', 7, ['Choppa', 'Slugga']), model('Kommando', 2, ['Choppa', 'Slugga', 'Burna'])])]);
  ok(!r3.ok && r3.errors.some(e => /^unit Kommandos not imported: its wargear \(.*2× Kommando with Choppa, Slugga and Burna\) is more than GW’s datasheet Kommandos allows a unit of 10 models \(.*“1 Kommando model can be equipped with 1 Burna\.”/.test(e)),
    'Orks: Kommandos with two Burnas refused, quoting the option: ' + JSON.stringify(r3.ok ? 'imported' : r3.errors.filter(other)));
  const r4 = ork(['Taktikal Brigade'], 'Take and Hold', [warlord(boss()), kom([model('Kommando', 5, ['Choppa', 'Slugga']), model('Kommando', 1, ['Choppa', 'Slugga', 'Burna']), model('Kommando', 1, ['Choppa', 'Slugga', 'Rokkit Launcha']), model('Kommando', 2, ['Choppa', 'Slugga', 'Kustom Shoota'])])]);
  ok(r4.ok && r4.army.units.some(u => u.id === 'kommandos'), 'Orks: Kommandos with one Burna, one Rokkit Launcha and two Kustom Shootas built: ' + JSON.stringify(r4.ok ? r4.army.units.map(u => u.id) : r4.errors));
  const r5 = ork(['War Horde'], 'Purge the Foe', [warlord(boss()), tb([model('Tankbusta', 3, ['Busta Rokkit Launcha', 'Gitstikka']), model('Tankbusta', 2, ['Busta Rokkit Launcha', 'Gitstikka', 'Pulsa Rokkit'])])]);
  ok(!r5.ok && r5.errors.some(e => /^unit Tankbustas not imported: its wargear \(.*2× Tankbusta with Busta Rokkit Launcha, Gitstikka and Pulsa Rokkit\) is more than GW’s datasheet Tankbustas allows a unit of 6 models \(.*“1 Tankbusta model can be equipped with one of the following:”\)$/.test(e)),
    'Orks: Tankbustas with two Pulsa Rokkits refused, quoting the option: ' + JSON.stringify(r5.ok ? 'imported' : r5.errors.filter(other)));
  const r6 = ork(['War Horde'], 'Purge the Foe', [warlord(boss()), tb([model('Tankbusta', 4, ['Busta Rokkit Launcha', 'Gitstikka']), model('Tankbusta', 1, ['Busta Rokkit Launcha', 'Gitstikka', 'Pulsa Rokkit'])])]);
  const tk = r6.ok && r6.army.units.find(u => u.id === 'tankbustas');
  ok(r6.ok && tk && (tk.abilities || []).some(a => a.name === 'Pulsa Rokkit'), 'Orks: Tankbustas with one Pulsa Rokkit built, with Pulsa Rokkit: ' + JSON.stringify(r6.ok ? [r6.army.pointsUsed, tk && (tk.abilities || []).map(a => a.name)] : r6.errors));
  const w7 = warlord(enh(boss(), 'Kill Kommanda', 20)), k7 = kom(); lead(w7, k7);
  const r7 = ork(['Taktikal Brigade'], 'Take and Hold', [w7, k7]);
  ok(r7.ok && r7.army.units.some(u => u.id === 'warboss-kommandos'), 'Orks: a Warboss with Kill Kommanda leading Kommandos built (“LEADER: KOMMANDOS”): ' + JSON.stringify(r7.ok ? r7.army.units.map(u => u.id) : r7.errors));
  const w8 = warlord(boss()), k8 = kom(); lead(w8, k8);
  const r8 = ork(['Taktikal Brigade'], 'Take and Hold', [w8, k8]);
  ok(!r8.ok && r8.errors.includes('leader attachment Warboss + Kommandos not imported: Warboss can be attached to BOYZ, BREAKA BOYZ and NOBZ (Core Rules 19.01)'),
    'Orks: a Warboss without Kill Kommanda leading Kommandos refused: ' + JSON.stringify(r8.ok ? 'imported' : r8.errors.filter(other)));
  report.push('Orks by hand: ' + [r1, r2, r3, r4, r5, r6, r7, r8].map(r => r.ok ? 'IMPORTED' : (r.errors.find(other) || 'only values a rule changes')).join(' | '));
}

/* 7b'''''''''. Ultramarines back with their 9 Dec 2026 catalogue (21 Dec 2026): their fixture export (the owner's Nerf when of 11 Dec, 2140 pts at
   GW's points, so no built-in list) recognised unit by unit and model by model, New Recruit's names learned from it where GW's datasheet names
   a weapon or profile otherwise with the same values (verify/sources/hand/catalog-ultramarines.json nrNames: "The Emperor's Sword", "Force
   weapon [Psychic]", the Gauntlets of Ultramar's "➤ … (Overhead Smash)", the Bladeguard's "Master-crafted power weapon", the Eradicators'
   and the Chainfist's HUNTER profiles, "Heavy intercessor Squad", "Reiver Squad", "Librarian in Phobos Armor", "Dainal Kornelius"); refused naming Deathwatch
   Support's words (two DEATHWATCH KILL TEAM units); with one of them, refused only at values a rule changes that the app cannot name yet
   ("Dainal Kornelius", New Recruit's and GW's UNIT COMPOSITION's name of the profile GW heads "Dainal Komelius", learned too); and, by
   hand, Roboute Guilliman not the Warlord refused (Supreme Commander) */
{ const FXU = () => FXEXP('nerf-when'), other = e => !/ is changed by a rule the app cannot name: not imported$/.test(e);
  const r0 = impOn(DL, FXU());
  ok(!r0.ok && JSON.stringify(r0.errors) === JSON.stringify(['detachment Deathwatch Support not imported: GW’s rule says “You can include up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit in your army, even though they do not have the same Chapter faction keyword as other units in your army.”: the list has 2 DEATHWATCH KILL TEAM units (Deathwatch Terminator Squad and Deathwatch Terminator Squad), over Strike Force’s 1']),
    'catalogue import: nerf-when recognised in full, refused naming Deathwatch Support: ' + JSON.stringify(r0.ok ? 'imported' : r0.errors));
  const j1 = FXU(), F1 = j1.roster.forces[0]; F1.selections.splice(F1.selections.findIndex(s => s.name === 'Deathwatch Terminator Squad'), 1);
  const r1 = impOn(DL, j1);
  ok(!r1.ok && r1.errors.length && !r1.errors.filter(other).length,
    'catalogue import: nerf-when with one Deathwatch Terminator Squad refused only at values a rule changes: ' + JSON.stringify(r1.ok ? 'imported' : r1.errors.filter(other)));
  report.push('catalogue import (Ultramarines, 9 Dec): nerf-when → ' + (r0.ok ? 'IMPORTED' : r0.errors.join('; ')) + ' | one Deathwatch Terminator Squad → ' + (r1.ok ? 'IMPORTED' : r1.errors.length + ' refusals'));
  const j = FXU(), F0 = j.roster.forces[0];
  F0.selections = F0.selections.filter(x => x.type === 'upgrade' || ['Roboute Guilliman', 'Impulsor', 'Librarian in Phobos Armour'].includes(x.name));
  const rg = F0.selections.find(s => s.name === 'Roboute Guilliman'), wl = rg.selections.find(s => s.name === 'Warlord');
  rg.selections.splice(rg.selections.indexOf(wl), 1); F0.selections.find(s => s.name === 'Librarian in Phobos Armour').selections.push(wl);
  const r2 = impOn(DL, j);
  ok(!r2.ok && r2.errors.includes('unit Roboute Guilliman not imported: GW’s datasheet Roboute Guilliman says “Supreme Commander: If this model is in your army, it must be your WARLORD.”, and the list’s Warlord is Librarian in Phobos Armour'),
    'Ultramarines: Roboute Guilliman not the Warlord refused, quoting Supreme Commander: ' + JSON.stringify(r2.ok ? 'imported' : r2.errors));
  report.push('Ultramarines by hand: ' + (r2.ok ? 'IMPORTED' : r2.errors.join('; ')));
}

/* 7b-friend. a friend's four New Recruit exports of 21 Dec 2026 (verify/sources/import-friend, byte for byte, test-only; none a list of the
   app), imported on this data.js as the phone does (WH_IMPORT.make on the export's slim copy): the expected success, or the exact refusal.
   Decisions: verify/review/todo-import-friend.json; Templars of Titan since the Grey Knights catalogue: verify/review/todo-grey-knights.json */
{ const FRX = id => JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/import-friend', id + '.json'), 'utf8'));
  const phone = j => { try { return I.make(I.slim(j), DL, { id:'local-test', date:DATE }); } catch(e){ return { ok:false, errors:['crashed: ' + e.message] }; } };
  const topF = (j, n, k) => j.roster.forces[0].selections.filter(s => s.name === n)[k || 0], kidF = (s, n) => s.selections.find(c => c.name === n);
  const U = (r, id) => r.ok && r.army.units.find(u => u.id === id), st = (u, n) => (u && (u.stats || []).find(s => s.name === n || s.name.startsWith(n + ' ×'))) || {}, wpn = (u, n) => u && (u.ranged || []).concat(u.melee || []).find(w => w.name === n);
  const got = r => JSON.stringify(r.ok ? 'imported, ' + r.army.pointsUsed + ' pts' : r.errors);
  // (Blade of the Triarchy, Necrons in Awakened Dynasty: built at the export's 1995 pts, GW's, its 11 units, the Overlord the Warlord, Veil of
  // Darkness on the Lokhust Lord leading the Lokhust Destroyers)
  { const r = phone(FRX('blade-of-the-triarchy')), ll = U(r, 'lokhust-lord-lokhust-destroyers');
    ok(r.ok && r.army.pointsUsed === 1995 && !(r.army.gwPoints || []).length && r.army.units.length === 11 && JSON.stringify(r.army.detachments) === JSON.stringify(['awakened-dynasty'])
      && (U(r, 'overlord-immortals') || {}).warlord && ll && ll.enhancement === 'Veil of Darkness' && ll.pts === 290 && (U(r, 'plasmancer-royal-warden-immortals') || {}).pts === 230,
      'the friend’s Blade of the Triarchy: built at 1995 pts, 11 units, the Overlord the Warlord, Veil of Darkness on the Lokhust Lord: ' + got(r));
    report.push('accepted (a friend’s export): Blade of the Triarchy → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; '))); }
  // (Templars of Titan, Grey Knights in Argent Assault and Banishers, since the Grey Knights catalogue of 21 Dec 2026 (it was refused before,
  // "faction Grey Knights is not in the app yet"): legal under GW's rules, 2000 pts at GW's points. Its Purifying Flame A, 4 on Castellan Crowe
  // and 2 on the Purifiers he leads (GW's 3 and 1), is Crowe's Champion of the Order of Purifiers ("While this model is leading a unit, add 1
  // to the Attacks characteristic of Purifying Flame weapons equipped by models in that unit."), a box the app counts only once the second
  // reader agrees (the two-reader rule): until then the list is refused there alone, naming the ability and quoting GW's words (reader 2,
  // a5a5936, does not read a weapon named by its name, "Purifying Flame weapons", and leaves the box unconfirmed); once agreed, built: the Ancient's Banner's +1 OC
  // (the export's OC) GW's value kept with its line, and the Librarian's and Chaplain's Storm bolter BS GW's 2+ (New Recruit's 3+ declared,
  // verify/sources/nr-values.json) in the note. Decisions: verify/review/todo-grey-knights.json)
  { const r = phone(FRX('templars-of-titan')), crowe = U(r, 'castellan-crowe-purifier-squad'), gm = U(r, 'grand-master-paladin-squad'), ch = U(r, 'brotherhood-chaplain-paladin-squad');
    const champ = DL.factions['grey-knights'] && Object.values(DL.datasheets).find(S => S.faction === 'grey-knights' && S.name === 'Castellan Crowe');
    const ab = champ && (champ.abilities || []).find(a => a.name === 'Champion of the Order of Purifiers'), key = ab && 'a|' + require('./derive').ckHash(ab.name + '\n' + ab.text);
    const agreed = !!key && ((((DL.agree || {}).boxes || {})[key] || {}).b || []).some(x => x === 'A' || x === 'V');
    const pf = (u, k) => ((u && u.ranged) || []).filter(w => w.name === 'Purifying Flame')[k || 0] || {};
    const CQ = '(“While this model is leading a unit, add 1 to the Attacks characteristic of Purifying Flame weapons equipped by models in that unit.”), whose reading the app does not count yet (not confirmed by a second reading of GW’s words): not imported';
    const wantNo = ['unit Castellan Crowe + Purifier Squad: Purifying Flame A is 4 in the export: GW’s 3 with Champion of the Order of Purifiers ' + CQ, 'unit Castellan Crowe + Purifier Squad: Purifying Flame A is 2 in the export: GW’s 1 with Champion of the Order of Purifiers ' + CQ];
    if(agreed) ok(r.ok && r.army.pointsUsed === 2000 && !(r.army.gwPoints || []).length && JSON.stringify(r.army.detachments) === JSON.stringify(['argent-assault', 'banishers']) && r.army.disposition === 'Priority Assets'
      && (gm || {}).warlord && (gm || {}).enhancement === 'Psychic Celerity' && (ch || {}).enhancement === 'The Sixty-sixth Seal' && (U(r, 'brotherhood-librarian') || {}).enhancement === 'Pyresoul (Psychic)'
      && pf(crowe).A === '4' && (pf(crowe).from || {}).A === 'Champion of the Order of Purifiers' && pf(crowe, 1).A === '2' && (U(r, 'strike-squad') || {}).copies === 2
      && st(gm, 'Paladin Squad').OC === '1' && ((gm || {}).abilities || []).some(a => a.name === 'Ancient’s Banner')
      && JSON.stringify((r.army.gwValues || []).map(g => g.unit + ' ' + g.row + ' ' + g.field + ' ' + g.export + ' ' + g.gw)) === JSON.stringify(['Brotherhood Librarian Storm bolter BS 3+ 2+', 'Brotherhood Chaplain Storm bolter BS 3+ 2+']),
      'the friend’s Templars of Titan (Grey Knights): built at 2000 pts, Argent Assault and Banishers, the Grand Master the Warlord, Purifying Flame A from Champion of the Order of Purifiers, the banners’ OC GW’s with their line, the two Storm bolters’ BS GW’s in the note: ' + got(r));
    else ok(!r.ok && JSON.stringify(r.errors) === JSON.stringify(wantNo), 'the friend’s Templars of Titan (Grey Knights), Champion of the Order of Purifiers’ box not yet agreed: refused at its Purifying Flame A only, GW’s words quoted: want ' + JSON.stringify(wantNo) + ', got ' + got(r));
    report.push((r.ok ? 'accepted' : 'refused, the box not yet agreed') + ' (a friend’s export): Templars of Titan → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    // (the same with that box confirmed, as the two-reader rule will have it once reader 2 agrees: built, as above)
    const DA = Object.assign({}, DL, { agree:Object.assign({}, DL.agree, { boxes:Object.assign({}, (DL.agree || {}).boxes, key ? { [key]:{ b:['A'] } } : {}) }) });
    const ra = (() => { try { return I.make(I.slim(FRX('templars-of-titan')), DA, { id:'local-test', date:DATE }); } catch(e){ return { ok:false, errors:['crashed: ' + e.message] }; } })();
    ok(ra.ok && ra.army.pointsUsed === 2000 && pf(ra.army.units.find(u => u.id === 'castellan-crowe-purifier-squad')).A === '4', 'Templars of Titan with Champion of the Order of Purifiers’ box confirmed: built at 2000 pts: ' + got(ra));
    // (an unconfirmed reading is named only for a unit it reaches: with Sanctic Spearhead for its detachments (Mailed Fist: “Each time a
    // GREY KNIGHTS VEHICLE unit from your army Advances, … add 6" to the Move characteristic …”, a box not agreed) and a Strike Squad (INFANTRY)
    // at M 12" (GW's 6"), the generic refusal, never “with Mailed Fist” (the review's case, rv-gk/wrongrule.js))
    { const jw = FRX('templars-of-titan'), Fw = jw.roster.forces[0], dw = Fw.selections.find(s => s.name === 'Detachment');
      dw.selections = dw.selections.filter(s => s.name !== 'Argent Assault'); const bw = dw.selections.find(s => s.name === 'Banishers'); bw.name = 'Sanctic Spearhead'; bw.rules = [];
      const strip = s => { s.selections = (s.selections || []).filter(c => !/Sixty-sixth|Pyresoul|Psychic Celerity/.test(c.name)); s.selections.forEach(strip); }; Fw.selections.forEach(strip);
      const setM = s => { for(const pr of s.profiles || []) if(pr.typeName === 'Unit') for(const c of pr.characteristics) if(c.name === 'M') c.$text = '12"'; (s.selections || []).forEach(setM); }; setM(topF(jw, 'Strike Squad'));
      const rw = (() => { try { return I.make(I.slim(jw), DA, { id:'local-test', date:DATE }); } catch(e){ return { ok:false, errors:['crashed: ' + e.message] }; } })();
      ok(!rw.ok && JSON.stringify(rw.errors) === JSON.stringify(['unit Strike Squad: Strike Squad M is changed by a rule the app cannot name: not imported']),
        'Templars of Titan in Sanctic Spearhead, a Strike Squad at M 12": refused, no rule named (Mailed Fist reaches GREY KNIGHTS VEHICLE units only): ' + got(rw));
      report.push('negative (a friend’s export changed): Templars of Titan in Sanctic Spearhead, a Strike Squad at M 12" → ' + (rw.ok ? 'IMPORTED' : rw.errors.join('; '))); }
    // (a third Paladin with a heavy weapon by the "up to 2" swap among the 8 of the Grand Master's squad, four heavy weapons with the banner
    // Paladin's incinerator: GW's "For every 5 models in this unit, up to 2 Paladins can each
    // have their storm bolter replaced with one of the following:", 2 in a unit of 8)
    const j3 = FRX('templars-of-titan'), pal = topF(j3, 'Paladin Squad'), m3 = kidF(pal, 'Paladin'); m3.number = 2; for(const x of m3.selections) x.number = 2;
    const hv = clone(kidF(pal, 'Paladin with Heavy Weapon')); hv.id = 'friend-test-hv'; hv.number = 1; for(const x of hv.selections) x.number = 1; pal.selections.push(hv);
    const r3 = (() => { try { return I.make(I.slim(j3), DA, { id:'local-test', date:DATE }); } catch(e){ return { ok:false, errors:['crashed: ' + e.message] }; } })();
    ok(!r3.ok && r3.errors.length === 1 && /^unit Grand Master \+ Paladin Squad not imported: its wargear \(.*\) is more than GW’s datasheet Paladin Squad allows a unit of 8 models \(“For every 5 models in this unit, up to 2 Paladins can each have their storm bolter replaced with one of the following:”/.test(r3.errors[0]),
      'Templars of Titan, three Paladins with a heavy weapon by the “up to 2” swap (four heavy weapons with the banner’s) among 8: refused, quoting GW’s options: ' + got(r3));
    report.push('negative (a friend’s export changed): Templars of Titan, four heavy weapons among 8 Paladins (three by the “up to 2” swap) → ' + (r3.ok ? 'IMPORTED' : r3.errors.join('; '))); }
  // (The Exiled Legion, Chaos Daemons in Blood Legion and Warptide: the export's Ld 6+ on the Bloodletters and Bloodcrushers with their
  // Daemonic Icon and on the leader in their unit is GW's "Daemonic Icon: Models in the bearer’s unit have a Leadership characteristic of
  // 6+.", which the app does not count: GW's 7+ kept, Daemonic Icon's line under the profile (as Vexilla's +1 OC). Built at 1995 pts)
  { const r = phone(FRX('the-exiled-legion')), sk = U(r, 'skulltaker-bloodletters'), cr = U(r, 'skullmaster-bloodcrushers'), fh = U(r, 'flesh-hounds');
    const icon = u => !!u && (u.abilities || []).some(a => a.name === 'Daemonic Icon');
    ok(r.ok && r.army.pointsUsed === 1995 && !(r.army.gwPoints || []).length && JSON.stringify(r.army.detachments) === JSON.stringify(['blood-legion', 'warptide'])
      && st(sk, 'Skulltaker').Ld === '7+' && st(sk, 'Bloodletters').Ld === '7+' && st(cr, 'Skullmaster').Ld === '7+' && icon(sk) && icon(cr) && icon(U(r, 'bloodmaster-bloodletters')) && !icon(fh),
      'the friend’s The Exiled Legion: built at 1995 pts, Ld GW’s 7+ with Daemonic Icon’s line on the three units whose export takes it: ' + got(r));
    report.push('accepted (a friend’s export): The Exiled Legion → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    // (its first Bloodletters without their Daemonic Icon, the Ld 6+ left: no rule of the list gives it, refused as before)
    const j1 = FRX('the-exiled-legion'), b1 = topF(j1, 'Bloodletters'); b1.selections = b1.selections.filter(c => c.name !== 'Daemonic Icon');
    const r1 = phone(j1), w1 = ['unit Skulltaker + Bloodletters: Skulltaker Ld is changed by a rule the app cannot name: not imported', 'unit Skulltaker + Bloodletters: Bloodletters Ld is changed by a rule the app cannot name: not imported'];
    ok(!r1.ok && JSON.stringify(r1.errors) === JSON.stringify(w1), 'The Exiled Legion, its Bloodletters without the Daemonic Icon at Ld 6+, refused: ' + got(r1));
    // (and with it at Ld 5+: not Daemonic Icon's 6+, refused)
    const j2 = FRX('the-exiled-legion'); for(const p of topF(j2, 'Bloodletters').profiles) if(p.typeName === 'Unit') p.characteristics.find(c => c.name === 'LD').$text = '5+';
    const r2 = phone(j2);
    ok(!r2.ok && JSON.stringify(r2.errors) === JSON.stringify(['unit Skulltaker + Bloodletters: Bloodletters Ld is changed by a rule the app cannot name: not imported']), 'The Exiled Legion, its Bloodletters with the Daemonic Icon at Ld 5+, refused: ' + got(r2));
    report.push('negative (a friend’s export changed): The Exiled Legion’s Bloodletters without the icon at Ld 6+ / with it at Ld 5+ → ' + [r1, r2].map(x => x.ok ? 'IMPORTED' : x.errors.join('; ')).join(' | ')); }
  // (Fellhammer Task Force, Chaos Space Marines in Cabal of Chaos and Fellhammer Siege-host: built at 2000 pts. The Heretic Astartes Daemon
  // Prince's "Mark of Nurgle" (with its category NURGLE) notes GW's Daemonic Allegiance, "you must select one of the keywords below": NURGLE,
  // T 11 from Daemonic Allegiance; New Recruit's "Chosen w/ …", "Biker w/ meltagun" and the Terminators' "Heavy weapon", "Paired accursed
  // weapons", "Power fist and combi-bolter" are GW's lines; the Chosen's power fist and the Bikers' meltaguns within GW's WARGEAR OPTIONS)
  { const r = phone(FRX('fellhammer-task-force')), dp = U(r, 'heretic-astartes-daemon-prince'), ch = U(r, 'abaddon-the-despoiler-chosen'), bk = U(r, 'chaos-bikers'), tm = U(r, 'sorcerer-in-terminator-armour-chaos-terminator-squad');
    const dps = st(dp, 'Heretic Astartes Daemon Prince');
    ok(r.ok && r.army.pointsUsed === 2000 && !(r.army.gwPoints || []).length && JSON.stringify(r.army.detachments) === JSON.stringify(['cabal-of-chaos', 'fellhammer-siege-host'])
      && ((dp || {}).kw || []).includes('Nurgle') && dps.T === '11' && (dps.from || {}).T === 'Daemonic Allegiance' && (ch || {}).pts === 560 && !!wpn(ch, 'Power fist') && (bk || {}).copies === 2 && !!wpn(bk, 'Meltagun') && (tm || {}).pts === 485 && !!wpn(tm, 'Reaper autocannon'),
      'the friend’s Fellhammer Task Force: built at 2000 pts, its Daemon Prince NURGLE (T 11 from Daemonic Allegiance), Chosen, Bikers and Terminators by GW’s WARGEAR OPTIONS: ' + got(r));
    report.push('accepted (a friend’s export): Fellhammer Task Force → ' + (r.ok ? r.army.units.length + ' units, ' + r.army.pointsUsed + ' pts' : r.errors.join('; ')));
    const neg = (what, change, want) => { const j = FRX('fellhammer-task-force'); change(j); const x = phone(j);
      ok(!x.ok && JSON.stringify(x.errors) === JSON.stringify(want), 'Fellhammer Task Force, ' + what + ', refused: want ' + JSON.stringify(want) + ', got ' + got(x));
      report.push('negative (a friend’s export changed): Fellhammer Task Force, ' + what + ' → ' + (x.ok ? 'IMPORTED' : x.errors.join('; '))); };
    // (a mark that is not the prince's noted god, "Mark of Khorne" with the category NURGLE: a Mark of Chaos outside Pactbound Zealots, as before)
    neg('its Daemon Prince’s Mark of Khorne (its category NURGLE)', j => { kidF(topF(j, 'Heretic Astartes Daemon Prince'), 'Mark of Nurgle').name = 'Mark of Khorne'; },
      ['option Mark of Khorne on unit Heretic Astartes Daemon Prince not imported: a Mark of Chaos, which only Pactbound Zealots’ Marks of Chaos has a unit select (“When mustering your army, when you select a HERETIC ASTARTES unit to include in your army, if that unit is not an EPIC HERO and does not already have one of the following keywords, you must select one for that unit and note it on your Army Roster: KHORNE, TZEENTCH, NURGLE, SLAANESH, CHAOS UNDIVIDED.”), and the list’s detachments are not Pactbound Zealots']);
    // (the power fist on a Chosen whose boltgun is gone: GW's "1 model equipped with a boltgun can …. That model’s boltgun cannot be replaced.")
    neg('a Chosen with a power fist and no boltgun', j => { const m = kidF(topF(j, 'Chosen'), 'Chosen w/ power fist and bolt pistol'); m.selections = m.selections.filter(x => x.name !== 'Boltgun'); },
      ['unit Abaddon the Despoiler + Chosen not imported: Chosen w/ power fist and bolt pistol with Bolt pistol and Power fist is not what GW’s datasheet Chosen allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)']);
    // (a third power fist in a unit of 10: GW's 1 for every 5 models, the Champion's and one Chosen's)
    neg('three power fists among 10 Chosen', j => { const c = topF(j, 'Chosen'), m = kidF(c, 'Chosen w/ boltgun'), pf = clone(kidF(kidF(c, 'Chosen w/ power fist and bolt pistol'), 'Power fist')); m.number = 5;
        const n = clone(m); n.id = 'friend-test-pf'; n.number = 1; n.name = 'Chosen w/ power fist and bolt pistol'; n.selections = n.selections.filter(x => x.name !== 'Accursed weapon').map(x => Object.assign(x, { number:1 })); n.selections.push(Object.assign(pf, { number:1 })); c.selections.push(n); },
      ['unit Abaddon the Despoiler + Chosen not imported: its wargear (Chosen Champion with Bolt pistol, Power fist and Boltgun; 5× Chosen w/ boltgun with Accursed weapon, Bolt pistol and Boltgun; 2× Chosen w/ paired accursed weapons and plasma pistol with Paired accursed weapons and Plasma pistol; Chosen w/ power fist and bolt pistol with Bolt pistol, Boltgun and Power fist; Chosen w/ power fist and bolt pistol with Bolt pistol, Boltgun and Power fist; Chaos icon) is more than GW’s datasheet Chosen allows a unit of 10 models (“For every 5 models in this unit, up to 2 models can each have their bolt pistol replaced with 1 plasma pistol.” “For every 5 models in this unit, up to 2 models can each have their boltgun replaced with 1 combi-weapon.” “For every 5 models in this unit, 1 model’s boltgun and accursed weapon can be replaced with 1 paired accursed weapons.” “For every 5 models in this unit, 1 model equipped with a boltgun can have its accursed weapon replaced with 1 power fist. That model’s boltgun cannot be replaced.” “1 model can be equipped with 1 Chaos icon.”)']);
    // (a Biker with a combi-weapon and a meltagun: GW's "… replaced with 1 combi-weapon, or can be equipped with one of the following", one or the other)
    const combiW = j => { const cb = kidF(kidF(topF(j, 'Chaos Bikers'), 'Biker w/ meltagun'), 'Combi-bolter'); cb.name = 'Combi-weapon';
      for(const p of cb.profiles || []){ p.name = 'Combi-weapon'; const v = { Range:'24"', A:'1', BS:'4+', S:'5', AP:'-1', D:'1', Keywords:'Anti-infantry 4+, Devastating Wounds, Rapid Fire 1' }; for(const c of p.characteristics) if(c.name in v) c.$text = v[c.name]; } return cb; };
    neg('two Bikers each with a combi-weapon and a meltagun', combiW,
      ['unit Chaos Bikers not imported: 2× Biker w/ meltagun with Close combat weapon, Combi-weapon, Meltagun and Astartes chainsword is not what GW’s datasheet Chaos Bikers allows (its UNIT COMPOSITION and WARGEAR OPTIONS: no mix of its WARGEAR OPTIONS gives all of it at once)']);
    // (three Bikers with a meltagun: GW's "Up to 2 Chaos Bikers")
    neg('three Bikers with a meltagun', j => { const m = kidF(topF(j, 'Chaos Bikers'), 'Biker w/ meltagun'); m.number = 3; for(const x of m.selections) x.number = 3; },
      ['unit Chaos Bikers not imported: its wargear (Biker Champion with Close combat weapon, Combi-bolter and Power fist; 3× Biker w/ meltagun with Close combat weapon, Combi-bolter, Meltagun and Astartes chainsword; Chaos icon) is more than GW’s datasheet Chaos Bikers allows a unit of 4 models (“The Biker Champion’s bolt pistol can be replaced with one of the following:” “Up to 2 Chaos Bikers can each have their combi-bolter replaced with 1 combi-weapon, or can be equipped with one of the following:” “1 model can be equipped with 1 Chaos icon.”)']);
    // (and one Biker with the combi-weapon, the other with the meltagun: each one choice of the sentence, two in all: built)
    { const j = FRX('fellhammer-task-force'), b = topF(j, 'Chaos Bikers'), m = kidF(b, 'Biker w/ meltagun'); m.number = 1; for(const x of m.selections) x.number = 1;
      const n = clone(m); n.id = 'friend-test-cw'; n.selections = n.selections.filter(x => x.name !== 'Meltagun'); b.selections.push(n); combiW({ roster:{ forces:[{ selections:[{ name:'Chaos Bikers', selections:[n] }] }] } });
      n.name = 'Chaos Biker'; const x = phone(j), bk2 = x.ok && x.army.units.find(u => u.id === 'chaos-bikers');
      ok(x.ok && x.army.pointsUsed === 2000 && !!wpn(bk2, 'Combi-weapon') && !!wpn(bk2, 'Meltagun'), 'Fellhammer Task Force, a Biker with a combi-weapon and one with a meltagun: built: ' + got(x));
      report.push('accepted (a friend’s export changed): Fellhammer Task Force, a Biker with a combi-weapon and one with a meltagun → ' + (x.ok ? x.army.pointsUsed + ' pts' : x.errors.join('; '))); } } }

/* 7c. ids are the catalogue's, not the lists' (the owner's decision of 13 Dec 2026, "each unit should have an ID permanently regardless of
   lists"): every fixture export of a faction the app imports (World Eaters, Chaos Daemons, Adeptus Custodes, Imperial Knights, Dark Angels,
   Tyranids), imported on this data.js with no built-in list at all (ARMIES emptied), (a) has no selection "not recognized", and (b) gives
   exactly what it gives with the lists: adding or removing a list changes nothing an import recognises. And an id two exports name
   differently (NR_IDS conflicts) is refused, naming both, never one picked */
{ const NOL = Object.assign({}, DL, { armies:[] }), facs = new Set(Object.values(DL.factions).map(f => f.name));
  let n = 0;
  for(const f of fs.readdirSync(path.join(ROOT, 'verify/sources/fixtures/nr-json')).filter(x => x.endsWith('.json')).sort()){
    const j = FXEXP(f.replace(/\.json$/, '')), fac = String((j.roster.forces[0] || {}).catalogueName || '').split(' - ').pop(); if(!facs.has(fac)) continue;
    n++;
    const a = impOn(DL, JSON.parse(JSON.stringify(j))), b = impOn(NOL, JSON.parse(JSON.stringify(j)));
    const unrec = (b.errors || []).filter(e => /not recognized/.test(e) && !/^warlord not recognized/.test(e));
    ok(!unrec.length, 'ids without lists: ' + f + ' (' + fac + ') has no selection the app does not recognise: ' + JSON.stringify(unrec));
    const sum = r => JSON.stringify(r.ok ? { pts:r.army.pointsUsed, units:r.army.units.map(u => u.id) } : r.errors);
    ok(sum(a) === sum(b), 'ids without lists: ' + f + ' imports the same with and without the built-in lists: ' + sum(a) + ' / ' + sum(b));
    report.push('ids without lists: ' + f + ' → ' + (b.ok ? 'builds, ' + b.army.pointsUsed + ' pts' : 'refused: ' + b.errors.slice(0, 2).join('; ') + (b.errors.length > 2 ? ' …' : '')));
  }
  ok(n >= 12, 'ids without lists: the fixture exports of the factions the app imports: ' + n);
  // (a conflict: an id of the 6-bigs export given a second name)
  const j = FXEXP('6-bigs'), u = j.roster.forces[0].selections.find(s => s.type !== 'upgrade'), id = String(u.entryId).split('::').pop();
  const NC = Object.assign({}, DL, { nrIds:Object.assign({}, DL.nrIds, { conflicts:{ ['names|' + id]:[JSON.stringify(u.name), JSON.stringify('Another Name')] } }) });
  const r = impOn(NC, j), want = 'selection ' + u.name + ' not recognized: New Recruit’s id ' + id + ' is "' + u.name + '" in one export of the owner’s, "Another Name" in another (names)';
  ok(!r.ok && (r.errors || []).includes(want), 'ids: a conflicting id is refused, naming both: want ' + JSON.stringify(want) + ', got ' + JSON.stringify(r.ok ? 'imported' : r.errors)); }

const outF = path.join(ROOT, 'verify/out/import.json');
fs.mkdirSync(path.dirname(outF), { recursive:true });
fs.writeFileSync(outF, JSON.stringify({ check:'import', checks, fails, report }, null, 1) + '\n');
console.log('import: ' + same + ' of ' + (same + differs) + ' exported lists import identically (' + differs + ' exports differ from the app’s list' + (differs ? ': ' + Object.keys(EXPORT_DIFFERS).join(', ') : '') + '), ' +
  none + ' without a list refused, ' + NEGATIVE.length + ' changed exports refused; ' + checks + ' checks, ' + fails.length + ' failures');
for(const r of report) console.log('  ' + r);
for(const f of fails) console.log('  FAIL ' + f);
process.exit(fails.length ? 1 : 0);
