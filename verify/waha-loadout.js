/* verify/waha-loadout.js: a datasheet's models and wargear as GW prints them (UNIT COMPOSITION, "equipped with", WARGEAR OPTIONS on its
   Wahapedia page, verify/waha-catalog.js sheet), read into the three columns of a faction catalogue row (docs/catalog.md) that
   verify/from-waha.js writes and builder.js holds an export to:
     composition  [{ model, min, max, group?, groupMin?, groupMax? }]: each of GW's model lines (a one-model datasheet's model by the
                  datasheet's New Recruit name, opts.rename: "Lord on Juggernaut" for GW's "World Eaters Lord on Juggernaut"); a line New Recruit holds as several model
                  entries (the names a committed export of the owner's has shown for it, "Khorne Berzerker w/ eviscerator and plasma
                  pistol") is a group of them, GW's numbers the group's
     options      [{ on, choices:[{ name }] }]: every weapon and wargear item GW names for a model line ("on": its model) or for the unit
                  ("on": "unit"): the names builder.js recognises (no limits here: loadout has them)
     loadout      what GW allows, read from its sentences: { lines:[{ model, names, default }], swaps:[…], adds:[…], caps:{…}, unread:[…] }
                    lines    each model line: its model, the model names an export may use for it, the weapons every such model carries
                    swaps    "<who>’s X can be replaced with Y" in its forms: { who, from:[items], to:[[items], …], limit }
                    adds     "<who> can be equipped with Y": { who, to:[[items], …], not:[items], limit }; "For each X this model is
                             equipped with, it can be equipped with Y": per:X, taken once for each X the model has after its swaps
                             (Helbrute)
                    limit    { kind:'each' } (every model may), { kind:'unit', n } (n models of the unit), { kind:'per', every, n }
                             (n for every <every> models in the unit); size: only in a unit of that many models ("If this unit
                             contains 10 models, …")
                    pool     { text, n }: "(duplicates are not allowed)": one swap per alternative, each at most once, those of
                             the sentence n in all
                    caps     { <item>: n }: "(a model cannot be equipped with more than one X)"
                    unread   every sentence this reader cannot express: builder.js refuses a loadout other than GW's default on that
                             datasheet, naming the unit (never a guess)
                    later    "Every X added to this unit using the <ability> ability is equipped with: …": models the unit gains in the
                             battle (Split), none of its composition, so none an export has
   An alternative of "one of the following:" is a "- 1 X" line or a name alone ("- Castellan Axe", one of it); a swap or addition whose
   alternatives were not read is unread, never an empty choice. A swap of "X and Y" takes each where each is a weapon of the datasheet or
   wargear of the swap's model ("Pyrithite Spear and Praesidium Shield"); "X" in the plural with no count, every one the default has.
   An item is a weapon row's name (its group's, for a weapon of several profiles) where the datasheet has that weapon, else the wargear's
   name as GW prints it. No BSData (the owner's decision, 22 Nov 2026). */
'use strict';
const n0 = s => String(s).toLowerCase().replace(/[’‘']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
// (and GW's "-men": "Traitor Guardsmen" / "Traitor Guardsman", "Fellgor Beastmen" / "Fellgor Beastman")
const sing = s => n0(s).split(' ').map(w => w.replace(/ies$/, 'y').replace(/(?<=[a-z])xes$/, 'x').replace(/(?<=[a-z]{2})men$/, 'man').replace(/(?<![su])s$/, '')).join(' ');
const NUM = { one:1, two:2, three:3, four:4, five:5 };

// "1 Hades battle cannon; 2 excruciator cannons" / "plasma pistol; Gorechild" → [{ n, name }]
function itemsOf(text) {
  return String(text).replace(/\.$/, '').split(/\s*;\s*/).map(x => x.trim()).filter(x => x && !/^nothing$/i.test(x)).map(x => {
    const m = /^(\d+|one|two|three)\s+(.+)$/i.exec(x); return m ? { n: NUM[m[1].toLowerCase()] || +m[1], name: m[2].trim() } : { n: 1, name: x };
  });
}
// "1 ectoplasma cannon and 1 Forgefiend claws" → two items; "1 combi-weapon" → one
const andItems = t => (/^\d+ .+ and \d+ /.test(t) ? t.split(/ and (?=\d+ )/).flatMap(itemsOf) : itemsOf(t)).map(x => ({ n: x.n, name: x.name.replace(/^additional /i, '') }));

module.exports = function read(sheet, rows, opts) {
  opts = opts || {};
  const unread = [];
  const weaponNames = [].concat(rows.ranged || [], rows.melee || []).map(w => w.group || w.name).filter((x, i, a) => a.indexOf(x) === i);
  // an item's name: the weapon row it is (its group's name), else GW's wargear name
  // (and one GW prints as one word on one line and two on another: "rapid-fire battlecannon", the Knight Paladin's weapon "Rapid-fire battle cannon")
  const itemName = raw => { const s = sing(raw); const w = weaponNames.find(x => sing(x) === s) || weaponNames.find(x => sing(x.replace(/[’']/g, '')) === s.replace(/'/g, '')) || weaponNames.find(x => sing(x).replace(/ /g, '') === s.replace(/ /g, ''));
    return w || raw.replace(/^./, c => c.toUpperCase()); };
  // (an item that is no weapon of the datasheet but whose comma-separated parts are: "Coward’s Bane, bladed horn")
  const items = t => andItems(t).flatMap(x => { const nm1 = itemName(x.name); if (weaponNames.includes(nm1) || !/,/.test(x.name)) return [{ n: x.n, name: nm1 }];
    const ps = x.name.split(/\s*,\s*/).map(itemName); return ps.every(p => weaponNames.includes(p)) ? ps.map(p => ({ n: x.n, name: p })) : [{ n: x.n, name: nm1 }]; });
  // ---- composition: GW's lines ("- 1 Jakhal Pack Leader, 1 Dishonoured and 8 Jakhals" / "or:" / "- 1 Jakhal Pack Leader, 2 …")
  const comp = [];
  { const alts = [[]];
    for (const l of sheet.lines.composition) {
      if (/^or:?$/i.test(l.trim())) { alts.push([]); continue; }
      const m = /^- (.+)$/.exec(l); if (!m) continue;
      for (const seg of m[1].replace(/\*/g, '').split(/,\s*(?=\d)|\s+and\s+(?=\d)/)) { const s = /^(\d+)(?:-(\d+))?\s+(.+?)(?:\s+models?)?(?:\s+[–-]\s+EPIC HERO)?$/.exec(seg.trim()); if (s) alts[alts.length - 1].push({ model: s[3].trim(), min: +s[1], max: +(s[2] || s[1]) }); }
    }
    for (const a of alts) for (const x of a) { x.gw = x.model; if ((opts.rename || {})[x.model]) x.model = opts.rename[x.model]; const c = comp.find(y => sing(y.model) === sing(x.model)); if (c) { c.min = Math.min(c.min, x.min); c.max = Math.max(c.max, x.max); } else comp.push(Object.assign({}, x)); }
    // (a model line of one alternative only: none in the others)
    if (alts.length > 1) for (const c of comp) if (alts.some(a => !a.some(x => sing(x.model) === sing(c.model)))) c.min = 0;
  }
  // the names New Recruit uses for a line (opts.nrModels: { <GW model>: [names] }), GW's own first
  const lines = comp.map(c => ({ model: c.model, names: [c.model].concat(((opts.nrModels || {})[c.gw]) || ((opts.nrModels || {})[c.model]) || []).filter((x, i, a) => a.findIndex(y => n0(y) === n0(x)) === i), default: [], wargear: [] }));
  // (and GW's misspelling of a line's model, one letter off from exactly one of its lines: the Adeptus Mechanicus' "Every Hastarii Fusiller is
  // equipped with: …" of its line "4 Hastarii Fusiliers")
  const off1 = (a, b) => { if (Math.abs(a.length - b.length) > 1 || a === b) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i); };
  const lineFor = who => { const s = sing(who), hit = lines.filter(l => sing(l.model) === s || sing(l.model).endsWith(' ' + s) || s.endsWith(' ' + sing(l.model)));
    if (hit.length) return hit; const near = lines.filter(l => off1(sing(l.model), s)); return near.length === 1 ? near : []; };
  const one = lines.length === 1;
  // ---- "equipped with": "Every model is equipped with: …", "This model is equipped with: …", "The Gore Hound is equipped with: …",
  // "The Jakhal Pack Leader and every Jakhal is equipped with: …", "Every Flesh Hound is equipped with: …"
  const later = [], numbered = [], numberedAdds = [];
  for (const e of sheet.equipped) {
    const m = /^(.*?) (?:is|are) equipped with:\s*(.+)$/i.exec(e); if (!m) { unread.push(e); continue; }
    // (models the unit gains during the battle, "Every Brimstone Horror added to this unit using the Split ability is equipped with: …":
    // no model of its UNIT COMPOSITION, so none an export has; kept as later, not unread)
    if (/\badded to this unit using the .+? ability$/i.test(m[1])) { later.push(e); continue; }
    // (a count of the line's models, "2 Havocs are equipped with: Havoc autocannon; close combat weapon." and again, "2 Havocs are equipped
    // with: Havoc lascannon; close combat weapon.": the first group's items the line's default, each later group's a swap from the
    // first's for that many of its models, numbered)
    // (GW's "model" after a line's name, "The Pteraxii Skystalker Alpha model is equipped with: …", "Every Serberys Raider model is …": that line)
    const subj0 = m[1].replace(/^The /, '').replace(/^(?!(?:This|Every|Each) model$)(.*\S) model$/, '$1'), num = /^(\d+) (.+)$/.exec(subj0), subj = num ? num[2] : subj0;
    const whole = lines.filter(l => sing(l.model) === sing(subj.replace(/^(every|each|the)\s+/i, '')));
    let to = /^(Every model|This model|Each model)$/i.test(subj) ? lines : whole.length ? whole : subj.split(/\s+and\s+/).flatMap(s => lineFor(s.replace(/^(every|each|the)\s+/i, '')));
    if (!to.length) { unread.push(e); continue; }
    if (num && to.length === 1 && to[0].numbered) { const l = to[0], got = items(m[2]).flatMap(it => Array(it.n).fill(it.name)), first = l.default.concat(l.wargear);
      const left = first.slice(), add = []; for (const x of got) { const j = left.indexOf(x); if (j >= 0) left.splice(j, 1); else add.push(x); }
      if (!add.length || add.some(x => !weaponNames.includes(x)) || left.some(x => !weaponNames.includes(x))) { unread.push(e); continue; }
      // (nothing of the first group's given up, "1 Ravener is equipped with: venom bolt; Ravener heavy claws and talons.": an addition)
      if (!left.length) { numberedAdds.push({ who: l.model, not: [], to: [add], limit: { kind: 'unit', n: +num[1] }, text: e }); continue; }
      numbered.push({ who: l.model, from: left, to: [add], limit: { kind: 'unit', n: +num[1] }, text: e }); continue; }
    if (num && to.length === 1) to[0].numbered = true;
    for (const it of items(m[2])) for (const l of to) { const isW = weaponNames.includes(it.name); for (let k = 0; k < it.n; k++) (isW ? l.default : l.wargear).push(it.name); }
  }
  // (weapons a datasheet ability equips the model with, opts.always (verify/from-waha.js: the Tesseract Vault's C’tan Powers weapons): part of
  // the default of the datasheet's one line)
  if (lines.length === 1) for (const w of opts.always || []) if (!lines[0].default.includes(w)) lines[0].default.push(w);
  // ---- WARGEAR OPTIONS: each sentence, with the "- 1 X" lines that follow one ending "one of the following:"
  const sents = [];
  for (const l0 of sheet.options) {
    let l = l0.replace(/^- /, '').trim().replace(/'/g, '’').replace(/\. (?=models?\b)/g, ' ');
    if (/^none\.?$/i.test(l)) continue;
    // (GW's "one of the following" without its colon (the Knight Preceptor's), with a semicolon (the Armiger Moirax's), and "can be replaced
    // with:" before its alternatives (the Knight Crusader's thermal cannon): the same sentence, "one of the following:")
    l = l.replace(/one of the following[;]?$/, 'one of the following:').replace(/can be replaced with:$/, 'can be replaced with one of the following:');
    // (an alternative of the sentence before, "one of the following:": "1 plasma cannon", or a name alone, "Castellan Axe" (one of it): a
    // line that is no sentence of its own, no "can" in it and no full stop)
    // (a line with "can" is a sentence of its own, "1 model can be equipped with 1 Chaos icon.", never an alternative)
    // (and after "This model can be equipped with up to two of the following, but cannot take duplicates:", the Grey Knights' Nemesis Dreadknights)
    if (sents.length && /following(?: \((?:duplicates are not allowed|you cannot select the same option more than once)\)|, but cannot take duplicates)?:$/.test(sents[sents.length - 1].t) && (/^\d+ /.test(l) || !/\.$/.test(l)) && !/\bcan\b/.test(l)) { sents[sents.length - 1].alts.push(/^\d+ /.test(l) ? l : '1 ' + l); continue; }
    sents.push({ t: l, alts: [] });
  }
  const swaps = numbered.slice(), adds = numberedAdds.slice(), caps = {}, keptStar = new Set(); let starNote = false;
  // (an alternative marked "*", "1 plasma pistol*", with the footnote "* Maximum 1 per model.": at most one of it a model, caps)
  const starred = new Set();
  const capOf = t => t.replace(/\s*\(a model cannot be equipped with more than one ([^)]+)\)/i, (m0, x) => { caps[itemName(x)] = 1; return ''; }).replace(/^(.*?)\s*\*\s*$/, (m0, x) => { for (const it of items(x)) starred.add(it.name); return x; });
  // the replacement: "1 plasma pistol", "2 magma cutters", "1 axe of Khorne and one of the following:" + alternatives, "one of the following:"
  const toOf = (t, alts) => {
    const fixed = /^(.*?)\s*(?:and )?one of the following:$/.exec(t);
    if (fixed) { const base = fixed[1] ? items(fixed[1]) : []; return alts.map(a => base.concat(items(capOf(a)))); }
    // (the alternatives on the sentence's own line, "one of the following: 1 Chainsword, 1 Power Fist, 1 Power Weapon" (or with ";"), each an
    // item or several joined by "and", "1 Storm Bolter and 1 Cyclone Missile Launcher")
    const inl = /^(.*?)\s*(?:and )?one of the following:\s*(\d.+)$/.exec(t);
    if (inl) { const base = inl[1] ? items(inl[1]) : []; return inl[2].replace(/\.$/, '').split(/\s*[,;]\s*(?=\d+ )/).map(a => base.concat(items(capOf(a)))); }
    return [items(capOf(t))];
  };
  const who1 = s => s.replace(/[’']s$/, '');
  const excl = [];
  for (const s of sents) {
    const t = s.t; let m;
    if (/^\* Maximum 1 per model\.?$/.test(t)) { starNote = true; continue; }
    // ("* That model’s galvanic rifle cannot be replaced.": the starred alternatives of an addition that needs that item, which need holds)
    if ((m = /^\* That model’s (.+?) cannot be replaced\.?$/.exec(t)) && adds.some(a => a.starKeeps === itemName(m[1]))) { keptStar.add(itemName(m[1])); continue; }
    // ("1 Terminator’s storm bolter can be replaced with one of the following: … 1 storm bolter and 1 Ancient’s banner*" with the footnote
    // "* That model’s storm bolter cannot be replaced." (the Grey Knights' Brotherhood Terminator and Paladin Squads): the starred alternatives a
    // swap of their own that keeps that item (keep), the others another, both within the sentence's number (pool))
    if ((m = /^\* That model’s (.+?) cannot be replaced\.?$/.exec(t))) { const it = itemName(m[1]);
      const hits = swaps.map((x, i) => [x, i, sents.find(y => y.t === x.text)]).filter(([x, , y]) => y && x.limit.kind === 'unit' && !x.pool && x.from.includes(it) && y.alts.length === x.to.length && y.alts.some(a => /\*\s*$/.test(a)));
      if (hits.length === 1) { const [x, i, y] = hits[0], st = y.alts.map(a => /\*\s*$/.test(a)), pool = { text: x.text, n: x.limit.n };
        if (x.to.every((a, k) => !st[k] || a.includes(it))) { swaps.splice(i, 1, Object.assign({}, x, { to: x.to.filter((a, k) => !st[k]), pool }), Object.assign({}, x, { to: x.to.filter((a, k) => st[k]), keep: [it], pool })); continue; } } }
    // a footnote's limits: "*This model cannot be equipped with both a X and a Y. This model cannot be equipped with more than 1 X, and it
    // cannot be equipped with more than 1 Y."
    if (/cannot be equipped with/.test(t)) {
      let rest = t.replace(/^\*/, '');
      for (const mm of rest.matchAll(/cannot be equipped with both (?:an? |1 )?(.+?) and (?:an? |1 )(.+?)(?=[.,]|$)/g)) excl.push([itemName(mm[1]), itemName(mm[2])]);
      for (const mm of rest.matchAll(/cannot be equipped with more than (?:1|one) (.+?)(?=[.,]|, and|$)/g)) caps[itemName(mm[1])] = 1;
      rest = rest.replace(/(?:This model|it|A model|a model) cannot be equipped with (?:both (?:an? |1 )?.+? and (?:an? |1 ).+?|more than (?:1|one) .+?)(?=[.,]|, and|$)/g, '').replace(/^[\s.,]*(?:and[\s.,]*)*$/g, '').replace(/[\s.,]|and/g, '');
      if (!rest) continue;
    }
    const flat = (it, n) => it.flatMap(x => Array(x.n * (n || 1)).fill(x.name));
    const push = (arr, o) => { arr.push(o); };
    // (what is replaced: "combi-bolter and accursed weapon" two items where each is one)
    // (an item named in the plural with no count, "This model’s excruciator cannons can be replaced with 2 magma cutters": every one the
    // default of the swap's model has, its count from that default; "their chainblade", or "1 combi-bolter", as named)
    const defCount = (name, who) => { const ls = who && who !== 'model' ? lineFor(who) : lines; return Math.max(0, ...ls.map(l => l.default.concat(l.wargear).filter(x => x === name).length)); };
    const plural = raw => !/^(?:\d+|one|two|three|four|five)\s/i.test(raw.trim()) && n0(raw) !== sing(raw);
    const fromOf = (f, who) => { f = f.replace(/^(?:their|its) /, ''); const ps = f.split(/\s+and\s+/);
      // (each part a weapon of the datasheet, or wargear the swap's model has: "Pyrithite Spear and Praesidium Shield")
      const gearOf = w => (w && w !== 'model' ? lineFor(w) : lines).flatMap(l => l.wargear.concat(l.default));
      const its = ps.length > 1 && ps.map(itemName).every(p => weaponNames.includes(p) || gearOf(who).includes(p)) ? ps.flatMap(p => items(p).map(x => Object.assign(x, { raw:p }))) : items(f).map(x => Object.assign(x, { raw:f }));
      return flat(its.map(x => plural(x.raw) && defCount(x.name, who) > x.n ? { n: defCount(x.name, who), name: x.name } : x)); };
    // ("(that model’s Storm Bolter cannot be replaced)" after an alternative that keeps it, "1 Storm Bolter and 1 Cyclone Missile Launcher":
    // what the alternative says already; any other such note is not read)
    let t0 = t; { const keep = /\s*\((?:that|this) model’s (?:1 )?(.+?) cannot be replaced\)\.?$/.exec(t);
      if (keep && !/^If this model is equipped with /.test(t)) { const it = itemName(keep[1]); const tt = t.slice(0, keep.index);
        const alts0 = /one of the following:\s*(\d.+)$/.exec(tt); if (alts0 && alts0[1].split(/\s*[,;]\s*(?=\d+ )/).some(a => /\band\b/.test(a) && items(a).some(x => x.name === it))) t0 = tt; } }
    try {
      let tt = t0;
      // ("(duplicates are not allowed)", "(you cannot select the same option more than once)" after "one of the following": each
      // alternative a swap of its own, at most one model each, all of them within the sentence's number: pool)
      const dup = /\s*\((?:duplicates are not allowed|you cannot select the same option more than once)\)(?=:$)/.exec(tt); if (dup) tt = tt.replace(dup[0], '');
      const distinct = (o) => { if (!dup) return push(swaps, o); if (!['unit', 'per'].includes(o.limit.kind)) throw new Error('distinct');
        for (const alt of o.to) push(swaps, Object.assign({}, o, { to: [alt], limit: { kind: 'unit', n: 1 }, pool: Object.assign({ text: t }, o.limit.kind === 'per' ? { n: o.limit.n, every: o.limit.every } : { n: o.limit.n }, o.limit.size ? { size: o.limit.size } : {}) })); };
      // ("This model can be equipped with up to two of the following, but cannot take duplicates:", the Grey Knights' Nemesis Dreadknights: each
      // alternative an addition of its own, at most one each, the model taking at most that many of them (pool))
      if ((m = /^This model can be equipped with up to (\d+|two|three) of the following, but cannot take duplicates:$/.exec(tt)) && s.alts.length) { const w = one ? lines[0].model : 'model', pool = { text: t, n: NUM[m[1]] || +m[1] };
        for (const a of toOf('one of the following:', s.alts)) push(adds, { who: w, not: [], to: [flat(a)], limit: { kind: 'unit', n: 1 }, pool, text: t }); continue; }
      // ("For every 5 models in this unit, up to 2 Paladins can each have their storm bolter replaced with one of the following:", the Grey
      // Knights' Paladin and Purifier Squads: the models by their name, n for every <every> models; only with "one of the following:", the Raptors'
      // sentences of this shape, one with a note in brackets, stay unread)
      if (!dup && (m = /^For every (\d+) models in this unit, up to (\d+) (?!models\b)(.+?) can each have their (.+?) replaced with (one of the following:)$/.exec(tt)) && lineFor(who1(m[3])).length) { const w = who1(m[3]); push(swaps, { who: w, from: fromOf(m[4], w), to: toOf(m[5], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      // ("1 Terminator can have its storm bolter replaced with 1 Apothecary’s narthecium.", the Grey Knights' Brotherhood Terminator and Paladin
      // Squads: that many of the line's models by their name)
      if (!dup && (m = /^(\d+) (?!.*\bmodels?\b)(.+?) can have (?:their|its) (.+?) replaced with (.+)$/.exec(tt)) && lineFor(m[2]).length) { push(swaps, { who: m[2], from: fromOf(m[3], m[2]), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      // ("For every 5 models in this unit, 1 Legionary’s boltgun can be replaced with one of the following (duplicates are not allowed):")
      if (dup && (m = /^For every (\d+) models in this unit, (\d+) (.+?)’s (.+?) can be replaced with (.+)$/.exec(tt))) { const w = who1(m[3]); distinct({ who: w, from: fromOf(m[4], w), to: toOf(m[5], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      // ("Up to 2 Chaos Bikers can each have their combi-bolter replaced with 1 combi-weapon, or can be equipped with one of the following:",
      // Chaos Bikers: each of those models the swap or the addition, not both (or), the models taking either at most that many (pool))
      if (!dup && (m = /^Up to (\d+|two|three|four|five) (?!.*\bmodels\b)(.+?) can each have their (.+?) replaced with (.+?),? or can be equipped with (.+)$/.exec(tt)) && !/ or /.test(m[4])) { const w = who1(m[2]), n = NUM[m[1]] || +m[1], pool = { text: t, n };
        push(swaps, { who: w, from: fromOf(m[3], w), to: toOf(m[4], []).map(a => flat(a)), limit: { kind: 'unit', n }, pool, or: t, text: t });
        push(adds, { who: w, not: [], to: toOf(m[5], s.alts).map(a => flat(a)), limit: { kind: 'unit', n }, pool, or: t, text: t }); continue; }
      // ("Up to four Legionaries can each have their boltgun replaced with …", "Up to 2 Raptors can each …": the models by their name)
      // (not "… replaced with 1 combi-weapon, or can be equipped with one of the following:", Chaos Bikers: read above)
      if ((m = /^Up to (\d+|two|three|four|five) (?!.*\bmodels\b)(.+?) can each have their (.+?) replaced with (.+)$/.exec(tt)) && !/,? or can\b/.test(m[4])) { const w = who1(m[2]); distinct({ who: w, from: fromOf(m[3], w), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[1]] || +m[1] }, text: t }); continue; }
      // ("Up to 3 models can each have their accursed weapon replaced with 1 power fist.", Emperor's Children Chaos Terminators: any model of the
      // unit; "Up to 2 Noise Marines can each replace their sonic blaster with 1 blastmaster.": GW's other verb, the models by their name)
      if ((m = /^Up to (\d+|two|three|four|five) models can each have their (.+?) replaced with (.+)$/.exec(tt)) && !/,? or can\b/.test(m[3])) { distinct({ who: 'model', from: fromOf(m[2], 'model'), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[1]] || +m[1] }, text: t }); continue; }
      if ((m = /^Up to (\d+|two|three|four|five) (?!.*\bmodels\b)(.+?) can each replace their (.+?) with (.+)$/.exec(tt)) && !/,? or can\b/.test(m[4])) { const w = who1(m[2]); distinct({ who: w, from: fromOf(m[3], w), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[1]] || +m[1] }, text: t }); continue; }
      // ("If this unit contains 10 models, up to 2 additional Raptors can each …", "If this unit contains 10 models, one Legionary’s boltgun
      // can be replaced with …": only in a unit of that many models, size)
      if ((m = /^If this unit contains (\d+) models, (?:up to )?(\d+|one|two|three|four) (?:additional )?(.+?)(?:’s (.+?) can be replaced| can each have their (.+?) replaced) with (.+)$/.exec(tt))) { const w = who1(m[3]); distinct({ who: w, from: fromOf(m[4] || m[5], w), to: toOf(m[6], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[2]] || +m[2], size: +m[1] }, text: t }); continue; }
      if (dup) throw new Error('distinct');
      // ("One Legionary’s boltgun can be replaced with …": that many of the models)
      if ((m = /^(One|Two|Three) (.+?)’s (.+?) can be replaced with (.+)$/.exec(tt))) { const w = who1(m[2]); push(swaps, { who: w, from: fromOf(m[3], w), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[1].toLowerCase()] }, text: t }); continue; }
      // GW's newer wording: "The Scout Sergeant can have their Boltgun replaced with 1 Shotgun." (the one model of that line), "1 Deathwatch
      // Veteran model can have their …", "For every 5 models in this unit, 1 Scout model can have their …", "… up to 2 Deathwatch Veteran
      // models can each have their …", "All Eliminator models in this unit can each have their …"
      if ((m = /^The (.+?) can have their (.+?) replaced with (.+)$/.exec(tt))) { push(swaps, { who: m[1], from: fromOf(m[2], m[1]), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: 1 }, text: t }); continue; }
      // ("For every 5 models in this unit, 1 model equipped with a boltgun can have its accursed weapon replaced with 1 power fist. That
      // model’s boltgun cannot be replaced.", Chosen: a swap for a model that has that item after its swaps, need, which it keeps, keep)
      if ((m = /^For every (\d+) models in this unit, (\d+) model equipped with (?:an? |1 )(.+?) can have its (.+?) replaced with (.+?)\. That model’s (.+?) cannot be replaced\.?$/.exec(tt)) && itemName(m[3]) === itemName(m[6])) { push(swaps, { who: 'model', from: fromOf(m[4], 'model'), to: toOf(m[5], s.alts).map(a => flat(a)), need: [itemName(m[3])], keep: [itemName(m[3])], limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      if ((m = /^For every (\d+) models in this unit, (?:up to )?(\d+) (?:(.+?) )?models? can (?:each )?have their (.+?) replaced with (.+)$/.exec(tt))) { const w = m[3] || 'model'; push(swaps, { who: w, from: fromOf(m[4], w), to: toOf(m[5], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      if ((m = /^Up to (\d+) (.+?) models can each have their (.+?) replaced with (.+)$/.exec(tt))) { push(swaps, { who: m[2], from: fromOf(m[3], m[2]), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      if ((m = /^All (.+?) models in this unit can each have their (.+?) replaced with (.+)$/.exec(tt))) { push(swaps, { who: m[1], from: fromOf(m[2], m[1]), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      // (and "its", "1 Combat Servitor model can have its 1 phosphor blaster replaced with 1 meltagun.", the Adeptus Mechanicus' Servitor Battleclade)
      if ((m = /^(\d+) (.+?) models? can have (?:their|its) (.+?) replaced with (.+)$/.exec(tt))) { push(swaps, { who: m[2], from: fromOf(m[3], m[2]), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      // ("This unit can be equipped with 1 Watcher in the Dark": one, on the unit, New Recruit's selection on the unit; "For every 5 models in
      // this unit, 1 model equipped with a Deathwatch Bolt Rifle can be equipped with 1 Astartes Grenade Launcher": an addition for a model that
      // has that item, need; "If this model is equipped with 1 Neo-volkite Pistol, it can be equipped with 1 Storm Shield (this model’s 1
      // Neo-volkite Pistol cannot be replaced)": the same, the item kept)
      if ((m = /^This unit can be equipped with (\d+|one) (.+?)\.?$/.exec(tt)) && !/ or /.test(tt)) { push(adds, { who: 'model', not: [], to: [[itemName(m[2])]], limit: { kind: 'unit', n: NUM[m[1]] || +m[1] }, text: t }); continue; }
      // ("For every 3 models in this unit, this unit can have 1 Plasmacyte.", the Necrons' Ophydian and Skorpekh Destroyers: wargear of the
      // unit, as "This unit can be equipped with 1 …", n for every <every> models)
      if ((m = /^For every (\d+) models in this unit, this unit can have (\d+|one) (.+?)\.?$/.exec(tt)) && !/ or /.test(tt)) { push(adds, { who: 'model', not: [], to: [[itemName(m[3])]], limit: { kind: 'per', every: +m[1], n: NUM[m[2]] || +m[2] }, text: t }); continue; }
      // ("If this model is not equipped with a tachyon arrow, it can be equipped with 1 resurrection orb.", the Necrons' Overlord: an addition
      // for a model without that item, as "1 Tzaangor not equipped with a herd banner can be equipped with …", not)
      if ((m = /^If this model is not equipped with (?:an? |1 )(.+?), it can be equipped with (.+)$/.exec(tt)) && !/ or can /.test(tt)) { push(adds, { who: one ? lines[0].model : 'model', not: [itemName(m[1])], to: toOf(m[2], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      if ((m = /^For every (\d+) models in this unit, (\d+) model equipped with (?:an? |1 )(.+?) can be equipped with (.+)$/.exec(tt))) { push(adds, { who: 'model', not: [], need: [itemName(m[3])], to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      if ((m = /^If this model is equipped with (?:an? |1 )(.+?), it can be equipped with (.+?) \(this model’s (?:1 )?(.+?) cannot be replaced\)\.?$/.exec(tt)) && itemName(m[1]) === itemName(m[3])) { push(adds, { who: one ? lines[0].model : 'model', not: [], need: [itemName(m[1])], to: toOf(m[2], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      // (and a name ending in "s" with GW's apostrophe alone, "The Sicarian Ruststalker Princeps’ transonic razor and chordclaw can be replaced
      // with …": the line "Sicarian Ruststalker Princeps", its "s" read as the singular's, as sing reads the line's name)
      if ((m = /^(?:This model’s|The (.+?)(?:’s|s’)) (.+?) can be replaced with (.+)$/.exec(t))) { push(swaps, { who: m[1] || (one ? lines[0].model : 'model'), from: fromOf(m[2], m[1] || (one ? lines[0].model : 'model')), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: m[1] ? 'unit' : 'each', n: 1 }, text: t }); continue; }
      if ((m = /^For every (\d+) models in this unit, (\d+) (.+?)’s (.+?) can be replaced with (.+)$/.exec(t))) { push(swaps, { who: m[3] === 'model' ? 'model' : who1(m[3]), from: fromOf(m[4], m[3] === 'model' ? 'model' : who1(m[3])), to: toOf(m[5], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      if ((m = /^For every (\d+) models in this unit, up to (\d+) models can each have their (.+?) replaced with (.+)$/.exec(t))) { push(swaps, { who: 'model', from: fromOf(m[3], 'model'), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      if ((m = /^(?:Any number of (?:(.+?) )?models|All models in this unit) can each be equipped with (.+)$/.exec(t))) { push(adds, { who: m[1] || 'model', not: [], to: toOf(m[2], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      if ((m = /^(?:Any number of (?:(.+?) )?models|All models in this unit) can each have their (.+?) replaced with (.+)$/.exec(t))) { push(swaps, { who: m[1] || 'model', from: fromOf(m[2], m[1] || 'model'), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      // ("Any number of Rubric Marines can each have their inferno boltgun replaced with 1 warpflamer.": the models by their name, each)
      // ("Any number of Havocs can each have their Havoc autocannon or Havoc lascannon replaced with …": whichever of the two the model has,
      // a swap from each, where each is a weapon of the datasheet)
      if ((m = /^Any number of (?!.*\bmodels\b)(.+?) can each have their (.+?) or (.+?) replaced with (.+)$/.exec(t)) && [m[2], m[3]].every(x => weaponNames.includes(itemName(x.replace(/^(?:their|its) /, ''))))) { const w = who1(m[1]);
        for (const f of [m[2], m[3]]) push(swaps, { who: w, from: fromOf(f, w), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      if ((m = /^Any number of (?!.*\bmodels\b)(.+?) can each have their (.+?) replaced with (.+)$/.exec(t))) { const w = who1(m[1]); push(swaps, { who: w, from: fromOf(m[2], w), to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
      if ((m = /^(\d+) (.+?)’s (.+?) can be replaced with (.+)$/.exec(t))) { push(swaps, { who: m[2] === 'model' ? 'model' : m[2], from: fromOf(m[3], m[2] === 'model' ? 'model' : m[2]), to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      if ((m = /^For every (\d+) models in this unit, (\d+) (.+?)(?: models?)? can be equipped with (.+)$/.exec(t))) { push(adds, { who: m[3] === 'model' ? 'model' : m[3], not: [], to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'per', every: +m[1], n: +m[2] }, text: t }); continue; }
      // ("1 Skitarii Ranger equipped with a galvanic rifle can be equipped with one of the following: 1 enhanced data-tether*; 1 omnispex*", with
      // the footnote "* That model’s galvanic rifle cannot be replaced.": an addition for a model that has that item after its swaps, need, the
      // footnote what need holds; read only with that footnote below it, keptStar)
      if ((m = /^(\d+) (.+?) equipped with (?:an? |1 )(.+?) can be equipped with (.+)$/.exec(t)) && !/ or can /.test(t) && lineFor(m[2]).length) { push(adds, { who: m[2], not: [], need: [itemName(m[3])], to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t, starKeeps: itemName(m[3]) }); continue; }
      // ("1 Kommando model can be equipped with 1 Burna.", "1 Tankbusta model can be equipped with one of the following:", the Orks' Kommandos and
      // Tankbustas: the models of that line by their name and "model"; "Up to 2 Kommando models can each be equipped with 1 Kustom Shoota.":
      // up to that many of them, one each)
      if ((m = /^(\d+) (.+?) model can be equipped with (.+)$/.exec(t)) && !/ or can | equipped with .+ can be equipped /.test(t) && lineFor(m[2]).length) { push(adds, { who: m[2], not: [], to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      if ((m = /^Up to (\d+|two|three|four|five) (.+?) models can each be equipped with (.+)$/.exec(t)) && !/ or can /.test(t) && lineFor(m[2]).length) { push(adds, { who: m[2], not: [], to: toOf(m[3], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: NUM[m[1]] || +m[1] }, text: t }); continue; }
      if ((m = /^(\d+) (.+?)(?: (?:that is )?not equipped with (?:an?|1) (.+?))? can be equipped with (.+)$/.exec(t)) && !/ or can /.test(t)) { push(adds, { who: m[2] === 'model' ? 'model' : m[2], not: m[3] ? [itemName(m[3])] : [], to: toOf(m[4], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: +m[1] }, text: t }); continue; }
      // ("1 Tzaangor not equipped with a herd banner can be equipped with 1 brayhorn.": "that is" is optional)
      // ("This model can be equipped with 1 havoc launcher or can replace 1 combi-bolter with 1 havoc launcher.": the add or the swap, one of
      // that item a model)
      if ((m = /^This model can be equipped with 1 (.+?) or can replace (1 .+?) with 1 (.+?)\.?$/.exec(t)) && itemName(m[1]) === itemName(m[3])) { const w = one ? lines[0].model : 'model';
        push(adds, { who: w, not: [], to: [[itemName(m[1])]], limit: { kind: 'each' }, text: t }); push(swaps, { who: w, from: fromOf(m[2], w), to: [[itemName(m[3])]], limit: { kind: 'each' }, text: t }); caps[itemName(m[1])] = 1; continue; }
      // ("For each Helbrute fist this model is equipped with, it can be equipped with one of the following: 1 combi-bolter; 1 heavy flamer":
      // an addition taken once for each of that item the model has, after its swaps: per)
      if ((m = /^For each (.+?) this model is equipped with, it can be equipped with (.+)$/.exec(t))) { push(adds, { who: one ? lines[0].model : 'model', not: [], to: toOf(m[2], s.alts).map(a => flat(a)), limit: { kind: 'each' }, per: itemName(m[1]), text: t }); continue; }
      // ("The Skitarii Ranger Alpha can be equipped with 1 Alpha combat weapon.": that one model of its line)
      if ((m = /^The (.+?) can be equipped with (.+)$/.exec(t)) && !/ or can /.test(t) && lineFor(m[1]).length) { push(adds, { who: m[1], not: [], to: toOf(m[2], s.alts).map(a => flat(a)), limit: { kind: 'unit', n: 1 }, text: t }); continue; }
      if ((m = /^This model can be equipped with (.+)$/.exec(t)) && !/ or can /.test(t)) { push(adds, { who: one ? lines[0].model : 'model', not: [], to: toOf(m[1], s.alts).map(a => flat(a)), limit: { kind: 'each' }, text: t }); continue; }
    } catch (e) {}
    unread.push(t + (s.alts.length ? ' ' + s.alts.join('; ') : ''));
  }
  // (the "*" footnote: each starred alternative at most one a model; the footnote with no star is not read. A star another footnote
  // explains, the Hive Tyrant's "*This model cannot be equipped with both …", is that footnote's)
  if (starNote && starred.size) for (const x of starred) caps[x] = 1; else if (starNote) unread.push('* Maximum 1 per model.');
  // (an addition that needs an item, its alternatives starred, with no "* That model’s … cannot be replaced." below it: not read)
  for (const a of adds) if (a.starKeeps && !keptStar.has(a.starKeeps)) { unread.push(a.text); a.bad = true; }
  // a swap's or add's model: a line of the datasheet (by GW's name, in the singular), or any model ("model")
  for (const x of swaps.concat(adds)) {
    // (a choice with nothing to choose, its alternatives not read: unread, never an empty swap)
    if (!x.to.length || x.to.some(t => !t.length)) { unread.push(x.text); x.bad = true; continue; }
    if (x.who === 'model') { x.lines = lines.map(l => l.model); continue; }
    const ls = lineFor(x.who); if (!ls.length) { unread.push(x.text); x.bad = true; continue; }
    x.lines = ls.map(l => l.model);
  }
  const ok = x => !x.bad;
  const clean = x => { const o = { lines: x.lines, from: x.from, to: x.to, limit: x.limit, text: x.text }; if (!x.from) delete o.from; if (x.not && x.not.length) o.not = x.not; if (x.need && x.need.length) o.need = x.need; if (x.per) o.per = x.per; if (x.pool) o.pool = x.pool; if (x.keep) o.keep = x.keep; if (x.or) o.or = x.or; return o; };
  const loadout = { lines: lines.map(l => Object.assign({ model: l.model, names: l.names, default: l.default }, l.wargear.length ? { wargear: l.wargear } : {})), swaps: swaps.filter(ok).map(clean), adds: adds.filter(ok).map(clean) };
  if (Object.keys(caps).length) loadout.caps = caps;
  if (excl.length) loadout.excl = excl;
  if (unread.length) loadout.unread = unread;
  if (later.length) loadout.later = later;
  // ---- the composition builder.js checks: GW's lines, a line New Recruit holds as several entries a group of them
  const composition = [];
  for (const c of comp) {
    const l = lines.find(x => x.model === c.model);
    if (l.names.length === 1) { composition.push({ model: c.model, min: c.min, max: c.max }); continue; }
    const g = (c.min === c.max ? c.min : c.min + '-' + c.max) + ' ' + (c.gw || c.model);
    for (const nm1 of l.names) composition.push({ model: nm1, min: 0, max: c.max, group: g, groupMin: c.min, groupMax: c.max });
  }
  // ---- options: every item GW names for a line, and the unit's (an add for any model, which New Recruit holds on the unit)
  const options = [];
  for (const l of lines) {
    const names = [].concat(l.default, l.wargear || [], ...loadout.swaps.filter(x => x.lines.includes(l.model)).flatMap(x => x.to), ...loadout.adds.filter(x => x.lines.includes(l.model)).flatMap(x => x.to));
    const ch = names.filter((x, i, a) => a.indexOf(x) === i).map(x => ({ name: x }));
    for (const nm1 of l.names) if (ch.length) options.push({ on: nm1, choices: ch.map(x => Object.assign({}, x)) });
  }
  const unitAdds = [...new Set(loadout.adds.flatMap(x => x.to).flat())].filter(x => !weaponNames.includes(x));
  if (unitAdds.length && lines.length > 1) options.push({ on: 'unit', choices: unitAdds.map(x => ({ name: x })) });
  return { composition, options, loadout, sing };
};
module.exports.sing = sing;
