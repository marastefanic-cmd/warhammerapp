/* builder.js: a list, built from New Recruit's export and data.js alone. The app (app.html, through import.js) and the gate
   (verify/build-parity.js) run this same file; it reads no file and asks no network (browser and Node alike).

   WH_BUILDER.build(exportJson, WH_DATA, { id, date }) → { ok:true, army, notes } | { ok:false, errors:[...] }
     army: the list as data.js stores it (ARMIES: each unit entry names its datasheet and holds only what the list chose); the app
     joins it with DATASHEETS as for its own lists (WH_DATA.resolve). Built only for a faction with a full catalogue in data.js (every
     datasheet and detachment: DATASHEETS rows with points); a list of another faction is refused here (import.js copies it).
   (The input formats, .ros, .rosz and New Recruit's text formats, are read into the export's shape by import.js.)
   (IRONBUILT's roster JSON, the same shape, is read too: a selection with no entryId is found by its exact name; its "Upgrades" group
   is an enhancement's; a wargear selection with no group takes the option that keeps GW's limits; "-" is no weapon keyword.)

   Deterministic (the date is an input). Nothing shown is the export's: names, values and counts are GW's tables' and the rules', the
   export says only what was selected, and a value it shows is compared with the one worked out (a difference refuses it). */
(function(root){
'use strict';

// ---------------------------------------------------------------- names
const nn = s => String(s == null ? '' : s).normalize('NFC')
  .replace(/[’‘ʼ′]/g, "'").replace(/[“”″]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/…/g, '...').replace(/ /g, ' ')
  .replace(/\s+/g, ' ').trim();
const lc = s => nn(s).toLowerCase();
const typo = s => String(s).replace(/'/g, '’');                 // the app's apostrophes
const tn = s => typo(nn(s));
const lastId = e => String(e || '').split('::').pop();
const ptsOf = s => ((s && s.costs) || []).filter(c => c.name === 'pts').reduce((t, c) => t + (Number(c.value) || 0), 0);
const kids = s => (s && s.selections) || [];
// ---- a keyword a datasheet has its model select when mustering (Daemonic Allegiance: "When you select this model to include in your army,
// you must select one of the keywords below. Until the end of the battle, this model has that keyword …", its keywords the bold heads of
// its lines, "**Khorne:**" (Heretic Astartes Daemon Prince) or "**KHORNE** –" (Soul Grinders)): allegianceOf(S) { ab, sentence, gods }, or
// null; allegianceSels(S, part): the ones the export notes, a selection in an Allegiance group or a category of the part named by one
const ALLEG_RE = /you must select one of the keywords below\./;
function allegianceOf(S){
  const ab = ((S && S.abilities) || []).find(a => /Allegiance$/.test(a.name) && ALLEG_RE.test(String(a.text || ''))); if(!ab) return null;
  const gods = [...String(ab.text).matchAll(/^\*\*([A-Za-z]+)(?::\*\*| ?\*\* –)/gm)].map(m => m[1].toLowerCase().replace(/^./, c => c.toUpperCase()));
  const sentence = (/When you select this model to include in your army, you must select one of the keywords below\./.exec(String(ab.text)) || [''])[0];
  return gods.length ? { ab, sentence, gods } : null;
}
// (a selection that notes the datasheet's Allegiance: no wargear of the model)
const isAllegianceSel = (S, c) => !!c && /Allegiance/i.test(String(c.group || '')) && !!allegianceOf(S) && allegianceOf(S).gods.some(g => g.toLowerCase() === String(c.name || '').trim().toLowerCase());
function allegianceSels(S, part){
  const AL = allegianceOf(S); if(!AL) return [];
  const god = n => AL.gods.find(g => g.toLowerCase() === String(n || '').trim().toLowerCase()), out = [];
  for(const c of (part && part.categories) || []){ const g = god(c.name); if(g) out.push(g); }
  const walk = s => { for(const c of kids(s)){ if(c.type !== 'model' && /Allegiance/i.test(String(c.group || ''))){ const g = god(c.name); if(g) out.push(g); } walk(c); } };
  walk(part); return [...new Set(out)];
}
// (a god's line of the Allegiance, GW's words as the ability prints them, bold marks left out: "Khorne: Add 2 to the Strength characteristic
// of this model's hellforged weapons." / "TZEENTCH – This model is additionally equipped with: torrent of burning blood"; its lead, the
// god's "**Khorne:**" or "**KHORNE** –", in raw)
function allegianceLine(AL, god){
  const l = String(AL.ab.text).split('\n').find(x => new RegExp('^\\*\\*' + god + '(?::\\*\\*| ?\\*\\* –)', 'i').test(x)); if(!l) return null;
  return { raw:l, text:l.replace(/\*\*/g, '').trim(), colon:/^\*\*[A-Za-z]+:\*\*/.test(l) };
}
// (the characteristic modifier a god's "**Khorne:**" line states, "this model has that keyword and the characteristic modifier stated for that
// keyword below" (Heretic Astartes Daemon Prince), as its words say: { line, box } with a box as marksOf counts one, the weapon its words
// name; { line, bad:true } for words of another shape (never guessed); null for a line that states no modifier ("**KHORNE** – This model is
// additionally equipped with: …", the Soul Grinders' wargear, which the export's own weapons carry))
// (a box's weapon words reach a row as marksOf's scoped() has it: its group, or its name where it has none, case aside ("Hellforged
// weapons" reaches strike and sweep; "strike" reaches no row of that group); one helper for both, so a line is read only as it applies)
const weaponNamed = (row, words) => lc(words) === lc(row.group || row.name);
// (S, the datasheet: a weapon its words name is one of its ranged or melee rows (weaponNamed); words that name none are refused as
// unreadable, never a box that reaches no row; an inch mark only with Move, a distance)
function allegianceMod(AL, god, S){
  const L = allegianceLine(AL, god); if(!L || !L.colon) return null;
  const body = L.text.replace(/^[A-Za-z]+:\s*/, ''); let m;
  if((m = /^Add (\d+) to the (Strength|Attacks) characteristic of (?:this model['’]s|its) ([a-z ]+)\.$/.exec(body))){
    const rows = ((S && S.ranged) || []).concat((S && S.melee) || []);
    if(!rows.some(r => weaponNamed(r, m[3]))) return { line:L.text, bad:true };
    return { line:L.text, box:{ b:[{ kind:'all', on:[], fx:[[m[2] === 'Strength' ? 's' : 'a', +m[1]]], scope:{ weapon:m[3], models:'model' } }] } }; }
  if((m = /^Add (\d+) to (?:its|this model['’]s) Toughness characteristic\.$/.exec(body))) return { line:L.text, box:{ st:[{ on:[], st:[['tAdd', +m[1]]] }] } };
  if((m = /^Add (\d+)"? to (?:its|this model['’]s) Move characteristic\.$/.exec(body))) return { line:L.text, box:{ st:[{ on:[], st:[['mAdd', +m[1]]] }] } };
  return { line:L.text, bad:true };
}
// ---- a mark a detachment's rule has each unit select when mustering, noted on the Army Roster (Pactbound Zealots' Marks of Chaos: "When
// mustering your army, when you select a HERETIC ASTARTES unit to include in your army, if that unit is not an EPIC HERO and does not already
// have one of the following keywords, you must select one for that unit and note it on your Army Roster: KHORNE, TZEENTCH, NURGLE, SLAANESH,
// CHAOS UNDIVIDED."): markRule(dets) gives { rule, text, marks } (GW's keywords, title case), or null
const MARK_RE = /you must select one for that unit and note it on your Army Roster: ((?:\*\*[^*]+\*\*[.,]? ?)+)/;
function markRule(dets){
  for(const d of dets || []) for(const r of [d.rule].concat(d.moreRules || []).filter(Boolean)){ const m = MARK_RE.exec(String(r.text || '')); if(!m) continue;
    // (its sentence, "When mustering your army, … CHAOS UNDIVIDED.", the words a refusal or a keyword's note quotes)
    const line = (String(r.text).split('\n').find(l => MARK_RE.test(l)) || '').split(/(?<=\.)\s+(?=[A-Z*])/).find(x => MARK_RE.test(x)) || '';
    return { rule:r.name, det:d.name, text:line.replace(/\*\*/g, ''), marks:[...m[1].matchAll(/\*\*([^*]+)\*\*/g)].map(x => x[1].toLowerCase().replace(/(^|\s)([a-z])/g, (z, a, c) => a + c.toUpperCase())) }; }
  return null;
}
// the mark the export notes for one datasheet's part: a selection of its, at any depth, named by one of the rule's keywords ("Khorne", or
// "Mark of Khorne"), in a group of marks or named "Mark of …" (New Recruit's way to note a choice on the roster, as for an Allegiance):
// every one it notes (none, one, or several: the caller says which is wrong)
function markSels(MR, part){
  if(!MR) return [];
  const out = [], walk = s => { for(const c of kids(s)){ if(c.type !== 'model'){ const n = String(c.name || '').replace(/^Mark of /i, '').trim();
      const k = MR.marks.find(x => x.toLowerCase() === n.toLowerCase()); if(k && (/mark/i.test(String(c.group || '')) || /^Mark of /i.test(String(c.name || '')))) out.push(k); } walk(c); } };
  walk(part); return [...new Set(out)];
}
const costOf = s => ptsOf(s) + kids(s).reduce((t, c) => t + costOf(c), 0);
const uniq = a => a.filter((x, i) => a.indexOf(x) === i);
// the rows of GW's WARGEAR OPTIONS costs (DATASHEETS points.wargear, "per Praesidium Shield 25") a selection of this name takes: the row
// of its name, or of each item of a bundle it names (New Recruit's one option "Paragon Blade & Praesidium Shield" is GW's Praesidium
// Shield), names compared in the singular (New Recruit's "Twin Killsaw", GW's "per Twin Killsaws 5"). The one matcher: the gate step
// points (verify/points.js) prices a list's wargear with this same function.
const sing = s => String(s).toLowerCase().replace(/[’‘']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim().split(' ').map(w => w.replace(/ies$/, 'y').replace(/(?<=[a-z])xes$/, 'x').replace(/(?<!s)s$/, '')).join(' ');
const wargearOf = (P, name) => { const rows = (P && P.wargear) || [], n = sing(name), hit = rows.filter(w => sing(w.name) === n);
  if(hit.length) return hit;
  const parts = lc(name).split(/\s*(?:&|,|\band\b)\s*/).filter(Boolean).map(sing);
  return parts.length > 1 ? rows.filter(w => parts.includes(sing(w.name))) : []; };
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const ROLES = ['Epic Hero', 'Character', 'Battleline', 'Dedicated Transport', 'Infantry', 'Mounted', 'Beast', 'Swarm', 'Vehicle', 'Monster', 'Fortification'];
// the key order data.js writes (verify/tables.js TABLE_ORDER, with ds after id and why last)
const ORDER = {
  unit:['id','ds','name','short','role','pts','copies','ptsNote','enhancement','enhOn','upgrade','warlord','warlordOn','ref','leads','also','support','models','unplaced','gear','stats','ranged','melee','abilities','rules','kw','kwNote','kwOnly','partialRules','srcNote','why'],
  stats:['name','M','T','Sv','W','Ld','OC','InSv','base','printed','from','gwx','baseWith','own'],
  ranged:['group','fireAll','name','who','n','carrier','enh','gwEnh','hunter','range','A','BS','S','AP','D','kw','own','from','gwx'],
  melee:['group','name','who','n','carrier','enh','gwEnh','hunter','range','A','WS','S','AP','D','kw','from','gwx','own'],
  abilities:['name','who','tag','at','damaged','na','ph','turn','turns','note','text','readOf']
};
const sorted = (o, keys) => { const out = {}; for(const k of keys) if(k in o) out[k] = o[k]; for(const k of Object.keys(o)) if(!(k in out)) out[k] = o[k]; return out; };

// ---------------------------------------------------------------- the export's shape (a malformed export is refused, never half read)
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const optArr = v => v === undefined || Array.isArray(v);
function malformed(j){
  if(!isObj(j) || !isObj(j.roster) || !Array.isArray(j.roster.forces)) return 'no roster';
  const R = j.roster;
  if(!optArr(R.costs) || !optArr(R.costLimits) || ![...(R.costs || []), ...(R.costLimits || [])].every(isObj)) return 'its points are malformed';
  if(R.forces.length !== 1 || !isObj(R.forces[0])) return null;
  const F = R.forces[0];
  if(!Array.isArray(F.selections)) return 'the force has no selections';
  let bad = null;
  const sel = (s, d) => {
    if(bad) return;
    if(!isObj(s) || (s.entryId !== undefined && typeof s.entryId !== 'string') || typeof s.name !== 'string' || typeof s.type !== 'string' || !Number.isInteger(s.number) || s.number < 0 ||
      !optArr(s.selections) || !optArr(s.costs) || !optArr(s.associations) || !optArr(s.profiles) || !optArr(s.categories) || !(s.costs || []).every(isObj) ||
      !(s.associations || []).every(isObj) || !(s.profiles || []).every(p => isObj(p) && typeof p.name === 'string' && optArr(p.characteristics)) || d > 12){ bad = 'a selection is malformed'; return; }
    for(const c of s.selections || []) sel(c, d + 1);
  };
  for(const s of F.selections) sel(s, 0);
  return bad;
}

// ---------------------------------------------------------------- the faction's catalogue in data.js
// (a faction is catalogued when data.js has its whole catalogue: DATASHEETS rows with GW's points, verify/from-waha.js --write)
const catalogued = (D, fac) => Object.values(D.datasheets || {}).some(r => r.faction === fac && r.points);
// the refusal of an export whose faction data.js does not have: "faction Orks is not in the app yet: the app imports Adeptus Custodes, ...
// lists" (import.js says the same)
const notInApp = (D, F) => 'faction ' + (String(F.catalogueName || F.catalogueId || '?').split(' - ').pop().trim() || '?') + ' is not in the app yet: the app imports ' +
  and(Object.values(D.factions || {}).map(f => f.name).sort()) + ' lists';
const catalogues = D => uniq(Object.values(D.datasheets || {}).filter(r => r.points).map(r => r.faction)).sort();
const factionName = (D, fac) => ((D.factions || {})[fac] || {}).name || fac;

// ---------------------------------------------------------------- the list's top-level selections (as import.js reads them)
function topLevel(j, D, err){
  const B = D.nrIds || {}, T = {};
  for(const k of ['factions', 'roots', 'battleSizes', 'limits', 'dispositions', 'detachments', 'config', 'configKids', 'info', 'infoKids', 'names'].concat(Object.keys(B))) T[k] = Object.assign(Object.create(null), B[k]);
  // (an id the owner's exports give two values, NR_IDS conflicts (verify/sources/nr-ids.json): the selection is refused, naming them, never
  // one of them picked)
  { const C = B.conflicts || {}, seen = new Set(), walk = s => { const id = lastId(s.entryId);
      for(const [k, vs] of Object.entries(C)) if(k.split('|')[1] === id && !seen.has(k)){ seen.add(k); err('selection ' + nn(s.name) + ' not recognized: New Recruit’s id ' + id + ' is ' + vs.join(' in one export of the owner’s, ') + ' in another (' + k.split('|')[0] + ')'); }
      (s.selections || []).forEach(walk); };
    ((j.roster.forces[0] || {}).selections || []).forEach(walk); }
  // a selection is looked up by its id where a known export has shown that id (NR_IDS), else by its exact New Recruit name: the one
  // thing of those tables with that name (none, or more than one meaning: not recognized, never guessed)
  const idOf = (s, tabs) => { const id = lastId(s.entryId); if(tabs.some(t => T[t][id] !== undefined)) return id;
    const hit = []; for(const t of tabs) for(const k of Object.keys(T[t])) if(T.names[k] === nn(s.name)) hit.push([k, t + '\u0000' + JSON.stringify(T[t][k])]);
    return hit.length && hit.every(h => h[1] === hit[0][1]) ? hit[0][0] : id; };
  const facByName = F => { const n = String(F.catalogueName || '').split(' - ').pop(), hit = Object.keys(D.factions || {}).filter(k => nn(D.factions[k].name).toLowerCase() === nn(n).toLowerCase()); return hit.length === 1 ? hit[0] : null; };
  // (a Force Disposition by its name: one a detachment of data.js allows, GW's five)
  const DISPS = []; for(const f of Object.values(D.factions || {})) for(const d of Object.values(f.detachments || {})) for(const x of d.dispositions || []) if(!DISPS.includes(x)) DISPS.push(x);
  const F = j.roster.forces[0], sels = F.selections || [];
  // (the faction by the export's catalogue name; a catalogue id a known export has shown must be that faction's)
  const facN = facByName(F), fac = facN && (!T.factions[F.catalogueId] || T.factions[F.catalogueId] === facN) ? facN : null;
  const top = sels.filter(s => s.type === 'upgrade');
  let battleSize = null, disposition = null; const dets = [], config = {}, seen = {};
  const KIND = { battleSize:'battle size', disposition:'disposition', detachment:'detachment' };
  const FAC = fac && D.factions[fac];
  for(const t of top){
    const id = idOf(t, ['roots', 'info', 'config']), ks = kids(t);
    if(Number(t.number) !== 1){ err('selection ' + t.number + '× ' + nn(t.name) + ' not recognized'); continue; }
    // (a known id under another name is not that selection)
    if(T.names[id] !== undefined && T.names[id] !== nn(t.name)){ err('selection ' + nn(t.name) + ' not recognized'); continue; }
    if(T.info[id]){
      for(const c of ks) if(T.infoKids[idOf(c, ['infoKids'])] !== nn(c.name) || kids(c).length || Number(c.number) !== 1) err('selection ' + nn(c.name) + ' in ' + nn(t.name) + ' not recognized');
      continue;
    }
    if(T.config[id]){
      const key = T.config[id];
      if(key in config){ err('selection ' + nn(t.name) + ' twice not recognized'); continue; }
      const odd = ks.filter(c => T.configKids[idOf(c, ['configKids'])] !== nn(c.name) || kids(c).length || Number(c.number) !== 1);
      for(const c of odd) err('selection ' + nn(c.name) + ' in ' + nn(t.name) + ' not recognized');
      if(!odd.length && ks.length) config[key] = ks.map(c => tn(c.name)).join(', ');
      continue;
    }
    const kind = T.roots[id];
    if(!kind){ err('selection ' + nn(t.name) + ' not recognized'); continue; }
    if(seen[kind]){ err(KIND[kind] + ' selection ' + nn(t.name) + ' twice not recognized'); continue; }
    seen[kind] = true;
    for(const c of ks){
      const cid = idOf(c, [kind === 'battleSize' ? 'battleSizes' : kind === 'disposition' ? 'dispositions' : 'detachments']), nm = nn(c.name), once = Number(c.number) === 1 && !kids(c).length;
      if(kind === 'battleSize' && T.battleSizes[cid] && T.names[cid] === nm && once){ if(battleSize) err('battle size ' + nm + ' not recognized (a list has one battle size)'); else battleSize = T.battleSizes[cid]; continue; }
      if(kind === 'disposition' && (T.dispositions[cid] === nm || (T.dispositions[cid] === undefined && DISPS.includes(nm))) && once){ if(disposition) err('disposition ' + nm + ' not recognized (a list has one Force Disposition)'); else disposition = nm; continue; }
      // (a detachment no known export has shown: the one detachment of the faction with exactly that name, GW's or New Recruit's spelling of it, or
      // Wahapedia's heading where GW's documents renamed it: Possessed Slaughterband, the name New Recruit's data had for Possessed Slaughterbound)
      // (an id a known export has shown for another faction's detachment of the same name, Space Marines' Assault Brethren in an Ultramarines
      // and a Dark Angels export: that id is the other faction's, this one is found by its name in the list's faction)
      const own = T.detachments[cid] && String(T.detachments[cid]).split('/')[0] === fac ? T.detachments[cid] : null;
      const dn = kind === 'detachment' && FAC && !own ? Object.keys(FAC.detachments).filter(k => [FAC.detachments[k].name, FAC.detachments[k].nr, FAC.detachments[k].waha].filter(Boolean).some(x => nn(x) === nm)) : [];
      const d = kind === 'detachment' && (own || (dn.length === 1 ? fac + '/' + dn[0] : null)), dk = d && d.split('/');
      if(d && once && FAC && dk[0] === fac && FAC.detachments[dk[1]] && [FAC.detachments[dk[1]].name, FAC.detachments[dk[1]].nr, FAC.detachments[dk[1]].waha].filter(Boolean).some(x => nn(x) === nm)){ if(dets.includes(dk[1])) err('detachment ' + nm + ' twice not recognized'); else dets.push(dk[1]); continue; }
      err(KIND[kind] + ' ' + (Number(c.number) !== 1 ? c.number + '× ' : '') + nm + ' not recognized');
    }
  }
  if(!battleSize && !seen.battleSize) err('battle size not recognized (the export names none)');
  if(!dets.length && !seen.detachment) err('detachment not recognized (the export names none)');
  // (a detachment the app has not read yet, a catalogue's aiStatus 'not-read': its rule, enhancements and stratagems have no readings or
  // summaries, so a sheet built with it would show nothing of what they do. Refused, named, until it is read: docs/catalog.md)
  for(const d of dets) if((FAC.detachments[d] || {}).aiStatus === 'not-read') err('detachment ' + FAC.detachments[d].name + ' not imported: the app has not read this detachment yet (its rules, enhancements and stratagems have no readings or summaries)');
  if(fac && !disposition && !seen.disposition) err('disposition not recognized (the export names none)');
  if(fac && disposition && dets.length && !dets.some(d => ((FAC.detachments[d] || {}).dispositions || []).includes(disposition)))
    err('disposition ' + disposition + ' not recognized: ' + and(dets.map(d => FAC.detachments[d].name)) + ' allow' + (dets.length > 1 ? '' : 's') + ' ' + and(uniq(dets.flatMap(d => FAC.detachments[d].dispositions || []))));
  return { fac, battleSize, disposition, dets, config, limit:battleSize ? (T.limits[battleSize] || null) : null };
}

// ---------------------------------------------------------------- the export's profiles, as verify/from-json.js reads them
const WEAPON = ['Ranged Weapons', 'Melee Weapons'];
const chars = p => Object.fromEntries((p.characteristics || []).map(c => [c.name, c.$text == null ? '' : String(c.$text)]));
const weaponShaped = p => p.typeName !== 'Unit' && ['Range', 'A', 'S', 'AP', 'D'].every(k => (p.characteristics || []).some(c => c.name === k)) && (p.characteristics || []).some(c => c.name === 'BS' || c.name === 'WS');
const isWeaponProf = p => WEAPON.includes(p.typeName) || weaponShaped(p);
const weaponKind = p => p.typeName === 'Ranged Weapons' || (!WEAPON.includes(p.typeName) && !/^melee$/i.test(chars(p).Range || '')) ? 'ranged' : 'melee';
const weaponProfiles = s => (s.profiles || []).filter(isWeaponProf);
const isWeaponSel = s => weaponProfiles(s).length > 0;
// (New Recruit's group "Enhancements…"; IRONBUILT's "Upgrades" for an enhancement GW tags Upgrade: an enhancement by its name, else refused, named)
const isEnh = s => /^(Enhancements|Upgrades$)/.test(s.group || '');
const isWarlord = s => nn(s.name) === 'Warlord' && s.type === 'upgrade';
// (a Mark of Chaos noted on the roster, markSels: a note of the list, no wargear of the unit)
const isMarkNote = s => !!s && s.type === 'upgrade' && (/mark/i.test(String(s.group || '')) || /^Mark of /i.test(String(s.name || ''))) && /^(?:Mark of )?(?:Khorne|Tzeentch|Nurgle|Slaanesh|Chaos Undivided)$/i.test(String(s.name || '').trim());
// "➤ Psychic tendril - neuroparasite (Destabilising Predation)": its group, name, the rules New Recruit names in brackets
function weaponName(prof, sel){
  let t = nn(prof.name).replace(/^➤\s*/, ''), m; const parens = [];
  while((m = /\s*\(([^()]*)\)$/.exec(t))){ if(!/^(x\d+|ranged|melee|Hunter: .*)$/i.test(m[1])) parens.unshift(m[1]); t = t.slice(0, m.index); }
  t = t.replace(/\[\d+\]/g, '').trim();
  const g = /^(.*?\S)\s*-\s+(\S.*)$/.exec(t);
  const w = { group:g ? g[1] : null, name:g ? g[2] : t, parens, hunter:/\bHUNTER:\s*\S/i.test(t) };
  if(!w.group && /^\s*➤/.test(prof.name) && sel && weaponProfiles(sel).length > 1) w.group = nn(sel.name);
  return w;
}
const statName = name => { let t = nn(name), m; const parens = []; while((m = /\s*\(([^()]*)\)$/.exec(t))){ parens.unshift(m[1]); t = t.slice(0, m.index); } return { name:t, parens }; };

// ---------------------------------------------------------------- one unit (a bodyguard and the characters attached to it)
function modelsOf(part){
  if(part.type === 'model') return [part];
  const out = [], walk = s => { for(const c of kids(s)){ if(c.type === 'model') out.push(c); else walk(c); } }; walk(part); return out;
}
// one model line's weapons (each as often as one model carries it) and its other wargear
// a weapon profile of the export: its datasheet row (by name and group, exact but for case and apostrophes), or null
// the weapon an enhancement gives, from its words ("This model has the following weapon:\nImperium’s Sword: Melee A6 WS2+ S7 AP-3 D3 []",
// "Da Gobshot Thunderbuss: 24" A6 BS4+ S7 AP-2 D2 [LETHAL HITS: non-MONSTER/VEHICLE, RAPID FIRE 6]"): a row, or null
function enhWeapon(e, name, kind){
  if(!e) return null;
  const ap = x => String(x).replace(/[’‘]/g, "'").toLowerCase();
  for(const l of String(e.text || '').split('\n')){
    const m = /^(.+?): (Melee|\d+") A(\S+) (BS|WS)(\S+) S(\S+) AP(\S+) D(\S+) \[(.*)\]$/.exec(l.trim());
    if(!m || ap(m[1]) !== ap(name) || (m[2] === 'Melee') !== (kind === 'melee')) continue;
    const r = { name:m[1], enh:true, range:m[2], A:m[3] }; r[m[4]] = m[5]; Object.assign(r, { S:m[6], AP:m[7], D:m[8], kw:splitKw(m[9]) });
    return r;
  }
  return null;
}
function rowOfProf(S, prof, sel){
  const kind = weaponKind(prof), w = weaponName(prof, sel);
  let hit = rowBy(S[kind], w.name, w.group);
  if(hit.length !== 1 && !w.group) hit = rowBy(S[kind], w.name, nn(sel.name));
  // (a bracket that is part of the profile's name, New Recruit's "➤ Plasma pistol (Standard)": the row of that whole name)
  if(hit.length !== 1 && w.parens.length) hit = rowBy(S[kind], w.name + w.parens.map(x => ' (' + x + ')').join(''), w.group || nn(sel.name));
  return hit.length === 1 ? { kind, row:hit[0] } : null;
}
const choiceOf = (S, name) => (S.options || []).flatMap(o => o.choices).find(c => lc(c.name) === lc(name)) || null;
// one model line's weapons (each as often as one model carries it) and its other wargear, named as GW's datasheet names them
function gearOf(m, per, S){
  const weapons = [], wargear = [], bundles = [];
  const walk = s => {
    for(const c of kids(s)){
      if(c.type === 'model' || isWarlord(c) || isMarkNote(c) || isAllegianceSel(S, c) || (isEnh(c) && !isWeaponSel(c))) continue;
      const n = Number(c.number) || 0;
      if(isWeaponSel(c)){ const names = uniq(weaponProfiles(c).map(p => { const r = rowOfProf(S, p, c); return r ? r.row.group || r.row.name : isEnh(c) ? weaponName(p, c).name : null; }).filter(Boolean)); for(const w of names) for(let k = 0; k < Math.round(n / per); k++) weapons.push(typo(w)); }
      else if(kids(c).some(isWeaponSel)) bundles.push(c);
      else { const ch = choiceOf(S, c.name); if(ch) wargear.push(tn(ch.name)); }
    }
  };
  walk(m);
  const own = weapons.splice(0);
  for(const b of bundles) walk(b);
  const grouped = xs => uniq(xs).flatMap(w => xs.filter(x => x === w));
  return { weapons:grouped(own).concat(grouped(weapons)), wargear };
}

// the row of a datasheet a name means (exact, case and apostrophes aside)
const rowBy = (rows, name, group) => (rows || []).filter(r => lc(r.name) === lc(name) && lc(r.group || '') === lc(group || ''));

function Builder(D, fac, top, err){
  const S = D.datasheets, F = D.factions[fac];
  const dets = top.dets.map(d => F.detachments[d]);
  const enhRows = dets.flatMap(d => d.enhancements || []);
  const enhOf = n => { const b = nn(n).replace(/\s*\((?:Upgrade|Enhancement)\)$/i, ''); const hit = enhRows.filter(e => [e.name, e.nr].filter(Boolean).some(x => lc(x) === lc(n) || lc(x) === lc(b))); return hit.length === 1 ? hit[0] : null; };
  // a part's datasheet: the one a known export has shown its id for (NR_IDS datasheets), else the one datasheet of the faction with exactly
  // its New Recruit name (case, apostrophes and spaces aside); none, or more than one: null (the unit is refused, named)
  const IDS = (D.nrIds || {}).datasheets || {};
  const dsOf = s => { const id = lastId(s.entryId), k0 = Object.prototype.hasOwnProperty.call(IDS, id) ? IDS[id] : null;
    // (an id a known export has shown for another faction's datasheet, the Space Marines' Impulsor in an Ultramarines and a Dark Angels
    // export: that id is the other faction's, this one is found by its name in the list's faction)
    if(k0 && S[k0] && S[k0].faction === fac) return lc(S[k0].name) === lc(s.name) ? k0 : null;
    const hit = Object.keys(S).filter(k => S[k].faction === fac && lc(S[k].name) === lc(s.name)); return hit.length === 1 ? hit[0] : null; };
  return { S, F, dets, enhOf, dsOf, fac, D };
}

function buildUnit(B, g, err){
  const parts = g.chars.map(c => c.s).concat([g.body]);
  const named = parts.length > 1, where = parts.map(p => nn(p.name)).join(' + ');
  const keys = parts.map(p => B.dsOf(p));
  // (an allied unit, New Recruit's "Allies: <faction>", of a faction the app has no datasheets of: refused, naming the rule that lets it in,
  // the Imperial Knights' Navigator by Assigned Agents)
  const allyOf = p => { const c = (p.categories || []).map(x => nn(x.name)).find(x => /^Allies: /.test(x)); return c ? c.replace(/^Allies: /, '') : null; };
  const IDS0 = (B.D.nrIds || {}).datasheets || {};
  keys.forEach((k, i) => { if(k) return; const al = allyOf(parts[i]), rule = al && ((B.F.allies || {})[al]);
    // (a unit of another faction a detachment's rule lets in by name, "**Mechanicus Allies:** You can include **TECH-PRIEST DOMINUS**/…
    // units", or by keyword, "- You can include **DAMNED** units in your army" (Iconoclast Fiefdom's Wretched Thralls: a unit with that
    // keyword): refused, naming the rule, while the app has no datasheets of that faction)
    const fk = (parts[i].categories || []).map(x => nn(x.name)).find(x => /^Faction: /.test(x)), un = nn(parts[i].name).toUpperCase();
    const cats = (parts[i].categories || []).map(x => nn(x.name).toUpperCase());
    const LETIN = /^(?:\*\*([^*]+):\*\* |- )You can include (.+?) units in your army/;
    const letIn = !al && (B.dets || []).flatMap(d => [d.rule].concat(d.moreRules || []).filter(Boolean).flatMap(r => String(r.text).split('\n').map(l => ({ d, r, l })))).find(({ l }) => { const m = LETIN.exec(l); return m && [...m[2].matchAll(/\*\*([^*]+)\*\*/g)].some(x => un === x[1].toUpperCase() || un.endsWith(' ' + x[1].toUpperCase()) || un.startsWith(x[1].toUpperCase() + ' ') || (!m[1] && cats.includes(x[1].toUpperCase()))); });
    // (a detachment's rule that lets in units of another army by name, "**Mechanicus Allies:** You can include **TECH-PRIEST DOMINUS**/
    // **TECH-PRIEST MANIPULUS**/**MARSHAL**/**RANGERS**/**VANGUARD** units in your army (see Codex: Adeptus Mechanicus)" (Questor Forgepact),
    // where the app has that army's catalogue: the datasheet of that army a known export has shown under this id, else the one of exactly
    // this name, built into the list as its own when its keywords are every keyword of one of the names in bold (TECH-PRIEST and DOMINUS);
    // the rule's limits are restrictions.json's (the 500 points), its other keywords' units refused as before)
    // (only a rule of its own name that names the units, as Mechanicus Allies does; a keyword's, "- You can include **DAMNED** units in your
    // army" (Iconoclast Fiefdom's Wretched Thralls), stays refused as before)
    const otherFac = letIn && fk && LETIN.exec(letIn.l)[1] && Object.keys(B.D.factions || {}).find(k => k !== B.fac && lc(B.D.factions[k].name) === lc(fk.replace(/^Faction: /, '')) && Object.values(B.S).some(r => r.faction === k));
    const letInDs = otherFac && (() => { const named = letIn.l.match(/\*\*([^*]+)\*\*/g).slice(letIn.l.startsWith('**') ? 1 : 0).map(x => x.replace(/\*\*/g, ''));
      const id = lastId(parts[i].entryId), k0 = Object.prototype.hasOwnProperty.call(IDS0, id) ? IDS0[id] : null;
      const hit = k0 && B.S[k0] && B.S[k0].faction === otherFac && lc(B.S[k0].name) === lc(parts[i].name) ? [k0] : Object.keys(B.S).filter(k => B.S[k].faction === otherFac && lc(B.S[k].name) === lc(parts[i].name));
      if(hit.length !== 1) return null;
      const kws = (B.S[hit[0]].kw || []).map(k => lc(k));
      return named.some(n => n.split(/\s+/).every(w => kws.includes(lc(w)))) ? hit[0] : null; })();
    if(letInDs){ keys[i] = letInDs; return; }
    if(letIn) err('unit ' + nn(parts[i].name) + ' not imported: ' + letIn.d.name + '’s ' + (LETIN.exec(letIn.l)[1] || letIn.r.name) + ' lets it in (“' + letIn.l.replace(/\*\*/g, '').replace(/^- /, '') + '”), and the app ' + (otherFac ? 'has no datasheet of the ' + B.D.factions[otherFac].name + ' catalogue that is exactly this and one of the units it names' : fk && (Object.values(B.S).some(r => (r.kw || []).some(k => lc(k) === lc(fk))) || Object.entries(B.D.factions || {}).some(([k, f]) => lc(f.name) === lc(fk.replace(/^Faction: /, '')) && Object.values(B.S).some(r => r.faction === k))) ? 'does not import a unit of another army it lets in yet (it has the ' + fk.replace(/^Faction: /, '') + ' datasheets)' : 'has no ' + (fk ? fk.replace(/^Faction: /, '') : 'such') + ' datasheets yet'));
    // (since 14 Dec 2026 the app has the Chaos Space Marines datasheets: Wretched Thralls' DAMNED units are said so, not "none yet")
    // (an allied faction the app has datasheets of, Legiones Daemonica in a Chaos Knights list by Daemonic Pact: the app does not build an
    // allied unit into a list yet, so it is refused, saying so, not as a faction the app lacks)
    else if(al && Object.values(B.S).some(r => (r.kw || []).some(k => lc(k) === lc('Faction: ' + al)))) err('unit ' + nn(parts[i].name) + ' not imported: an allied unit of ' + al + (rule ? ' (the ' + B.F.name + ' army may include it by ' + rule + ')' : '') + ', and the app does not import allied units into a list yet');
    else if(al) err('unit ' + nn(parts[i].name) + ' not imported: an allied unit of ' + al + (rule ? ' (the ' + B.F.name + ' army may include it by ' + rule + ')' : '') + ', and the app has no ' + al + ' datasheets yet');
    // (a unit another army's book has that the faction's codex lets in by a rule the app does not have, FACTIONS letIn: Cults of the Dark
    // Gods' KHORNE BERZERKERS in a Chaos Space Marines list): refused, naming the rule)
    else if(((B.F.letIn || []).find(x => x.units.some(n => lc(n) === lc(nn(parts[i].name)))))){ const li = B.F.letIn.find(x => x.units.some(n => lc(n) === lc(nn(parts[i].name))));
      const other = uniq(Object.values(B.S).filter(r => lc(r.name) === lc(nn(parts[i].name)) && r.faction !== B.fac).map(r => (B.D.factions[r.faction] || {}).name || r.faction));
      // (a detachment of the list that says the rule cannot be used, Renegade Warband's "When mustering your army, you cannot use the Cults of
      // the Dark Gods rule.": refused quoting it, the rule letting nothing in there)
      const stem = s => lc(s).replace(/^cults? /, 'cult ');
      const no = (B.dets || []).flatMap(d => [d.rule].concat(d.moreRules || []).filter(Boolean).flatMap(r => String(r.text || '').split('\n').map(l => ({ d, l: l.replace(/\*\*/g, '').replace(/^- /, '').trim() })))).find(x => { const m = /you cannot use the (.+?) rule\.?$/i.exec(x.l); return m && stem(m[1]) === stem(li.rule); });
      if(no){ err('unit ' + nn(parts[i].name) + ' not imported: ' + no.d.name + ' says “' + no.l + '”, the rule that would let it in (' + li.rule + ', ' + li.src + ')'); return; }
      err('unit ' + nn(parts[i].name) + ' not imported: ' + li.rule + ' (' + li.src + ') lets it in, and the app ' + (other.length ? 'does not import a unit ' + li.rule + ' lets in yet (its ' + nn(parts[i].name) + ' datasheet is the ' + and(other) + ' army’s)' : 'has no ' + nn(parts[i].name) + ' datasheets yet')); }
    else err('unit ' + nn(parts[i].name) + ' not recognized (no datasheet of the ' + B.F.name + ' catalogue is exactly this: none a known export has shown under this id, and not exactly one of this name)'); });
  if(keys.some(k => !k)) return null;
  // (every name the list shows is GW's datasheet's: a part by its datasheet, a model by the datasheet's composition)
  const pName = p => B.S[keys[parts.indexOf(p)]].name;
  const rowsOf = (i, kind) => B.S[keys[i]][kind] || [];
  const u = { ds:named ? keys : keys[0] };
  const role0 = (B.S[keys[0]] || {}).role;
  u.name = B.S[keys[0]].name;
  // (the unit's name as its export names it where it is the datasheet's but for case, New Recruit's "Captain in Terminator Armour": unit
  // names follow New Recruit; a part's name elsewhere (leads, who) stays the datasheet's, which its rows are found by)
  { const x = tn(parts[0].name); if(x !== u.name && lc(x) === lc(u.name)) u.nrName = x; }
  u.pts = parts.reduce((t, p) => t + costOf(p), 0);
  if(named) u.ptsNote = costOf(parts[0]) + g.chars.slice(1).map(c => ' + ' + pName(c.s) + ' ' + costOf(c.s)).join('') + ' + ' + pName(g.body) + ' ' + costOf(g.body);
  // enhancement (an UPGRADE is the bodyguard's), Warlord
  parts.forEach((p, i) => { const dfs = s => { for(const c of kids(s)){
    if(isEnh(c)){ const e = B.enhOf(c.name); if(!e){ err('enhancement ' + nn(c.name) + ' on unit ' + where + ' not recognized (not an enhancement of the list’s detachments)'); continue; }
      if(e.upgrade) u.upgrade = e.name; else { u.enhancement = e.name; if(i > 0 && i < parts.length - 1) u.enhOn = pName(p); } u._enh = (u._enh || []).concat({ e, i }); }
    if(isWarlord(c)){ u.warlord = true; u._wl = i; if(i > 0 && i < parts.length - 1) u.warlordOn = pName(p); }
    // (a Mark of Chaos noted in a list whose detachments have no Marks of Chaos: GW's rule has it selected only in Pactbound Zealots; refused,
    // naming the rule, never dropped. But a datasheet whose own Allegiance has its model select that god (the Heretic Astartes Daemon Prince's
    // Daemonic Allegiance, "you must select one of the keywords below", NURGLE among them): New Recruit's "Mark of Nurgle" notes that choice
    // where the export notes the same god for the part (allegianceSels, its category), and is no Mark of Chaos (21 Dec 2026))
    const algNote = () => { const S0 = B.S[keys[i]], g = String(c.name || '').trim().replace(/^Mark of /i, '').toLowerCase(), got = allegianceSels(S0, p);
      return !!allegianceOf(S0) && got.length === 1 && got[0].toLowerCase() === g; };
    if(isMarkNote(c) && !markRule(B.dets) && !algNote()){ const MR0 = markRule(Object.values(B.F.detachments || {}));
      err('option ' + nn(c.name) + ' on unit ' + where + ' not imported: a Mark of Chaos' + (MR0 ? ', which only ' + MR0.det + (/s$/.test(MR0.det) ? '’ ' : '’s ') + MR0.rule + ' has a unit select (“' + MR0.text + '”), and the list’s detachments are not ' + MR0.det : ', which no detachment of the list has a unit select')); }
    dfs(c); } }; dfs(p); });
  // (a datasheet whose model must select one of its Allegiance's keywords, and has none of them of its own: one the export notes, else the
  // unit is refused, quoting GW; two, refused. The quote is GW's words only: the ability's name inside it where its text leads with it
  // ("**Daemonic Allegiance:** When you select …", the Heretic Astartes Daemon Prince), else outside (the Soul Grinders, whose GW heading
  // it is). A datasheet that is one god's already, by its keywords (Khorne Soul Grinder) or its name (Tzeentch Soul Grinder, whose
  // KEYWORDS line GW prints without it, deviations-catalog): another god noted is refused, quoting that god's line, never a second god
  // or another god's wargear)
  parts.forEach((p, i) => { const S0 = B.S[keys[i]], AL = allegianceOf(S0); if(!AL) return;
    const got = allegianceSels(S0, p), lead = new RegExp('^\\*\\*' + AL.ab.name + ':\\*\\*').test(String(AL.ab.text));
    const says = 'GW’s datasheet ' + S0.name + (lead ? ' says “' + AL.ab.name + ': ' : ', under ' + AL.ab.name + ', says “') + AL.sentence + '”';
    const kwGod = AL.gods.filter(g => (S0.kw || []).some(k => lc(k) === lc(g))), mine = kwGod.length ? kwGod : AL.gods.filter(g => new RegExp('\\b' + g + '\\b', 'i').test(S0.name));
    const other = got.filter(g => !mine.includes(g)), L = mine.length === 1 ? allegianceLine(AL, mine[0]) : null;
    if(mine.length && other.length){ err('unit ' + where + ' not imported: GW’s datasheet ' + S0.name + ' is the ' + and(mine.map(g => g.toUpperCase())) + ' one' + (L ? ' (“' + L.text + '”)' : '') + ', and the export notes ' + and(other.map(g => g.toUpperCase()))); return; }
    // (one god of its keywords: nothing to note; one of its name only, the Tzeentch Soul Grinder's: the export notes it, as GW's "you must
    // select one" has it, or the unit is refused as below)
    if(kwGod.length) return;
    if(got.length !== 1) err('unit ' + where + ' not imported: ' + says + ' (' + AL.gods.map(g => g.toUpperCase()).join(', ') + '), and the export notes ' + (got.length ? and(got.map(g => g.toUpperCase())) : 'none')); });
  u._support = g.chars.map(c => !!c.support);
  if(named){ u.leads = pName(g.body); if(g.chars[0].support) u.support = true; if(g.chars.length > 1) u.also = g.chars.slice(1).map(c => Object.assign({ name:pName(c.s) }, c.support ? { support:true } : {})); }
  // models lines and their gear; wargear on the unit itself (no model's) is unplaced, or a model's the export associates it with
  const models = [], gear = [], unplaced = [], lineOf = [];
  for(const p of parts){
    const lines = [];
    // (a datasheet with no composition, a reference sheet's: its model by its profile's name)
    const S = B.S[keys[parts.indexOf(p)]], comp = S.composition || (S.stats || []).map(r => ({ model:r.name }));
    for(const m of modelsOf(p)){ const n = m === p ? 1 : Number(m.number) || 1; const g2 = gearOf(m, n, S);
      const c = comp.find(x => lc(x.model) === lc(m.name)) || (m === p && comp.length === 1 ? comp[0] : null);
      if(!c){ err('model ' + nn(m.name) + ' on unit ' + where + ' not recognized (GW’s datasheet ' + S.name + ' has ' + (comp.length ? and(comp.map(x => x.model)) : 'no composition') + ')'); continue; }
      lines.push({ n, name:tn(c.model), wargear:g2.wargear, weapons:g2.weapons, sel:m, comp:c }); }
    if(p.type !== 'model') for(const c of kids(p)) if(c.type !== 'model' && !isEnh(c) && !isWarlord(c) && !isMarkNote(c) && !kids(c).some(x => x.type === 'model')){
      const k = Number(c.number) || 1, to = (c.associations || []).filter(a => a.type === 'outgoing').map(a => lines.find(l => l.sel && l.sel.id === a.to)).find(Boolean);
      if(isWeaponSel(c)){
        const ws = uniq(weaponProfiles(c).map(x => { const r = rowOfProf(S, x, c); return r ? r.row.group || r.row.name : null; }).filter(Boolean)).map(typo);
        if(to && k === to.n){ to.weapons.push(...ws); continue; }
        unplaced.push(...ws); continue;
      }
      const ch = choiceOf(S, c.name); if(!ch) continue;   // (refused below: not an option of the datasheet)
      if(to){
        if(to.n > k){ to.n -= k; to.splits = (to.splits || 0) + 1; lines.splice(lines.indexOf(to) + to.splits, 0, { n:k, name:to.name, wargear:to.wargear.concat(tn(ch.name)), weapons:to.weapons.slice() }); }
        else to.wargear.push(tn(ch.name));
        continue;
      }
      unplaced.push(tn(ch.name));
    }
    for(const l of lines){ models.push(l.n + '× ' + l.name + (l.wargear.length ? ' (' + l.wargear.join(', ') + ')' : '')); gear.push(l.weapons); lineOf.push({ part:parts.indexOf(p), n:l.n }); }
  }
  u.models = models; if(unplaced.length) u.unplaced = unplaced; u.gear = gear; u._lineOf = lineOf;
  // every other choice is one of its datasheet's options (GW's WARGEAR OPTIONS as the faction catalogue holds them, DATASHEETS options)
  parts.forEach((p, i) => { const S = B.S[keys[i]], opts = new Set((S.options || []).flatMap(o => o.choices.map(c => lc(c.name))));
    const d = s => { for(const c of kids(s)){ if(c.type !== 'model' && !isEnh(c) && !isWarlord(c) && !isMarkNote(c) && !isWeaponSel(c) && !opts.has(lc(c.name)) && !(/Allegiance/i.test(String(c.group || '')) && (allegianceOf(S) || { gods:[] }).gods.some(g => lc(g) === lc(nn(c.name)))) && !(c.type === 'upgrade' && selectedChar(B, S, s) && lc(c.name) === lc(selectedChar(B, S, s).sel)) && S.options && !(S.loadout && kids(c).length)) err('option ' + nn(c.name) + ' on unit ' + where + ' not recognized (not an option of GW’s datasheet ' + S.name + ')'); d(c); } }; d(p); });
  legalWargear(B, parts, keys, where, err);
  u._parts = parts; u._keys = keys; u._at = g.at;
  return u;
}

// ---------------------------------------------------------------- what GW's datasheet allows: its models and its wargear options
// (DATASHEETS composition and options, GW's UNIT COMPOSITION and WARGEAR OPTIONS as the faction catalogue has them; Core Rules 25.04: "Your army roster must follow all
// restrictions placed on it by the rules and units being included in it")
function legalWargear(B, parts, keys, where, err){
  const R = 'GW’s datasheet ';
  parts.forEach((p, i) => {
    const S = B.S[keys[i]], comp = S.composition || (S.stats || []).map(r => ({ model:r.name, min:0, max:null })), opts = S.options || [];
    const ms = modelsOf(p), cnt = {};
    for(const m of ms){ const c = comp.find(x => lc(x.model) === lc(m.name)) || (m === p && comp.length === 1 ? comp[0] : null); if(c) cnt[c.model] = (cnt[c.model] || 0) + (m === p ? 1 : Number(m.number) || 0); }
    // models: each kind between its min and max, each group's together between theirs
    for(const c of comp){ const n = cnt[c.model] || 0;
      let max = c.max; if(c.maxIf && (c.maxIf.atLeast || []).every(a => (cnt[a.model] || 0) >= a.n)) max = c.maxIf.max;
      if(n < c.min || (max != null && n > max)) err('unit ' + where + ' not imported: ' + n + ' ' + c.model + (n === 1 ? '' : ' models') + ' (' + R + S.name + ': ' + c.min + (max !== c.min ? '–' + max : '') + ')'); }
    for(const gname of uniq(comp.filter(c => c.groupMin != null).map(c => c.group))){ const g = comp.filter(c => c.group === gname), n = g.reduce((t, c) => t + (cnt[c.model] || 0), 0), c0 = g[0];
      if(n < c0.groupMin || n > c0.groupMax) err('unit ' + where + ' not imported: ' + n + ' models of ' + gname + ' (' + R + S.name + ': ' + c0.groupMin + '–' + c0.groupMax + ')'); }
    // a datasheet whose catalogue holds GW's own WARGEAR OPTIONS (loadout, verify/from-waha.js): held to them, not to options' limits
    // (a rule's selection New Recruit marks on the unit, "Houndpack Lance Character": no wargear)
    const ruleSel = c => { const x = selectedChar(B, S, p); return !!x && c.type === 'upgrade' && lc(c.name) === lc(x.sel); };
    if(S.loadout){ legalLoadout(S, p, where, err, ruleSel); return; }
    // wargear: on each model (per model, the same for every model of a line) and on the unit, each choice and each group within its limits
    const lastSeg = g => String(g || '').split('::').pop();
    const optFor = (on, sel) => { const c = opts.filter(o => (lc(o.on) === lc(on)) && o.choices.some(x => lc(x.name) === lc(sel.name)));
      return c.find(o => lc(o.group || '') === lc(lastSeg(sel.group))) || (c.length === 1 ? c[0] : c.find(o => !o.group) || c[0]) || null; };
    // (a selection that names no group, IRONBUILT's export, where more than one of the datasheet's options offers its choice: the Hive
    // Tyrant's stranglethorn cannon, which either of its two weapons can be replaced with. Its option is one that keeps every choice and
    // option within GW's limits, if there is one (the first, in the datasheet's order); none: refused as the first is, named)
    const optsFor = (on, sel) => sel.group !== undefined ? [] : opts.filter(o => (lc(o.on) === lc(on)) && o.choices.some(x => lc(x.name) === lc(sel.name)));
    const check = (on, holder, n, label) => {
      const items = [];
      for(const c of kids(holder)){
        if(c.type === 'model' || isEnh(c) || isWarlord(c) || isMarkNote(c) || ruleSel(c) || kids(c).some(x => x.type === 'model')) continue;
        const o = optFor(on, c);
        if(!o){ if(isWeaponSel(c) || choiceOf(S, c.name)) err('option ' + nn(c.name) + ' on ' + label + ' not imported (' + R + S.name + ' does not give it to ' + (on === 'unit' ? 'the unit' : on) + ')'); continue; }
        const k = Number(c.number) || 0;
        if(on !== 'unit' && k % n){ err('option ' + k + '× ' + nn(c.name) + ' on ' + label + ' not imported: ' + n + ' models, each equipped alike (' + R + S.name + ')'); continue; }
        const alt = optsFor(on, c);
        items.push({ c, cands:alt.length > 1 ? alt : [o], per:on === 'unit' ? k : k / n });
      }
      const limits = pick => {
        const taken = new Map(), out = [];
        items.forEach((x, i) => { const o = x.cands[pick[i]], ch = o.choices.find(y => lc(y.name) === lc(x.c.name));
          taken.set(o, (taken.get(o) || new Map()).set(ch, ((taken.get(o) || new Map()).get(ch) || 0) + x.per)); });
        for(const o of opts.filter(o => lc(o.on) === lc(on))){
          const t = taken.get(o) || new Map(), sum = [...t.values()].reduce((a, b) => a + b, 0), each = on === 'unit' ? '' : ' each';
          for(const ch of o.choices){ const k = t.get(ch) || 0;
            if((ch.min != null && k < ch.min) || (ch.max != null && k > ch.max)) out.push('unit ' + where + ' not imported: ' + label + ' has ' + k + ' ' + ch.name + each + ' (' + R + S.name + ': ' + (ch.min || 0) + (ch.max != null && ch.max !== ch.min ? '–' + ch.max : ch.max == null ? ' or more' : '') + ')'); }
          if((o.min != null && sum < o.min) || (o.max != null && sum > o.max)) out.push('unit ' + where + ' not imported: ' + label + ' has ' + sum + ' of ' + and(o.choices.map(c => c.name)) + each + ' (' + R + S.name + (o.group ? ', ' + o.group : '') + ': ' + (o.min || 0) + (o.max !== o.min ? '–' + o.max : '') + ')'); }
        return out;
      };
      // (every assignment, in order, up to 4096 of them; a selection with one option has one)
      const pick = items.map(() => 0), total = items.reduce((t, x) => t * x.cands.length, 1);
      let msgs = limits(pick);
      if(msgs.length && total > 1 && total <= 4096) for(let z = 1; z < total; z++){
        let r = z; const q = items.map(x => { const v = r % x.cands.length; r = Math.floor(r / x.cands.length); return v; });
        if(!limits(q).length){ msgs = []; break; } }
      for(const m of msgs) err(m);
    };
    for(const m of ms){ const c = comp.find(x => lc(x.model) === lc(m.name)) || (m === p && comp.length === 1 ? comp[0] : null); if(c) check(c.model, m, m === p ? 1 : Number(m.number) || 1, (m === p ? '' : (Number(m.number) || 1) + '× ') + c.model); }
    if(p.type !== 'model') check('unit', p, 1, S.name);
  });
}

// a part's wargear against GW's WARGEAR OPTIONS as the catalogue reads them (DATASHEETS loadout, verify/waha-loadout.js): each model line's
// weapons and wargear are its default with some of the swaps and additions GW allows it, each at most once per model, and each swap or
// addition within its limit across the unit (each model; n per unit; n for every N models of the unit); a footnote's caps and exclusions
// hold per model. A datasheet with a sentence the catalogue could not read takes only GW's default loadout (never a guess).
function legalLoadout(S, p, where, err, skip){
  const L = S.loadout, R = 'GW’s datasheet ' + S.name, lines = L.lines || [], acts = (L.swaps || []).map(x => Object.assign({ kind:'swap' }, x)).concat((L.adds || []).map(x => Object.assign({ kind:'add', from:[] }, x)));
  const ms = modelsOf(p), size = ms.reduce((t, m) => t + (m === p ? 1 : Number(m.number) || 1), 0);
  const cnt = xs => { const o = {}; for(const x of xs) o[lc(x)] = (o[lc(x)] || 0) + 1; return o; };
  const same = (a, b) => { const x = cnt(a), y = cnt(b), k = uniq(Object.keys(x).concat(Object.keys(y))); return k.every(z => (x[z] || 0) === (y[z] || 0)); };
  // a model's weapons and wargear as the export holds them (each as often as one model carries it; an enhancement's are the enhancement's)
  const carried = (m, n) => { const out = []; const walk = s => { for(const c of kids(s)){
      if(c.type === 'model' || isWarlord(c) || isMarkNote(c) || isAllegianceSel(S, c) || isEnh(c) || (skip && skip(c))) continue;
      const k = Math.round((Number(c.number) || 0) / n);
      if(isWeaponSel(c)){ const names = uniq(weaponProfiles(c).map(pr => { const r = rowOfProf(S, pr, c); return r ? r.row.group || r.row.name : nn(pr.name); })); for(const w of names) for(let j = 0; j < k; j++) out.push(w); }
      else if(kids(c).length) walk(c);
      else { const ch = choiceOf(S, c.name); for(let j = 0; j < k; j++) out.push(ch ? ch.name : nn(c.name)); } } };
    walk(m); return out; };
  const lineOf = m => lines.find(l => (l.names || [l.model]).some(x => lc(x) === lc(m.name))) || (m === p && lines.length === 1 ? lines[0] : null);
  // (a limit only in a unit of a size, "If this unit contains 10 models, …": none in a smaller one)
  const limit = a => a.limit.size && size < a.limit.size ? 0 : a.limit.kind === 'each' ? Infinity : a.limit.kind === 'unit' ? a.limit.n : a.limit.n * Math.floor(size / a.limit.every);
  const ignore = l => (l.wargear || []).map(lc);
  // every way one model of a line can carry what it carries: [{ uses:[act index…] }]
  const ways = (l, have) => {
    const mine = acts.map((a, i) => [a, i]).filter(([a]) => (a.lines || []).includes(l.model)), out = [];
    const target = have.filter(x => !ignore(l).includes(lc(x)));
    const go = (k, cur, uses) => {
      // (an item a swap's model keeps, "That model’s boltgun cannot be replaced." (Chosen, keep): still carried once every swap is made)
      if(k === mine.length){ if(same(cur, target) && Object.entries(L.caps || {}).every(([it, n]) => (cnt(cur)[lc(it)] || 0) <= n) && !(L.excl || []).some(([x, y]) => cur.some(z => lc(z) === lc(x)) && cur.some(z => lc(z) === lc(y))) && uses.every(j => (acts[j].keep || []).every(x => cur.some(z => lc(z) === lc(x))))) out.push(uses); return; }
      go(k + 1, cur, uses);
      const [a, i] = mine[k];
      // (one of a sentence's choices a model, "… replaced with 1 combi-weapon, or can be equipped with one of the following:" (Chaos Bikers, or))
      if(a.or && uses.some(j => acts[j].or === a.or)) return;
      // (an addition only a model equipped with an item can take, "1 model equipped with a storm bolter can be equipped with …", "If this
      // model is equipped with 1 X, it can be equipped with …": that item among what it carries after its swaps)
      if((a.need || []).some(x => !cur.some(z => lc(z) === lc(x)))) return;
      // (an addition taken once for each of an item the model has after its swaps, "For each Helbrute fist this model is equipped with, it can
      // be equipped with one of the following": 1 to that many, each one of its choices, in any mix)
      if(a.per){ const most = cur.filter(z => lc(z) === lc(a.per)).length;
        const pick = (r, from, acc) => { if(acc.length && !(a.not || []).some(x => cur.some(z => lc(z) === lc(x)))) go(k + 1, cur.concat(...acc), uses.concat(acc.map(() => i)));
          if(r === 0) return; for(let t = from; t < a.to.length; t++) pick(r - 1, t, acc.concat([a.to[t]])); };
        pick(most, 0, []); return; }
      for(const to of a.to){
        if(a.kind === 'add' && (a.not || []).some(x => cur.some(z => lc(z) === lc(x)))) continue;
        const left = cur.slice(); let ok = true;
        // (a piece of wargear the swap gives up, "Pyrithite Spear and Praesidium Shield": not among the weapons matched, ignore)
        for(const f of a.from){ if(ignore(l).includes(lc(f))) continue; const j = left.findIndex(z => lc(z) === lc(f)); if(j < 0){ ok = false; break; } left.splice(j, 1); }
        if(ok) go(k + 1, left.concat(to), uses.concat(i));
      }
    };
    go(0, l.default.slice(), []);
    return out;
  };
  const groups = [], unitItems = [];
  for(const m of ms){
    const l = lineOf(m); if(!l) continue;   // (a model GW's composition does not have: refused by its composition check)
    const n = m === p ? 1 : Number(m.number) || 1, have = carried(m, n);
    groups.push({ m, l, n, have, ways:ways(l, have) });
  }
  // wargear on the unit itself (New Recruit's icon on the unit): an addition one model of the unit takes
  if(p.type !== 'model') for(const c of kids(p)) if(c.type !== 'model' && !isEnh(c) && !isWarlord(c) && !isMarkNote(c) && !kids(c).length && !isWeaponSel(c)){ const ch = choiceOf(S, c.name); for(let j = 0; j < (Number(c.number) || 1); j++) unitItems.push(ch ? ch.name : nn(c.name)); }
  const desc = g => (g.n > 1 ? g.n + '× ' : '') + nn(g.m.name) + ' with ' + (g.have.length ? and(g.have) : 'nothing');
  const dflt = groups.every(g => same(g.have.filter(x => !ignore(g.l).includes(lc(x))), g.l.default)) && !unitItems.length;
  if((L.unread || []).length && !dflt){ err('unit ' + where + ' not imported: its wargear (' + groups.filter(g => !same(g.have.filter(x => !ignore(g.l).includes(lc(x))), g.l.default)).map(desc).concat(unitItems).join('; ') + ') is not ' + R + '’s default, and the app cannot read its WARGEAR OPTIONS yet (“' + L.unread.join('” “') + '”)'); return; }
  const bad = groups.filter(g => !g.ways.length);
  // (why, as far as the options' words tell: an item no option of its model gives; more of an addition per item than the model has of that
  // item ("For each Helbrute fist …"); else no mix of its options gives all of it at once)
  const whyBad = g => { const mine = acts.filter(a => (a.lines || []).includes(g.l.model)), can = new Set(g.l.default.concat(g.l.wargear || [], ...mine.flatMap(a => a.to)).map(lc));
    const no = uniq(g.have.filter(x => !can.has(lc(x)))); if(no.length) return and(no) + (no.length > 1 ? ' are' : ' is') + ' no choice its WARGEAR OPTIONS give it';
    for(const a of mine.filter(a => a.per)){ const k = g.have.filter(x => a.to.some(t => t.some(y => lc(y) === lc(x)))).length, n = g.have.filter(x => lc(x) === lc(a.per)).length;
      if(k > n) return k + ' of ' + uniq(a.to.flat()).map(x => x.toLowerCase()).join(' or ') + ' for ' + n + ' ' + a.per + (n === 1 ? '' : 's') + ' (“' + a.text.replace(/:$/, '') + '”)'; }
    return 'no mix of its WARGEAR OPTIONS gives all of it at once'; };
  if(bad.length){ err('unit ' + where + ' not imported: ' + and(bad.map(desc)) + ' is not what ' + R + ' allows (its UNIT COMPOSITION and WARGEAR OPTIONS: ' + bad.map(whyBad).join('; ') + ')'); return; }
  // the unit's items: each one addition's (to a model that can take it)
  const unitWays = unitItems.map(it => acts.map((a, i) => [a, i]).filter(([a]) => a.kind === 'add' && a.to.some(t => t.length === 1 && lc(t[0]) === lc(it))).map(([, i]) => i));
  if(unitWays.some(w => !w.length)){ err('unit ' + where + ' not imported: ' + and(unitItems.filter((x, k) => !unitWays[k].length)) + ' on the unit is not what ' + R + ' allows'); return; }
  // one way per line, within every limit across the unit
  // (and every pool: the swaps of one "(duplicates are not allowed)" sentence, one per alternative, at most its number in all)
  const used = acts.map(() => 0), pools = {}, poolOf = i => acts[i].pool, poolN = q => q.size && size < q.size ? 0 : q.every ? q.n * Math.floor(size / q.every) : q.n;
  const fit = k => {
    if(k === groups.length + unitWays.length) return true;
    const opts = k < groups.length ? groups[k].ways : unitWays[k - groups.length].map(i => [i]), n = k < groups.length ? groups[k].n : 1;
    for(const w of opts){ if(w.some(i => used[i] + n * w.filter(j => j === i).length > limit(acts[i]))) continue;
      if(w.some(i => poolOf(i) && (pools[poolOf(i).text] || 0) + n * w.filter(j => poolOf(j) && poolOf(j).text === poolOf(i).text).length > poolN(poolOf(i)))) continue;
      w.forEach(i => { used[i] += n; if(poolOf(i)) pools[poolOf(i).text] = (pools[poolOf(i).text] || 0) + n; }); if(fit(k + 1)) return true;
      w.forEach(i => { used[i] -= n; if(poolOf(i)) pools[poolOf(i).text] -= n; }); }
    return false;
  };
  if(!fit(0)) err('unit ' + where + ' not imported: its wargear (' + groups.map(desc).concat(unitItems).join('; ') + ') is more than ' + R + ' allows a unit of ' + size + ' models (' + uniq(acts.filter(a => a.limit.kind !== 'each').map(a => '“' + a.text + '”')).join(' ') + ')');
}

// why an ability does nothing in this list (na), verify/derive.js naOf's patterns (the same, in the browser): an ability whose every sentence
// is "While this model is leading a unit …" on a unit that leads none; "If this model is equipped with X, …" where it is not; "While a
// friendly X model is within N" of this model …" where the list has no X
const NA_LEAD = /^while this model is leading a unit\b/, NA_GEAR = /^if this model is equipped with (.+?), /, NA_KW = /^While a friendly \*\*([A-Z][A-Z' -]+?)\*\* model is within \d+" of this model\b/;
function naOf(text, leads, wn, allKw){
  const ss = String(text || '').split('\n').flatMap(l => l.trim().replace(/^-\s+/, '').split(/(?<=[.!?])\s+(?=[A-Z*(])/)).map(x => x.trim()).filter(Boolean);
  if(!ss.length) return undefined;
  const lw = x => x.replace(/\*\*/g, '').replace(/[’‘]/g, "'").toLowerCase();
  if(ss.every(x => NA_LEAD.test(lw(x)))) return leads ? undefined : 'Not leading a unit in this list';
  const g = ss.map(x => NA_GEAR.exec(lw(x)));
  if(g.every(Boolean) && g.every(m => m[1] === g[0][1])){
    const gear = g[0][1].split(/,? and |, /).map(x => x.replace(/^(?:an?|the) /, '').trim());
    const words = /^if this model is equipped with (.+?), /i.exec(ss[0].replace(/\*\*/g, ''))[1];
    return gear.every(x => wn.some(n => n.startsWith(x))) ? undefined : 'Needs ' + words + ': not this loadout'; }
  const k = ss.map(x => NA_KW.exec(x));
  if(k.every(Boolean) && k.every(m => m[1] === k[0][1])){
    const kw = k[0][1].trim();
    return allKw.some(y => String(y).replace(/^Faction: /, '').toLowerCase() === kw.toLowerCase()) ? undefined : 'No ' + kw + ' in this list'; }
  return undefined;
}

// ---------------------------------------------------------------- the roster as GW's rules allow it (Core Rules 19.01, 25.03, 25.04)
// an enhancement's own restriction, its first sentence ("**NORN ASSIMILATOR** unit only.", "**TYRANIDS** model only (excluding **MONSTERS**
// models).", "**A**/**B** unit only.", "… model with the **Deep Strike** ability only."): the keywords it names, against the unit's
// a bodyguard's ATTACHED UNIT ability: { unit, not } (GW's words, "If a CHARACTER unit from your army with the Leader ability (excluding EPIC
// HEROes) can be attached to a <UNIT> unit, it can be attached to this unit instead."), or null
function attachedUnitRule(ab){
  if(!ab || lc(ab.name) !== 'attached unit') return null;
  const m = /^If a CHARACTER unit from your army with the Leader ability(?: \(excluding ([A-Z’' -]+?)(?:es|s)?\))? can be attached to an? ([A-Z’' -]+?) unit, it can be attached to this unit instead\.?$/.exec(String(ab.text).replace(/\*\*/g, '').trim());
  return m ? { unit:m[2], not:m[1] ? [m[1]] : [] } : null;
}
function enhAllows(e, kws, rules, name){
  const lead = (/^(.*?\bonly\b[^.]*)\./.exec(String(e.text)) || [])[1]; if(!lead) return true;
  const K = kws.map(k => nn(k).replace(/^Faction: /i, '').toUpperCase());
  const has = (phrase, plural) => { const W = nn(phrase).toUpperCase().split(' ').filter(Boolean);
    const can = i => i === W.length || K.some(k => { const kw = k.split(' '); return kw.every((x, j) => W[i + j] === x || (plural && j === kw.length - 1 && W[i + j] === x + 'S')) && can(i + kw.length); });
    return can(0); };
  const main = lead.replace(/\(excluding[^)]*\)/g, '').replace(/ with the \*\*[^*]+\*\* ability/g, '');
  // (a keyword of its words the owner has ruled names another, kwMeans: Thicket of Bladed Bone's "SPAWN unit only." is the Chaos Spawn's
  // CHAOS SPAWN, the owner's ruling of 13 Dec 2026)
  const alts = (main.match(/\*\*[^*]+\*\*/g) || [main.replace(/\s*(model|unit)s?\b.*$/, '')]).map(x => x.replace(/\*\*/g, '')).map(x => (e.kwMeans || {})[x] || x);
  // (and words the owner has ruled name a datasheet, nameMeans: Murdertalon Raiders' "CHAOS LORD WITH JUMP PACK model only." is the Chaos
  // Lord with Jump Pack datasheet, the owner's ruling of 14 Dec 2026: that datasheet's units only)
  const NM = e.nameMeans || {}, byName = x => NM[x] !== undefined && !!name && lc(name) === lc(NM[x]);
  if(!alts.some(x => NM[x] !== undefined ? byName(x) : has(x))) return false;
  for(const m of lead.matchAll(/\(excluding ([^)]*)\)/g)) for(const x of (m[1].match(/\*\*[^*]+\*\*/g) || []).map(y => y.replace(/\*\*/g, ''))) if(has(x, true)) return false;
  for(const m of lead.matchAll(/ with the \*\*([^*]+)\*\* ability/g)) if(!rules.some(r => lc(r).startsWith(lc(m[1])))) return false;
  return true;
}
// a datasheet ability a detachment of the list takes away, "**DEATHLEAPER** loses the Hunter Organism rule and can be your **WARLORD**."
// (Vanguard Onslaught's Vanguard Prime): [{ kw, name, text }]; lostAbility(B, S, name): the one that takes S's ability of that name away
const lostRules = B => (B.dets || []).flatMap(d => [d.rule].concat(d.moreRules || []).filter(Boolean)).flatMap(r => [...String(r.text || '').matchAll(/\*\*([A-Z][A-Z’' -]*[A-Z])\*\* loses the (.+?) rule\b[^.]*\./g)].map(m => ({ kw:m[1], name:m[2], text:m[0], rule:r.name })));
const lostAbility = (B, S, name) => lostRules(B).find(x => lc(x.name) === lc(name) && (S.kw || []).some(k => lc(k.replace(/^Faction: /, '')) === lc(x.kw))) || null;
// a detachment's "you can select up to N **<KEYWORD>** models from your army. The selected units gain the **CHARACTER** keyword." (Subterranean
// Assault's TRYGON): the export does not say which were selected, so such a unit as a CHARACTER (Warlord, enhancement) is refused, named
// Houndpack Lance's "When mustering your army, select three **WAR DOG** units from your army. Until the end of the battle, those units have
// the **CHARACTER** keyword*": New Recruit marks each selected unit with an upgrade "<detachment> Character" (sel), which the app reads
const NUM_W = { one:1, two:2, three:3, four:4, five:5, six:6 };
const selectChar = B => (B.dets || []).flatMap(d => [d.rule].concat(d.moreRules || []).filter(Boolean).flatMap(r => [...String(r.text || '').matchAll(/(?:In the Muster Armies step, )?you can select up to (\d+) \*\*([A-Z’' -]+)\*\* models from your army\. The selected units gain the \*\*CHARACTER\*\* keyword\./g)]
  .map(m => ({ kw:m[2], n:+m[1], det:d.name, text:m[0].replace(/\*\*/g, '') }))
  .concat([...String(r.text || '').matchAll(/When mustering your army, select (one|two|three|four|five|six) \*\*([A-Z’' -]+)\*\* units from your army\. Until the end of the battle, those units have the \*\*CHARACTER\*\* keyword\*? and the (Strategic Commander) army rule\./g)]
  .map(m => ({ kw:m[2], n:NUM_W[m[1]], exact:true, det:d.name, rule:r.name, sel:d.name + ' Character', gives:m[3], text:m[0].replace(/\*\*/g, '').replace(/\*/g, '') })))));
// (a part New Recruit marks as selected by such a rule: its upgrade "<detachment> Character", on a unit with the rule's keyword)
const selectedChar = (B, S, p) => { const x = selectCharOf(B, S); return x && x.sel && kids(p).some(c => c.type === 'upgrade' && lc(c.name) === lc(x.sel)) ? x : null; };
const selectCharOf = (B, S) => selectChar(B).find(x => (S.kw || []).some(k => lc(k.replace(/^Faction: /, '')) === lc(x.kw))) || null;
const selectCharSay = (x, S) => x.sel ? 'GW’s detachment ' + x.det + ' says “' + x.text + '”, and the export does not mark ' + S.name + ' as selected (New Recruit’s “' + x.sel + '”), so it is not a CHARACTER'
  : 'GW’s detachment ' + x.det + ' says “' + x.text + '”, and the app cannot tell which ' + x.kw + ' models were selected (the export does not say): ' + S.name + ' is not read as a CHARACTER, never guessed';
// a datasheet's own "If this model is in your army, it must be your WARLORD." (Supreme Commander: Angron, Be’lakor, Trajann Valoris, Lion
// El’Jonson, and the copied factions' Ghazghkull Thraka, Magnus the Red, Belisarius Cawl, Thulia Ghuld, Roboute Guilliman, The Silent King's
// "If this unit is in your army, …") and Core Rules 25.04 (Select Units): "Some units have a rule on their datasheet stating that they must
// be your WARLORD. If you want to include one or more of these units in your army, you must select one of them to be your WARLORD. Rules that
// state that a model cannot be your WARLORD take precedence over ones that require it to be your WARLORD." parts: as restrictionErrors reads
// them, each with its datasheet's abilities (a detachment's "loses the … rule" taken off: builtParts). A list with such a model of which none
// is its Warlord is refused, the ability quoted and every such unit named; one of them the Warlord: built. Refused, "the app cannot check":
// such words in any other form (a condition), a part whose Warlord the copied list does not place ('?'), and a part a rule of the list may
// say cannot be the Warlord (a detachment's or army rule's `warlord` entry its keywords meet, or an allies rule that lets it in: Daemonic
// Pact's "None of these models can be your WARLORD", unchecked), which 25.04 says takes precedence.
const MUST_WL = /\bmust be your \**warlord\b/i, MUST_WL_PLAIN = /^If this (?:model|unit) is in your army, it must be your \**WARLORD\**\.$/i;
const CORE_MUST_WL = 'Core Rules 25.04 (Select Units) says “Some units have a rule on their datasheet stating that they must be your WARLORD. If you want to include one or more of these units in your army, you must select one of them to be your WARLORD.”';
const CORE_WL_PRECEDENCE = 'Core Rules 25.04 (Select Units) says “Rules that state that a model cannot be your WARLORD take precedence over ones that require it to be your WARLORD.”';
function mustWarlordErrors(D, fac, dets, parts){
  const out = [], R = ((D.buildIndex || {}).restrictions) || {}, F = (D.factions || {})[fac] || { detachments:{} };
  const hits = []; for(const p of parts) for(const a of p.abilities || []) if(MUST_WL.test(String(a.text || ''))) hits.push({ p, a, t:String(a.text).replace(/\*\*/g, '').trim() });
  if(!hits.length) return out;
  const says = h => 'GW’s datasheet ' + h.p.name + ' says “' + h.a.name + ': ' + h.t + '”';
  // (words in any other form: refused, never read)
  const odd = hits.filter(h => !MUST_WL_PLAIN.test(String(h.a.text).trim()));
  for(const h of odd) out.push('unit ' + h.p.name + ' not imported: ' + says(h) + ', and the app cannot check this rule');
  if(odd.length) return out;
  if(hits.some(h => h.p.warlord === true)) return out;
  const wl = parts.filter(p => p.warlord === true), maybe = hits.filter(h => h.p.warlord === '?');
  for(const h of maybe) out.push('unit ' + h.p.name + ' not imported: ' + says(h) + ', and the app cannot tell whether ' + h.p.name + ' is the list’s Warlord (the list does not say which model of its unit is)');
  // (a Warlord's unit whose model the copied list does not place ('?'), with no such model in it: the Warlord is one of its models, none of
  // them such a model; no Warlord at all: rosterLegal, or the copied list's own refusal, says so)
  const wq = parts.filter(p => p.warlord === '?');
  if(maybe.length || (!wl.length && !wq.length)) return out;
  // (a rule of the list that may say it cannot be the Warlord, which takes precedence)
  const es = dets.map(d => ({ d, rs:R[fac + '/' + d] || [] })).flatMap(x => x.rs.map(r => ({ r, name:'detachment ' + ((F.detachments[x.d] || {}).name || x.d) }))).concat((R[fac] || []).map(r => ({ r, name:(r.of ? 'allies rule ' : 'army rule ') + r.rule })));
  const bar = p => (es.find(({ r }) => { const c = r.check || {};
    return (r.of && (c.with || []).length && c.with.every(k => kwHas(p.dsKw, k))) || (c.kind === 'warlord' && (c.not || []).some(k => kwHas(p.kw, k) || kwHas(p.facKw, k))); }) || {}).name;
  const barred = hits.filter(h => bar(h.p)), plain = hits.filter(h => !bar(h.p));
  for(const h of barred) out.push('unit ' + h.p.name + ' not imported: ' + says(h) + ', and ' + CORE_WL_PRECEDENCE + ': the app cannot check whether GW’s ' + bar(h.p) + ' is such a rule for ' + h.p.name);
  const who = wl.length ? 'the list’s Warlord is ' + and(wl.map(p => p.name)) : 'the list’s Warlord is a model of ' + and(uniq(wq.map(p => p.name))) + ' (the list does not say which)';
  if(plain.length === 1) out.push('unit ' + plain[0].p.name + ' not imported: ' + says(plain[0]) + ', and ' + who);
  else if(plain.length > 1){ const same = plain.every(h => h.a.name === plain[0].a.name && h.t === plain[0].t);
    out.push('units ' + and(plain.map(h => h.p.name)) + ' not imported: ' + (same ? 'GW’s datasheets ' + and(plain.map(h => h.p.name)) + ' each say “' + plain[0].a.name + ': ' + plain[0].t + '”' : plain.map(says).join(', ')) + ', and ' + CORE_MUST_WL + ': ' + who); }
  return out;
}
function rosterLegal(B, D, top, units, groups, err){
  const BS = (((D.buildIndex || {}).battleSizes) || {})[top.battleSize], UPG = ((D.buildIndex || {}).upgrades) || {};
  const MR = markRule(B.dets);
  const kwOf = (u, i) => { const k = (B.S[u._keys[i]].kw || []).slice(); const d = s => { for(const c of kids(s)){ if(/Allegiance/.test(c.group || '')) k.push(nn(c.name)); d(c); } }; d(u._parts[i]);
    for(const g of allegianceSels(B.S[u._keys[i]], u._parts[i])) if(!k.some(x => lc(x) === lc(g))) k.push(g);
    for(const m of markSels(MR, u._parts[i])) if(!k.some(x => lc(x) === lc(m))) k.push(m);
    if(selectedChar(B, B.S[u._keys[i]], u._parts[i]) && !hasKw(k, 'Character')) k.push('Character'); return k; };
  // (a rule's selection, "select three WAR DOG units": no more units marked than it selects, exactly that many where it says so)
  for(const x of selectChar(B).filter(y => y.sel)){ const n = units.filter(u => u._parts.some((p, i) => selectedChar(B, B.S[u._keys[i]], p) === x || (selectedChar(B, B.S[u._keys[i]], p) || {}).sel === x.sel)).length;
    if(x.exact ? n !== x.n : n > x.n) err('detachment ' + x.det + ' not imported: GW’s rule says “' + x.text + '”, and the export marks ' + n + ' unit' + (n === 1 ? '' : 's') + ' “' + x.sel + '”'); }
  const hasKw = (ks, k) => ks.some(x => lc(x) === lc(k));
  // attached as GW's datasheets allow: a Leader joins by its Leader ability, a Support unit by its Support ability; one of each (19.01)
  for(const u of units) if(u._parts.length > 1){
    const body = B.S[u._keys[u._keys.length - 1]];
    u._parts.slice(0, -1).forEach((p, i) => {
      const S = B.S[u._keys[i]], kind = u._support[i] ? 'Support' : 'Leader', ab = (S.abilities || []).find(a => a.name === kind);
      // (and the units an enhancement of it names, its words opening "LEADER: <units>" (the Orks' Kill Kommanda, "**LEADER: KOMMANDOS**"; Kaptin's
      // Hat, "**LEADER: FLASH GITZ**", as GW's points page prints them): those units too)
      const enhLead = []; if(kind === 'Leader'){ const w = s => { for(const c of kids(s)){ const e = isEnh(c) ? B.enhOf(c.name) : null, m = e && /^\*\*LEADER: ([^*\n]+)\*\*/.exec(String(e.text || '')); if(m) enhLead.push(...splitList(m[1])); w(c); } }; w(p); }
      const may = (ab ? splitList(String(ab.text).replace(/^[^:]*:/, '').replace(/\*\*/g, '')) : []).concat(enhLead.filter(x => ab));
      // (or by the bodyguard's own ATTACHED UNIT ability, "If a CHARACTER unit from your army with the Leader ability (excluding EPIC HEROes)
      // can be attached to a LEGIONARIES unit, it can be attached to this unit instead." (Nemesis Claw, Red Corsairs Raiders): a CHARACTER
      // with a Leader ability whose list names that unit, none of the keywords it excludes)
      const viaBody = kind === 'Leader' && ab && (body.abilities || []).some(x => { const m = attachedUnitRule(x); if(!m) return false;
        const ks = (S.kw || []).map(lc); return ks.includes('character') && !m.not.some(k => ks.includes(lc(k))) && may.map(lc).includes(lc(m.unit)); });
      if(!viaBody && !may.map(lc).includes(lc(body.name))) err('leader attachment ' + S.name + ' + ' + body.name + ' not imported: ' + (ab ? S.name + ' can be attached to ' + and(may) : 'GW’s datasheet of ' + S.name + ' has no ' + kind + ' ability, so it cannot ' + (kind === 'Leader' ? 'lead' : 'support') + ' a unit') + ' (Core Rules 19.01)');
    });
    for(const kind of [false, true]){ const n = u._support.slice(0, -0 || undefined).filter((x, i) => i < u._parts.length - 1 && x === kind).length;
      if(n > 1) err('leader attachment ' + u._keys.map(k => B.S[k].name).join(' + ') + ' not imported: each bodyguard unit can only have one ' + (kind ? 'support' : 'leader') + ' unit attached to it (Core Rules 19.01)'); }
  }
  for(const u of units) if(u._parts.length === 1){ const S = B.S[u._keys[0]];
    if((S.abilities || []).some(a => a.name === 'Support') && !(S.abilities || []).some(a => a.name === 'Leader')) err('unit ' + S.name + ' not imported: each support unit in your roster must be attached to a bodyguard unit (Core Rules 25.04)'); }
  // the Warlord: one CHARACTER model
  const wl = units.filter(u => u.warlord);
  if(wl.length !== 1) err('warlord not recognized: ' + (wl.length ? wl.length + ' units are the Warlord (' + and(wl.map(u => u.name)) + ')' : 'no unit is the Warlord') + ' (Core Rules 25.04, Select Units: select one CHARACTER unit to be your Warlord’s unit)');
  for(const u of wl){ const S = B.S[u._keys[u._wl || 0]], sc = selectCharOf(B, S); if(!hasKw(kwOf(u, u._wl || 0), 'Character')) err('warlord ' + S.name + ' not imported: ' + (sc ? selectCharSay(sc, S) : 'the Warlord must be a CHARACTER model (Core Rules 25.04, Select Units)'));
    // (a datasheet's own limit: "This model cannot be your WARLORD." (the Deathleaper's Hunter Organism, the Exalted Flamer's Manifestation
    // of Destruction), unless a detachment of the list takes that ability away, Vanguard Onslaught's Vanguard Prime)
    for(const a of S.abilities || []) if(/\bthis model cannot be your \**warlord\b/i.test(String(a.text || '')) && !lostAbility(B, S, a.name))
      err('warlord ' + S.name + ' not imported: GW’s datasheet ' + S.name + ' says “' + a.name + ': ' + String(a.text).replace(/\*\*/g, '') + '”'); }
  // enhancements: a CHARACTER's, not an EPIC HERO's (an Upgrade: any unit's), each as its words allow; one per unit; no two of one (an
  // Upgrade: up to three); no more than the battle size allows
  const isUpg = e => !!e.upgrade || !!UPG[e.name];
  // (an enhancement's words read against the bearer's keywords with those the list's rules give it, as restrictionErrors and the unit's
  // sheet have them: Shadow Legion's "SHADOW LEGION model only." on a LEGIONES DAEMONICA CHARACTER, Thralls of the First Prince's SHADOW LEGION)
  const RAk = ruleAbilities(D.grants, D.ruleOptions, B.F, B.dets, D), withRules = ks => keywordsOf(RAk, ks);
  const all = [];
  for(const u of units){
    if((u._enh || []).length > 1) err('unit ' + u._keys.map(k => B.S[k].name).join(' + ') + ' not imported: ' + and(u._enh.map(x => x.e.name)) + ': no unit (including attached units) can have more than one enhancement (Core Rules 25.04)');
    for(const x of u._enh || []){
      const upg = isUpg(x.e), i = upg ? u._parts.length - 1 : x.i, S = B.S[u._keys[i]], ks = upg ? u._keys.flatMap((k, j) => kwOf(u, j)) : kwOf(u, i);
      all.push(x.e);
      // (words of the datasheet the app has not read that forbid it, any enhancement, an Upgrade too: the Damned Legionnaires' "Aid Unlooked
      // For: This unit cannot be given an enhancement, unless otherwise stated.", printed among their WARGEAR OPTIONS (loadout unread))
      const noEnh = u._keys.map(k => B.S[k]).find(R0 => ((R0.loadout || {}).unread || []).some(s => /\bcannot be given an? enhancements?\b/i.test(s)));
      if(noEnh){ const un = noEnh.loadout.unread, j = un.findIndex(s => /\bcannot be given an? enhancements?\b/i.test(s)), head = j > 0 && !/[.:]$/.test(un[j - 1]) && un[j - 1].split(' ').length <= 4 ? un[j - 1] + ': ' : '';
        err('enhancement ' + x.e.name + ' on ' + noEnh.name + ' not imported: GW’s datasheet ' + noEnh.name + ' says “' + head + un[j] + '” (the app has not read whether any rule states otherwise)'); }
      else if(!upg && !hasKw(ks, 'Character')) err('enhancement ' + x.e.name + ' on ' + S.name + ' not imported: ' + (selectCharOf(B, S) ? selectCharSay(selectCharOf(B, S), S) : 'only CHARACTER units can be given enhancements (Core Rules 25.04, Select Enhancements)'));
      else if(!upg && hasKw(ks, 'Epic Hero')) err('enhancement ' + x.e.name + ' on ' + S.name + ' not imported: EPIC HERO models cannot be given enhancements (Core Rules 25.04, Select Enhancements)');
      // (a datasheet's own "… cannot be given Enhancements.", the Exalted Flamer's Manifestation of Destruction)
      else if(!upg && (S.abilities || []).some(a => /\bcannot be given enhancements\b/i.test(String(a.text || '')) && !lostAbility(B, S, a.name))){ const a = S.abilities.find(y => /\bcannot be given enhancements\b/i.test(String(y.text || '')));
        err('enhancement ' + x.e.name + ' on ' + S.name + ' not imported: GW’s datasheet ' + S.name + ' says “' + a.name + ': ' + String(a.text).replace(/\*\*/g, '') + '”'); }
      else if(!enhAllows(x.e, withRules(ks), u._keys.flatMap(k => B.S[k].rules || []), S.name)) err('enhancement ' + x.e.name + ' on ' + S.name + ' not imported: GW’s enhancement says “' + String(x.e.text).replace(/\*\*/g, '').split(/(?<=only[^.]*\.)/)[0] + '”');
    }
  }
  for(const e of uniq(all)){ const n = all.filter(x => x === e).length, max = isUpg(e) ? 3 : 1;
    if(n > max) err('enhancement ' + e.name + ' ×' + n + ' not imported: ' + (max === 1 ? 'your army cannot include more than one of the same enhancement' : 'you can include up to three of the same Upgrade') + ' (Core Rules 25.04, Select Enhancements)'); }
  if(BS){
    // (an Upgrade counts once: only its second and third instances are not counted, Core Rules 25.04)
    const enh = all.filter(e => !isUpg(e)).length + uniq(all.filter(isUpg)).length;
    if(enh > BS.enhancements) err(enh + ' enhancements not imported: ' + top.battleSize + '’s enhancement limit is ' + BS.enhancements + ' (Core Rules 25.03; 25.04: the second and third instances of the same Upgrade do not count towards it)');
    // detachments: their Detachment Points within the battle size's
    const dp = top.dets.reduce((t, d) => t + (Number(B.F.detachments[d].dp) || 0), 0);
    if(dp > BS.dp) err('detachments ' + and(top.dets.map(d => B.F.detachments[d].name)) + ' (' + dp + ' DP) not imported: ' + top.battleSize + ' has ' + BS.dp + ' DP (Core Rules 25.03, 25.04)');
    // units with the same datasheet name: the unit limit (BATTLELINE and DEDICATED TRANSPORT double; every EPIC HERO 1)
    const n = {}; for(const u of units.filter(x => !((x._parts[0].categories || []).some(c => c.primary && c.name === 'Reference')))) u._keys.forEach(k => { n[k] = (n[k] || 0) + 1; });
    // (with the keywords the list's rules give: Leader-beasts' BATTLELINE on Tyranid Warriors in Warrior Bioform Onslaught)
    for(const k of Object.keys(n)){ const S = B.S[k], ks = withRules(S.kw || []);
      const max = hasKw(ks, 'Epic Hero') ? 1 : hasKw(ks, 'Battleline') || hasKw(ks, 'Dedicated Transport') ? 2 * BS.units : BS.units;
      if(n[k] > max) err(n[k] + '× ' + S.name + ' not imported: ' + (hasKw(ks, 'Epic Hero') ? 'every EPIC HERO has a unit limit of 1' : top.battleSize + '’s unit limit for ' + S.name + ' is ' + max) + ' (Core Rules 25.03)'); }
  }
}

// ---------------------------------------------------------------- a detachment's Restrictions (the owner's decision, 7 Dec 2026: refuse, name the rule)
// GW's words in a detachment's rule on which units an army in it may or may not include, and the check they state: data.js BUILD_INDEX
// restrictions (verify/sources/restrictions.json, written in by verify/build-index.js, which holds each to its detachment's rule text).
// An army rule's limits on what an army includes (the owner's decision, 8 Dec 2026: "Yes, refuse those too"), the same way: BUILD_INDEX
// restrictions keyed by the faction (its armyRules), each with the detachments whose words state otherwise (except) and the Core Rules
// sentence it stands on (core).
// parts: the list's units as mustered (an attached unit's leader and bodyguard each one), [{ name, dsKw (its datasheet's keywords), kw (with
// what its enhancement and the list's rules give it), pts (its points, enhancement included; null: not known), warlord (true, false, or '?':
// the copied list does not say which part of the unit), enh: [{ name, det (the detachment it is of), on ('?' as warlord) }], facKw (the
// keywords its Faction keywords are read from: its datasheet's; in a copied list whose datasheet has none, its unit's (facOfUnit: the
// unit's name, where the unit has more than one part); null: not known) }]
const kwBare = k => lc(String(k).replace(/^Faction: /i, ''));
const kwHas = (ks, k) => (ks || []).some(x => kwBare(x) === kwBare(k));
// (a bullet list joined with "; ", or after a full stop, " ")
// (and a bullet list's last line, ending in no stop, before a line that is no bullet: a full stop between, "… WARP TALONS. The combined points
// value …", Shadow Legion)
const ruleQuote = t => String(t).replace(/\*\*|~~/g, '').replace(/(\n- [^\n]*[^.:;\n])\n(?!- )/g, '$1.\n').replace(/:\n- /g, ': ').replace(/\.\n- /g, '. ').replace(/\n- /g, '; ').replace(/\s*\n\s*/g, ' ');
function restrictionErrors(D, fac, dets, battleSize, parts){
  const R = ((D.buildIndex || {}).restrictions) || {}, F = (D.factions || {})[fac], out = [];
  if(!F) return out;
  const KW = ks => and(ks.map(k => String(k).toUpperCase()));
  // (the detachments' entries, then the army rules')
  const entries = dets.flatMap(d => (R[fac + '/' + d] || []).map(r => ({ r, d, say:'detachment ' + F.detachments[d].name + ' not imported: ' + (r.page ? 'GW’s ' + r.page + ' prints “' + ruleQuote(r.text) + '” for it' : 'GW’s rule says “' + ruleQuote(r.text) + '”') })))
    .concat((R[fac] || []).map(r => ({ r, d:null, say:'list not imported: GW’s ' + (r.of ? r.of + ' ' : '') + 'army rule ' + r.rule + ' says “' + ruleQuote(r.text) + '”' + (r.core ? ', and ' + r.core.ref + ' says “' + ruleQuote(r.core.text) + '”' : '') })));
  for(const { r, d, say } of entries){
    const c = r.check || {};
    const cannot = () => out.push(say + ', and the app cannot check this restriction');
    // (an army rule's exceptions in force: the ones whose detachment the list has; a part's keywords for an army rule: its own and its
    // Faction keywords' (facKw); a part named by its unit where its keywords are its unit's)
    const exc = (r.except || []).filter(x => dets.some(y => fac + '/' + y === x.detachment));
    const allKw = p => uniq((p.kw || []).concat(p.facKw || []));
    const nameOf = p => p.facOfUnit ? p.facOfUnit + ' (attached unit)' : p.name;
    // (a detachment's: the part's keywords; an army or allies rule's: with its Faction keywords')
    const withAll = (p, ks) => (ks || []).every(k => kwHas(d ? p.kw : allKw(p), k));
    const unknownKw = () => parts.some(p => p.facKw == null && !(p.kw || []).some(x => /^Faction: /.test(x)));
    // (a mark each unit selects when mustering, Marks of Chaos: every part with the keywords of of (HERETIC ASTARTES), none of except (EPIC
    // HERO), has one of marks, its datasheet's or the one the export notes, and the export notes at most one; markNot: a mark it may not
    // select for a unit with not (KHORNE for a PSYKER); markAttached: an attached CHARACTER or EPIC HERO and its bodyguard share a mark)
    if(c.kind === 'mark'){
      const isMark = k => (c.marks || []).some(m => lc(kwBare(k)) === lc(m));
      const due = parts.filter(p => (c.of || []).every(k => kwHas(p.kw, k) || kwHas(p.facKw || [], k)) && !(c.except || []).some(k => kwHas(p.kw, k)));
      const none = due.filter(p => !(p.kw || []).some(isMark));
      // (a mark noted where the rule has none selected: on an EPIC HERO, or on a unit with one of the keywords of its own (Huron Blackheart's
      // CHAOS UNDIVIDED); and two marks counted over the unit's keywords, its own and the noted, EPIC HEROes included)
      const epic = parts.filter(p => (p.markSel || []).length && (c.except || []).some(k => kwHas(p.kw, k)));
      const had = parts.filter(p => (p.markSel || []).length && !epic.includes(p) && (p.markOwn || []).length);
      const marksOfP = p => uniq((p.kw || []).filter(isMark).map(k => kwBare(k)));
      const two = parts.filter(p => marksOfP(p).length > 1 && !had.includes(p) && !epic.includes(p));
      if(none.length) out.push(say + ': the export notes no ' + KW(c.marks).replace(/ and /, ' or ') + ' for ' + and(uniq(none.map(p => p.name))));
      if(epic.length) out.push(say + ': the export notes ' + and(uniq(epic.map(p => KW(p.markSel) + ' for ' + p.name + ', ' + (/^[AEIOU]/i.test((c.except || [''])[0]) ? 'an ' : 'a ') + KW(c.except) + ((p.markOwn || []).length ? ' with ' + KW(p.markOwn) + ' of its own' : '')))));
      if(had.length) out.push(say + ': the export notes ' + and(uniq(had.map(p => KW(p.markSel) + ' for ' + p.name + ', which has ' + KW(p.markOwn) + ' of its own'))));
      if(two.length) out.push(say + ': the export notes more than one for ' + and(uniq(two.map(p => p.name + ' (' + KW(marksOfP(p)) + ')'))));
      continue;
    }
    if(c.kind === 'markNot'){
      const bad = parts.filter(p => (p.markSel || []).some(m => (c.mark || []).some(x => lc(x) === lc(m))) && (c.not || []).every(k => kwHas(p.kw, k)));
      if(bad.length) out.push(say + ': the list’s ' + and(uniq(bad.map(p => p.name))) + ' (' + KW(c.not) + ') has the ' + KW(c.mark) + ' keyword selected');
      continue;
    }
    if(c.kind === 'markAttached'){
      const mk = p => (p.kw || []).filter(k => (c.marks || []).some(m => lc(kwBare(k)) === lc(m))).map(k => lc(kwBare(k)));
      const groups = {}; for(const p of parts) if(p.unitIx != null) (groups[p.unitIx] = groups[p.unitIx] || []).push(p);
      const bad = [];
      for(const g of Object.values(groups)){ const body = g.find(p => !p.leader); if(!body || g.length < 2) continue;
        for(const p of g.filter(x => x.leader && (c.with || []).some(k => kwHas(x.kw, k)))) if(!mk(p).some(m => mk(body).includes(m))) bad.push(p.name + ' (' + (KW(mk(p)) || 'no mark') + ') + ' + body.name + ' (' + (KW(mk(body)) || 'no mark') + ')'); }
      if(bad.length) out.push(say + ': the list attaches ' + and(uniq(bad)));
      continue;
    }
    if(c.kind === 'exclude'){
      const other = p => (p.dsKw || []).filter(k => /^Faction: /.test(k) && !(c.factions || []).some(f => kwBare(f) === kwBare(k)));
      // (a part an exception in force names is let through: GW's Deathwatch Support, 9 Dec 2026, "This is an exception to the Space Marine
      // Chapters army rule, as well as to the specific Chapter restrictions listed in detachments.", its DEATHWATCH units, whose number its own
      // entries hold)
      const excused = p => exc.some(x => (x.units || []).every(k => kwHas(uniq((p.dsKw || []).concat(allKw(p))), k)));
      const bad = parts.filter(p => (c.all || []).every(k => kwHas(p.dsKw, k)) && other(p).length && !excused(p));
      const names = uniq(bad.map(p => p.name + ' (' + KW(other(p).map(kwBare)) + ')'));
      if(bad.length) out.push(say + ': the list includes ' + and(names));
    } else if(c.kind === 'none' && d != null){
      // (a detachment's "you cannot include any X, Y or Z units (excluding W)", Shadow Legion: no part with a keyword of any, but one with a
      // keyword of except; GW's ’ and a datasheet keyword's ' alike. Keywords match exactly, read literally: a keyword GW's words do not
      // print is not one of them, DAEMON PRINCE OF CHAOS not DAEMON PRINCE (the owner's decision of 9 Dec 2026: the Chaos Daemons Daemon
      // Prince of Chaos, with or without wings, is allowed in Shadow Legion; verify/sources/restrictions.json))
      const ap = k => kwBare(k).replace(/[’‘]/g, "'"), ks = p => p.kw || [];
      const isExc = p => (c.except || []).some(x => ks(p).some(k => ap(k) === ap(x)));
      const hits = p => ks(p).filter(k => (c.any || []).some(x => ap(k) === ap(x)));
      const bad = parts.filter(p => !isExc(p) && hits(p).length);
      if(bad.length) out.push(say + ': the list includes ' + and(uniq(bad.map(p => p.name + ' (' + KW(hits(p).map(kwBare)) + ')'))));
    } else if(c.kind === 'cap'){
      const lim = typeof c.points === 'number' ? c.points : (c.points || {})[battleSize];
      // (anyOf: units of any one of several names, each every keyword of one set, "TECH-PRIEST DOMINUS/TECH-PRIEST MANIPULUS/MARSHAL/RANGERS/
      // VANGUARD units" (Questor Forgepact's Mechanicus Allies): TECH-PRIEST and DOMINUS, …; with: units with every keyword)
      const hit = parts.filter(p => c.anyOf ? c.anyOf.some(ks => withAll(p, ks)) : withAll(p, c.with));
      if(d == null && unknownKw()){ cannot(); continue; }
      if(lim == null || hit.some(p => p.pts == null)){ if(hit.length) cannot(); continue; }
      const sum = hit.reduce((t, p) => t + p.pts, 0);
      if(sum > lim) out.push(say + ': the list’s ' + (c.anyOf ? c.anyOf.map(ks => ks.map(k => String(k).toUpperCase()).join(' ')).join('/') : KW(c.with)) + ' units cost ' + sum + ' pts, over ' + (typeof c.points === 'number' ? '' : battleSize + '’s ') + lim + ' (' + hit.map(p => p.name + ' ' + p.pts).join(', ') + ')');
    } else if(c.kind === 'warlord'){
      // (a detachment's: the part's keywords; an army rule's: with its Faction keywords', a Warlord an exception in force allows let through)
      const ks = p => d ? p.kw : allKw(p), allowed = p => exc.some(x => (x.allow || []).every(k => kwHas(ks(p), k)));
      const no = p => (c.not || []).some(k => kwHas(ks(p), k)) && !allowed(p), sure = parts.filter(p => p.warlord === true), maybe = parts.filter(p => p.warlord === '?');
      const bad = sure.filter(no);
      if(bad.length && !(d == null && bad.some(p => p.facOfUnit))) out.push(say + ': the list’s Warlord, ' + and(bad.map(p => p.name)) + ', is ' + (/^[AEIOU]/i.test(c.not[0] || '') ? 'an ' : 'a ') + KW(c.not) + ' model');
      else if(bad.length || maybe.some(no)) cannot();
    } else if(c.kind === 'require'){
      const hit = parts.filter(p => withAll(p, c.with));
      if(hit.length < c.min) out.push(say + ': the list has ' + (hit.length ? hit.length + ' ' + KW(c.with) + ' unit' + (hit.length > 1 ? 's' : '') + ' (' + and(hit.map(p => p.name)) + ')' : 'no ' + KW(c.with) + ' unit'));
    } else if(c.kind === 'enhancements'){
      const bad = [], unsure = [];
      for(const p of parts) for(const e of p.enh || []) if(e.det !== d){ if(e.on === '?') unsure.push(p); else if(withAll(p, c.units)) bad.push(p.name + ', a ' + KW(c.units) + ' unit, has ' + e.name + (e.det && F.detachments[e.det] ? ', an enhancement of ' + F.detachments[e.det].name : '')); }
      if(bad.length) out.push(say + ': ' + bad.join('; '));
      else if(unsure.some(p => withAll(p, c.units))) cannot();
    } else if(c.kind === 'tag'){
      const others = dets.filter(x => x !== d && (R[fac + '/' + x] || []).some(y => (y.check || {}).kind === 'tag' && y.check.tag === c.tag));
      if(others.length) out.push(say + ': the list also has ' + and(others.map(x => F.detachments[x].name)) + ', which ' + (others.length > 1 ? 'have' : 'has') + ' the ' + c.tag + ' tag');
    } else if(c.kind === 'ratio' && d == null){
      // (an allies rule's: for each keyword of each, the units it lets in (with) that have it and not base, no more than those with base)
      if(unknownKw()){ cannot(); continue; }
      const hit = parts.filter(p => withAll(p, c.with)), bad = [];
      for(const g of c.each || []){ const all = hit.filter(p => withAll(p, [g])), b = all.filter(p => withAll(p, [c.base])), nb = all.filter(p => !withAll(p, [c.base]));
        if(nb.length > b.length) bad.push(nb.length + ' non-' + KW([c.base]) + ' ' + KW([g]) + ' unit' + (nb.length > 1 ? 's' : '') + ' (' + and(nb.map(nameOf)) + ') to ' + b.length + ' ' + KW([c.base]) + (b.length ? ' (' + and(b.map(nameOf)) + ')' : '')); }
      if(bad.length) out.push(say + ': the list has ' + bad.join('; '));
    } else if(c.kind === 'count'){
      // (an allies rule's, an army rule's or a detachment's (Deathwatch Support's Deathwatch Allies, 9 Dec 2026): for the battle size, the
      // units it lets in (with, but notCounted) with each keyword of max, at most its number;
      // a unit with none or two of those keywords, an unknown battle size or unknown keywords: not checked)
      const hit = parts.filter(p => withAll(p, c.with) && !(c.notCounted || []).some(k => withAll(p, [k])));
      if(!hit.length) continue;
      const m = (c.max || {})[battleSize], cats = Object.keys(m || {});
      // (only: the rule lets in those units alone, "up to one DEATHWATCH KILL TEAM unit and up to one DEATHWATCH CHARACTER unit": a unit
      // with none of max's keywords is not let in, named)
      const none = c.only && m && !unknownKw() ? hit.filter(p => !cats.some(k => withAll(p, [k]))) : [];
      if(none.length){ out.push(say + ': the list includes ' + and(none.map(nameOf)) + ', a ' + KW(c.with) + ' unit that is no ' + cats.map(k => KW([k])).join(' or ') + ' unit'); continue; }
      if(!m || unknownKw() || hit.some(p => cats.filter(k => withAll(p, [k])).length !== 1)){ cannot(); continue; }
      const bad = cats.map(k => { const xs = hit.filter(p => withAll(p, [k])); return xs.length > m[k] ? xs.length + ' ' + KW(c.with) + ' ' + KW([k]) + ' unit' + (xs.length > 1 ? 's' : '') + ' (' + and(xs.map(nameOf)) + '), over ' + battleSize + '’s ' + m[k] : null; }).filter(Boolean);
      if(bad.length) out.push(say + ': the list has ' + bad.join('; '));
    } else if(c.kind === 'chapters' && d == null){
      // (GW's Space Marine Chapters: "If an ADEPTUS ASTARTES unit has a second Faction keyword on its datasheet, that Faction keyword is the
      // name of that unit’s Chapter." A part with every keyword of all in its Faction keywords: its Chapter, the Faction keyword other than
      // those; more than one such, or keywords not known: not checked. A part an exception in force names (its units' keywords) is let through)
      const isAll = k => (c.all || []).some(a => kwBare(a) === kwBare(k));
      const ch = {}; let unknown = false;
      for(const p of parts){
        if(p.facKw == null){ unknown = true; continue; }
        if(!(c.all || []).every(k => kwHas(p.facKw, k))) continue;
        const o = uniq(p.facKw.filter(k => /^Faction: /.test(k) && !isAll(k)).map(kwBare));
        if(o.length > 1){ unknown = true; continue; }
        if(exc.some(x => (x.units || []).every(k => kwHas(allKw(p), k)))) continue;
        if(o.length) (ch[o[0]] = ch[o[0]] || []).push(nameOf(p));
      }
      if(Object.keys(ch).length > 1) out.push(say + ': the list includes units of ' + and(Object.keys(ch).map(k => KW([k]) + ' (' + and(uniq(ch[k])) + ')')));
      else if(unknown) cannot();
    } else if(c.kind === 'armyFaction' && d == null){
      // (the list's Army Faction: its faction's, as the app reads "If your Army Faction is …": data.js FACTIONS name)
      if((c.not || []).some(k => kwBare(k) === lc(F.name))) out.push(say + ': the list’s Army Faction is ' + KW([F.name]));
    } else if(c.kind === 'faction' && d == null){
      // (a unit with a Faction keyword of not: refused unless an exception in force (a detachment of the list whose words state otherwise)
      // names its keywords; a part whose keywords are not known: not checked)
      const bad = parts.filter(p => (c.not || []).some(k => kwHas((allKw(p)).filter(x => /^Faction: /.test(x)), k)) && !exc.some(x => (x.units || []).every(k => kwHas(allKw(p), k))));
      if(bad.length) out.push(say + ': the list includes ' + and(uniq(bad.map(nameOf))) + ' (' + KW(c.not) + '), and none of its detachments states otherwise');
      else if(parts.some(p => p.facKw == null && !(p.kw || []).some(x => /^Faction: /.test(x)))) cannot();
    } else if(c.kind === 'unchecked' && c.if){
      // (a restriction whose words bind only units with some keywords, "each NECRONS MONSTER unit from your army has …" (Pantheon of Woe): refused,
      // quoted, where the list has such a unit, or one whose keywords are not known; a list with none meets it with nothing to check)
      if(unknownKw() || parts.some(p => withAll(p, c.if.all || []))) cannot();
    } else cannot();   // (unchecked, or a kind this file does not know: never let through)
  }
  return out;
}
// (a list with restrictions to check: a detachment's, or its faction's army rules')
const hasRestrictions = (D, fac, dets) => { const R = ((D.buildIndex || {}).restrictions) || {}; return (R[fac] || []).length > 0 || (dets || []).some(d => (R[fac + '/' + d] || []).length); };
// a part's keywords with what its enhancements give it: a Faction keyword in the place of another (Disciple of Khorne's "it has the BLOOD
// LEGIONS Faction keyword instead of the WORLD EATERS Faction keyword", as finish reads it), a keyword (enhKeywords)
const enhGives = (kw, es) => { let k = (kw || []).slice();
  for(const e of es){ const m = /it has the \*\*([A-Z][A-Z’' -]+)\*\* Faction keyword instead of the \*\*([A-Z][A-Z’' -]+)\*\* Faction keyword/.exec(String((e || {}).text || ''));
    if(m){ const tc = t => 'Faction: ' + t.toLowerCase().replace(/(^|\s)([a-z])/g, (z, a, c) => a + c.toUpperCase()); k = k.filter(z => z !== tc(m[2])).concat(tc(m[1])); }
    for(const x of enhKeywords(e)) if(!kwHas(k, x.k)) k.push(x.k); }
  return k; };
// a restriction an owner's built-in list breaks since GW's changes (ARMIES illegal, kind restriction): the refusal's words without "not imported"
// (verify/dispositions.js holds every list's entries to restrictionErrors)
const restrictionIllegal = m => ({ kind:'restriction', text:String(m).replace(' not imported: ', ': ') + ' (GW’s changes of 9 Dec 2026)' });
// the parts of a list built here (build), as restrictionErrors reads them
function builtParts(B, D, top, units){
  const RA = ruleAbilities(D.grants, D.ruleOptions, B.F, B.dets, D), out = [], MR = markRule(B.dets);
  const detOf = e => top.dets.find(d => ((B.F.detachments[d] || {}).enhancements || []).includes(e)) || null;
  for(const [ui, u] of units.entries()){
    if((u._parts[0].categories || []).some(c => c.primary && c.name === 'Reference')) continue;
    u._keys.forEach((k, i) => {
      const S = B.S[k], es = (u._enh || []).filter(x => (x.e.upgrade ? u._parts.length - 1 : x.i) === i);
      // (its datasheet's keywords, the Allegiance it took (as rosterLegal reads them), what its enhancement gives it, what the list's rules give it)
      const own = (S.kw || []).slice(); const al = s => { for(const c of kids(s)){ if(/Allegiance/.test(c.group || '')) own.push(nn(c.name)); al(c); } }; al(u._parts[i]);
      // (its Mark of Chaos, as the export notes it: the keyword, and which one it selected, for the rule's Restrictions)
      for(const g of allegianceSels(S, u._parts[i])) if(!own.some(x => lc(x) === lc(g))) own.push(g);
      const marks = markSels(MR, u._parts[i]), ownMarks = MR ? MR.marks.filter(m => own.some(x => lc(x) === lc(m))) : [];
      for(const m of marks) if(!own.some(x => lc(x) === lc(m))) own.push(m);
      out.push({ name:S.name, dsKw:S.kw || [], kw:keywordsOf(RA, enhGives(own, es.map(x => x.e))), pts:u._per ? u._per[i] : null, markSel:marks, markOwn:ownMarks, unitIx:ui, leader:i < u._keys.length - 1,
        warlord:!!u.warlord && (u._wl || 0) === i, enh:es.map(x => ({ name:x.e.name, det:detOf(x.e), on:i })), facKw:S.kw || null,
        abilities:(S.abilities || []).filter(a => !lostAbility(B, S, a.name)) });
    });
  }
  return out;
}
// the parts of a list the app already has (ARMIES, or a copied import: import.js), as restrictionErrors reads them
function armyParts(D, a){
  const S = D.datasheets || {}, F = (D.factions || {})[a.faction] || { detachments:{} }, out = [];
  const detOf = n => (a.detachments || []).find(d => ((F.detachments[d] || {}).enhancements || []).some(e => e.name === n)) || null;
  for(const u of a.units || []){
    if(u.role === 'Reference' || u.ref) continue;
    // (its parts' datasheets: ARMIES' ds, else, as the app resolves a list, by their names (the unit, the characters also attached, the
    // unit it leads), the one datasheet of the list's faction with that name, else the one of any; none or more: null, not read)
    const names = [u.name].concat((u.also || []).map(x => x.name), u.leads ? [u.leads] : []);
    const byName = n => { const all = Object.keys(S).filter(k => S[k].name === n), own = all.filter(k => S[k].faction === a.faction);
      return own.length === 1 ? own[0] : !own.length && all.length === 1 ? all[0] : null; };
    const ids = u.ds ? [].concat(u.ds) : names.map(byName); if(!ids.length || ids.some(k => !S[k])) return null;
    // (each part's points: the unit's, or its ptsNote's "110 + Khorne Berzerkers 330" where it has more than one part)
    let pts = ids.length === 1 ? [u.pts] : null;
    if(!pts && u.ptsNote){ const xs = String(u.ptsNote).split(' + ').map((x, i) => i ? Number((/ (\d+)$/.exec(x) || [])[1]) : Number(x));
      if(xs.length === ids.length && xs.every(Number.isFinite) && xs.reduce((t, x) => t + x, 0) === u.pts) pts = xs; }
    // (which part a Warlord or an enhancement is on: the one named (warlordOn, enhOn), the one part, else the CHARACTER of the leader and the
    // bodyguard; '?' where both or neither are)
    const isChar = i => kwHas(S[ids[i]].kw, 'Character'), ends = ids.length > 1 ? [0, ids.length - 1] : [0];
    const at = on => { if(ids.length === 1) return 0; if(on){ const i = ids.findIndex(k => S[k].name === on); if(i >= 0) return i; } const c = ends.filter(isChar); return c.length === 1 ? c[0] : '?'; };
    const wl = u.warlord ? at(u.warlordOn) : null, en = u.enhancement ? at(u.enhOn) : null;
    for(let n = 0; n < (u.copies || 1); n++) ids.forEach((k, i) => {
      const enh = [];
      if(u.enhancement && (en === i || en === '?')) enh.push({ name:u.enhancement, det:detOf(u.enhancement), on:en === '?' ? '?' : i });
      if(u.upgrade && i === ids.length - 1) enh.push({ name:u.upgrade, det:detOf(u.upgrade), on:i });
      const rows = enh.filter(e => e.on === i).map(e => ((F.detachments[e.det] || {}).enhancements || []).find(x => x.name === e.name)).filter(Boolean);
      // (its Faction keywords: its datasheet's; a datasheet the app holds without keywords, its unit's (the list's keywords of the whole
      // unit), the unit named where it has more than one part)
      const fk = S[k].kw ? { facKw:S[k].kw } : u.kw ? Object.assign({ facKw:u.kw }, ids.length > 1 ? { facOfUnit:u.name } : {}) : { facKw:null };
      out.push(Object.assign({ name:S[k].name, dsKw:S[k].kw || [], kw:enhGives(S[k].kw || [], rows), pts:pts ? pts[i] : null, warlord:wl === i ? true : wl === '?' && ends.includes(i) ? '?' : false, enh, abilities:S[k].abilities || [] }, fk));
    });
  }
  return out;
}

// ---------------------------------------------------------------- the list
// IRONBUILT's export holds two things otherwise than New Recruit's (12 Dec 2026, the owner's Solar Dreads), read here back into New
// Recruit's form, each only where it is exact (nothing guessed; anything else stays as exported and is refused, named, as before):
//  - a model with a wargear choice is named "<model> (<choice>)", "Allarus Custodian (Vexilla)": where <model> is a model of the
//    datasheet's composition and <choice> exactly a choice of its options (on that model, or on the unit), it is that model with the
//    choice (on the unit where the datasheet gives it to the unit: Vexilla, "1 model can be equipped with 1 Vexilla")
//  - a choice of several weapons is exported as those weapons, without the choice: the Telemon Heavy Dreadnought's "Dual Fists and 2
//    Projectors" as Dual Caestus Fists and 2 Twin Neutronium Cascade Projectors. Where a model's weapons that are no choice of their
//    own are, by name and number, exactly the weapons (kids, GW's WARGEAR OPTIONS words as the catalogue row holds them) of one choice
//    of its options, they are that choice
//  - a weapon spelt otherwise than the datasheet row by case alone, IRONBUILT's "Balistus Grenade Launcher" for New Recruit's
//    "Balistus grenade launcher": the row's spelling (unit and weapon names follow New Recruit)
// (verify/from-json.js reads the owner's IRONBUILT exports through this same function, so the two readings are one)
function ibNormalize(j, D){
  const F0 = ((j.roster || {}).forces || [])[0]; if(!F0) return j;
  const n = String(F0.catalogueName || '').split(' - ').pop(), fk = Object.keys(D.factions || {}).filter(k => lc(D.factions[k].name) === lc(n));
  if(fk.length !== 1) return j;
  const rows = Object.values(D.datasheets || {}).filter(S => S.faction === fk[0]);
  const choicesOn = (S, on) => (S.options || []).filter(o => lc(o.on) === lc(on));
  for(const root of F0.selections || []){
    if(root.type === 'upgrade') continue;
    const Ss = rows.filter(S => lc(S.name) === lc(root.name)); if(Ss.length !== 1) continue;
    const S = Ss[0], comp = (S.composition || []).map(c => c.model);
    { const spell = (kind, n0) => { const hit = uniq((S[kind] || []).map(w => w.name).filter(x => lc(x) === lc(n0))); return hit.length === 1 && hit[0] !== nn(n0) ? hit[0] : null; };
      const walk = sel => { for(const c of kids(sel)){ const ps = weaponProfiles(c);
          for(const pr of ps){ const sp = spell(pr.typeName === 'Melee Weapons' ? 'melee' : 'ranged', pr.name); if(sp) pr.name = sp; }
          if(ps.length){ const sp = spell('ranged', c.name) || spell('melee', c.name); if(sp) c.name = sp; }
          walk(c); } };
      walk(root); }
    const models = root.type === 'model' ? [root] : kids(root).filter(c => c.type === 'model');
    for(const m of models){
      const mm = /^(.*) \(([^()]+)\)$/.exec(nn(m.name));
      if(m !== root && mm && !comp.some(c => lc(c) === lc(m.name)) && comp.some(c => lc(c) === lc(mm[1]))){
        const onM = choicesOn(S, mm[1]).some(o => o.choices.some(c => lc(c.name) === lc(mm[2]))), onU = choicesOn(S, 'unit').some(o => o.choices.some(c => lc(c.name) === lc(mm[2])));
        if(onM !== onU){ const k = Number(m.number) || 1; m.name = mm[1];
          // (on the unit: associated with that model, as New Recruit's export associates a unit's wargear with the model carrying it)
          const add = Object.assign({ id:m.id + '-ib', name:mm[2], type:'upgrade', number:k, from:'IRONBUILT model name' }, onM ? {} : { associations:[{ type:'outgoing', to:m.id, name:'IRONBUILT model name' }] });
          if(onM) m.selections = kids(m).concat(add); else root.selections = kids(root).concat(add); } }
      const on = m === root ? (comp.length === 1 ? comp[0] : S.name) : nn(m.name), mn = m === root ? 1 : Number(m.number) || 1;
      const isChoice = c => (S.options || []).some(o => o.choices.some(x => lc(x.name) === lc(c.name)));
      const loose = kids(m).filter(c => c.type !== 'model' && !c.group && isWeaponSel(c) && !isChoice(c));
      if(!loose.length) continue;
      const per = new Map(loose.map(c => [lc(c.name), (Number(c.number) || 0) / mn]));
      const hits = choicesOn(S, on).flatMap(o => o.choices.filter(c => (c.kids || []).length && c.kids.every(k => per.get(lc(k.name)) === k.n) && c.kids.length === per.size));
      if(hits.length !== 1) continue;
      const ch = hits[0];
      m.selections = kids(m).filter(c => !loose.includes(c)).concat({ id:m.id + '-ibc', name:ch.name, type:'upgrade', number:mn, from:'IRONBUILT weapons', selections:loose });
    }
    // (the models of one name its choice was taken off, each with the same wargear per model: one line, as New Recruit holds them, "3×
    // Allarus Custodian" with the unit's Vexilla)
    if(root.type !== 'model'){ const per = m => { const k = Number(m.number) || 1; return JSON.stringify(kids(m).map(c => [lc(c.name), c.type, (Number(c.number) || 0) / k, kids(c).length]).sort()); };
      const out = [];
      for(const c of kids(root)){ const prev = c.type === 'model' && out.find(y => y.type === 'model' && lc(y.name) === lc(c.name) && per(y) === per(c) && !kids(c).some(z => kids(z).length));
        if(!prev){ out.push(c); continue; }
        for(const y of kids(root)) for(const a of y.associations || []) if(a.to === c.id) a.to = prev.id;
        const k0 = Number(prev.number) || 1, k1 = Number(c.number) || 1;
        prev.number = k0 + k1; for(const z of kids(prev)){ const w = kids(c).find(y => lc(y.name) === lc(z.name) && y.type === z.type); z.number = (Number(z.number) || 0) + (Number(w.number) || 0); } }
      root.selections = out; }
  }
  return j;
}
function build(j, D, opt){
  opt = opt || {};
  const errors = [], err = m => { if(!errors.includes(m)) errors.push(m); };
  const fail = () => ({ ok:false, errors });
  if(typeof j === 'string'){ try { j = JSON.parse(j); } catch(e){ return { ok:false, errors:['not a New Recruit export (the text is not JSON)'] }; } }
  const bad = malformed(j);
  if(bad) return { ok:false, errors:['not a New Recruit export (' + bad + ')'] };
  if(/^IRONBUILT$/i.test(String((j.roster || {}).generatedBy || '').trim())) j = ibNormalize(JSON.parse(JSON.stringify(j)), D);
  const R = j.roster;
  if(R.forces.length !== 1 || (R.forces[0].forces || []).length){ err('a list with ' + (R.forces.length + (R.forces[0] && (R.forces[0].forces || []).length || 0)) + ' forces not recognized (the app takes one Army Roster)'); return fail(); }
  const top = topLevel(j, D, err);
  const F0 = R.forces[0];
  // (a faction data.js does not have, the nine whose lists left the app on 11 Dec 2026 among them (Orks, Necrons, ...): refused, named, with the
  // factions the app imports; nothing of it is built)
  // (a name that is the app's faction under another faction's catalogue id: not recognized, never guessed)
  if(!top.fac){ const n = nn(String(F0.catalogueName || '').split(' - ').pop()).toLowerCase(), has = n && Object.values(D.factions || {}).some(f => nn(f.name).toLowerCase() === n);
    err(has ? 'faction ' + String(F0.catalogueName || F0.catalogueId || '?').split(' - ').pop() + ' not recognized' : notInApp(D, F0)); return fail(); }
  if(!catalogued(D, top.fac)){ err('faction ' + factionName(D, top.fac) + ' not catalogued: imports are built from a full faction catalogue, and ' + factionName(D, top.fac) + ' has none yet (catalogued: ' + and(catalogues(D).map(f => factionName(D, f))) + ')'); return fail(); }
  if(errors.length) return fail();
  const B = Builder(D, top.fac, top, err); B.F_key = top.fac;
  // (IRONBUILT's export lists no rules: it prints each core ability as an Abilities profile; see buildUnit's Rules line)
  B.ironbuilt = /^IRONBUILT$/i.test(String((j.roster || {}).generatedBy || '').trim());
  const roots = F0.selections.filter(s => s.type !== 'upgrade');
  // the characters attached to a unit (New Recruit's Leading / Supporting)
  const byId = new Map(roots.map(s => [s.id, s])), leadsTo = new Map();
  for(const s of roots) for(const a of s.associations || []) if(a.type === 'outgoing' && a.action === 'group'){ if(byId.has(a.to)) leadsTo.set(s, { body:byId.get(a.to), support:a.name === 'Supporting' }); else err('unit ' + nn(s.name) + ' is attached to a unit that is not in the list'); }
  const groups = [];
  for(const s of roots) if(!leadsTo.has(s)) groups.push({ chars:[], body:s, at:roots.indexOf(s) });
  for(const [s, l] of leadsTo){ const g = groups.find(x => x.body === l.body); if(g) g.chars.push({ s, support:l.support }); else err('unit ' + nn(s.name) + ' is attached to a unit that is itself attached'); }
  for(const g of groups){ g.chars.sort((a, b) => roots.indexOf(a.s) - roots.indexOf(b.s)); g.at = Math.min(g.at, ...g.chars.map(c => roots.indexOf(c.s))); }
  // matched play only: no Legends, no Crucible characters (the owner's standing rule, docs/catalog.md)
  for(const s of roots){ const c = (s.categories || []).map(x => nn(x.name)); const m = /\[(Legends|Crucible)\]$/.exec(nn(s.name)) || (c.includes('Legends') ? [0, 'Legends'] : c.includes('Crucible') ? [0, 'Crucible'] : null);
    if(m) err('unit ' + nn(s.name) + ' not imported: ' + m[1] + ', not matched play'); }
  if(errors.length) return fail();
  let units = groups.map(g => buildUnit(B, g, err)).filter(Boolean);
  if(errors.length) return fail();
  // GW's points (DATASHEETS points: by the models of each part and how many of that datasheet the list has; wargear; the enhancement's)
  const seenDs = {}, gwNotes = [];
  for(const u of units.slice().sort((a, b) => a._at - b._at)){
    let gw = 0, ok = true;
    const per = u._parts.map((p, i) => {
      const S = B.S[u._keys[i]], P = S.points; if(!P){ ok = false; return costOf(p); }
      const k = seenDs[u._keys[i]] = (seenDs[u._keys[i]] || 0) + 1, n = p.type === 'model' ? 1 : modelsOf(p).reduce((t, m) => t + (Number(m.number) || 1), 0);
      // (a datasheet GW prices at one size, whose fixed composition is more models than that: Canis Rex with Sir Hekhtur, 1 model 415 pts
      // for the two, as verify/gw-price.js prices it)
      const fixed = (S.composition || []).every(c => c.min === c.max) ? (S.composition || []).reduce((t, c) => t + c.max, 0) : null;
      const band = (P.costs || []).find(c => k >= c.from && (c.to == null || k <= c.to)), m = band && (band.models.find(x => x.models === n) || (band.models.length === 1 && fixed === n && n > band.models[0].models ? band.models[0] : null));
      if(!m){ err('unit ' + nn(p.name) + ' not imported: ' + n + ' models is no size GW’s points give (' + and(uniq((P.costs || []).flatMap(c => c.models.map(x => x.models)))) + ')'); ok = false; return 0; }
      // (each wargear row once on a selection's path: a bundle and an item of it inside are one item)
      let t = m.pts; const d = (s, had) => { for(const c of kids(s)){ const w = wargearOf(P, c.name).filter(x => !had.includes(x)); for(const x of w) t += x.pts * (Number(c.number) || 1);
        if(isEnh(c)){ const e = B.enhOf(c.name); if(e) t += Number(e.pts) || 0; } d(c, had.concat(w)); } }; d(p, []);
      return t;
    });
    gw = per.reduce((t, x) => t + x, 0); u._per = per;
    // (the export's points kept beside GW's: ARMIES gwPoints, by the unit's id once it has one; the note's names are its parts' datasheets', as
    // the export's note has them)
    if(ok && gw !== u.pts){ gwNotes.push(u); u._gw = Object.assign({ unit:u.name + (u.leads ? ' + ' + u.leads : ''), export:u.pts, gw }, u.ptsNote ? { exportNote:u.ptsNote } : {}); u.pts = gw; if(u.ptsNote) u.ptsNote = per[0] + u._parts.slice(1).map((p, i) => ' + ' + B.S[u._keys[i + 1]].name + ' ' + per[i + 1]).join(''); }
  }
  rosterLegal(B, D, top, units, groups, err);
  // a datasheet's own "If this model is in your army, it must be your WARLORD." (Supreme Commander; Core Rules 25.04)
  for(const m of mustWarlordErrors(D, top.fac, top.dets, builtParts(B, D, top, units))) err(m);
  // the detachments' Restrictions and the army rules' limits (GW's words: which units the army may include): refused, the detachment or
  // army rule, its words and the units named
  // (an owner's list as the gate builds it into the app, opt.builtIn and opt.ownerList (verify/from-json.js, verify/gw-rebuild-lists.js): a
  // list GW's changes of 9 Dec 2026 made break a restriction is built, and says so (ARMIES illegal, kind restriction: Deathwatch Support's new
  // Deathwatch Allies), never changed; the phone's import, and the tests' made-up lists, are refused)
  const illegal = [];
  if(hasRestrictions(D, top.fac, top.dets))
    for(const m of restrictionErrors(D, top.fac, top.dets, top.battleSize, builtParts(B, D, top, units))){ if(opt.builtIn && opt.ownerList) illegal.push(restrictionIllegal(m)); else err(m); }
  const total = units.reduce((t, u) => t + u.pts, 0);
  // (an owner's list built into the app, opt.builtIn: a list GW's points put over its limit is built, and says so (ARMIES illegal), never
  // changed; the phone's import refuses it)
  if(top.limit && total > top.limit){ if(opt.builtIn) illegal.unshift({ kind:'points', text:'The list’s units cost ' + total + ' pts at GW’s points, over the ' + top.battleSize + ' limit of ' + top.limit + ' pts (Core Rules 25.03).' });
    else err('points total ' + total + ' not recognized: over the ' + top.battleSize + ' limit of ' + top.limit + ' pts'); }
  if(top.limit && (R.costLimits || []).some(c => c.name === 'pts' && Number(c.value) !== top.limit)) err('points limit ' + R.costLimits.find(c => c.name === 'pts').value + ' not recognized: ' + top.battleSize + ' is ' + top.limit + ' pts');
  if(errors.length) return fail();
  const army = { id:opt.id || 'local', name:tn(R.name), faction:top.fac, points:top.limit, pointsUsed:gwNotes.length ? total : ptsOf(R), battleSize:top.battleSize, disposition:top.disposition, detachments:top.dets };
  // (the export's points where they are not GW's: the list has GW's, and says so, naming both (gwPoints); and what makes it illegal; both
  // written once the units have their ids, before them)
  if(Object.keys(top.config).length) army.config = top.config;
  // (IRONBUILT's export, its roster's generatedBy: it says so, as import.js madeBy)
  army.source = (/^IRONBUILT$/i.test(String((j.roster || {}).generatedBy || '').trim()) ? 'IRONBUILT' : 'New Recruit') + ', imported ' + (opt.date || '');
  B.err = err; B.D = D; B.RA = ruleAbilities(D.grants, D.ruleOptions, B.F, B.dets, D);
  for(const u of units) finish(B, army, u, units);
  if(errors.length) return fail();
  // identical units are one, with copies
  const sig = u => JSON.stringify(u);
  const out = [];
  for(const u of units){ const twin = out.find(x => sig(x.e) === sig(u.e)); if(twin) twin.copies = (twin.copies || 1) + 1; else out.push(u); }
  units = out;
  units.sort((a, b) => (a.ref ? 1 : 0) - (b.ref ? 1 : 0) || (ROLES.indexOf(a.role) + 1 || 99) - (ROLES.indexOf(b.role) + 1 || 99) || ((a.e.leads ? 1 : 0) - (b.e.leads ? 1 : 0)) || (a._at - b._at));
  for(const u of units) if(u.ref) refOf(B, u, units);
  units = units.concat(sheetRefs(B, units));
  for(const u of units){
    let id = [u.e.name0].concat((u.e.also || []).map(c => c.name), u.e.leads ? [u.e.leads] : []).map(slug).join('-');
    if(units.some(x => x !== u && slug(x.e.name0) === slug(u.e.name0) && (x.e.leads || null) === (u.e.leads || null))) id += u.e.enhancement ? '-' + slug(u.e.enhancement) : '';
    let k = 2; const base = id; while(units.some(x => x.id === id)) id = base + '-' + k++;
    u.id = id;
  }
  for(const u of units) if(u.ref && u.e.ref) u.e.ref.by = u.e.ref.by.id;
  army.units = units.map(u => { const e = Object.assign({ id:u.id }, u.e); delete e.name0; if(u.copies) e.copies = u.copies; return sorted(e, ORDER.unit); });
  { const g = units.filter(u => u._gw).map(u => Object.assign({ id:u.id }, u._gw)), us = army.units; delete army.units;
    if(g.length) army.gwPoints = g; if(illegal.length) army.illegal = illegal; army.units = us; }
  // (notes: a value the export shows that is New Recruit's own where GW's datasheet has another, each once: the list has GW's)
  const seenV = new Set(), gwValues = (B.gwValues || []).filter(v => { const k = JSON.stringify(v); if(seenV.has(k)) return false; seenV.add(k); return true; });
  return { ok:true, army, notes:gwValues.length ? [{ gwValues }] : [] };
}

// the stored entry of one unit: what the list chose, and what differs from its datasheets
function finish(B, army, u, units, out){
  const parts = u._parts, keys = u._keys, multi = parts.length > 1, P = keys.map(k => B.S[k]);
  const e = { ds:u.ds, name0:u.name }, why = {};
  if(u.nrName) e.name = u.nrName;
  for(const k of ['pts', 'ptsNote', 'enhancement', 'enhOn', 'upgrade', 'warlord', 'warlordOn', 'leads', 'also', 'support', 'models', 'unplaced', 'gear']) if(u[k] !== undefined) e[k] = u[k];
  u.e = e; u.role = P[0].role;
  // (a reference entry of the export, New Recruit's category Reference: the datasheet of a unit a rule of the list adds later)
  if(((parts[0].categories || []).find(c => c.primary) || {}).name === 'Reference'){ u.ref = true; u.role = 'Reference'; e.role = 'Reference'; why.role = { Reference:'a reference sheet (ref)' }; }
  // the selections of each part (depth first) and what they name
  const dfs = (s, f) => { f(s); for(const c of kids(s)) dfs(c, f); };
  const taken = parts.map(p => { const n = new Set(); dfs(p, s => { if(s !== p) n.add(lc(s.name)); }); return n; });
  // weapons: every weapon profile, with the number of models carrying it, as its datasheet row
  const rows = { stats:[], ranged:[], melee:[] };
  parts.forEach((p, i) => {
    const seen = new Map();
    const walk = s => { for(const c of kids(s)){
      const n = Number(c.number) || 0;
      if(c.type === 'model'){ walk(c); continue; }
      for(const prof of weaponProfiles(c)){
        const kind = weaponKind(prof), w = weaponName(prof, c);
        let hit = rowBy(P[i][kind], w.name, w.group);
        if(hit.length !== 1 && !w.group) hit = rowBy(P[i][kind], w.name, nn(c.name));
        if(hit.length !== 1 && w.parens.length) hit = rowBy(P[i][kind], w.name + w.parens.map(x => ' (' + x + ')').join(''), w.group || nn(c.name));
        // (a weapon an enhancement gives, Imperium’s Sword: GW's profile is the enhancement's words, "Imperium’s Sword: Melee A6 WS2+ S7
        // AP-3 D3 []"; its row the list's, marked enh)
        if(hit.length !== 1 && isEnh(c)){ const er = enhWeapon(B.enhOf(c.name), w.name, kind); if(er){ const key = kind + '|enh|' + lc(er.name);
          if(seen.has(key)) seen.get(key).n += n; else seen.set(key, { kind, j:1e6 + seen.size, row:er, n, part:i, enh:true, prof }); continue; } }
        if(hit.length !== 1){ B.err('weapon ' + nn(prof.name) + ' on unit ' + parts.map(x => nn(x.name)).join(' + ') + ' not recognized (' + (hit.length ? 'more than one' : 'no') + ' ' + kind + ' weapon of the datasheet ' + P[i].name + ' has this name)'); continue; }
        const j = P[i][kind].indexOf(hit[0]), key = kind + '|' + j;
        if(seen.has(key)) seen.get(key).n += n; else seen.set(key, { kind, j, row:hit[0], n, part:i, enh:isEnh(c), prof });
      }
      walk(c);
    } };
    // (the weapon profiles of the unit itself, "(ref. only)": the weapons models a rule adds later carry, carried by none yet)
    if(p.type === 'unit') for(const prof of weaponProfiles(p).filter(x => /\(ref\. only\)/i.test(x.name))){
      const kind = weaponKind(prof), hit = rowBy(P[i][kind], nn(prof.name), null);
      if(hit.length === 1){ const j = P[i][kind].indexOf(hit[0]); seen.set(kind + '|' + j, { kind, j, row:hit[0], n:0, part:i, ref:true }); }
    }
    // (a weapon profile on the part's own selection or on a model selection itself, not on a weapon's: New Recruit carries a weapon on
    // its own selection, so this is not placed on a models line; never left out in silence: refused, the weapon named)
    { const own = s0 => { for(const prof of weaponProfiles(s0)) if(!/\(ref\. only\)/i.test(prof.name)) B.err('weapon ' + nn(prof.name) + ' on unit ' + parts.map(x => nn(x.name)).join(' + ') + ' not placed: its profile is on the selection of ' + nn(s0.name) + ' itself, not on a weapon’s selection (not imported)');
        for(const c of kids(s0)) if(c.type === 'model') own(c); else { const d = x => { for(const y of kids(x)){ if(y.type === 'model') own(y); else d(y); } }; d(c); } };
      own(p); }
    walk(p);
    for(const kind of ['ranged', 'melee']) [...seen.values()].filter(x => x.kind === kind).sort((a, b) => a.j - b.j).forEach(x => rows[kind].push(x));
  });
  // (a weapon an enhancement gives, "This model has the following weapon:", that the export does not print (the Auriferous Orb): GW's
  // profile from the enhancement's words, its row marked gwEnh (the enhancement), on the bearer's one models line; where its words cannot
  // be read as a profile, or the bearer is not one model on one models line, the unit is refused, the weapon named: never left out)
  for(const x of u._enh || []){
    const i = x.e.upgrade ? parts.length - 1 : x.i, ls = String(x.e.text || '').split('\n').map(l => l.trim()), h = ls.findIndex(l => /\bhas the following weapons?:$/i.test(l.replace(/\*\*/g, '')));
    if(h < 0) continue;
    const ws = []; for(const l of ls.slice(h + 1)){ const m = /^([^*\[:][^:]*): (Melee|\d+")\s/.exec(l); if(!m) break; ws.push({ name:m[1], kind:m[2] === 'Melee' ? 'melee' : 'ranged', line:l }); }
    const unit = 'unit ' + parts.map(y => nn(y.name)).join(' + ') + ' not imported: ';
    if(!ws.length){ B.err(unit + 'the app cannot read the weapon its enhancement ' + x.e.name + ' gives from GW’s words'); continue; }
    for(const w of ws){
      const ap = t => String(t).replace(/[’‘]/g, "'").toLowerCase();
      if(rows[w.kind].some(y => ap(y.row.name) === ap(w.name))) continue;   // (the export prints it: its row, above)
      const er = enhWeapon(x.e, w.name, w.kind), at = (u._lineOf || []).map((l, k) => Object.assign({ k }, l)).filter(l => l.part === i);
      if(!er){ B.err(unit + 'its export does not print the ' + w.name + ', the weapon of its enhancement ' + x.e.name + ', and the app cannot read GW’s profile from its words (“' + w.line + '”)'); continue; }
      if(at.length !== 1 || at[0].n !== 1){ B.err(unit + 'its export does not print the ' + w.name + ', the weapon of its enhancement ' + x.e.name + ', and the app cannot tell which model carries it'); continue; }
      rows[w.kind].push({ kind:w.kind, j:2e6 + rows[w.kind].length, row:Object.assign({}, er, { gwEnh:x.e.name }), n:1, part:i, enh:true });
      if(u.gear && u.gear[at[0].k] && !u.gear[at[0].k].includes(er.name)) u.gear[at[0].k].push(er.name);
    }
  }
  // stat rows: one per profile of the datasheet the models are, with how many models it is
  parts.forEach((p, i) => {
    const got = new Map();
    const own = s => (s.profiles || []).some(x => x.typeName === 'Unit');
    const add = (prof, n, onUnit, sel) => {
      const nm = statName(prof.name).name.replace(/\s*\(ref\. only\)$/i, '');
      let hit = (P[i].stats || []).filter(r => /\(ref\. only\)/i.test(prof.name) ? lc(r.name) === lc(nm + ' (ref. only)') : lc(r.name) === lc(nm));
      // (a profile named for the model of the datasheet's composition, IRONBUILT's "Venomthrope" where the row is "Venomthropes": the
      // datasheet's one profile, where it has one)
      // (or for the datasheet itself, IRONBUILT's "Allarus Custodians" unit profile where the row is "Allarus Custodian": likewise)
      if(!hit.length && (P[i].stats || []).length === 1 && ((P[i].composition || []).some(c => lc(c.model) === lc(nm)) || lc(P[i].name) === lc(nm))) hit = P[i].stats.slice();
      // (or a unit profile named for the datasheet, New Recruit's "Flash Gitz" where GW prints a Kaptin and a Flash Git profile of the same
      // characteristics: each model's own profile, by the line of the datasheet's loadout its model name is)
      if(!hit.length && onUnit && sel && lc(P[i].name) === lc(nm) && (P[i].stats || []).length > 1 && P[i].stats.every(r => Object.values(STAT).every(c => r[c] === P[i].stats[0][c]))){
        const ls = ((P[i].loadout || {}).lines || []), ms = modelsOf(sel).filter(m => !own(m)), rowOf = m => { const l = ls.find(x => (x.names || [x.model]).some(y => lc(y) === lc(nn(m.name)))); const r = l && P[i].stats.filter(st => sing(lc(st.name)) === sing(lc(l.model))); return r && r.length === 1 ? r[0] : null; };
        if(ms.length && ms.every(rowOf)){ for(const m of ms){ const r = rowOf(m), j = P[i].stats.indexOf(r), k = Number(m.number) || 1; if(got.has(j)){ got.get(j).n += k; got.get(j).sel++; } else got.set(j, { kind:'stats', j, row:r, n:k, part:i, sel:1, onUnit, prof }); } return; } }
      if(hit.length !== 1){ B.err('model ' + nn(prof.name) + ' on unit ' + parts.map(x => nn(x.name)).join(' + ') + ' not recognized (no profile of the datasheet ' + P[i].name + ' has this name)'); return; }
      const j = P[i].stats.indexOf(hit[0]);
      if(got.has(j)){ got.get(j).n += n; got.get(j).sel++; } else got.set(j, { kind:'stats', j, row:hit[0], n, part:i, sel:1, onUnit, prof });
    };
    dfs(p, s => { for(const prof of s.profiles || []) if(prof.typeName === 'Unit') add(prof, s.type === 'unit' ? modelsOf(s).filter(m => !own(m)).reduce((t, m) => t + (Number(m.number) || 1), 0) || 1 : s.type === 'model' && s !== p ? Number(s.number) || 1 : 1, s.type === 'unit', s); });
    [...got.values()].forEach(x => rows.stats.push(x));
  });
  // abilities: the datasheet's (not its Leader / Support list, which is the rule of that name; a wargear ability only with its wargear),
  const abil = [];
  parts.forEach((p, i) => {
    const opts = new Set((P[i].options || []).flatMap(o => o.choices.map(c => lc(c.name))));
    // (wargear GW equips every model of its line with and no WARGEAR OPTION takes away, Azrael's The Lion Helm: carried whether or not the
    // export names it)
    const L = P[i].loadout || {}, gone = new Set((L.swaps || []).flatMap(x => x.from || []).map(lc));
    const always = new Set((L.lines || []).flatMap(l => l.wargear || []).map(lc).filter(x => !gone.has(x)));
    // (a wargear ability: one GW's datasheet names after a piece of its wargear, an item of its WARGEAR OPTIONS or of what a model is
    // equipped with, alone or in a bundle New Recruit names as one choice: the Shield-Captain's Praesidium Shield of "Paragon Blade &
    // Praesidium Shield", the Captain's Relic Shield of "Relic Shield (this model’s Master-crafted Power Weapon cannot be replaced)". Its
    // model has it only where the export names that item, or GW's loadout gives it and no option takes it away; where an option could
    // take it away and the export does not name it, the app cannot tell: the unit is refused, the ability named (never guessed))
    const itemsOf = x => { const b = lc(x).replace(/\s*\([^()]*\)$/, ''); return uniq([b].concat(b.split(/\s*(?:&|,|\band\b)\s*/).filter(Boolean)).map(sing)); };
    const items = new Set((P[i].options || []).flatMap(o => o.choices.flatMap(c => itemsOf(c.name)))
      .concat((L.lines || []).flatMap(l => (l.default || []).concat(l.wargear || []).flatMap(itemsOf)), (L.swaps || []).flatMap(x => (x.from || []).concat(...(x.to || [])).flatMap(itemsOf)), (L.adds || []).flatMap(x => [].concat(...(x.to || [])).flatMap(itemsOf))));
    const named = new Set([...taken[i]].flatMap(itemsOf)), kept = new Set([...always].flatMap(itemsOf));
    for(const a of P[i].abilities || []){
      if(/^(Leader|Support)$/.test(a.name)) continue;
      // (an ability a detachment of the list takes away: "**DEATHLEAPER** loses the Hunter Organism rule …", Vanguard Prime: not on its sheet)
      if(lostAbility(B, P[i], a.name)) continue;
      const it = sing(lc(a.name).replace(/\s*\([^()]*\)$/, ''));
      if(items.has(it) && !named.has(it) && !kept.has(it)){
        // (a weapon of GW's default loadout the export does not name was replaced: legalLoadout holds its weapons to GW's; wargear the
        // export need not name, or an item GW's options replace that its loadout does not give, cannot be told)
        const by = (L.swaps || []).filter(x => (x.from || []).some(y => itemsOf(y).includes(it))), wpn = (L.lines || []).some(l => (l.default || []).some(y => itemsOf(y).includes(it)));
        if(by.length && !wpn){ const gw = by[0].from.find(y => itemsOf(y).includes(it));
          B.err('unit ' + parts.map(x => nn(x.name)).join(' + ') + ' not imported: its export does not say whether ' + P[i].name + ' has its ' + gw + ', the wargear of its ' + a.name + ' ability (GW’s datasheet ' + P[i].name + ': ' + uniq(by.map(x => '“' + x.text + '”')).join(' ') + ')'); }
        continue;
      }
      abil.push({ row:a, part:i });
    }
    // (an ability a rule of the list gives it: its own row, marked with the rule, wherever the rule is in force and the part has its
    // keywords, whatever the export prints; ruleAbilities)
    // (with the keywords its enhancement or upgrade gives it: Murder-Forged Entity's DAEMON, so Rampaging Terrors' Terror of Khorne)
    const kwI = (P[i].kw || []).concat((u._enh || []).filter(x => (x.e.upgrade ? parts.length - 1 : x.i) === i).flatMap(x => enhKeywords(x.e).map(y => y.k)));
    for(const g of ruleAbilitiesOf(B.RA, kwI, P[i].abilities, P[i].rules)) abil.push({ granted:g, part:i });
    for(const f of ruleAbilityErrorsOf(B.RA, kwI, P[i].rules)) B.err('unit ' + parts.map(x => nn(x.name)).join(' + ') + ' not imported: ' + f.error);
    for(const x of u._enh || []) if((x.e.upgrade ? parts.length - 1 : x.i) === i) abil.push({ enh:x.e, part:i });
  });
  // the "+" marks: values a rule of the list changes
  const marks = marksOf(B, army, u, parts, P, rows, abil, units);
  // write the rows: a part's row by its name, the list's fields; a datasheet's whole set of plain rows is no rows
  const who = i => multi ? P[i].name : undefined;
  const ent = {};
  for(const kind of ['stats', 'ranged', 'melee']){
    const list = rows[kind].map(x => {
      const o = { name:kind === 'stats' ? x.row.name + (x.n > 1 ? ' ×' + x.n : '') : x.row.name };
      if(kind !== 'stats'){ if(multi) o.who = who(x.part); if(x.n > 1) o.n = x.n; }
      if(x.enh && x.row.enh) Object.assign(o, x.row, { name:o.name });   // (an enhancement's weapon: its whole profile, no datasheet row)
      const m = marks.get(x); if(m){ Object.assign(o, m.set); if(Object.keys(m.from).length) o.from = m.from; if(m.gwx) o.gwx = m.gwx; }
      const r = sorted(o, ORDER[kind]);
      if(kind !== 'stats' && x.row.group && P[x.part][kind].some(y => y !== x.row && y.name === x.row.name)) r.group = x.row.group;
      return r;
    });
    const plain = !multi && list.length === (P[0][kind] || []).length && list.every((o, i) => Object.keys(o).length === 1 && o.name === P[0][kind][i].name);
    if(!list.length){ if(!multi && (P[0][kind] || []).length) ent[kind] = null; }
    else if(!plain) ent[kind] = list;
  }
  {
    // (why a datasheet ability does nothing in this list, na: verify/derive.js naOf's closed patterns over its words, the unit and the list)
    const wn = rows.ranged.concat(rows.melee).flatMap(x => [x.row.name, x.row.group]).filter(Boolean).map(x => String(x).toLowerCase());
    const allKw = (units || []).flatMap(v => (v._keys || []).flatMap(k => (B.S[k] || {}).kw || []));
    const list = abil.map(x => {
      if(x.row){ const o = { name:x.row.name }; if(multi) o.who = who(x.part); const na = naOf(x.row.text, !!u.leads, wn, allKw); if(na) o.na = na; return sorted(o, ORDER.abilities); }
      if(x.granted){ const o = Object.assign({}, x.granted.row); if(multi) o.who = who(x.part); return sorted(o, ORDER.abilities); }
      const o = { name:x.enh.name }; if(multi) o.who = who(x.part);
      // (and the limit GW's words print in brackets, "(Once per battle, per army)": Archslaughterer)
      const lim = /\((Once per (?:battle|battle round|turn|phase)[^)]*)\)/.exec(String(x.enh.text || ''));
      // (an Upgrade: its row's mark, or GW's Faction Pack heading "<NAME> UPGRADE", BUILD_INDEX.upgrades, the source the legality check
      // reads too (rosterLegal isUpg): Synaptoprescience's tag says Upgrade, as GW prints it; GW's FAQ: an Upgrade is an enhancement, so the
      // unit holds it as one and it counts as one)
      o.tag = (x.enh.upgrade || (((B.D.buildIndex || {}).upgrades || {})[x.enh.name]) ? 'Upgrade' : 'Enhancement') + (/\(Aura\)$/.test(x.enh.name) ? ' · Aura' : '') + (lim ? ' · ' + lim[1] : '');
      const lab = ((B.D.buildIndex || {}).labels || {})[x.enh.name]; if(lab) Object.assign(o, lab);
      o.text = x.enh.text;
      return sorted(o, ORDER.abilities);
    });
    const plain = !multi && list.length === (P[0].abilities || []).length && list.every((o, i) => Object.keys(o).length === 1 && o.name === P[0].abilities[i].name);
    if(!list.length){ if(!multi && (P[0].abilities || []).length) ent.abilities = null; }
    else if(!plain) ent.abilities = list;
  }
  Object.assign(e, ent);
  // the Rules line: the datasheet's, then the rules the list's own choices bring (its enhancement's, its wargear's)
  const exRules = [], exWhy = {}, enhWhy = {};
  parts.forEach((p, i) => dfs(p, s => { for(const r of s.rules || []){ const n0 = tn(r.name); exRules.push(n0);
    if(s !== p && s.type !== 'model' && !exWhy[n0]){ const en = isEnh(s) ? B.enhOf(s.name) : null; exWhy[n0] = en ? en.name : isWeaponSel(s) ? 'its wargear (' + tn(s.name) + ')' : null; if(en) enhWhy[n0] = en.name; } } }));
  // (a rule the export names is shown only if the tables name it: a datasheet's Rules line, the glossary, an army rule)
  const known = B.known || (B.known = (() => { const m = new Map(); for(const S of Object.values(B.D.datasheets)) for(const r of S.rules || []) if(!m.has(typo(r))) m.set(typo(r), r);
    for(const r of Object.keys(B.D.rules || {}).concat((B.F.armyRules || []).map(x => x.name))) if(!m.has(typo(r))) m.set(typo(r), r); return m; })());
  // (one no table names, a rule of New Recruit's GW's datasheet does not print: not shown)
  const ruleList0 = uniq(exRules).filter(r => known.has(typo(r))).map(r => known.get(typo(r)) === r || typo(known.get(typo(r))) === r ? r : known.get(typo(r))), ruleList = ruleList0;
  // (a weapon ability a mark adds, SUSTAINED HITS 1: its rule, Sustained Hits)
  const markRules = [...marks.values()].flatMap(m => Object.keys(m.from)).filter(k => /^[A-Z][A-Z -]+/.test(k) && k === k.toUpperCase()).map(k => ruleOfKw(B.D, k)).filter(Boolean);
  // (and the rule that marks it, its why: Omnispex for the Skitarii Rangers' [IGNORES COVER]. The owner's rule, "A unit's Rules line lists every
  // weapon ability of the weapons it carries" (all it carries: one a rule or its wargear gives too), so a mark's weapon ability is put on the
  // Rules line where the export does not name it (result-admech admech-1221|rangers-rules-line))
  const markWhy = {}; for(const m of marks.values()) for(const [k, v] of Object.entries(m.from)){ const r = /^[A-Z][A-Z -]+/.test(k) && k === k.toUpperCase() ? ruleOfKw(B.D, k) : null; if(r && !markWhy[r]) markWhy[r] = v; }
  // (a core ability a part's own ability gives that part's model, where the unit meets its condition: the Slaughterbound's Lord of the
  // Eightbound, "If this model is attached to a WORLD EATERS POSSESSED unit …, this model has the Deep Strike and Scouts 6" abilities")
  const kwAll = P.flatMap(p => p.kw || []), esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const givenAt = (i, r) => multi && (P[i].abilities || []).some(a => { const t = String(a.text || '').replace(/\*\*/g, ''), re = new RegExp('\\bthis model has the\\b[^.]*\\b' + esc(r) + '(?=[\\s.,*]|$)', 'i');
    if(!t.split(/(?<=\.)\s+/).some(x => re.test(x) && !/\bagainst\b/i.test(x))) return false; const m = /\battached to an? ([^.,]*?) unit\b/i.exec(t); return !m || kwAll.some(k => lc(k) === lc(m[1].split(/\s+/).pop())); });
  let rules;
  if(!multi){
    const ds = P[0].rules || [], spelt = r => ds.find(x => typo(x) === typo(r)) || r;
    const extra = uniq(ruleList.map(spelt).concat(markRules.filter(r => !ruleList.some(x => typo(x) === typo(r))).map(spelt))).filter(r => !ds.includes(r));
    rules = ds.concat(extra);
    const wrows = rows.ranged.concat(rows.melee).map(x => { const m = marks.get(x); return { name:x.row.name, kw:(m && m.set.kw) || x.row.kw || [] }; });
    // (an enhancement or upgrade of the unit whose words give the rule by name, "[Sustained Hits 1: …]": that one, as verify/tables.js
    // says for a list's own, before a weapon that has it of its own: Furious Assault on the Deathwing Knights)
    const enhNames = r => { const esc = lc(r).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), re = new RegExp('\\*\\*' + esc + '\\*\\*|\\[' + esc + '[\\]\\s-]');
      const x = (u._enh || []).find(y => re.test(lc(y.e.text || ''))); return x ? x.e.name : null; };
    const w = {}; for(const r of extra){ const en = enhWhy[r] || enhWhy[typo(r)] || enhNames(r); if(en){ w[r] = en; continue; } if(markWhy[r] && !ruleList.some(x => typo(x) === typo(r))){ w[r] = String(markWhy[r]); continue; } const hit = wrows.find(x => x.kw.some(k => lc(k).startsWith(lc(r)))); if(hit) w[r] = 'its wargear (' + hit.name + ')'; }
    // (a weapon ability of the row's weapons none of the unit's weapons has: not its rule, 12 Dec 2026. A datasheet's rules hold the
    // weapon abilities of every option of it: the Hive Tyrant's Blast is its heavy venom cannon's and Stranglethorn cannon's, not the rule
    // of one with a monstrous bonesword and lash whip and monstrous scything talons. Kept where a mark, an enhancement or one of its own
    // abilities gives it: "Each time this model makes a ranged attack … that attack has the [DEVASTATING WOUNDS] ability")
    const hasKw = (ks, r) => ks.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
    const allW = (P[0].ranged || []).concat(P[0].melee || []).flatMap(x => x.kw || []).map(k => lc(k)), carried = wrows.flatMap(x => x.kw).map(k => lc(k));
    const ownGives = r => (P[0].abilities || []).some(a => String(a.text || '').replace(/\*\*/g, '').split(/(?<=\.)\s+/).some(t => /\bthis model makes an? (?:ranged |melee )?attack\b/i.test(t) && lc(t).includes('[' + lc(r))));
    const kept = rules.filter(r => !hasKw(allW, r) || hasKw(carried, r) || w[r] || markRules.some(x => typo(x) === typo(r)) || enhWhy[r] || enhWhy[typo(r)] || enhNames(r) || ownGives(r));
    if(kept.length !== rules.length){ rules = kept; e.rules = rules; }
    if(Object.keys(w).length){ why.rules = w; e.rules = rules; }
  } else {
    // (an attached unit: its parts' rules as the export lists them, its leader's datasheet rules in GW's order)
    const order0 = P[0].rules || [], own0 = new Set(); dfs(parts[0], s => { if(s.type === 'unit' || s.type === 'model') for(const r of s.rules || []) own0.add(tn(r.name)); });
    // (and a core ability one of its parts' own abilities gives that part's model: givenAt, above)
    const givenBy = r => P.some((p, i) => givenAt(i, r));
    const gwHas = r => P.some(p => (p.rules || []).some(x => typo(x) === typo(r))) || markRules.some(x => typo(x) === typo(r)) || exWhy[r] || givenBy(r);
    // (and each part's own CORE ABILITIES the export does not name, Azrael's Leader: in GW's order with the rest)
    const ruleList = uniq(ruleList0.filter(gwHas).concat(markRules.filter(r => !ruleList0.some(x => typo(x) === typo(r))), P.every(p => p.loadout) ? P.flatMap(p => p.rules || []).filter(r => (B.D.rules || {})[r] !== undefined && !ruleList0.some(x => typo(x) === typo(r))) : []));
    const page = r => own0.has(r) && order0.some(x => typo(x) === r);
    // (GW's order, as verify/gw-order.js gives it from the pages, where every part is a catalogue row read from GW's pages (loadout): each
    // part's CORE ABILITIES in turn, then the ARMY RULES, then the rules no page of theirs names, as the export has them)
    if(P.every(p => p.loadout)){ const army = new Set(((B.F.armyRules) || []).map(r => lc(r.name))), at = r => { for(let i = 0; i < P.length; i++){ const j = (P[i].rules || []).findIndex(x => typo(x) === typo(r)); if(j >= 0) return i * 1000 + j; } return -1; };
      const wk = P.flatMap(p => (p.ranged || []).concat(p.melee || []).flatMap(w => w.kw || [])).map(k => lc(k)), isW = r => wk.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
      const grp = r => isW(r) ? 2 : at(r) >= 0 && !army.has(lc(r)) ? 0 : army.has(lc(r)) ? 1 : 2;
      rules = ruleList.map((r, k) => [r, k]).sort((a, b) => grp(a[0]) - grp(b[0]) || (grp(a[0]) === 0 ? at(a[0]) - at(b[0]) : a[1] - b[1])).map(x => x[0]); }
    else rules = ruleList.filter(page).sort((a, b) => order0.findIndex(x => typo(x) === a) - order0.findIndex(x => typo(x) === b)).concat(ruleList.filter(r => !page(r)));
    rules = rules.map(r => order0.find(x => typo(x) === r) || r);
    // (a part's rule the export does not name: after it; a weapon ability of the parts' weapons (each row names every weapon ability of
    // its weapons, the owner's decision of 19 Dec 2026) right after the line's last weapon ability, as verify/tables.js weaponRules adds it
    // to the list's unit before GW's order: before a rule GW's 9 Dec 2026 changes add, Strategic Commander, which stays last)
    { const wk0 = P.flatMap(p => (p.ranged || []).concat(p.melee || []).flatMap(w => w.kw || [])).map(k => lc(k)), isW0 = r => wk0.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
      for(const p of P) for(const r of p.rules || []) if(!rules.some(x => typo(x) === typo(r))){
        let at = -1; if(isW0(r)) for(let i = rules.length - 1; i >= 0; i--) if(isW0(rules[i])){ at = i + 1; break; }
        if(at >= 0) rules.splice(at, 0, r); else rules.push(r); } }
    // (IRONBUILT's export lists no rules, so the line is its parts' rows' alone: in GW's order, as verify/gw-order.js gives it, each part's
    // CORE ABILITIES in turn, then the ARMY RULES, then the weapons' abilities: Old One Eye's Feel No Pain 5+ and Leader, the Carnifexes'
    // Deadly Demise 1, Synapse)
    if(B.ironbuilt && !P.every(p => p.loadout)){ const army = new Set(((B.F.armyRules) || []).map(r => lc(r.name))), at = r => { for(let i = 0; i < P.length; i++){ const j = (P[i].rules || []).findIndex(x => typo(x) === typo(r)); if(j >= 0) return i * 1000 + j; } return -1; };
      const wk = P.flatMap(p => (p.ranged || []).concat(p.melee || []).flatMap(w => w.kw || [])).map(k => lc(k)), isW = r => wk.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
      const grp = r => isW(r) ? 2 : at(r) >= 0 && !army.has(lc(r)) ? 0 : army.has(lc(r)) ? 1 : 2;
      rules = rules.map((r, k) => [r, k]).sort((a, b) => grp(a[0]) - grp(b[0]) || (grp(a[0]) === 0 ? at(a[0]) - at(b[0]) : a[1] - b[1])).map(x => x[0]); }
    // (where every part is a catalogue row read from GW's pages: a weapon ability is a rule of the unit only if a weapon its models carry
    // has it (or a mark, an enhancement or its wargear gives it). A datasheet's rules list has the weapon abilities of its default loadout,
    // GW's CORE ABILITIES are not weapon abilities: Twin-linked of the Terminator Assault Squad's twin lightning claws is not the rule of a
    // squad that took thunder hammers and storm shields)
    // (and on every other unit too, 12 Dec 2026: a row's rules hold the weapon abilities of every option of it, so the Hive Tyrant with
    // Tyrant Guard and no ranged weapon has no Blast, and Old One Eye's Carnifexes no Extra Attacks)
    {
      const kwOf = ws => ws.flatMap(w => w.kw || []).map(k => lc(k)), hasKw = (ks, r) => ks.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
      const allW = kwOf(P.flatMap(p => (p.ranged || []).concat(p.melee || []))), carried = kwOf(rows.ranged.concat(rows.melee).map(x => { const m = marks.get(x); return { kw:(m && m.set.kw) || x.row.kw || [] }; }));
      rules = rules.filter(r => !hasKw(allW, r) || hasKw(carried, r) || markRules.some(x => typo(x) === typo(r)) || exWhy[r] || givenBy(r));
    }
    if(JSON.stringify(rules) !== JSON.stringify(P[0].rules || null) || catFilled(B, keys[0], 'rules')) e.rules = rules;
  }
  // (an IRONBUILT export: an army rule of the faction spelt otherwise but for apostrophe or case, a kept row's "Martial Ka'tah" from New
  // Recruit's export: GW's spelling, the army rule's, "Martial Ka’tah", so the list has one popup of it; ability names follow GW, 12 Dec
  // 2026. Not a New Recruit export's: the 11 Dec fixture's lists stay as they were built)
  if(B.ironbuilt){ const armyName = r => ((B.F.armyRules) || []).map(x => x.name).find(n => n !== r && lc(typo(n)) === lc(typo(r)));
    const line = e.rules !== undefined ? e.rules : P[0].rules;
    if(Array.isArray(line) && line.some(armyName)) e.rules = line.map(r => armyName(r) || r); }
  // (a unit a detachment rule selects, as New Recruit marks it, Houndpack Lance's "those units have the CHARACTER keyword and the Strategic
  // Commander army rule": the army rule on its Rules line, the keyword below, each with the rule's name)
  const selC = parts.map((p, i) => selectedChar(B, P[i], p)).find(Boolean) || null;
  if(selC && selC.gives){ const line = (e.rules !== undefined ? e.rules : P[0].rules || []).slice();
    if(!line.some(r => lc(r) === lc(selC.gives))){ line.push(selC.gives); e.rules = line; why.rules = Object.assign(why.rules || {}, { [selC.gives]:selC.rule }); } }
  // keywords: the datasheets' (an attached unit's: the leader's, then what its other parts add, its Faction keywords last), the Warlord,
  const isFac = k => /^Faction: /.test(k);
  // (an enhancement's Faction keyword in the place of its bearer's, as its words say: Disciple of Khorne's "it has the BLOOD LEGIONS
  // Faction keyword instead of the WORLD EATERS Faction keyword")
  const facSwap = [];
  for(const x of u._enh || []){ const m = /it has the \*\*([A-Z][A-Z’' -]+)\*\* Faction keyword instead of the \*\*([A-Z][A-Z’' -]+)\*\* Faction keyword/.exec(String(x.e.text || ''));
    if(m){ const tc = t => 'Faction: ' + t.toLowerCase().replace(/(^|\s)([a-z])/g, (z, a, c) => a + c.toUpperCase()); facSwap.push({ i:x.i, to:tc(m[1]), from:tc(m[2]), by:x.e.name, text:String(x.e.text).replace(/^[^.]*\bonly\.\s*/, '').replace(/\*\*/g, '') }); } }
  const Pkw = P.map((p, i) => { let k = (p.kw || []).slice(); for(const f of facSwap.filter(y => y.i === i)) k = k.filter(z => z !== f.from).concat(f.to); return k; });
  let kw = Pkw[0].slice(), added = [];
  if(multi){
    const base = kw.filter(k => !isFac(k)), fac = kw.filter(isFac), own = new Set(kw);
    for(const p of Pkw.slice(1)) for(const k of p) if(!base.includes(k) && !fac.includes(k)){ if(isFac(k)) fac.push(k); else base.push(k); if(!own.has(k) && (!isFac(k) || facSwap.length)) added.push(k); }
    // (an enhancement's Faction keyword last, after those of the unit)
    const sw = facSwap.map(f => f.to); fac.sort((a, b) => (sw.includes(a) ? 1 : 0) - (sw.includes(b) ? 1 : 0));
    kw = base.concat(fac);
  } else if(facSwap.length) kw = Pkw[0];
  const kwWhy = {};
  // (a keyword an enhancement or upgrade gives its unit or model, as its words say: "This unit has **DAEMON**." (Murder-Forged Entity),
  // "This model has:\n- **MOBILE**.\n- +1 to …" (Gateways to Glory): the keyword on the unit, before its Faction keywords, and a note
  // naming the enhancement, so stratagems' and rules' keywords see it)
  const enhKw = [];
  for(const x of u._enh || []) for(const { k, text } of enhKeywords(x.e)){
    if(kw.some(z => lc(z) === lc(k))) continue;
    const at = kw.findIndex(isFac); kw.splice(at < 0 ? kw.length : at, 0, k); kwWhy[k] = x.e.name + ': ' + k;
    enhKw.push(k + ' comes from ' + x.e.name + ' (“' + text + '”)'); }
  // (a keyword an army rule of the faction gives units by their keywords, GW's words, GRANTS' rows as verify/derive.js writes them one per
  // bullet: The Deathwing's "The following friendly ADEPTUS ASTARTES units have DEATHWING: TERMINATOR units." for a Deathwatch Terminator
  // Squad, whose datasheet does not print DEATHWING; The Ravenwing's "VEHICLE FLY units" for a Corvus Blackstar: the keyword on the unit,
  // after its Faction keywords, with a note quoting the rule, as an enhancement's keyword has. Army rules only: a detachment's keywords
  // are its own rows' (ruleAbilities' kw, for the abilities they give))
  { const pre = B.F.name + ' army rule · ', kw0 = kw.slice();
    for(const x of (B.RA.kw || []).filter(y => String(y.rule || '').startsWith(pre))){
      const k = titleCase(x.kw); if(kw.some(z => lc(z) === lc(k)) || !meetsTo(x.to, kw0)) continue;
      const rn = x.rule.slice(pre.length), text = String(x.text || '').replace(/\*\*/g, '');
      // (after the Faction keywords, with the reason the rule's name, as verify/tables.js derives why.kw and verify/gw-order.js orders a
      // rule's keyword and writes its kwNote for a list of data.js)
      kw.push(k); kwWhy[k] = rn; enhKw.push(k + ' comes from ' + rn + ' (“' + text + '”)'); } }
  // (an Allegiance ability names its gods in bold, "If this model has the **KHORNE** keyword": the one the export's unit has, New Recruit's
  parts.forEach((p, i) => { const ab = (P[i].abilities || []).find(a => /Allegiance$/.test(a.name)); if(!ab) return;
    // (or, as the Heretic Astartes Daemon Prince's, a line "**Khorne:** …" under "you must select one of the keywords below", allegianceOf)
    const gods = uniq((ab.text.match(/\*\*[A-Z][A-Z ]+\*\*(?= keyword| –)/g) || []).map(m => m.replace(/\*\*/g, '')).concat(((allegianceOf(P[i]) || {}).gods || []).map(g => g.toUpperCase())));
    const has = []; dfs(p, s => { for(const c of s.categories || []) has.push(lc(c.name)); if(s !== p && /Allegiance/.test(s.group || '')) has.push(lc(s.name)); });
    for(const g of gods){ const k = (P[i].kw || []).concat(kw).find(x => lc(x) === lc(g)) ? null : g.charAt(0) + g.slice(1).toLowerCase(); if(k && has.includes(lc(k)) && !kw.includes(k)){ kw.push(k); kwWhy[k] = ab.name + ': ' + k; } } });
  // (the keyword a datasheet's Allegiance has its model select, the one the export notes (allegianceSels), where the reader above left it
  // out: on the unit, before its Faction keywords, named by the ability, as an Allegiance keyword is)
  parts.forEach((p, i) => { const S0 = B.S[keys[i]]; for(const g of allegianceSels(S0, p)){ if(kw.some(z => lc(z) === lc(g))) continue;
    const at = kw.findIndex(isFac); kw.splice(at < 0 ? kw.length : at, 0, g); kwWhy[g] = allegianceOf(S0).ab.name + ': ' + g; } });
  // (a Mark of Chaos the export notes, Pactbound Zealots' Marks of Chaos: the keyword on the unit, before its Faction keywords, and a note
  // quoting the rule, as an enhancement's keyword has)
  { const MR = markRule(B.dets); parts.forEach(p => { for(const m of markSels(MR, p)){ if(kw.some(z => lc(z) === lc(m))) continue;
      const at = kw.findIndex(isFac); kw.splice(at < 0 ? kw.length : at, 0, m); kwWhy[m] = MR.rule + ': ' + m; enhKw.push(m + ' comes from ' + MR.rule + ' (“' + MR.text + '”)'); } }); }
  if(selC && !kw.some(z => lc(z) === 'character')){ const at = kw.findIndex(isFac); kw.splice(at < 0 ? kw.length : at, 0, 'Character'); kwWhy.Character = selC.rule; enhKw.push('Character comes from ' + selC.rule + ' (“' + selC.text + '”)'); }
  if(u.warlord){ kw.push('Warlord'); kwWhy.Warlord = 'Warlord'; }
  if(multi){ if(JSON.stringify(kw) !== JSON.stringify(P[0].kw || null) || catFilled(B, keys[0], 'kw')) e.kw = kw; if(Object.keys(kwWhy).length) why.kw = kwWhy; }
  else if(Object.keys(kwWhy).length){ e.kw = kw; why.kw = kwWhy; }
  // (the reason of the note, as verify/tables.js derives it from the note: the name it comes from)
  const noteWhy = t => { const m = / comes? from (?:the )?(.+?)(?:\.$| \(|;)/.exec(t); return m ? m[1] : 'the list'; };
  if(!multi && enhKw.length){ e.kwNote = enhKw.join('; ') + '.'; why.kwNote = noteWhy(e.kwNote); }
  if(multi){
    const ko = {}; P.forEach(p => Object.assign(ko, p.kwOnly || {}));
    const extra = added.filter(k => !(k in ko)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
    const body = P[P.length - 1].name;
    const swNote = facSwap.map(f => f.to + ' comes from ' + f.by + ' on the ' + P[f.i].name + ' (“' + f.text + '”)');
    if(extra.length){ e.kwNote = extra.join(', ') + (extra.length > 1 ? ' come' : ' comes') + ' from the ' + (parts.length > 2 ? 'combined unit' : (u.support ? 'supported ' : 'led ') + body) + swNote.concat(enhKw).map(x => '; ' + x).join('') + '.'; why.kwNote = (u.support ? 'supports ' : 'leads ') + body + (u.also && u.also.length ? ' (with ' + u.also.map(x => x.name).join(', ') + ')' : ''); }
    else if(enhKw.length){ e.kwNote = enhKw.join('; ') + '.'; why.kwNote = noteWhy(e.kwNote); }
    if(Object.keys(ko).length && JSON.stringify(ko) !== JSON.stringify(P[0].kwOnly || null)) e.kwOnly = ko;
    // rules only some of its models have: a datasheet ability (not a weapon's, nor an army rule, nor Leader / Support) one part has
    const armyRules = new Set(((B.F.armyRules) || []).map(r => lc(r.name)));
    const wkw = i => (P[i].ranged || []).concat(P[i].melee || []).flatMap(r => r.kw || []).map(k => k.toUpperCase());
    const pr = {};
    for(const r of uniq(P.flatMap(p => p.rules || []).concat(rules.filter(x => P.some((p, i) => givenAt(i, x)))))){
      if(/^(Leader|Support)$/.test(r) || armyRules.has(lc(r))) continue;
      const has = P.map((p, i) => ((p.rules || []).includes(r) || givenAt(i, r)) && !wkw(i).some(k => k.startsWith(r.toUpperCase())));
      if(has.some(Boolean) && !has.every(Boolean) && !P.some((p, i) => !has[i] && (p.rules || []).some(x => typo(x) === typo(r)))) pr[r] = P.filter((p, i) => has[i]).map(p => p.name).join(' and ');
    }
    // (a core ability an enhancement gives its bearer, "The bearer has the Deep Strike ability": that part's alone)
    for(const x of u._enh || []){ const m = /The bearer has the (?:\*\*)?([A-Z][A-Za-z -]+?)(?:\*\*)? ability/.exec(String(x.e.text || '')); if(!m || pr[m[1]]) continue;
      if(!P.some(p => (p.rules || []).some(r => typo(r) === typo(m[1]))) && rules.some(r => typo(r) === typo(m[1]))) pr[m[1]] = P[x.i].name; }
    if(Object.keys(pr).length) e.partialRules = pr;
    why.ptsNote = 'the points of its parts as the list has them (' + P.map(p => p.name).join(' + ') + ')';
    if(catFilled(B, keys[0], 'role')) e.role = P[0].role;
  }
  if(Object.keys(why).length) e.why = why;
}

// a reference sheet's reason: the ability of a unit of the list whose words add a unit of its keywords ("you can add one new SPORE MINES
function refOf(B, u, units){
  const P = B.S[u._keys[0]], kws = (P.kw || []).filter(k => !/^Faction: /.test(k)).map(k => k.toUpperCase());
  const phrases = kws.concat(kws.flatMap(a => kws.filter(b => b !== a).map(b => a + ' ' + b)));
  const plain = t => String(t).replace(/\*\*/g, '').replace(/\^\^/g, '');
  for(const x of units){ if(x === u || x.ref) continue;
    for(const k of x._keys) for(const a of B.S[k].abilities || []){
      const sent = plain(a.text).split(/(?<=\.)\s+/).find(t => phrases.some(ph => t.includes('add one new ' + ph + ' unit')));
      if(sent){ u.e.ref = { by:x, rule:a.name, quote:sent }; return; }
    } }
}
// the datasheets a unit's own words send the player to, with no entry in the export: "use the BLUE HORRORS datasheet for this unit" (a
function sheetRefs(B, units){
  const out = [], plain = t => String(t).replace(/\*\*/g, '').replace(/\^\^/g, '');
  const facDs = Object.keys(B.S).filter(k => B.S[k].faction === B.F_key);
  const byName = n => facDs.filter(k => lc(B.S[k].name) === lc(n));
  const byModel = n => facDs.filter(k => (B.S[k].stats || []).length === 1 && lc(B.S[k].stats[0].name) === lc(n));
  const have = k => units.concat(out).some(x => x._keys.includes(k));
  const sheet = (k, by, rule, quote, of) => {
    const S = B.S[k], gear = (S.ranged || []).concat(S.melee || []).filter(r => !r.carrier).map(r => r.group || r.name);
    const e = { ds:k, name0:S.name, role:'Reference', pts:0, ref:Object.assign({ by, rule, quote }, of ? { of } : {}), models:['1× ' + S.stats[0].name], gear:[uniq(gear)], why:{ role:{ Reference:'a reference sheet (ref)' } } };
    out.push({ e, ref:true, role:'Reference', _keys:[k], _at:1e6 + out.length });
  };
  for(const u of units.slice()) if(!u.ref) for(const k of u._keys) for(const a of B.S[k].abilities || []){
    for(const t of plain(a.text).split(/(?<=\.)\s+/)){
      const m = /use the (.+?) datasheet for this unit/.exec(t), hit = m ? byName(m[1]) : [];
      if(hit.length === 1 && !have(hit[0])) sheet(hit[0], u, a.name, t, null);
    }
  }
  for(const u of units.slice()) if(!u.ref) for(const k of u._keys) for(const a of B.S[k].abilities || []){
    for(const t of plain(a.text).split(/(?<=\.)\s+/)) for(const m of t.matchAll(/if it was an? ([A-Z][A-Z ]+?), add one ([A-Z][A-Z ]+?) model to this unit/g)){
      const hit = byModel(m[2]), from = out.find(x => lc(B.S[x._keys[0]].stats[0].name) === lc(m[1]));
      if(hit.length === 1 && from && !have(hit[0])) sheet(hit[0], u, a.name, t, B.S[from._keys[0]].name);
    }
  }
  return out;
}
// (how data.js writes an attached unit's entry, verify/tables.js: a fact of its leader's datasheet row the faction catalogue filled, because
function catFilled(B, key, f){
  const S = B.S[key]; if(!S || !S.points || S[f] === undefined) return false;
  return !(B.D.armies || []).some(a => !a.imported && a.faction === S.faction && a.units.some(x => x.name === S.name && !x.leads && !x.ref));
}
// the abilities the rules a list has in force give its units by keyword, each its own row, marked with the rule that gives it (the
// owner's rule, 4 Nov 2026: derived from GW's rule text and the unit's keywords wherever that rule is in force, never from what an export
// prints): an army rule of the faction or a rule of one of the list's detachments that gives units of these keywords "the following
// ability" (or abilities), with no condition (GRANTS, type ability: Higher Imperatives' Protean Purpose to NORN EMISSARY/NORN ASSIMILATOR
// units, Daughters of the Abyss' Psychic Null (Aura) to ANATHEMA PSYKANA units, Mission Tactics' Furor, Malleus and Purgatus Tactics to
// KILL TEAM units). Its words are GW's in the rule itself: the words RULE_OPTIONS reads for the option of that name, found in the rule's
// text right after the ability's bold name, exactly once (apostrophes aside; the rule's own characters are quoted). One that cannot be
// found so is an error, never a guess. A core ability a rule gives the same way ("IMPERIAL KNIGHTS models from your army have the
// **Feel No Pain 6+** ability", Knights of Legend; Heralds of the Throne's Fights First; Mindhunger's Deep Strike) prints no words of its
// own: its row has GW's name for it and the core rule's words, the ones its popup shows (the app's ruleFor: the faction's aliases, then
// RULE_ALIASES, then RULES; core: WH_DATA), and a name no core rule has is an error too. verify/tables.js, verify/from-json.js and
// verify/catalog.js read them with this same function.
//   { rows:[{ name, rule (GRANTS' key), to, row:{ name, tag, ph, turn, turns, text } }], errors:[{ to, error }] }
// tag: the rule's name, then the limit GW prints before the words ("(Once per battle, per unit) …"), then Aura where GW's name says
// "(Aura)", as an enhancement's tag names it: "Higher Imperatives · Once per battle, per unit", "Daughters of the Abyss · Aura"
const RULE_AB = /\bthe following abilit(?:y|ies)\b/i;
// (who: by keyword, GRANTS' to; or "each unit from your army with this ability", the units whose Rules line names the rule: Harbingers of
// Dread's Deathly Terror)
const WITH_RULE = 'units from your army with this ability';
// (a grant whose only condition is the Army Faction, "If your Army Faction is CHAOS KNIGHTS": a fact of the list, met by the list's faction)
const armyFactionMet = (w, F) => { const m = /^If your Army Faction is ([A-Z][A-Z’' -]*[A-Z])$/.exec(String(w || '')); return m ? lc(m[1]) === lc(F.name) : null; };
// (GW's name of a heading GW prints in capitals, MURDERER’S COWL: in the case of the other abilities' names, Murderer’s Cowl)
const titleCase = s => String(s).toLowerCase().split(' ').map((w, i) => i && /^(of|the|and|a|an|in|to)$/.test(w) ? w : w.replace(/^./, c => c.toUpperCase())).join(' ');
function ruleAbilities(grants, options, F, dets, core){
  const out = { rows:[], errors:[], kw:[] }; if(!F) return out;
  const inForce = new Map();
  for(const r of F.armyRules || []) inForce.set(F.name + ' army rule · ' + r.name, r);
  for(const d of dets || []) if(d) for(const r of [d.rule].concat(d.moreRules || []).filter(Boolean)) inForce.set(F.name + ' · ' + d.name + ' rule · ' + r.name, r);
  const ap = s => String(s).replace(/[’‘]/g, "'"), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), same = (x, y) => lc(ap(x)) === lc(ap(y));
  const met = g => g.while == null || armyFactionMet(g.while, F) === true;
  // the keywords the rules in force give units by keyword ("LEGIONES DAEMONICA units from your army gain the SHADOW LEGION keyword"):
  // a unit has them for the abilities given by keyword (ruleAbilitiesOf)
  for(const g of grants || []) if(g.type === 'keyword or weapon ability' && !g.option && met(g) && g.to && typeof g.to === 'object' && inForce.has(g.rule) && /^[A-Z’' -]+$/.test(g.grants)) out.kw.push({ kw:g.grants, to:g.to, rule:g.rule, text:g.text });
  for(const g of grants || []){
    if(g.type !== 'ability' || g.option || !met(g) || !g.to || !(typeof g.to === 'object' || g.to === WITH_RULE) || !inForce.has(g.rule)) continue;
    const r = inForce.get(g.rule), to = g.to === WITH_RULE ? { rule:r.name } : g.to;
    const no = why => out.errors.push({ to, error:'the ability ' + g.grants + ' that ' + r.name + ' gives ' + kwWords(to) + ' units: ' + why + ' (never guessed): not built' });
    if(to.unread){ no('the keywords "' + to.unread + '" its words name are not read'); continue; }
    // (its words in the rule: the option of its name, "(Aura)" aside; else a core ability)
    const opts = (options || []).filter(o => o.rule === g.rule && (same(o.option, g.grants) || same(o.option, g.grants.replace(/\s*\(Aura\)$/, ''))));
    if(!opts.length && !RULE_AB.test(g.text || '')){
      // (a core ability: GW's name for it, the core rule's words, as its popup shows them; no phases of its own)
      const t = coreText(core, F, g.grants);
      if(!t){ no('no core rule of that name (RULES, RULE_ALIASES)'); continue; }
      out.rows.push({ name:g.grants, rule:g.rule, to, core:true, row:sorted({ name:g.grants, tag:r.name, text:t }, ORDER.abilities) });
      continue;
    }
    if(opts.length !== 1){ no(opts.length ? 'more than one set of words for it in the rule' : 'its words are not read from the rule (RULE_OPTIONS has no option of that name)'); continue; }
    const o = opts[0], w = ap(o.text);
    let text = null, name = g.grants, why = 'its words are not in the rule’s text after its name';
    if(/^table row/.test(o.found || '')){
      // a row of the rule's table: its name (" · N/A" aside) and its words, exactly once
      const hit = (r.table || []).filter(x => (same(String(x[0]).split(' · ')[0], g.grants) || same(String(x[0]).split(' · ')[0].replace(/\s*\(Aura\)$/, ''), g.grants)) && ap(x[1]) === w);
      if(hit.length === 1){ text = hit[0][1]; name = String(hit[0][0]).split(' · ')[0]; } else if(hit.length) why = 'its row is in the rule’s table more than once';
    } else {
      const t = r.text, T = ap(t);
      // after its bold name ("**Protean Purpose:** …", "**Furor Tactics**" and its line), or under its heading in capitals ("MURDERER’S
      // COWL" and its lines, up to the next heading of the rule: Disciples of Be’lakor's bullets)
      const bold = new RegExp('\\*\\*' + esc(ap(o.option)) + '(?::\\*\\*|\\*\\*:?)\\s*$', 'i'), caps = new RegExp('(?:^|\\n)' + esc(ap(o.option)) + '\\n$');
      const at = []; for(let i = T.indexOf(w); i >= 0 && w; i = T.indexOf(w, i + 1)) if(bold.test(T.slice(0, i)) || caps.test(T.slice(0, i))) at.push(i);
      if(at.length === 1){
        let end = at[0] + w.length;
        if(caps.test(T.slice(0, at[0]))){
          const heads = (options || []).filter(x => x.rule === g.rule && x !== o).map(x => ap(x.option));
          const lines = T.slice(end).split('\n'); let k = 1;
          while(k < lines.length && !heads.includes(lines[k])) k++;
          end += lines.slice(0, k).join('\n').length;
          const line = T.slice(0, at[0]).split('\n').slice(-2)[0];
          if(/^[A-Z’' -]+$/.test(line)) name = titleCase(t.slice(at[0] - line.length - 1, at[0] - 1));
        }
        text = t.slice(at[0], end);
      } else if(at.length) why = 'its words are in the rule more than once';
    }
    if(text == null){ no(why); continue; }
    const lim = /^\(([^()]+)\)\s/.exec(text);
    const row = { name, tag:[r.name, lim ? lim[1] : '', /\(Aura\)$/.test(name) ? 'Aura' : ''].filter(Boolean).join(' · ') };
    const ph = o.phases || {}; if(ph.ph && ph.ph.length){ row.ph = ph.ph; row.turn = ph.turn; if(ph.turns) row.turns = ph.turns; }
    row.text = text;
    out.rows.push({ name, rule:g.rule, to, row:sorted(row, ORDER.abilities) });
  }
  return out;
}
const kwWords = to => to.rule ? 'its' : to.unread ? to.unread : [to.all && to.all.join(' '), to.any && to.any.join('/')].filter(Boolean).join(' ').replace(/^Faction: /, '').toUpperCase() + (to.none && to.none.length ? ' (excluding ' + to.none.join('/').toUpperCase() + ')' : '');
// (rules: the part's Rules line, for "units with this ability", to.rule)
const meetsTo = (to, kw, rules) => { const has = k => (kw || []).some(x => lc(x) === lc(k));
  if(to.unread) return false;
  if(to.rule && !(rules || []).some(r => lc(r) === lc(to.rule))) return false;
  return (to.all || []).every(has) && (!to.any || to.any.some(has)) && !(to.none || []).some(has); };
// the rule in force that gives a list's row (one of ruleAbilities' rows): its tag names the rule first and its words are in the rule's
// text (apostrophes aside). Such a row's words are the rule's: verify/derive.js and verify/effects-migrate.js read them as the rule's
// (its options, grants and boxes), never as a source of their own, so nothing is counted twice
// (or a core ability the rule names: the core rule's words, coreText, and the rule's text naming the ability)
function ruleOfRow(F, dets, ab, core){
  if(!F || !ab || !ab.tag || typeof ab.text !== 'string') return null;
  const n = String(ab.tag).split(' · ')[0], ap = s => String(s).replace(/[’‘]/g, "'"), bare = s => ap(s).replace(/\*\*/g, '').toLowerCase();
  const rs = (F.armyRules || []).concat(...(dets || []).filter(Boolean).map(d => [d.rule].concat(d.moreRules || []).filter(Boolean)));
  return rs.find(r => r.name === n && (ap(ruleText(r)).includes(ap(ab.text)) || (core && coreText(core, F, ab.name) === ab.text && bare(ruleText(r)).includes(bare(ab.name))))) || null;
}
// the words of a core ability by the name a rule gives it ("Feel No Pain 6+"), as the app's rule popup finds them (ruleFor): the faction's
// aliases, then RULE_ALIASES, then RULES; null where no core rule has that name (an army or detachment rule of that name is not one)
function coreText(core, F, name){
  if(!core || !core.rules) return null;
  let clean = String(name).replace(/^\[|\]$/g, '').replace(/\*$/, '').trim();
  for(const [re, key] of F.aliases || []) if(re.test(clean)){ clean = key; break; }
  if((F.armyRules || []).some(r => r.name.toLowerCase() === clean.toLowerCase() && !r.coreTwin)) return null;
  for(const [re, key] of core.ruleAliases || []) if(re.test(clean)) return core.rules[key] || null;
  return core.rules[clean] || null;
}
// a unit part's keywords with those the rules in force give it (RA.kw: Shadow Legion's SHADOW LEGION)
const keywordsOf = (RA, kw) => { let k = (kw || []).slice(); for(let i = 0; i < 2; i++) for(const x of RA.kw || []) if(!k.some(y => lc(y) === lc(x.kw)) && meetsTo(x.to, k)) k.push(x.kw); return k; };
// a unit part's rows of them: those whose keywords (and Rules line) it has and its datasheet does not already have
// the keywords an enhancement or upgrade gives its unit or model, as its words say (after its "… only." restriction): "This unit has
// **DAEMON**." (Murder-Forged Entity), "This model has:\n- **MOBILE**.\n- +1 to …" (Gateways to Glory): [{ k (as DATASHEETS spells
// keywords), text (its words, plain) }]
const enhKeywords = e => { const t = String((e || {}).text || '').replace(/^[^.]*\bonly\.\s*/, ''), ks = [];
  for(const m of t.matchAll(/\bThis (?:unit|model) has \*\*([A-Z][A-Z’' -]+)\*\*\./g)) ks.push(m[1]);
  const bl = /\bThis (?:unit|model) has:\s*\n((?:- .*(?:\n|$))+)/.exec(t);
  if(bl) for(const l of bl[1].split('\n')){ const m = /^- \*\*([A-Z][A-Z’' -]+)\*\*\.?$/.exec(l.trim()); if(m) ks.push(m[1]); }
  return ks.map(k0 => ({ k:k0.toLowerCase().replace(/(^|[\s-])([a-z])/g, (z, a, c) => a + c.toUpperCase()), text:t.replace(/\*\*/g, '').replace(/\s*\n\s*/g, ' ') })); };
const ruleAbilitiesOf = (RA, kw, own, rules) => { const k = keywordsOf(RA, kw); return RA.rows.filter(x => meetsTo(x.to, k, rules) && !(own || []).some(a => a.name === x.name)); };
// the errors of the rules in force that reach a unit part (its words not found: the list is refused)
const ruleAbilityErrorsOf = (RA, kw, rules) => { const k = keywordsOf(RA, kw); return RA.errors.filter(e => e.to.unread || meetsTo(e.to, k, rules)); };
// the rule a weapon keyword is ("SUSTAINED HITS 1": Sustained Hits), as the glossary names it
function ruleOfKw(D, k){
  const names = Object.keys(D.rules || {}), u = k.toUpperCase();
  const hit = names.filter(n => u === n.toUpperCase() || u.startsWith(n.toUpperCase() + ' ') || u.startsWith(n.toUpperCase() + '-')).sort((a, b) => b.length - a.length);
  return hit[0] || null;
}

// ---------------------------------------------------------------- "+" marks: what a rule of the list does to a unit's values
// The export's profiles carry the values New Recruit shows, the list's rules applied: a value (or a weapon keyword) other than the
const cellV = v => { const t = nn(v); return (t === '' || t === '-' || t === '–' || t === 'N/A' || t === 'undefined') ? '–' : t; };
const STAT = { M:'M', T:'T', SV:'Sv', W:'W', LD:'Ld', OC:'OC', INSV:'InSv' };
function splitList(s){ const out = []; let d = 0, cur = ''; for(const ch of String(s || '')){ if(ch === '(') d++; if(ch === ')') d--; if(ch === ',' && !d){ out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(nn).filter(x => x && x !== 'undefined'); }
const splitKw = s => splitList(s).map(x => x.replace(/^[^:]+/, y => y.toUpperCase()));
// (a weapon ability as GW prints it: capitals, "non-" in lower case, "SUSTAINED HITS 1: non-MONSTER/VEHICLE", "ANTI-non-MONSTER/VEHICLE 2+")
const kwUp = k => String(k).toUpperCase().replace(/\bNON-/g, 'non-');
const ckHash = s => { let h = 0x811c9dc5; for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const ruleText = r => r.text + (r.table ? '\n' + r.table.map(t => t.join(': ')).join('\n') : '');
const FXF = { s:'S', a:'A', d:'D', ap:'AP' };
function marksOf(B, army, u, parts, P, rows, abil){
  // (the boxes as the app counts them, the two-reader rule: a box data.js AGREE does not confirm names no value, effects.js agreed)
  const E = root.WH_EFFECTS, out = new Map(), boxes = E && E.agreed ? E.agreed(B.D.boxes || {}, B.D.agree) : {}, idx = ((B.D.buildIndex || {}).marks) || {};
  // the rules that reach the unit, with their boxes
  const src = [];
  const raw = B.D.boxes || {};
  for(const x of abil){ const a = x.enh || x.row || x.granted.row, k = 'a|' + ckHash(a.name + '\n' + a.text); src.push({ key:k, name:a.name, part:x.enh && x.enh.upgrade ? undefined : x.part, box:boxes[k], raw:raw[k], text:a.text, own:true }); }
  for(const d of B.dets) for(const r of [d.rule].concat(d.moreRules || [])) if(r){ const k = 'r|' + ckHash(r.name + '\n' + ruleText(r)); src.push({ key:k, name:r.name, box:boxes[k], raw:raw[k], text:ruleText(r) }); }
  for(const r of B.F.armyRules || []){ const k = 'r|' + ckHash(r.name + '\n' + ruleText(r)); src.push({ key:k, name:r.name, box:boxes[k], raw:raw[k], text:ruleText(r) }); }
  const fxKw = (id, p) => { const f = E && E.FX[id]; if(!f) return null; const l = f.label(p); return /^\[.*\]$/.test(l) ? kwUp(l.slice(1, -1)) : null; };
  // a box at work on the row: no condition but what the list itself settles (its keywords, an attached leader), its weapon, its model
  const kwOf = i => (P[i].kw || []).concat(parts.length > 1 ? P.flatMap(p => p.kw || []) : []).concat(kidsKw);
  const kidsKw = []; parts.forEach(p => { const d = s => { if(/Allegiance/.test(s.group || '')) kidsKw.push(nn(s.name)); kids(s).forEach(d); }; d(p); kidsKw.push(...markSels(markRule(B.dets), p)); kidsKw.push(...allegianceSels(P[parts.indexOf(p)], p)); });
  // (the characteristic modifier of the god a datasheet's Allegiance has its model select, the one the export notes (allegianceSels), its
  // "**Khorne:**" line as its words say (allegianceMod: the Heretic Astartes Daemon Prince's "Khorne: Add 2 to the Strength characteristic
  // of this model's hellforged weapons."): a source of that part's rows, named by the ability, as the Chaos Daemons prince's boxes are. The
  // export's value that is GW's with it is marked "from Daemonic Allegiance"; one with GW's value is refused below, never shown without it;
  // a line of another shape, refused)
  const algMods = [];
  parts.forEach((p, i) => { const AL = allegianceOf(P[i]); if(!AL) return; const gods = allegianceSels(P[i], p); if(gods.length !== 1) return;
    const md = allegianceMod(AL, gods[0], P[i]); if(!md) return;
    if(md.bad){ B.err(where(parts) + ': ' + AL.ab.name + ' “' + md.line + '”: the app cannot read what it changes: not imported'); return; }
    const s0 = { key:'alleg|' + i, name:AL.ab.name, part:i, onlyPart:i, box:md.box, raw:md.box, text:md.line, god:gods[0], line:md.line };
    src.push(s0); algMods.push(s0); });
  const onOk = (on, s, x) => (on || []).every(([c, v]) => c === 'selfKw' ? kwOf(x.part).some(k => lc(k) === lc(v)) : c === 'opt' ? true : c === 'leading' ? parts.length > 1 && s.part === 0 : false);
  const scoped = (bx, s, x) => { const sc = bx.scope || {}; if(sc.weapon && !weaponNamed(x.row, sc.weapon)) return false; if(sc.models === 'model' && s.part !== undefined && s.part !== x.part) return false; return true; };
  // what a source does to a row's field: its boxes' effect ({ add }, { set }, 'kw'), else the effect BUILD_INDEX.marks records for it
  const ST = { mAdd:['M', 1], ocAdd:['OC', 1], ldAdd:['Ld', 1], tAdd:['T', 1], wAdd:['W', 1] };
  const opOf = (s, kind, field, x, rawBox) => {
    if(s.onlyPart !== undefined && x.part !== s.onlyPart) return null;
    const b = (rawBox ? s.raw : s.box) || {}, ops = [];
    if(kind === 'stats'){
      for(const y of b.d || []) if(onOk(y.on, s, x)) for(const f of y.df || []) if(field === 'InSv' && f[0] === 'inv') ops.push({ set:f[1] + '+' }); else if(field === 'InSv' && f[0] === 'invRanged') ops.push({ ranged:f[1] });
      for(const y of b.st || []) if(onOk(y.on, s, x)) for(const f of y.st || []) if(ST[f[0]] && ST[f[0]][0] === field) ops.push({ add:+f[1] });
    } else for(const y of b.b || []) if((y.kind === 'all' || y.kind === kind) && onOk(y.on, s, x) && scoped(y, s, x)) for(const f of y.fx || []){
      if(FXF[f[0]] === field) ops.push({ add:f[0] === 'ap' ? -f[1] : +f[1] }); else if(fxKw(f[0], f[1]) === field) ops.push('kw');
      // (the skill improved, "This unit has +1 BS." (Enhanced Senses): the BS of a ranged row, the WS of a melee one, improved by it, as apply
      // reads an add on BS / WS)
      else if(f[0] === 'skill' && field === (kind === 'ranged' ? 'BS' : 'WS')) ops.push({ add:+f[1] }); }
    // (a box as reader 1 read it, AGREE or not: what it was read to do is still something a rule of the list could do, unconfirmed)
    if(rawBox) for(const y of (b.b || []).concat(b.d || [], b.st || [])) if(y.unconfirmed) for(const f of [].concat(y.unconfirmed.fx || [], y.unconfirmed.df || [], y.unconfirmed.st || [])) if(FXF[f[0]] === field || fxKw(f[0], f[1]) === field) ops.push('kw');
    return ops.length ? ops : null;
  };
  // (could a rule of the list change this field of this row at all? Only a source whose words are read through, every sentence of it, and
  // whose readings show it does not, cannot: then a value of the export's other than GW's is the export's own data (New Recruit's, as
  // BUILD_INDEX gw declares for the owner's lists), and the list takes GW's and says so. Anything else could, and the list is refused as
  // before: a source with no readings (an unread catalogue's, a detachment no list has, an ability no list places), a box that falls back
  // (AGREE), a sentence no reading covers, a box (counted or not, whatever its conditions: a target keyword, an aura, a quoted clause) or
  // words not counted about that field, an index entry, or words that name the field or the weapon (a guard, never the only one). An aura
  // reaches its own unit (Core Rules 22.01: a model is always within range of its own aura).)
  const FXFIELD = { a:'A', aSet:'A', s:'S', ap:'AP', d:'D', range:'range', bsSet:'BS', oc:'OC' };
  const DFFIELD = { inv:'InSv', invRanged:'InSv', svSet:'Sv', svPlus:'Sv', armourPlus:'Sv', t:'T' };
  const STFIELD = { mAdd:'M', ocAdd:'OC', ocMinus:'OC' };
  const fxField = (f, kind) => f[0] === 'skill' ? (kind === 'ranged' ? 'BS' : kind === 'melee' ? 'WS' : null) : FXFIELD[f[0]] || fxKw(f[0], f[1]);
  const quotesOf = o => { const qs = []; JSON.stringify(o || {}, (k, v) => { if(k === 'quote' && typeof v === 'string') qs.push(v); return v; }); return qs; };
  const plainN = t => String(t || '').replace(/\*\*|~~|__/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  const sentences = t => String(t || '').split('\n').flatMap(l => l.trim().replace(/^-\s+/, '').split(/(?<=[.!?:])\s+(?=[A-Z*(\[-])/)).map(x => x.trim()).filter(x => x && !/^[A-Z][A-Z ’'-]{3,}:?$/.test(x.replace(/\*\*/g, '')));
  // (a sentence with no number and no word that changes a value cannot change one: "This model can be attached to …")
  const VALUE_WORDS = /\d|\b(?:improve|improved|worsen|worsened|halve|halved|double|doubled|characteristics?|equal to|the same as|instead of|replace)\b/;
  const CH = n => new RegExp('\\b' + n + '\\b[^.]{0,60}\\bcharacteristics?\\b|\\b(?:improve|worsen|add [^.]{0,12} to|subtract [^.]{0,12} from)(?: the| its| this model.s| the bearer.s| that model.s)? ' + n + '\\b');
  const FIELD_WORDS = { M:[CH('move'), /[+-]\d+" ?m\b/, /\bmove of\b/], T:[CH('toughness'), /[+-]\d+ ?t\b/], Sv:[CH('save'), /\bsv\b/, /\bsave of \d\+/], W:[CH('wounds'), /[+-]\d+ ?w\b/],
    Ld:[CH('leadership'), /\bld\b/], OC:[CH('objective control'), /\boc\b/], InSv:[/\binvulnerable save\b/, /\binsv\b/, /\d\+ invuln/],
    range:[CH('range'), /" to the range\b/, /[+-]\d+" ?r\b/, /\brange of \d/], A:[CH('attacks'), /[+-]\d+ ?a\b/, /\battacks? characteristic\b/],
    BS:[CH('ballistic skill'), /\bbs\b/], WS:[CH('weapon skill'), /\bws\b/], S:[CH('strength'), /[+-]\d+ ?s\b/, /[+-]\d+ strength\b/],
    AP:[CH('armour penetration'), /\bap\b/, /[+-]\d+ armour penetration\b/], D:[CH('damage'), /[+-]\d+ ?d\b/, /[+-]\d+ damage\b/] };
  const DEFENCE_FIELDS = ['T', 'Sv', 'InSv', 'W'];
  const couldTouch = (kind, field, how, x) => src.some(s => {
    const o = s.raw, why = () => true;   // (its argument: why it could, for a reader of this code)
    if(!o) return why('no readings');
    if(idx[s.name] && (field in idx[s.name] || String(field).toUpperCase() in idx[s.name])) return why('its index entry');
    // (a box that falls back: not confirmed by the second reader)
    // (but a stat box of Advance or Charge rolls both readers say changes no value of the profile: AGREE nv)
    const nv = ((B.D.agree || {}).nv || {})[s.key] || {};
    for(const f of ['b', 'd', 'st']) if(((s.box || {})[f] || []).some((y, i) => y.unconfirmed && !(nv[f] || []).includes(i))) return why('a box that falls back');
    // (its boxes, every one, whatever its conditions)
    const allB = y => [y].concat(y.pick || [], y.part ? [y.part] : []);
    if(kind !== 'stats'){ for(const y of o.b || []) if(y.kind === 'all' || y.kind === kind || !y.kind) for(const z of allB(y)) for(const f of z.fx || []) if(fxField(f, kind) === field) return why('a box changes ' + field); }
    else { for(const y of o.d || []) for(const z of allB(y)) for(const f of z.df || []) if(DFFIELD[f[0]] === field) return why('a defence box changes ' + field);
      for(const y of o.b || []) for(const z of allB(y)) for(const f of z.fx || []) if(FXFIELD[f[0]] === field) return why('a box changes ' + field);
      for(const y of o.st || []) for(const z of allB(y)) for(const f of z.st || []) if(STFIELD[f[0]] === field) return why('a stat box changes ' + field); }
    // (its words not counted about that side: an attack's, a defence's, a characteristic's)
    if(kind !== 'stats' && (o.nc || []).length) return why('words about attacks not counted');
    if(kind === 'stats' && DEFENCE_FIELDS.includes(field) && (o.dnc || []).length) return why('words about defence not counted');
    if(kind === 'stats' && (o.snc || []).some(y => y.stat === field || y.stat === '?')) return why('words about ' + field + ' not counted');
    // (every sentence of it read: a quote of its readings, or no number and no word that changes a value)
    const qs = quotesOf(o).map(plainN).filter(Boolean);
    // (a lead ending in ":", a table row's name or a bullet list's opening, is no effect: the lines it leads are read each)
    for(const t of sentences(s.text)){ const n = plainN(t).replace(/^[^:]{1,40}:\s+/, ''); if(!VALUE_WORDS.test(n) || /:$/.test(n)) continue;
      if(!qs.some(q => q.includes(n.replace(/\.$/, '')) || n.includes(q.replace(/\.$/, '')))) return why('a sentence no reading covers: “' + t.slice(0, 60) + '”'); }
    // (a guard: its words name the field or the weapon)
    const w = plainN(s.text);
    if((FIELD_WORDS[field] || []).some(re => re.test(w))) return why('its words name ' + field);
    if(kind !== 'stats' && [x.row.name, x.row.group].filter(Boolean).some(n => w.includes(plainN(n)))) return why('its words name ' + x.row.name);
    return false; });
  // (+1 WS or BS improves the skill: "+1 WS" makes 4+ a 3+, as a "+" mark records it, verify/build-index.js)
  const apply = (base, op, f) => {
    if(op === 'kw') return true;
    if(op.set !== undefined) return op.set;
    if(op.ranged !== undefined) return (base === '–' ? '' : base + ', ') + op.ranged + '+*';
    const sk = (f === 'WS' || f === 'BS') && /^(\d)\+$/.exec(String(base)); if(sk) return (+sk[1] - op.add) + '+';
    // (a random value with a number added, "+1 D" to GW's D6 (Brutal But Kunnin' on a Beastboss on Squigosaur's Beastchoppa – Hunter): the
    // roll plus that number, "D6+1", as New Recruit prints it; only A and D, only adding)
    const dv = (f === 'A' || f === 'D') && op.add > 0 && /^(\d*)D(3|6)(?:\+(\d+))?$/.exec(String(base)); if(dv) return dv[1] + 'D' + dv[2] + '+' + ((+dv[3] || 0) + op.add);
    const m = /^(-?\d+)("?)$/.exec(String(base)); return m ? (+m[1] + op.add) + m[2] : null;
  };
  for(const kind of ['stats', 'ranged', 'melee']) for(const x of rows[kind]){
    if(!x.prof) continue;
    const c = chars(x.prof), changed = {};
    if(kind === 'stats'){ for(const k of Object.keys(c)){ const f = STAT[k.toUpperCase()]; if(f && f in x.row && cellV(c[k]) !== x.row[f]) changed[f] = cellV(c[k]); } }
    else {
      for(const [k, f] of [['Range', 'range'], ['A', 'A'], [kind === 'ranged' ? 'BS' : 'WS', kind === 'ranged' ? 'BS' : 'WS'], ['S', 'S'], ['AP', 'AP'], ['D', 'D']]) if(k in c && f in x.row && cellV(c[k]) !== x.row[f]) changed[f] = cellV(c[k]);
      // (a lone dash is no keyword: IRONBUILT's export prints "-" where New Recruit's prints nothing)
      const add = splitKw(/^\s*[-–—]\s*$/.test(c.Keywords || '') ? '' : c.Keywords).map(kwUp).filter(k => !(x.row.kw || []).some(y => kwUp(y) === k));
      if(add.length) changed.kw = add;
    }
    // (GW's value where New Recruit prints another, declared, BUILD_INDEX gw: the export's is New Recruit's own, no rule at work)
    const gw = (((B.D.buildIndex || {}).gw || {})[u._keys[x.part]]) || {};
    // (the list has GW's value, and says so, naming both: B.gwValues, the build's notes)
    // (a value declared New Recruit's, BUILD_INDEX gw, reviewed for the owner's lists: the note only. One the export's own data by couldTouch
    // below is marked on the row itself too, gwx: the export's value where the row has GW's, "‡" on the unit's screen)
    const gwx = {};
    for(const f of Object.keys(changed)) if(f !== 'kw' && gw[kind + '|' + x.row.name + '|' + f] === changed[f]){ (B.gwValues = B.gwValues || []).push({ unit:nn(parts[x.part].name), row:x.row.name, field:f, export:changed[f], gw:x.row[f] }); delete changed[f]; }
    const label = (f, how) => where(parts) + ': ' + x.row.name + ' ' + (how === 'kw' ? '[' + f + ']' : f);
    // (a characteristic an ability or wargear of the unit's own sets with no condition, as its marks (BUILD_INDEX) and its agreed box
    // both give it, where the export leaves GW's value: GW's value with it, marked with the rule, as the list's row of an export that
    // prints it has it. The Impulsor's Shield Dome, "This unit has 5+ InSv.": New Recruit prints no InSv for it. Only words about the
    // whole unit ("this unit has", "models in this unit have") or a part of one model: a bearer's is the export's to say, model by model.
    // Its box and its marks giving different values: the list is refused, never a guess. An enhancement's change the owner decided to count
    // (BUILD_INDEX counted, Eagle's Eye's +1 W on a one-model bearer) is applied the same way)
    const own = {};
    // (and a detachment rule's InSv the owner decided to count, BUILD_INDEX counted with to, Leader-beasts' "… models from your army have 5+
    // InSv.": on a part whose keywords, with those the list's rules give, are its to)
    const cntOf = s => (((B.D.buildIndex || {}).counted || {})[s.name]) || null;
    const ruleCnt = s => !s.own && !!(cntOf(s) || {}).to && meetsTo(cntOf(s).to, keywordsOf(B.RA || { kw:[] }, P[x.part].kw || []));
    if(kind === 'stats') for(const s of src) if((s.own || ruleCnt(s)) && (s.part === undefined || s.part === x.part) && idx[s.name]) for(const f of Object.keys(idx[s.name])){
      if(!(f in x.row) || f in changed) continue;
      const ix = apply(x.row[f], idx[s.name][f], f); if(ix === null || ix === x.row[f]) continue;
      const ops = []; for(const y of (s.box || {}).d || []) if(!(y.on || []).length) for(const g of y.df || []) if(f === 'InSv' && g[0] === 'inv') ops.push({ set:g[1] + '+' });
      for(const y of (s.box || {}).st || []) if(!(y.on || []).length) for(const g of y.st || []) if(ST[g[0]] && ST[g[0]][0] === f) ops.push({ add:+g[1] });
      // (an enhancement's change with no condition that the owner decided to count, BUILD_INDEX counted, its words a not-counted stat line:
      // Eagle's Eye's "This model has +1 W.")
      const cm = ((((B.D.buildIndex || {}).counted || {})[s.name]) || {})[f]; if(cm && cm.add !== undefined) ops.push({ add:cm.add });
      if(cm && cm.set !== undefined && ruleCnt(s)) ops.push({ set:cm.set });
      if(!ops.length) continue;
      const one = rows.stats.filter(y => y.part === x.part).reduce((t, y) => t + (y.n || 1), 0) === 1;
      if(!ruleCnt(s) && !/\b(?:this unit has|models in this unit have)\b/.test(plainN(s.text)) && !(one && /\bthis model has\b/.test(plainN(s.text)))) continue;
      const want = ops.length === 1 ? apply(x.row[f], ops[0], f) : null;
      if(want !== ix || (own[f] && own[f].want !== want)){ B.err(label(f) + ': GW’s ' + x.row[f] + ' with ' + s.name + ' is ' + ix + ' by its marks, ' + (want === null ? 'and the app cannot work out what its words make it' : own[f] && want === ix ? 'and ' + own[f].by + ' makes it ' + own[f].want : 'and ' + want + ' by its words') + ': not imported'); continue; }
      if(!own[f]) own[f] = { want, by:s.name };
    }
    // (a value the god's modifier changes, left at GW's in the export: refused, naming the ability and quoting the god's line)
    for(const s of algMods) for(const f of ['M', 'T', 'A', 'S']){ if(!(f in x.row) || f in changed) continue; const ops = opOf(s, kind, f, x); if(!ops) continue;
      B.err(label(f) + ' is GW’s ' + x.row[f] + ' in the export, but the model has ' + s.god.toUpperCase() + ' by ' + s.name + ', “' + s.line + '” (' + apply(x.row[f], ops[0], f) + '): not imported'); }
    if(!Object.keys(changed).length && !Object.keys(own).length) continue;
    const set = {}, from = {};
    for(const f of Object.keys(own)){ set[f] = own[f].want; from[f] = own[f].by; }
    const fields = Object.keys(changed).filter(f => f !== 'kw').map(f => [f, f]).concat((changed.kw || []).map(k => [k, 'kw']));
    for(const [f, how] of fields){
      // the one rule of the list that changes it (its boxes; else the index), and the value it gives: GW's value with that change
      let by = src.map(s => ({ s, ops:opOf(s, kind, f, x) })).filter(y => y.ops);
      // (BUILD_INDEX keys a weapon ability in capitals throughout, "SUSTAINED HITS 1: NON-MONSTER/VEHICLE")
      const fi = s => idx[s.name] && (f in idx[s.name] ? f : String(f).toUpperCase() in idx[s.name] ? String(f).toUpperCase() : null);
      if(!by.length) by = src.filter(fi).map(s => ({ s, ops:[idx[s.name][fi(s)]] }));
      // (no rule of the list could change it: the export's own value, GW's taken and said, as BUILD_INDEX gw's)
      // (a value only: a weapon keyword the export adds stays refused, whatever gives it)
      if(!by.length && how !== 'kw' && !couldTouch(kind, f, how, x)){ (B.gwValues = B.gwValues || []).push({ unit:nn(parts[x.part].name), row:x.row.name, field:f, export:changed[f], gw:x.row[f] }); gwx[f] = changed[f]; continue; }
      // (a characteristic the app does not count but shows as its rule's line under the profile, an ability of the unit whose words read
      // "This unit has +N <field>." (a not-counted stat sentence, snc: Vexilla's "This unit has +1 OC."), where GW's value with that +N
      // is exactly the export's, IRONBUILT's modified characteristic: GW's value is kept, its line says the rest (12 Dec 2026). And one whose
      // words read "Models in the bearer's unit have a Leadership characteristic of N+." (Daemonic Icon's, a wargear ability the export
      // names: the bearer's unit, its leader with it, Core Rules 19.04), where N+ is exactly the export's: the same (21 Dec 2026). And "Add N to
      // the Objective Control characteristic of models in the bearer's unit." (the Grey Knights' Ancient's Banner, a wargear ability the export
      // names: +N, the same way, 21 Dec 2026))
      if(!by.length && kind === 'stats' && how !== 'kw'){ const SNC_SET = /^models in the bearer's unit have an? ([a-z ]+) characteristic of (\d+\+?)\.?$/, SNC_ADD = /^add (\d+) to the ([a-z ]+) characteristic of models in the bearer's unit\.?$/, SNC_NAME = { leadership:'Ld', 'objective control':'OC' };
        const sncOp = s => { const q = plainN(((s.raw.snc || []).find(y => y.stat === f) || {}).quote), a = /^this unit has \+(\d+) [a-z]+\.?$/.exec(q), m = SNC_SET.exec(q), b = SNC_ADD.exec(q);
          return a ? { add:+a[1] } : m && SNC_NAME[m[1]] === f ? { set:m[2] } : b && SNC_NAME[b[2]] === f ? { add:+b[1] } : null; };
        const sn = src.filter(s => s.raw && (s.raw.snc || []).some(y => y.stat === f) && sncOp(s));
        if(sn.length === 1 && apply(x.row[f], sncOp(sn[0]), f) === changed[f]){ (B.notCounted = B.notCounted || []).push({ unit:nn(parts[x.part].name), row:x.row.name, field:f, export:changed[f], gw:x.row[f], by:sn[0].name }); continue; } }
      let names = uniq(by.map(y => y.s.name));
      // (a weapon keyword several rules of the list could give, where exactly one of them gives it for certain: a box of its whose every
      // condition is a fact of the list (none an option or state of the battle, "opt"). A keyword given twice is the same keyword, so the row
      // has it by that rule: Perfectionists' [LETHAL HITS] on the unit a Lord Exultant leads, beside Pledges to the Dark Prince's "5+ Pact
      // points" row, gained during the battle (defilers-and-friends). Two such rules, or none: refused as before)
      if(names.length > 1 && how === 'kw'){ const sure = by.filter(y => (((y.s.box || {}).b) || []).some(bx => (bx.kind === 'all' || bx.kind === kind) && (bx.on || []).every(([c]) => c !== 'opt') && onOk(bx.on, y.s, x) && scoped(bx, y.s, x) && (bx.fx || []).some(g => fxKw(g[0], g[1]) === f)));
        if(uniq(sure.map(y => y.s.name)).length === 1){ by = sure; names = [sure[0].s.name]; } }
      // (several rules of the list that each add to the value, every one of them at work on the row: the value is GW's with all of them,
      // as the list's row names them, Berzerker Glaive and Relentless Rage on a Daemon Prince's A; else the list is refused)
      const allAdd = names.length > 1 && how !== 'kw' && by.every(y => y.ops.every(o => o && o.add !== undefined));
      // (no rule of the list counted, but exactly one whose reading of GW's words, not yet confirmed by the second reader (the two-reader
      // rule), gives exactly the export's value: refused naming it and quoting GW's words, never silently counted (Castellan Crowe's Champion of
      // the Order of Purifiers, 22 Dec 2026))
      // (only its boxes that reach this part: a box with a reach, its keywords met by the part's (meetsTo, as a rule's needs); one with none,
      // only the unit's own ability's or enhancement's (Mailed Fist reaches GREY KNIGHTS VEHICLE units, never a Strike Squad))
      const reaching = s => { const kw = kwOf(x.part), ok = y => y.reach && typeof y.reach === 'object' && !Array.isArray(y.reach) ? meetsTo(y.reach, kw, (P[x.part] || {}).rules || []) : !y.reach && !!s.own;
        const r = {}; for(const k of Object.keys(s.raw || {})) r[k] = ['b', 'd', 'st'].includes(k) ? (s.raw[k] || []).filter(ok) : s.raw[k]; return Object.assign({}, s, { raw:r }); };
      if(!names.length && how !== 'kw'){ const un = src.filter(s => s.raw && s.raw !== s.box).map(s => ({ s, ops:opOf(reaching(s), kind, f, x, true) })).filter(y => y.ops && y.ops.length === 1 && y.ops[0] !== 'kw' && apply(x.row[f], y.ops[0], f) === changed[f]);
        if(un.length === 1){ B.err(label(f, how) + ' is ' + changed[f] + ' in the export: GW’s ' + x.row[f] + ' with ' + un[0].s.name + ' (“' + String(un[0].s.text || '').replace(/\*\*/g, '').replace(/\s*\n\s*/g, ' ').trim() + '”), whose reading the app does not count yet (not confirmed by a second reading of GW’s words): not imported'); continue; } }
      if(names.length !== 1 && !(allAdd && apply(x.row[f], { add:by.flatMap(y => y.ops).reduce((t, o) => t + o.add, 0) }, f) === changed[f])){ B.err(label(f, how) + ' is changed by ' + (names.length ? 'more than one rule of the list (' + and(names) + ')' : 'a rule the app cannot name') + ': not imported'); continue; }
      const ops = by.filter(y => names.length > 1 || y.s.name === names[0]).flatMap(y => y.ops);
      let want = null;
      if(ops.every(o => o === 'kw')) want = true;
      else if(ops.length === 1 && ops[0]) want = apply(x.row[f], ops[0], f);
      else if(ops.every(o => o && o.add !== undefined)) want = apply(x.row[f], { add:ops.reduce((t, o) => t + o.add, 0) }, f);
      if(want === null){ B.err(label(f, how) + ': the app cannot work out what ' + and(names) + ' makes it: not imported'); continue; }
      if(how !== 'kw' && want !== changed[f]){ B.err(label(f, how) + ' is ' + changed[f] + ' in the export; GW’s ' + x.row[f] + ' with ' + and(names) + ' is ' + want + ': not imported'); continue; }
      if(how === 'kw'){ set.kw = (set.kw || (x.row.kw || []).slice()); set.kw.push(f); }
      else set[f] = want;
      from[f] = names.length > 1 ? names : names[0];
    }
    const fk = Object.keys(from), from2 = {};
    fk.filter(k => !ORDER[kind].includes(k)).concat(ORDER[kind].filter(k => fk.includes(k))).forEach(k => { from2[k] = from[k]; });
    if(fk.length || Object.keys(gwx).length) out.set(x, Object.assign({ set, from:from2 }, Object.keys(gwx).length ? { gwx } : {}));
  }
  return out;
}
const where = parts => 'unit ' + parts.map(p => nn(p.name)).join(' + ');

const api = { build, enhAllows, markRule, ibNormalize, restrictionErrors, restrictionIllegal, mustWarlordErrors, armyParts, hasRestrictions, naOf, enhKeywords, wargearOf, sing, ruleAbilities, ruleAbilitiesOf, ruleAbilityErrorsOf, keywordsOf, ruleOfRow, coreText, meetsTo, WITH_RULE, catalogued, catalogues, malformed, nn, lc, typo, slug, uniq, and, splitList, lastId };
root.WH_BUILDER = api;
if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
