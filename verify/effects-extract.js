// verify/effects-extract.js: GW's text of a rule → the Damage tab's boxes, by fixed code only (no AI, no hand-written reading).
//
//   extract(src, ctx) → { boxes:[box], nc:[{ quote, why }], reach }   src: { name, text, table, type ('ability' | 'rule' | 'strat' |
//   'core'), tag }; ctx: { V (verify/derive.js vocab), weapons:[weapon names of the datasheet(s) with the ability] }
//
// A box: { quote (the verbatim sentence of GW's text it reads), lead (the verbatim line it continues, when it has one), fx:[[id, value]]
// (effects.js FX), on:[[id, value]] (effects.js COND), kind ('ranged' | 'melee' | 'all'), scope: { weapon (a weapon's name or the head
// word of its name), wkw (a weapon keyword), wkwNot (a weapon keyword it excludes: "(excluding Extra Attacks weapons)"), models ('model' | 'one' |
// 'char' | 'nonchar'), part (the models of an attached unit it names) }, reach (the friendly units it reaches: { all, any, none }, a rule or another unit's ability), mark ('aura' | 'selected' |
// 'friendly': how it reaches them), notSelf, lasts ('turn' | 'round' | 'battle'), opt (the option of its rule it is), pick:[pill]
// (one of several: each { name, quote, fx, on }), part:{ on, fx } (a part counted only while a fact holds), limit (how many of its
// rule's boxes can be active at once, its words: "up to two") }.
//
// The text is read structurally: its lines, bullets ("- "), the line a bullet list hangs from (ending ":"), options (a table's rows,
// "**Name:**", a line in bold only), "select one of the following" / "Or:" / "select either the X or Y ability" / ", or … instead"
// (a pick), sentences, and a sentence that continues the one before it ("If that attack …, … as well", "… instead"). A sentence is a
// box when the effects.js patterns find an effect in it, unless it is about attacks against the unit (DEFENCE) or an exclusion.
'use strict';
const E = require('../effects.js');
const Dv = require('./derive');
const { FX, COND, NC, CHAR_RE, CH, norm } = E;

// GW's words as said on a box: no bold, plain quotes, case kept
const plainCase = t => String(t == null ? '' : t).replace(/\*\*|~~|__/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
// a stratagem's "Once per battle" chip (limit): exactly where its RESTRICTIONS say it can be used once per battle (verify/lines.js L0 checks
// it; verify/catalog-write.js writes it on a catalogue detachment's stratagems)
const ONCE_PER_BATTLE = /\b(?:cannot use this stratagem more than once per battle|can only use this stratagem once per battle)\b(?! round)/i;
const limitOf = restrictions => ONCE_PER_BATTLE.test(plainCase(restrictions || '')) ? 'Once per battle' : undefined;
// a stratagem's extra-CP chip (cpNote): exactly the parts of its EFFECT GW prints with an extra cost, by two closed patterns: a line "**+1CP** Or: …"
// ("Or: +1CP", Hulking Brutes) and an option "**Into the Fray (+1CP):** …" ("Into the Fray +1CP", Heroic Intervention); none else (verify/lines.js
// L0 checks it; verify/catalog-write.js writes it on a catalogue detachment's stratagems)
const CP_OR = /^(?:-\s+)?\*\*\+(\d)CP\*\* Or:/, CP_OPT = /^(?:-\s+)?\*\*([^*()]+?) \(\+(\d)CP\):\*\*/;
const cpNoteOf = effect => { const out = [];
  for(const l of String(effect || '').split('\n')){ let m; if((m = CP_OR.exec(l.trim()))) out.push('Or: +' + m[1] + 'CP'); else if((m = CP_OPT.exec(l.trim()))) out.push(m[1].trim() + ' +' + m[2] + 'CP'); }
  return out.length ? out.join(' · ') : undefined; };
// attacks against the unit, or an enemy's: not this unit's attacks (the defence side is not in the Damage tab)
// (and "each time an attack targets one of those units from your army", the Adeptus Mechanicus' Baleful Halo: its targets' defence)
const DEFENCE = [/\beach time an? (?:enemy )?(?:ranged |melee |psychic )?attack (?:is made against|targets) (?:this|that|your|the bearer|one of those units from your army)\b/,
  // (not this unit's own attacks: "This unit’s ranged attacks that target that unit have [DEVASTATING WOUNDS]" (Catechism of Fire), "This
  // unit’s attacks that target this unit’s hunted unit" (Purgatus Quarry))
  /(?<!\b(?:this|your) (?:unit|model)'s (?:ranged |melee )?)\b(?:ranged |melee |psychic )?attacks (?:that )?targets? (?:this|your|that) (?:unit|model)\b(?!'s)/, /\ban? (?:enemy )?model makes an attack that targets (?:this|your|that) (?:unit|model)\b/,
  /\bin that enemy unit makes an? (?:\w+ )?attack\b/, /\bis allocated to (?:this|a model in this|the bearer)\b/, /\bselected as the target of an attack\b/, /\bwhen an enemy unit targets this unit\b/,
  /\bwhile an enemy unit\b/, /\benemy unit\b[^.]*?\btargets this (?:model|unit)\b/, /\battacks made against your unit\b/, /\benemy unit's (?:ranged |melee )?weapons have\b/,
  /\benemy (?:model|unit)'s (?:ranged |melee )?attacks have\b/,
  // ("Attacks that target friendly ADEPTUS ASTARTES INFANTRY/MOUNTED units with a S greater than that unit's T have -1 to wound rolls",
  // Dutiful Tenacity: attacks against those units)
  /^(?:ranged |melee )?attacks that target friendly\b/];
// a bullet of a list whose line ends on attacks against the unit, or an enemy's ("… that enemy model's attacks have:" then "- -1 to hit
// rolls."): the defence side too. Only the line's last clause, the one the list completes ("… or when an enemy unit targets this unit,
// you can select one of the following:" is a pick for this unit)
const defenceLead = u => { if(!u.bullet || !/:\s*$/.test(String(u.lead || ''))) return false; const last = norm(u.lead).split(/,\s*|(?<=[.!?])\s+/).pop();
  return DEFENCE.some(re => re.test(last)); };
// a bullet about the attacks of the enemy unit its line names: the line opens "While an enemy unit …:" and the bullet's "that unit" is
// that enemy unit ("While an enemy unit is within 12" of this model, if that unit is Battle-shocked:" then "- Each time a model in that unit
// makes an attack, subtract 1 from the Hit roll.", Psychological Saboteur): the defence side, an enemy unit's attacks made worse (foe); a
// bullet about friendly units' attacks that target it ("Each time a friendly TYRANIDS model makes an attack that targets that unit") is not
const enemyLeadThat = (u, n) => (!!u.bullet && /^while an enemy unit\b/.test(norm(u.lead || '')) && !/\bfriendly\b/.test(norm(u.lead || ''))
  && /\b(?:a model|models) in that unit\b/.test(n) && !/\bfriendly\b|\btargets? that (?:enemy )?unit\b/.test(n)) || stateEnemy(u, n);
// ("Until the start of your next turn, that enemy unit is suppressed. While a unit is suppressed, each time a model in that unit makes an
// attack, subtract 1 from the Hit roll.": the state the sentence before gives an enemy unit, so "that unit" is that enemy unit; "That enemy
// unit is suppressed until the start of your next turn:" then "While a unit is suppressed, that unit's attacks have -1 to hit rolls.",
// Suppression Fire, Domination Fire)
// (a state of more words, "While a unit is covered in Squigs, that unit's attacks have -1 to hit rolls.", the Orks' Squig Barrage)
const stateEnemy = (u, n) => { const m = /^while a unit is ([a-z-]+(?: (?:in|with) [a-z-]+)?),/.exec(n); return !!m && /\b(?:a model|models) in that unit\b|\bthat unit's attacks\b/.test(n) && !/\bfriendly\b/.test(n)
  && new RegExp('\\bthat enemy unit is ' + m[1] + '\\b').test(norm((u.lead || '') + ' ' + (u.prevS || ''))); };
// friendly attacks against an enemy unit in a state the line before gives it ("select one visible enemy unit … That unit is scanned:" then
// "While a unit is scanned, ranged attacks that target that unit can re-roll hit rolls of 1.", Divinator-class Auspexes): the attack side,
// not attacks against this unit
const enemyState = (u, n) => { const m = /^while a unit is ([a-z-]+), (?:ranged |melee )?attacks that target that unit\b/.exec(n); if(!m || !u) return false;
  const t = norm((u.lead || '') + ' ' + (u.prevS || '')); return new RegExp('\\bthat (?:enemy )?unit is ' + m[1] + '\\b').test(t) && /\bselect (?:one|up to one) (?:visible )?enemy unit\b/.test(t); };
const DEF_OF = (u, n) => !enemyState(u, n) && DEFENCE.some(re => re.test(n));
// a sentence that picks one of several ("select one of the following", "select either the X or Y ability")
const PICK_LEAD = /\b(?:select|choose) one of the (?:following|abilities listed below|doctrina imperatives below)\b|\bcan have:$|\bselect one of the following\b/;
// how long it lasts (the Damage tab carries a tick from the shooting into the fight)
const lastsOf = n => /\buntil the end of the battle\b(?! round)/.test(n) ? 'battle' : /\buntil the (?:start of your next (?:command|movement) phase|end of the battle round)\b/.test(n) ? 'round' : /\buntil the end of the turn\b|\bthis turn\b/.test(n) && !/\buntil the end of the phase\b/.test(n) ? 'turn' : '';
// (a phase named only in how long it lasts, "until the end of your next Fight phase", says nothing of which attacks)
// a clause joined by "and, if …" (its own condition): the defence side's boxes split there (defenceOf)
const IF_CUT = /,? and,? (?=if\b)/, IF_CUT_I = /,? and,? (?=if\b)/i;
const DURATION_RE = /\buntil the (?:end|start) of (?:the |your |your opponent's |your next |the next |your opponent's next )?(?:command|movement|shooting|charge|fight) phase\b/g;
// (a characteristic of one kind of attack, "This unit has +1 BS." (Enhanced Senses): BS is the ranged attacks', WS the melee ones')
const kindOf = n0 => { const n = String(n0).replace(DURATION_RE, ' '), r = /\branged (?:attacks?|weapons?)\b|\bshooting phase\b|\bselected to shoot\b|\bshoot\b|\bhas \+\d bs\b/.test(n), m = /\bmelee (?:attacks?|weapons?)\b|\bfight phase\b|\bselected to fight\b|\bfight\b|\bhas \+\d ws\b/.test(n);
  return r && !m ? 'ranged' : m && !r ? 'melee' : r && m ? 'all' : ''; };

// the effects a normalised sentence states: [[id, value]], in its order (each span read once)
function findFx(n){
  let t = ' ' + n.replace(/\(excluding [^)]*\)/g, ' ') + ' ';
  const out = [], at = [];
  const take = (re, f) => { const g = new RegExp(re.source, 'g'); t = t.replace(g, (...m) => { const i = m[m.length - 2]; const r = f(m); if(r) for(const x of [].concat(r)){ out.push(x); at.push(i); } return ' '.repeat(m[0].length); }); };
  // the one-die re-rolls first (their words contain the others'), then the rest by the catalogue
  for(const id of ['oneAny', 'oneEither']) for(const re of FX[id].pats) take(re, () => [[id, true]]);
  take(CHAR_RE, m => { const v = m[1] || m[4] || m[6], l = m[2] || m[3] || m[5]; if(!v || !l) return null; return l.split(/, | and /).map(c => [CH[c], /^d/.test(v) ? v.toUpperCase() : +v]); });
  // "+1 A, WS and S", "+1 A, S and D": one effect for each characteristic (WS / BS: the skill improved)
  take(/\+(\d|d3) ((?:a|s|ap|d|ws|bs)(?:, (?:a|s|ap|d|ws|bs))*(?:,? and (?:a|s|ap|d|ws|bs)))\b/, m => m[2].split(/,? and |, /).map(c => [/^(?:ws|bs)$/.test(c) ? 'skill' : c, /^d/.test(m[1]) ? m[1].toUpperCase() : +m[1]]));
  // "+1 to hit rolls and wound rolls" (Oblivion Knight, Fortis Doctrines), "-1 to …": one effect for each roll (the Hit roll's pattern
  // alone would take "+1 to hit rolls" and leave the Wound roll's unread)
  take(/(\+|(?<=\s)-)(\d) to hit rolls? and (?:the )?wound rolls?\b/, m => { const v = m[1] === '-' ? -m[2] : +m[2]; return [['hit', v], ['wound', v]]; });
  // "a Critical Hit is scored on an unmodified Hit roll of 5+" (Pledges to the Dark Prince's words)
  take(/\ba critical hit is scored on an unmodified hit roll of (\d)\+/, m => [['critHit', +m[1]]]);
  for(const [id, f] of Object.entries(FX)){
    if(id === 'oneAny' || id === 'oneEither') continue;
    f.pats.forEach((re, i) => { const ng = new RegExp(re.source + '|').exec('').length - 1; take(re, m => { const raw = ng ? m[1] : undefined; let p = raw === undefined ? true : f.str ? (/^d/.test(raw) ? raw.toUpperCase() : raw.replace(/\+$/, '+').toUpperCase()) : /^d/.test(raw) ? raw.toUpperCase() : +raw;
      if(f.neg && f.neg.includes(i)) p = -p;
      if(id === 'sus') p = String(p).toUpperCase();
      return [[id, p]]; }); });
  }
  const order = out.map((x, i) => [x, at[i]]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  return { fx:order, rest:t };
}
// the rare mechanics shown as not counted
const ncOf = n => { for(const [id, x] of Object.entries(NC)) if(x.pats.some(re => re.test(n))) return { id, why:x.why }; return null; };

// the target's keywords a sentence names (its box's condition): "that targets a **MONSTER** or **VEHICLE** unit", "(excluding
// **MONSTERS** and **VEHICLES**)", "[LETHAL HITS: non-MONSTER/VEHICLE]", "allocated to a **MONSTER** or **VEHICLE** model",
// "if that target is **TITANIC** or **TOWERING**": literal keywords only (verify/derive.js's vocabulary)
function targetKw(V, s){
  const p = Dv.prepBold(s.replace(/~~/g, ''));
  // (a plural whose singular is a keyword too is the singular's, as verify/derive.js tokens reads it: "INFANTRY, MOUNTED or BEASTS" is BEAST,
  // though the Necrons' Canoptek datasheets print BEASTS on their KEYWORDS line (Swallow Whole, The Red Terror))
  const known = w => { const k = w.trim().toLowerCase().replace(/\*\*/g, ''); return (/s$/.test(k) && V.get(k.slice(0, -1))) || V.get(k) || null; };
  // (matched by the unit's keyword, "BEASTS" is BEAST; said as GW prints it: said, GW's words, where a word is not its keyword's, "INFANTRY,
  // MOUNTED or BEASTS", "MONSTERS and VEHICLES")
  let said = null;
  const list = run => { const r = run.replace(/\*\*/g, '').trim(), parts = r.split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+|\s*\/\s*/).filter(Boolean), ks = parts.map(known);
    if(!(ks.every(Boolean) && ks.length)) return null;
    said = parts.some((w, i) => w.trim().toUpperCase() !== String(ks[i]).replace(/^Faction: /, '').toUpperCase()) ? r : null; return ks; };
  const withSaid = o => said ? Object.assign(o, { said }) : o;
  let m;
  // "[LETHAL HITS: non-MONSTER/VEHICLE]", "[Lethal Hits: Monster/Vehicle]"
  if((m = /\[[A-Za-z0-9 -]+:\s*(non-)?([^\]]+)\]/i.exec(p))){ const ks = list(m[2]); if(ks) return withSaid(m[1] ? { none:ks } : { any:ks }); }
  // "targets a unit (excluding **MONSTER/VEHICLE** units)", "targets an enemy unit (excluding **MONSTERS** and **VEHICLES**)"
  // (and "(excluding units that can **FLY**)", the Archaeopter Stratoraptor's Strafing Run: the keyword after "units that can")
  if((m = /\btargets? (?:a|an|an enemy) unit \(excluding ([^)]*)\)/i.exec(p))){ const ks = list(m[1].replace(/\s+units?$/i, '').replace(/^units that can\s+/i, '')); if(ks) return withSaid({ none:ks }); }
  // "if that attack targets a **PSYKER CHARACTER** unit": every keyword of one run; "a CHARACTER, MONSTER or WALKER unit": any
  // (and "makes an attack with a neutron fusil against a **MONSTER** or **VEHICLE** unit", the Hastarii Fusiliers' Monocular Targeting Helms: an
  // attack against a unit is one that targets it)
  if((m = /\b(?:targets?|allocated to|if that target is|makes an attack with an? [a-z][a-z' -]*? against) (?:a|an|an enemy) ((?:\*\*)?[A-Za-z][A-Za-z' -]*?(?:\*\*)?(?:(?:\s*,\s*|\s+or\s+|\s+and\s+|\s*\/\s*)(?:\*\*)?[A-Za-z][A-Za-z' -]*?(?:\*\*)?)*) (?:unit|model)s?\b/i.exec(p))){
    const run = m[1].replace(/\*\*/g, '');
    if(/,| or |\//.test(run)){ const ks = list(run); if(ks) return withSaid({ any:ks }); }
    const ks = Dv.tokens(V, run); if(ks.length && ks.every(k => known(k.replace(/^Faction: /, '')))) return ks.length === 1 ? { any:ks } : { all:ks };
  }
  if((m = /\bif that target is ((?:\*\*)?[A-Z][A-Za-z]*(?:\*\*)?(?:\s+or\s+(?:\*\*)?[A-Z][A-Za-z]*(?:\*\*)?)+)/.exec(p))){ const ks = list(m[1]); if(ks) return withSaid({ any:ks }); }
  // ("… that targets a **MONSTER** or **VEHICLE**, re-roll a Wound roll of 1.", no "unit" after the keywords: the Lokhust Heavy Destroyers'
  // Optimised for Slaughter, its gauss destructor; bold keywords only)
  if((m = /\btargets? (?:a|an) (\*\*[A-Z][A-Z' -]*\*\*(?:\s+or\s+\*\*[A-Z][A-Z' -]*\*\*)+)\s*,/.exec(p))){ const ks = list(m[1]); if(ks) return withSaid({ any:ks }); }
  return null;
}
// the conditions a sentence (with the line it continues) states, and the GW words of any other "if / while / unless" it has
function condsOf(V, sOrig, leadOrig, opts){
  const n = norm(sOrig), ln = norm(leadOrig || ''), both = (ln ? ln + ' ' : '') + n, on = [];
  const has = id => on.some(x => x[0] === id);
  // (the defence side reads its own conditions too, effects.js DCOND)
  // (and a stat box its own, effects.js STCOND)
  const CT = opts && opts.def ? Object.assign({}, COND, E.DCOND) : opts && opts.stat ? Object.assign({}, COND, E.STCOND) : COND;
  for(const [id, c] of Object.entries(CT)){
    if(['targetKw', 'q', 'opt'].includes(id)) continue;
    if(id === 'anyOf' && !(opts && opts.anyOf)) continue;
    for(const re of c.pats){ const m = re.exec(both); if(!m) continue;
      if(id === 'closest' && has('closest18')) break;
      if(id === 'onObjective' && (has('objective') || /\bthe target of (?:that attack|those attacks) is within range\b/.test(both))) break;
      if((id === 'targetObjective' || id === 'targetObjectiveNotYours') && has('objective')) break;
      if(id === 'targetBelowHalf' && has('targetNotBelowHalf')) break;
      if(id === 'aura' && opts && opts.self) break;
      if(id === 'nearFriendly'){ on.push([id, Object.assign({ d:+m[1], kw:m[3].trim() }, m[2] ? { other:true } : {}, m[4] ? { not:m[4].trim() } : {})]); break; }
      if(id === 'ledBy' || id === 'itIs'){ on.push([id, m[1].trim()]); break; }
      if(id === 'noFriendlyNear'){ on.push([id, Object.assign({ d:+m[2] }, m[1] ? { other:true } : {})]); break; }
      if(id === 'friendlyDestroyed'){ on.push([id, { kw:m[1].trim().toUpperCase(), d:+m[2] }]); break; }
      on.push([id, id === 'anyOf' ? opts.anyOf : id === 'aura' ? +m[1] : id === 'maxT' ? +m[1] - 1 : id === 'selfKw' ? m[1].replace(/(^|\s)([a-z])/g, (x, a, b) => a + b.toUpperCase()) : id === 'selfGear' ? m[1].split(/,? and |, /).map(x => x.replace(/^an? /, '').trim()) : true]); break; }
  }
  const tk = targetKw(V, sOrig) || (opts && opts.inherit ? null : targetKw(V, leadOrig || ''));
  if(tk) on.push(['targetKw', tk]);
  // any other condition, in GW's words: an "if / while / unless" clause no condition above reads, or the trigger of a one-time
  // change ("The first time the bearer's unit destroys an enemy unit in the Fight phase", Parasitic Biomorphology: up to a "while"
  // clause of its own, read as one)
  // (the defence side: GW's struck words are not its words, "(excluding ~~MONSTER~~/VEHICLE units)", and a clause keeps its brackets)
  const pc = opts && opts.def ? plainCase(((leadOrig ? leadOrig + ' ' : '') + sOrig).replace(/~~[^~]*~~\/?/g, '')) : plainCase((leadOrig ? leadOrig + ' ' : '') + sOrig);
  // (a clause keeps its brackets: "While this model is within 3" of a friendly ORKS WALKER unit (excluding BIG MEK units)")
  // (and the trigger of an effect that lasts to the end of the turn or phase: "Each time a WORLD EATERS unit from your army disembarks from
  // a TRANSPORT, until the end of the turn, …", Rush to the Fray: not every attack's, only after that)
  for(const m of pc.matchAll(/\b(?:(?:[Ii]f|[Ww]hile|[Uu]nless) [^,.:;]+|[Tt]he first time (?:(?! while\b)[^,.:;()])+|[Ee]ach time (?:(?!\bmakes? an? (?:\w+ )?attack\b)[^,.:;()])+(?=, until the end of the (?:turn|phase)\b))/g)){
    // (a clause with an alternative after a comma is read whole: "If that model's unit is within 6" of … MONSTER units, or within 9" of
    // … TITANIC units", Fail Not the Blood God)
    const alt = /^, or within [^,.:;]+/.exec(pc.slice(m.index + m[0].length));
    const cl = m[0] + (alt ? alt[0] : ''), cn = norm(cl);
    if(/^if (?:you|it|they) do(?:es)?\b|^if any of the following apply\b/.test(cn)) continue;
    // (an "if" whose consequence is a cost, not this effect: "if that test is failed, that unit suffers D3 mortal wounds")
    if(/^,?\s*(?:that unit|this unit|your unit|it|that model|this model) suffers\b/i.test(pc.slice(m.index + cl.length))) continue;
    // (a clause that defines a term: "while a TYRANIDS unit … is within 6" of … SYNAPSE models, that TYRANIDS unit is said to be within
    // Synapse Range": the next clause names it)
    if(/^,?\s*that [^.]*? is said to be\b/i.test(pc.slice(m.index + cl.length))) continue;
    // (a word the sentence defines first: "that model is damaged: while damaged, …")
    { const w = /^while (\w+)$/.exec(cn); if(w && new RegExp('\\bis ' + w[1] + '\\b').test(norm(pc))) continue; }
    // (read with the words right after it, to the end of its sentence or the line it leads: not across a ":" into the list it leads, whose own
    // condition is another one: Dreadherder's "While this model is within 3" of a friendly ORKS WALKER unit …:" then "select one friendly
    // ORKS WALKER unit within 3" of this model")
    const rest = pc.slice(m.index + cl.length, m.index + cl.length + 60).split(/[:]/)[0];
    // (and a condition read in those words must start in the clause, not in the words after it: "…, ranged attacks that target that unit")
    if(Object.entries(CT).some(([id, c]) => !['q', 'targetKw', 'opt'].includes(id) && c.pats.some(re => { if(re.test(cn)) return true; const r = re.exec(norm(cl + ' ' + rest)); return !!r && r.index < cn.length; }))) continue;
    if(/\b(?:targets?|allocated to|that target is)\b/.test(cn) && tk) continue;
    if(!on.some(x => x[0] === 'q' && x[1] === cl)) on.push(['q', cl]);
  }
  // a restriction no condition above reads, in GW's words: the target ("that target a unit within 9"", "that target a unit with a T
  // greater than this unit's T", "that targets the closest enemy unit"), what it can target ("they can only target units within range
  // of the selected objective marker"), the weapons ("with weapons selected for the Firing Deck ability")
  const QP = [/\bthat targets? (?:a|an|an enemy|an eligible) unit (?:with|within) [^,.;:]+?(?= (?:have|has|can|gains?)\b|[,.;:]|$)/g, /\bthat targets? the closest enemy unit\b/g,
    // (the closest of some keywords: "that targets the closest eligible MONSTER or VEHICLE target within 18"", Blood-hungry Annihilator)
    /\bthat targets? the closest eligible (?:[A-Z]+(?: or |\/))*[A-Z]+ target(?: within \d+")?/g,
    /(?<=\bbut )(?:they|it) can only target [^,.;:]+/g, /\bthat targets? the enemy unit that [^,.;:]+/g, /\bcontains (?:a|one or more) [A-Z][A-Za-z' ]+? models?\b/g, /\bmodels in (?:those|that|your|this) [A-Za-z ]+? units? can only target [^,.;:]+/g, /\bwith weapons selected for the [^,.;:]+? ability\b/g,
    // the target's status, which no condition above reads: "that target a hidden unit", "targets a unit that is Battle-shocked"
    /\bthat targets? an? (?!enemy\b|unit\b)(?:[a-z][a-z-]* )+?unit(?: containing one or more models on [a-z ]+?(?=,|$))?/g, /\btargets? (?:a|an|an enemy) unit that is (?!below\b|not below\b)[^,.;:]+/g,
    // ("that targets a Battle-shocked unit": GW's Doom of 9 Dec 2026, the status capitalised)
    /\bthat targets? an? (?:\*\*)?Battle-shocked(?:\*\*)? unit\b/g,
    // (who it is for, where the rule's words exclude some of them: "when a friendly HERETIC ASTARTES DAEMON PRINCE/DAEMON PRINCE WITH WINGS
    // unit (excluding KHORNE units) is selected to fight", Empyric Wellspring: its words)
    // (a rule's sentence, "In the Fight phase, when …": a stratagem's WHEN says it otherwise, "Fight phase, when …", and is its own)
    /(?<=\bIn (?:the|your) (?:Fight|Shooting) phase, )when a friendly [A-Z][A-Z’' \/-]+ unit \(excluding [^)]+\) is selected to (?:fight|shoot)\b/g,
    // (attacks it is not for, by their weapon ability: "(excluding [DEVASTATING WOUNDS] attacks)")
    /\(excluding \[[^\]]+\] attacks\)/g,
    // (weapons it is not for, in words no weapon keyword reads: "(excluding hellforged weapons)"; a weapon keyword is its scope, wkwNot)
    new RegExp('\\(excluding (?!\\[?(?:' + WKW_ALT + ')\\]? weapons?\\))[^)]*\\bweapons?\\)', 'gi')];
  // (the defence side: the attacks or attackers it is for, which no condition above reads: "(excluding TITANIC units)", "Each time an enemy
  // unit … is selected to fight", "each time an attack with a Damage characteristic of 1 is allocated to the bearer", "When this unit is
  // selected as the target of an attack", "At the start of your opponent's Shooting phase, select one enemy unit …")
  const QD = opts && opts.def ? [/\(excluding [^)]+\)/g, /\b[Ee]ach time an enemy (?:unit|model)\b[^,.;:]*/g, /\b(?:[Ee]ach time|[Ww]hen) an attack with [^,.;:]+/g, /\b[Ww]hen this unit is selected as the target of an attack\b/g,
    /\b[Aa]t the start of [^,.;:]+?, select one enemy unit [^,.;:]+/g, /\b[Oo]n an? (?:unmodified )?(?:D6 )?(?:roll of )?\d(?:-\d|\+)?(?=,)/g, /\b[Ww]hen a saving throw [^,.;:]+/g, /\bjust after a saving throw is failed for [^,.;:]+/g] : [];
  for(const re of QP.concat(QD)) for(const m of pc.matchAll(re)){ const cl = m[0].trim(), cn = norm(cl);
    // (a restriction on what it can target is its own words, even where a condition reads the target: "can only target that enemy unit")
    if(!/\bcan only target\b/.test(cn) && Object.entries(CT).some(([id, c]) => !['q', 'targetKw', 'opt'].includes(id) && c.pats.some(r => r.test(cn)))) continue;
    // (a restriction another one read here already says whole: "that targets an eligible unit" of "that targets an eligible unit within 12\"",
    // Close-Quarters Excruciation)
    if(!on.some(x => x[0] === 'q' && (x[1] === cl || (x[1] !== cl && x[1].startsWith(cl))))) on.push(['q', cl]); }
  // (the target, not this unit: "targets a unit that is below its Starting Strength … If that unit is Below Half-strength")
  if(on.some(x => x[0] === 'targetBelowHalf')) { const i = on.findIndex(x => x[0] === 'belowHalf'); if(i >= 0 && /\bthat unit is (?:also )?below half-strength\b/.test(both) && !/\b(?:this|your) unit is (?:also )?below half-strength\b/.test(both)) on.splice(i, 1); }
  return on;
}
// a restriction of the attacks to some targets ("attacks that target a hidden unit", "targets a unit that is Battle-shocked",
// "targets an enemy unit within range of an objective marker"); a box with one must have a condition on its target, or it is not
// counted (never the effect without its condition)
// ("targets an enemy unit with a melee attack": the attack's kind, not the target's)
const TARGET_RESTR = /\btargets? (?:a|an|an enemy) (?!unit\b|enemy\b)(?:[\w'/-]+ )+?units?\b|\btargets? (?:a|an|an enemy) units? (?:that|which|in range|within|with(?! (?:a|an|its|their) (?:melee |ranged |psychic )?(?:attack|weapon)))\b/;
// (read by a condition: the target's keywords, a target condition, a condition whose words are in the restriction ("that has no models
// with a T of 7+": maxT), or GW's words of it)
const hasTargetCond = (on, n) => { const m = TARGET_RESTR.exec(n || ''), t = m ? n.slice(m.index, m.index + m[0].length + 60) : '';
  return (on || []).some(([id, p]) => id === 'targetKw' || /^target|^closest/.test(id) || (id === 'q' && /\btargets?\b/.test(norm(p))) || (COND[id] && COND[id].pats.some(re => re.test(t)))); };
// a stratagem used after its unit attacked ("when a friendly X unit has shot"): a box that is not about that unit's own attacks is for
// other units' attacks
const afterAttack = (src, n) => src.type === 'strat' && /\bhas (?:shot|fought)\b/.test(norm(src.when || '')) && !/\b(?:your|this|that|its) unit\b|\bmodels in (?:your|this|that) unit\b|\bthe bearer\b/.test(n);
// the weapons and models a sentence names: a weapon of the datasheet by its name ("its hellforged weapons", "this model's Omnissian
// axe"), [PSYCHIC] ("Psychic weapons"), one model ("this model's", "the bearer"), CHARACTER models, a part of an attached unit
// the core weapon abilities (24.xx) by their names: a weapon keyword GW names weapons by ("(excluding Extra Attacks weapons)")
const WKW_ALT = 'anti-[a-z -]+|assault|blast|cleave \\d|close-quarters|conversion|devastating wounds|extra attacks|hazardous|heavy|hunter|ignores cover|indirect fire|lance|lethal hits|melta(?: \\d)?|pistol|precision|psychic|rapid fire(?: \\d)?|sustained hits(?: \\d)?|torrent|twin-linked', WEAPON_KW = new RegExp('^(?:' + WKW_ALT + ')$');
// the weapons a sentence excludes: "(excluding Extra Attacks weapons)", "(excluding [PISTOL] weapons)": { kw } (a weapon keyword: the box's
// scope wkwNot) or { words } (anything else: GW's words, quoted on the box), or null
const weaponExcl = n => { const m = /\(excluding \[?([a-z][a-z0-9 -]*?)\]? weapons?\)/.exec(n); if(!m) return null; return WEAPON_KW.test(m[1]) ? { kw:m[1].toUpperCase() } : { words:m[0] }; };
function scopeOf(V, n0, weapons, nOrig){
  const sc = {};
  // (weapons it excludes are no weapons it names: "melee weapons (excluding Extra Attacks weapons)")
  const ex = weaponExcl(n0); if(ex && ex.kw) sc.wkwNot = ex.kw;
  const n = n0.replace(/\(excluding [^)]*\bweapons?\)/g, ' ');
  const ws = [...new Set((weapons || []).map(w => w.toLowerCase().replace(/[’']/g, "'")))].sort((a, b) => b.length - a.length);
  for(const w of ws){ if(n.includes(w) && !/^(?:ranged|melee)\b/.test(w)){ sc.weapon = w; break; } }
  let m;
  // "<words> weapons": the last one or two words before it, unless a word of the sentence's grammar ("of weapons", "ranged weapons")
  const STOP = /^(?:of|the|its|their|his|her|ranged|melee|all|those|these|that|your|other|equipped|by|have|has|with|and|or|in|on|to|for|unit's|model's|bearer's|this|a|an|characteristic)$/;
  if(!sc.weapon) for(const mm of n.matchAll(/(?:^|\s)([a-z][a-z'-]+) ([a-z][a-z'-]+) weapons?\b|(?:^|\s)([a-z][a-z'-]+) weapons?\b/g)){
    const w2 = mm[1] && !STOP.test(mm[1]) ? mm[1] + ' ' + mm[2] : null, w1 = mm[2] || mm[3];
    if(!w1 || STOP.test(w1)) continue;
    if(w1 === 'psychic'){ sc.wkw = 'PSYCHIC'; break; }
    const h = w2 || w1;
    const hits = ws.filter(w => w.startsWith(h) || w.split(/\s+/)[0] === h.split(/\s+/)[0]);
    if(!weapons || hits.length){ sc.weapon = weapons ? (ws.some(w => w.startsWith(h)) ? h : h.split(/\s+/)[0]) : h; break; }
  }
  // ("makes a Psychic Attack", Hexwarp Thrallband's Flow of Magic: an attack with a [PSYCHIC] weapon, as "Psychic weapons" is)
  if(!sc.weapon && !sc.wkw && /\bmakes? an? psychic attack\b/.test(n)) sc.wkw = 'PSYCHIC';
  // ("Friendly ORKS PSYKER models' [Psychic] attacks have:" (Powers of da Waaagh!): those attacks; not "(excluding [Psychic] attacks)")
  if(!sc.weapon && !sc.wkw && /(?<!excluding )\[psychic\] attacks\b/.test(n)) sc.wkw = 'PSYCHIC';
  // "makes an attack with a belleros energy cannon that targets": a weapon by its name, equipped or not (one not equipped: no box)
  if(!sc.weapon && (m = /\bmakes an attack with an? ([a-z][a-z' -]+?) (?:that|against|which)\b/.exec(n)) && !/^(?:ranged|melee|psychic) (?:weapon|attack)$|^(?:weapon|attack)$/.test(m[1])) sc.weapon = m[1];
  // ("This model can re-roll hit rolls of 1.", the Orks' Proper Killy: the bearer's own attacks, not its unit's)
  if(/\bthis model(?:'s)? (?:makes|melee|ranged|attacks|weapons|hellforged|omnissian|watcher's)\b|\bthis model can re-roll (?:hit|wound) rolls\b|\bequipped by (?:this model|the bearer)\b|\bthe bearer(?:'s)? (?:makes|melee|ranged)\b|\bthis model's\b|\bthe bearer's\b|\bbearer makes\b/.test(n) && !/\bmodels? in (?:this|that|your|the bearer's|this model's|the bearer's) unit\b/.test(n)) sc.models = 'model';
  if(/\bselect one (?:other )?friendly [^.]*? model\b/.test(n) && /\bthat [a-z ]*model's attacks\b|\bthat [a-z]+ makes an attack\b|\beach time that [a-z ]+ makes an attack\b/.test(n)) sc.models = 'one';
  if(/\bcharacter models'? (?:melee |ranged )?attacks\b|\bequipped by character models\b/.test(n)) sc.models = 'char';
  if(/\bexcluding those made by character models\b|\bmodels in the bearer's unit \(excluding characters?\)/.test(n)) sc.models = 'nonchar';
  if(nOrig && (m = /\bequipped by \*\*([A-Z][A-Z' -]+)\*\* models in that unit\b/.exec(nOrig))) sc.part = m[1].trim();
  return sc;
}
// the friendly units a sentence reaches (an aura, a unit another unit selects, a rule's units): the first friendly unit phrase
// a sentence about every friendly unit's attacks against the enemy unit selected: "Ranged attacks that target that enemy unit have …",
// "(Until the end of the phase,) that enemy unit cannot have the Benefit of Cover" (Burning Spray; "that unit", the enemy unit its sentence
// before selects: Eldritch Flames, ENEMY_THAT): its reach is every friendly unit ({})
const EVERY_FRIENDLY = /^(?:ranged |melee )?attacks that target that enemy unit\b|^(?:until the end of the (?:phase|turn), )?that (?:enemy )?unit cannot have the benefit of cover\b/;
// "that unit" is the enemy unit the sentence before selects ("… select one enemy unit that was hit by one or more of those attacks. Until the
// end of the phase, that unit cannot have the Benefit of Cover", Eldritch Flames): read as "that enemy unit" (Burning Spray's words); after
// any other sentence its words are not about an enemy unit, and nothing is read from them
const ENEMY_THAT = /\bthat unit cannot have the benefit of cover\b/;
const enemySelectedBefore = u => /\bselect one (?:visible )?enemy unit\b/.test(norm([u.prevS || '', u.lead || ''].join(' ')));
// the part of a rule's text a sentence is in, for "you can use this ability": its own, not an ability the rule gives that follows it ("Friendly
// TECH-PRIEST models have: - 4+ InSv. - Feel No Pain 5+. Friendly TECH-PRIEST models have the following ability: Baffling Data Screed: …, you can
// use this ability. …" (War-Form Mantles): the 4+ InSv is no use of Baffling Data Screed). The parts: the lines before a line that ends "the
// following ability:", and each granted ability from there; a text with no such line is one part
function ownPart(text, s){
  const L = String(text || '').split('\n'), cut = L.findIndex(l => /\bthe following abilit(?:y|ies):\s*$/i.test(l.replace(/\*\*/g, '')));
  if(cut < 0) return String(text || '');
  const at = L.findIndex(l => l.includes(String(s || '').slice(0, 40)));
  return (at >= 0 && at < cut ? L.slice(0, cut) : L.slice(cut)).join('\n');
}
// a sentence about attacks on an enemy unit it names itself ("While an enemy unit is unravelling, each time an attack targets that unit, …")
// (and a state an earlier sentence gives an enemy unit, "While a unit is marked, friendly ADEPTUS MECHANICUS units’ attacks that target that unit can
// re-roll wound rolls." (Vengeance of the Machine Cult): your units' attacks on it)
const ENEMY_TGT = /\b(?:while|if) an enemy unit\b[^.]*?,\s*each time an attack targets that unit\b|^while a unit is [a-z-]+, friendly [^.]*?\battacks that target that unit\b/;
function reachOf(V, s){
  // (the first friendly unit phrase with keywords: "models from your army with a Bondsman ability … select one friendly ARMIGER model")
  let t = s, u = null;
  // (not the unit whose attacks are the trigger, "The first time each turn that a DESTROYER CULT unit from your army makes attacks that destroy
  // a unit …, add 2 to the Strength characteristic of weapons equipped by friendly NECRONS models (excluding …)" (Cold Fervour): the next phrase)
  for(let k = 0; k < 6; k++){ const x = Dv.friendlyUnit(V, t); if(!x) break; const pre = Dv.prepBold(t).slice(Math.max(0, x.at - 40), x.at).toLowerCase();
    if(x.run && !/\bthe first time each turn that (?:a|an)\s+$/.test(pre)){ u = x; break; } t = Dv.prepBold(t).slice(x.at + x.matched.length); }
  const p = Dv.prepBold(t);
  if(u && u.run){
    const before = p.slice(Math.max(0, u.at - 60), u.at).toLowerCase(), after = u.after.toLowerCase();
    if(/\b(?:if|when) (?:a|an|one or more)\s+(?:friendly\s+)?$|\bwithin \d+" of (?:a|an|one or more)\s+(?:friendly\s+)?$/.test(before) || /^[^.]*?\bis destroyed\b/.test(after)) return null;
    const n = Dv.needsOf(V, u, []);
    if(n.bad) return null;
    const o = {}; for(const k of ['all', 'any', 'none']) if(n[k] && n[k].length) o[k] = n[k];
    return Object.keys(o).length ? o : null;
  }
  // a keyword GW did not set in bold ("a friendly War Dog model"): its words, when every one is a keyword of the lists
  const m = /\b(?:[Ww]hile|[Ss]elect one) (?:other )?(?:a )?friendly ((?:[A-Z][\w'’-]*\s)+?)(?:unit|model)s?\b/.exec(plainCase(s)) || /\b[Ww]hile a friendly ((?:[A-Z][\w'’-]*\s)+?)(?:unit|model)s? is within\b/.exec(plainCase(s));
  if(m){ const ks = Dv.tokens(V, m[1].trim()); if(ks.length && ks.every(k => V.get(String(k).replace(/^Faction: /, '').toLowerCase()))) return { all:ks }; }
  // attacks of any unit ("Ranged attacks that target that enemy unit have [IGNORES COVER]", "that enemy unit cannot have the Benefit of
  // Cover"): every friendly unit
  if(EVERY_FRIENDLY.test(norm(s))) return {};
  return null;
}
// the text as units: { s (a sentence, GW's words), lead (the line its bullet hangs from), sec (its option: a table row's name,
// "**Name:**", a bold line), grp (its bullet list), or:true (an "Or:" bullet), pickLead (its list picks one) }
function unitsOf(src){
  const out = [];
  const lines = [];
  const push = (text, sec) => { for(const l of String(text || '').split('\n')) lines.push({ l, sec }); };
  if(src.type === 'strat'){
    // a stratagem: its EFFECT (the WHEN and TARGET as the line it continues, for its conditions)
    const ctx = 'WHEN: ' + src.when + ' TARGET: ' + src.target;
    for(const l of String(src.effect || '').split('\n')) lines.push({ l, sec:'', ctx });
  } else {
    push(src.text, '');
    for(const row of src.table || []) push(row.slice(1).join('\n'), row[0]);
  }
  let lead = '', sub = '', subSec = '', grp = 0, secT = null, head = '', stop = false, pickLead = false, rowCtx = '', ctxAny = '';
  // (or abilities given by keyword under their headings, "Units from your army have the relevant abilities presented below." (First Prince of
  // Chaos): each heading's lines are that ability's, its option, as derive.js reads the headings (UNITS_ONLY))
  const optsBelow = src.type !== 'strat' && (/\bselect one [a-z' ]+? listed below\b/.test(norm(String(src.text || '').split('\n')[0])) || /\bhave the relevant abilities presented below\b/.test(norm(String(src.text || '').split('\n')[0])));
  // (options laid out as plain headings, a name on a line of its own then its sentence, "Swarming Instincts" (Hyper-adaptations): the
  // lines under each are that option's, as a bold line's are; verify/derive.js plainHeads, the same headings its RULE_OPTIONS reads)
  const plainH = new Set(src.type !== 'strat' ? Dv.plainHeads(src.text).map(h => h.name) : []);
  for(const { l, sec, ctx:ctx0 } of lines){
    if(sec !== secT){ secT = sec; head = ''; stop = false; lead = ''; sub = ''; subSec = ''; grp++; rowCtx = ''; }
    const raw = l.trim();
    if(!raw || /^\*[^*].*\*$/.test(raw) || /^\*\*\*/.test(raw)) continue;                       // italics: an example, a FAQ, a designer's note
    // KEYWORDS, RESTRICTIONS: not the rule's effects (in a table's row, "KA'TAH ABILITY": its heading)
    // (an option of its own, a heading the rule's first paragraph lists below: "select one combat doctrine listed below" then "DEVASTATOR
    // DOCTRINE": its lines are that option's, as a bold line's are)
    if(/^[A-Z][A-Z ’'-]{3,}$/.test(raw.replace(/\*\*/g, ''))){ if(!sec && optsBelow && !/^(?:KEYWORDS|RESTRICTIONS)$/.test(raw.replace(/\*\*/g, '').trim())){ head = raw.replace(/\*\*/g, '').trim(); lead = ''; sub = ''; grp++; continue; } if(!sec) stop = true; continue; }
    if(stop) continue;
    if(!sec && plainH.has(Dv.norm(raw))){ head = raw; lead = ''; sub = ''; grp++; continue; }
    // a row laid out as a stratagem ("**WHEN:** … **TARGET:** … **EFFECT:** …"): its WHEN and TARGET are the context of its EFFECT
    const wt = /^\*\*(WHEN|TARGET):\*\*\s*(.*)$/.exec(raw);
    if(wt){ rowCtx += (rowCtx ? ' ' : '') + wt[1] + ': ' + wt[2]; continue; }
    const ctx = [ctx0, rowCtx].filter(Boolean).join(' ');
    const ef = /^\*\*EFFECT:\*\*\s*(.*)$/.exec(raw);
    const rawB = ef ? ef[1] : raw;
    const bullet = /^-\s+/.test(rawB);
    let body = rawB.replace(/^-\s+/, '');
    // an option: "**Name:** text", or a bold line of its own ("**Furor Tactics**", "- **Daemonic Rage [3BTP]**")
    let osec = sec;
    const named = /^\*\*([^*]+?):\*\*\s*(.*)$/.exec(body) || /^\*\*([^*]+?)\*\*:\s*(.*)$/.exec(body);
    if(/^\*\*[^*.]+\*\*$/.test(body) && !/^\*\*\[/.test(body)){ head = (sec ? sec + ' · ' : '') + body.replace(/\*\*/g, '').trim(); lead = ''; sub = ''; grp++; continue; }
    if(head) osec = head;
    const isNamed = !!named && !/^\[/.test(named[1]);
    if(isNamed){ osec = (sec ? sec + ' · ' : '') + named[1].trim(); body = named[2]; }
    // (a bullet of the list a named option's line leads, "- **Unnatural Fortitude:** … select one of the following …:" then "- Models in
    // this unit have a 5+ invulnerable save.": that option's; the next named bullet ends it)
    else if(bullet && subSec) osec = subSec;
    if(!bullet){ lead = /:\s*$/.test(body) ? body : ''; sub = ''; subSec = ''; grp++; pickLead = !!lead && PICK_LEAD.test(norm(lead)); }
    else if(/:\s*$/.test(body)){ sub = body; subSec = isNamed ? osec : subSec; }
    else if(isNamed) subSec = '';
    const or = bullet && /^or:\s*/i.test(body);
    if(or) body = body.replace(/^or:\s*/i, '');
    const ld = bullet ? [lead, sub !== body ? sub : ''].filter(Boolean).join('\n') : '';   // (each its own line of GW's text: a bullet under a bullet, Marked Prey's)
    // its sentences; a parenthesis that is a sentence of its own ("(if that attack targets a PSYKER CHARACTER unit, … instead)"), right
    // after the sentence it is in
    let ss = [];
    const paren = new Set(), split = new Set(), ncLead = new Map();
    for(const x0 of body.split(/(?<=[.!?])(?<!\be\.g\.)(?<!\bi\.e\.)\s+(?=[A-Z(*\[])/).map(x => x.trim()).filter(Boolean)){
      const ps = []; const x = x0.replace(/\s*\((if [^()]*?)\)/gi, (m, y) => { ps.push(y); return ''; });
      // a sentence of two effects whose second has a condition of its own ("add 1 to the Hit roll if …, and add 1 to the Wound roll as
      // well if …"): two parts, the second continuing the first
      // (or opens with it: "… have the [SUSTAINED HITS 1] ability, and If your unit contains 15 or more models, … a Critical Hit", Swarming
      // Masses: the first part has no condition of the second's)
      const k = x.search(/, and (?=(?:add|improve|subtract|re-roll|if|while|unless)\b)/i);
      const a1 = k >= 0 ? x.slice(0, k) : x, b1 = k >= 0 ? x.slice(k + 6) : '';
      if(k >= 0 && findFx(norm(a1)).fx.length && findFx(norm(b1)).fx.length && /\b(?:if|while|unless)\b/i.test(b1)){ ss.push(a1, b1); split.add(b1); }
      // (a rare mechanic and an effect the catalogue reads in one sentence, "While …, halve the Attacks characteristic of that model's
      // weapons, and each time this unit makes an attack, subtract 1 from the Hit roll": two parts, the mechanic not counted, the effect
      // with the first part's condition)
      else if((k2 => k2 >= 0 && ncOf(norm(x.slice(0, k2))) && !ncOf(norm(x.slice(k2 + 6))) && findFx(norm(x.slice(k2 + 6))).fx.length)(x.search(/, and (?=each time\b)/i))){
        const k2 = x.search(/, and (?=each time\b)/i), c = /^((?:While|If) [^,]+), /.exec(x); ss.push(x.slice(0, k2)); ss.push(x.slice(k2 + 6)); split.add(x.slice(k2 + 6)); if(c) ncLead.set(x.slice(k2 + 6), c[1] + ','); }
      // (and the other way round, an effect then a rare mechanic: "While …, subtract 4 from its Objective Control characteristic and you can
      // only select one of the C'tan Powers weapons in your Shooting phase, instead of two": the effect a box, the mechanic not counted)
      else if((k3 => k3 >= 0 && findFx(norm(x.slice(0, k3))).fx.length && !ncOf(norm(x.slice(0, k3))) && ncOf(norm(x.slice(k3 + 5))))(x.search(/,? and (?=you can only\b)/i))){
        const k3 = x.search(/,? and (?=you can only\b)/i), m3 = /^,? and /.exec(x.slice(k3)), b3 = x.slice(k3 + m3[0].length), c = /^((?:While|If) [^,]+), /.exec(x);
        ss.push(x.slice(0, k3)); ss.push(b3); split.add(b3); if(c) ncLead.set(b3, c[1] + ','); }
      else ss.push(x);
      for(const y of ps){ ss.push(y); paren.add(y); }
    }
    let anyOf = null;
    if(!bullet && /\bif one or more of the following conditions apply\b/i.test(body) && /:\s*$/.test(body)){ const k = lines.indexOf(lines.find(x => x.l === l)); const more = [];
      for(let j = k + 1; j < lines.length && /^\s*-\s+/.test(lines[j].l); j++) more.push(plainCase(lines[j].l.trim().replace(/^-\s+/, '')).replace(/\.$/, ''));
      if(more.length) anyOf = more; }
    if(!bullet && /\bany of the following apply\b/i.test(body)){ const k = lines.indexOf(lines.find(x => x.l === l)); const more = [];
      for(let j = k + 1; j < lines.length && /^\s*-\s+/.test(lines[j].l); j++) more.push(lines[j].l.trim().replace(/^-\s+/, ''));
      ctxAny = more.join(' '); } else if(!bullet) ctxAny = '';
    ss.forEach((s, i) => out.push({ s, lead:ld || ncLead.get(s) || (i > 0 ? ss[i - 1] : '') , ctx:[ctx, /\bany of the following apply\b/i.test(s) ? ctxAny : ''].filter(Boolean).join(' '), sec:osec, grp, bullet, or, pickLead:bullet && pickLead, first:i === 0, paren:paren.has(s), split:split.has(s), lineBody:body, prevS:i > 0 ? ss[i - 1] : '', anyOf }));
  }
  return out;
}

// the sentence of a rule's first line that introduces its options ("… activate one of the following abilities until the end of the battle:")
// (or, failing that, the sentence of its words that says how long its options last: "Once activated, each Blessing of Khorne applies … until
// the end of the battle round", "Any Dread abilities that have been selected are active until the end of the battle", "Until the end of the
// battle, the ability described in the Quality selected applies", "Until the end of the battle round, that Doctrina Imperative is active")
const optDur = src => { for(const l of String(src.text || '').split('\n')){ if(/^\*[^*]/.test(l.trim())) continue;
  // (as verify/coverage.js reads the rule's duration of its options: also a sentence on "the following" or what is "below", Daemonic
  // Allegiance's "Until the end of the battle, this model has that keyword and the characteristic modifier stated for that keyword below.")
  for(const x of l.split(/(?<=[.!?])\s+/)) if(/\b(?:abilit(?:y|ies)|active|appl(?:y|ies)|the following|below)\b/i.test(x) && untilOf(x)) return x; } return ''; };
// (a duration in "until …" words only: "a Ritual this turn" says which, not how long)
const untilOf = t => lastsOf(norm(t).replace(/\bthis turn\b/g, ' '));
const optIntro = src => (String(src.text || '').split('\n')[0].split(/(?<=[.!?])\s+/).find(x => /\b(?:one of the following|listed below|shown below|below)\b/i.test(x)) || '');
// an option of a rule whose words say when one of its options can be used ("While a unit is Empowered it can use one of the Malefic Surge
// abilities below"), or how often each ("You can only select each of these abilities once per battle"): conditions of each option's boxes,
// the attack side's and the defence side's alike
function optUse(src, u, on){
  if(!u.sec || src.type === 'strat') return;
  const rt = plainCase(String(src.text || '').split('\n')[0]);
  const w = /\b(While [^,.]+? it can use one of the [^.]+? below)/.exec(rt); if(w && !on.some(x => x[0] === 'q' && x[1] === w[1])) on.push(['q', w[1]]);
  if(/\bonly select each of these abilities once per battle\b/i.test(rt) && !on.some(x => x[0] === 'oncePerBattle')) on.push(['oncePerBattle', true]);
}
const BOTH_RE = /\bthe ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*) and (?:the )?([A-Z][\w'’]*(?: [A-Z][\w'’]*)*) are both active for that unit\b/;
function extract(src, ctx){
  const V = ctx.V, boxes = [], nc = [];
  // (a stratagem whose TARGET was just destroyed: its effect is for other units, which cannot be its target; a box only for the friendly units
  // its words name, "each time a friendly TYRANIDS model makes an attack that targets the enemy unit that just destroyed your HARVESTER unit")
  const gone = src.type === 'strat' && /\bthat was just destroyed\b/.test(norm(src.target));
  const goneWhy = 'its target was just destroyed: its effect is for other units, which cannot be its target';
  const us = unitsOf(src);
  let prev = null;   // the last sentence with an effect, for a sentence that continues it
  for(let i = 0; i < us.length; i++){
    const u = us[i], n = norm(u.s);
    if(!u.bullet && u.first) prev = null;
    if(/\b\d+" a[\dd]+ (?:bs|ws)\d\+|\bmelee a[\dd]+ ws\d\+/.test(n)) continue;
    const nx = ncOf(n);
    // (an example in brackets is no effect of its own: "+1 to the value of that [CLEAVE] (e.g. [CLEAVE 1] becomes [CLEAVE 2])", the Orks' Mow 'Em
    // Down)
    let { fx } = findFx(n.replace(/\(e\.g\. [^)]*\)/g, ' '));
    if(ENEMY_THAT.test(n) && !enemySelectedBefore(u)) fx = fx.filter(([id]) => id !== 'ignoresCover');
    // (the attacks of a unit that disembarks from this one, "That disembarking unit's attacks that target a MONSTER/VEHICLE unit have +1 to wound
    // rolls until the end of the turn." (the Orks' Kill Rig, Beastscent): that unit's, which no reach reads, not this unit's: not counted)
    if(fx.length && /^that disembarking unit's attacks\b/.test(n)){ nc.push({ quote:u.s, why:'the attacks of the unit that disembarks from it, which no reach reads', atk:true }); prev = null; continue; }
    // (weapons of a name the unit with the ability has none of, "This unit's Scavenged Shivs weapons have +1 A, WS and S." (Zodgrod Wortsnagga's
    // Super Runts: the Gretchin's, the unit he leads): never every weapon of his; not counted)
    { const wm = /\bthis unit's ([a-z][a-z'-]+ [a-z][a-z'-]+) weapons have\b/.exec(n);
      if(fx.length && wm && (ctx.weapons || []).length && !(ctx.weapons || []).some(w => String(w).toLowerCase().replace(/[’']/g, "'") === wm[1])){ nc.push({ quote:u.s, why:'weapons of a name the unit with it has none of (those of a unit it leads)', atk:true }); prev = null; continue; } }
    // (the alternative "Or: If that attack already has [CLEAVE], +1 to the value of that [CLEAVE] (e.g. [CLEAVE 1] becomes [CLEAVE 2])." (Mow 'Em
    // Down, Close-Range Dakka): +1 to a weapon ability's value, which no catalogue effect reads (its example no effect): not counted)
    if(/^(?:or: )?if that attack already has \[[^\]]+\], \+1 to the value of that \[/.test(n.trim())){ nc.push({ quote:(u.or && !/^or:/i.test(u.s) ? 'Or: ' : '') + u.s, why:'its words are read by no catalogue effect', atk:true }); prev = null; continue; }
    // (a value that grows with the models, "+1 S for every 5 models in this unit" (Powers of da Waaagh!), "+2 A for each model embarked within
    // this unit (to a maximum of +22 A)" (Fully Loaded Butchery): no fixed number of a catalogue effect, not counted)
    if(fx.length && /\bfor (?:every \d+ models|each model)\b/.test(n)){ nc.push({ quote:u.s, why:'a value that grows with a number of models, which no catalogue effect reads', atk:true }); prev = null; continue; }
    // (a core weapon ability's own keyword in its words names the weapons it is for, its scope, not an effect: "Each time an attack is made
    // with a [LANCE] weapon, …")
    if(src.type === 'core' && src.wkw) fx = fx.filter(([id, p]) => !(FX[id] && FX[id].label(p) === '[' + src.wkw + ']'));
    // a bullet with no effect of its own may complete its line ("can ignore modifiers to your unit's: - BS.")
    // (then its quote is the whole list: "Your unit can ignore modifiers to your unit's:\n- BS.\n- Hit rolls and wound rolls.")
    let listQ = '';
    if(!fx.length && u.bullet && u.lead){ const a = findFx(norm(u.lead)).fx.length, b = findFx(norm(u.lead + ' ' + u.s)).fx; if(b.length > a){ fx = b.slice(a);
      listQ = [u.lead].concat(us.filter(x => x.grp === u.grp && x.bullet && x.first).map(x => '- ' + x.lineBody)).join('\n'); } }
    if(nx){ nc.push(Object.assign({ quote:u.s, why:nx.why }, NC[nx.id].atk ? { atk:true } : {})); prev = null; continue; }
    // (an attack on an enemy unit the sentence itself names, "While an enemy unit is unravelling, each time an attack targets that unit, improve
    // the Armour Penetration characteristic of that attack by 1." (Distortion Fields, Cosmic Distortion): this army's attacks, on the attack
    // side, a state of that unit no catalogue condition reads: not counted, as Animus Damper's and Atavistic Instigation's enemy attacks)
    if(ENEMY_TGT.test(n)){ nc.push({ quote:u.s, why:'an attack on an enemy unit its words name, in a state of that unit no catalogue condition reads', atk:true }); prev = null; continue; }
    const leadN = norm(u.lead + ' ' + u.ctx);
    if(!fx.length){
      // a sentence with no effect that sets the context of the next ones ("select one friendly ORKS WALKER unit within 3" of this model.")
      if(/\bselect one\b|\bwhile\b/.test(n)) prev = { u, n, fx:[], sc:scopeOf(V, n, ctx.weapons, u.s), kind:kindOf(n), reach:reachOf(V, u.s), on:condsOf(V, u.s, u.lead + (u.ctx ? ' ' + u.ctx : '')) };
      continue;
    }
    // (and an earlier sentence of the ability selects the enemy unit, its keywords between, "select one enemy **VEHICLE** unit **visible** to
    // the bearer. That unit must take a Leadership test. Until the end of the phase, each time a model in that unit makes an attack, subtract 1
    // from the Hit roll …" (Animus Damper): that enemy unit's attacks, not this unit's)
    const enemyEarlier = /\beach time a model in that unit makes an attack\b/.test(n) && (() => { const t = norm(String(src.type === 'strat' ? src.effect : src.text || '')), at = t.indexOf(n.slice(0, 40));
      // (or the enemy unit this model targets, "Each time this model targets an enemy unit with its heavy death ray, your opponent must declare if
      // that unit will stand firm or duck for cover: … If it ducks for cover, …, each time a model in that unit makes an attack, subtract 1
      // from the Hit roll." (Atavistic Instigation))
      return at > 0 && /\b(?:select one (?:visible )?enemy\b[^.]*?\bunit|this model targets an enemy unit)\b/.test(t.slice(0, at)) && !/\bfriendly\b/.test(t.slice(0, at)); })();
    const enemyThat = /\bselect one (?:visible )?enemy unit\b/.test(norm(u.prevS || '')) && /\b(?:models in that unit|that unit's)\b/.test(n) && !/\btargets? that (?:enemy )?unit\b/.test(n) || enemyLeadThat(u, n) || enemyEarlier;
    if(DEF_OF(u, n) || defenceLead(u) || enemyThat || (prev && prev.defence && (/^if\b/.test(n) || /\bas well\.?$/.test(n)))){ prev = { defence:true }; continue; }
    // continues the sentence before it ("If that attack targets …, add 1 to the Wound roll as well.", "… instead"): its context
    const cont = !!prev && !prev.defence && (/^(?:if|in addition)\b/.test(n) || /\b(?:as well|instead)\.?$/.test(n) || /\bas well if\b/.test(n) || u.paren || u.split || /^(?:that|those) /.test(n)) && (!u.bullet || !!u.prevS);
    const base = cont ? prev : null;
    const leadAll = [u.lead, u.ctx].filter(Boolean).join(' ');
    let on = condsOf(V, u.s, cont ? '' : leadAll, { inherit:cont, anyOf:u.anyOf });
    // (one outcome of a roll, "- On a 2-5, this model's Shokk Attack Gun weapon has +1 A. - On a 6, … [Sustained Hits 2]." (the Orks' Temperamental
    // Shokka): that outcome, in GW's words, each its own box)
    { const r = /^(On an? \d[\d+–-]*),/i.exec(plainCase(u.s).replace(/\*\*/g, '').trim()); if(r && !on.some(x => x[0] === 'q' && x[1] === r[1])) on.push(['q', r[1]]); }
    // (a lead "When a friendly SPEED FREEKS unit is selected to make an advance/fall-back move:" (the Orks' Adrenaline Junkies): its condition,
    // in GW's words; only a lead naming two moves, so no other faction's box changes (Chaos Daemons' Shudderblink, "… an advance move:", is not
    // read so yet))
    { const w = /^(When a friendly [^,.:;()]+? unit is selected to make an? [a-z-]+\/[a-z-]+ move):\s*$/.exec(plainCase(u.lead || '').replace(/\*\*/g, '').split(/(?<=[.!?])\s+/).pop() || '');
      if(w && !on.some(x => x[0] === 'q' && x[1] === w[1])) on.push(['q', w[1]]); }
    // (a part of a split sentence takes who and what it is about from the first part, not its condition)
    const WHO = ['aura', 'leading', 'targetKw', 'selected', 'targetSelected', 'oncePerBattle', 'oncePerTurn', 'used'];
    // (a continuation whose "that unit is Below Half-strength" follows a sentence about this unit, no target, no enemy: "While the bearer's
    // unit is below its Starting Strength, …, and while that unit is Below Half-strength, …" (Incendiary Goad): that unit is the bearer's)
    if(base && on.some(x => x[0] === 'targetBelowHalf') && /^(?:and )?while that unit is (?:also )?below half-strength\b/.test(n) && !base.on.some(x => /^target/.test(x[0])) && !/\btargets?\b|\benemy\b/.test(base.n || ''))
      // (and the first part's "below its Starting Strength", which Below Half-strength is too: kept, GW's words)
      on = on.map(x => x[0] === 'targetBelowHalf' ? ['belowHalf', true] : x).concat(base.on.filter(x => x[0] === 'q' && /\bbelow its starting strength\b/.test(norm(x[1])) && !on.some(y => y[0] === 'q' && y[1] === x[1])));
    // (a continuation "If …" with a condition of its own keeps the first part's standing "While …" too, not an "instead" alternative's:
    // "While a unit from your army is Empowered, weapons … have [SUSTAINED HITS 1]. If such a weapon already has that ability, …" (Daemonic
    // Empowerment, Carnival of Excess))
    // (and an "instead" alternative with a condition of its own keeps the first part's condition on the attack's target: "… each time a model in
    // your unit makes an attack that targets a unit within half range, re-roll a Hit roll of 1. If a NECRONS CHARACTER is leading your unit, …
    // you can re-roll the Hit roll for that attack instead." (Protocol of the Conquering Tyrant): "that attack" is the first part's)
    // (and "… each time such an attack targets such a unit, you can re-roll the Wound roll instead." (Searing Conflagration, the Pteraxii
    // Sterylizors): "such a unit" is the first part's target, its condition kept)
    const tgtQ = x => x[0] === 'q' && /\binstead\.?$/.test(n) && /\b(?:for that attack instead|each time such an attack targets such a unit)\b/.test(n) && /^that targets\b/i.test(norm(x[1]));
    if(base){ const own = new Set(on.map(x => x[0])); on = base.on.filter(x => (tgtQ(x) ? !on.some(y => y[0] === 'q' && norm(y[1]) === norm(x[1])) : x[0] === 'q' && /^while\b/i.test(x[1]) && /^if\b/.test(n) && !/\binstead\.?$/.test(n) ? !on.some(y => y[0] === 'q' && norm(y[1]) === norm(x[1])) : !own.has(x[0])) && !(x[0] === 'targetKw' && own.has('targetKw')) && (x[0] !== 'q' || (!u.split && !!u.lead && norm(u.lead).includes(norm(x[1])))) && (!u.split || WHO.includes(x[0]))).concat(on); }
    optUse(src, u, on);
    // one of a unit's abilities to pick from ("At the start of the battle round, select one Wrathful Presence ability", its options the
    // abilities New Recruit lists under it): the one selected, its moment in GW's words; one of them at a time (excl)
    if(src.pickOf){ const at = /^(At the start of [^,]+|In your [^,]+ phase)/i.exec(plainCase(src.pickOf.text));
      if(!on.some(x => x[0] === 'opt')) on.unshift(['opt', src.pickOf.name + ': the one selected' + (at ? ' (' + at[1].replace(/^./, c => c.toLowerCase()) + ')' : '')]); }
    // a stratagem's TARGET that says where its units must be, which no condition above reads ("Two or more WAR DOG units from your army
    // within Engagement Range of the same enemy unit"): its words
    if(src.type === 'strat'){ const tg = plainCase(src.target || '').replace(/\.\s*$/, ''), tn = norm(tg);
      if(/\bwithin (?:engagement range|\d+") of\b/.test(tn) && !Object.entries(COND).some(([id, c]) => !['q', 'targetKw', 'opt'].includes(id) && c.pats.some(r => r.test(tn))) && !on.some(x => x[0] === 'q' && x[1] === tg)) on.push(['q', tg]); }
    // "If it does, …" / a line "… If it does:": what it does is the player's (used), in GW's words ("that unit can make a Warpmeld
    // Sacrifice", "when this model is set up on the battlefield using the Deep Strike ability, it can perform an aetherstride")
    if(/^if (?:it|you) do(?:es)?\b/.test(n) || /\bif (?:it|you) do(?:es)?:\s*$/.test(norm(u.lead || ''))){
      const t = plainCase((/^if (?:it|you) do/.test(n) ? u.prevS || u.lead : u.lead) || ''), m = /((?:\bwhen [^,.]+?, )?(?:that unit|this unit|this model|it|you) can (?:make|perform) (?:a |an |the )?[^.,;:]+)/i.exec(t);   // ("can use this ability": the used condition's own words)
      if(!on.some(x => x[0] === 'used')) on.push(['used', true]);
      if(m && !on.some(x => x[0] === 'q' && x[1] === m[1])) on.push(['q', m[1]]); }
    // a line that opens with its own "When …," before the list it leads ("When your unit uses the Dark Pacts ability, your unit's ranged
    // attacks have:"): its condition, in GW's words
    { const w = /^(When [^,.:;()]+),[^:]*:\s*$/.exec(plainCase(u.lead || '').split(/(?<=[.!?])\s+/).pop() || '');
      if(w && !/\bselected to (?:shoot|fight|attack)\b|\bmakes an attack\b/i.test(w[1]) && !on.some(x => x[0] === 'q' && x[1] === w[1])) on.push(['q', w[1]]); }
    const sc = Object.assign({}, base ? base.sc : {}, u.lead ? scopeOf(V, norm(u.lead), ctx.weapons, u.lead) : {}, scopeOf(V, n, ctx.weapons, u.s));
    // (the sentence's own "a model in this model's unit" is the unit, whatever the line it continues says of "this model": Prey of the Blood God)
    if(sc.models === 'model' && /\bmodels? in (?:this|that|your|this model's|the bearer's) unit\b/.test(n)) delete sc.models;
    if(/\bselect one character model in your unit\b/.test(norm(u.prevS || '')) && /^(?:until [^,]*, )?that model's\b/.test(n)) sc.models = 'char';
    // (one model another unit selects: "select one friendly ORKS VEHICLE model …:" then "That VEHICLE model's attacks have …")
    if(/\bselect one (?:other )?friendly [^.]*? model\b/.test(norm(u.lead + ' ' + (u.prevS || ''))) && /^that [a-z ]*model's attacks\b|\beach time that [a-z ]+ makes an attack\b/.test(n)) sc.models = 'one';
    const ruleKind = u.sec && (src.table || []).some(r => u.sec === r[0] || String(u.sec).startsWith(r[0] + ' · ')) ? kindOf(norm(String(src.text || '').split('\n')[0])) : '';
    // (attacks against an enemy unit in a state the lead gives it until the end of the turn, "That unit is busted until the end of the turn:"
    // then "Friendly SPEED FREEKS units' attacks that target a busted unit have [LETHAL HITS]." (the Orks' Bust 'Em): any attacks that turn, not
    // only the phase the lead names)
    let kind = kindOf(n) || (/\battacks\b/.test(n) && lastsOf(n) ? 'all' : '') || (/\battacks that target an? ([a-z-]+) unit\b/.test(n) && new RegExp('\\bthat (?:enemy )?unit is ' + (/\battacks that target an? ([a-z-]+) unit\b/.exec(n) || [])[1] + ' until the end of the turn\\b').test(leadN) ? 'all' : '') || (base && base.kind) || kindOf(leadN) || kindOf(norm(u.prevS || '')) || ruleKind || 'all';
    let reach = reachOf(V, u.s) || (base && base.reach) || (u.lead ? reachOf(V, u.lead) : null) || (u.prevS ? reachOf(V, u.prevS) : null);
    // an ability another rule says how it is used (its tag: Bondsman, "select one friendly ARMIGER model within 12" of that model"): the
    // models that rule selects ("While a model is affected by this ability")
    let byTag = false;
    if(!reach && src.tagText && /\ba model is affected by this ability\b|\bthat model\b/.test(n)){ reach = reachOf(V, src.tagText); byTag = !!reach; if(byTag) on.push(['selected', true]); }
    // (the next sentence names the weapons that gain what this one selects: "select one of the following abilities: … Until the end of
    // the phase, this model's Bolt of Change has that ability.")
    const nx1 = us[i + 1];
    if(nx1 && nx1.lineBody === u.lineBody && /\b(?:has|have) (?:that|the selected) abilit/.test(norm(nx1.s))){ const n1 = norm(nx1.s);
      Object.assign(sc, scopeOf(V, n1, ctx.weapons, nx1.s)); if(kindOf(n1)) kind = kindOf(n1); }
    const box = { quote:listQ || u.s, fx, on, kind };
    if(u.lead) box.lead = u.lead; else if(cont) box.lead = prev.u.s;
    if(Object.keys(sc).length) box.scope = sc;
    // (a stratagem's box for a unit it selects, not its own: "Select one friendly WORLD EATERS unit within 6" of your unit. … melee
    // weapons equipped by models in your WORLD EATERS unit have [LANCE]")
    if(reach && src.type === 'strat' && (/\bselect one (?:other )?friendly\b/.test(norm(u.prevS || u.lead || '')) || (base && base.stratReach))){ box.reach = reach; box.mark = 'selected'; }
    // (an aura a stratagem gives its unit: "Your unit has the following ability: Honoured Interred (Aura): Friendly ADEPTUS CUSTODES units
    // within 6" of this unit can re-roll hit rolls of 1")
    else if(reach && src.type === 'strat' && on.some(x => x[0] === 'aura') && /^friendly\b/.test(n)){ box.reach = reach; box.mark = 'aura'; }
    // (a stratagem's box for every friendly unit its words name as the attacker, not only its TARGET: "Until the end of the phase, each time a
    // friendly TYRANIDS model makes an attack that targets that enemy unit, if the attacking model's unit is within 6" of your SYNAPSE unit, …",
    // Irresistible Will; the condition on where they are stays in GW's words)
    else if(reach && src.type === 'strat' && !gone && /^(?:until the end of the (?:phase|turn|battle round|battle), )?each time an? friendly\b[^.,]*? makes an? (?:ranged |melee )?attack\b/.test(n)){ box.reach = reach; box.mark = 'friendly'; }
    if(reach && src.type !== 'strat'){ box.reach = reach; const t = norm(u.s + ' ' + (box.lead || '') + ' ' + (u.prevS || '') + (byTag ? ' select one ' : ''));
      box.mark = /\(aura\)|\baura\b/i.test(src.tag || '') || /\bwithin \d+" of (?:this|the bearer)\b/.test(t) && !/\bselect one\b/.test(t) ? 'aura' : /\bselect one\b/.test(t) ? 'selected' : 'friendly';
      if(/\bselect one other friendly\b|\bother friendly\b/.test(t)) box.notSelf = true;
      // (said after the unit has made those attacks, "after this unit has shot, select one enemy unit …" and a box for ranged attacks: for
      // other units' attacks, as a stratagem's afterAttack; its own fight is still to come)
      { const af = /\bafter this (?:unit|model) has (shot|fought)\b/.exec(t); if(af && kind === (af[1] === 'shot' ? 'ranged' : 'melee')) box.notSelf = true; } }
    // (an option of its rule lasts as long as the sentence that introduces the options says: "activate one of the following abilities until
    // the end of the battle", Blood Tithe)
    const ls = lastsOf(norm(u.s + ' ' + (u.lead || '') + ' ' + u.ctx + (nx1 && nx1.lineBody === u.lineBody && /\b(?:has|have) (?:that|the selected) abilit/.test(norm(nx1.s)) ? ' ' + nx1.s : '')))
      || (u.sec && src.type !== 'strat' && !/\buntil the end of the phase\b/.test(n) ? untilOf(optIntro(src)) || untilOf(optDur(src)) : ''); if(ls) box.lasts = ls;
    if(u.sec) box.opt = u.sec;
    // (a table of thresholds: "1+" of "how many Pact points you have gained" is "1+ Pact points")
    { const hm = /^\d+\+$/.test(u.sec || '') && /\bhow many ([A-Za-z' ]+?) you have\b/.exec(plainCase(src.text || '')); if(hm) box.opt = u.sec + ' ' + hm[1]; }
    if(u.or) box.or = true;
    if(u.pickLead) box.pickLead = true;
    // a re-roll of one die: how often, in GW's words (closed patterns): each time the unit is selected to shoot or fight ("Each time this
    // model is selected to shoot or fight", "When a friendly ADEPTUS CUSTODES unit is selected to attack"): one for the unit's attacks,
    // shared by its weapons; once per turn, once per battle round, once in the phase (Command Re-roll, 15.01)
    if(src.pickOf) box.excl = src.pickOf.name;
    if(fx.some(([id]) => /^one/.test(id))){ const t = norm([u.s, u.lead || '', u.prevS || '', u.ctx || ''].join(' '));
      const pool = fx.some(([id]) => id === 'oneAnyPhase') ? 'phase' : /\bonce per turn\b/.test(t) ? 'turn' : /\bonce per battle round\b/.test(t) ? 'round'
        : /\beach time (?:this|that) (?:model|unit) is selected to (?:shoot|fight|shoot or fight)\b|\bis selected to (?:attack|shoot|fight|shoot or fight)\b|\bwhen resolving those attacks\b/.test(t) ? 'selected' : '';
      if(pool) box.pool = pool; }
    // (a rule the unit uses, its words "… you can use this ability. If you do, …" anywhere in it (Try Dat Button!'s roll): each of its
    // boxes is had only when it is used)
    if(src.type !== 'strat' && /\b(?:you|it|this model|this unit) can use this ability\b/.test(norm(ownPart(src.text, u.s))) && !on.some(x => x[0] === 'used')) on.push(['used', true]);
    // (its tag, the database's: "Once per battle")
    if(/\bonce per battle\b/i.test(src.tag || '') && !on.some(x => x[0] === 'oncePerBattle')) on.unshift(['oncePerBattle', true]);
    if(/\bonce per turn\b/i.test(src.tag || '') && !on.some(x => x[0] === 'oncePerTurn')) on.unshift(['oncePerTurn', true]);
    // (the enemy unit it selects, by its keyword: "select one visible enemy VEHICLE unit … attacks that target that unit")
    if(on.some(x => x[0] === 'targetSelected') && !on.some(x => x[0] === 'targetKw')){ const t = /\bselect one (?:\*\*visible\*\* |visible )?enemy \*\*([A-Z][A-Z ]+?)\*\* unit\b/.exec([u.prevS || '', u.lead || '', u.s].join(' '));
      if(t){ const ks = Dv.tokens(V, t[1]); if(ks.length) on.push(['targetKw', ks.length === 1 ? { any:ks } : { all:ks }]); }
      // (one of two keywords, "select one enemy **MONSTER/VEHICLE** unit within 24\" of this unit" (the Orks' Pulsa Rokkit): either; only with
      // its distance, so no other faction's box changes)
      else { const t2 = /\bselect one (?:\*\*visible\*\* |visible )?enemy \*\*([A-Z][A-Z ]+(?:\/[A-Z][A-Z ]+)+)\*\* unit within \d+"/.exec([u.prevS || '', u.lead || '', u.s].join(' '));
        if(t2){ const ks = t2[1].split('/').map(x => Dv.tokens(V, x)); if(ks.every(k => k.length === 1)) on.push(['targetKw', { any:ks.map(k => k[0]) }]); } } }
    // (the units the enemy unit it selects cannot be, "select one **visible** enemy unit (excluding **Lone Operative** and **MONSTER/VEHICLE**
    // units)" (the Orks' Burna Bomb): which unit, in GW's words)
    if(on.some(x => x[0] === 'targetSelected')){ const ex = /\bselect one (?:visible )?enemy unit (\(excluding [^)]*\))/.exec(plainCase([u.prevS || '', u.lead || '', u.s].join(' ')).replace(/\*\*/g, ''));
      if(ex && !on.some(x => x[0] === 'q' && x[1] === ex[1])) on.push(['q', ex[1]]); }
    if(TARGET_RESTR.test(n) && !hasTargetCond(on, n)){ nc.push({ quote:u.s, why:'a condition on its target the script does not read: not counted without it', atk:true }); prev = { u, n, fx, sc, kind, reach, on }; continue; }
    if(gone){ if(reach){ box.reach = reach; box.mark = 'friendly'; } else { nc.push({ quote:u.s, why:goneWhy }); prev = { u, n, fx, sc, kind, reach, on }; continue; } }
    if(!box.reach && afterAttack(src, n)){ nc.push({ quote:u.s, why:'its unit has already attacked (WHEN): the attacks it helps are other units\'', atk:true }); prev = { u, n, fx, sc, kind, reach, on }; continue; }
    box.grp = u.grp; box.bullet = u.bullet;
    // (one sentence for two kinds of attack: "weapons equipped by that model have [LETHAL HITS], and melee weapons equipped by that model
    // have [LANCE]": a box for each)
    const two = /, and (melee|ranged) weapons equipped by\b/.exec(n);
    if(two){ const fa = findFx(n.slice(0, two.index)).fx, fb = findFx(n.slice(two.index)).fx;
      if(fa.length && fb.length){ boxes.push(Object.assign({}, box, { fx:fa, kind:kindOf(n.slice(0, two.index)) || 'all' }), Object.assign({}, box, { fx:fb, kind:two[1] }));
        prev = { u, n, fx, sc, kind, reach, on, stratReach:src.type === 'strat' && !!box.reach }; continue; } }
    boxes.push(box);
    prev = { u, n, fx, sc, kind, reach, on, stratReach:src.type === 'strat' && !!box.reach };
  }
  // another rule's two options at once for the unit it selects ("the Conqueror Imperative and Protector Imperative are both active for that
  // unit", Icon of War's The Fires of Mars; verify/derive.js label-named-option): its picks together, where its words reach
  const both = [];
  for(const u of us){ const m = BOTH_RE.exec(plainCase(u.s)); if(!m || !m[2]) continue;
    const r = reachOf(V, u.s); if(!r) continue;
    both.push(Object.assign({ names:[m[1], m[2]], quote:u.s, reach:r, mark:/\bselect one\b/.test(norm(u.s)) ? 'selected' : 'friendly' }, u.sec ? { opt:u.sec } : {}, lastsOf(norm(u.s)) ? { lasts:lastsOf(norm(u.s)) } : {})); }
  // a model of the unit not on the battlefield yet, by one fixed pattern of GW's words ("If your Canis Rex model is destroyed, this model is
  // treated as a model disembarking from a destroyed Transport", Using Sir Hekhtur): until that model is destroyed
  const em = src.type === 'ability' ? /\bIf your ([A-Z][\w'’ -]*?) model is destroyed, this model is treated as a model disembarking from a destroyed (?:Transport|TRANSPORT)\b/.exec(plainCase(src.text || '')) : null;
  // a unit always riled up by its own words, one fixed pattern ("- This unit is **riled up**.", Super Runts): the Waaagh! army rule's
  // riled-up lines say so
  const riled = src.type === 'ability' && /^(?:-\s+)?this unit is riled up\.?$/m.test(String(src.text || '').split('\n').map(l => norm(l).trim()).join('\n'));
  // (a stratagem whose TARGET was just destroyed and no box for the units its words name: its EFFECT, not counted, as one)
  if(gone && !boxes.length && !nc.some(x => x.why === goneWhy)) nc.unshift({ quote:plainCase(src.effect), why:goneWhy });
  const dfn = defenceOf(src, us, V, ctx);
  // ("**Dat’s Weird:** The target unit has 4+ **InSv** until your unit has shot.", the Orks' Unpredictable Genius: the enemy unit this unit's
  // attacks target, its save against them; no defence of this unit's, not counted, on the attack side)
  { const tgtU = q => /^(?:[^:"]{1,40}:\s+)?the target unit has\b/.test(norm(String(q || '')));
    for(const b of (dfn.d || []).filter(x => tgtU(x.quote))){ dfn.d.splice(dfn.d.indexOf(b), 1); if(!nc.some(x => x.quote === b.quote)) nc.push({ quote:b.quote, why:'its words are read by no catalogue effect', atk:true }); }
    for(const b of (dfn.dnc || []).filter(x => tgtU(x.quote))){ dfn.dnc.splice(dfn.dnc.indexOf(b), 1); if(!nc.some(x => x.quote === b.quote)) nc.push({ quote:b.quote, why:'its words are read by no catalogue effect', atk:true }); } }
  const st = statOf(src, us, V);
  const snc = statNc(src, st, dfn.d, boxes, V);
  // (and any other sentence with words of these numbers no box, no not-counted entry reads: listed not counted, never silent; about saving
  // throws or attacks against the unit, the defence side's)
  for(const x of unread(src, [boxes, nc, dfn.d, dfn.dnc, st, snc])){ const n = norm(x), u = us.find(y => quoteKey(y.s) === quoteKey(x));
    if(/\bsav(?:e|ing throw)s?\b|\bsave rolls?\b/.test(n) || (!enemyState(u, n) && DEFENCE.concat(DEF_CTX).some(re => re.test(n))) || (u && (defenceLead(u) || enemyLeadThat(u, n)))){ dfn.dnc.push({ quote:x, why:E.DNC.unread.why });
      // (one sentence about its own Hit or Wound roll and a saving throw for it, "after a Hit roll, a Wound roll or a saving throw is made
      // for this model" (Altered Reality, Pledge of Unholy Fortune, Fates in Flux): its attacks' side too, not counted there either)
      if(OWN_ROLL.test(n) && !ATTACKED.test(n)) nc.push({ quote:x, why:'its words are read by no catalogue effect', atk:true }); }
    else nc.push(Object.assign({ quote:x, why:'its words are read by no catalogue effect' }, /\[[a-z]|\bweapons?\b|\bmakes? an? (?:ranged |melee )?attacks?\b/.test(n) ? { atk:true } : {})); }
  // (a weapon ability the words give "Or: If that attack already has [CLEAVE], +1 to the value of that [CLEAVE]" instead (the Orks' Mow 'Em
  // Down): the box is for attacks without that weapon ability only, scope wkwNot; the alternative listed not counted)
  { const alt = /\bor: if that attack already has \[([a-z][a-z -]*?)\], \+1 to the value of that \[\1\]/.exec(norm(String(src.type === 'strat' ? src.effect : src.text || '')));
    if(alt) for(const b of boxes) if((b.fx || []).length && b.fx.every(([id, p]) => FX[id] && new RegExp('^\\[' + alt[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(FX[id].label(p)))) b.scope = Object.assign({}, b.scope || {}, { wkwNot:alt[1].toUpperCase() }); }
  return Object.assign({ boxes:shape(boxes, src), nc, reach:reachOf(V, src.type === 'strat' ? '' : src.text || ''), both }, em ? { embarked:{ until:em[1] } } : {}, riled ? { riled:true } : {},
    dfn.d.length ? { d:dfn.d } : {}, dfn.dnc.length ? { dnc:dfn.dnc } : {}, dfn.dreach ? { dreach:dfn.dreach } : {}, st.length ? { st } : {}, snc.length ? { snc } : {});
}

// (a roll the unit makes for its own attacks, named beside a saving throw; not one of an enemy's attacks against it)
const OWN_ROLL = /\b(?:after|just after)\b[^.]*\b(?:a |an )?hit roll, (?:a |an )?wound roll\b[^.]*\bsaving throw\b[^.]*\b(?:is made|made|making)\b|\bjust after making a hit roll, a wound roll or a saving throw\b/;
const ATTACKED = /\battacks? (?:that|which) targets?\b|\btargeted\b|\ballocated to\b|\byour opponent\b|\btheir army\b/;
// ---- the sentences of a source with words of the numbers (hit, wound, AP, damage, saves, Feel No Pain, OC, Move, a weapon ability) that no
// box or not-counted entry of it quotes (each list's quotes, a pick's and a part's too): verify/coverage.js silent holds BOXES to the same,
// with its own words
const UNREAD_WORDS = /\bbenefit of cover\b|\bhit rolls?\b|\bwound rolls?\b|\bdamage rolls?\b|\barmou?r penetration\b|\bap\b|\bdamage characteristic\b|\bsaving throws?\b|\bsave rolls?\b|\binvulnerable save\b|\bfeel no pain\b|\bobjective control\b|\boc\b|\bmove characteristic\b|(?:^|\s)[+-]\d+"? m\b|\[[a-z][a-z -]*?(?: \d\+?| d3)?\]|\bcritical (?:hit|wound)\b|\battacks characteristic\b|\bstrength characteristic\b|\b(?:attacks|strength)(?:,? (?:and )?(?:attacks|strength|damage))+ characteristics\b/;   // (and several named at once, "the Attacks and Strength characteristics", Talisman of Burning Blood)
const quoteKey = t => norm(String(t).replace(/^\s*-\s+/, '')).replace(/^[^:"]{1,40}:\s+/, '').replace(/[.\s]+$/, '').trim();
const quotesOf = lists => lists.flat().filter(Boolean).flatMap(b => [b.quote, b.part && b.part.quote].concat((b.pick || []).flatMap(p => [p.quote, p.part && p.part.quote]))).filter(Boolean)
  .flatMap(q => String(q).split('\n')).map(quoteKey).filter(Boolean);
// (a weapon's profile in its words, "Da Gobshot Thunderbuss: 24" A6 BS4+ …", is the weapon's; a designer's note is no rule)
// (a line that leads a list, ending ":", is its bullets' context: "Your unit's [Torrent] attacks have:")
const notRule = n => /\b\d+" a[\dd]+ (?:bs|ws)\d\+|\bmelee a[\dd]+ ws\d\+/.test(n) || /^designer's note:/.test(n) || /:\s*$/.test(n);
function unread(src, lists){
  // (a quote's example in brackets, "(e.g. [RAPID FIRE 1] becomes [RAPID FIRE 2])", reads none of its words: "[Rapid Fire 1]." its own line,
  // Close-Range Dakka)
  const qs = quotesOf(lists).map(q => q.replace(/\s*\(e\.g\. [^)]*\)/g, '').trim()).filter(Boolean), out = [];
  const text = src.type === 'strat' ? src.effect : [src.text || ''].concat((src.table || []).map(r => r.slice(1).join('\n'))).join('\n');
  for(const u of sentencesOf(text)){ const n = norm(u.s), k = quoteKey(u.s);
    if(!UNREAD_WORDS.test(n) || notRule(n) || qs.some(q => k.includes(q) || q.includes(k))) continue;
    out.push(u.s); }
  return out;
}

// ---- a characteristic of a unit's (or an enemy's) models its words change that no stat box counts: "add 2" to the Move characteristic of
// models in that unit" in an aura (Time Flux), a stratagem's "+1 OC" (Territorial Obsession), "that enemy model has -1 OC" (Terror Troops),
// "add 2" to this model's Move characteristic" (Daemonic Allegiance), "an Objective Control characteristic of 15" (Singular Purpose). The
// unit screen's lines under a profile count only an army or detachment rule's stat boxes (statOf); these are listed there "not counted here:
// see the rule" (snc: { quote, stat (M, OC, T, Sv, W, Ld), why }), never silent. T and Sv a defence box reads (DF t, svSet, svPlus) are
// counted on the defence side.
const STAT_OF = { move:'M', m:'M', 'objective control':'OC', oc:'OC', toughness:'T', t:'T', save:'Sv', sv:'Sv', wounds:'W', w:'W', leadership:'Ld', ld:'Ld', advance:'Advance', charge:'Charge' };
const ST_NAMES = 'move|objective control|toughness|save|wounds|leadership';
// (a change of it: add or subtract, improve or worsen, halve, ignore modifiers to it, "+1 OC", "has a Move characteristic of 10"", "the
// Objective Control characteristic of models in this unit is 1"; not a comparison, "a Toughness characteristic of 5 or less")
const STAT_RE = new RegExp('\\b(?:add|subtract) (?:\\d+|d3)"? (?:to|from) (?:the |this model\'s |its |that model\'s |this unit\'s |that unit\'s |the bearer\'s )?(' + ST_NAMES + ') characteristics?\\b'
  + '|\\b(?:has|have) (?:an? )?[+-]\\d+"? ((?:oc|m|t|sv|w|ld)(?:(?:,|,? and) (?:oc|m|t|sv|w|ld))*)\\b'
  + '|\\b(?:has|have) (?:[^.;]*? and )?an? (' + ST_NAMES + ') characteristic of \\d'
  // (and GW's "worsen that units Leadership characteristic by 1", The Dirgeheart of Kharis: "that unit's" with its apostrophe left out;
  // only that spelling: "that unit’s" with it (The Silent King's) is not read here yet, a finding of 9 Dec 2026)
  + '|\\b(?:improve|worsen|halve|double) (?:the |this model\'s |its |that [a-z\' ]*?model\'s |that units )?((?:' + ST_NAMES + ')(?: and (?:' + ST_NAMES + '))?) characteristics?\\b'
  + '|\\bignore any or all modifiers to (?:its |this model\'s |the )?(' + ST_NAMES + ') characteristic\\b'
  + '|\\bthe (' + ST_NAMES + ') characteristic of [^.;]*? is \\d'
  // (a second characteristic the same verb changes: "Improve this model's Objective Control characteristic by 2 and its Leadership characteristic by 1")
  + '|\\band (?:its|this model\'s|that model\'s|their) (' + ST_NAMES + ') characteristics? by \\d'
  // (its Advance and Charge rolls, effects.js ST advanceAdd and chargeAdd: "add 1 to Charge rolls made for the bearer's unit", "subtract 2
  // from Advance and Charge rolls made for it", "This unit has +1 to charge rolls", "This unit has +1 to advance rolls and charge rolls"
  // (Auric Eagle, Angel’s Wrath, Honour or Death: both rolls); not a re-roll)
  + '|\\b(?:add|subtract) (?:\\d+|d3) (?:to|from) (advance rolls and charge|advance and charge|advance|charge) rolls\\b|\\b(?:has|have) [+-]\\d+ to (advance rolls and charge|advance and charge|advance|charge) rolls\\b', 'g');
const statWords = n => [...new Set([...String(n).matchAll(STAT_RE)].flatMap(m => { const w = (m.slice(1).find(Boolean) || '').replace(/ rolls\b/g, ''); return w.split(/,? and |, /).map(x => STAT_OF[x.trim()]).filter(Boolean); }))];
function statNc(src, st, d, b, V){
  const out = [];
  // (a box whose quote is this sentence, or part of it: "**Aegis Protocol:** Add 1 to the Toughness …" is the box "Add 1 to the Toughness …")
  const mine = (x, n) => { const q = norm(x.quote); return !!q && (n.includes(q.replace(/\.$/, '')) || q.includes(n.replace(/\.$/, ''))); };
  const text = src.type === 'strat' ? src.effect : [src.text || ''].concat((src.table || []).map(r => r.slice(1).join('\n'))).join('\n');
  for(const u of sentencesOf(text)){ const n = norm(u.s), stats = statWords(n); if(!stats.length) continue;
    const left = stats.filter(k => !((st || []).some(x => mine(x, n) && x.st.some(([id]) => E.ST[id] && E.ST[id].stat === k)))
      && !(['T', 'Sv'].includes(k) && (d || []).some(x => mine(x, n) && (x.df || []).concat((x.pick || []).flatMap(p => p.df || [])).some(([id]) => (k === 'T' ? ['t'] : ['svSet', 'svPlus', 'armourPlus']).includes(id))))
      // (its own OC in a Damaged band, the attack side's FX oc)
      && !(k === 'OC' && (b || []).some(x => mine(x, n) && (x.fx || []).some(([id]) => id === 'oc'))));
    // (an enemy's characteristic: "that enemy model has -1 OC", "While a unit is wracked with agonies, subtract 2" from its Move": foe)
    // (not where the change is this unit's own: "If an enemy unit below starting strength is within 9" of this unit, this unit has +1 to
    // charge rolls", The Scent of Blood)
    // (and the target of this unit's attacks, "**Runtified:** The target unit has -1 **T** until your unit has shot." (Unpredictable Genius))
    const foe = (/\benemy (?:models?|units?)\b|^while a unit is\b/.test(n) || /^(?:[^:"]{1,40}:\s+)?the target unit has\b/.test(n)) && !/\b(?:this|your) unit has [+-]\d|\bmade for (?:this|your|the bearer's) unit\b/.test(n);
    // (whom it is for, as a stat box's: the friendly units its words name, in the sentence or the one before it (reach: "improve that WAR DOG
    // model's Leadership", Dread Dominion), and a keyword of the unit its words need (on: selfKw, "If this model has the SLAANESH keyword"))
    const reach = foe || !V ? null : reachOf(V, u.s) || (u.prevS ? reachOf(V, u.prevS) : null);
    // (only where the keyword governs the whole sentence, it opens it: not Full Tilt's ", or 9" instead if your unit is an ARMIGER or DESTRIER unit")
    // (and "While this model is leading a unit": leading, a fact of the list, the unit leads one)
    const on = (V && /^if this (?:model|unit) has the\b/.test(n.replace(/^[^:"]{1,40}:\s+/, '')) ? condsOf(V, u.s, '', { stat:true, inherit:true }).filter(([id]) => id === 'selfKw') : [])
      .concat(COND.leading.pats.some(re => re.test(n)) ? [['leading', true]] : []);
    for(const k of left) if(!out.some(x => x.quote === u.s && x.stat === k)) out.push(Object.assign({ quote:u.s, stat:k, why:'it changes ' + (foe ? 'an enemy unit\'s ' : '') + (['Advance', 'Charge'].includes(k) ? k + ' rolls' : k) + ', which the lines under a profile count only from army and detachment rules' },
      foe ? { foe:true } : {}, reach && Object.keys(reach).length ? { reach } : {}, on.length ? { on } : {})); }
  return out;
}

// ---- a unit's own characteristics a rule's words change (effects.js ST: "add 2 to the Objective Control characteristic of models in that
// unit"), the unit screen's line under its profile, as stat boxes: { quote (the sentence), st:[[id, value]], on (COND and STCOND, read in that
// sentence alone: "while … is at its Starting Strength", "(excluding Battle-shocked units)"; any other "if / while / unless" in GW's words, q),
// reach (the friendly units it names, in the sentence or the one before it: "TZAANGORS units from your army", "LEGIO CYBERNETICA units from
// your army"), scope.models (a keyword: "of TZAANGOR models in that unit") }. An army or detachment rule's only.
const ST_SCOPE = /\bcharacteristic of \*\*([A-Z][A-Z' -]+?)\*\* models in\b/;
// (its sentences, every line of its text: a heading's too, "KEYWORDS" then "TZAANGORS units from your army have the BATTLELINE keyword, and
// while such a unit is not Battle-shocked, add 1 to …", which the attack side does not read)
const sentencesOf = text => { const out = []; for(const l of String(text || '').split('\n')){ const raw = l.trim().replace(/^-\s+/, '');
  // (not a heading, an italic line, nor an example: "**Example:** If you selected the Solar Watch detachment, …")
  if(!raw || /^[A-Z][A-Z ’'-]{3,}$/.test(raw.replace(/\*\*/g, '')) || /^\*[^*].*\*$/.test(raw) || /^\*\*Example:\*\*/.test(raw)) continue;
  // (not at an abbreviation's full stop, "(e.g. [CLEAVE 1] becomes [CLEAVE 2])", "i.e.": one sentence)
  const ss = raw.split(/(?<=[.!?])(?<!\be\.g\.)(?<!\bi\.e\.)\s+(?=[A-Z(*\[])/).map(x => x.trim()).filter(Boolean);
  ss.forEach((x, i) => out.push({ s:x, prevS:i > 0 ? ss[i - 1] : '' })); } return out; };
function statOf(src, us, V){
  if(src.type !== 'rule') return [];
  const out = [];
  // (a sentence under an option's heading is that option's, as an attack or defence box is: "**Idol of Burning Wrath (Aura)**" then
  // "While a friendly … add 1" to the Move characteristic …", Idols of Khorne; unitsOf gives each sentence its option)
  const secOf = new Map(unitsOf(src).filter(x => x.sec).map(x => [x.s, x.sec]));
  // (and its table's rows, each its option: Blessings of Khorne's "Unbridled Bloodlust · double 1+: This unit has +1 to charge rolls.")
  const rowS = (src.table || []).flatMap(r => sentencesOf(r.slice(1).join('\n')).map(u => Object.assign(u, { sec:r[0] })));
  for(const u of sentencesOf(src.text).concat(rowS)){
    const n = norm(u.s), st = [];
    for(const [id, f] of Object.entries(E.ST)) for(const re of f.pats){ const m = re.exec(n); if(m) st.push([id, +m[1]]); }
    if(!st.length) continue;
    const box = { quote:u.s, st, on:condsOf(V, u.s, '', { stat:true, inherit:true }) };
    // (a bullet's "**Surging Vitality:** …" names its option too, as the attack and defence boxes take it)
    const sec = u.sec || secOf.get(u.s) || (/^\*\*([^*]+?):\*\*\s/.exec(u.s) || [])[1]; if(sec) box.on.unshift(['opt', sec]);
    const r = reachOf(V, u.s) || (u.prevS ? reachOf(V, u.prevS) : null);
    if(r) box.reach = r;
    const mk = ST_SCOPE.exec(u.s); if(mk) box.scope = { models:mk[1].trim() };
    out.push(box);
  }
  return out;
}

// ---- the defence side: GW's sentences about attacks against the unit (or an enemy unit's attacks), and the defences the effects.js DF
// patterns find wherever they are (Feel No Pain, an invulnerable save, Stealth, Lone Operative …), as defence boxes: { quote, lead, df:[[id,
// value]] (effects.js DF), on (COND and DCOND), kind (the attacks it is against: 'ranged' | 'melee' | 'psychic' | 'all'), scope.models (the
// models of the unit it is for: 'model', the one with the ability; a keyword), reach / mark / notSelf (the friendly units it is given to),
// foe (an enemy unit's attacks, whatever they target), pick }. A sentence of that side no DF pattern reads is in dnc with its reason
// (effects.js DNC): never left out. dreach: a stratagem protecting a unit other than its TARGET (its WHEN's "targets a friendly X unit").
// (more ways of saying "about attacks against it" than DEFENCE has, for the defence side only)
const DEF_CTX = [/\battacks that target that (?!enemy\b)[a-z' ]+ unit\b/, /\bwhen this unit is selected as the target of an attack\b/, /\bin that enemy unit makes an? (?:\w+ )?attack\b/,
  /\bthat enemy unit's (?:ranged |melee )?weapons have\b/, /\bweapons equipped by models in that unit have the \[hazardous\]/, /\bis allocated to (?:a model in (?:your|that) unit|that model|an? [a-z' ]+ model from your army)\b/,
  /\bwhen a saving throw (?:made )?for [^.]*? is failed\b/, /\bjust after a saving throw is failed\b/, /\bmade against (?:your|this|that) unit\b/, /^attacks allocated to (?:this|that) (?:model|unit)\b/];
const DEF_WORDS = /\battacks?\b|\bhit rolls?\b|\bwound rolls?\b|\bdamage\b|\bsav(?:e|ing)\b|\btarget|\bdestroyed\b/;
const FOE = /\bin that enemy unit makes\b|\bwhile an enemy unit\b[^.]*?\bin that unit makes\b|\bthat enemy unit's [a-z ]*weapons\b|\bweapons equipped by models in that unit\b/;
function findDf(n0){
  let t = ' ' + String(n0) + ' ';
  const out = [];
  for(const [id, f] of Object.entries(E.DF)) for(const re of f.pats) t = t.replace(new RegExp(re.source, 'g'), (...m) => { const at = m[m.length - 2], v = typeof m[1] === 'string' && /^\d$/.test(m[1]) ? +m[1] : true; out.push([[id, v], at]); return ' '.repeat(m[0].length); });
  return { df:out.sort((a, b) => a[1] - b[1]).map(x => x[0]), rest:t };
}
const dncOf = n => { for(const [id, x] of Object.entries(E.DNC)) if(x.pats.some(re => re.test(n))) return id; return null; };
// the models of the unit a sentence gives it to (GW's words, closed patterns): a keyword ("that CHARACTER has", "KASTELAN ROBOT models in that
// unit", "that model has" after "a CYBERNETICA DATASMITH model is leading this unit"), or the one model with the ability ("this model", "the bearer")
function defModels(s, on){
  let m;
  const pc = plainCase(s);
  if((m = /\bthat ([A-Z][A-Z' -]*[A-Z])(?: model)? has\b/.exec(pc))) return m[1].trim();
  if((m = /\b([A-Z][A-Z' -]*[A-Z]) models in that unit\b/.exec(pc))) return m[1].trim();
  const n = norm(s), lb = (on || []).find(x => x[0] === 'ledBy');
  if(lb && /\bthat model has\b/.test(n)) return lb[1].toUpperCase();
  if(/\bmodels? in (?:this|that|your|the bearer's|this model's) unit\b|\b(?:this|that|your) unit\b/.test(n.replace(/\bwhile (?:this model|the bearer) is leading a unit,? /, ''))) return '';
  if(/\b(?:this model|the bearer|this psyker)\b/.test(n)) return 'model';
  return '';
}
function defenceOf(src, us, V, ctx){
  const d = [], dnc = [];
  if(src.type === 'core' && src.wkw) return { d, dnc };   // (a weapon's own ability: about its attacks)
  // a stratagem: its WHEN says the moment; words of it no standard trigger is ("within range of an objective", "suffers a mortal wound",
  // "just after a saving throw is failed for …") are a condition in its words
  let whenQ = null, dreach = null;
  if(src.type === 'strat'){ const w = plainCase(src.when || '').split(/(?<=\.)\s+/)[0].replace(/\.\s*$/, ''), rest = norm(w).replace(/^(?:any phase|(?:(?:start|end) of )?(?:your opponent's |your |the )?(?:command|movement|shooting|charge|fight) phase(?: or the (?:shooting|fight) phase)?),?\s*/, '');
    if(rest && !/^(?:just after an enemy unit has selected its targets|when an enemy unit targets a friendly [^.]+? unit(?: \([^)]*\))?)$/.test(rest) && !/^(?:just after|when) an enemy unit (?:has selected its targets|targets a friendly [^.]+? unit(?: \([^)]*\))?)$/.test(rest)) whenQ = w;
    // (the unit it protects is not its TARGET: "TARGET: One friendly GRETCHIN unit within 3" of that ORKS INFANTRY unit", "… within 6" of a
    // friendly WORLD EATERS unit that was selected as the target")
    const tn = norm(src.target || ''), wt = /\bwhen an enemy unit targets (a friendly .+? unit(?: \([^)]*\))?)/.exec(plainCase(src.when || '')), tt = /\bof (a friendly .+? unit) that was selected as the target\b/.exec(plainCase(src.target || ''));
    if(tt) dreach = reachOf(V, src.target.slice(src.target.search(/\bof a friendly\b/) + 3));
    else if(wt && !/^that\b/.test(tn)) dreach = reachOf(V, src.when.slice(src.when.search(/\ba friendly\b/)));
  }
  let prev = null;
  for(let i = 0; i < us.length; i++){
    const u = us[i], n = norm(u.s), ln = norm([u.lead || '', u.ctx || ''].join(' '));
    if(!u.bullet && u.first) prev = null;
    if(/^\s*example:/.test(n) || /\bfast dice rolling\b/.test(n)) continue;
    if(ENEMY_TGT.test(n)){ prev = null; continue; }   // (an attack on an enemy unit the sentence names: the attack side's, above)
    // (and a sentence that opens with the test the enemy unit an earlier sentence selects must take, "select one enemy **VEHICLE** unit within 12"
    // … That unit must take a Leadership test: if that test is passed, until the end of the phase, each time a model in that unit makes an attack,
    // subtract 1 from the Hit roll; …" (Lord of Machines): that enemy unit's attacks, the defence side's (foe), not this unit's)
    // (or, the test a sentence of its own, "select one enemy **VEHICLE** unit **visible** to the bearer. That unit must take a Leadership test. Until
    // the end of the phase, each time a model in that unit makes an attack, subtract 1 from the Hit roll and, if that Leadership test was failed, …"
    // (the Necrons' Animus Damper): the same, the sentence before it the test and the one before that the enemy unit's selection)
    const testFirst = (() => { const t = norm(String(src.text || '')), at = t.indexOf(n.slice(0, 40)); return at > 0 && /\bselect one (?:visible )?enemy\b[^.]*?\bunit\b[^.]*\.\s*that unit must take a leadership test\.\s*$/.test(t.slice(0, at)); })();
    const enemyTest = (/^that unit must take a leadership test: if that test is passed,[^.]*?\beach time a model in that unit makes an attack\b/.test(n) && /\bselect one (?:visible )?enemy\b[^.]*?\bunit\b/.test(norm(u.prevS || '')))
      || (/^until the end of the phase, each time a model in that unit makes an attack\b/.test(n) && /^that unit must take a leadership test\.$/.test(norm(u.prevS || '')) && testFirst);
    const enemyThat = /\bselect one (?:visible )?enemy unit\b/.test(norm(u.prevS || '') + ' ' + n) && /\b(?:models in that unit|that unit's)\b/.test(n) && !/\btargets? that (?:enemy )?unit\b/.test(n) || enemyLeadThat(u, n) || enemyTest;
    let inCtx = DEF_OF(u, n) || defenceLead(u) || DEF_CTX.some(re => re.test(n)) || enemyThat || (u.bullet && !!u.lead && DEFENCE.concat(DEF_CTX).some(re => re.test(norm(u.lead))))
      || (src.type === 'strat' && DEF_CTX.slice(6, 8).some(re => re.test(norm(src.when || ''))))
      || (/^if (?:it|you|they) do(?:es)?\b/.test(n) && DEF_CTX.some(re => re.test(norm(u.prevS || u.lead || ''))));
    // (a sentence that continues a defence one: "If that Battle-shock test was failed, subtract 1 from the Wound roll as well")
    const cont = !!prev && !!prev.def && (/^if (?:it|you|they) do(?:es)?\b/.test(n) || /\bas well\.?$|\binstead\.?$/.test(n));
    if(cont) inCtx = true;
    // (its own unit's attacks, a box of the attack side, whatever line it is under: "This unit's melee attacks have +1 to hit rolls")
    const own = !cont && (enemyState(u, n) || !DEFENCE.concat(DEF_CTX).some(re => re.test(n))) && !enemyThat && findFx(n).fx.length > 0;
    if(own) inCtx = false;
    const { df:all } = findDf(n.replace(/\(excluding psychic attacks\)/g, ' '));
    const nx = dncOf(n);
    // (a defence of the TRANSPORT the unit is embarked within, "A **TRANSPORT** unit (excluding **WALKER** units) this unit is embarked within
    // has: - +2" M. - 5+ InSv." (the Orks' Blitzboss): that TRANSPORT's, not this unit's; not counted here)
    if(u.bullet && /\ba transport unit\b[^.]*?\bthis unit is embarked within has:\s*$/.test(norm(u.lead || '')) && all.length){ dnc.push({ quote:u.s, why:E.DNC.unread.why }); prev = null; continue; }
    // (words of which units can target it, or of its destroyed models: not counted, whatever else they name: "… if your unit has the Lone
    // Operative ability")
    const df = ['targeting', 'onDeath'].includes(nx) ? [] : all.filter(([id]) => E.DF[id].only || inCtx);
    if(!df.length){
      // (a line that leads others, ending ":", is their context, not words of its own)
      if((nx || (inCtx && DEF_WORDS.test(n + (u.bullet ? ' ' + norm(u.lead || '') : '')))) && !/:\s*$/.test(u.s)) dnc.push(Object.assign({ quote:u.s, why:E.DNC[nx || 'unread'].why }, !nx && u.bullet && u.lead ? { under:u.lead } : {}));
      prev = inCtx ? { def:true, u } : null; continue;
    }
    // its conditions (COND and DCOND), its moment's words (a stratagem's WHEN), the option it is
    // (a sentence of several clauses: its conditions up to the last clause with a defence, "on a 2-5, … subtract 1 from the Hit roll; on a 6, …")
    const cutRe = /(?:,? and,? |; )(?=(?:until|that|each|all|models|melee|ranged|on a)\b)/i, ps = plainCase(u.s.replace(/~~[^~]*~~\/?/g, '')).split(cutRe);
    let last = 0; ps.forEach((x, j) => { if(findDf(norm(x)).df.length) last = j; });
    const sCut = ps.slice(0, last + 1).join(' ');
    // (a sentence with an "If …" of its own after another "If …" sentence of the same line, neither continuing the other ("If your unit has the
    // NECRON WARRIORS keyword, … 5+ invulnerable save. If your unit has the IMMORTALS keyword, … 4+ invulnerable save.", Microscarab Swarm):
    // its own condition only, not the sentence before it's)
    const sibIf = !u.bullet && !!u.lead && u.lead === u.prevS && /^if\b/.test(n) && /^if\b/.test(norm(u.lead)) && !/\b(?:as well|instead)\.?$/.test(n);
    let on = condsOf(V, sCut, sibIf ? '' : src.type === 'strat' ? u.lead || '' : [u.lead, u.ctx].filter(Boolean).join(' '), { def:true });
    // (the attacking unit's target is this unit: no condition on the target; the same words as another condition are said once)
    on = on.filter(([id]) => !/^target|^closest|^maxT$/.test(id));
    if(on.some(x => x[0] === 'battleline6')) on = on.filter(x => !(x[0] === 'selfKw' && /^battleline$/i.test(x[1])));
    for(const nf of on.filter(x => x[0] === 'nearFriendly' && x[1].not)) on = on.filter(x => !(x[0] === 'q' && norm(x[1]) === '(excluding ' + nf[1].not + ' units)'));
    // ("once per battle round" is not once per battle)
    if(/\bonce per battle round\b/.test(norm(sCut + ' ' + (u.lead || ''))) && !/\bonce per battle(?! round)\b/.test(norm(sCut + ' ' + (u.lead || '')))){ on = on.filter(x => x[0] !== 'oncePerBattle'); if(!on.some(x => x[0] === 'q' && /^once per battle round$/i.test(x[1]))) on.unshift(['q', 'Once per battle round']); }
    // (a cost of its own: "+1CP Or: …")
    { const cp = /^\+\d+CP\b/.exec(plainCase(u.s)); if(cp) on.push(['q', cp[0]]); }
    if(whenQ && !on.some(x => x[0] === 'q' && x[1] === whenQ)) on.push(['q', whenQ]);
    if(src.type === 'strat'){ const tg = plainCase(src.target || '').replace(/\.\s*$/, ''); if(/\bwithin (?:engagement range|\d+") of\b/.test(norm(tg)) && !on.some(x => x[0] === 'q' && x[1] === tg)) on.push(['q', tg]); }
    if(/^if (?:it|you) do(?:es)?\b/.test(n) || /\bif (?:it|you) do(?:es)?:\s*$/.test(norm(u.lead || '')) || /\b(?:you|it|this model|this unit) can use this ability\b/.test(norm(ownPart(src.text, u.s)))){ if(!on.some(x => x[0] === 'used')) on.push(['used', true]); }
    if(/\bonce per battle\b(?! round)/i.test(src.tag || '') && !on.some(x => x[0] === 'oncePerBattle')) on.unshift(['oncePerBattle', true]);
    if(/\bonce per turn\b/i.test(src.tag || '') && !on.some(x => x[0] === 'oncePerTurn')) on.unshift(['oncePerTurn', true]);
    if(src.pickOf && !on.some(x => x[0] === 'opt')){ const at = /^(At the start of [^,]+|In your [^,]+ phase)/i.exec(plainCase(src.pickOf.text)); on.unshift(['opt', src.pickOf.name + ': the one selected' + (at ? ' (' + at[1].replace(/^./, c => c.toLowerCase()) + ')' : '')]); }
    if(u.sec && !on.some(x => x[0] === 'opt')) on.unshift(['opt', u.sec]);
    optUse(src, u, on);
    // (one of several to pick: "select one of the following", "Or:": a choice, its line's words)
    const pickLead = !!u.lead && PICK_LEAD.test(norm(u.lead));
    if((pickLead || u.or) && u.lead){ const q = plainCase(u.lead).replace(/:\s*$/, ''); if(!on.some(x => x[0] === 'q' && x[1] === q)) on.push(['q', q]); }
    // (a condition inside another one's words is said once)
    on = on.filter((x, j) => !(x[0] === 'q' && on.some((y, k) => k !== j && y[0] === 'q' && y[1] !== x[1] && y[1].includes(x[1]))));
    // (Lord of Machines' failed test, "; if that test is failed, that unit is not eligible to shoot this phase": no condition of the passed test's
    // −1, a clause of its own, not counted (the enemy unit's eligibility))
    if(enemyTest){ on = on.filter(x => !(x[0] === 'q' && /^if that test is failed\b/i.test(x[1])));
      const fl = /;\s*(if that test is failed, that unit is not eligible to shoot this phase)\.?$/i.exec(plainCase(u.s)); if(fl) dnc.push({ quote:fl[1], why:E.DNC.eligibility.why }); }
    // the kind of attack, clause by clause ("subtract 1 from the Hit roll and, until the end of the phase, that enemy unit's ranged weapons
    // have [HAZARDOUS]": two boxes)
    const segs = n.split(/(?:,? and,? |; )(?=(?:until|that|each|all|models|melee|ranged|on a)\b)/);
    // (a clause with a condition of its own, joined by "and, if …": "subtract 1 from the Hit roll, and, if that enemy unit is Below
    // Half-strength, subtract 1 from the Wound roll as well" (Encephalic Diffusion): that clause's defences have its condition, the
    // sentence's other defences do not; read in GW's words, as the sentence's own conditions)
    const ifOwn = sg => condsOf(V, (plainCase(u.s.replace(/~~[^~]*~~\/?/g, '')).split(IF_CUT_I).find(x => norm(x).trim() === sg.trim()) || sg).trim(), '', { def:true, inherit:true })
      .filter(([id]) => !/^target|^closest|^maxT$/.test(id));
    const groups = new Map();
    for(const sg0 of segs) for(const [j, sg] of sg0.split(IF_CUT).entries()){ const f = findDf(sg.replace(/\(excluding psychic attacks\)/g, ' ')); const fs = f.df.filter(([id]) => E.DF[id].only || inCtx); if(!fs.length) continue;
      const r = f.rest.replace(/\(excluding [^)]*\)/g, ' ').replace(DURATION_RE, ' ');
      const k = /\bpsychic attacks?\b|\bwith psychic weapons\b/.test(r) ? 'psychic' : kindOf(r) || '';
      const own = j ? ifOwn(sg) : [], gk = k + (own.length ? '\u0000' + JSON.stringify(own) : '');
      const g = groups.get(gk) || { k, fs:[], own }; g.fs = g.fs.concat(fs); groups.set(gk, g); }
    if(!groups.size) groups.set('', { k:'', fs:df, own:[] });
    // (the sentence's conditions less those of its "and, if …" clauses: the other defences' conditions)
    const ownAll = [...groups.values()].flatMap(g => g.own).map(x => JSON.stringify(x)), onBase = ownAll.length ? on.filter(x => !ownAll.includes(JSON.stringify(x))) : on;
    // (a state the lead gives an enemy unit: its words say when it is given, not which of that unit's attacks, Suppression Fire's "In your
    // Shooting phase, …")
    // (an enemy unit's state the lead gives it, "That enemy unit has the ability below …:" then "While a wobbled unit is attacking, its targets have
    // the benefit of cover against those attacks." (the Orks' Madcap Artillery): that enemy unit's attacks, any of them (foe))
    const atkState = /^while a [a-z-]+ unit is attacking, its targets\b/.test(n) && /\bthat enemy unit has the ability below\b/.test(norm(u.lead || ''));
    const base = (stateEnemy(u, n) || atkState ? '' : kindOf(norm(u.lead || '').replace(DURATION_RE, ' '))) || 'all';
    let reach = reachOf(V, u.s) || (u.lead ? reachOf(V, u.lead) : null) || (u.prevS && /^(?:that|those|models in that|until)\b/.test(n) ? reachOf(V, u.prevS) : null);
    let byTag = false;
    if(!reach && src.tagText && /\ba model is affected by this ability\b|\bthat model\b/.test(n)){ reach = reachOf(V, src.tagText); byTag = !!reach; if(byTag && !on.some(x => x[0] === 'selected')) on.push(['selected', true]); }
    const foe = ((FOE.test(n) || enemyLeadThat(u, n) || enemyTest) && !/\btargets? (?:this|your|the bearer|that [a-z ]+?) (?:unit|model)\b/.test(n) && (src.type !== 'strat' || stateEnemy(u, n))) || atkState;
    const models = defModels(u.s, on);
    // (Lone Operative, or a defence while within N" of other friendly units: its own, those units are where it is, not who has it)
    if(on.some(x => x[0] === 'nearFriendly') || df.every(([id]) => id === 'loneOp')) reach = null;
    // (how long it lasts, in GW's words, where that is longer than the phase: "until the start of your next Command phase", "until the start
    // of your next turn")
    const until = /\buntil the (?:start of your next (?:command phase|movement phase|turn)|end of (?:the|your opponent's next) (?:battle round|turn)|end of the battle)\b/i.exec(plainCase([u.lead || '', u.s, u.sec && src.type !== 'strat' && !/\buntil the end of the phase\b/.test(n) ? optIntro(src) + ' ' + optDur(src) : ''].join(' ')));
    // (a clause of the sentence with no defence the DNC patterns name: "on a 6, that enemy unit is not eligible to shoot this phase": not counted)
    for(const x of plainCase(u.s).split(/(?:,? and,? |; )(?=(?:until|that|each|all|models|melee|ranged|on a)\b)/i)) if(!findDf(norm(x)).df.length && dncOf(norm(x))) dnc.push({ quote:x.replace(/\.\s*$/, ''), why:E.DNC[dncOf(norm(x))].why });
    for(const { k, fs, own } of groups.values()){
      const box = { quote:u.s, df:fs, on:ownAll.length ? onBase.concat(own.filter(x => !onBase.some(y => JSON.stringify(y) === JSON.stringify(x)))) : on, kind:k || base };
      if(until) box.until = until[0].replace(/^U/, 'u');
      if(u.lead) box.lead = u.lead;
      if(models) box.scope = { models };
      if(foe) box.foe = true;
      else if(reach && src.type !== 'strat'){ box.reach = reach; const t = norm(u.s + ' ' + (u.lead || '') + ' ' + (u.prevS || '') + (byTag ? ' select one ' : ''));
        box.mark = /\(aura\)|\baura\b/i.test(src.tag || '') || /\bwithin \d+" of (?:this|the bearer)\b/.test(t) && !/\bselect one\b/.test(t) ? 'aura' : /\bselect one\b/.test(t) ? 'selected' : 'friendly';
        if(/\bselect one other friendly\b|\bother friendly\b|\bbecause of this [a-z' -]+ model\b/.test(t)) box.notSelf = true;
        // (a unit another selects, "select one other IMPERIAL KNIGHTS model …": the selected condition, as the box's mark says (Bearer of the
        // Evanescent Ion))
        if(box.mark === 'selected' && !box.on.some(x => x[0] === 'selected')) box.on = box.on.concat([['selected', true]]); }
      if(u.sec) box.opt = u.sec;
      box.grp = u.grp; box.pl = pickLead || u.or; if(u.prevS) box.prevS = u.prevS;
      d.push(box); }
    prev = { def:true, u };
  }
  // a faction's own term its words name (src.terms: the Pulse Jet's "pulse jet move"): the term's defences, had when the ability's sentence
  // naming it is (its words, quoted)
  for(const tm of src.terms || []){ const r = defenceOf({ type:'term', name:tm.name, text:tm.text }, unitsOf({ type:'term', text:tm.text }), V, ctx);
    const named = plainCase(String(src.text || '').split(/(?<=[.!?])\s+/).find(x => new RegExp('\\*\\*' + tm.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\*\\*', 'i').test(x)) || '').replace(/\.\s*$/, '');
    // (and, one of a section's abilities another selects, its pick: Pulse Jet, a Throttlerokkit Shokka Engine ability)
    const pk = src.pickOf ? [['opt', src.pickOf.name + ': the one selected' + ((at => at ? ' (' + at[1].replace(/^./, c => c.toLowerCase()) + ')' : '')(/^(At the start of [^,]+|In your [^,]+ phase)/i.exec(plainCase(src.pickOf.text))))]] : [];
    for(const b of r.d){ b.on = pk.concat([['q', named]], (b.on || []).filter(x => x[0] !== 'opt')); delete b.opt; b.term = tm.name; d.push(b); }
    for(const x of r.dnc) dnc.push(Object.assign(x, { term:tm.name })); }
  // the options of one pick ("select one of the following": two defences) are one box, each a pick
  const out = [];
  for(const b of d){ const l = out[out.length - 1];
    if(l && b.pl && l.pl && l.grp === b.grp && l.lead === b.lead){ if(!l.pick){ l.pick = [{ name:E.dfLabel(l.df), df:l.df, quote:l.quote }]; l.df = []; } l.pick.push({ name:E.dfLabel(b.df), df:b.df, quote:b.quote }); continue; }
    out.push(b); }
  for(const b of out){ delete b.grp; delete b.pl; }
  // (a sentence a box's conditions were read from, the line it hangs from or the one before it, is that box's context)
  const ctxOf = new Set(d.flatMap(b => [b.lead || '', b.prevS || '']).filter(Boolean));
  for(const b of out) delete b.prevS;
  // (and a line of the same list as a box with no reason of its own, "On a 1, this unit is battle-shocked": a cost of that box)
  const leads = new Set(d.map(b => b.lead).filter(Boolean));
  return { d:out, dnc:dnc.filter(x => ![...ctxOf].some(c => c.includes(x.quote)) && !(x.under && leads.has(x.under))).map(x => { delete x.under; return x; }), dreach };
}

// the boxes of one rule: bullets of one list with no conditions of their own are one box; a list that picks one ("Or:", "select
// one of the following") or a table that does is one box with its picks; "select either the X or Y ability" and ", or … instead"
// are picks too; a part of an option with a fact of its own is that option's part
function shape(list, src){
  const out = [];
  const condKey = b => JSON.stringify(b.on.filter(x => x[0] !== 'targetKw'));
  // "select either the [LETHAL HITS] or [SUSTAINED HITS 1] ability" / "Select the X or Y ability … You can instead select the X, Y and Z abilities"
  for(const b of list){
    const n = norm(b.quote);
    if(/\byou can instead select the\b/.test(n) && b.fx.length){ const prevB = out[out.length - 1]; if(prevB && prevB.pick){ prevB.pick.push({ name:E.fxLabel(b.fx), fx:b.fx, quote:b.quote }); b.merged = true; } }
    else if((/\bselect (?:either )?the \[[^\]]+\](?: or|,) /.test(n) || /\bselect one of the following abilities: \[/.test(n)) && b.fx.length > 1){ b.pick = b.fx.map(f => ({ name:FX[f[0]].label(f[1]), fx:[f], quote:b.quote })); b.fx = []; }
    else if(/, or [^.]*\binstead\b/.test(n)){ const [x, y] = b.quote.split(/, or /); const fa = findFx(norm(x)).fx, fb = findFx(norm(y)).fx;
      // (its own first step, when it has no effect: "spend one Flux token and add 3 to …")
      const pre = /^(.+?) and (?=(?:add|improve|subtract|re-roll)\b)/i.exec(y), pon = pre && !findFx(norm(pre[1])).fx.length ? [['q', plainCase(pre[1])]] : [];
      if(fa.length && fb.length){ b.pick = [{ name:E.fxLabel(fa), fx:fa, quote:x }, Object.assign({ name:E.fxLabel(fb), fx:fb, quote:y }, pon.length ? { on:pon } : {})]; b.fx = []; } }
    if(!b.merged) out.push(b);
  }
  // bullets of one list ("this model's melee attacks have: - +3 A. - +2 S.") with no conditions of their own: one box
  const merged = [];
  for(const b of out){
    const last = merged[merged.length - 1];
    if(last && b.bullet && last.bullet && b.grp === last.grp && !b.or && !b.pickLead && !last.pickLead && !last.pick && !b.pick && condKey(b) === condKey(last) && b.kind === last.kind && b.opt === last.opt){
      // (a list quoted whole by each of its lines: one quote, each effect once)
      const fk = new Set(last.fx.map(f => JSON.stringify(f)));
      last.fx = last.fx.concat(b.fx.filter(f => !fk.has(JSON.stringify(f)))); if(!(last.quotes || [last.quote]).includes(b.quote)) last.quotes = (last.quotes || [last.quote]).concat(b.quote); continue; }
    merged.push(b);
  }
  // a list that picks one: one box, each bullet a pick ("Or:" bullets, "select one of the following:")
  const res = [];
  for(const b of merged){
    const last = res[res.length - 1];
    if(last && b.bullet && b.grp === last.grp && (b.or || (b.pickLead && last.pickLead))){
      if(!last.pick){ last.pick = [{ name:E.fxLabel(last.fx), fx:last.fx, quote:last.quote, on:last.on }]; last.fx = []; }
      last.pick.push({ name:E.fxLabel(b.fx), fx:b.fx, quote:b.quote, on:b.on }); continue; }
    res.push(b);
  }
  // (the box's own conditions are those of every option, not the first option's alone: Fortis Doctrines' "- Below starting strength, …"
  // is its first option's condition, "- Or: at or below half-strength …" its second's)
  for(const b of res) if(b.pick && b.pick.every(o => Array.isArray(o.on))){ const J = x => JSON.stringify(x); b.on = (b.on || []).filter(x => b.pick.every(o => o.on.some(y => J(y) === J(x)))); }
  // a table whose rule picks one of its rows ("select one of the abilities listed below", "select one of the Doctrina Imperatives
  // below"): one box, a pick for each row; a fact part of a row (the Conqueror Imperative's +1 AP "if this unit has the BATTLELINE
  // keyword and/or …") is that pick's part
  const ruleN = norm(src.text || '');
  const tablePick = src.table && /\bselect one of the [a-z' ]+? (?:listed |presented |shown )?below\b/.test(ruleN);
  // a roll of one D6 or two D6 on a table (Try Dat Button!): each row, and each two rows
  const twoDice = src.table && /\broll either one d6 or two d6\b/.test(ruleN);
  let final = res;
  if(tablePick || twoDice){
    const rows = [], other = [];
    for(const b of res){ if(b.opt && (src.table || []).some(r => r[0] === b.opt)) rows.push(b); else other.push(b); }
    if(rows.length > 1){
      // (a row's line for every attack goes with its ranged and its melee lines: one pick for each kind of attack)
      const byKind = {}, kinds = [...new Set(rows.map(b => b.kind).filter(k => k !== 'all'))];
      for(const b of rows) for(const k of b.kind === 'all' ? (kinds.length ? kinds : ['all']) : [b.kind]) (byKind[k] = byKind[k] || []).push(b);
      final = other;
      for(const [kind, bs] of Object.entries(byKind)){
        const opts = new Map();
        for(const b of bs){ const bq = (b.quotes || [b.quote]).join('\n'), o = opts.get(b.opt) || Object.assign({ name:b.opt, fx:[], quote:bq, on:[] }, b.lead ? { lead:b.lead } : {});
          const facts = b.on.filter(x => x[0] === 'battleline6');
          if(facts.length) o.part = { on:facts, fx:b.fx, quote:bq }; else { if(o.fx.length) o.quote += '\n' + bq; o.fx = o.fx.concat(b.fx); o.on = o.on.concat(b.on); }
          opts.set(b.opt, o); }
        let pick = [...opts.values()];
        // (a condition every row has, "you can use this ability", is the box's, not each pick's)
        const J = x => JSON.stringify(x), common = (bs[0].on || []).filter(x => x[0] !== 'opt' && bs.every(b => (b.on || []).some(y => J(y) === J(x))));
        for(const o of pick) o.on = (o.on || []).filter(x => !common.some(y => J(y) === J(x)));
        if(twoDice){ const one = pick.slice(); for(let i = 0; i < one.length; i++) for(let j = i + 1; j < one.length; j++) pick.push({ name:one[i].name + ' and ' + one[j].name, fx:one[i].fx.concat(one[j].fx), quote:one[i].quote + '\n' + one[j].quote, on:[] }); }
        final.push({ quote:(bs[0].quotes || [bs[0].quote]).join('\n'), fx:[], on:common, kind, pick, scope:bs[0].scope, lasts:bs[0].lasts || lastsOf(norm(src.text || '')) || undefined, reach:bs[0].reach, tableRows:true });
      }
    }
  }
  // (a pick of one is a box: its option's name its label)
  // (a table's pick stays one, its key the rule's: a tick carries from the shooting into the fight by its pick)
  final = final.map(b => b.pick && b.pick.length === 1 && !b.tableRows ? Object.assign({}, b, { fx:b.pick[0].fx, on:(b.on || []).concat(b.pick[0].on || []), opt:b.pick[0].name, quote:b.pick[0].quote, part:b.pick[0].part, pick:undefined, tableRows:undefined }) : b);
  for(const b of final){ if(b.pick === undefined) delete b.pick; if(b.tableRows === undefined) delete b.tableRows; if(b.part === undefined) delete b.part;
    // a box that is one option of its rule says which (its label)
    if(b.opt && !b.tableRows && !(b.on || []).some(x => x[0] === 'opt')) b.on = [['opt', b.opt + (/\(these are all cumulative\)/.test(ruleN) ? ' (cumulative)' : '')]].concat(b.on || []); }
  // how many of the rule's boxes can be active at once, in its words ("activate up to two Blessings of Khorne")
  const lm = /\bactivate up to (one|two|three) ([a-z' ]+?) \(/.exec(ruleN);
  for(const b of final){
    if(lm && b.opt) b.limit = { n:['one', 'two', 'three'].indexOf(lm[1]) + 1, what:plainCase(lm[2]).replace(/^./, c => c.toUpperCase()) };
    if(b.on.length && b.on.every(x => x[0] === 'q' && /^If (?:you|it) do(?:es)?/.test(x[1]))) b.on = [];
    // (one option left of a list that picks one, the other about attacks against the unit: its lead says it is a choice)
    if(b.pickLead && !b.pick && b.lead && !b.on.some(x => x[0] === 'q')) b.on.push(['q', plainCase(b.lead).replace(/:\s*$/, '')]);
    for(const k of ['grp', 'bullet', 'or', 'pickLead', 'merged']) delete b[k];
    if(b.quotes){ b.quote = b.quotes.join('\n'); delete b.quotes; }
  }
  return final;
}

// ---- the sentences of a source that change no value of a unit's profile or weapons, each with what it does instead (ox: { quote, why }):
// the explicit "no value" reading builder.js needs before it may take GW's value for one the export prints otherwise (couldTouch). Only
// a sentence with a number or a word that changes a value, and no reading of the source's (box, words not counted) covering it, is
// looked at; one that matches no mechanic below gets no reading, and builder.js counts its source as one that could change any value.
// A sentence that also names a characteristic, a weapon's value or its abilities is never one of these.
const OX = [
  ['a heading of the lines that follow', /:$|^\d+\.$/],
  ['mortal wounds', /\bmortal wounds?\b/],
  ['wounds or models healed or returned', /\b(?:heals?|regains?|regain|returns?|return|restored?)\b[^.]*\b(?:wounds?|models?)\b|\bset (?:it|this model|that model) back up\b/],
  ['Command points or a stratagem\'s cost', /\b\d*cp\b|\bcommand points?\b|\bcp cost\b/],
  ['a test or roll of the battle (Battle-shock, Leadership, Desperate Escape, Psychic, a Blessings of Khorne roll, a Ritual)', /\bbattle-shock (?:test|roll)s?\b|\bleadership tests?\b|\bdesperate escape\b|\bpsychic tests?\b|\bblessings of khorne roll\b|\britual\b|\bbloodshed points?\b|\bblood tithe points?\b/],
  ['a move, setting up or embarking (not a characteristic)', /\b(?:normal|advance|fall back|surge|scout|pile-in|consolidation|emergency disembark|disembark|embark) moves?\b|\bmakes? a (?:normal|surge|scout) move\b|\bset (?:it|them|this unit|that unit|your unit) up\b|\bcan be set up\b|\bis set up\b|\bdeep strike\b|\bstrategic reserves\b|\breinforcements step\b|\bmoves as described\b|\bmore than \d+" horizontally\b|\bdetection range\b/],
  ['transport capacity', /\btransport capacity\b/],
  ['which models are eligible to fight', /\beligible to (?:fight|shoot|declare a charge)\b|\bfights? first\b|\bfight on death\b/],
  ['Deadly Demise', /\bdeadly demise\b/],
  ['a selection, what follows is its effect', /^(?:once per (?:turn|battle round|battle|phase),? )?(?:in|at|during|after|before|when|each time)\b[^.]*\b(?:you can|can) select\b(?![^.]*\b(?:add|subtract|improve|worsen|re-roll|has|have)\b)/],
  ['who can be selected as a target, and from where', /\bcan only be selected as the target\b|\bwithin \d+" of (?:this|that|the) (?:model|unit)\b[^.]*\bis selected to (?:fall back|shoot|fight)\b/],
  ['terrain and visibility', /\bterrain feature\b|\bvisible\b|\bplunging fire\b|\btowering\b/],
  ['an example', /^\*[^*].*\*$/],
  ['a roll of the rule\'s dice, its results said where they are used', /^(?:to do so, )?roll (?:one|two|three|four|five|six|seven|eight|\d+) d\d+\.?$/],
  ['which dice results a choice needs', /\bdice results?\b|\ba double or triple\b/],
  ['a model that fights on after it is destroyed', /\bdo not remove (?:it|this model|that model|the destroyed model) from play\b/]
];
const OX_NOT = /\bcharacteristics?\b|\b(?:attacks?|strength|armour penetration|damage|ballistic skill|weapon skill|toughness|save|invulnerable save|wounds characteristic|leadership characteristic|objective control|move characteristic)\b[^.]*\bby \d|\[[a-z -]+\]|\b[+-]\d+ (?:a|s|ap|d|bs|ws|t|sv|w|ld|oc)\b|\b\d\+ invulnerable save\b|\bimprove\b|\bworsen\b/;
const OX_VALUE = /\d|\b(?:improve|improved|worsen|worsened|halve|halved|double|doubled|characteristics?|equal to|the same as|instead of|replace)\b/;
const oxSentences = t => String(t || '').split('\n').flatMap(l => l.trim().replace(/^-\s+/, '').split(/(?<=[.!?:])\s+(?=[A-Z*(\[-])/)).map(x => x.trim()).filter(x => x && !/^[A-Z][A-Z ’'-]{3,}:?$/.test(x.replace(/\*\*/g, '')));
function otherOf(src, o){
  const q = []; JSON.stringify(o || {}, (k, v) => { if(k === 'quote' && typeof v === 'string') q.push(norm(v).replace(/\.$/, '')); return v; });
  const text = src.type === 'strat' ? src.effect : [src.text || ''].concat((src.table || []).map(r => r.slice(1).join('\n'))).join('\n'), out = [];
  for(const t of oxSentences(text)){ const n = norm(t).replace(/^[^:]{1,40}:\s+(?=\S)/, '').replace(/\.$/, ''); if(!OX_VALUE.test(n)) continue;
    if(q.some(x => x && (x.includes(n) || n.includes(x)))) continue;
    if(OX_NOT.test(n) && !/:$/.test(n)) continue;
    const hit = OX.find(([, re]) => re.test(n)); if(hit) out.push({ quote:t, why:hit[0] }); }
  return out;
}
module.exports = { enemyState, otherOf, oxSentences, OX_VALUE, unread, quotesOf, quoteKey, notRule, statNc, statWords, STAT_RE, EVERY_FRIENDLY, WEAPON_KW, weaponExcl, extract, statOf, sentencesOf, cpNoteOf, findFx, findDf, defenceOf, DEF_CTX, condsOf, targetKw, scopeOf, reachOf, unitsOf, plainCase, limitOf, enemyLeadThat, DEFENCE, defenceLead, lastsOf, kindOf, DURATION_RE, TARGET_RESTR, hasTargetCond, afterAttack };
