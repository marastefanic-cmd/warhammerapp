#!/usr/bin/env node
/* verify/evidence.js: the gate step "evidence": every box of data.js BOXES is made by script from GW's words, and stands on them.

   The boxes are data.js BOXES (verify/effects-migrate.js --write: verify/effects-extract.js over every rule, ability and stratagem of
   the lists; effects.js the catalogue); a unit's lines under its weapons, its "When targeted" lines and the lines under its profile are
   placed from them (app.html unitMods, defenceItems, statLines). (They were the retired Damage tab's boxes too, until 19 Dec 2026.) No AI
   and no hand-written reading decides a box: which boxes a unit has comes from the database (its rules, its abilities, the other units
   of the list, the stratagems whose TARGET it meets), what a box does from the words. This step checks:

     G1  every effect and condition of every box is in the catalogue (effects.js FX, COND), its value in the effect's domain
     G2  every quote (and the line it continues) is a verbatim sentence of its source's GW text
     G3  every effect's own words are in its quote (or the line the quote completes): the catalogue's patterns find it there
     G4  completeness: every effect the patterns find in a source's sentences (not about attacks against the unit, not an enemy's) is
         in one of its boxes, or listed as not counted (a rare mechanic, effects.js NC, or a fixed reason)
     G5  every condition stands on its words: a catalogue condition's pattern in the quote or its line; the target's keywords and a
         reach's keywords are literal keywords of the lists in the source's text; a weapon a box names is a weapon of a unit with the
         source; "while this model is leading a unit" in a quote means its box says it
     G6  no Damage-tab reading field is left in data.js (calc, always, oneModel, dice, follow, onDeath on attack readings; calcMods,
         calcNc, both, limit on rules) and app.html's Damage tab reads no rule's words at run time (no dmEffects, no extractor, no
         note / when / calc of a reading)
     G7  data.js BOXES is exactly what the words give (node verify/effects-migrate.js --write)
     G9  the classes the extractor once got wrong (the review of the catalogue merge, result-catalog-merge.json): no box for the
         enemy's attacks (a sentence, or a list's line, about attacks against the unit); no kind from a phase named only in a duration
         ("until the end of your next Fight phase"); no box with a restriction to some targets ("attacks that target a hidden unit",
         "targets a unit that is Battle-shocked") and no condition on its target; no box for its own unit's attacks in a stratagem used
         after that unit attacked ("has shot"); each check bites on the boxes it was written for
     (G8, a calc-test case for every catalogue effect, and the five groups of the Damage tab went with the Damage tab, 19 Dec 2026)
     sources    for every list × unit, the army, unit and other-units sources of its lines are those the database gives
     targets    every stratagem of the lists has a TARGET the closed patterns read (verify/derive.js stratNeeds, with this file's
                closed additions), its needs (what the app's canTarget reads) are what that TARGET says, and for every list × unit the
                stratagems shown are exactly those whose needs its keywords meet; one tag broken on purpose must make it fail (bite)

     node verify/evidence.js     the gate step; writes verify/out/evidence.json */
'use strict';
const fs = require('fs'), path = require('path');
const { ROOT, loadData } = require('./lib');
const E = require('../effects.js');
const X = require('./effects-extract');
const M = require('./effects-migrate');
const Dv = require('./derive');

// (the lists as the app's own code has them: verify/app-node.js, so a unit is one the app's canTarget knows)
const dm = require('./app-node')();
const D = dm.D, V = Dv.vocab(D), fails = [], stats = {};
const fail = (g, where, what) => fails.push(g + ' ' + where + ': ' + what);
const flat = s => X.plainCase(s).toLowerCase();
const T = M.build(D), S = M.sources(D);

// ---- G1, G2, G3, G5 over every box ----
const boxesOf = o => (o.b || []).flatMap(b => b.pick ? b.pick.map(p => Object.assign({ pill:true, parent:b }, p, { kind:b.kind, scope:b.scope, reach:b.reach, on:(b.on || []).concat(p.on || []), lead:p.lead || b.lead })) : [b]);
const domOk = (id, p) => { const f = E.FX[id]; if(!f) return false; if(f.dom === 'anti') return /^(?:NON-)?[A-Z][A-Z /-]* \d\+$/.test(String(p)); return f.dom.some(x => String(x) === String(p)); };
let nBox = 0, nPill = 0;
for(const [key, o] of Object.entries(T)){
  const src = S.get(key), text = flat((src.table ? M.ruleText(src) : src.text || '') + (src.tagText ? '\n' + src.tagText : '')), where = key + ' ' + o.n;
  for(const b of boxesOf(o)){
    if(b.pill) nPill++; else nBox++;
    // G1
    for(const [id, p] of b.fx || []) if(!domOk(id, p)) fail('G1', where, 'effect ' + id + ' ' + JSON.stringify(p) + ' not in the catalogue or its domain');
    for(const [id] of b.on || []) if(!E.COND[id]) fail('G1', where, 'condition ' + id + ' not in the catalogue');
    // G2: verbatim (the lines of a bullet list, each)
    for(const q of String(b.quote || '').split('\n').concat(b.lead ? b.lead.split('\n') : [])) if(!text.includes(flat(q).replace(/\s*\.\s*$/, ''))) fail('G2', where, 'not GW’s words: “' + q.slice(0, 80) + '”');
    // G3: the effects are the quote's (or the line's it completes)
    const qn = E.norm(b.quote), found = String(b.quote).split('\n').map(q => q.replace(/^-\s+/, '')).flatMap(q => X.findFx(E.norm(q)).fx.concat(b.lead ? X.findFx(E.norm(b.lead + ' ' + q)).fx : []));
    for(const [id, p] of b.fx || []) if(!found.some(([i2, p2]) => i2 === id && String(p2) === String(p))) fail('G3', where, id + ' ' + p + ' is not in its quote “' + String(b.quote).slice(0, 80) + '”');
    // G5: conditions on their words
    const ctxT = E.norm([b.quote, b.lead || '', src.when || '', src.target || '', src.table ? M.ruleText(src) : src.text || '', src.tagText || '', src.tag || '', src.pickOf ? src.pickOf.text : ''].join(' '));
    for(const [id, p] of b.on || []){
      const c = E.COND[id]; if(!c) continue;
      if(c.pats.length && !c.pats.some(re => re.test(ctxT))) fail('G5', where, 'condition ' + id + ' has no words in its source');
      if(id === 'targetKw') for(const k of [].concat(p.any || [], p.all || [], p.none || [])) if(!text.includes(String(k).replace(/^Faction: /, '').toLowerCase().replace(/s$/, ''))) fail('G5', where, 'the target keyword ' + k + ' is not in its words');
      if(id === 'q' && !text.includes(flat(p).toLowerCase())) fail('G5', where, 'quoted condition not verbatim: ' + p);
      // (the target's keywords as GW prints them, said: its words; a keyword printed otherwise, "BEASTS", is said so, never as the keyword)
      if(id === 'targetKw' && p.said && !text.includes(flat(p.said).toLowerCase())) fail('G5', where, 'the target words said are not GW’s: ' + p.said);
      if(id === 'targetKw' && !p.said) for(const k of [].concat(p.any || [], p.all || [], p.none || [])) if(new RegExp('\\b' + String(k).replace(/^Faction: /, '').toLowerCase() + 's\\b').test(text) && !new RegExp('\\b' + String(k).replace(/^Faction: /, '').toLowerCase() + '\\b').test(text)) fail('G5', where, 'GW prints ' + k + ' in the plural and the box says it singular (no said)');
      if(id === 'anyOf') for(const x of [].concat(p)) if(!text.includes(flat(x).toLowerCase())) fail('G5', where, 'a condition of the list not verbatim: ' + x);
    }
    if(/\[[A-Za-z0-9 -]+:\s*(?:non-)?[A-Za-z][^\]]*\]/.test(String(b.quote)) && (b.fx || []).length && !(b.on || []).some(x => x[0] === 'targetKw')) fail('G5', where, 'a weapon ability for some targets only (“[X: KEYWORD]”) and no target keyword condition');
    if(/\bwhile this (?:model|unit) is leading a unit\b/.test(E.norm(b.quote)) && !(b.on || []).some(x => x[0] === 'leading')) fail('G5', where, '"while this model is leading a unit" and no leading condition');
    for(const k of [].concat(((b.reach || {}).all) || [], ((b.reach || {}).any) || [], ((b.reach || {}).none) || [])) if(!text.includes(String(k).replace(/^Faction: /, '').toLowerCase().replace(/s$/, ''))) fail('G5', where, 'reach keyword ' + k + ' is not a literal keyword of its words');
    const sc = b.scope || {};
    // (a weapon keyword it excludes: its quote's "(excluding X weapons)", X that keyword)
    // (or the words' alternative for attacks that have it, "Or: If that attack already has [CLEAVE], +1 to the value of that [CLEAVE]" (Mow 'Em
    // Down): the box, that weapon ability itself, is for attacks without it)
    const altKw = (/\bor: if that attack already has \[([a-z][a-z -]*?)\], \+1 to the value of that \[\1\]/.exec(text) || [])[1];
    if(sc.wkwNot && ((X.weaponExcl(E.norm(b.quote)) || {}).kw !== sc.wkwNot) && !(altKw && altKw.toUpperCase() === sc.wkwNot && (b.fx || []).length && b.fx.every(([id, p]) => new RegExp('^\\[' + altKw + '\\b', 'i').test(E.FX[id].label(p))))) fail('G5', where, 'scope wkwNot ' + sc.wkwNot + ' is not its quote\'s “(excluding … weapons)”');
    if(sc.weapon && src.type !== 'strat' && !E.norm(b.quote).includes('attack with a ' + sc.weapon) && !E.norm(b.quote).includes('attack with an ' + sc.weapon) && !src.weapons.some(w => String(w).toLowerCase().replace(/[’']/g, "'").startsWith(sc.weapon) || String(w).toLowerCase().split(/\s+/)[0] === sc.weapon.split(/\s+/)[0])) fail('G5', where, 'weapon ' + sc.weapon + ' is no weapon of a unit with it');
  }
  for(const x of o.nc || []) if(!text.includes(flat(x.quote).replace(/\s*\.\s*$/, ''))) fail('G2', where, 'not counted, not GW’s words: “' + x.quote.slice(0, 80) + '”');
  // (and its words that change a characteristic no stat box counts: GW's, a characteristic its words name)
  for(const x of o.snc || []){ if(!flat(src.type === 'strat' ? src.effect : (src.table ? M.ruleText(src) : src.text || '')).includes(flat(x.quote).replace(/\s*\.\s*$/, ''))) fail('G2', where, 'stat words not counted, not GW’s words: “' + x.quote.slice(0, 80) + '”');
    if(!X.statWords(E.norm(x.quote)).includes(x.stat)) fail('G2', where, 'stat words not counted: ' + x.stat + ' is not in “' + x.quote.slice(0, 80) + '”'); }
}
stats.boxes = nBox; stats.picks = nPill; stats.sources = Object.keys(T).length;
// ---- G9: the classes the extractor once got wrong ----
function g9(b, src){
  const bad = [], lines = String(b.quote || '').split('\n').map(q => E.norm(q.replace(/^-\s+/, '')));
  if(lines.some(n => X.DEFENCE.some(re => re.test(n)) && !X.enemyState({ lead:b.lead, prevS:b.prevS }, n)) || (b.lead && X.defenceLead({ bullet:true, lead:b.lead }))) bad.push('about the enemy\'s attacks (or attacks against the unit), not this unit\'s');
  const all = E.norm([b.quote, b.lead || '', src.when || '', src.target || '', String(src.text || '').split('\n')[0]].join(' '));
  if((b.kind === 'melee' || b.kind === 'ranged') && new RegExp(X.DURATION_RE.source).test(E.norm(b.quote)) && !X.kindOf(all)) bad.push('kind ' + b.kind + ' from a phase named only in how long it lasts');
  for(const n of lines) if(X.TARGET_RESTR.test(n) && !X.hasTargetCond(b.on, n)) bad.push('a restriction to some targets (“' + X.TARGET_RESTR.exec(n)[0] + '”) and no condition on its target');
  if(!b.reach && lines.some(n => X.afterAttack(src, n))) bad.push('its unit has already attacked (WHEN “' + X.plainCase(src.when) + '”): not for its own attacks');
  return bad;
}
for(const [key, o] of Object.entries(T)){ const src = S.get(key); for(const b of boxesOf(o)) for(const why of g9(b, src)) fail('G9', key + ' ' + o.n, why); }
// (counted boxes and not-counted words in one source: the Damage tab's check that it listed both went with it, 19 Dec 2026; a unit's lines
// under its weapons show both, verify/lines.js)
// (bites: each check fails the box it was written for, as the extractor once made it)
{ const strat = (when, target, effect) => ({ type:'strat', when, target, effect });
  const BITES = [
    ['Shield of Honour', { quote:'-1 to **hit rolls**.\n-1 to **wound rolls**.', fx:[['hit', -1], ['wound', -1]], on:[], kind:'melee', lead:'When an enemy model **engaged** with your unit selects targets, if that enemy model does not select your unit as the target of all of its attacks, that enemy model’s attacks have:' }, strat('Start of the Fight phase.', 'One friendly unit.', '')],
    ['Enfilading Emergence', { quote:'Until the end of your next Fight phase, weapons equipped by models in your unit have the **[SUSTAINED HITS 1]** and **[IGNORES COVER]** abilities.', fx:[['sus', '1'], ['ignoresCover', true]], on:[], kind:'melee' }, strat('End of your Movement phase.', 'One **TYRANIDS** unit from your army that was set up as Reinforcements this turn.', '')],
    ['Counterpredation', { quote:'Your unit’s attacks that target a **hidden** unit have +1 **S** and **AP**.', fx:[['s', 1], ['ap', 1]], on:[], kind:'melee' }, strat('Fight phase.', 'One unit.', '')],
    ['Draught of Terror', { quote:'In addition, until the end of the phase, each time such a weapon targets a unit that is **Battle-shocked**, you can re-roll the **Wound roll**.', fx:[['rrWound', true]], on:[], kind:'all' }, strat('Your Shooting phase or the Fight phase.', 'One unit.', '')],
    ['Psy-Chaff Volley', { quote:'Attacks that target a **prosecuted** unit have +1 **AP**.', fx:[['ap', 1]], on:[['q', 'that target a prosecuted unit']], kind:'ranged' }, strat('Your Shooting phase, when a friendly **PROSECUTOR SQUAD** unit has shot.', 'That **PROSECUTOR SQUAD** unit.', '')]
  ];
  let bit = 0;
  for(const [name, b, src] of BITES){ if(g9(b, src).length) bit++; else fail('G9', 'bite', 'the box once made for ' + name + ' passes G9'); }
  stats.g9Bites = bit + ' of ' + BITES.length; }
// G1 (the schema): a box, a pick, a scope, a limit, a part, a source carry the fields the script writes and no other (a hand note on a box
// fails), in what the words give (T) and in data.js BOXES alike
// (d, dnc, dreach: the defence side, held by verify/defence.js D1; st, the stat boxes, by verify/lines.js LS)
{ const SRC_KEYS = new Set(['b', 'n', 'reach', 'nc', 'both', 'embarked', 'played', 'riled', 'd', 'dnc', 'dreach', 'st', 'snc', 'ox']), BOX_KEYS = new Set(['quote', 'fx', 'on', 'kind', 'lead', 'scope', 'reach', 'mark', 'lasts', 'opt', 'pick', 'tableRows', 'limit', 'part', 'notSelf', 'pool', 'excl']),
    PICK_KEYS = new Set(['name', 'fx', 'quote', 'on', 'lead', 'part']), SCOPE_KEYS = new Set(['models', 'weapon', 'part', 'wkw', 'wkwNot']), LIMIT_KEYS = new Set(['n', 'what']),
    PART_KEYS = new Set(['on', 'fx', 'quote']), NC_KEYS = new Set(['quote', 'why', 'atk']), BOTH_KEYS = new Set(['names', 'quote', 'reach', 'mark', 'opt', 'lasts']);
  const extra = (o, keys) => Object.keys(o || {}).filter(k => !keys.has(k));
  for(const [name, TT] of [['the words', T], ['data.js BOXES', D.boxes || {}]]) for(const [key, o] of Object.entries(TT)){ const where = key + ' ' + (o.n || '') + ' (' + name + ')';
    const bad = [];
    bad.push(...extra(o, SRC_KEYS));
    for(const b of o.b || []){ bad.push(...extra(b, BOX_KEYS), ...extra(b.scope, SCOPE_KEYS), ...extra(b.limit, LIMIT_KEYS), ...extra(b.part, PART_KEYS));
      for(const p of b.pick || []) bad.push(...extra(p, PICK_KEYS), ...extra(p.part, PART_KEYS)); }
    for(const x of o.nc || []) bad.push(...extra(x, NC_KEYS));
    // (ox: a sentence that changes no value, its quote GW's words and the mechanic it is instead, verify/effects-extract.js otherOf)
    for(const x of o.ox || []){ bad.push(...extra(x, new Set(['quote', 'why']))); const src = S.get(key);
      if(src && !flat([src.text || '', src.effect || ''].concat((src.table || []).map(r => r.join(' '))).join(' ')).includes(flat(x.quote).replace(/\s*\.\s*$/, '').replace(/^\*|\*$/g, ''))) bad.push('ox: not GW’s words'); }
    for(const x of o.both || []){ bad.push(...extra(x, BOTH_KEYS)); if(!flat(S.get(key) ? S.get(key).text || '' : '').includes(flat(x.quote).replace(/\s*\.\s*$/, ''))) bad.push('both: not GW’s words'); }
    if(bad.length) fail('G1', where, 'fields no script writes: ' + [...new Set(bad)].join(', ')); } }

// ---- G4: every effect the sentences state is in a box (or not counted) ----
for(const [key, src] of S){
  const o = T[key] || {}, have = boxesOf(o).flatMap(b => (b.fx || []).concat(b.part ? b.part.fx : [])).map(([i, p]) => i + ':' + p).concat((o.b || []).flatMap(b => b.pick ? b.pick.flatMap(p => (p.part ? p.part.fx : [])) : []).map(([i, p]) => i + ':' + p));
  const ncQ = (o.nc || []).map(x => E.norm(x.quote));
  let defPrev = false;
  for(const u of X.unitsOf(src)){
    const n = E.norm(u.s);
    // (about attacks against the unit, or an enemy's, and a sentence continuing one: "If that Battle-shock test was failed, … as well")
    if(X.DEFENCE.some(re => re.test(n)) || X.defenceLead(u) || (defPrev && (/^if\b/.test(n) || /\bas well\.?$/.test(n)))){ defPrev = true; continue; }
    defPrev = false;
    if(/\b\d+" a[\dd]+ (?:bs|ws)\d\+|\bmelee a[\dd]+ ws\d\+/.test(n)) continue;    // a weapon's profile line
    if(src.type === 'strat' && /\bthat was just destroyed\b/.test(E.norm(src.target))) continue;
    if(ncQ.some(q => q.includes(n.slice(0, 40)))) continue;
    if(/\bselect one (?:visible )?enemy unit\b/.test(E.norm(u.prevS || '')) && /\b(?:models in that unit|that unit's)\b/.test(n) && !/\btargets? that (?:enemy )?unit\b/.test(n)) continue;
    if(X.enemyLeadThat(u, n)) continue;   // (a bullet about the attacks of the enemy unit its line names: the defence side)
    // (a sentence reader 1 holds as an enemy unit's attacks made worse, a defence box of its words with foe: the defence side, "That unit must
    // take a Leadership test: if that test is passed, …, each time a model in that unit makes an attack, subtract 1 from the Hit roll" (Lord of Machines))
    if((o.d || []).some(b => b.foe && E.norm(b.quote) === n)) continue;
    for(const [id, p] of X.findFx(n).fx) if(!(src.type === 'core' && src.wkw && E.FX[id] && E.FX[id].label(p) === '[' + src.wkw + ']') && !have.includes(id + ':' + p) && !have.some(h => h.startsWith(id + ':'))) fail('G4', key + ' ' + src.name, id + ' ' + p + ' in “' + u.s.slice(0, 90) + '” is in no box');
  }
}

// ---- G6: no Damage-tab reading field left; the Damage tab reads no words ----
const RETIRED_R = ['calc', 'always', 'oneModel', 'dice', 'follow', 'onDeath'], RETIRED_RULE = ['calcMods', 'calcNc', 'both', 'limit'];
// (the readings these fields were on, mods, aura, mod, parts[].mod, are retired: verify/lines.js L1)
for(const f of Object.values(D.factions)){
  for(const r of (f.armyRules || []).concat(Object.values(f.detachments || {}).flatMap(d => (d.rule ? [d.rule] : []).concat(d.moreRules || []))))
    for(const k of RETIRED_RULE) if(r[k] !== undefined && !(k === 'limit' && typeof r[k] === 'string')) fail('G6', f.name + ' · ' + r.name, 'keeps ' + k);
}
for(const s of D.coreStratagems) if(s.calcMods) fail('G6', 'Core · ' + s.name, 'keeps calcMods');
{ const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  // (the damage calculator and the sources of a unit's lines, up to the rules questions: the calculator reads no rule at all, the sources
  // only by the key hash; the retired Damage tab's code was here until 19 Dec 2026)
  const dm = (html.split('/* ---------- screen: damage (the calculator) ----------')[1] || '').split('/* ---------- rules questions (Claude)')[0];
  if(!dm.includes('function dmSources(')) fail('G6', 'app.html', 'the calculator\'s section and the sources of a unit\'s lines are not found between their markers');
  // (but the code that only shows GW's words, a quote: dmQuoteOf, and a quote: '“' + … built for display)
  const dmNoQuote = dm.split('\n').filter(l => !/^const dmQuoteOf\b/.test(l) && !/\bquote:'“' \+/.test(l) && !/text:'“' \+ dmQuoteOf\(/.test(l)).join('\n');
  // (and a rule's words read at all: only by the key hash, DM_KEY and the texts it hashes, and by code that shows them)
  { const keyCode = /^const (?:DM_KEY|dmStratText|dmRuleText|dmCoreText)\b/;
    // (the exempt pieces are taken out of the line and what is left is tested: a read beside them still fails)
    const SHOW = [/\besc\((?:x|r|s)\.text\)/g, /\bdmQuoteOf\([^()]*(?:\([^()]*\)[^()]*)*\)/g, /\bquote:'“' \+ ab\.text\.split\('\. '\)\[0\]/g, /\bk = L\.id \+ '\|' \+ ab\.name \+ '\|' \+ ab\.text\b/g,
      /\btext:(?:ab|s)\.text\b/g, /\btext:dmStratText\(s\)/g, /\btext:dmRuleText\(r\)/g];
    const rest = l => SHOW.reduce((t, re) => t.replace(re, ' '), l);
    const bad = dm.split('\n').filter(l => !keyCode.test(l.trim()) && /\b(?:ab|r|s|x|S\.ab|S\.s|S)\.(?:text|effect|target(?!\.)|when|restrictions)\b/.test(rest(l)));
    if(bad.length) fail('G6', 'app.html', 'the Damage tab reads a rule’s words outside the key hash and its display: ' + bad.map(l => l.trim().slice(0, 80)).join(' | ')); }
  if(/\bdmEffects\b|\bdmScope\b|\bdmByHand\b|WH_EFFECTS\.norm\b|\.extract\(/.test(dm)) fail('G6', 'app.html', 'the Damage tab reads a rule’s words at run time (dmEffects, dmScope, dmByHand, the extractor)');
  for(const [re, what] of [[/\bm\.note\b/, 'a reading’s note'], [/\bm\.when\b/, 'a reading’s when'], [/\bm\.calc\b/, 'a reading’s calc'], [/\.calcMods\b/, 'calcMods'], [/\b(?:au|u|x|src)\.(?:mods|aura|shield|readOf|calcDef|defCalc)\b/, 'a unit’s readings (mods, aura, shield, calcDef, defCalc)'], [/\.damaged\b|\bab\.embarked\b/, 'an ability’s damaged or embarked reading'], [/\.(?:test|exec|match|matchAll|search|replace|split|includes|indexOf|startsWith|endsWith|lastIndexOf)\(\s*(?:String\()?[\w.]*\b(?:ab|r|s|S\.ab|S\.s|x|y|m)\.(?:text|effect|target|when)\b|\b(?:ab|r|s|x|y)\.(?:text|effect|target|when)\b[^;\n]*\.(?:match|search|test|exec)\(/, 'a regex over a rule’s words at run time']]) if(re.test(dmNoQuote)) fail('G6', 'app.html', 'the Damage tab reads ' + what);
  if(!/<script src="effects\.js"><\/script>/.test(html)) fail('G6', 'app.html', 'effects.js is not loaded'); }

// ---- G7: BOXES is what the words give ----
{ const sorted = o => o && Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
  if(JSON.stringify(sorted(D.boxes || null)) !== JSON.stringify(sorted(JSON.parse(JSON.stringify(T))))) fail('G7', 'data.js', 'BOXES is not what the words give: node verify/effects-migrate.js --write'); }

// ---- the stratagems by TARGET ----
// the closed TARGET patterns: verify/derive.js stratNeeds, with struck-out words dropped (errata), "Unit" in any case, "Your **X**."
// as one X unit from your army, "One **A** or **B C** unit" with each bold run one keyword, "(excluding **A B** units)" a bold run one
// keyword when its words are not each one
const titleCase = s => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const spanKw = span => { const w = span.trim(), all = Dv.tokens(V, w); return all.length && all.every(k => V.get(String(k).replace(/^Faction: /, '').toLowerCase())) ? all : [titleCase(w)]; };   // (a keyword no unit of the faction has, Wahapedia's struck MONSTER: its own word)
function targetNeeds(s){
  let t = String(s.target).replace(/~~([^~*]+)~~/g, '**$1**').replace(/~~/g, '').replace(/\bUnit\b/g, 'unit').replace(/^Your (\*\*[^*]+\*\*)\.?$/, 'One $1 unit from your army.');
  const s2 = Object.assign({}, s, { target:t });
  let r = Dv.stratNeeds(V, s2);
  const first = t.split(/(?<=\.)\s+/)[0];
  let m;
  if(r.how === 'none' && (m = /^One ((?:\*\*[^*]+\*\*)(?:\s+or\s+\*\*[^*]+\*\*)+) units? from your army\b/.exec(first))){
    const spans = [...m[1].matchAll(/\*\*([^*]+)\*\*/g)].map(x => x[1]);
    r = { how:'explicit', needs:{ all:[], any:spans.map(x => spanKw(x)).map(ks => ks.length === 1 ? ks[0] : null), none:[] }, reasons:[{ rule:'closed: one bold run each', match:m[0] }] };
    if(r.needs.any.some(x => !x)) r = { how:'none', reasons:[{ rule:'unparsed', match:first }] };
  }
  // "Up to two **SICARIAN** units from your army, or one **SKITARII INFANTRY** or **SKITARII MOUNTED** unit from your army." (Programmed
  // Withdrawal): two alternatives, each read alone as a TARGET of its own; the union is the second where every datasheet of the database the
  // first selects the second selects too (every SICARIAN datasheet is SKITARII INFANTRY), else not read
  if(r.how === 'none' && (m = /^Up to (?:two|three) (.+?) units from your army, or one (.+?) unit from your army\.$/.exec(first))){
    const one = x => targetNeeds({ target:'One ' + x + ' unit from your army.' }), A = one(m[1]), B2 = one(m[2]);
    const meets = (n, kw) => { const has = k => kw.some(x => x.toLowerCase() === String(k).toLowerCase()); return (n.all || []).every(has) && (!(n.any || []).length || n.any.some(has)) && !(n.none || []).some(has); };
    const rows = Object.values(D.datasheets || {}).map(x => x.kw || []), within = A.how !== 'none' && B2.how !== 'none' && rows.some(kw => meets(A.needs, kw)) && rows.every(kw => !meets(A.needs, kw) || meets(B2.needs, kw));
    r = within ? { how:'explicit', needs:B2.needs, reasons:[{ rule:'closed: alternatives, the first within the second by every datasheet', match:first }] } : { how:'none', reasons:[{ rule:'unparsed', match:first }] };
  }
  // "That enemy unit." (Avenge the Masters!: the enemy unit that destroyed yours): a TARGET that names no unit of yours, so no needs
  // (the stratagem is for any unit of the army; its WHEN says which of yours sets it off)
  if(r.how === 'none' && /^That enemy unit\.$/.test(first.trim()))
    r = { how:'enemy', needs:{ all:[], any:[], none:[] }, reasons:[{ rule:'closed: an enemy unit only', match:first }] };
  // "(excluding **PINK HORRORS** units)": each bold run one keyword; a run whose words the lists keep as keywords of their own (a
  // unit with Pink and Horrors) is a unit with all of them (unless). Not where derive.js cancelled the exclusion across two alternatives
  // by its one exact shape (or-target-cancel: S + K, or S excluding exactly K, is S); any other exclusion among alternatives derive.js
  // leaves unparsed
  // (an exclusion after another unit than the TARGET's own, "One EMPEROR'S CHILDREN TRANSPORT from your army that has one or more TORMENTORS
  // units embarked within it (excluding Battle-shocked units)" (Advance and Claim): that other unit's, not the TARGET's)
  const otherNoun = mx => { const pf = first.replace(/\*\*/g, '').replace(/[’‘]/g, "'"), fu = (r.reasons || []).find(x => x.rule === 'first-unit'), at = fu ? pf.indexOf(fu.match) : -1, ex = pf.indexOf('(excluding');
    return at >= 0 && ex > at && /\b(?:units?|models?)\b/i.test(pf.slice(at + fu.match.length, ex)); };
  if(r.how !== 'none' && !(r.reasons || []).some(x => x.rule === 'or-target-cancel') && (m = /\(excluding ([^)]*)\)/.exec(first)) && !otherNoun(m)){
    const runs = [...m[1].matchAll(/\*\*([^*]+)\*\*/g)].flatMap(x => x[1].split(/\s*\/\s*/)), none = [], unless = [];
    for(const w of runs){ const ks = spanKw(w); if(ks.length > 1 && !/^Faction: /.test(ks[0])) unless.push(ks); else none.push(...ks); }
    if(runs.length){ r.needs.none = none; if(unless.length === 1) r.needs.unless = { all:unless[0] }; else if(unless.length) r = { how:'none', reasons:[{ rule:'unparsed', match:m[0] }] }; } }
  // (alternatives derive.js read without cancelling an exclusion, or-target-cancel, while the first sentence has one: an exclusion
  // derive.js did not see, further than it reads from the unit; laid over the union it would drop an alternative: not read)
  if(r.how !== 'none' && (r.reasons || []).some(x => x.rule === 'or-target') && !(r.reasons || []).some(x => x.rule === 'or-target-cancel') && /\(excluding\b/i.test(first))
    r = { how:'none', reasons:[{ rule:'unparsed', match:'alternatives with an exclusion derive.js does not read: ' + first.replace(/\*\*/g, '').slice(0, 90) }] };
  return r;
}
const allStrats = [];
for(const [fk, f] of Object.entries(D.factions)) for(const d of Object.values(f.detachments || {})) for(const s of d.stratagems || []) allStrats.push({ s, fk, where:f.name + ' · ' + d.name + ' · ' + s.name });
for(const s of D.coreStratagems) allStrats.push({ s, fk:null, where:'Core · ' + s.name });
// (a keyword every unit of the faction's lists has, its Faction keyword, says nothing about which of them: compared without it, as
// verify/derive.js compares)
// (a faction no list of the owner's has: every datasheet of its catalogue)
const everyKw = fk => { if(!fk) return null; let us = D.armies.filter(a => a.faction === fk).flatMap(a => a.units);
  if(!us.length) us = Object.values(D.datasheets || {}).filter(s => s.faction === fk && (s.kw || []).length); if(!us.length) return null;
  return new Set(us[0].kw.map(k => k.toLowerCase()).filter(k => us.every(u => u.kw.some(x => x.toLowerCase() === k)))); };
const parsed = new Map();
let unparsed = 0, differ = 0;
for(const { s, fk, where } of allStrats){
  const r = targetNeeds(s);
  if(r.how === 'none'){ unparsed++; fail('targets', where, 'its TARGET is not read by the closed patterns: “' + X.plainCase(s.target) + '”'); continue; }
  parsed.set(s, r.needs);
  const ev = everyKw(fk), a = JSON.stringify(Dv.canonNeeds(s.needs, ev)), b = JSON.stringify(Dv.canonNeeds(Dv.tidyNeeds(r.needs), ev));
  if(a !== b){ differ++; fail('targets', where, 'needs ' + a + ' but its TARGET says ' + b + ': “' + X.plainCase(s.target) + '”'); }
}
// for every list × unit: the stratagems shown are those its keywords meet (the needs parsed from TARGET); a tag broken on purpose bites
const meets = (n, u) => dm.app.matches(n, u);
let unitsChecked = 0;
const shownOf = (a, u) => new Set(dm.app.inArmy(a, () => dm.app.dmSources(a, u)).filter(x => x.grp === 'strat').map(x => x.s.id));
const wantOf = (a, u) => new Set(dm.app.inArmy(a, () => dm.app.allStratagems()).filter(s => parsed.has(D.coreStratagems.find(c => c.id === s.id) || s) || true).filter(s => { const src = allStrats.find(x => x.s.id === s.id && x.s.name === s.name); const n = src && parsed.get(src.s); return n ? meets(Dv.tidyNeeds(n), u) : false; }).map(s => s.id));
for(const a of D.armies) for(const u of a.units){
  unitsChecked++;
  const sh = shownOf(a, u), want = wantOf(a, u);
  const miss = [...want].filter(x => !sh.has(x)), extra = [...sh].filter(x => !want.has(x));
  if(miss.length || extra.length) fail('targets', a.id + '/' + u.id, 'stratagems shown ≠ by TARGET: missing ' + miss.join(', ') + '; extra ' + extra.join(', '));
}
// sources: for every list × unit, the army, unit and other-units groups have exactly the sources the database gives, worked out here
// from data.js alone: the unit's own abilities (not its Damaged bands) and the core rules of its weapons and Rules line that have boxes;
// the army rules on its Rules line (or a detachment rule of the list gives it: GRANTS; or an army rule of the list whose box reaches it)
// and the detachment rules whose needs it meets; the other units' abilities whose boxes reach it (or GW tags (Aura) and their reach meets)
const hasK = (u, k) => u.kw.some(x => x.toLowerCase() === String(k).toLowerCase());
const meetsN = (n, u) => !n || ((!n.all || n.all.every(k => hasK(u, k))) && (!n.any || !n.any.length || n.any.some(k => hasK(u, k))) && (!n.none || !n.none.some(k => hasK(u, k))) && (!n.unless || !meetsN(n.unless, u)));
const rn = x => String(x).toLowerCase().replace(/[’']/g, "'");
// (a core rule the retired Damage tab played itself, its box the footnotes' only: played; a source with only defence boxes, d / dnc, the
// datasheet's "When targeted" lines: none of these sources')
const boxOf = k => { const o = (D.boxes || {})[k]; return o && !o.played && ['b', 'nc', 'reach', 'both', 'embarked', 'riled'].some(x => x in o) ? o : undefined; };
function wantSources(a, u){
  const F = D.factions[a.faction], dets = a.detachments.map(id => F.detachments[id]).filter(Boolean), detR = dets.flatMap(d => (d.rule ? [d.rule] : []).concat(d.moreRules || []));
  const own = r => (u.rules || []).some(x => rn(x) === rn(r.name)), granted = r => (D.grants || []).some(g => g.type === 'ability' && g.grants === r.name && g.to && meetsN(g.to, u) && detR.some(d => String(g.rule).endsWith('· ' + d.name)));
  const reachB = (o, x) => ((o || {}).b || []).some(b => b.reach && meetsN(b.reach, x));
  const army = new Set(), unit = new Set(), other = new Set();
  for(const r of F.armyRules || []) if(own(r) || granted(r) || (a.units.some(x => (x.rules || []).some(y => rn(y) === rn(r.name))) && reachB(boxOf(M.KEY.rule(r)), u))) army.add(r.name);
  for(const r of detR) if(r.needs && meetsN(r.needs, u)) army.add(r.name);
  // (not a row a rule of the list gives, Knights of Legend's Feel No Pain 6+: the rule is its source, above; builder.js ruleOfRow)
  const RR = require(path.join(ROOT, 'builder.js')).ruleOfRow;
  for(const ab of u.abilities || []) if(!/^Damaged: /i.test(ab.name) && !RR(F, dets, ab, D)) unit.add(ab.name);
  for(const w of [].concat(u.ranged || [], u.melee || [])) for(const k of w.kw || []){ const n = Object.keys(D.rules).find(r => r.toLowerCase() === String(k).toLowerCase()); if(n && boxOf(M.KEY.core(n, D.rules[n]))) unit.add(n); }
  for(const r of u.rules || []){ if(!/\d/.test(r) || D.rules[r]) continue; const t = M.coreText(D, r); if(t && boxOf(M.KEY.core(r, t))) unit.add(r); }
  const ownKeys = new Set((u.abilities || []).map(ab => M.KEY.ability(ab)));
  for(const x of a.units) if(x !== u) for(const ab of x.abilities || []){ const k = M.KEY.ability(ab), o = boxOf(k); if(!o || ownKeys.has(k)) continue;
    if(reachB(o, u) || (/\baura\b/i.test(ab.tag || '') && o.reach && meetsN(o.reach, u))) other.add(ab.name); }
  // (and a stratagem of the list this unit is not the TARGET of but another unit is, its words reaching this unit: Daemonic Fury)
  const strats = allStrats.filter(x => !x.fk || a.faction === x.fk && a.detachments.some(id => (F.detachments[id].stratagems || []).includes(x.s))).map(x => x.s);
  for(const s of strats){ const n = parsed.get(s); if(!n || meetsN(n, u) || !a.units.some(x => x !== u && meetsN(n, x))) continue;
    if(reachB(boxOf(M.KEY.strat(s)), u)) other.add(s.name); }
  return { army, unit, other };
}
let srcBad = 0;
for(const a of D.armies) for(const u of a.units){
  const want = wantSources(a, u), got = { army:new Set(), unit:new Set(), other:new Set() };
  for(const x of dm.app.inArmy(a, () => dm.app.dmSources(a, u))) if(got[x.grp]) got[x.grp].add(x.name);
  for(const g of ['army', 'unit', 'other']){ const miss = [...want[g]].filter(n => !got[g].has(n)), extra = [...got[g]].filter(n => !want[g].has(n));
    if(miss.length || extra.length){ srcBad++; fail('sources', a.id + '/' + u.id + ' ' + g, 'missing ' + miss.join(', ') + '; extra ' + extra.join(', ')); } }
}
stats.sourcesChecked = D.armies.reduce((t, a) => t + a.units.length, 0);
// bite: one stratagem's needs changed on purpose must make the check above fail
{ const a = D.armies[0], u = a.units[0], s = dm.app.inArmy(a, () => dm.app.allStratagems()).find(x => x.needs && Object.keys(x.needs).length && x.src !== 'Core');
  const real = D.factions[a.faction].detachments[a.detachments.find(id => (D.factions[a.faction].detachments[id].stratagems || []).some(y => y.id === s.id))].stratagems.find(y => y.id === s.id);
  const keep = real.needs; real.needs = matches0(keep, u) ? { all:['No Such Keyword'] } : {};
  const bit = [...shownOf(a, u)].includes(s.id) !== [...wantOf(a, u)].includes(s.id);
  real.needs = keep;
  if(!bit) fail('targets', 'bite', 'a stratagem tag broken on purpose (' + s.name + ') went unnoticed');
  stats.bite = bit ? 'a broken tag on ' + s.name + ' is caught' : 'NOT caught'; }
function matches0(n, u){ return dm.app.matches(n, u); }
// fixed cases: an exclusion among a TARGET's alternatives is cancelled only in its one exact shape (derive.js or-target-cancel); any
// other stays unparsed, so the targets check above fails on it (the review of the catalogue merge, result-catalog-merge.json)
{ const tail = ' from your army that have not been selected to fight this phase.';
  const CASES = [
    ['Archagonists', 'One **LEGIONES DAEMONICA SLAANESH MONSTER** unit or up to two **LEGIONES DAEMONICA SLAANESH** units (excluding **MONSTERS**)', { all:['Faction: Legiones Daemonica', 'Slaanesh'] }],
    ['a keyword only one alternative has', 'One **LEGIONES DAEMONICA MONSTER** unit or up to two **LEGIONES DAEMONICA SLAANESH** units (excluding **MONSTERS**)', null],
    ['different keywords besides the excluded one', 'One **LEGIONES DAEMONICA SLAANESH MONSTER** unit or up to two **LEGIONES DAEMONICA KHORNE** units (excluding **MONSTERS**)', null],
    ['an exclusion further from its unit', 'One **LEGIONES DAEMONICA MONSTER** unit or up to two **LEGIONES DAEMONICA SLAANESH** units from your army that are wholly within 6" of each other and of your **WARLORD** (excluding **MONSTERS**)', null],
    ['two keywords excluded', 'One **LEGIONES DAEMONICA SLAANESH MONSTER** unit or up to two **LEGIONES DAEMONICA SLAANESH** units (excluding **MONSTERS** and **VEHICLES**)', null]
  ];
  let ok = 0;
  for(const [name, target, want] of CASES){
    const r = targetNeeds({ name, when:'Fight phase.', target:target + tail, effect:'' });
    const got = r.how === 'none' ? null : JSON.stringify(Dv.canonNeeds(Dv.tidyNeeds(r.needs), null));
    const exp = want && JSON.stringify(Dv.canonNeeds(Dv.tidyNeeds(Object.assign({ any:[], none:[] }, want)), null));
    if(got !== exp) fail('targets', 'fixed case: ' + name, 'its TARGET gives ' + (got || 'unparsed') + ', not ' + (exp || 'unparsed') + ': “' + target + '”'); else ok++;
  }
  stats.targetCases = ok + ' of ' + CASES.length; }
stats.strats = allStrats.length; stats.unparsed = unparsed; stats.needsDiffer = differ; stats.units = unitsChecked;

fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive:true });
fs.writeFileSync(path.join(ROOT, 'verify/out/evidence.json'), JSON.stringify({ stats, fails }, null, 1));
console.log('evidence: ' + (fails.length ? fails.length + ' failure(s); ' : '') + stats.sources + ' sources, ' + stats.boxes + ' boxes and ' + stats.picks + ' picks made by script from GW’s words (G1-G9; ' + stats.g9Bites + ' G9 bites); the army, unit and other-units groups of ' + stats.sourcesChecked + ' units as the database gives them; ' +
  stats.strats + ' stratagems read from their TARGET, shown for ' + stats.units + ' units exactly as their keywords meet it (' + stats.bite + '); ' + stats.targetCases + ' fixed TARGET cases of alternatives with an exclusion');
for(const f of fails.slice(0, 60)) console.log('  FAIL ' + f);
process.exit(fails.length ? 1 : 0);
