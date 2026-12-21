// Labels derived from the rules text by fixed rules: the same text always gets the same label.
//
// data.js holds GW's words (checked word for word by verify/texts.js) and, on top of them, labels the app
// files things by: a stratagem's phases, turn and needs, a rule's or ability's phase tags, an ability's tag.
// This file derives each of them from the item's own text (WHEN / TARGET / ability or rule text / ability name) with the
// rule tables below, and compares. Each derived label carries its reasons: the rule id and the words it matched.
// The timing labels (phases, turn, moment) come from these rules only: a stored one the rules do not give fails the gate,
// and where their reading is not the signed-off label the row has no label (verify/derive-unread.json).
//
//   node verify/derive.js            the gate: every item recorded as agreeing (verify/derive-agreed.json)
//                                     must still agree; no timing label written by hand; prints how many differ or cannot be derived
//   node verify/derive.js --unread   records the places whose reading is not the signed-off label (no label shown)
//   node verify/derive.js --report   the same, saying where the report is: verify/out/derive.md and derive.json
//                                     (written on every run): every item, derived vs stored, grouped as
//                                     identical / different / not derivable
//   node verify/derive.js --agree    records the items that agree today (verify/derive-agreed.json)
//
// Only the item's text is read, never its name: no rule says "if the stratagem is X". Where no rule
// matches, the item is "not derivable" and nothing is guessed. A label the text cannot give (a judgement,
// such as a timing the rules leave open) shows as a difference or as not derivable, with any comment
// data.js has next to the item.
'use strict';
const fs = require('fs'), path = require('path');
const { ROOT, sha, loadData, readJSON, writeJSON } = require('./lib');
// the abilities and rules whose timing the program does not read as signed off: no label (node verify/derive.js --unread rewrites it)
const UNREAD_FILE = path.join(ROOT, 'verify/derive-unread.json');
const { appFunctions } = require('./helpers');

const PH = ['command', 'movement', 'shooting', 'charge', 'fight'];
const PHW = '(?:command|movement|shooting|charge|fight)';

// ---------------------------------------------------------------------------------------------
// Text: GW's markup is **bold** (keywords, terms) and ~~struck~~. Struck words are kept. (Wahapedia's struck style for a keyword
// that does not appear in the faction is read as bold since 8 Dec 2026, verify/waha-extract.py; ~~X~~ of a keyword is read as bold too.)
// ---------------------------------------------------------------------------------------------
const norm = s => String(s == null ? '' : s).replace(/~~/g, '').replace(/[’‘´`]/g, '\'').replace(/[“”]/g, '"')
  .replace(/[‐‑‒–—]/g, '-').replace(/ /g, ' ');
const plain = s => norm(s).replace(/\*\*/g, '').replace(/[ \t]+/g, ' ').trim();
// a line wholly in *italics* is a note under the rule (a Wahapedia FAQ or errata, a token reminder), not the rule
const NOTE_LINE = { id:'skip-note-line', re:/^\*(?!\*)[^\n]*\*$/gm, why:'a line in *italics* is a note under the rule (an FAQ, an errata, "Place a token…"), not its timing' };
const rulesText = s => norm(s).replace(NOTE_LINE.re, '');
const sentences = s => s.split(/\n+|(?<=[.!?])\s+(?=[A-Z(*-])/).map(x => x.trim()).filter(Boolean);
const clip = (s, n) => { s = String(s); return s.length > (n || 120) ? s.slice(0, n || 120) + '…' : s; };

// =============================================================================================
// RULE TABLE 1: timing (phases and whose turn) — stratagem WHEN, ability text, rule text
// =============================================================================================
// A phase named in the text: its owner word decides the turn.
const OWNER_RULES = [
  { id:'phase-opp',    re:/^your opponent's$/i,                       turn:'opp',    why:'"your opponent\'s X phase": only in the opponent\'s turn' },
  { id:'phase-your',   re:/^your( next)?$/i,                          turn:'your',   why:'"your X phase" / "your next X phase": only in your turn' },
  { id:'phase-either', re:/^(the( next)?|either player's|each|any)?$/i, turn:'either', why:'"the X phase", "either player\'s X phase" or a bare "X phase": both players\' turns' },
];
// "Your Movement/Charge phase", "Your Shooting phase or the Fight phase" (two names, each with its owner)
const PHASE_RE = new RegExp('(?:\\b(your opponent\'s|your next|your|the next|the|either player\'s|each|any) )?(' + PHW +
  '(?:(?:\\s*/\\s*|\\s*,\\s*|\\s+or\\s+|\\s+and\\s+)' + PHW + ')*) phases?\\b', 'gi');
// words that name a phase without saying when the item is used: cut out before looking for phases
const NOT_TIMING = [
  { id:'until',          re:new RegExp('\\buntil the (?:start|end) of (?:your opponent\'s next |your opponent\'s |your next |your |the next |the |that )?(?:' + PHW + ' phase|turn|battle round|battle|phase)\\b', 'gi'), why:'a duration ("until the start of your next Command phase", "… of your opponent\'s next Command phase"), not when it is used' },
  { id:'once-per-phase', re:new RegExp('\\b(?:once|twice) per ' + PHW + ' phase\\b', 'gi'), why:'a limit ("once per Command phase"), not a timing' },
];
// moments that are not a phase
const MOMENT_RULES = [
  { id:'any-phase', re:/\b(?:(?:at the )?(?:start|end) of )?any phase\b|(?:^|[.!?]\s+)at the (?:start|end) of (?:a|each) phase\b/i, ph:Object.fromEntries(PH.map(p => [p, 'either'])),
    why:'"any phase" / "the start of any phase" / a text opening "At the end of a phase" (Blood Tainted) or "At the end of each phase" (not "… until … at the end of a phase", a duration): every phase of both turns' },
  { id:'start-battle-round-first', re:/^(?:(?:once per battle|if your army faction is [^,]+), )?at the start of the first battle round\b/i, at:'Start of the first battle round', ph:{ command:'either' },
    why:'the text opens with "At the start of the first battle round": a moment before the first Command phase (07.01)' },
  { id:'start-battle-round', re:/^(?:(?:once per battle|if your army faction is [^,]+), )?at the start of the battle round\b/i, at:'Start of the battle round', ph:{ command:'either' },
    why:'the text opens with "At the start of the battle round": a moment before either player\'s Command phase (07.01)' },
  { id:'label-start-battle-rounds', labelOnly:true, re:/\bat the start of the (?:first|second|third|fourth|fifth)(?:, (?:first|second|third|fourth|fifth))*,? and (?:first|second|third|fourth|fifth) battle rounds, you can\b/i, at:'Start of the battle round', ph:{ command:'either' },
    why:'(a label) a choice made "at the start of the first, third and fifth battle rounds, you can …" (Harbingers of Dread): the start of the battle round, before either player\'s Command phase' },
  { id:'start-battle-round-later', re:/\b(?:at the )?start of the (?:first )?battle round\b/i, ph:{ command:'either' },
    why:'"the start of the battle round" later in the text: listed with the Command phase, no moment tag (the text does not open with it)' },
  { id:'start-your-command', rulesOnly:true, re:/^at the start of your command phase\b/i, at:'Start of your Command phase', ph:{ command:'your' },
    why:'an army or detachment rule whose text opens with "At the start of your Command phase": the moment its choice is made, before anything else in that phase (Martial Ka’tah, Combat Doctrines); not read on abilities or rule options' },
  { id:'end-opp-turn', re:/^(?:at the )?end of your opponent's turn\b/i, at:'End of your opponent’s turn', ph:{ fight:'opp' },
    why:'"At the end of your opponent\'s turn" (a stratagem\'s WHEN: "End of your opponent\'s turn."): after their Fight phase, the last phase of the turn' },
];
// Where its EFFECT IS USED: read from what the effect does, clause by clause (every rule that matches adds its phases).
// The phases the app shows are the trigger's (above) and these together.
const TARGETED = { shooting:'opp', fight:'either' };     // an attack on your unit: the attacker's Shooting phase, or a fight
const ACTIVITY_RULES = [
  // being attacked: the attacker's phases (a sentence about the unit being attacked is read by these rules only)
  { id:'targeted-ranged', def:true, re:/\bagainst ranged attacks\b|\btarget of a ranged attack\b|\btargets this unit with ranged attacks\b|\branged attacks? (?:that )?targets? (?:this|it|that unit|the bearer)\b/i, ph:{ shooting:'opp' },
    why:'it protects the unit against ranged attacks: the attacker\'s Shooting phase' },
  { id:'targeted-melee', def:true, re:/\bagainst melee attacks\b|\bmelee attacks? (?:that )?targets? (?:this|it|that unit|the bearer)\b/i, ph:{ fight:'either' },
    why:'it protects the unit against melee attacks: the Fight phase' },
  { id:'targeted', def:true, re:/\b(?:a|an enemy) model makes an attack that targets this (?:model|unit)\b|(?<!\bmakes? (?:ranged |melee )?|\bmakes? (?:an?|its) (?:ranged |melee )?|\b(?:unit|model|bearer)'s )\b(?:an attack|attacks?) (?:that )?(?:targets?|is made against) (?:this|the bearer|that unit|it)\b|\b(?:is|are) allocated to (?:this|the bearer|that model)\b|\bmade against this\b|\binvulnerable save\b|\binsv\b|\bsave characteristic\b|\bsaving throws?\b|\bsave rolls?\b|\bfeel no pain\b/i, ph:TARGETED,
    why:'it protects the unit when it is attacked (a save, an invulnerable save, Feel No Pain, a modifier to attacks on it; "each time a model makes an attack that targets this model", Beguiling Form): the attacker\'s phases (their Shooting phase, the Fight phase). Not the unit\'s own attacks: "this model makes an attack that targets that unit" is an attack it makes' },
  { id:'lone-operative', def:true, re:/\bhas (?:the )?lone operative\b/i, ph:{ shooting:'opp' },
    why:'Lone Operative: it cannot be selected as the target of a ranged attack from far away: the attacker\'s Shooting phase' },
  { id:'pre-battle', re:/\bdeclare battle formations\b|\bafter both players have deployed\b|\bif this model is in your army\b|\btransport capacity\b/i, none:true,
    why:'before the battle (Declare Battle Formations, deployment, mustering) or what it can carry: no phase' },
  { id:'named-ability', named:true,
    why:'"when this model uses its X ability" / "as a result of the X detachment rule": that ability\'s or rule\'s phases (this table, on its text)' },
  { id:'named-core-stratagem', core:true,
    why:'it names a Core stratagem: that stratagem\'s phases and turn (from its WHEN)' },
  { id:'named-other-stratagem', re:/\bthe ((?:[A-Z][\w'-]*)(?: [A-Z][\w'-]*)*) stratagem\b/, blocker:true,
    why:'it names a stratagem this file has no WHEN for: not derivable' },
  { id:'any-stratagem', re:/\b(?:targets?|targeted|select)\b[^.]*\bwith an? stratagem\b|\btarget of an? stratagem\b|\btarget the bearer with an? stratagem\b/i, ph:Object.fromEntries(PH.map(p => [p, 'either'])),
    why:'"targeted with a Stratagem": stratagems are used in any phase of either turn' },
  { id:'ritual', re:/\britual|psychic test\b/i, ph:{ shooting:'your' },
    why:'Rituals are attempted at the start of your Shooting phase (the Cabal of Sorcerers army rule)' },
  { id:'melee-only-keyword', re:/\[(?:LANCE|EXTRA ATTACKS)\]|\bWS\b|\bweapon skill\b/i, ph:{ fight:'either' },
    why:'a melee-only weapon ability ([LANCE], [EXTRA ATTACKS]) or Weapon Skill: the Fight phase' },
  { id:'ranged-only-keyword', re:/\[(?:RAPID FIRE|HEAVY|ASSAULT|BLAST|TORRENT|INDIRECT FIRE|IGNORES COVER)[^\]]*\]|\bBS\b|\bballistic skill\b/i, ph:{ shooting:'your' }, shoots:true,
    why:'a ranged-only weapon ability ([RAPID FIRE], [HEAVY], [ASSAULT], [IGNORES COVER]…) or Ballistic Skill: your Shooting phase' },
  { id:'weapons-have', re:/\b(?<!ranged |melee |psychic )weapons (?:equipped by [^.]*? )?have\b/i, ph:{ shooting:'your', fight:'either' }, shoots:true,
    why:'"weapons … have" (ranged and melee alike): your Shooting phase and the Fight phase; not when the clause gives a ranged-only or melee-only weapon ability' },
  // (before the own-attack rules: a clause that matches it is read by it alone)
  { id:'enemy-attacks', re:/\b(?:when|each time) an enemy unit is selected to shoot\b|\benemy unit\b[^.]*?\beach time a model in that unit makes an attack\b/i, enemy:true,
    leadRe:/\ban enemy unit\b/i, bulletRe:/^-?\s*each time a model in that unit makes an attack\b/i,
    ph:{ movement:'your', shooting:'opp' }, anyPh:{ movement:'your', shooting:'opp', fight:'either' },
    why:'an enemy\'s attacks ("when an enemy unit is selected to shoot", Foul Spores; "While an enemy unit is within 6\" …, each time a model in that unit makes an attack", Encephalic Diffusion; a bullet "Each time a model in that unit makes an attack" under a lead-in that names "an enemy unit", Psychological Saboteur): your opponent\'s Shooting phase (and the Fight phase, for any attack), and your Movement phase, where their Fire Overwatch shoots; never your own Shooting phase' },
  { id:'melee', re:/\bmelee (?:attacks?|weapons?)\b|\bselected to fight\b|\beligible to fight\b|\bfights first\b|\bpile-in\b|\bconsolidation move\b/i, ph:{ fight:'either' },
    why:'melee attacks / "selected to fight" / pile-in and consolidation moves: the Fight phase of either turn' },
  { id:'ranged', re:/(?<!against |target of a |with )\branged (?:attacks?|weapons?)\b|\bselected to shoot\b|\beligible to shoot\b|\bhas shot\b|\bshoots\b/i, ph:{ shooting:'your' }, shoots:true,
    why:'ranged attacks / "selected to shoot": your Shooting phase' },
  { id:'any-attack', re:/(?<!\b(?:a|an enemy) model )\bmakes? an attack\b(?! with an? (?:ranged|melee) weapon)|\b(?:unit|model|bearer)'s attacks\b|\battacks made (?:with|by) (?:this|the bearer)|\bselected to shoot or fight\b/i, ph:{ shooting:'your', fight:'either' }, shoots:true,
    why:'"makes an attack" (ranged or melee): your Shooting phase and the Fight phase' },
  { id:'charge-move', re:/\bcharge (?:rolls?|moves?)\b|\bends a charge\b|\bmakes a charge\b/i, ph:{ charge:'either' },
    why:'charge rolls / charge moves: the Charge phase (either turn: a Heroic Intervention is a charge move too)' },
  { id:'declare-charge', re:/\bdeclares? a charge\b|\beligible to (?:declare a )?charge\b/i, ph:{ charge:'your' },
    why:'"declare a charge": your Charge phase' },
  { id:'move-enemy', re:/\benemy unit\b[^.]*\b(?:ends a (?:normal |advance |fall back )?move|(?:selected|chosen) to fall back|falls back|makes? a (?:normal|advance|fall back) move)\b/i, ph:{ movement:'opp' },
    why:'an enemy unit moving / Falling Back ("each time an enemy unit … Falls Back"): your opponent\'s Movement phase' },
  { id:'move-own', re:/\b(?:normal|advance|fall[- ]back|pulse jet|ingress) moves?\b|\badvance (?:and charge )?rolls?\b|\bselected to (?:move|advance)\b|\bmove characteristic\b|\b(?:advanced|fell back|falls back|remains stationary)\b|\+\d+" m\b/i, ph:{ movement:'your' },
    why:'its own moves (Normal, Advance, Fall Back), advance rolls, its Move characteristic: your Movement phase' },
];
// modifiers on the phases above
const USED_MODIFIERS = [
  { id:'after-charge', re:/\bmade a charge move this turn\b/i,
    why:'"made a charge move this turn": a condition, not a move; only the Fight phase is left in that turn (its attacks are not in the Shooting phase)' },
  { id:'overwatch', why:'an always-on ranged effect (no trigger in the text) is also used when the unit shoots with a Core stratagem whose EFFECT is "Your unit shoots" (Fire Overwatch: its WHEN, your opponent\'s Movement phase); when it protects against ranged attacks, the same moment in the other turn (the enemy\'s Fire Overwatch)' },
  { id:'phase-locked', re:/\[HEAVY\]/i,
    why:'[HEAVY] works "In your Shooting phase" only (Core Rules 24.16), so it is phase-locked (07.02.01) and not used with Fire Overwatch: a clause that gives only [HEAVY] adds no Overwatch' },
  { id:'trigger-phase', why:'an effect used in the phase it is triggered in has the trigger\'s turn ("In your opponent\'s Movement phase, … this unit can make a Normal move": the opponent\'s Movement phase only)' },
  { id:'opening-phase', re:/^in (?:the|your|your opponent's) (?:command|movement|shooting|charge|fight) phase,/i,
    why:'the text opens with its phase ("In the Fight phase, when this unit is selected to fight or when an enemy unit targets this unit, …") and says no duration: every effect is used in that phase only (Bladeguard\'s -1 to hit rolls for attacks that target it is not used in the Shooting phase)' },
  { id:'same-phase', re:/\buntil the end of the phase\b/i,
    why:'triggered in a phase with an effect "until the end of the phase": used in that phase only (Destiny\'s Ruin: manifested at the start of your Shooting phase, so its attacks are that phase\'s)' },
  { id:'same-turn', re:/\buntil the end of the turn\b|\bthis turn\b/i,
    why:'triggered in one player\'s turn with an effect "until the end of the turn": used in that turn only, from the trigger\'s phase on' },
];
const AFTER_CHARGE = USED_MODIFIERS[0];
// (a move the unit made this turn as a condition, "eligible to declare a charge in a turn in which they Fell Back": the rule is used when
// it shoots or charges, not when it moved)
const MOVED_TURN = { id:'fell-back-charge', re:/\beligible to (?:declare a )?charge in a turn in which (?:it|they|this unit|that unit) fell back\b/gi,
  why:'"eligible to (declare a) charge in a turn in which they Fell Back" (Beguiling Aura, Questing Tendrils): used when the charge is declared, the Charge phase; the Fall Back is its condition. (A unit eligible to shoot or charge after it Advanced keeps the Movement phase, as the signed-off Thrill Seekers, Adaptive Strategy and Bounding Leaps labels have it: the Advance is chosen there)' };
// (an effect "until the end of the turn" triggered when the unit ends a Charge move: the Fight phase is left in that turn, no Shooting phase)
const CHARGE_THEN = { id:'charge-then-turn', re:/\bends a charge move\b[^]*?\buntil the end of the turn\b/i,
  why:'triggered when the unit ends a Charge move, "until the end of the turn": its attacks are the Fight phase\'s that follows (Seductive Gambit), not the Shooting phase\'s' };
// what a label leaves out (a label is the phase tags on an ability or rule row; the checklist and RULE_OPTIONS read table 1 without these)
const LABEL_RULES = [
  { id:'label-damaged', why:'a Damaged band ("While this model has 1-N wounds remaining, …"): shown by its damaged chip and footnote; its label is only a phase its words name ("… only one of the C\'tan Powers weapons in your Shooting phase"), else none' },
  { id:'label-own-target', why:'"makes a ranged attack that targets X" / "ranged attacks that target X", and of any attack, "makes an attack that targets X" / "attacks that target X" (the closest eligible target, a unit on an objective): a bonus for the targets the unit picks in its own Shooting phase, as the signed-off lists label it; Fire Overwatch is not added. (A labelling choice, not a Core Rules limit: snap shooting, 15.09, can target any visible eligible enemy unit within 24", but hits only on an unmodified 6 and cannot re-roll hit rolls, so a hit bonus does nothing there)' },
  { id:'label-own-target-snap', why:'an own-target attack bonus (label-own-target) that still works in snap shooting, Core Rules 15.09 (Fire Overwatch hits only on an unmodified 6 and cannot re-roll hit rolls): AP, a wound roll (bonus or re-roll), damage, or a weapon ability ([HEAVY] aside, a hit bonus): Fire Overwatch is added as for any attack; one that is only a hit bonus or hit re-roll keeps label-own-target (the owner\'s rule, "show Overwatch too" wherever the bonus applies)' },
  { id:'label-named-weapons', why:'a weapon ability given to weapons the unit\'s datasheet names ("its hellforged weapons have the [DEVASTATING WOUNDS] ability", "its Dark Blessing has the [SUSTAINED HITS D3] ability"): the phase of those weapons, your Shooting phase for ranged ones, the Fight phase for melee ones (not "weapons have": both)' },
  { id:'label-setup-trigger', why:'a trigger that only sets up the battle ("At the start of the first battle round, select one unit … to be this model\'s victim": Methodical Destruction) with no duration in its words but "until the end of the battle": what it gives holds for the rest of the battle, so a ranged bonus of it is also used with Fire Overwatch, as an always-on one is (Core Rules 15.09: where the bonus still works in snap shooting, label-own-target-snap; the owner\'s rule, "show Overwatch too" wherever the bonus applies)' },
  { id:'label-those-attacks', why:'"Each time this model is selected to shoot or fight, you can re-roll one Hit roll … when resolving those attacks": the attacks of that activation, your Shooting phase and the Fight phase; not added for Fire Overwatch' },
  { id:'label-options', why:'the options of a rule or ability: written in its own lines ("**Name:** effect", a bullet "**Name**" and its line) they are left out of its label (Canticles of the Omnissiah, Battle Protocols, Blood Tithe; not "**Additional Effect:**", which is no choice); set out as a table or under headings of their own, each row\'s phases are added (from its own WHEN, else the item\'s trigger: Martial Ka\'tah, Cabal of Sorcerers, Blessings of Khorne, Combat Doctrines), in both players\' turns when the item is triggered at the start of the battle round (Pledges to the Dark Prince), with Fire Overwatch for a row\'s ranged attacks when it lasts "until the start of your next Command phase" (Kindred Sorcery); not a table of abilities the units "gain" (Doctrina Imperatives, Harbingers of Dread: each unit\'s sheet has them); options under plain headings, a name on a line of its own then its sentence (Hyper-adaptations), are read in the rule\'s own words. A detachment\'s KEYWORDS section is left out (army building)' },
  { id:'label-assault', why:'[ASSAULT] given to ranged attacks or weapons: they shoot after an Advance move, your Movement phase too' },
  { id:'label-at-choice', why:'"At the start of your Command phase" is shown as the moment only for a rule with options chosen then (Martial Ka\'tah, Combat Doctrines)' },
  { id:'label-select-ability', why:'"select one Throttlerokkit Shokka Engine ability": the phases of the unit\'s abilities of that kind (whose name ends as it does: "… Engine")' },
  { id:'label-section', why:'a section of options another ability of the unit selects from ("In your Command phase, select one of the abilities in the Icon of War section": Rod of the War Forge), its text only its options ("**Fanatical Devotion:** …"): the selecting ability\'s trigger and its options\' readings together' },
  { id:'label-favoured', why:'"**Favoured ka\'tah: SALVUS**" / "**Additional Effect:** …": the additional effect is granted when that ka\'tah ability is used (Martial Ka\'tah), so it is read as that option\'s WHEN (Salvus: your Shooting phase, no Fire Overwatch; Kaptaris: the start of the Fight phase), not from its own words' },
  { id:'label-no-defence', why:'a protection (a save, Feel No Pain, -1 to wound against it, Lone Operative; a text opening "Each time / When an enemy unit … targets this model"): shown by its When targeted line, not by phase tags; an item that only protects has no label. Not a protection that is an option to select ("- Select one objective marker …": Singular Purpose) or that an enemy unit selected to shoot or fight triggers (Warpmeld Sacrifice)' },
];
// the unit's weapons a clause gives a weapon ability to ("… have the [X] ability", "… has [X]"), by profile name or group (W: { ranged, melee }
// as lists of names, lower case); null when it names none
function namedWeapons(s, W){
  if(!/\b(?:has|have)\s+(?:the\s+)?\*{0,2}\[|\b(?:has|have) that ability\b/i.test(s)) return null;
  const lc = plain(s).toLowerCase(), out = {};
  const hit = n => { const b = plain(n).toLowerCase().replace(/\s+weapons?$/, '').trim(); if(b.length < 4) return false;
    return new RegExp('(?:^|[^a-z])' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:s|es)?(?: weapons?)?(?![a-z])').test(lc); };
  for(const k of ['ranged', 'melee']) for(const n of W[k] || []) if(hit(n)){ out[k] = true; out.match = (out.match ? out.match + ', ' : '') + k + ' ' + n; }
  return out.match ? out : null;
}
// (any attack the unit makes, "makes an attack that targets the closest eligible target", Close-range Killers: its ranged ones as a ranged
// attack's, GW's wording choosing the target the same way)
// what still works in snap shooting (Core Rules 15.09): AP, a wound roll, damage, a weapon ability but [HEAVY] (a hit bonus)
const SNAP_WORKS = /\barmour penetration\b|\bAP\b|\bwound rolls?\b|\bdamage\b|\[(?!HEAVY\])[A-Z][^\]]*\]/i;
const OWN_TARGET = /\bmakes? (?:a ranged |an )attack that targets\b(?! (?:this|that) (?:unit|model)\b| it\b| the bearer\b)|\b(?:ranged )?attacks that target\b(?! (?:this|that) (?:unit|model)\b| it\b| the bearer\b)/i;
const EVERY = Object.fromEntries(PH.map(p => [p, 'either']));
function EVERY_MOVE(){ return { movement:'either', charge:'either', fight:'either' }; }
const ROLL_KINDS = /\b(advance roll|hit roll|wound roll|damage roll|saving throw|hazardous test|charge roll|battle-shock test)s?\b/gi;
const LABEL_SENTENCE = [
  { id:'label-other-unit', re:/^while a unit is ([a-z][a-z ]*?)(?=,| subtract\b| add\b| it\b| that\b)/i, state:true, ph:{}, skip:true,
    why:'"While a unit is wracked with agonies, subtract 2" from its Move characteristic …": what the item does to another unit it selected, not when the item is used' },
  { id:'label-move-each', re:/\bthis unit or an enemy unit ends a move\b/i, ph:EVERY_MOVE(), skip:true,
    why:'"each time this unit or an enemy unit ends a move": any move of either player (Normal, Advance, Fall Back, charge, pile-in, consolidation): the Movement, Charge and Fight phases of both turns' },
  { id:'label-enemy-cannot-move', re:/^enemy units? cannot [^.]*?\b(?:normal|advance|fall[- ]back) moves?\b/i, ph:{ movement:'opp' }, skip:true,
    why:'"Enemy units cannot start or end an Advance move …": the enemy\'s moves, your opponent\'s Movement phase' },
  { id:'label-model-destroyed', first:true, re:/^when a friendly [^.]*?\bmodel is destroyed\b/i, ph:EVERY, skip:true,
    why:'the text opens "When a friendly X model is destroyed": a model can be destroyed in any phase of either turn' },
  { id:'label-any-roll', re:{ exec:x => new Set([...x.matchAll(ROLL_KINDS)].map(m => m[1].toLowerCase())).size >= 4 ? [x.slice(0, 80)] : null }, ph:EVERY, skip:true,
    why:'a re-roll of four or more kinds of roll ("an Advance roll, Hit roll, Wound roll, Damage roll, saving throw or Hazardous test"): rolls made in every phase of both turns' },
  { id:'label-objective-control', re:/\b(?:add|subtract) \d+ (?:to|from) the objective control characteristic\b/i, ph:EVERY,
    why:'a change to the Objective Control characteristic: objectives are controlled at the end of every phase and turn, in both turns' },
  { id:'label-destroys', re:/\beach time (?:this|the bearer's|that) (?:unit|model)(?:'s unit)? destroys an enemy (?:[A-Z][A-Z-]* )?(?:unit|model)\b/i, ph:{ shooting:'your', fight:'either' }, shoots:true,
    why:'"each time the bearer\'s unit destroys an enemy unit" (or an enemy model, an enemy CHARACTER model): with its attacks, your Shooting phase and the Fight phase' },
  { id:'label-named-roll', re:/\bmake an? ([A-Z][\w'’]*(?: (?:of )?[A-Z][\w'’]*)*) roll\b/, named:'trigger',
    why:'"each time you make a Blessings of Khorne roll": when that rule\'s roll is made (its trigger and moment)' },
  { id:'label-named-option', re:/\bthe ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*)(?: and (?:the )?([A-Z][\w'’]*(?: [A-Z][\w'’]*)*))? (?:is|are)(?: both)? active for\b/, option:true, skip:true,
    why:'"the Conqueror Imperative and Protector Imperative are both active for that unit": what those options of another rule do (their rows in RULE_OPTIONS)' },
  { id:'label-named-move', re:/\bmakes? an? ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*) move\b/, named:'all',
    why:'"each time that unit makes a Blood Surge move": the phases of the ability of that name' },
];
const TABLE_LIKE = /^(?:table row|heading)/;   // options set out as a table or under headings of their own (not written in a sentence's line)
const LABEL_NONE = ['label-no-defence', 'label-damaged'];
const DAMAGED_BAND = /^while this (?:model|unit's [^,.]*? model) has 1-\d+ wounds remaining\b/i;
const ENEMY_ACT = /\beach time an enemy unit is selected to (?:shoot|fight|shoot or fight)\b/i;

const addPh = (out, p, t) => { out[p] = out[p] && out[p] !== t ? 'either' : t; };
const OTHER = { your:'opp', opp:'your', either:'either' };
// phases named in the text (table 1, explicit part); null when it names none
function explicitTiming(text, opts){
  let t = plain(rulesText(text));
  const reasons = [], out = {}, named = new Set();
  let at, atPh = [];
  // the moment a text opens with comes after an enhancement's "X model only." and a tag in brackets ("IMPERIAL KNIGHTS model only.
  // (Once per battle, per army) At the end of your opponent’s turn, …": Mysterious Guardian): those are who may take it and how often
  const tm = t.replace(/^[A-Z][A-Z0-9 '’/-]*? (?:models?|units?|characters?) only\.\s+(?:\([^)]*\)\s+)?/, '');
  for(const r of MOMENT_RULES){
    if(r.rulesOnly && !(opts && opts.rule)) continue;
    if(r.labelOnly && !(opts && opts.label)) continue;
    const m = r.re.exec(r.re.source[0] === '^' ? tm : t);
    if(!m) continue;
    if(r.id === 'start-battle-round-later' && at) continue;      // already the opening moment
    if(r.id === 'start-battle-round' && at) continue;
    if(r.at){ at = r.at; atPh = Object.keys(r.ph); }
    for(const [p, o] of Object.entries(r.ph)) addPh(out, p, o);
    reasons.push({ rule:r.id, match:m[0] });
    if(r.id === 'any-phase') t = t.replace(r.re, ' ');
  }
  if(!(opts && opts.keepDurations)) for(const r of NOT_TIMING) t = t.replace(r.re, m => { reasons.push({ rule:'skip-' + r.id, match:m }); return ' '; });
  t = t.replace(/\bstart of the (?:first )?battle round\b/gi, ' ');
  PHASE_RE.lastIndex = 0;
  for(let m; (m = PHASE_RE.exec(t));){
    const own = OWNER_RULES.find(o => o.re.test(m[1] || ''));
    for(const p of m[2].toLowerCase().split(/\s*\/\s*|\s*,\s*|\s+or\s+|\s+and\s+/)){ addPh(out, p, own.turn); named.add(p); }
    reasons.push({ rule:own.id, match:m[0] });
  }
  // atOnly: the phases only the opening moment gives ("At the start of the battle round": listed with the Command phase)
  return Object.keys(out).length ? { ph:out, at, reasons, atOnly:atPh.filter(p => !named.has(p)) } : null;
}

const PHASE_LOCKED = USED_MODIFIERS.find(r => r.id === 'phase-locked');
// table 1 in full: where it is triggered (the phases and moments the text names) and where its effect is used
function usedIn(text, ctx, trig){
  let t = plain(rulesText(text));
  const reasons = [], out = {};
  let none = null, blocked = null, shoots = false, guarded = false;
  const afterCharge = AFTER_CHARGE.re.exec(t) || CHARGE_THEN.re.exec(t);
  if(afterCharge) t = t.replace(AFTER_CHARGE.re, ' ');                  // a condition: no charge-move rule on it
  let movedTurn = false;
  if(MOVED_TURN.re.test(t)){ MOVED_TURN.re.lastIndex = 0; movedTurn = true; t = t.replace(MOVED_TURN.re, m => { reasons.push({ part:'used', rule:'fell-back-charge', match:m }); return 'eligible to declare a charge'; }); }
  MOVED_TURN.re.lastIndex = 0;
  const add = (ph, r) => { for(const [p, o] of Object.entries(ph)){ if(afterCharge && p === 'shooting' && r.shoots && r.id !== 'ranged' && r.id !== 'ranged-only-keyword') continue; addPh(out, p, o); } };
  let labelAt = null; const labelOut = {};
  let leadIn = null;   // (the lead-in clause, "…:", of the bullets after it)
  for(const sent of sentences(t)){
    if(!/^-/.test(sent)) leadIn = /:$/.test(sent) ? sent : null;
    // a label: what a sentence says that table 1 does not read (LABEL_SENTENCE)
    if(ctx && ctx.label){
      let skip = false;
      for(const r of LABEL_SENTENCE){
        const m = r.re.exec(sent); if(!m) continue;
        if(r.first && sent !== sentences(t)[0]) continue;
        if(r.state && !new RegExp('\\bthat (?:enemy )?unit is ' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(t)) continue;   // (a state the item put on a unit it selected)
        let ph = r.ph;
        if(r.option){ const os = [m[1], m[2]].filter(Boolean).map(n => ctx.option && ctx.option(n)).filter(Boolean); if(!os.length) continue;
          ph = {}; for(const o of os){ const ou = o.used || o.phases; if(ou) for(const [p, v] of Object.entries(storedMap(ou))) addPh(ph, p, v);
            if(o.used && o.used.ph && o.used.ph.includes('shooting') && (o.used.turns && o.used.turns.shooting || o.used.turn) === 'your') shoots = true; } }
        if(r.named){ const other = ctx.named && (ctx.named(m[1]) || (r.named === 'all' && ctx.armyAbility && ctx.armyAbility(m[1]))); if(!other) continue;
          const w = r.named === 'trigger' ? explicitTiming(other, { rule:true, label:true }) : timing(other, Object.assign({}, ctx, { named:null, table:null }));
          if(!w || !w.ph || !Object.keys(w.ph).length) continue; ph = w.ph; if(w.at && r.named === 'trigger') labelAt = w.at; }
        for(const [p, o] of Object.entries(ph)) addPh(labelOut, p, o); if(r.shoots) shoots = true;
        reasons.push({ rule:r.id, match:m[0] + (r.named ? ' → ' + JSON.stringify(ph).replace(/"/g, '') : '') });
        if(r.skip) skip = true;
      }
      if(skip) continue;
    }
    // a core ability the unit "has" ("This unit has Stealth", Penumbral Puppetry; "This model has Stealth", Darkness): that core ability's
    // phases, read from its own words by this table (Stealth's "each time a ranged attack targets that unit": the attacker's Shooting
    // phase), as a rule's option is used; a label (an ability's row) shows a protection by its When targeted line, as before (label-no-defence)
    // (not one this table already reads by its own rule: Lone Operative, lone-operative)
    if(!(ctx && ctx.label) && !(ctx && ctx.inCore) && coreRules() && !ACTIVITY_RULES.some(r => r.def && r.re && r.re.test(sent))){
      for(const [name, text] of Object.entries(coreRules())){
        // (GW's name as GW writes it, capitals and all: "has the psychic abilities" is no Psychic)
        const m = new RegExp('\\b(?:[Hh]as|[Hh]ave|[Gg]ains?) (?:the )?' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b(?! (?:army rule|keyword|abilities))').exec(sent); if(!m) continue;
        const w = usedIn(text, Object.assign({}, ctx || {}, { inCore:true, label:false }));
        if(Object.keys(w.ph).length){ add(w.ph, { id:'has-core' }); reasons.push({ rule:'has-core', match:m[0] + ' → ' + JSON.stringify(w.ph).replace(/"/g, '') }); if(w.ph.shooting) guarded = true; }
      }
    }
    // a sentence about the unit being attacked is read by the "targeted" rules only
    const defs = ACTIVITY_RULES.filter(r => r.def).map(r => [r, r.re.exec(sent)]).filter(x => x[1]);
    // (an attack on an enemy unit the sentence itself names, "While an enemy unit is unravelling, each time an attack targets that unit, improve
    // the Armour Penetration characteristic of that attack by 1." (Distortion Fields, Cosmic Distortion): your attacks, your Shooting phase
    // and the Fight phase, not a protection)
    { const m = /\b(?:while|if) an enemy unit\b[^.]*?,\s*each time an attack targets that unit\b/i.exec(sent);
      if(m){ add({ shooting:'your', fight:'either' }, { id:'targeted-enemy', shoots:true }); shoots = true; reasons.push({ rule:'targeted-enemy', match:m[0] }); continue; } }
    if(defs.length){
      const d = defs.find(x => x[0].id !== 'targeted') || defs[0];      // "against ranged attacks" is more precise than "invulnerable save"
      // (a label: a protection is shown by its When targeted line, not by phase tags: label-no-defence)
      // (not a protection that is one of its options, "- Select one objective marker. … it has the Feel No Pain 5+ ability" (Singular
      // Purpose), or that an enemy's attack triggers, "Each time an enemy unit is selected to shoot or fight … each time an attack targets
      // that unit, subtract 1" (Warpmeld Sacrifice): those are what it is used for)
      if(ctx && ctx.label && !t.split('\n').some(l => /^\s*-\s*select\b/i.test(l) && l.includes(sent)) && !ENEMY_ACT.test(sentences(t)[0] || '')){ reasons.push({ rule:'label-no-defence', match:d[1][0] }); continue; }
      add(d[0].ph, d[0]); reasons.push({ rule:d[0].id, match:d[1][0] });
      if(d[0].ph.shooting) guarded = true;
      continue;
    }
    // clause by clause ("weapons … have [LETHAL HITS], and melee weapons … have [LANCE]")
    for(const s of sent.split(/,\s+and\s+|;\s+/)){
      // (a label: a weapon ability given to weapons the unit's datasheet names, "its hellforged weapons have the [DEVASTATING WOUNDS]
      // ability", "its Dark Blessing has …": the phase of those weapons, ranged or melee (label-named-weapons))
      const nw = ctx && ctx.label && ctx.weapons && namedWeapons(s, ctx.weapons);
      if(nw){
        if(nw.ranged){ add({ shooting:'your' }, { id:'label-named-weapons', shoots:true }); shoots = true; }
        if(nw.melee) add({ fight:'either' }, { id:'label-named-weapons' });
        reasons.push({ rule:'label-named-weapons', match:nw.match });
      }
      const kwOnly = ACTIVITY_RULES.filter(r => /-only-keyword$/.test(r.id)).some(r => r.re.test(s));
      // (an enemy's attacks: read by enemy-attacks alone, none of its words an attack of this unit's)
      // (and a bullet "Each time a model in that unit makes an attack" whose lead-in names "an enemy unit": "While an enemy unit is within 12\"
      // of this model, if that unit is Battle-shocked:\n- Each time a model in that unit makes an attack, subtract 1 …", Psychological Saboteur)
      const en = ACTIVITY_RULES.find(r => r.enemy), em = en.re.exec(s) || (/^-/.test(sent) && leadIn && en.leadRe.test(leadIn) ? en.bulletRe.exec(s) : null);
      if(em){ add(/makes an attack/i.test(em[0]) ? en.anyPh : en.ph, en); reasons.push({ rule:en.id, match:em[0] }); continue; }
      for(const r of ACTIVITY_RULES){
        if(r.def || r.enemy) continue;
        if(nw && /^(?:weapons-have|ranged|melee|any-attack|melee-only-keyword|ranged-only-keyword)$/.test(r.id)) continue;
        if(r.id === 'weapons-have' && kwOnly) continue;   // "Snazzgun weapons have [RAPID FIRE 1]": the keyword says which weapons
        if(r.named){
          const m = /\b(?:uses its|as a result of the) ([A-Z][^,.]*?)(?: ability| detachment rule)\b/.exec(s);
          const other = m && ctx && ctx.named && ctx.named(m[1]);
          if(other){
            const w = timing(other, { core:ctx.core, noStrat:ctx.noStrat });
            if(w.ph && Object.keys(w.ph).length){ add(w.ph, r); reasons.push({ rule:r.id, match:m[0] + ' → ' + w.reasons.map(x => x.match).join(', ') }); }
          }
          continue;
        }
        if(r.core){
          for(const cs of (ctx && ctx.core) || []){
            const m = new RegExp('\\b' + cs.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b[^.]*\\bstratagem\\b', 'i').exec(s);
            if(!m) continue;
            const w = explicitTiming(cs.when.split(/[.:]/)[0]);
            if(w){ add(w.ph, r); reasons.push({ rule:r.id, match:cs.name + ' → ' + w.reasons.map(x => x.match).join(', ') }); }
          }
          continue;
        }
        const m = r.re.exec(s);
        if(!m) continue;
        if(r.blocker){ if(ctx && ctx.noStrat) continue; if(!((ctx && ctx.core) || []).some(cs => cs.name.toLowerCase() === m[1].toLowerCase())) blocked = { rule:r.id, match:m[0] }; continue; }
        if(r.none){ none = none || { rule:r.id, match:m[0] }; continue; }
        if(r.id === 'any-stratagem' && reasons.some(x => x.rule === 'named-core-stratagem')) continue;
        if(r.id === 'any-stratagem' && ctx && ctx.noStrat) continue;   // (the checklist: no phase reached through a stratagem)
        if(r.id === 'move-own' && /\benemy unit\b/i.test(s) && ACTIVITY_RULES.find(x => x.id === 'move-enemy').re.test(s)) continue;
        // (a clause whose only weapon ability is [HEAVY]: phase-locked, no Overwatch from it)
        const locked = PHASE_LOCKED.re.test(s) && !/\[(?!HEAVY\])/i.test(s) && !/\bBS\b|\bballistic skill\b|\bhit roll/i.test(s);
        if(locked && !reasons.some(x => x.rule === 'phase-locked')) reasons.push({ rule:'phase-locked', match:'[HEAVY]' });
        if(r.shoots && !locked && !(afterCharge && r.id === 'any-attack')) shoots = true;
        add(r.ph, r);
        reasons.push({ rule:r.id, match:m[0] });
      }
    }
  }
  if(afterCharge && reasons.some(r => r.rule === 'any-attack' || r.rule === 'weapons-have')) reasons.push({ rule:'after-charge', match:afterCharge[0] });
  // Fire Overwatch: an always-on effect only (a triggered one lasts from its trigger; one that lasts "until the end of the turn" is
  // triggered in that turn, even when derive.js reads no trigger in its words: Shudderblink's [ASSAULT] after an advance move)
  // (not one that holds only "in a turn in which it Fell Back/Advanced": both are moves of your own Movement phase, Core Rules 09.02,
  // 09.07, so never in the opponent's turn, when Fire Overwatch is used)
  // (a label: a re-roll "when resolving those attacks" of the activation that triggers it ("Each time this model is selected to shoot or
  // fight, you can re-roll one Hit roll …"): those attacks, in its own Shooting phase or a Fight phase, not with Fire Overwatch: label-those-attacks)
  const those = ctx && ctx.label && shoots && /\beach time this (?:model|unit) is selected to shoot\b[^.]*\bwhen resolving those attacks\b/i.exec(t);
  if(those){ shoots = false; reasons.push({ rule:'label-those-attacks', match:those[0].slice(0, 80) }); }
  // (a label: not a ranged attack chosen by its target, "makes a ranged attack that targets the closest eligible target": label-own-target)
  // (but Fire Overwatch too where the bonus still works in snap shooting, Core Rules 15.09: it hits only on an unmodified 6 and cannot
  // re-roll hit rolls, so a hit bonus or hit re-roll does nothing there; AP, a wound roll, damage or a weapon ability, [HEAVY] aside,
  // still do: label-own-target-snap)
  const ownTarget = ctx && ctx.label && shoots && OWN_TARGET.exec(t);
  const snap = ownTarget && SNAP_WORKS.exec(plain(t));
  if(ownTarget && snap) reasons.push({ rule:'label-own-target-snap', match:snap[0] });
  else if(ownTarget){ shoots = false; reasons.push({ rule:'label-own-target', match:ownTarget[0] }); }
  // (a trigger that only sets up the battle, "At the start of the first battle round, select one unit … to be this model's victim", with
  // no duration in its words: what it gives holds for the rest of the battle, so its ranged bonus is used with Fire Overwatch as an
  // always-on one is (label-setup-trigger), where it still works in snap shooting (Core Rules 15.09: label-own-target-snap))
  // ("until the end of the battle" is that lasting effect too: Singular Purpose, Hyper-adaptations)
  const setup = !!trig && /^start of the (?:first battle round|battle)$/i.test(trig.at || '') && !/\buntil\b|\bthis (?:turn|phase|battle round)\b|\bfor the rest of\b/i.test(plain(t).replace(/\buntil the end of the battle\b(?! round)/gi, ''));
  if(setup && shoots) reasons.push({ rule:'label-setup-trigger', match:trig.at });
  if((!trig || setup) && (shoots || guarded) && !USED_MODIFIERS.find(r => r.id === 'same-turn').re.test(t) && !movedTurn && !/\bin a turn in which it (?:Fell Back|Advanced)\b/i.test(plain(t))){
    for(const cs of (ctx && ctx.core) || []){
      if(!/\byour unit shoots\b/i.test(plain(cs.effect))) continue;
      const w = explicitTiming(cs.when.split(/[.:]/)[0]);
      if(!w) continue;
      for(const [p, o] of Object.entries(w.ph)){ if(shoots) addPh(out, p, o); if(guarded) addPh(out, p, OTHER[o]); }
      reasons.push({ rule:'overwatch', match:cs.name + ': ' + w.reasons.map(x => x.match).join(', ') + (guarded && !shoots ? ' (the enemy\'s)' : '') });
    }
  }
  // an effect used in the phase it is triggered in is used in that turn ("In your opponent's Movement phase, … make a Normal move")
  if(trig) for(const p of Object.keys(out)) if(trig.ph[p]) out[p] = trig.ph[p];
  // the text opens with its phase and has no duration ("In the Fight phase, …, you can select one of the following"): that phase only
  const opening = USED_MODIFIERS.find(r => r.id === 'opening-phase').re.exec(t);
  if(trig && opening && !/\buntil\b|\bthis turn\b/i.test(t) && Object.keys(out).some(p => !trig.ph[p])){
    for(const p of Object.keys(out)) if(!trig.ph[p]) delete out[p];
    reasons.push({ rule:'opening-phase', match:opening[0] });
  }
  // triggered in a phase, "until the end of the phase": that phase only
  const samePh = USED_MODIFIERS.find(r => r.id === 'same-phase').re.exec(t);
  if(trig && samePh && Object.keys(out).length && Object.keys(out).some(p => !trig.ph[p])){
    for(const p of Object.keys(out)) if(!trig.ph[p]) delete out[p];
    reasons.push({ rule:'same-phase', match:samePh[0] });
  }
  // triggered in one turn, "until the end of the turn": that turn only, from the trigger's phase on
  const same = USED_MODIFIERS.find(r => r.id === 'same-turn').re.exec(t);
  if(trig && same && Object.keys(out).length){
    const owners = [...new Set(Object.values(trig.ph))], first = PH.findIndex(p => trig.ph[p]);
    if(owners.length === 1 && owners[0] !== 'either'){
      for(const p of Object.keys(out)){ if(PH.indexOf(p) < first) delete out[p]; else out[p] = owners[0]; }
      reasons.push({ rule:'same-turn', match:same[0] });
    }
  }
  // (a label: [ASSAULT] is used to shoot after an Advance move in your Movement phase: label-assault)
  if(ctx && ctx.label && /\[ASSAULT\]/i.test(t) && reasons.some(r => /^(?:ranged|ranged-only-keyword|weapons-have)$/.test(r.rule))){ addPh(out, 'movement', 'your'); reasons.push({ rule:'label-assault', match:'[ASSAULT]' }); }
  for(const [p, o] of Object.entries(labelOut)) addPh(out, p, o);   // (LABEL_SENTENCE: as the sentence says, not the trigger's turn)
  return { ph:out, reasons, none, blocked, shoots, labelAt };
}
function timing(text, ctx){
  // a label: a text that opens with an enemy unit targeting this one ("Each time an enemy unit within 18" of this model targets this model,
  // subtract 1 from the Hit roll", "When an enemy unit targets this unit with ranged attacks, …") protects it: no label (label-no-defence)
  if(ctx && ctx.label){ const m = /^(?:each time|when) an enemy unit\b[^.,]*?\btargets this (?:model|unit)\b/i.exec(plain(rulesText(text)));
    if(m) return { how:'activity', ph:{}, reasons:[{ part:'used', rule:'label-no-defence', match:m[0] }], trigger:null, used:null }; }
  // a label: the item's own words, without the options written in them (each option is used as the item's choice says: label-options)
  // a label: a detachment's KEYWORDS section (what units it musters with which keywords) is army building, not when the rule is used
  if(ctx && ctx.label && /\nKEYWORDS\n/.test(norm(text))) text = norm(text).replace(/\nKEYWORDS\n[\s\S]*$/, '');
  // a label: the Additional Effect of a Favoured ka'tah ("**Favoured ka’tah: SALVUS**" / "**Additional Effect:** Your unit’s ranged attacks
  // have +6" R") is in force when that ka'tah ability is used: the phases of that option's WHEN (Salvus: "Your Shooting phase, when a friendly
  // readied unit is selected to shoot"), not its own words' (no Fire Overwatch) (label-favoured)
  let favoured = null;
  if(ctx && ctx.label && ctx.option){ const m = /^\*\*Favoured ka['’]tah: ([^*\n]+)\*\*[ \t]*\n\*\*Additional Effect:\*\*[^\n]*(?:\n- [^\n]*)*/im.exec(norm(text)), o = m && ctx.option(m[1].trim());
    if(o && o.trigger && o.trigger.ph){ favoured = { o, m:m[0] }; text = norm(text).replace(m[0], ''); } }
  // (options under plain headings, "Swarming Instincts" then its sentence (Hyper-adaptations): their words are read as the rule's own, as
  // before the program read them as options: label-options)
  const full = text, opts = ctx && ctx.label ? optionsOf(rulesText(text), ctx.table).filter(o => !/^additional effects?$/i.test(o.name) && o.how !== PLAIN_HOW) : [];
  // (a label: a rule that gives units one ability in its words, "… have the following ability: **Seductive Gambit:** Each time this unit
  // ends a Charge move, …", is used as that ability: its words are no option to choose (label-granted-ability))
  const granted = ctx && ctx.label && opts.length === 1 && !(CARD_ABILITIES && CARD_ABILITIES.has(norm(opts[0].name).toLowerCase())) && !TABLE_LIKE.test(opts[0].how) && (pre => /\bha(?:ve|s) the following ability:$/i.test(pre) && !/[.\n]/.test(pre.replace(/:$/, '')))(plain(rulesText(text)).split(plain(opts[0].name))[0].trim());
  if(granted) opts.length = 0;
  if(ctx && ctx.label && opts.some(o => !TABLE_LIKE.test(o.how))) text = withoutOptions(text, ctx.table);
  const trig = explicitTiming(text, ctx && (ctx.rule || ctx.label) ? { rule:!!ctx.rule, label:!!ctx.label } : undefined);
  const used = usedIn(text, ctx, trig);
  // a label: "select one Throttlerokkit Shokka Engine ability": the phases of the unit's abilities of that kind (named "… Engine") (label-select-ability)
  { const m = ctx && ctx.label && ctx.abilities && /\bselect one ([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*) ability\b/.exec(plain(rulesText(text)));
    const head = m && m[1].split(' ').pop().toLowerCase(), kin = m ? ctx.abilities.filter(a => plain(a.text) !== plain(full) && (a.who ? norm(a.who).toLowerCase() === norm(m[1]).toLowerCase() : plain(a.name).split(' ').pop().toLowerCase() === head)) : [];
    for(const a of kin){ const w = timing(a.text, Object.assign({}, ctx, { named:null, table:null, abilities:null })); for(const [p, v] of Object.entries(w.ph || {})) addPh(used.ph, p, v); }
    if(kin.length) used.reasons.push({ rule:'label-select-ability', match:m[0] + ' → ' + kin.map(a => a.name).join(', ') }); }
  // a label: a section of options another ability of the unit selects from ("In your Command phase, select one of the abilities in the
  // Icon of War section": Rod of the War Forge), made only of its options written in their own lines ("**Fanatical Devotion:** …"): the
  // selecting ability's trigger and its options' readings together (label-section)
  { const sec = ctx && ctx.label && ctx.self && opts.length && opts.every(o => !TABLE_LIKE.test(o.how))
      && !opts.reduce((r, o) => r.split(plain(o.name) + ':').join(''), plain(text)).replace(/[\s-]/g, '')
      && (ctx.abilities || []).find(a => a.name !== ctx.self && new RegExp('\\bselect (?:one|up to \\w+) of the abilities in the ' + ctx.self.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' section\\b', 'i').test(plain(a.text)));
    const bt = sec && explicitTiming(sec.text, { label:true });
    if(bt){ for(const [p, v] of Object.entries(bt.ph)) addPh(used.ph, p, v); used.reasons.push({ rule:'label-section', match:'selected by ' + sec.name + ' → ' + JSON.stringify(bt.ph).replace(/"/g, '') });
      for(const o of opts){ const w = timing(o.text, Object.assign({}, ctx, { table:null, self:null }));
        for(const [p, v] of Object.entries(w.ph || {})) addPh(used.ph, p, v);
        used.reasons.push({ rule:'label-section', match:o.name + ' → ' + JSON.stringify(w.ph || {}).replace(/"/g, '') }); } } }
  if(favoured){ const fp = storedMap(favoured.o.trigger); for(const [p, v] of Object.entries(fp)) addPh(used.ph, p, v); used.reasons.push({ rule:'label-favoured', match:clip(plain(favoured.m), 60) + ' → ' + favoured.o.option + ' ' + JSON.stringify(fp).replace(/"/g, '') }); }
  if(ctx && ctx.label && opts.some(o => !TABLE_LIKE.test(o.how))) used.reasons.push({ rule:'label-options', match:'without its options: ' + opts.filter(o => !TABLE_LIKE.test(o.how)).map(o => o.name).join(', ') });
  // a label: a table of options (Rituals, ka'tah abilities, Blessings of Khorne): each row's phases, from its own WHEN or the item's trigger
  // (not a table of abilities units gain, "all units … gain the relevant abilities shown below" (Doctrina Imperatives), "each unit … gains
  // Dread abilities": each unit's sheet has them)
  const gained = /\bgains? (?:the relevant abilities|[A-Z][\w'’]* abilities)\b/.exec(plain(rulesText(full)));
  if(ctx && ctx.label && gained && opts.some(o => o.how === 'table row')) used.reasons.push({ rule:'label-options', match:'not its table: ' + gained[0] });
  if(ctx && ctx.label) for(const o of opts.filter(o => TABLE_LIKE.test(o.how) && !(gained && o.how === 'table row'))){
    const own = explicitTiming(o.text), tr = own || trig, u = usedIn(o.text, ctx, tr), ph = Object.assign({}, tr ? tr.ph : {});
    for(const [p, v] of Object.entries(u.ph)) addPh(ph, p, v);
    // (triggered at the start of the battle round: in force in both players' turns; triggered in your Command phase "until the start of
    // your next Command phase": its ranged attacks are also made with Fire Overwatch in the opponent's turn)
    if(!own && trig && /battle round/i.test(trig.at || '')) for(const p of Object.keys(ph)) ph[p] = 'either';
    else if(!own && o.how === 'table row' && u.shoots && /\buntil the start of your next command phase\b/i.test(plain(text))) for(const cs of (ctx.core || []).filter(c => /\byour unit shoots\b/i.test(plain(c.effect)))){
      const w = explicitTiming(cs.when.split(/[.:]/)[0]); if(w) for(const [p, v] of Object.entries(w.ph)) addPh(ph, p, v); }
    for(const [p, v] of Object.entries(ph)) if(!(trig && trig.ph[p])) addPh(used.ph, p, v); else if(trig.ph[p] !== v) addPh(used.ph, p, v);
    used.reasons.push({ rule:'label-options', match:o.name + ' → ' + JSON.stringify(ph).replace(/"/g, '') });
  }
  // a label: a Damaged band is shown by its damaged chip and footnote; only a phase its words name is a label (label-damaged)
  if(ctx && ctx.label){ const dm = DAMAGED_BAND.exec(plain(rulesText(text)));
    if(dm){ used.reasons = used.reasons.map(r => ({ rule:'label-damaged', match:r.rule + ': ' + r.match })); used.reasons.unshift({ rule:'label-damaged', match:dm[0] }); used.ph = {}; } }
  let at = trig && trig.at || used.labelAt;
  // a label: "At the start of your Command phase" is shown as the moment only for a rule with options to choose then (Martial Ka'tah,
  // Combat Doctrines), not one that selects a unit ("select one unit from your opponent's army": Marked Prey): label-at-choice
  if(ctx && ctx.label && trig && /^start of your command phase$/i.test(trig.at || '') && !opts.length){ at = undefined; used.reasons.push({ rule:'label-at-choice', match:trig.at }); }
  const ph = Object.assign({}, trig ? trig.ph : {});
  for(const [p, o] of Object.entries(used.ph)) addPh(ph, p, o);
  const reasons = (trig ? trig.reasons.map(r => Object.assign({ part:'trigger' }, r)) : []).concat(used.reasons.map(r => Object.assign({ part:'used' }, r)));
  const trigLabel = trig ? asLabel(trig.ph, trig.at) : null, usedLabel = Object.keys(used.ph).length ? asLabel(used.ph) : null;
  if(Object.keys(ph).length || at) return { how:trig ? 'explicit' : 'activity', ph, at, reasons, trigger:trigLabel, used:usedLabel, trigPh:trig && trig.ph, usedPh:used.ph, atOnly:trig ? trig.atOnly : [] };
  if(used.blocked) return { how:'none', blocked:true, reasons:[used.blocked] };
  if(used.none) return { how:'activity', ph:{}, reasons:[used.none], trigger:null, used:null };   // positively: no phase
  if(used.reasons.some(r => LABEL_NONE.includes(r.rule))) return { how:'activity', ph:{}, reasons, trigger:null, used:null };   // a label: positively none
  return { how:'none', reasons:[] };
}

// the stored label as a phase → turn map (the app's phasesOf / phTurn)
const storedMap = x => Object.fromEntries((x.phases || x.ph || []).map(p => [p, (x.turns && x.turns[p]) || x.turn || 'either']));
// a phase → turn map in data.js's form: phases in order, turn the most common value, turns the others
function asLabel(map, at){
  const ph = PH.filter(p => map[p]);
  if(!ph.length) return at ? { at } : {};
  const count = {}; for(const p of ph) count[map[p]] = (count[map[p]] || 0) + 1;
  const turn = Object.keys(count).sort((a, b) => count[b] - count[a] || (a === 'either' ? -1 : b === 'either' ? 1 : 0))[0];
  const turns = Object.fromEntries(ph.filter(p => map[p] !== turn).map(p => [p, map[p]]));
  return Object.assign(at ? { at } : {}, { ph, turn }, Object.keys(turns).length ? { turns } : {});
}
const mapKey = (m, at) => (at || '') + '|' + PH.filter(p => m[p]).map(p => p + ':' + m[p]).join(',');

// =============================================================================================
// RULE TABLE 2: needs (which units) — stratagem TARGET (and WHEN for "That … unit"), rule text
// =============================================================================================
const NEEDS_RULES = {
  'kw-all':        'keywords in one bold run ("ORKS WALKER"): the unit has every one',
  'kw-slash':      'keywords joined by "/" ("MONSTER/VEHICLE", "ORKS MOUNTED/VEHICLE"): the unit has one of them',
  'kw-or':         'runs joined by "or" / "," ("BLOOD LEGIONS or WORLD EATERS"): the unit has one of them',
  'kw-slash-faction':'a "/" whose other side is another Faction keyword ("THOUSAND SONS PSYKER/SCINTILLATING LEGIONS"): the leading Faction keyword binds neither side',
  'kw-or-name':    'an alternative of several keywords one of which every unit with it has the rest of ("SCARAB OCCULT TERMINATORS"): that one',
  'or-exclusion-disjoint': 'an exclusion inside the first of two alternatives, "One X (excluding Z units) or Y unit", where no unit with Y\'s keywords has Z: the two alternatives, Z excluded',
  'kw-or-implied': 'an alternative of one keyword every unit with which has the keywords the other alternatives share ("HERETIC ASTARTES DAEMON VEHICLE or VASHTORR THE ARKIFANE", Vashtorr a HERETIC ASTARTES DAEMON): those shared, and one of the rest',
  'kw-or-common':  'alternatives sharing keywords ("TZEENTCH MUTANT INFANTRY or TZEENTCH MUTANT MOUNTED"): the shared ones all, the rest any',
  'kw-or-faction': 'alternatives where only some name the army\'s Faction keyword ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE"): the Faction keyword applies to all (every unit of the army has it)',
  'excluding':     '"(excluding X units)" after the unit: the unit has none of them',
  'cannot':        '"that cannot X" in the unit\'s clause: the unit lacks X',
  'only-select-if':'"You can only select a X unit if it is a Y/Z unit": a X unit qualifies only with Y or Z (needs.unless)',
  'attached':      '"attached" in WHEN/TARGET: a unit with a leader or support character (needs.attached)',
  'with-ability':  '"with the X ability" in the unit\'s clause: the unit\'s Rules line names X (needs.rule)',
  'mustering':     'a line "When mustering your army, …" (who may be the Warlord, what may be included), or one that only gives units BATTLELINE when another line names a unit, is army building: not read for who the rule is for',
  'with-this-ability':'a rule for "a model with this ability" and no keyword: the units whose Rules line names this rule (needs.rule)',
  'kw-with-this-ability':'a rule for "X units with this ability" that names keywords ("TYRANIDS units with this ability", Questing Tendrils): the units with those keywords, as for a friendly unit (the rule is the detachment\'s, every such unit has it)',
  'or-target':     'TARGET with alternatives ("Up to two X units …, or one (other) Y unit …"): for a unit of either kind (the alternatives as "or")',
  'or-target-cancel':'two alternatives, one S + K and the other S excluding exactly K ("One X MONSTER unit or up to two X units (excluding MONSTERS)"): S, their union; any other exclusion among alternatives is not read',
  'kw-or-faction-alone':'alternatives one of which is the army\'s Faction keyword alone ("One TYRANIDS unit … or up to two BURROWER units"): every unit of the army, that keyword',
  'kw-or-same':    'alternatives naming the same keywords ("One SYNAPSE unit … and one enemy unit within 24\" of … the SYNAPSE unit"): those keywords, once',
  'that-unit':     'TARGET "That … unit": the unit WHEN names (its keywords and exclusions) and TARGET\'s keywords',
  'first-unit':    'stratagems: the first unit TARGET names; rules: the first friendly / "from your army" unit the text names with a keyword. Later units (a unit it is near, an enemy) are not who it is for',
  'no-keyword':    'the unit named has no keyword: any unit (no needs)',
  'your-keywords': 'TARGET "Your X." with no unit or model ("Your NECRONS WARLORD."): the unit with the keywords X',
  'multi-target':  'TARGET with two targets ("One X model …, and one friendly Y unit …"): for a unit of either kind (the alternatives as "or")',
  'kw-every':      'compared without a keyword every unit of that faction\'s lists has (the Faction keyword "ORKS" in Orks lists): in the app\'s matches() it selects nothing, and data.js names it in some needs and not in others',
};

function vocab(D){
  const v = new Map();
  // (the lists' units, then every datasheet of data.js, a faction catalogue's rows included: a keyword a TARGET or a rule names is read
  // the same whether or not a list holds a unit with it, since the owner's lists of most factions were removed, 11 Dec 2026)
  for(const k of [].concat(...D.armies.flatMap(a => a.units.map(u => u.kw || [])), ...Object.values(D.datasheets || {}).map(s => s.kw || []))){
    const name = norm(k).replace(/^Faction: /, '').toLowerCase();
    if(/^Faction: /.test(k) || !v.has(name)) v.set(name, k);
  }
  for(const f of Object.values(D.factions)){ const n = norm(f.name).toLowerCase(); if(!v.has(n)) v.set(n, 'Faction: ' + norm(f.name)); }
  // (a Faction keyword a faction's rules let into its army whose own faction the app has no list or catalogue of: Shadow Legion's
  // "you can include the following **HERETIC ASTARTES** units" (Chaos Daemons), read as the Faction keyword it is, as when the owner's
  // Chaos Space Marines list gave it, before 11 Dec 2026)
  for(const n of ['Heretic Astartes']) if(!v.has(n.toLowerCase())) v.set(n.toLowerCase(), 'Faction: ' + n);
  // (every unit's and datasheet's keywords, for kw-or-name: a keyword every unit with it has the others of its run with)
  v.kwSets = D.armies.flatMap(a => a.units.map(u => u.kw || [])).concat(Object.values(D.datasheets || {}).map(s => s.kw || []));
  return v;
}
const isUpperWord = w => /[A-Z]/.test(w) && w === w.toUpperCase();
const titleCase = s => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
// "THOUSAND SONS PSYKER" → ['Faction: Thousand Sons', 'Psyker'] (longest known keyword first; unknown words in a row are one keyword)
function tokens(V, s){
  const w = s.trim().split(/\s+/).filter(Boolean), out = [];
  let unknown = [];
  const flush = () => { if(unknown.length){ out.push(titleCase(unknown.join(' '))); unknown = []; } };
  for(let i = 0; i < w.length;){
    let hit = null;
    for(let n = Math.min(6, w.length - i); n >= 1 && !hit; n--){
      const k = w.slice(i, i + n).join(' ').toLowerCase();
      // (a plural whose singular is a keyword too is the singular's, as GW's prose pluralises keywords ("excluding BEASTS and VEHICLES"):
      // BEAST, though the Necrons' Canoptek datasheets print BEASTS on their KEYWORDS line (Wahapedia; GW's Faction Pack Necrons 1.4))
      if(V.has(k) && !(/s$/.test(k) && V.has(k.slice(0, -1)))) hit = { k:V.get(k), n };
      else if(/s$/.test(k) && V.has(k.slice(0, -1))) hit = { k:V.get(k.slice(0, -1)), n };   // MONSTERS → Monster
    }
    if(hit){ flush(); out.push(hit.k); i += hit.n; } else { unknown.push(w[i]); i++; }
  }
  flush();
  return out;
}
// one alternative: "INFANTRY/MOUNTED THOUSAND SONS PSYKER" → { all:[TS, Psyker], any:[Infantry, Mounted] }
function parseAlt(V, s){
  const parts = s.split(/\s*\/\s*/).map(p => tokens(V, p));
  const groups = [];
  parts.forEach((ts, i) => {
    if(i && groups.length && ts.length){
      const last = groups.pop(), first = ts.shift();
      groups.push([].concat(last, first));
    }
    for(const t of ts) groups.push(t);
  });
  let all = groups.filter(g => typeof g === 'string');
  const anys = groups.filter(g => Array.isArray(g));
  // (a slash whose other side is another Faction keyword: the words before it are not that side's, "THOUSAND SONS PSYKER/SCINTILLATING
  // LEGIONS" (Chronosorcerous Bleed, Changehost of Deceit, where SCINTILLATING LEGIONS units are not THOUSAND SONS): the leading Faction
  // keyword binds no side, kw-slash-faction; the PSYKER side stays a PSYKER of the army)
  let slashFac = false;
  if(anys.length === 1 && anys[0].some(k => /^Faction: /.test(k)) && all.some(k => /^Faction: /.test(k) && !anys[0].includes(k))){ all = all.filter(k => !/^Faction: /.test(k)); slashFac = true; }
  return { all, any:anys.length === 1 ? anys[0] : anys.length ? null : [], slash:anys.length > 0, multiAny:anys.length > 1, slashFac };
}
// a keyword run: "**BLOOD LEGIONS** or **WORLD EATERS**" → needs, with the rule ids used
function parseRun(V, run){
  const r = run.replace(/\*\*/g, '').trim();
  const alts = r.split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).filter(Boolean).map(a => parseAlt(V, a));
  const rules = new Set();
  if(alts.some(a => a.multiAny)) return { bad:'two "/" groups in one run', rules:['kw-slash'] };
  if(alts.some(a => a.slash)) rules.add('kw-slash');
  if(alts.some(a => a.slashFac)) rules.add('kw-slash-faction');
  if(alts.length === 1) { if(alts[0].all.length) rules.add('kw-all'); return { all:alts[0].all, any:alts[0].any, rules:[...rules] }; }
  if(alts.some(a => a.any.length)) return { bad:'"or" between runs that use "/"', rules:['kw-or'] };
  rules.add('kw-or');
  const c = combineAlts(alts.map(a => a.all), V);
  return c.bad ? { bad:c.bad, rules:[...rules] } : { all:c.all, any:c.any, rules:[...rules, ...c.rules] };
}
// alternatives, each a list of keywords the unit has all of → { all, any }
function combineAlts(sets, V){
  const rules = new Set();
  // (an alternative of several keywords one of which every unit with it has the rest of: that one, kw-or-name ("SCARAB OCCULT
  // TERMINATORS": SCARAB OCCULT, every unit with it a TERMINATOR), where the alternatives are then one keyword each)
  if(V && V.kwSets && sets.some(x => x.length > 1)){
    const has = (ks, k) => ks.some(y => y === k), implied = x => x.find(k => { const us = V.kwSets.filter(ks => has(ks, k)); return us.length && us.every(ks => x.every(o => has(ks, o))); });
    const one = sets.map(x => x.length === 1 ? x[0] : implied(x));
    if(one.every(Boolean) && new Set(one).size === one.length) return { all:[], any:one, rules:['kw-or', 'kw-or-name'] };
  }
  // (an alternative of one keyword, every unit with which has the keywords the other alternatives all have but one, kw-or-implied:
  // "HERETIC ASTARTES DAEMON VEHICLE or VASHTORR THE ARKIFANE", every VASHTORR THE ARKIFANE a HERETIC ASTARTES DAEMON: all of those,
  // and one of VEHICLE and VASHTORR THE ARKIFANE)
  if(V && V.kwSets && sets.length > 1 && sets.some(x => x.length === 1) && sets.some(x => x.length > 1)){
    const has = (ks, k) => ks.some(y => y === k), impl = k => { const us = V.kwSets.filter(ks => has(ks, k)); return us.length ? us[0].filter(y => us.every(ks => has(ks, y))) : null; };
    const multi = sets.filter(x => x.length > 1), singles = sets.filter(x => x.length === 1);
    const shared = multi[0].filter(k => multi.every(x => x.includes(k)) && singles.every(x => (impl(x[0]) || []).includes(k)));
    const rest = sets.map(x => x.length === 1 ? x : x.filter(k => !shared.includes(k)));
    if(shared.length && rest.every(x => x.length === 1) && new Set(rest.map(x => x[0])).size === rest.length) return { all:shared, any:rest.map(x => x[0]), rules:['kw-or', 'kw-or-implied'] };
  }
  // (the same keywords in every alternative: those, once)
  if(sets.every(x => x.length && [...x].sort().join('|') === [...sets[0]].sort().join('|'))) return { all:[...sets[0]], any:[], rules:['kw-or-same'] };
  if(sets.every(x => x.length === 1)) return { all:[], any:sets.map(x => x[0]), rules:['kw-or'] };
  const common = sets[0].filter(k => sets.every(x => x.includes(k)));
  let rest = sets.map(x => x.filter(k => !common.includes(k)));
  if(common.length && rest.every(x => x.length === 1)){ rules.add('kw-or-common'); return { all:common, any:rest.map(x => x[0]), rules:[...rules] }; }
  const fac = [...new Set(sets.flat().filter(k => /^Faction: /.test(k)))];
  if(fac.length === 1){
    rest = rest.map(x => x.filter(k => k !== fac[0]));
    if(rest.every(x => x.length === 1)){ rules.add('kw-or-faction'); return { all:common.concat(fac.filter(f => !common.includes(f))), any:rest.map(x => x[0]), rules:[...rules] }; }
  }
  return { bad:'"or" between runs of several keywords', rules:[...rules] };
}
// bold segments that are terms, not keywords ("**unengaged**", "**selected to fight**") lose their bold; a lowercase word
// inside a keyword's bold ("**attached ORKS INFANTRY**") moves out of it; "**A**/**B**" is one run "**A/B**"
function prepBold(s){
  s = norm(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, (m, inner) => {
    const w = inner.split(/(\s+)/);
    if(!w.some(x => isUpperWord(x))) return inner;
    const lead = [], body = [];
    let i = 0;
    while(i < w.length && !isUpperWord(w[i])) lead.push(w[i++]);
    for(; i < w.length; i++) body.push(w[i]);
    return lead.join('') + '**' + body.join('').trim() + '**';
  });
  return s.replace(/\*\*\s*\/\s*\*\*/g, '/');
}
const RUN = '(\\*\\*[^*]+\\*\\*(?:(?:\\s*/\\s*|,\\s*|\\s+or\\s+|\\s+and\\s+)\\*\\*[^*]+\\*\\*)*)';
// keywords in "(excluding **AIRCRAFT**/**TITANIC** models)": every one of them excluded
const excluded = (V, inner) => [...prepBold(inner).matchAll(/\*\*([^*]+)\*\*/g)].flatMap(m => m[1].split(/\s*\/\s*|\s*,\s*|\s+or\s+|\s+and\s+/).flatMap(x => tokens(V, x)));

// the first friendly unit a text names: its keyword run, and the clause right after it
function friendlyUnit(V, text, opts){
  const s = prepBold(text);
  const re = new RegExp('(?:' + RUN + '\\s+)?\\b([Uu]nits?|[Mm]odels?)\\b', 'g');   // (GW's "That ADEPTUS CUSTODES Unit.": capitalised too)
  // (a keyword run whose last keyword is TRANSPORT, GW's noun with no "unit" after it, "One **EMPEROR’S CHILDREN TRANSPORT** from your
  // army", "up to two **EMPEROR’S CHILDREN DEDICATED TRANSPORTS** from your army" (Rapid Evisceration): that unit, when it comes before
  // any "unit" or "model" of the words)
  { const tr = new RegExp(RUN + '(?=\\s+from your army\\b)').exec(s), m0 = new RegExp(re.source).exec(s);
    if(tr && /TRANSPORTS?\*\*$/.test(tr[1]) && (!m0 || tr.index < m0.index) && !/\benemy\s*$/i.test(s.slice(Math.max(0, tr.index - 12), tr.index)))
      return { run:tr[1], noun:'unit', at:tr.index, after:s.slice(tr.index + tr[0].length), matched:tr[0] }; }
  for(let m; (m = re.exec(s));){
    const before = s.slice(Math.max(0, m.index - 40), m.index), after = s.slice(m.index + m[0].length);
    if(/\benemy\s*$|\benemy (?:\w+ )?$/i.test(before)) continue;
    const friendly = /\bfriendly\s+(?:\w+\s+)?$/i.test(before) || /^'?\s*(?:\([^)]*\)\s*)?from your army\b/i.test(after) || /^\s*'?\s*\([^)]*\)\s*from your army/i.test(after);
    if(!friendly && !(opts && opts.any)) continue;
    if(opts && opts.keyword && !m[1]) continue;
    return { run:m[1] || '', noun:m[2], at:m.index, after, matched:m[0] };
  }
  return null;
}
// needs from one unit phrase and its clause
function needsOf(V, unit, reasons){
  const n = { all:[], any:[], none:[] };
  if(unit.run){
    const p = parseRun(V, unit.run);
    if(p.bad) return { bad:p.bad + ': ' + unit.run.replace(/\*\*/g, '') };
    n.all.push(...p.all); n.any.push(...p.any);
    reasons.push({ rule:p.rules.join('+') || 'kw-all', match:unit.matched.replace(/\*\*/g, '') });
  } else reasons.push({ rule:'no-keyword', match:unit.matched });
  // the clause after the unit, up to the end of its sentence
  const clause = unit.after.split(/[.;]/)[0];
  const ex = /^\s*(?:from your army\s*)?\(excluding ([^)]*)\)/i.exec(unit.after) || /^[^(]{0,60}?\(excluding ([^)]*)\)/i.exec(clause);
  // (a run of several keywords, "PINK HORRORS": a unit with all of them is excluded, unless; GW's Pink Horrors have PINK and HORRORS)
  if(ex){ for(const part of [...prepBold(ex[1]).matchAll(/\*\*([^*]+)\*\*/g)].flatMap(m => m[1].split(/\s*\/\s*|\s*,\s*|\s+or\s+|\s+and\s+/))){ const ks = tokens(V, part);
      if(ks.length > 1 && !n.unless) n.unless = { all:ks }; else n.none.push(...ks); }
    reasons.push({ rule:'excluding', match:ex[0].trim().replace(/\*\*/g, '') }); }
  const cannot = /\bthat cannot \*\*([^*]+)\*\*/i.exec(clause);
  if(cannot){ n.none.push(...tokens(V, cannot[1])); reasons.push({ rule:'cannot', match:cannot[0].replace(/\*\*/g, '') }); }
  const withAb = /^\s*(?:from your army\s*)?with the \*\*([^*]+)\*\* ability/i.exec(unit.after);
  if(withAb){ n.rule = [withAb[1]]; reasons.push({ rule:'with-ability', match:withAb[0].trim().replace(/\*\*/g, '') }); }
  return n;
}
function mergeNeeds(a, b){
  const u = (x, y) => [...new Set([].concat(x || [], y || []))];
  const out = { all:u(a.all, b.all), any:(b.any && b.any.length ? b.any : a.any) || [], none:u(a.none, b.none) };
  if(a.rule || b.rule) out.rule = u(a.rule, b.rule);
  return out;
}

function stratNeeds(V, s){
  const reasons = [];
  // (struck words, ~~WAR DOG CHARACTER~~, are Wahapedia's styling of a keyword the faction lacks: kept)
  // (norm drops the ~~ markers and keeps the words; a struck word not in bold, ~~MONSTER~~, is Wahapedia's mark on a keyword: bold)
  const target = norm(String(s.target).replace(/~~([^~*]+)~~/g, '**$1**')), when = norm(s.when).split(/\n/)[0];
  const first = target.split(/(?<=\.)\s+/)[0];
  // "One X (excluding Z units) or Y unit from your army", Vengeful Destruction: the exclusion inside the first alternative, before its
  // noun (or-exclusion-disjoint). Read only where no unit with Y's keywords has a Z keyword (the datasheets' and lists' keywords): the
  // exclusion then says the same of both alternatives, and the needs are the two alternatives with it
  { const mx = /^one (\*\*[^*]+\*\*) \(excluding ((?:\*\*[^*]+\*\*)(?:\s*\/\s*\*\*[^*]+\*\*)*) (?:units|models)\) or (\*\*[^*]+\*\*) units? from your army\b/i.exec(prepBold(first));
    if(mx){ const p1 = parseRun(V, mx[1]), p2 = parseRun(V, mx[3]), ex = excluded(V, mx[2]);
      const disjoint = !p1.bad && !p2.bad && !p1.any.length && !p2.any.length && ex.length && V.kwSets && !V.kwSets.some(ks => p2.all.every(k => ks.includes(k)) && ex.some(k => ks.includes(k)));
      const c = disjoint && combineAlts([p1.all, p2.all], V);
      if(c && !c.bad){ reasons.push({ rule:'first-unit', match:plain(mx[0]) }, { rule:['or-exclusion-disjoint'].concat(c.rules).join('+'), match:p1.all.join(' ') + ' excluding ' + ex.join('/') + ' | ' + p2.all.join(' ') });
        return { how:'explicit', needs:{ all:c.all, any:c.any, none:ex }, reasons }; }
      return { how:'none', reasons:[{ rule:'unparsed', match:'an exclusion inside the first of two alternatives: ' + clip(plain(first), 90) }] }; } }
  let unit = friendlyUnit(V, first, { any:true });
  // "Your **NECRONS WARLORD**.": a TARGET that is a keyword run and no unit or model: the unit with those keywords (your-keywords)
  const bare = !unit && /^your (\*\*[^*]+\*\*)\.?$/i.exec(prepBold(first).trim());
  if(bare){ unit = { run:bare[1], noun:'', at:0, after:'', matched:bare[0].replace(/\.$/, '') }; reasons.push({ rule:'your-keywords', match:plain(bare[0]) }); }
  if(!unit) return { how:'none', reasons:[{ rule:'no-unit', match:clip(plain(first)) }] };
  reasons.push({ rule:'first-unit', match:plain(first.slice(0, unit.at + unit.matched.length)) });
  let n = needsOf(V, unit, reasons);
  if(n.bad) return { how:'none', reasons:[{ rule:'unparsed', match:n.bad }] };
  // "One X model from your army, and one friendly Y unit …": two targets, the stratagem is for a unit of either kind
  const parts = first.split(/,?\s+and\s+(?=(?:one|two|up to \w+)\b)/i);
  if(parts.length > 1){
    const alts = [n];
    for(const part of parts.slice(1)){
      const u2 = friendlyUnit(V, part, { any:true });
      if(!u2 || !u2.run) continue;
      const r2 = [], n2 = needsOf(V, u2, r2);
      if(n2.bad || n2.any.length || n2.none.length || (n.any || []).length || (n.none || []).length) return { how:'none', reasons:[{ rule:'unparsed', match:'two targets with "/" or exclusions: ' + clip(plain(first), 90) }] };
      alts.push(n2);
      reasons.push({ rule:'multi-target', match:plain(u2.matched) });
    }
    if(alts.length > 1){
      const c = combineAlts(alts.map(x => x.all), V);
      if(c.bad) return { how:'none', reasons:[{ rule:'unparsed', match:c.bad }] };
      n = { all:c.all, any:c.any, none:[] };
      reasons.push({ rule:c.rules.join('+'), match:alts.map(x => x.all.join(' ')).join(' | ') });
    }
  }
  // "Up to two X units …, or one (other) Y unit …": for a unit of either kind
  const ors = parts.length === 1 ? first.split(/,?\s+or\s+(?=(?:one|two|up to \w+)\b)/i) : [first];
  if(ors.length > 1){
    // (the first alternative read from its own words only: an exclusion after the second one is the second's)
    const u1 = friendlyUnit(V, ors[0], { any:true }), n1 = u1 && needsOf(V, u1, []);
    const alts = [n1 && !n1.bad ? Object.assign(n1, n.rule ? { rule:n.rule } : {}) : n];
    for(const part of ors.slice(1)){
      const u2 = friendlyUnit(V, part, { any:true });
      if(!u2) continue;
      const r2 = [], n2 = needsOf(V, u2, r2);
      if(n2.bad || n2.rule || n.rule) return { how:'none', reasons:[{ rule:'unparsed', match:'alternatives with a rule: ' + clip(plain(first), 90) }] };
      alts.push(n2);
      reasons.push({ rule:'or-target', match:plain(u2.matched) });
    }
    if(alts.length > 1){
      // (a keyword one alternative has and the other excludes, "One X MONSTER unit or up to two X units (excluding MONSTERS)": X
      // either way. Only that exact shape: two alternatives, one is S + K, the other is S excluding exactly K (nothing else excluded,
      // no "unless"), so their union is S. Any other exclusion among alternatives stays unparsed: "One X MONSTER unit or up to two X Y
      // units (excluding MONSTERS)" is not X, nor is "… X Y MONSTER … or … X Z units (excluding MONSTERS)" Y or Z.)
      const unparsedAlts = { how:'none', reasons:[{ rule:'unparsed', match:'alternatives with "/" or exclusions: ' + clip(plain(first), 90) }] };
      if(alts.some(a => a.any.length || a.unless)) return unparsedAlts;
      let sets = alts.map(a => a.all);
      if(alts.some(a => a.none.length)){
        const same = (x, y) => x.length === y.length && x.every(k => y.includes(k));
        const ex = alts.length === 2 && alts.find(a => a.none.length === 1), other = ex && alts.find(a => a !== ex);
        const K = ex && ex.none[0];
        if(!ex || other.none.length || !other.all.includes(K) || ex.all.includes(K) || !same(other.all.filter(k => k !== K), ex.all)) return unparsedAlts;
        sets = [ex.all];
        reasons.push({ rule:'or-target-cancel', match:plain(K) + ': ' + other.all.join(' ') + ' | ' + ex.all.join(' ') + ' excluding ' + K });
      }
      if(sets.some(x => !x.length)) return unparsedAlts;
      // (an alternative that is the Faction keyword alone, "One TYRANIDS unit … or up to two BURROWER units": every unit of the army)
      const fac = sets.find(x => x.length === 1 && /^Faction: /.test(x[0]));
      const c = sets.length === 1 ? { all:sets[0], any:[], rules:[] } : fac ? { all:fac, any:[], rules:['kw-or-faction-alone'] } : combineAlts(sets);
      if(c.bad) return { how:'none', reasons:[{ rule:'unparsed', match:c.bad }] };
      n = { all:c.all, any:c.any, none:[] };
      if(c.rules.length) reasons.push({ rule:c.rules.join('+'), match:sets.map(x => x.join(' ')).join(' | ') });
    }
  }
  if(/^that\b/i.test(plain(first))){
    const w = friendlyUnit(V, when);
    if(w){
      const wr = [];
      const wn = needsOf(V, w, wr);
      if(!wn.bad){ n = mergeNeeds(n, wn); reasons.push({ rule:'that-unit', match:'WHEN: ' + plain(w.matched) }, ...wr.filter(r => r.rule !== 'no-keyword')); }
    }
  }
  const only = /you can only select an? \*\*([^*]+)\*\* unit if it is an? \*\*([^*]+)\*\* unit/i.exec(prepBold(target));
  if(only){
    n.unless = { all:tokens(V, only[1]), none:only[2].split(/\s*\/\s*/).flatMap(x => tokens(V, x)) };
    reasons.push({ rule:'only-select-if', match:plain(only[0]) });
  }
  if(/\battached\b/i.test(plain(s.when + ' ' + s.target))){ n.attached = true; reasons.push({ rule:'attached', match:(/[^.]*\battached\b[^.]*/i.exec(plain(s.when + ' ' + s.target)) || [''])[0].trim().slice(0, 80) }); }
  return { how:'explicit', needs:n, reasons };
}
// the sentences after the first unit's that open with a friendly unit phrase of keywords ("X units from your army …"), as needs
function ruleSubjects(V, text, first){
  const out = [], firstS = sentences(text).findIndex(x => prepBold(x).includes(first.matched));
  sentences(text).forEach((sen, i) => {
    if(i <= firstS) return;
    const u = friendlyUnit(V, sen, { keyword:true });
    if(!u || u.at > 2 || !/^\s*'?\s*from your army\b/i.test(u.after)) return;
    const n = needsOf(V, u, []);
    if(!n.bad) out.push({ unit:u, n });
  });
  return out;
}
// a rule's words without its army-building lines: "When mustering your army, you can select a friendly ANATHEMA PSYKANA CHARACTER model to be
// your WARLORD" (Silent Sisterhood) says who may be the Warlord, not which units the rule is for (needs rule `mustering`)
const MUSTERING = /^(?:- )?[^\n.]*\bwhen mustering your army\b[^\n]*$/gim;
function ruleNeeds(V, r){
  const reasons = [];
  let words = rulesText(r.text).replace(MUSTERING, m => { reasons.push({ rule:'mustering', match:clip(plain(m), 80) }); return ''; }).replace(/^\n+/, '');
  // (and a line that only gives units the BATTLELINE keyword, when another line names who the rule is for: army building too)
  { const bl = /^(?:- )?friendly [^\n.]*?\bunits have (?:the )?\*\*BATTLELINE\*\*(?: keyword)?\.\s*$/gim, rest = words.replace(bl, '');
    if(rest !== words && friendlyUnit(V, rest, { keyword:true })){ for(const m of words.match(bl)) reasons.push({ rule:'mustering', match:clip(plain(m), 80) }); words = rest.replace(/^\n+/, ''); } }
  const unit = friendlyUnit(V, words, { keyword:true });
  if(unit){
    reasons.push({ rule:'first-unit', match:clip(plain(unit.matched), 80) });
    let n = needsOf(V, unit, reasons);
    if(n.bad) return { how:'none', reasons:[{ rule:'unparsed', match:n.bad }] };
    // every other sentence whose subject is a friendly unit phrase ("**SOUL FORGE** units from your army have a 5+ invulnerable
    // save."): the rule reaches those units too, so its needs are the "or" of them all (Soul Forge Boons: three sentences)
    const more = ruleSubjects(V, words, unit);
    if(more.length){
      const alts = [n].concat(more.map(x => x.n));
      // (one alternative per keyword of an "any": HERETIC ASTARTES VEHICLE, LORD DISCORDANT and VASHTORR THE ARKIFANE)
      const sets = []; for(const a of alts) for(const k of (a.any.length ? a.any : [null])){ const x = a.all.concat(k ? [k] : []); if(!sets.some(y => y.join('|') === x.join('|'))) sets.push(x); }
      const c = sets.length > 1 ? combineAlts(sets) : { all:sets[0], any:[], rules:[] };
      if(!c.bad && alts.every(a => !a.none.length && !a.rule)){
        n = { all:c.all, any:c.any, none:[] };
        reasons.push(...more.map(x => ({ rule:'more-subjects', match:clip(plain(x.unit.matched), 80) })), { rule:c.rules.join('+') || 'kw-all', match:sets.map(x => x.join(' ')).join(' | ') });
      }
    }
    if(/\battached\b/i.test(plain(r.text))) { n.attached = true; reasons.push({ rule:'attached', match:'attached' }); }
    return { how:'explicit', needs:n, reasons };
  }
  // "TYRANIDS units with this ability …" (Questing Tendrils): the rule names keywords, so they are its units
  { const u = friendlyUnit(V, words, { any:true, keyword:true });
    if(u && /^\s*(?:from your army\s*)?with this ability\b/i.test(u.after)){
      const n = needsOf(V, u, reasons);
      if(!n.bad){ reasons.push({ rule:'kw-with-this-ability', match:clip(plain(u.matched + ' with this ability'), 80) }); return { how:'explicit', needs:n, reasons }; } } }
  const m = /\b(?:a model|models|units?) (?:from your army )?with this ability\b/i.exec(plain(r.text));
  if(m) return { how:'explicit', needs:{ rule:[r.name] }, reasons:[{ rule:'with-this-ability', match:m[0] }] };
  return { how:'none', reasons:[] };
}
// needs in one form for comparing: a one-keyword "any" is "all"; empty lists dropped; sorted
function canonNeeds(n, every){
  if(!n) return {};
  const o = {};
  const all = [...(n.all || [])].filter(k => !(every && every.has(norm(k).toLowerCase()))), any = [...(n.any || [])];
  if(any.length === 1) all.push(any.shift());
  if(all.length) o.all = [...new Set(all)].sort();
  if(any.length) o.any = [...new Set(any)].sort();
  if(n.none && n.none.length) o.none = [...new Set(n.none)].sort();
  if(n.unless){ const u = canonNeeds(n.unless); if(Object.keys(u).length) o.unless = u; }
  if(n.rule && n.rule.length) o.rule = [...n.rule].map(norm).sort();
  if(n.attached) o.attached = true;
  return o;
}
const tidyNeeds = n => { const o = {}; for(const k of ['all', 'any', 'none', 'unless', 'rule', 'attached']) if(n && n[k] !== undefined && !(Array.isArray(n[k]) && !n[k].length)) o[k] = n[k]; return o; };

// =============================================================================================
// RULE TABLE 3: ability tags (the words shown beside the name: Aura, Enhancement, Once per battle…)
// =============================================================================================
const TAG_RULES = [
  { id:'tag-enhancement', why:'the ability is named as an enhancement of the list\'s detachments: "Enhancement" ("Upgrade" when that entry is an upgrade)' },
  // Aura is GW's tag, never the wording: Core Rules 22.01, aura abilities "are tagged with the word 'Aura'". GW's tag is part of
  // the printed name ("Final Howl (Aura)"); otherwise it is the "(Aura)" New Recruit prints after the name, which data.js keeps as
  // the tag and verify/nr.js checks against the PDF, so it is a part the text cannot give (like Psychic)
  { id:'tag-aura-name', name:/\(Aura\)/i, give:'Aura', why:'the ability\'s name as GW prints it says "(Aura)" (Core Rules 22.01: aura abilities are tagged with the word "Aura"); never derived from wording such as "within 6" of this model". An "(Aura)" New Recruit prints after the name is GW\'s tag the text cannot give: kept as stored, checked by verify/nr.js' },
  { id:'tag-bondsman', re:/^while a model is affected by this ability\b/i, give:'Bondsman',
    why:'"While a model is affected by this ability": the wording of a Bondsman ability (the Bondsman army rule: "affected by that Bondsman ability")' },
  { id:'tag-capacity', re:/\btransport capacity of \d+/i, give:'Capacity', why:'"has a transport capacity of N": the Transport ability' },
  { id:'tag-once', re:/^(?:[^.]*? (?:model|unit) only(?: \([^)]*\))?\. )?[^.]*?\(?\b(once per (?:battle round|battle|turn|phase)(?:, per (?:army|unit))?)\b/i, once:true,
    why:'"Once per …" in the opening sentence (after a "X model only." prefix): that limit (the app\'s onceTag reads the same words from the text, so the row shows it either way)' },
];
// a stored tag in parts: "Once per turn, twice per battle, per unit" is one part; "Aura, Psychic" two
function tagParts(tag){
  const out = [];
  let t = String(tag || '');
  // (a "Once per …" part anywhere: "Aura · Once per turn")
  for(const seg of t.split(' · ')){
    const once = /^(?:once|twice) per [a-z ]+(?:, (?:once|twice) per [a-z ]+)?(?:, per (?:army|unit))?/i.exec(seg);
    if(once){ out.push(once[0]); t = t.replace(once[0], '').replace(/^\s*(?:,| · )\s*|\s*(?:,| · )\s*$/g, ''); }
  }
  for(const p of t.split(/\s*(?:,| · )\s*/)) if(p) out.push(p);
  return out;
}
const DERIVABLE_TAG = (p, ab) => /^(Enhancement|Upgrade|Bondsman|Capacity)$/.test(p) || /^(once|twice) per /i.test(p) || (p === 'Aura' && !!ab && /\(Aura\)/i.test(ab.name));
function abilityTag(ab, ctx){
  const reasons = [], parts = [];
  const en = (ctx.enh || []).find(e => e.name === ab.name);
  // (an Upgrade: its row's mark, or GW's Faction Pack heading "<NAME> UPGRADE", BUILD_INDEX.upgrades, as builder.js reads it: Synaptoprescience)
  const up = en && (!!en.upgrade || !!(ctx.upg || {})[en.name]);
  if(en){ parts.push(up ? 'Upgrade' : 'Enhancement'); reasons.push({ rule:'tag-enhancement', match:(up ? 'upgrade ' : 'enhancement ') + en.name }); }
  const t = plain(ab.text);
  for(const r of TAG_RULES.slice(1)){
    const m = r.name ? r.name.exec(ab.name) : r.re.exec(r.once ? (sentences(t)[0] || '') + ' ' + ((/^[^.]+ (?:model|unit) only(?: \([^)]*\))?\.(?: |$)/i.test(sentences(t)[0] || '') && sentences(t)[1]) || '') : t);
    if(m && parts.includes(r.give)) continue;
    if(!m) continue;
    if(r.once){ const o = m[1]; parts.push(o[0].toUpperCase() + o.slice(1)); }
    else parts.push(r.give);
    reasons.push({ rule:r.id, match:clip(m[0], 90) });
  }
  return { parts, reasons };
}

// =============================================================================================
// RULE TABLE 4 (coverage only, not compared as labels): aura reach and the Damage tab's bonuses
// =============================================================================================
const REACH_RE = /\bwithin (\d+)" of (?:this|the bearer)\b/i;
// each: the words in the ability's text (matched on plain text) → the bonus; and how a footnote's note says it
const BONUS_RULES = [
  { id:'hit+1',      re:/\+1 to (?:the )?hit rolls?|add 1 to the hit roll/i,                                note:/\+1 to hit/i },
  { id:'wound+1',    re:/\+1 to (?:the )?wound rolls?|add 1 to the wound roll/i,                            note:/\+1 to wound/i },
  { id:'rr-hit-1',   re:/re-roll (?:a )?hit rolls? of 1/i,                                                  note:/re-roll[^.;]*?\bhit rolls? of 1|re-roll hit and wound rolls of 1/i },
  { id:'rr-wound-1', re:/re-roll (?:a )?wound rolls? of 1/i,                                                note:/re-roll[^.;]*?\bwound rolls? of 1/i },
  { id:'rr-hit',     re:/re-roll (?:a |the |one )?hit rolls?\b(?! of 1)/i,                                  note:/re-roll[^.;]*?\bhit rolls?\b(?! of 1)(?! and wound rolls of 1)/i },
  { id:'rr-wound',   re:/re-roll[^.;]*?\bwound rolls?\b(?! of 1)/i,                                          note:/re-roll[^.;]*?\bwound rolls?\b(?! of 1)/i },
  { id:'lethal',     re:/\[LETHAL HITS\]/i,                                                                  note:/LETHAL HITS/i },
  { id:'sustained',  re:/\[SUSTAINED HITS [^\]]+\]/i,                                                        note:/SUSTAINED HITS/i },
  { id:'devwounds',  re:/\[DEVASTATING WOUNDS\]/i,                                                           note:/DEVASTATING WOUNDS/i },
  { id:'ignores-cover', re:/\[?IGNORES COVER\]?/i,                                                           note:/IGNORES COVER/i },
  { id:'lance',      re:/\[LANCE\]/i,                                                                        note:/LANCE/i },
  { id:'ap+1',       re:/\+\d+ AP\b|improve the armour penetration characteristic/i,                         note:/\+\d+ AP|improve AP|AP improved/i },
  { id:'a+',         re:/\+\d+ A\b|add (?:\d+|D3) to the attacks(?: and [a-z]+)*(?:,? [a-z]+)* characteristics?|improve the attacks characteristic/i, note:/\+(?:\d+|D3) A\b|"A":"\+|attacks? \+\d/i },
  { id:'s+',         re:/\+\d+ S\b|add (?:\d+|D3) to the (?:attacks,? )?(?:and )?strength(?: and [a-z]+)* characteristics?|add \d+ to the strength/i, note:/\+(?:\d+|D3) S\b|"S":"\+/i },
  { id:'d+',         re:/\+\d+ D\b|improve the damage characteristic of that attack by|add \d+ to the (?:[a-z]+,? )*(?:and )?damage characteristics?/i, note:/\+\d+ D\b|"D":"\+/i },
  { id:'hit-1',      re:/this model makes an attack, subtract 1 from the hit roll/i,                        note:/-1 to hit/i },
];
// what protects the unit: the ability's text vs its "When targeted" lines (its defence boxes, BOXES d: each defence said as below; words not
// counted, dnc: "not counted")
const DF_SAID = { fnp:'Feel No Pain', fnpMortal:'Feel No Pain', fnpPsychic:'Feel No Pain', fnpPsyMortal:'Feel No Pain', inv:'invulnerable save', invRanged:'invulnerable save',
  dmgMinus:'-1 Damage', dmg0:'Damage to 0', apWorse:'-1 AP', hitMinus:'-1 to hit', woundMinus:'-1 to wound' };
function defSaid(D, ab){ const o = (D.boxes || {})['a|' + ckHash(ab.name + '\n' + ab.text)] || {};
  return (o.d || []).flatMap(b => b.pick ? b.pick.flatMap(p => p.df) : b.df).map(([id]) => DF_SAID[id] || id).concat((o.dnc || []).length ? ['not counted'] : []).join(', '); }
// the same for a rule's boxes of one of its options (a row the rule gives: Psychic Null (Aura), Daughters of the Abyss)
function defSaidOpt(D, r, opt, abText){ const o = (D.boxes || {})['r|' + ckHash(r.name + '\n' + r.text + (r.table ? '\n' + r.table.map(t => t.join(': ')).join('\n') : ''))] || {};
  // (by what the row is: a core ability the rule gives, its words not the rule's: the rule's boxes of no option; else those of the option of
  // its name, "(Aura)", case and apostrophes aside)
  const isCore = !String(r.text + (r.table ? '\n' + r.table.map(t => t.join(': ')).join('\n') : '')).replace(/[’‘]/g, "'").includes(String(abText).replace(/[’‘]/g, "'"));
  const optN = n => String(n || '').replace(/\s*\(Aura\)$/, '').replace(/[’‘]/g, "'").toLowerCase();
  const mine = x => isCore ? !x.opt : optN(x.opt) === optN(opt);
  return (o.d || []).filter(mine).flatMap(b => b.pick ? b.pick.flatMap(p => p.df) : b.df).map(([id]) => DF_SAID[id] || id).concat((o.dnc || []).filter(mine).length ? ['not counted'] : []).join(', '); }
const DEF_RULES = [
  { id:'fnp',        re:/feel no pain (\d)\+|feel no pain\*?\*? (\d)\+/i,                                   note:/feel no pain|FNP/i },
  { id:'invuln',     re:/(\d)\+ (?:invulnerable save|insv)/i,                                                note:/invulnerable save|InSv/i },
  { id:'dmg-1',      re:/subtract 1 from the damage characteristic/i,                                        note:/-1 D\b|-1 Damage/i },
  { id:'dmg-0',      re:/change the damage characteristic of that attack to 0/i,                             note:/Damage[^.]* to 0/i },
  { id:'ap-worse',   re:/-1 AP\b|worsen the armour penetration/i,                                            note:/-1 AP|worsen the AP/i },
  { id:'hit-1',      re:/\b(?:an attack targets|attacks that target) (?:this|the bearer|that unit|it)\b[^.]*?(?:subtract 1 from the hit roll|-1 to hit rolls)/i, note:/-1 to hit/i },
  { id:'wound-1',    re:/\b(?:an attack targets|attacks that target) (?:this|the bearer|that unit|it)\b[^.]*?(?:subtract 1 from the wound roll|-1 to wound rolls)/i, note:/-1 to wound/i },
];

// =============================================================================================
// the items: every label in data.js this file derives
// =============================================================================================
function commentsNear(src, name){
  const out = [];
  const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, '\\\\?\'');
  const re = new RegExp('name:\\s*\'' + esc + '\'');
  const lines = src.split('\n');
  const i = lines.findIndex(l => re.test(l));
  if(i < 0) return out;
  const inl = /\/\/(.*)$/.exec(lines[i].replace(/'(?:[^'\\]|\\.)*'/g, '\'\''));
  if(inl) out.push(inl[1].trim());
  const above = [];
  for(let j = i - 1; j >= 0 && /^\s*\/\//.test(lines[j]); j--) above.unshift(lines[j].replace(/^\s*\/\/\s?/, ''));
  if(above.length) out.unshift(above.join(' '));
  return out;
}

// a rule's options laid out as plain headings: a line of its own that is only a name ("Swarming Instincts", "Hyper-aggression": a capital,
// up to five words, no bold, no punctuation but a hyphen or an apostrophe, not in capitals), then its sentence (lower case, ending "."),
// at least two of them, the first under the line that leads them (ending ":", "select one of the following Hyper-adaptations …:")
// (Hyper-adaptations; verify/effects-extract.js reads the same headings as the options of its boxes)
const PLAIN_HOW = 'heading line "Name" and its line';
const PLAIN_HEAD = /^([A-Z][A-Za-z’'-]*(?: [A-Za-z’'-]+){0,4})$/;
function plainHeads(text){
  const ls = rulesText(text).split('\n').map(l => l.trim()).filter(Boolean), out = [];
  ls.forEach((l, i) => { const m = PLAIN_HEAD.exec(l), nx = ls[i + 1];
    if(m && !/^[A-Z ’'-]+$/.test(l) && nx && !PLAIN_HEAD.test(nx) && /[a-z]/.test(nx) && /\.$/.test(nx)) out.push({ name:m[1], text:nx, at:i }); });
  if(out.length < 2 || !(out[0].at > 0 && /:$/.test(ls[out[0].at - 1]))) return [];
  return out.map(({ name, text }) => ({ name, text })); }
// the options inside a rule or ability: its table's rows, "**Name:** effect" lines, a bullet "**Name**" and the line under it
// (t: the text without its italic notes, rulesText)
function optionsOf(t, table){
  const opts = [];
  for(const row of table || []) opts.push({ name:String(row[0]).split(' · ')[0].replace(/ \((?:Aura|Psychic)\)$/, ''), text:row[1], how:'table row', row:row[0] });
  const lines = t.split('\n');
  lines.forEach((l, i) => {
    let m = /^(?:- )?\*\*([^*]{3,60}?)(?::\*\*|\*\*:)\s*(.+)$/.exec(l);
    if(m && !isUpperWord(m[1].replace(/[^A-Za-z]/g, '') || 'a')) { opts.push({ name:m[1].trim(), text:m[2], how:'"**Name:** effect"' }); return; }
    m = /^- \*\*([^*]{3,60})\*\*\s*$/.exec(l);
    if(m && lines[i + 1] && !/^\s*- /.test(lines[i + 1]) && !/^\s*\*\*[^*]+\*\*\s*$/.test(lines[i + 1])) opts.push({ name:m[1].replace(/\s*\[[^\]]*\]$/, '').trim(), text:lines[i + 1], how:'bullet "**Name**" and its line' });
  });
  // a rule with no table whose options are headings of their own, each followed by its text: a bold line ("**Furor Tactics**",
  // Wahapedia's sub-heading: Mission Tactics) or, when it has none, a line in capitals ("ASSAULT DOCTRINE": Combat Doctrines)
  if(!opts.length && !(table || []).length){
    const heads = (re, how) => { const out = [];
      lines.forEach((l, i) => { const m = re.exec(l.trim()), nx = lines[i + 1];
        if(m && nx && !re.test(nx.trim()) && !/^\s*- /.test(nx) && /[a-z]/.test(nx)) out.push({ name:m[1].trim(), text:nx, how }); });
      return out; };
    const bold = heads(/^\*\*([^*]{3,60})\*\*$/, 'heading "**Name**" and its line');
    const caps = bold.length ? [] : heads(/^([A-Z][A-Z’'-]+(?: [A-Z’'-]+)+)$/, 'heading in capitals and its line');
    opts.push(...(bold.length ? bold : caps.length ? caps : plainHeads(t).map(h => ({ name:h.name, text:h.text, how:PLAIN_HOW }))));
  }
  // army-building limits ("**Incursion:** Up to 500 pts") are not options, and nor is a worked example ("**Example:** …", Martial Ka'tah)
  // or a designer's note ("**Designer’s Note:** When using fast dice rolling, …", Fates in Flux)
  for(let i = opts.length - 1; i >= 0; i--) if(/^up to \d+ ?pts\b/i.test(plain(opts[i].text)) || /^examples?$/i.test(opts[i].name) || /^designer['’]s note$/i.test(opts[i].name)) opts.splice(i, 1);
  return opts;
}

// ---- the checklist table (data.js CHECKLIST) ----
// a rule's or ability's own text without its options (each option has its own entry)
const withoutOptions = (text, table) => { const t = rulesText(text);
  // an option that ends in a list ("select one of the following to apply …:", Unnatural Fortitude) takes the "- " lines under it
  const cut = (s2, o) => { const i = s2.indexOf(o.text); if(i < 0) return s2; let j = i + o.text.length;
    if(/:\s*$/.test(o.text)){ const m = /^(?:\n- (?!\*\*[^*\n]+?:?\*\*:?)[^\n]*)+/.exec(s2.slice(j)); if(m) j += m[0].length; }
    return s2.slice(0, i) + s2.slice(j); };
  return optionsOf(t, table).reduce(cut, t).replace(/^(?:- )?\*\*Examples?(?::\*\*|\*\*:).*$/gim, ''); };
const phStr = m => m ? PH.filter(p => m[p]).map(p => p + ':' + m[p]).join(',') : '';
// The checklist's scope, a fixed rule (s: listed): a rule, ability or option whose own words (without its options' words, durations
// and italic notes) have, in one sentence with no unit activation in it, a fixed moment of the game sequence: the start or end of a
// battle round, turn or phase ("At the start of the battle round", "At the end of your Command phase", "WHEN: Start of the Fight
// phase"), or a Command phase ("In your Command phase, you can …", "WHEN: Your Command phase"), or another phase with a choice
// ("In your Movement phase, you can select …"). Unit activation (remembered from that unit's datasheet): "selected to …", "each time /
// when this (or a) unit or model …", "this unit's move / attacks", "makes an attack / a charge / a move", "is targeted", "targets this",
// "destroys", "is destroyed", "the first time". An option without such a sentence is listed with its rule (what the rule puts in
// force: a Blessing of Khorne) unless its own WHEN line is a unit activation (a: Calistus, "WHEN: … selected to move"). Once-per-battle uses are listed too
// (the app's perBattle), and an item derive cannot place with a moment data.js stores (at: Icon of Khorne).
const SEQ = {
  moment:/\b(?:start|end) of (?:the |your |your opponent['’]s |each |every |any |that |a )?(?:first |next )?(?:battle round|turn|(?:command|movement|shooting|charge|fight) phase|phase)\b/i,
  command:/\b(?:your |your opponent['’]s |the |each |either player['’]s )command phase\b/i,
  choice:/\b(?:your |your opponent['’]s |the |each |either player['’]s )?(?:movement|shooting|charge|fight) phase,?[^.]*?\b(?:you can|select|choose)\b/i,
  activation:/\bselected to\b|\beach time (?:this|that|the|a|an|your) [^.,]*?\b(?:unit|model|bearer)\b|\bwhen (?:this|that|the|a|an|your) [^.,]*?\b(?:unit|model|bearer)\b[^.,]*?\b(?:is|are|makes?|ends?|has|have|was)\b|\b(?:this|that|the bearer['’]?s?) (?:unit|model)['’]s (?:move|attacks?)\b|\bmakes? an? (?:attack|charge|move)\b|\bis targeted\b|\btargets? (?:this|that|the bearer)\b|\bafter (?:this|that|the) (?:unit|model|bearer)\b[^.,]*?\bhas (?:shot|fought|moved|charged)\b|\bdestroys?\b|\bfirst time\b/i,
};
function seqTrigger(text){
  // paragraph by paragraph: in one that opens with a unit activation ("Each time … is selected to shoot or fight", Warpmeld
  // Sacrifice, Daemonic Patrons), a later moment is that activation's ("At the end of the phase, that unit suffers D3 mortal wounds")
  // unless it is a choice of its own ("At the start of the Command phase, you can spend", Blood Tithe); sentence by sentence, with durations ("until the
  // start of your next Command phase"), once-per-phase limits and a moment named only as a past reference ("a unit it was within
  // Engagement Range of at the start of the turn", Thrill Seekers) left out
  const PAST = /\b(?:was|were)\b[^.;:]*?\b(?:at the )?(?:start|end) of (?:the|that) (?:turn|phase|battle round)\b/gi;
  return plain(rulesText(text)).split(/\n+/).some(par => {
    const ss = sentences(par).map(x => NOT_TIMING.reduce((y, r) => y.replace(r.re, ' '), x).replace(PAST, ' '));
    const opensAct = ss.length && SEQ.activation.test(ss[0]);
    // (a sentence that opens with its moment, "At the start of your opponent's Shooting phase, select one enemy unit … : until the end of the
    // phase, each time a model in that enemy unit makes an attack, …" (Mischief and Confusion): the activation after it is its effect's)
    const opensMoment = x => /^\W*at the (?:start|end) of\b/i.test(x) && SEQ.moment.test(x) && x.search(SEQ.moment) < x.search(SEQ.activation);
    return ss.some(x => (SEQ.moment.test(x) || SEQ.command.test(x) || SEQ.choice.test(x)) && (!SEQ.activation.test(x) || opensMoment(x)) && (!opensAct || /\b(?:you can|select|choose)\b/i.test(x)));
  });
}
// a unit activation as the item's own trigger: its WHEN line; or a first sentence opening with "When" (Diabolic Power: "When this unit is
// selected to shoot or fight"), or with a "when / each time / after … selected to …" clause in it (Pulse Jet: "In your Movement phase,
// when this unit is selected to move"; Overwhelming Wrath: "Each time an enemy unit … is selected to Fall Back"). An effect's "Each
// time a model in this unit makes …" (a Blessing of Khorne) is not its trigger
function actOf(text){
  const p = plain(rulesText(text)), when = /^\W*WHEN:\W*(.*)$/im.exec(p), first = sentences(p)[0] || '';
  // (and an enemy's attack on it: "Each time a model makes an attack that targets this model", Beguiling Form, is triggered by the attacker)
  return when ? SEQ.activation.test(when[1]) : (/^\W*when\b/i.test(first) && SEQ.activation.test(first)) || /\b(?:when|whenever|each time|after)\b[^.]*?\bselected to\b/i.test(first)
    || /^each time (?:a|an enemy) model makes an attack that targets this (?:model|unit)\b/i.test(first);
}
// what a listed ability selects among ("select one of the abilities in the X section", "select up to <number> of the abilities in the
// X section", "select one X ability": the app's pickOptions)
// is in force for the duration its words give from where it is triggered (pk, coverOf), or x
function pickCover(text, e){
  const t = plain(rulesText(text));
  if(!/\bselect (?:one|up to \w+) of the abilities in the .+? section\b|\bselect one [^.,;]+? ability\b/i.test(t)) return null;
  // the first duration in its words (not the first in DURATIONS' order: "this turn" would win over a later-listed "until the start of your next Command phase")
  const d = DURATIONS.map(x => ({ id:x.id, i:t.search(x.re) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  return coverOf(d && d.id, e);
}
// the duration a rule's or ability's own words give its options (oc): coverOf on the first duration in its own words, from where it is
// triggered, when it has options; null when none is read
function optCover(text, own, table, e){
  if(!optionsOf(rulesText(text), table).length) return null;
  // the first "until …" duration in its own words (a bare "this turn", Cabal of Sorcerers' "not yet attempted a Ritual this turn", is not one)
  const t = plain(own), d = DURATIONS.map(x => ({ id:x.id, i:[...t.matchAll(new RegExp(x.re.source, 'gi'))].filter(m => /^until\b/i.test(m[0])).map(m => m.index)[0] }))
    .filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  if(!d) return null; const c = coverOf(d.id, e); return c.u ? c : null;
}
// a protection against mortal wounds (a Feel No Pain or a save "against … mortal wounds", Enraged Abjuration) is used whenever mortal
// wounds are suffered: every phase of both turns
const MORTAL_GUARD = /\b(?:feel no pain|invulnerable save|saving throws?|save)\b[^.]*\bmortal wounds\b/i;
const EVERY_PHASE = PH.map(p => p + ':either').join(',');
// … within a duration the same words give: the first "until …" duration, from where it is triggered (coverOf); none: every phase;
// one read that covers no phase: null (its use as table 1 reads it)
function mortalUse(text, e){
  const t = plain(rulesText(text)), d = DURATIONS.map(x => ({ id:x.id, i:[...t.matchAll(new RegExp(x.re.source, 'gi'))].filter(m => /^until\b/i.test(m[0])).map(m => m.index)[0] }))
    .filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  if(!d) return EVERY_PHASE;
  const c = coverOf(d.id, e); return c.u || null;
}
// the checklist reads where an effect is used without the stratagems (the checklist has none): no phase reached through Fire Overwatch,
// a core stratagem the text names, or "targeted with a Stratagem" (ckCtx)
const ckCtx = c => Object.assign({}, c, { core:[], noStrat:true });
// the end moments a text names as when something is checked or done ("This Deed is completed at the end of a turn"): ends
const endsOf = text => { const t = plain(rulesText(text)).replace(/\buntil the (?:start|end) of [^,.;]*/gi, ' '), out = new Set();
  for(const m of t.matchAll(/\bat the end of (a|your|your opponent['’]s|the) (turn|battle round)\b/gi)){
    const w = m[1].toLowerCase();
    if(m[2].toLowerCase() === 'battle round') out.add('End of the battle round');
    else if(w === 'a' || w === 'the') { out.add('End of your turn'); out.add('End of your opponent’s turn'); }
    else out.add(w === 'your' ? 'End of your turn' : 'End of your opponent’s turn'); }
  return [...out]; };
// t: where it is triggered (the phases the text names, less those only its opening moment gives), u: where its effect is used,
// at: the moment it opens with; none: no phase (before the battle, what a unit carries); x: not derivable
function ckEntry(d, text){
  if(d.how === 'none') return { x:1 };
  const tp = Object.assign({}, d.trigPh || {}); for(const p of d.atOnly || []) delete tp[p];
  // a phase named only in a sentence whose moment is the unit's own activation ("In your Shooting phase and the Fight phase, after this
  // model has finished making its attacks, …", Daemonic Poisons; "after this model has shot"): not a trigger, as a unit activation is not
  { const ss = sentences(plain(rulesText(text || ''))), ACT = /\bafter this (?:model|unit) has (?:finished making its attacks|shot|fought)\b/i, phs = x => [...x.matchAll(/\b(command|movement|shooting|charge|fight)(?=(?:,? (?:or |and )?(?:the |your )?(?:command|movement|shooting|charge|fight))* phases?\b)/gi)].map(m => m[1].toLowerCase());
    const named = ss.filter(x => ACT.test(x)).flatMap(phs), elsewhere = ss.filter(x => !ACT.test(x)).flatMap(phs);
    for(const p of new Set(named)) if(!elsewhere.includes(p)) delete tp[p]; }
  const e = {};
  if(d.at) e.at = d.at;
  // a phase named only as "your / the next X phase" is when the effect happens ("must make an ingress move in your next Movement
  // phase", Umbralefic Crystal), not the trigger, when the text has a trigger besides
  const pt = plain(text || ''), nexts = [...pt.matchAll(/\b(?:your|the) next (command|movement|shooting|charge|fight) phase\b/gi)].map(m => m[1].toLowerCase());
  const rest = pt.replace(/\b(?:your|the) next (?:command|movement|shooting|charge|fight) phase\b/gi, ' ');
  for(const p of new Set(nexts)) if(tp[p] && !new RegExp('\\b' + p + ' phase\\b', 'i').test(rest) && (d.at || Object.keys(tp).some(q => q !== p && !nexts.includes(q)))) delete tp[p];
  if(phStr(tp)) e.t = phStr(tp);
  // a sentence at the end of the battle round (Pledges to the Dark Prince's check): that moment too (ae)
  if(/(?:^|[.\n]\s*)at the end of the battle round\b/i.test(pt)) e.ae = 'End of the battle round';
  // triggered in named phases and lasting no longer ("In your Shooting phase, when … selected to shoot, that unit's attacks can
  // re-roll"): used only there, in the trigger's turn, not in every phase its words could be read for (no "until", "this turn", "next")
  let up = d.usedPh;
  if(phStr(tp) && !d.at && !/\buntil\b|\bthis turn\b|\bnext\b|\bfor the rest of\b/i.test(plain(text || '')))
    up = Object.fromEntries(Object.entries(up || {}).filter(([p]) => tp[p]).map(([p, o]) => [p, o === 'either' ? tp[p] : tp[p] === 'either' || tp[p] === o ? o : null]).filter(([, o]) => o));
  if(MORTAL_GUARD.test(pt)){ const mu = mortalUse(text, e); if(mu) up = Object.fromEntries(mu.split(',').map(x => x.split(':'))); }
  if(phStr(up)) e.u = phStr(up);
  return Object.keys(e).length ? e : { none:1 };
}
// what a triggered text puts in force from a rule defined elsewhere (f): a bold term of its text that is one of its faction's army
// or detachment rules, by name or by the faction's aliases ("**riled up**" is Waaagh!), and that the text makes a state of units:
// "is / are / be / become(s) **X**" in a clause with no "if", "while", "unless" or "when" before it (War Cry: "If you do, friendly
// ORKS units … are **riled up** until the end of the next turn"; not Krumpin' Time's "if this unit is **riled up**"). Its phases are
// those the duration in the same sentence covers from where the text is triggered (t, at), in the order of a turn and the next:
// "until the end of the phase" that phase; "of the turn" / "this turn" the rest of that turn; "of the next turn" the rest of that
// turn and the whole next one; "until the start of your next turn / Command phase" the rest of that turn, and the opponent's turn
// after one of yours; "until the start of your opponent's next turn / Command phase" the rest of that turn, and your turn after one of
// theirs (Fulgrim's Daemon Primarch of Slaanesh); "until the end of the battle" every phase; "of the battle round" or "until the start of the next battle round" every phase only from the start of the
// battle round. Any other duration, or none, or no trigger: x (When unclear), nothing guessed
const DURATIONS = [
  { id:'phase', re:/\buntil the end of the phase\b/i }, { id:'next', re:/\buntil the end of the next turn\b/i },
  { id:'turn', re:/\buntil the end of (?:the|this|that) turn\b|\bthis turn\b/i }, { id:'yournext', re:/\buntil the start of your next (?:turn|command phase)\b/i },
  { id:'oppnext', re:/\buntil the start of your opponent.s next (?:turn|command phase)\b/i },
  { id:'battle', re:/\buntil the end of the battle\b(?! round)|\buntil (?:it|they) enters? a different one\b|\buntil (?:it is |they are )?changed\b/i }, { id:'round', re:/\buntil the end of the battle round\b|\buntil the start of the next battle round\b/i },
];
function inForce(text, f, self, e){
  const out = [], seen = new Set(), t = rulesText(text);
  const rules = f.armyRules.concat(Object.values(f.detachments).flatMap(detRules));
  const named = term => { const lc = plain(term).toLowerCase(); const r = rules.find(x => norm(x.name).toLowerCase() === lc); if(r) return r.name;
    const al = (f.aliases || []).find(([re]) => re.test(plain(term))); return al && rules.some(x => x.name === al[1]) ? al[1] : null; };
  for(const sent of sentences(t)) for(const m of sent.matchAll(/\b(?:is|are|be|becomes?)\s+\*\*([^*]+)\*\*/gi)){
    const r = named(m[1]);
    if(!r || r === self || seen.has(r)) continue;
    const clause = sent.slice(0, m.index).split(/[,;:.]/).pop();
    if(/\b(?:if|while|unless|when)\b/i.test(clause)) continue;
    seen.add(r);
    const d = DURATIONS.find(x => x.re.test(plain(sent)));
    out.push(Object.assign({ n:plain(m[1]), r }, coverOf(d && d.id, e)));
  }
  return out;
}
// the phases a duration covers from the trigger (phase:your|opp|either), or x
function coverOf(dur, e){
  const T = ['your', 'opp'], seq = T.flatMap(w => PH.map(p => p + '|' + w)), cov = new Set();
  const trig = Object.entries(Object.fromEntries(String(e.t || '').split(',').filter(Boolean).map(x => x.split(':')))).flatMap(([p, w]) => (w === 'either' ? T : [w]).map(x => p + '|' + x));
  const startRound = /^start of the (?:first )?battle round$/i.test(e.at || ''), endOpp = /^end of your opponent.s turn$/i.test(e.at || '');
  if(startRound) trig.push('command|your', 'command|opp');
  // "until the end of the phase" from the start of the battle round names no phase in progress: not read
  if(!dur || (!trig.length && !endOpp) || (dur === 'round' && !startRound) || ((dur === 'phase' || dur === 'yournext' || dur === 'oppnext') && startRound)) return { x:1 };
  const from = s => { const [p, w] = s.split('|'), i = PH.indexOf(p); return PH.slice(i).map(x => x + '|' + w); };
  const all = w => PH.map(x => x + '|' + w), other = w => w === 'your' ? 'opp' : 'your';
  for(const s of trig){ const w = s.split('|')[1];
    const add = dur === 'phase' ? [s] : dur === 'turn' ? from(s) : dur === 'next' ? from(s).concat(all(other(w))) : dur === 'yournext' ? from(s).concat(w === 'your' ? all('opp') : []) : dur === 'oppnext' ? from(s).concat(w === 'opp' ? all('your') : []) : seq;
    add.forEach(x => cov.add(x)); }
  // at the end of your opponent's turn: the next turn is yours; to the end of the battle is every phase after it, in both turns
  if(endOpp){ if(dur === 'next' || dur === 'oppnext') all('your').forEach(x => cov.add(x)); else if(dur === 'battle') seq.forEach(x => cov.add(x)); else if(dur !== 'yournext') return { x:1 }; }
  if(!cov.size) return { x:1 };
  const m = {}; for(const x of cov){ const [p, w] = x.split('|'); m[p] = m[p] && m[p] !== w ? 'either' : w; }
  return { u:phStr(m) };
}
// an ability's key: a hash of its name and text (the app's ckHash, the same for an imported list's copy of the unit)
const ckHash = s => { let h = 0x811c9dc5; for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const abilityCk = ab => 'a|' + ckHash(ab.name + '\n' + ab.text);
const CK_START = '// ---- CHECKLIST: written by verify/derive.js --write from the rules text (do not edit) ----';
const CK_END = '// ---- end of CHECKLIST ----';
function ckBlock(T){
  return CK_START + '\n' +
    '// The Phase checklist: per army or detachment rule (r|faction|name) and ability (a|hash of its name and text), as the rule\n' +
    '// tables of verify/derive.js give it: s listed (a fixed moment of the sequence, seqTrigger), t where it is triggered, u where its effect is used (phase:your|opp|either), at the moment it\n' +
    '// opens with, none no phase, x not derivable; o its options (n name, row its table row; t and at only when the option names its own; a its own WHEN line a unit activation),\n' +
    '// g the abilities it gives to units by keyword (to: the keywords, opt: the option that gives it, while: the condition); f what it puts\n' +
    '// in force from a rule (inForce); ae a sentence at the end of the battle round; a its own trigger a unit activation (actOf); pk where\n' +
    '// the ability it selects is in force (pickCover); oc where its options are in force (optCover); an option\'s ends the end moments it\n' +
    '// names (endsOf)\n' +
    'const CHECKLIST = {\n' + Object.keys(T).map(k => '  ' + JSON.stringify(k) + ':' + JSON.stringify(T[k])).join(',\n') + '\n};\n' + CK_END;
}

// the abilities on the datasheets (a list's unit or a DATASHEETS row): a rule that gives units an ability their cards show has no label of
// its own (Higher Imperatives' Protean Purpose, Silent Sisterhood's Creeping Dread: label-granted-ability)
let CARD_ABILITIES = null;
function derive(D){
  CORE_RULES = D.rules || CORE_RULES;
  const V = vocab(D);
  CARD_ABILITIES = new Set([].concat(...Object.values(D.datasheets || {}).map(u => u.abilities || []), ...(D.armies || []).flatMap(a => a.units || []).map(u => u.abilities || [])).map(a => norm(a.name || '').toLowerCase()));
  const UNREAD = (readJSON(UNREAD_FILE, {}).items) || {};
  // the comments next to an item: data.js in the old form (each unit in full, as the lists were written), where each comment
  // is on every unit it is about (verify/tables.js)
  const src = require('./tables').oldForm(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'));
  const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  // the app's own matches(), so "selects the same units" means what the app does
  // (with its hasRule, for needs that name a rule: the unit's Rules line, as app.html's hasRule reads it, names alike in case and apostrophe)
  const ruleN = r => String(r || '').toLowerCase().replace(/[’‘]/g, "'");
  const matches = new Function('hasKw', 'hasRule', appFunctions(html).matches + '\nreturn matches;')((u, k) => u.kw.some(x => norm(x).toLowerCase() === norm(k).toLowerCase()), (u, r) => (u.rules || []).some(x => ruleN(x) === ruleN(r)));
  const ctx = { core:D.coreStratagems };
  const items = [];
  const add = it => items.push(it);
  // the checklist table (data.js CHECKLIST, the Phase checklist): per rule and ability, where it is triggered and where its
  // effect is used, and the same for each of its options; the same words on several units must give the same entry
  const CK = {}, CKO = {};
  const ckPut = (k, v) => { if(!CK[k]) CK[k] = v; else if(JSON.stringify(CK[k]) !== JSON.stringify(v)) CK[k] = { x:1 }; };
  const sinkOf = k => CKO[k] || (CKO[k] = { opts:[], grants:[] });
  Object.defineProperty(items, 'checklist', { enumerable:false, get:() => Object.fromEntries(Object.keys(CK).sort().map(k => {
    const e = Object.assign({}, CK[k]), o = CKO[k];
    if(o && o.opts.length) e.o = o.opts;
    if(o && o.grants.length) e.g = o.grants;
    return [k, e];
  })) });
  const unitsOf = fk => D.armies.filter(a => !fk || a.faction === fk).flatMap(a => a.units.map(u => ({ a, u })));
  // a keyword every unit of the faction's lists has ("ORKS" in an Orks list) selects nothing in the app's matches(): needs may
  // name it or leave it out (data.js does both: Kustom Dakka has Faction: Orks, Dread Power not), so it is not compared
  // (a faction no list of the owner's has: every datasheet of its catalogue, as verify/evidence.js reads it)
  const everyKw = fk => { if(!fk) return null; let us = unitsOf(fk).map(x => x.u);
    if(!us.length) us = Object.values(D.datasheets || {}).filter(s => s.faction === fk && (s.kw || []).length); if(!us.length) return null;
    return new Set(us[0].kw.map(k => norm(k).toLowerCase()).filter(k => us.every(u => u.kw.some(x => norm(x).toLowerCase() === k)))); };
  const selDiff = (fk, n1, n2) => unitsOf(fk).filter(({ u }) => matches(n1 && Object.keys(n1).length ? n1 : null, u) !== matches(n2 && Object.keys(n2).length ? n2 : null, u)).map(({ a, u }) => a.id + '/' + u.name);

  const timingItem = (kind, where, x, text, extra, tctx) => {
    const d = timing(text, Object.assign({}, tctx || ctx, { label:true })), sm = storedMap(x), sAt = x.at;
    const stored = Object.assign(x.at ? { at:x.at } : {}, (x.phases || x.ph) ? { ph:x.phases || x.ph, turn:x.turn } : {}, x.turns ? { turns:x.turns } : {});
    let status;
    if(d.how === 'none') status = 'not-derivable';
    else status = mapKey(sm, sAt) === mapKey(d.ph, d.at) ? 'identical' : 'different';
    // not read by the program: a reading that is not the signed-off label, recorded in verify/derive-unread.json; the row has no label
    const ur = UNREAD[kind + ' | ' + where], noLabel = !Object.keys(sm).length && !sAt;
    if(status === 'different' && noLabel && ur && ur.of === sha(text).slice(0, 8)) status = 'unread';
    add(Object.assign({ kind, where, stored, derived:d.how === 'none' ? null : asLabel(d.ph, d.at), trigger:d.trigger, used:d.used, how:d.how, status, reasons:d.reasons, text }, ur ? { unread:ur } : {}, extra));
  };

  // stratagems: core and every detachment's
  const strats = [].concat(D.coreStratagems.map(s => ({ s, where:'Core · ' + s.name, fk:null })),
    ...Object.entries(D.factions).flatMap(([fk, f]) => Object.entries(f.detachments).flatMap(([dk, d]) => (d.stratagems || []).map(s => ({ s, where:f.name + ' · ' + d.name + ' · ' + s.name, fk })))));
  for(const { s, where, fk } of strats){
    const when1 = s.when.split(/[.:]/)[0];
    const ex = explicitTiming(when1, { keepDurations:true });
    const sm = storedMap(s);
    const comments = commentsNear(src, s.name);
    add({ kind:'strat-timing', where, stored:Object.assign({ ph:s.phases, turn:s.turn }, s.turns ? { turns:s.turns } : {}), derived:ex ? asLabel(ex.ph) : null, how:ex ? 'explicit' : 'none',
      status:!ex ? 'not-derivable' : mapKey(sm) === mapKey(ex.ph) ? 'identical' : 'different', reasons:ex ? ex.reasons : [], text:'WHEN: ' + s.when, comments });
    const dn = stratNeeds(V, s);
    const st = canonNeeds(s.needs, everyKw(fk)), dv = dn.needs ? canonNeeds(dn.needs, everyKw(fk)) : null;
    const status = !dv ? 'not-derivable' : JSON.stringify(st) === JSON.stringify(dv) ? 'identical' : 'different';
    add({ kind:'strat-needs', where, stored:s.needs || null, derived:dn.needs ? tidyNeeds(dn.needs) : null, how:dn.how, status, reasons:dn.reasons,
      text:'TARGET: ' + s.target + '\nWHEN: ' + s.when, comments, selects:status === 'different' ? selDiff(fk, s.needs, tidyNeeds(dn.needs)) : undefined });
  }
  // army rules and detachment rules
  for(const [fk, f] of Object.entries(D.factions)){
    const rules = f.armyRules.map(r => ({ r, where:f.name + ' army rule · ' + r.name, det:false }))
      .concat(Object.values(f.detachments).flatMap(d => detRules(d).map(r => ({ r, where:f.name + ' · ' + d.name + ' rule · ' + r.name, det:true }))));
    for(const { r, where, det } of rules){
      const comments = commentsNear(src, r.name);
      timingItem('rule-timing', where, r, r.text, { comments }, { core:D.coreStratagems, rule:true, table:r.table, option:n => (D.ruleOptions || []).find(o => o.rule.startsWith(f.name + ' ') && norm(o.option).toLowerCase() === norm(n).toLowerCase()) || null });
      { const own = withoutOptions(r.text, r.table), ce = ckEntry(timing(own, ckCtx({ core:D.coreStratagems, rule:true })), own), fo = inForce(own, f, r.name, ce); if(fo.length) ce.f = fo; if(seqTrigger(own)) ce.s = 1; { const oc = optCover(r.text, own, r.table, ce.x && r.at ? { at:r.at } : ce); if(oc) ce.oc = oc; } ckPut('r|' + fk + '|' + r.name, ce); }
      if(det || r.needs){
        const dn = ruleNeeds(V, r);
        const st = canonNeeds(r.needs, everyKw(fk)), dv = dn.needs ? canonNeeds(dn.needs, everyKw(fk)) : null;
        const status = !dv ? 'not-derivable' : JSON.stringify(st) === JSON.stringify(dv) ? 'identical' : 'different';
        add({ kind:'rule-needs', where, stored:r.needs || null, derived:dn.needs ? tidyNeeds(dn.needs) : null, how:dn.how, status, reasons:dn.reasons, text:r.text, comments,
          selects:status === 'different' ? selDiff(fk, r.needs, tidyNeeds(dn.needs)) : undefined });
      }
      if(r.tag) tagItem('rule-tag', where, r, {}, comments);
    }
  }
  function tagItem(kind, where, ab, tctx, comments, dedupe){
    const d = abilityTag(ab, tctx);
    const sp = tagParts(ab.tag), sder = sp.filter(p => DERIVABLE_TAG(p, ab)), skept = sp.filter(p => !DERIVABLE_TAG(p, ab));
    if(!sp.length && !d.parts.length) return;
    const same = JSON.stringify([...sder].map(x => x.toLowerCase()).sort()) === JSON.stringify([...d.parts].map(x => x.toLowerCase()).sort());
    const status = !d.parts.length ? 'not-derivable' : same ? 'identical' : 'different';
    add({ kind, where, stored:ab.tag || null, derived:d.parts.length ? d.parts.join(', ') : null, how:d.parts.length ? 'explicit' : 'none', status, reasons:d.reasons,
      notDerivableParts:skept.length ? skept : undefined, text:ab.text, comments, dedupe });
  }
  // abilities on every unit of every list
  for(const a of D.armies){
    const f = D.factions[a.faction];
    const enh = a.detachments.flatMap(id => (f.detachments[id] || {}).enhancements || []);
    for(const u of a.units){
      const seen = {};
      // (two units of the same name in a list, the Big Mek Dakkarigs: told apart by their ids)
      const uName = u.name + (a.units.filter(x => x.name === u.name).length > 1 ? ' [' + u.id + ']' : '');
      for(const ab of u.abilities){
        let where = a.id + ' · ' + uName + ' · ' + (ab.who ? ab.who + ' · ' : '') + ab.name;
        seen[where] = (seen[where] || 0) + 1; if(seen[where] > 1) where += ' #' + seen[where];
        const comments = commentsNear(src, ab.name);
        const wNames = rows => [...new Set((rows || []).flatMap(w => [w.name, w.group]).filter(Boolean))];
        const actx = { core:D.coreStratagems, self:ab.name, option:n => (D.ruleOptions || []).find(o => o.rule.startsWith(f.name + ' ') && norm(o.option).toLowerCase() === norm(n).toLowerCase()) || null, abilities:u.abilities, armyAbility:n => ((a.units.flatMap(x => x.abilities)).find(x => norm(x.name).toLowerCase() === norm(n).toLowerCase()) || {}).text || null, weapons:{ ranged:wNames(u.ranged), melee:wNames(u.melee) }, named:n => {
          const o = u.abilities.find(x => x !== ab && norm(x.name).toLowerCase() === norm(n).toLowerCase());
          if(o) return o.text;
          const r = f.armyRules.concat(a.detachments.flatMap(id => detRules(f.detachments[id]))).find(x => norm(x.name).toLowerCase() === norm(n).toLowerCase());
          return r ? r.text : null;
        } };
        // (a row a rule of the list gives, Psychic Null (Aura) from Daughters of the Abyss: its phases are the program's reading of that
        // rule's option, RULE_OPTIONS phases, as builder.js ruleAbilities writes them; its own words alone name no phase)
        const rg = ruleGivenRow(D, a, ab), ro = rg && (D.ruleOptions || []).find(o => o.option === ab.name && o.rule.endsWith(' rule · ' + String(ab.tag).split(' · ')[0]) && o.rule.startsWith(f.name + ' '));
        if(rg){ const stored = (ab.ph || []).length ? Object.assign({ ph:ab.ph, turn:ab.turn }, ab.turns ? { turns:ab.turns } : {}) : {}, dv = ro && ro.phases ? ro.phases : null;
          add({ kind:'ability-timing', where, stored, derived:dv, how:dv ? 'the rule\'s option (RULE_OPTIONS)' : 'none', status:!dv ? (Object.keys(stored).length ? 'different' : 'not-derivable') : JSON.stringify(stored) === JSON.stringify(dv) ? 'identical' : 'different', reasons:[], text:ab.text, comments, dedupe:ab.name + '\n' + ab.text }); }
        else timingItem('ability-timing', where, ab, ab.text, { comments, dedupe:ab.name + '\n' + ab.text }, actx);
        { const own = withoutOptions(ab.text, null), ce = ckEntry(timing(own, ckCtx(actx)), own), fo = inForce(own, f, ab.name, ce); if(fo.length) ce.f = fo; if(seqTrigger(own)) ce.s = 1; else if(actOf(own)) ce.a = 1; const pk = pickCover(own, ce); if(pk) ce.pk = pk; { const oc = optCover(ab.text, own, null, ce); if(oc) ce.oc = oc; } ckPut(abilityCk(ab), ce); }
        const tItem = items[items.length - 1]; Object.defineProperty(tItem, 'ab', { value:ab, enumerable:false });
        const before = items.length;
        tagItem('ability-tag', where, ab, { enh, upg:(D.buildIndex || {}).upgrades || {} }, comments, ab.name + '\n' + ab.text);
        if(items.length > before) Object.defineProperty(items[items.length - 1], 'ab', { value:ab, enumerable:false });
      }
      // (coverage of the footnotes and auras: retired with them, the footnotes are data.js BOXES)
      // (the "When targeted" lines: the ability's defence boxes, data.js BOXES d, made from its words by script (verify/defence.js); coverage of
      // the protections its words name by them)
      for(const ab of u.abilities){
        // (a row a rule of the list gives: its "When targeted" lines are that rule's boxes of the option of its name)
        const rg = builderRuleOfRow(D, a, ab);
        const text = plain(ab.text), said = rg ? defSaidOpt(D, rg, ab.name, ab.text) : defSaid(D, ab);
        if(!DEF_RULES.some(r => r.re.test(text)) && !said) continue;
        cover('ability-def', a.id + ' · ' + uName + ' · ' + ab.name, DEF_RULES, text, said + elsewhere(u, ab), said || null, ab.text, ab.name + '\n' + ab.text + '\n' + said);
      }
    }
  }
  // what the datasheet shows for an ability outside its footnotes: a value or keyword it grants (marked + on the weapon or
  // stat line, from BSData), a Feel No Pain on the unit's Rules line, the "given to other units" lines (guard)
  function elsewhere(u, ab){
    const out = [];
    for(const x of [...u.stats, ...(u.ranged || []), ...(u.melee || [])]) for(const [k, v] of Object.entries(x.from || {})) if([].concat(v).includes(ab.name))
      out.push(/^(A|S|D)$/.test(k) ? '"' + k + '":"+' : k === 'AP' ? '+1 AP' : k === 'InSv' ? 'invulnerable save' : k === 'W' ? 'Wounds' : '[' + k + ']');
    if(/feel no pain/i.test(ab.text)) for(const r of u.rules || []) if(/^feel no pain \d\+/i.test(r) && plain(ab.text).toLowerCase().includes(r.toLowerCase())) out.push('Feel No Pain (Rules line)');
    return out.length ? ' | elsewhere: ' + out.join(' | ') : '';
  }
  // ---- rule options and grants (coverage only): the rows of data.js's RULE_OPTIONS and GRANTS (verify/tables.js --write writes
  // them from ruleTables below, which reads them from the words), each against what the rule's footnotes and the unit sheets store ----
  const fresh = ruleTables(D);
  for(const [k, v] of Object.entries(fresh.sinks)) CKO[k] = v;   // the checklist's options and grants (ruleTables)
  const TB = { options:D.ruleOptions || [], grants:D.grants || [] };
  Object.defineProperty(items, 'tablesStale', { value:JSON.stringify(TB) !== JSON.stringify({ options:fresh.options, grants:fresh.grants }) });
  const whyOf = new Map(); fresh.options.forEach((o, i) => { const k = o.rule + '\n' + o.option; if(!whyOf.has(k)) whyOf.set(k, fresh.reasons[i]); });
  for(const s of ruleSources(D)) optionsAndGrants(s.where, s.stored, s.fk, s.self);
  function optionsAndGrants(where, stored, fk, self){
    for(const o of TB.options.filter(x => x.rule === where)){
      const phs = o.phases && o.phases.ph ? o.phases.ph : [];
      const mine = stored.filter(sx => sx.name && norm(sx.name).toLowerCase().startsWith(norm(o.option).toLowerCase()) || (sx.picks || []).some(n => norm(o.option).toLowerCase().startsWith(norm(n).toLowerCase()) || norm(n).toLowerCase().startsWith(norm(o.option).split(' ')[0].toLowerCase())));
      const storedPh = new Set(mine.flatMap(sx => sx.kind === 'melee' ? ['fight'] : sx.kind === 'ranged' ? ['shooting'] : sx.kind === 'all' ? ['shooting', 'fight'] : sx.kind === 'def' ? ['shooting', 'fight'] : []));
      const inDerived = [...storedPh].every(p => phs.includes(p));
      const status = !phs.length ? 'not-derivable' : !mine.length ? 'different' : inDerived ? 'identical' : 'different';
      add({ kind:'rule-option', coverage:true, where:where + ' · ' + o.option, stored:mine.length ? mine.map(sx => sx.what + (sx.picks && sx.picks.length ? ' picks ' + sx.picks.join('/') : '')).join('; ') : null,
        derived:phs.length ? o.phases : null, trigger:o.trigger, used:o.used,
        how:o.explicit ? 'explicit' : 'activity', status, noPerOption:!mine.length || undefined, optionFrom:o.found,
        reasons:whyOf.get(o.rule + '\n' + o.option) || [], text:o.text });
      grantItems(where, o.option, stored, fk, self);
    }
    grantItems(where, undefined, stored, fk, self);
  }
  // "BLOOD LEGIONS units from your army gain the Blessings of Khorne ability", "Friendly X units have the following ability:"
  function grantItems(where, option, stored, fk, self){
    for(const g of TB.grants.filter(x => x.rule === where && x.option === option)){
      const { grants:grantName, type, to, text:sent } = g, wh = g.while;
      const inParts = stored.find(sx => sx.grants && norm(sx.grants).toLowerCase() === norm(grantName).toLowerCase());
      const holds = u => (u.rules || []).concat(u.abilities.map(y => y.name), u.kw || []).some(r => norm(r).toLowerCase() === norm(grantName).toLowerCase() || norm(r).toLowerCase().startsWith(norm(grantName).toLowerCase() + ' '));
      // who should hold it: this unit (an ability's own grant) or the units it is for
      const forUnits = to === 'this unit / model' ? (self ? [self] : []) : to ? D.armies.filter(a => a.faction === fk).flatMap(a => a.units.filter(u => matches(to, u))) : [];
      const onSheets = forUnits.filter(holds).map(u => u.name);
      const storedG = inParts ? { grants:inParts.grants, to:inParts.needs || null, while:inParts.when || null } : onSheets.length ? 'on the datasheet' + (onSheets.length > 1 ? 's' : '') + ' (Rules line, abilities or keywords): ' + [...new Set(onSheets)].slice(0, 5).join(', ') + (new Set(onSheets).size > 5 ? '…' : '') + (onSheets.length < forUnits.length ? ' (' + onSheets.length + ' of ' + forUnits.length + ' units it is for)' : '') : null;
      const same = inParts ? JSON.stringify(canonNeeds(inParts.needs)) === JSON.stringify(canonNeeds(typeof to === 'object' ? to : null)) : !!onSheets.length;
      add({ kind:'rule-grant', coverage:true, where:where + (option !== undefined ? ' · ' + option : '') + ' → ' + grantName, derived:{ grants:grantName, type, to, while:wh }, stored:storedG,
        how:'explicit', status:same ? 'identical' : 'different', noPerOption:!storedG || undefined, reasons:[{ rule:'grant', match:clip(plain(sent), 120) }], text:sent });
    }
  }
  function cover(kind, where, table, text, said, stored, src, dedupe){
    const got = table.filter(b => b.re.test(text)), has = table.filter(b => b.note.test(said));
    if(!got.length && !has.length) return;
    const missing = got.filter(b => !has.includes(b)).map(b => b.id), extra = has.filter(b => !got.includes(b)).map(b => b.id);
    const shownElsewhere = /\| elsewhere: /.test(said) ? said.split('| elsewhere: ')[1] : undefined;
    add({ kind, coverage:true, where, stored, shownElsewhere, derived:got.map(b => b.id).join(', ') || null, how:got.length ? 'explicit' : 'none',
      status:!got.length ? 'not-derivable' : !missing.length && !extra.length ? 'identical' : 'different',
      reasons:got.map(b => ({ rule:b.id, match:(b.re.exec(text) || [''])[0] })), missing:missing.length ? missing : undefined, extra:extra.length ? extra : undefined, text:src, dedupe });
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// READINGS: a footnote (mods) the words give by a fixed rule. verify/tables.js --write writes a datasheet's or an enhancement's
// reading from these rules (readBy:'derive') where they give exactly the reading data.js had, and writes it again from the words
// when they change. Only the words are read (and the name the reading is from, which it names); none: not derivable.
// ---------------------------------------------------------------------------------------------
const READING_BONUS = '\\+\\d+ (?:A|S|D|AP)';
const READING_RULES = [
  // "While this model has 1-6 wounds remaining, [subtract 4 from this model's Objective Control characteristic and] each time this
  // model makes an attack, subtract 1 from the Hit roll."
  { id:'damaged-hit', re:/^While this model has 1-(\d+) wounds remaining, (?:subtract (\d+) from this model's Objective Control characteristic and )?each time this model makes an attack, subtract 1 from the Hit roll\.$/i,
    give:(m, name) => [{ kind:'all', when:'Damaged (1-' + m[1] + ' wounds left)', note:'-1 to hit rolls' + (m[2] ? ' (and -' + m[2] + ' OC)' : ''), from:name }],
    why:'a Damaged ability whose only effect is -1 to its attacks\' hit rolls (and a lower OC, said in brackets): one footnote for every attack' },
  // "While this model has 1-8 wounds remaining, subtract 4 from its Objective Control characteristic and you can only select one of the
  // C'tan Powers weapons in your Shooting phase, instead of two.": a lower OC (and the rest in GW's words) and no hit penalty
  { id:'damaged-oc', re:/^While this model has 1-(\d+) wounds remaining, subtract (\d+) from (?:its|this model's) Objective Control characteristic(?: and (?!each time this model makes an attack, subtract 1 from the Hit roll)([^.]+))?\.$/i,
    give:(m, name) => [{ kind:'all', when:'Damaged (1-' + m[1] + ' wounds left)', note:'-' + m[2] + ' OC' + (m[3] ? '; ' + m[3] : ''), from:name }],
    why:'a Damaged ability that lowers OC and has no hit penalty: its OC said as the others\' are, the rest of its effect in GW\'s words' },
  // the core ability Damaged X (its glossary text, with its name): "while damaged, that model's attacks have -1 to hit rolls"
  { id:'damaged-core', re:/^Damaged (\d+): .*\bwhile damaged, that model's attacks have -1 to hit rolls\b/i,
    give:(m, name) => name === 'Damaged ' + m[1] ? [{ kind:'all', when:'Damaged (' + m[1] + ' or fewer wounds remaining)', note:'-1 to hit rolls', from:name }] : null,
    why:'the core ability Damaged X: -1 to hit rolls while it has X or fewer wounds remaining' },
  // "If this unit is riled up, this unit's ranged attacks have [SUSTAINED HITS 1]."
  { id:'riled-weapon-ability', re:/^If this unit is riled up, this unit's (ranged|melee) attacks have \[([^\]]+)\]\.$/i,
    give:(m, name) => [{ kind:m[1].toLowerCase(), when:'Riled up', cond:'riled', note:'[' + m[2] + ']', from:name }],
    why:'a weapon ability its attacks have while riled up: a footnote under that kind of weapons, while riled up' },
  // "This unit's ranged attacks have:\n- [IGNORES COVER].\n- If this unit is riled up, [SUSTAINED HITS 1]." (the unconditional ones
  // are on the weapons, marked +)
  { id:'riled-weapon-ability-list', re:/^This unit's (ranged|melee) attacks have:((?:\n- (?:If this unit is riled up, )?\[[^\]]+\]\.)+)$/i,
    give:(m, name) => { const out = [...m[2].matchAll(/\n- If this unit is riled up, \[([^\]]+)\]\./gi)].map(x => ({ kind:m[1].toLowerCase(), when:'Riled up', cond:'riled', note:'[' + x[1] + ']', from:name })); return out.length ? out : null; },
    why:'a list of weapon abilities its attacks have, one of them while riled up: a footnote for each of those' },
  // "If this unit made a charge move this turn, this unit's melee attacks have +1 S." (or a list: "have:\n- +3 A.\n- +2 S.")
  { id:'charge-stat', re:new RegExp('^(?:[A-Z][A-Za-z\'/ ]* models? only\\. )?If this unit made a charge move this turn, this (?:unit|model)\'s melee attacks have(?: (' + READING_BONUS + ')\\.|:((?:\\n- ' + READING_BONUS + '\\.)+))$', 'i'),
    give:(m, name) => [{ kind:'melee', when:'Made a charge move this turn', cond:'charged', note:m[1] || [...m[2].matchAll(new RegExp(READING_BONUS, 'gi'))].map(x => x[0]).join(', '), from:name }],
    why:'a characteristic bonus to its melee attacks after it charged: one footnote under its melee weapons' },
];
// the words as one reading: GW's markup and italic notes left out, the bullets kept on lines of their own
const readingWords = t => rulesText(t).split('\n').map(l => plain(l)).filter(Boolean).join('\n');
function readingsOf(text, name){
  const w = readingWords(text);
  for(const r of READING_RULES){ const m = r.re.exec(w); if(!m) continue; const mods = r.give(m, name); if(mods) return { mods, rule:r.id }; }
  return null;
}

// ---------------------------------------------------------------------------------------------
// RULE_OPTIONS and GRANTS: the options inside a rule or ability, and the abilities a rule gives units, read from the words.
// verify/tables.js --write writes them into data.js; derive() reads them there and fails the gate when the words say otherwise.
// ---------------------------------------------------------------------------------------------
// what the rule's footnotes and the unit sheets store for its options (compared, not part of the tables)
function storedOptionsOfRule(r){
  const out = [];
  for(const p of r.parts || []) out.push({ name:p.name, what:'parts' + (p.mod ? ' mod (' + p.mod.kind + ')' : p.def ? ' def' : p.grants ? ' grants ' + p.grants : ''), kind:p.mod ? p.mod.kind : p.def ? 'def' : null, grants:p.grants, needs:p.needs, when:p.when });
  return out;
}
function storedOptionsOfAbility(u, ab){
  return (u.guard || []).filter(m => m.from === ab.name).map(m => ({ name:null, what:'footnote (' + m.kind + ')', kind:m.kind, picks:(m.pick || []).map(p => p.name), note:m.note }));
}
// the rules and abilities read for options and grants: every army and detachment rule, then every ability of every list (once per words)
// a detachment's rules: `rule`, then any further ones (`moreRules`: Blood Legion's Blood Tainted)
function detRules(d){ return d && d.rule ? [d.rule].concat(d.moreRules || []) : []; }
// a list's row a rule in force gives it (builder.js ruleOfRow: its tag names the rule, its words are the rule's)
const builderRuleOfRow = (D, a, ab) => { const F = (D.factions || {})[a.faction]; return F ? require(path.join(__dirname, '..', 'builder.js')).ruleOfRow(F, (a.detachments || []).map(k => (F.detachments || {})[k]), ab, D) : null; };
const ruleGivenRow = (D, a, ab) => { const F = (D.factions || {})[a.faction]; return !!F && !!require(path.join(__dirname, '..', 'builder.js')).ruleOfRow(F, (a.detachments || []).map(k => (F.detachments || {})[k]), ab, D); };
function ruleSources(D){
  const out = [];
  for(const [fk, f] of Object.entries(D.factions)){
    const rules = f.armyRules.map(r => ({ r, where:f.name + ' army rule · ' + r.name }))
      .concat(Object.values(f.detachments).flatMap(d => detRules(d).map(r => ({ r, where:f.name + ' · ' + d.name + ' rule · ' + r.name }))));
    for(const { r, where } of rules) out.push({ where, text:r.text, table:r.table, stored:storedOptionsOfRule(r), fk, ck:'r|' + fk + '|' + r.name });
  }
  const seen = new Set();
  for(const a of D.armies) for(const u of a.units) for(const ab of u.abilities){
    const k = ab.name + '\n' + ab.text; if(seen.has(k)) continue; seen.add(k);
    // (a row a rule of the list gives, Psychic Null (Aura) from Daughters of the Abyss: the rule's words, read above as the rule's)
    if(ruleGivenRow(D, a, ab)) continue;
    out.push({ where:a.id + ' · ' + u.name + ' · ' + ab.name, text:ab.text, table:null, stored:storedOptionsOfAbility(u, ab), fk:a.faction, self:u, ck:abilityCk(ab) });
  }
  return out;
}
// a grant: "has / have / gain(s) the X keyword / ability" said of units, with no negation in its clause, not inside a condition
// ("if this unit has the BATTLELINE keyword": it depends on it) or a relative clause ("units that have the X ability": who it is
// for), not of a detachment ("This detachment has the WAR DOGS tag"), and not the rule's own name
const GRANT_RE = /\b(gains?|have|has)(?: the)? (?:(following) abilit(?:y|ies)|\*\*([^*\[\]]+)\*\*(?: abilit(?:y|ies))?|([A-Z][\w'’ -]+?) abilit(?:y|ies))/g;
const notAGrant = (sent, m, rule, name) => {
  const clause = sent.slice(0, m.index).split(/[,;:]/).pop();
  return /^\s*(?:-\s*)?(?:if|unless|whether|each time|every time|when|whenever)\b/i.test(clause) || /\b(?:that|which|who|with)\s*$/i.test(clause) ||
    /\b(?:not|cannot|never|no longer)\b/i.test(clause) || /\bdetachment\b/i.test(clause) || /^\s+tag\b/i.test(sent.slice(m.index + m[0].length)) ||
    // (the rule's own name, unless it is "the following ability" it gives: Seductive Gambit's "… have the following ability: **Seductive Gambit:** …")
    (!m[2] && norm(name).toLowerCase() === norm(String(rule).split(' · ').pop()).toLowerCase());
};
// the keywords the program knows: every datasheet's (Faction keywords as they are written, "Faction: Legiones Daemonica"), and those a rule
// gives (GRANTS, keyword): by lower case, without "Faction: "
function knownKw(D, grants){ const m = new Map();
  for(const S of Object.values(D.datasheets || {})) for(const k of S.kw || []){ const b = String(k).replace(/^Faction: /, '').toLowerCase(); if(!m.has(b) || !/^Faction: /.test(m.get(b))) m.set(b, k); }
  for(const g of grants || []) if(g.type === 'keyword or weapon ability' && /^[A-Z’' -]+$/.test(g.grants)){ const b = g.grants.toLowerCase(); if(!m.has(b)) m.set(b, g.grants.split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ')); }
  return m; }
// the core rules' words, for a core ability a unit "has" (usedIn: has-core); set by ruleTables
let CORE_RULES = null;
const coreRules = () => CORE_RULES || (CORE_RULES = (() => { try { return loadData().rules || null; } catch(e){ return null; } })());
const RELEVANT = /\bhave the relevant abilities presented below\b/i, UNITS_ONLY = /^\*\*([^*]+)\*\* units only\./;
function ruleTables(D){
  CORE_RULES = D.rules || CORE_RULES;
  const V = vocab(D), options = [], grants = [], reasons = [], sinks = {}, headedKw = [];   // sinks: the checklist's options and grants per CHECKLIST key
  let ck;
  const grantSink = g => { if(g.type === 'ability' && g.to && typeof g.to === 'object') ck.grants.push(Object.assign({ name:g.grants, to:g.to }, g.option !== undefined ? { opt:g.option } : {}, g.while ? { while:g.while } : {})); };
  for(const s of ruleSources(D)){
    const t = rulesText(s.text);
    const opts = optionsOf(t, s.table);
    // (abilities given by keyword under their headings, First Prince of Chaos: "Units from your army have the relevant abilities presented
    // below" and each "**SHADOW LEGION TZEENTCH** units only.")
    const keyed = RELEVANT.test(plain(opts.reduce((s2, o) => s2.replace(o.text, ''), t))), byKw = o => keyed && /^heading in capitals/.test(o.how) && UNITS_ONLY.test(o.text);
    ck = sinks[s.ck] || (sinks[s.ck] = { opts:[], grants:[] });
    // the rule's own trigger: its text without its options
    const parentTrig = explicitTiming(opts.reduce((s2, o) => s2.replace(o.text, ''), t));
    for(const o of opts){
      const own = explicitTiming(o.text), trig = own || parentTrig;
      const used = usedIn(o.text, { core:D.coreStratagems }, trig);
      const ph = Object.assign({}, trig ? trig.ph : {}); for(const [p, v] of Object.entries(used.ph)) addPh(ph, p, v);
      options.push({ rule:s.where, option:o.name, text:o.text, found:o.how + (own ? '' : parentTrig ? ', trigger: the rule\'s' : ''), explicit:!!own,
        trigger:trig ? asLabel(trig.ph, trig.at) : null, used:Object.keys(used.ph).length ? asLabel(used.ph) : null, phases:Object.keys(ph).length ? asLabel(ph, trig && trig.at) : null });
      reasons.push((trig ? trig.reasons.map(r => Object.assign({ part:own ? 'trigger' : 'rule trigger' }, r)) : []).concat(used.reasons.map(r => Object.assign({ part:'used' }, r))));
      // the checklist: an option's own trigger, or none (the rule's is listed with the rule), and where it is used
      {
        const e = { n:o.name };
        if(o.row) e.row = o.row;
        if(own){ const tp = Object.assign({}, own.ph); for(const p of own.atOnly || []) delete tp[p]; if(own.at) e.at = own.at; if(phStr(tp)) e.t = phStr(tp); }
        const usedCk = usedIn(o.text, ckCtx({}), trig), phCk = Object.assign({}, trig ? trig.ph : {}); for(const [p, v] of Object.entries(usedCk.ph)) addPh(phCk, p, v);
        if(phStr(usedCk.ph)) e.u = phStr(usedCk.ph);
        const tr = own || parentTrig, tp = tr ? Object.assign({}, tr.ph) : {}; for(const p of (tr && tr.atOnly) || []) delete tp[p];
        if(MORTAL_GUARD.test(plain(o.text))){ const mu = mortalUse(o.text, { t:phStr(tp), at:tr && tr.at }); if(mu) e.u = mu; }
        { const en = endsOf(o.text); if(en.length) e.ends = en; }
        if(!Object.keys(phCk).length && !(own && own.at)) e.x = 1;
        const fo = inForce(o.text, D.factions[s.fk], o.name, { t:phStr(tp), at:tr && tr.at });
        if(fo.length) e.f = fo;
        // a: an option whose own WHEN is a unit activation (Calistus: "WHEN: Your Movement phase, when a friendly readied unit is
        // selected to move"); an option's other words are its effect ("Each time a model in this unit makes a melee attack…"), listed
        if(seqTrigger(o.text)) e.s = 1; else if(actOf(o.text)) e.a = 1;
        ck.opts.push(e);
      }
      // (an ability the rule gives by the keywords its heading's line names, "Units from your army have the relevant abilities presented
      // below" and "**SHADOW LEGION TZEENTCH** units only.", First Prince of Chaos: not a choice; what its words give has no option's
      // condition)
      grantRows(s.where, o.name, o.text, byKw(o) ? null : o.name + ' active');
    }
    const rest = opts.reduce((s2, o) => s2.replace(o.text, ''), t);
    grantRows(s.where, undefined, rest, null, opts.filter(o => /^heading/.test(o.how)), { full:t, opts });
    // the headed abilities given by keyword: each its grant, to the units its line names (unread: the gate fails, never a guess)
    for(const o of opts.filter(byKw)) headedKw.push({ s, o, at:grants.length });
    // an ability of the rule's table active from the start of the battle ("The Deathly Terror ability is active for your army from the start
    // of the battle", Harbingers of Dread), for "each unit from your army with this ability", under the rule's own condition ("If your Army
    // Faction is CHAOS KNIGHTS"): a grant of that row, to the units with the rule
    { const pt = plain(rest), act = /\bThe (.+?) ability is active for your army from the start of the battle\b/.exec(pt), who = /\beach unit from your army with this ability\b/i.test(pt);
      const row = act && who && (s.table || []).find(x => norm(String(x[0]).split(' · ')[0].replace(/\s*\(Aura\)$/, '')).toLowerCase() === norm(act[1]).toLowerCase());
      const cond = /^(If your Army Faction is \*\*([^*]+)\*\*)/.exec(norm(s.text));
      if(row) grants.push({ rule:s.where, grants:String(row[0]).split(' · ')[0], type:'ability', to:'units from your army with this ability', while:cond ? 'If your Army Faction is ' + cond[2] : null, text:act[0] + '.' }); }
  }
  function grantRows(rule, option0, text, whileOpt0, headed, ctx){
    const SS = sentences(norm(text));
    for(let si = 0; si < SS.length; si++){ const sent = SS[si];
      // (the effect of an enemy unit this unit's attacks target, "**Lifted:** The target unit has **FLY** …" (the Orks' Unpredictable Genius): no
      // grant to a unit of the army)
      if(/^(?:\*\*[^*]{1,40}:\*\*\s+)?the target unit has\b/i.test(sent)) continue;
      // (a bullet of an option whose words end in its bullets, "**Visions of Violence (psychic level 1):** At the start of the Fight phase, …
      // If you do: - On a 1, … - This unit has **Fights First**." (the Orks' Powers of da Waaagh!): that option's, under its condition)
      let option = option0, whileOpt = whileOpt0;
      if(option === undefined && ctx && /^-\s/.test(sent)){ const F = norm(ctx.full), at = F.indexOf(sent);
        const own = at < 0 ? null : (ctx.opts || []).map(o => ({ o, i:F.indexOf(norm(o.text)) })).filter(x => x.i >= 0 && x.i < at && /:\s*$/.test(norm(x.o.text)) && !/\n(?!- )/.test(F.slice(x.i + norm(x.o.text).length, at).replace(/\s+$/, ''))).sort((a, b) => b.i - a.i)[0];
        if(own){ option = own.o.name; whileOpt = own.o.name + ' active'; } }
      let m, name;
      for(const x of sent.matchAll(GRANT_RE)){
        const n = (x[3] || x[4] || (x[2] ? ((/\*\*([^*]+?):?\*\*:?/.exec(norm(text).slice(norm(text).indexOf(sent) + sent.length)) || [])[1] || 'the following ability') : '')).replace(/:$/, '').trim();
        if(!notAGrant(sent, x, rule, n)){ m = x; name = n; break; }
      }
      // ("Friendly TYRANID WARRIORS WITH RANGED BIO-WEAPONS/… units have:" then bullets each one bold keyword alone, "- **TYRANID
      // WARRIORS**.", "- **BATTLELINE**.": each of those keywords to the sentence's units; the bullets after the first that is not a
      // keyword alone are the rule's other points (Leader-beasts, Warrior Bioform Onslaught))
      if(!m){ const hv = /^(?:-\s*)?(.+?\bunits) have:$/.exec(sent), kws = [];
        if(hv) for(let k = si + 1; k < SS.length; k++){ const b = /^-\s*\*\*([A-Z][A-Z’' -]*[A-Z])\*\*\.$/.exec(SS[k]); if(!b) break; kws.push(b[1]); }
        const subj = kws.length && friendlyUnit(V, hv[1] + ' ', { any:true }), rs = [];
        if(subj && subj.run) for(const kw of kws) grants.push(Object.assign({ rule }, option !== undefined ? { option } : {}, { grants:kw, type:'keyword or weapon ability', to:tidyNeeds(needsOf(V, subj, rs)), while:whileOpt || null, text:sent + ' - **' + kw + '**.' }));
        continue; }
      // "… have the following abilities:" then headed options: it gives those (Mission Tactics: Furor, Malleus and Purgatus Tactics)
      if(m[2] && headed && headed.length && /abilities/i.test(m[0])){
        const before = sent.slice(0, m.index), subj = friendlyUnit(V, before + ' ', { any:true }), rs = [];
        const to = subj && subj.run ? tidyNeeds(needsOf(V, subj, rs)) : null;
        for(const o of headed) grants.push(Object.assign({ rule }, { grants:o.name, type:'ability', to, while:null, text:sent }));
        continue;
      }
      if(!name || /^\[/.test(name) || /\b(?:keyword|characteristic)\b/i.test(name)) continue;
      const before = sent.slice(0, m.index);
      const subj = friendlyUnit(V, before + ' ', { any:true }) || friendlyUnit(V, before.replace(/$/, ' unit'), { any:true });
      const rs = [];
      // (the clause just before the verb names who has it: "while the bearer is within 6" of one or more friendly HARVESTER units,
      // models in the bearer's unit have the Fights First ability" gives it to the bearer's unit, not to the HARVESTER units)
      const own = /\b(?:this|the bearer'?s?|that) (?:unit|model)\b|\bthe bearer\b|\bthis model\b/i, last = before.split(/,\s*/).pop();
      let to = own.test(before) && (!(subj && subj.run) || (/\b(?:this|the bearer'?s?) (?:unit|model)\b/i.test(last) && !(friendlyUnit(V, last + ' ', { any:true }) || {}).run)) ? 'this unit / model' : subj && subj.run ? tidyNeeds(needsOf(V, subj, rs)) : null;
      // ("that unit / model" is the bearer's own only when the sentence names the bearer before it, "While this model is leading a unit, …
      // that unit": Warped Interference. Else its antecedent is a selection in an earlier sentence of the words, "In the Declare Battle
      // Formations step, you can select one friendly GRAVIS/PHOBOS/TACTICUS unit. That unit has Deep Strike." (Thunderhawk Insertion): to
      // that selection's units (and "if it is a VEHICLE model": that keyword too), pick 'one' (one unit chosen), while the moment it is
      // chosen at, the text both sentences. No selection read: to unread, the gate fails (verify/tables.js), never the bearer's own)
      let pick = null, selText = null, moment = null;
      const that = /\bthat (?:unit|model)\b/i.exec(before);
      // ("Each time a unit with this ability makes a normal, advance or fall-back move: … models in that unit … have the MOBILE keyword until
      // that move ends" (GW's Super-heavy Walker of 9 Dec 2026): "that unit" is the unit with this ability, the bearer's own)
      const ownEach = /\beach time a unit with this ability\b/i.test(plain(SS.slice(0, si + 1).join(' ')));
      if(ownEach) moment = ((/\b(each time a unit with this ability [^:]+)/i.exec(plain(SS.slice(0, si + 1).join(' '))) || [])[1] || '') + ((/\buntil (that move ends|the end of [^.,]+)/i.exec(plain(sent)) || [])[0] ? ', ' + /\buntil (that move ends|the end of [^.,]+)/i.exec(plain(sent))[0] : '') || null;
      if(!ownEach && to === 'this unit / model' && that && !/\b(?:this|the bearer'?s?) (?:unit|model)\b|\bthe bearer\b/i.test(before.slice(0, that.index))){
        const sel = SS.slice(0, si).reverse().map(x => [x, /\bselect (?:one|up to one) friendly (.+?)$/i.exec(x)]).find(([, mm]) => mm);
        const fu = sel && friendlyUnit(V, sel[1][0].replace(/^select (?:one|up to one) /i, '') + ' ', { any:true });
        if(fu && fu.run){
          to = tidyNeeds(needsOf(V, fu, rs)); pick = 'one'; selText = sel[0];
          const itIs = /\bif it is an? \*\*([^*]+)\*\* (?:model|unit)\b/i.exec(before), fi = itIs && friendlyUnit(V, '**' + itIs[1] + '** units ', { any:true });
          if(fi && fi.run){ const n2 = tidyNeeds(needsOf(V, fi, rs)); to = tidyNeeds(Object.assign({}, to, { all:[...new Set((to.all || []).concat(n2.all || []))] })); }
          moment = (/^((?:in|at the (?:start|end) of) [^,]+), (?:you can )?select\b/i.exec(plain(sel[0])) || [])[1] || null;
        } else to = { unread:that[0] };
      }
      // (the condition opens the sentence, or follows the moment it is checked at: Duellist’s Hubris, "At the start of the Fight phase; if
      // this model is not leading a unit, …", or "In addition, ": Instinctive Defence)
      const cond = (/^(?:at the (?:start|end) of [^,;]+[,;] |in addition, )?((?:while|if|when|until) [^,]+)/i.exec(plain(sent)) || [])[1];
      const wh = [whileOpt, moment, cond].filter(Boolean).join('; ') || null;
      // a Feel No Pain the sentence gives only "against …" keeps its condition ("Feel No Pain 3+ against Psychic Attacks and mortal wounds")
      const against = /^feel no pain\b/i.test(name) ? /^\s*(?:ability\s+)?(against [^.;]+?)\s*(?:\.|;|$)/i.exec(plain(sent.slice(m.index + m[0].length))) : null;
      const grantName = name.replace(/ ability$/i, '') + (against ? ' ' + against[1].replace(/\*\*/g, '') : '');
      // (and the keywords "and" names after it, "gain the SHADOW LEGION and UNDIVIDED keywords": each)
      const andKw = /^\s*and \*\*([^*]+)\*\*\s+keywords\b/i.exec(norm(sent).slice(m.index + m[0].length));
      // ("The following friendly ADEPTUS ASTARTES units have RAVENWING:" then a bulleted list of units, "- MOUNTED units.", "- VEHICLE FLY
      // units.": one row per bullet, to the sentence's units that are also the bullet's; The Ravenwing, The Deathwing)
      const rest = norm(text).slice(norm(text).indexOf(sent) + sent.length);
      const bullets = /:\s*$/.test(sent) && /^\s*\n- /.test(rest) ? (/^\s*((?:\n- [^\n]+)+)/.exec(rest) || [])[1].split('\n').filter(Boolean).map(b => b.replace(/^- /, '')) : [];
      const tos = !bullets.length || !to || to.unread || typeof to === 'string' ? [[to, sent]] : bullets.map(b => {
        const fb = friendlyUnit(V, b.replace(/\.$/, '') + ' ', { any:true }), n1 = fb && fb.run ? needsOf(V, fb, rs) : null;
        // (a list of datasheets by their names, "BLADEGUARD ANCIENT, ... and VANGUARD VETERAN SQUAD WITH JUMP PACKS units": a unit with
        // any one of those whole keywords, each bold run one keyword, not split into the shorter keywords it contains)
        const segs = fb && fb.run && n1 && n1.bad && /^(?:\*\*[^*]+\*\*(?:,\s*|\s+and\s+|$))+$/.test(fb.run) ? [...fb.run.matchAll(/\*\*([^*]+)\*\*/g)].map(x => V.get(norm(x[1]).toLowerCase()) || titleCase(x[1])) : null;
        const n0 = segs ? { all:[], any:segs } : n1, nb = n0 && !n0.bad ? tidyNeeds(n0) : { unread:b };
        return [nb.unread ? nb : tidyNeeds(Object.assign({}, nb, { all:[...new Set((to.all || []).concat(nb.all || []))] })), sent + ' ' + b];
      });
      for(const gn of [grantName].concat(andKw ? [andKw[1].trim()] : [])) for(const [to1, said] of tos){
        const type = isUpperWord(gn.replace(/[^A-Za-z]/g, '')) ? 'keyword or weapon ability' : 'ability';
        const g = Object.assign({ rule }, option !== undefined ? { option } : {}, { grants:gn, type, to:to1 }, pick ? { pick } : {}, { while:wh, text:selText ? selText + ' ' + said : said });
        grants.push(g); grantSink(g);   // (the checklist: an ability it gives to units by keyword, Might of Khorne's Blessings of Khorne)
      }
    }
  }
  // (the headed abilities given by keyword, read once every rule's grants are: the keywords a rule gives, SHADOW LEGION, are known then)
  { const known = knownKw(D, grants); let added = 0;
    for(const { s, o, at } of headedKw){
      const kw = UNITS_ONLY.exec(o.text)[1], subj = friendlyUnit(V, '**' + kw + '** units ', { any:true }), n = subj && subj.run ? needsOf(V, subj, []) : { bad:'no unit' };
      // (each keyword one the program knows, a datasheet's or one a rule gives: a run it reads as one unknown keyword, "SHADOW LEGION
      // UNDIVIDED", is split into known ones, longest first, else not read: the gate fails, never a guess)
      const split = k => { const ws = k.split(/\s+/), out = []; let i = 0;
        while(i < ws.length){ let j = ws.length; while(j > i && !known.has(ws.slice(i, j).join(' ').toLowerCase())) j--; if(j === i) return null; out.push(known.get(ws.slice(i, j).join(' ').toLowerCase())); i = j; } return out; };
      let to = n.bad ? { unread:kw } : tidyNeeds(n);
      if(!to.unread) for(const f of ['all', 'any']) if(to[f]){ const parts = to[f].map(k => known.has(k.toLowerCase()) ? [known.get(k.toLowerCase())] : split(k)); if(parts.some(x => !x)){ to = { unread:kw }; break; } to[f] = [].concat(...parts); }
      grants.splice(at + added++, 0, { rule:s.where, grants:o.name, type:'ability', to, while:null, text:o.text.split('\n')[0] });
    }
    // (and an ability a heading's words give "this unit", Penumbral Puppetry's "This unit has **Stealth**": given by the same keywords, its
    // own grant right after the heading's, not the heading's option; an army rule, "This unit has the **Dark Pacts** army rule", is no ability)
    for(const { s, o } of headedKw){
      const head = grants.find(g => g.rule === s.where && g.grants === o.name && !g.option); if(!head) continue;
      const inner = grants.filter(g => g.rule === s.where && g.option === o.name && g.to === 'this unit / model' && g.type === 'ability' && !/\barmy rule\b/i.test(g.text));
      for(const g of inner){ grants.splice(grants.indexOf(g), 1); delete g.option; g.to = head.to; g.while = null; }
      // (and a grant of the rule's other words that stand under this heading, Disciples of Be’lakor's "- SHADOW LEGION HERETIC ASTARTES
      // models in this unit have the Deep Strike ability": after the heading's too, in GW's order)
      const T = norm(s.text), heads = headedKw.filter(x => x.s === s).map(x => T.indexOf(x.o.name + '\n')).filter(i => i >= 0).sort((x, y) => x - y);
      const at0 = T.indexOf(o.name + '\n'), at1 = heads.find(i => i > at0), block = at0 >= 0 ? T.slice(at0, at1 === undefined ? T.length : at1) : '';
      const under = grants.filter(g => g.rule === s.where && !g.option && g !== head && !headedKw.some(x => x.s === s && x.o.name === g.grants) && g.type === 'ability' && !/\barmy rule\b/i.test(g.text) && block && block.includes(norm(g.text).replace(/^-\s*/, '')));
      for(const g of under) grants.splice(grants.indexOf(g), 1);
      grants.splice(grants.indexOf(head) + 1, 0, ...inner, ...under);
    } }
  return { options, grants, reasons, sinks };
}

// =============================================================================================
// report and gate
// =============================================================================================
const KINDS = ['strat-timing', 'strat-needs', 'rule-timing', 'rule-needs', 'rule-tag', 'ability-timing', 'ability-tag', 'unit-aura', 'unit-mod', 'ability-def', 'rule-option', 'rule-grant'];
const KIND_TITLE = {
  'strat-timing':'Stratagems: phases and turn (from WHEN)', 'strat-needs':'Stratagems: needs (from TARGET)',
  'rule-timing':'Army and detachment rules: phases, turn, moment', 'rule-needs':'Army and detachment rules: needs', 'rule-tag':'Army and detachment rules: tag',
  'ability-timing':'Abilities: phases, turn, moment', 'ability-tag':'Abilities: tag',
  'unit-aura':'Auras: reach (coverage only)', 'unit-mod':'Damage-tab footnotes: attack bonuses named (coverage only)', 'ability-def':'"When targeted" lines: protections named (coverage only)',
  'rule-option':'Options inside a rule or ability: trigger and used-in per option (coverage only)', 'rule-grant':'Grants: a rule giving units an ability (coverage only)',
};
const J = x => x == null ? '—' : typeof x === 'string' ? x : JSON.stringify(x).replace(/"/g, '').replace(/,(?! )/g, ', ');
function counts(items){
  const c = {};
  for(const k of KINDS) c[k] = { identical:0, different:0, 'not-derivable':0, unread:0 };
  for(const it of items) c[it.kind][it.status]++;
  return c;
}
// the same ability on several lists is one entry, with every place it is on
function grouped(items){
  const m = new Map();
  for(const it of items){
    const k = it.kind + '\n' + (it.dedupe || it.where) + '\n' + JSON.stringify(it.stored);
    if(!m.has(k)) m.set(k, Object.assign({}, it, { places:[it.where] }));
    else m.get(k).places.push(it.where);
  }
  return [...m.values()];
}
function report(items){
  const c = counts(items);
  const lines = ['# Derived labels vs data.js', '',
    'Every label below is derived from the item\'s own text by the rule tables in `verify/derive.js` (each rule a pattern and the label it gives), and compared with the label data.js stores.',
    '(a) identical · (b) different: both values, the rules and the words they matched, the source text · (c) not derivable: no rule matched, nothing guessed.',
    'Timing compares what the app shows (phase → whose turn, and the moment tag): `turn:either, turns:{shooting:your}` and `turn:your, turns:{fight:either}` for Shooting+Fight are the same.',
    'Needs compares the same units-selection form: a one-keyword `any` is `all`. A difference marked "selects the same units" changes no list in data.js today.',
    'The same ability on several lists is one entry (its places listed). The gate (`node verify/derive.js`) fails only if an item that agrees today stops agreeing (verify/derive-agreed.json).', '',
    '| Kind | identical | different | not derivable |', '|---|---:|---:|---:|',
    ...KINDS.map(k => '| ' + KIND_TITLE[k] + ' | ' + c[k].identical + ' | ' + c[k].different + ' | ' + c[k]['not-derivable'] + ' |'), '',
    '(Counts are per place: an ability on three lists counts three times.)', '',
    '## The rule tables', '',
    '### 1. Timing: shown = where it is triggered ∪ where its effect is used', '',
    'Trigger: the phases and moments the text names (stratagems: the first sentence of WHEN, nothing else).', '',
    ...OWNER_RULES.map(r => '- `' + r.id + '`: ' + r.why),
    ...NOT_TIMING.map(r => '- `skip-' + r.id + '`: ' + r.why), '- `' + NOTE_LINE.id + '`: ' + NOTE_LINE.why,
    ...MOMENT_RULES.map(r => '- `' + r.id + '`: ' + r.why + (r.at ? ' → at "' + r.at + '"' : '')),
    '', 'Used in: what the effect does, sentence by sentence and clause by clause (a sentence about the unit being attacked is read by the `targeted` rules only):', '',
    ...ACTIVITY_RULES.map(r => '- `' + r.id + '`: ' + r.why + (r.ph ? ' → ' + J(r.ph) : '')),
    ...USED_MODIFIERS.map(r => '- `' + r.id + '`: ' + r.why), '',
    '### 2. Needs', '', ...Object.entries(NEEDS_RULES).map(([k, v]) => '- `' + k + '`: ' + v),
    '- Keywords: a bold run in capitals is split into the keywords units in data.js have (longest first; "THOUSAND SONS" is the Faction keyword); capital words no unit has, in a row, are one keyword ("BREAKA BOYZ"); a plural with a singular keyword is that keyword ("MONSTERS").', '',
    '### 3. Tags', '', ...TAG_RULES.map(r => '- `' + r.id + '`: ' + r.why), '- Not derivable from the text (kept as stored, shown under "parts the text cannot give"): Aura and Psychic (GW\'s tags, as New Recruit prints them after the name), a "Once per…" that only the ability\'s name in New Recruit carries, other words.', '',
    '### 4. Coverage only', '', '- `aura-reach`: "within N" of this model" in the ability vs the distance in the aura\'s "Within N" of …" line.',
    '- attack bonuses: ' + BONUS_RULES.map(b => '`' + b.id + '`').join(', ') + ': named in the ability\'s text vs named in its footnotes on that unit (their note and set) together. Footnotes of rules and stratagems are not covered.',
    '- protections: ' + DEF_RULES.map(b => '`' + b.id + '`').join(', ') + ': named in the ability\'s text vs its "When targeted" line (def).',
    '- "the text names, the footnote does not" can be right: a bonus against a target the Damage tab does not model, or one shown elsewhere.', ''];
  const G = grouped(items);
  // the timing labels the program does not read as signed off: no label on the row
  { const ur = G.filter(x => x.status === 'unread'), nd = G.filter(x => /-timing$/.test(x.kind) && x.status === 'not-derivable');
    lines.push('## Not read by the program: no label shown (' + ur.length + ' entries, ' + ur.reduce((t, x) => t + x.places.length, 0) + ' places)', '',
      'A timing label (phases, turn, moment) comes from the rule tables only. Where their reading is not the label the lists were signed off with, the row shows no label (verify/derive-unread.json, node verify/derive.js --unread); "signed off" is the label it had before (— none). Each with GW\'s words:', '');
    for(const it of ur) lines.push('- **' + it.where + '**' + (it.places.length > 1 ? ' (+' + (it.places.length - 1) + ')' : '') + ': the program reads `' + J(it.derived) + '` · signed off `' + J(it.unread.signedOff) + '` · rules: ' + [...new Set(it.reasons.map(r => r.rule))].join(', ') + ' · text: "' + clip(plain(it.text).replace(/\n/g, ' / '), 400) + '"');
    lines.push('', 'Not derivable (no rule reads a phase from the words; no label): ' + nd.length + ' entries, ' + nd.reduce((t, x) => t + x.places.length, 0) + ' places (listed under each kind below).', '',
      '### Label rules (the phase tags only; the checklist and RULE_OPTIONS read table 1 without them)', '', ...LABEL_RULES.concat(LABEL_SENTENCE, MOMENT_RULES.filter(r => r.labelOnly)).map(r => '- `' + r.id + '`: ' + r.why), '');
  }
  // the same words stored with different labels on different lists: one of the copies is wrong, whatever the rules say
  const byText = new Map();
  for(const it of G.filter(x => x.dedupe && !x.coverage)){ const k = it.kind + '\n' + it.dedupe; if(!byText.has(k)) byText.set(k, []); byText.get(k).push(it); }
  const split = [...byText.values()].filter(v => v.length > 1);
  lines.push('## Same words, different stored labels (' + split.length + ')', '', 'The same ability text carries different labels on different lists (derived is the same for all of them):', '');
  for(const v of split) lines.push('- **' + v[0].kind + ' · ' + v[0].where.split(' · ').pop() + '**: ' + v.map(it => '`' + J(it.stored) + '` on ' + it.places.join(', ')).join('; ') + ' · derived `' + J(v[0].derived) + '`');
  lines.push('');
  for(const k of KINDS){
    const g = G.filter(x => x.kind === k);
    lines.push('## ' + KIND_TITLE[k], '', c[k].identical + ' identical · ' + c[k].different + ' different · ' + c[k]['not-derivable'] + ' not derivable (' + g.length + ' entries)', '');
    const diff = g.filter(x => x.status === 'different').sort((x, y) => (x.how === 'explicit' ? 0 : 1) - (y.how === 'explicit' ? 0 : 1) || ((x.selects || []).length ? 0 : 1) - ((y.selects || []).length ? 0 : 1));
    lines.push('### (b) Different (' + diff.length + ')', '');
    for(const it of diff){
      lines.push('#### ' + it.where + (it.places.length > 1 ? ' (+' + (it.places.length - 1) + ' more)' : ''), '',
        '- stored: `' + J(it.stored) + '`', '- derived: `' + J(it.derived) + '`' + (it.trigger !== undefined ? ' = trigger `' + J(it.trigger) + '` ∪ used in `' + J(it.used) + '`' : ''),
        '- rules: ' + (it.reasons.length ? it.reasons.map(r => (r.part ? r.part + ' ' : '') + '`' + r.rule + '` "' + clip(r.match, 100) + '"').join(' · ') : '—'));
      if(it.selects) lines.push('- ' + (it.selects.length ? 'selects other units: ' + it.selects.slice(0, 8).join(', ') + (it.selects.length > 8 ? ' (+' + (it.selects.length - 8) + ')' : '') : 'selects the same units in every list in data.js'));
      if(it.missing) lines.push('- the text names, the footnote does not: ' + it.missing.join(', '));
      if(it.extra) lines.push('- the footnote names, the text does not: ' + it.extra.join(', '));
      if(it.notDerivableParts) lines.push('- parts the text cannot give: ' + it.notDerivableParts.join(', '));
      if(it.comments && it.comments.length) lines.push('- data.js comment: ' + it.comments.map(x => '"' + clip(x, 300) + '"').join(' '));
      if(it.places.length > 1) lines.push('- on: ' + it.places.join('; '));
      lines.push('- text: ' + clip(plain(it.text).replace(/\n/g, ' / '), 600), '');
    }
    const nd = g.filter(x => x.status === 'not-derivable');
    lines.push('### (c) Not derivable (' + nd.length + ')', '');
    for(const it of nd) lines.push('- **' + it.where + '**' + (it.places.length > 1 ? ' (+' + (it.places.length - 1) + ')' : '') + ': stored `' + J(it.stored) + '`' +
      (it.reasons.length ? ' · ' + it.reasons.map(r => '`' + r.rule + '` "' + clip(r.match, 80) + '"').join(' · ') : '') +
      (it.comments && it.comments.length ? ' · data.js: "' + clip(it.comments.join(' '), 200) + '"' : '') + ' · text: "' + clip(plain(it.text).replace(/\n/g, ' / '), 160) + '"');
    lines.push('');
    const id = g.filter(x => x.status === 'identical');
    lines.push('### (a) Identical (' + id.length + ')', '', id.map(it => it.where.replace(/^[^·]+ · /, k.startsWith('ability') || k.startsWith('unit') ? '' : '$&').trim() + ' `' + J(it.derived) + '`').join(' · '), '');
  }
  // would change on screen
  const wc = wouldChange(items), vis = wc.filter(x => x.visible);
  const seenW = new Map();
  for(const x of wc){ const k = x.kind + x.where.split(' · ').pop() + JSON.stringify(x.change) + x.before; if(!seenW.has(k)) seenW.set(k, Object.assign({}, x, { places:[x.where] })); else seenW.get(k).places.push(x.where); }
  lines.push('## Would change on screen (' + vis.length + ' places, ' + [...seenW.values()].filter(x => x.visible).length + ' entries; not applied)', '',
    'The plain inconsistencies: the same words stored differently on different lists, and a tag or moment the text gives that the label lacks. Each is set to the derived value here and shown as the ability row would show it (the app\'s own whenTag / shortWhen / onceTag). Every one changes what a screen shows, so none is applied to data.js: the owner decides. (Invisible ones would be applied: ' + (wc.length - vis.length) + '.)', '');
  for(const x of seenW.values()) lines.push('- **' + x.where + '**' + (x.places.length > 1 ? ' (+' + (x.places.length - 1) + ': ' + x.places.slice(1).map(p => p.split(' · ')[0]).join(', ') + ')' : '') + ': `' + J(x.change) + '` · before: ' + x.before + ' → after: ' + x.after + ' · ' + x.why + ' · text: "' + clip(plain(x.text).replace(/\n/g, ' / '), 160) + '"');
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// "would change on screen": the plain inconsistencies (the same words stored differently; a tag or moment the text gives and
// the label lacks), each set to the derived value, and what the ability's row would show before and after. The app's own
// whenTag / shortWhen / onceTag (from app.html) say what is shown. Nothing here is applied to data.js.
// ---------------------------------------------------------------------------------------------
function screenFns(){
  const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  const grab = re => { const m = re.exec(html); if(!m) throw new Error('app.html: ' + re); return m[0]; };
  const fn = name => { const m = new RegExp('\\n(function ' + name + '\\(|const ' + name + ' = )').exec(html); const rest = html.slice(m.index + 1), end = rest.slice(1).search(/\n(function |const |let |\/\/ |\/\*)/); return rest.slice(0, end + 1); };
  const src = [grab(/const PHASES = [^\n]*/), grab(/const PHASE_NAME = [^\n]*/), grab(/const TURN_NAME = [^\n]*/), grab(/const PHASE_SHORT = [^\n]*/),
    fn('phasesOf'), fn('phTurn'), fn('whenTag'), fn('shortWhen'), fn('onceTag'), fn('isEnhancement')].join('\n');
  return new Function(src + '\nreturn { whenTag, shortWhen, onceTag, isEnhancement };')();
}
function screenOf(F, ab){
  const once = F.onceTag(ab), row = (ab.ph && !ab.na ? F.shortWhen(ab) : '');
  const meta = [ab.tag, ab.ph ? F.whenTag(ab) : ''].filter(Boolean).join(' · ');
  return ['row: ' + [F.isEnhancement(ab) ? '[Enhancement]' : '', once ? '[' + once + ']' : '', row].filter(Boolean).join(' '), 'opened: ' + (meta || '—')].join(' | ');
}
function wouldChange(items){
  const F = screenFns(), out = [];
  const ab = items.filter(it => it.ab);
  const at = new Set(MOMENT_RULES.filter(r => r.at).map(r => r.at.toLowerCase()));
  const propose = (it, change, why) => {
    const before = screenOf(F, it.ab), after = screenOf(F, Object.assign({}, it.ab, change));
    for(const k of Object.keys(change)) if(change[k] === undefined) delete change[k];
    out.push({ where:it.where, kind:it.kind, change, before, after, visible:before !== after, why, text:it.ab.text, reasons:it.reasons });
  };
  // the same words stored differently: the copies in the minority take the majority's label
  const groups = new Map();
  for(const it of ab.filter(x => x.kind === 'ability-timing')){ const k = it.ab.name + '\n' + it.ab.text; if(!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  for(const g of groups.values()){
    const by = new Map(); for(const it of g){ const k = JSON.stringify(it.stored); if(!by.has(k)) by.set(k, []); by.get(k).push(it); }
    if(by.size < 2) continue;
    const ranked = [...by.entries()].sort((x, y) => y[1].length - x[1].length);
    if(ranked[0][1].length === ranked[1][1].length) continue;
    const major = JSON.parse(ranked[0][0]);
    for(const [, its] of ranked.slice(1)) for(const it of its) propose(it, { at:major.at, ph:major.ph, turn:major.turn, turns:major.turns }, 'the same words are stored as ' + J(major) + ' on ' + ranked[0][1].length + ' other lists');
  }
  for(const it of ab){
    if(it.kind === 'ability-tag' && it.status === 'different'){
      const keep = (it.notDerivableParts || []);
      const tag = [...new Set([].concat(it.derived ? it.derived.split(/, (?!per )/) : [], keep))].join(' · ');   // parts the app adds: " · " (verify/nr.js)
      propose(it, { tag }, 'the tag the text gives (' + it.reasons.map(r => r.rule).join(', ') + ')');
    }
    if(it.kind === 'ability-timing' && it.status === 'different' && it.derived){
      const sm = storedMap(it.ab), dm = Object.fromEntries((it.derived.ph || []).map(p => [p, (it.derived.turns && it.derived.turns[p]) || it.derived.turn]));
      const tagMoment = it.ab.tag && at.has(it.ab.tag.toLowerCase());
      if(mapKey(sm) === mapKey(dm) && (it.ab.at || '') !== (it.derived.at || '')) propose(it, { at:it.derived.at }, 'the text opens with the moment "' + it.derived.at + '"');
      else if(tagMoment && it.derived.at && it.derived.at.toLowerCase() === it.ab.tag.toLowerCase())
        propose(it, { tag:undefined, at:it.derived.at, ph:it.derived.ph, turn:it.derived.turn, turns:it.derived.turns }, 'its tag is the moment the text opens with; as `at`, like Methodical Destruction');
    }
  }
  return out;
}

const AGREED = path.join(ROOT, 'verify/derive-agreed.json');
const keyOf = it => it.kind + ' | ' + it.where;

if(require.main === module){
  const D = loadData();
  const items = derive(D);
  const labelled = items.filter(it => !it.coverage);
  const c = counts(items);
  {   // the report is always written (verify/out is not committed); --report only says so
    const out = path.join(ROOT, 'verify/out');
    fs.mkdirSync(out, { recursive:true });
    fs.writeFileSync(path.join(out, 'derive.md'), report(items) + '\n');
    writeJSON(path.join(out, 'derive.json'), { counts:c, wouldChangeOnScreen:wouldChange(items), rules:{ owner:OWNER_RULES.map(r => r.id), notTiming:NOT_TIMING.map(r => r.id), moments:MOMENT_RULES.map(r => r.id), used:ACTIVITY_RULES.map(r => r.id).concat(USED_MODIFIERS.map(r => r.id)), needs:Object.keys(NEEDS_RULES), tags:TAG_RULES.map(r => r.id), coverage:['aura-reach'].concat(BONUS_RULES.map(b => b.id), DEF_RULES.map(b => b.id)) },
      items:items.map(({ dedupe, ...it }) => it) });
    if(process.argv.includes('--report')) console.log('derive: report written to verify/out/derive.md and derive.json');
  }
  if(process.argv.includes('--agree')){
    const keys = labelled.filter(it => it.status === 'identical').map(it => ({ key:keyOf(it), label:it.derived }));
    writeJSON(AGREED, { note:'labels derived from the text (verify/derive.js) that equal data.js; the gate keeps them equal', items:Object.fromEntries(keys.map(k => [k.key, k.label])) });
    console.log('derive: recorded ' + keys.length + ' agreeing labels in verify/derive-agreed.json');
  }
  // the checklist table in data.js must be what the rules give (--write puts it there)
  let ckStale = false;
  {
    const file = path.join(ROOT, 'data.js'), src = fs.readFileSync(file, 'utf8'), want = ckBlock(items.checklist);
    const i = src.indexOf(CK_START), j = src.indexOf(CK_END), have = i >= 0 && j > i ? src.slice(i, j + CK_END.length) : null;
    if(process.argv.includes('--write')){
      let out = have ? src.slice(0, i) + want + src.slice(j + CK_END.length) : null;
      // (after NR_IDS, where verify/tables.js --write keeps it: among the parts of data.js outside its tables)
      if(!out){ const bs = src.indexOf('// ---- end of NR_IDS ----'), at = bs >= 0 ? src.indexOf('\n', bs) + 1 : src.indexOf('\nreturn { version:VERSION') + 1;
        if(at <= 0) throw new Error('data.js: return line not found'); out = src.slice(0, at) + '\n' + want + '\n' + src.slice(at); }
      if(!/checklist:CHECKLIST/.test(out)) out = /nrIds:NR_IDS/.test(out) ? out.replace(/nrIds:NR_IDS/, 'nrIds:NR_IDS, checklist:CHECKLIST') : out.replace(/ \};\n\}\)\(\);/, ', checklist:CHECKLIST };\n})();');
      fs.writeFileSync(file, out);
      console.log('derive: wrote CHECKLIST into data.js (' + Object.keys(items.checklist).length + ' entries)');
    } else if(have !== want){ ckStale = true; console.log('derive: data.js CHECKLIST ' + (have ? 'differs from' : 'is missing;') + ' what the rules text gives. Run: node verify/derive.js --write'); }
  }
  // the timing labels (phases, turn, moment of stratagems, rules and abilities) come from the program only: each stored label is
  // what this file derives from the words, and where its reading is not the signed-off one (verify/derive-unread.json) or it reads
  // none, the row has no label. A label written by hand fails, as does a reading the row lacks that is not recorded as not read.
  const TIMING = labelled.filter(it => /-timing$/.test(it.kind));
  const empty = x => !x || (!(x.ph && x.ph.length) && !x.at);
  const hand = TIMING.filter(it => !empty(it.stored) && it.status !== 'identical');
  const missing = TIMING.filter(it => empty(it.stored) && it.status === 'different');
  const UNREAD = readJSON(UNREAD_FILE, {}).items || {};
  const byKey = new Map(TIMING.map(it => [keyOf(it), it]));
  const staleUnread = Object.entries(UNREAD).filter(([k, v]) => { const it = byKey.get(k); return !it || it.status !== 'unread'; }).map(([k]) => k);
  if(process.argv.includes('--unread')){
    const items = {};
    for(const it of TIMING.filter(x => empty(x.stored) && (x.status === 'different' || x.status === 'unread'))){
      const k = keyOf(it), was = UNREAD[k] || {};
      items[k] = { of:sha(it.text).slice(0, 8), reading:it.derived, signedOff:was.signedOff !== undefined ? was.signedOff : null, why:was.why || 'the signed-off lists show no label here; the program reads one (rules: ' + [...new Set(it.reasons.map(r => r.rule))].join(', ') + ')' };
    }
    writeJSON(UNREAD_FILE, { note:'timing labels the program (verify/derive.js) does not read as signed off: each row has no label. of: the fingerprint of the words read; reading: what the program reads; signedOff: the label the row had before (null: none). node verify/derive.js --unread rewrites it', items });
    console.log('derive: recorded ' + Object.keys(items).length + ' places not read by the program in verify/derive-unread.json');
    process.exit(0);
  }
  // the gate: an item that agreed must still agree
  if(!fs.existsSync(AGREED)){ console.log('derive: verify/derive-agreed.json is missing (node verify/derive.js --agree records the labels that agree today)'); process.exit(1); }
  const agreed = (readJSON(AGREED, {}).items) || {};
  const now = new Map(labelled.map(it => [keyOf(it), it]));
  const drift = [], stale = [];
  for(const [k, label] of Object.entries(agreed)){
    const it = now.get(k);
    if(!it){ stale.push(k); continue; }
    if(it.status !== 'identical') drift.push(k + ': stored ' + J(it.stored) + ', derived ' + J(it.derived) + ' (agreed ' + J(label) + ')');
  }
  const L = k => c[k].identical + '/' + c[k].different + '/' + c[k]['not-derivable'] + (c[k].unread ? '/' + c[k].unread + ' not read' : '');
  const total = s => labelled.filter(it => it.status === s).length;
  const shown = TIMING.filter(it => it.status === 'identical' && !empty(it.stored)).length, none = TIMING.filter(it => empty(it.stored)).length;
  console.log('derive: ' + Object.keys(agreed).length + ' agreed labels hold' + (drift.length ? ' except ' + drift.length : '') + '; ' + total('different') + ' differ, ' + total('not-derivable') + ' not derivable (verify/out/derive.md)' + (stale.length ? '; ' + stale.length + ' agreed items no longer exist' : ''));
  console.log('  timing labels: ' + shown + ' shown, each what the program reads; ' + none + ' places with no label (' + TIMING.filter(it => it.status === 'unread').length + ' not read by the program: verify/derive-unread.json; ' + TIMING.filter(it => it.status === 'identical' && empty(it.stored)).length + ' read as none; ' + TIMING.filter(it => it.status === 'not-derivable').length + ' not derivable); ' + hand.length + ' written by hand');
  console.log('  identical/different/not derivable: ' + KINDS.map(k => k + ' ' + L(k)).join(' · '));
  for(const d of drift) console.log('  DRIFT ' + d);
  for(const it of hand) console.log('  HAND LABEL ' + keyOf(it) + ': stored ' + J(it.stored) + ', the program reads ' + J(it.derived) + ' (a label comes from the program only: remove it, or improve the rule tables)');
  for(const it of missing) console.log('  MISSING ' + keyOf(it) + ': the program reads ' + J(it.derived) + ', the row has no label (write it, or record it as not read: node verify/derive.js --unread)');
  for(const k of staleUnread) console.log('  STALE verify/derive-unread.json ' + k + ': ' + (byKey.get(k) ? 'now ' + byKey.get(k).status + (byKey.get(k).unread && byKey.get(k).unread.of !== sha(byKey.get(k).text).slice(0, 8) ? ' (its words changed)' : '') : 'no such item') + ' (node verify/derive.js --unread)');
  if(items.tablesStale) console.log('  STALE data.js RULE_OPTIONS / GRANTS are not what the words give now: node verify/tables.js --write');
  process.exit(drift.length || hand.length || missing.length || staleUnread.length || items.tablesStale || ckStale ? 1 : 0);
}
// ---- why an ability does nothing in this list (an ability row's na, the chip "Not leading a unit in this list"), by three closed patterns over
// its whole words (each of its sentences starts so), the unit and the list: "While this model is leading a unit, …" on a unit that leads none:
// "Not leading a unit in this list"; "If this model is equipped with A and B, …" on a unit whose weapons are not each of them: "Needs A and B:
// not this loadout" (A and B in GW's words); "While a friendly KW model is within N" of this model, …" where no unit of the list has KW: "No KW in this list". None
// else: an ability that says anything more has no chip (verify/lines.js L0 holds it, stored = derived; verify/from-json.js writes it)
const NA_LEAD = /^while this model is leading a unit\b/, NA_GEAR = /^if this model is equipped with (.+?), /, NA_KW = /^While a friendly \*\*([A-Z][A-Z' -]+?)\*\* model is within \d+" of this model\b/;
function naOf(ab, u, units){
  const ss = String(ab.text || '').split('\n').flatMap(l => l.trim().replace(/^-\s+/, '').split(/(?<=[.!?])\s+(?=[A-Z*(])/)).map(x => x.trim()).filter(Boolean);
  if(!ss.length) return undefined;
  const lc = x => x.replace(/\*\*/g, '').replace(/[’‘]/g, "'").toLowerCase();
  if(ss.every(x => NA_LEAD.test(lc(x)))) return u.leads ? undefined : 'Not leading a unit in this list';
  const g = ss.map(x => NA_GEAR.exec(lc(x)));
  if(g.every(Boolean) && g.every(m => m[1] === g[0][1])){
    const gear = g[0][1].split(/,? and |, /).map(x => x.replace(/^(?:an?|the) /, '').trim());
    const wn = [].concat(u.ranged || [], u.melee || []).flatMap(w => [w.name, w.group]).filter(Boolean).map(x => String(x).toLowerCase());
    // (GW's words for them, as its text has them: "Needs a thundershock spear and a bellatus reaper chainsword")
    const words = /^if this model is equipped with (.+?), /i.exec(ss[0].replace(/\*\*/g, ''))[1];
    return gear.every(x => wn.some(n => n.startsWith(x))) ? undefined : 'Needs ' + words + ': not this loadout'; }
  const k = ss.map(x => NA_KW.exec(x));
  if(k.every(Boolean) && k.every(m => m[1] === k[0][1])){
    const kw = k[0][1].trim(), has = x => (x.kw || []).some(y => String(y).replace(/^Faction: /, '').toLowerCase() === kw.toLowerCase());
    return (units || []).some(has) ? undefined : 'No ' + kw + ' in this list'; }
  return undefined;
}
// ---- where a RULES entry that is no core rule comes from (RULE_SRC, the label over its text on a rule sheet), by fixed templates over its place in
// the tables and GW's pages, the first that holds:
//   an ally's rule (FACTIONS.allies): "{ally} army rule (allies)"
//   a heading in a faction's Wahapedia page's Army Rules section (the title over it: "Special Move Types"): "{faction} army rule ({title})"
//   a weapon keyword a weapon has by its from mark, an enhancement: "{detachment} enhancement {enhancement}"
//   a weapon keyword (a list's or a datasheet's weapons, by RULE_ALIASES): "weapon ability of the {weapons} ({unit})"
//   a term an ability names in bold: "term in {ability} ({unit})"
// None: undefined (verify/texts.js ruleSrc fails on it, and on a stored label that is not this)
function armyRuleTitle(fid, key){
  const fs = require('fs'), path = require('path'), root = path.resolve(__dirname, '..');
  let w = fid; try { const F = JSON.parse(fs.readFileSync(path.join(root, 'verify/sources/factions.json'), 'utf8')); if(F[fid] && F[fid].waha) w = F[fid].waha; } catch(e){}
  let L; try { L = fs.readFileSync(path.join(root, 'verify/.cache/waha', w + '.txt'), 'utf8').split('\n'); } catch(e){ return null; }
  const a = L.findIndex(l => /^#+ Army Rules\s*$/.test(l)); if(a < 0) return null;
  const b = L.findIndex((l, i) => i > a && /^#+ /.test(l)), end = b < 0 ? L.length : b;
  const k = L.findIndex((l, i) => i > a && i < end && l.trim().toLowerCase() === String(key).toLowerCase()); if(k < 0) return null;
  for(let i = k - 1; i > a; i--){ const t = L[i].trim(); if(/^[A-Z][a-z’']+(?: [A-Z][a-z’']+)*$/.test(t)) return t; }
  return null;
}
function ruleSrcOf(D, key){
  const al = n => ((D.ruleAliases || []).find(([re]) => re.test(n)) || [])[1];
  for(const f of Object.values(D.factions || {})) for(const [ally, r] of Object.entries(f.allies || {})) if(r === key) return ally + ' army rule (allies)';
  for(const [fid, f] of Object.entries(D.factions || {})){ const t = armyRuleTitle(fid, key); if(t) return f.name + ' army rule (' + t + ')'; }
  const units = (D.armies || []).flatMap(a => a.units).concat(Object.values(D.datasheets || {}));
  const enh = new Map(); for(const f of Object.values(D.factions || {})) for(const d of Object.values(f.detachments || {})) for(const e of d.enhancements || []) enh.set(e.name, d.name);
  for(const u of units) for(const w of [].concat(u.ranged || [], u.melee || [])) for(const [k, v] of Object.entries(w.from || {})) if(al(k) === key) for(const x of [].concat(v).join(', ').split(/\s*,\s*/)) if(enh.has(x)) return enh.get(x) + ' enhancement ' + x;
  for(const u of units){ const ws = [...new Set([].concat(u.ranged || [], u.melee || []).filter(w => (w.kw || []).some(x => al(x) === key)).map(w => w.name))];
    if(ws.length) return 'weapon ability of the ' + ws.join(', ') + ' (' + u.name + ')'; }
  for(const u of units) for(const ab of u.abilities || []) if([...String(ab.text || '').matchAll(/\*\*([^*]+)\*\*/g)].some(m => al(m[1]) === key)) return 'term in ' + ab.name + ' (' + u.name + ')';
  // (a weapon ability an enhancement's own words define, "**[SUPA-HAZARDOUS]:** Each time a unit is selected to shoot, …" (Supa-glowy Fing,
  // Shoota Boyz), where no list's weapon carries it from the enhancement: that enhancement)
  for(const f of Object.values(D.factions || {})) for(const d of Object.values(f.detachments || {})) for(const e of d.enhancements || []) if([...String(e.text || '').matchAll(/\n\*\*\[([^\]*]+)\](?::\*\*|\*\*:)\s/g)].some(m => al(m[1]) === key)) return d.name + ' enhancement ' + e.name;
  return undefined;
}
module.exports = { plainHeads, ruleSrcOf, naOf, derive, ruleTables, readingsOf, vocab, tidyNeeds, READING_RULES, ckHash, timing, explicitTiming, stratNeeds, ruleNeeds, canonNeeds, OWNER_RULES, NOT_TIMING, MOMENT_RULES, ACTIVITY_RULES, USED_MODIFIERS, NEEDS_RULES, TAG_RULES, BONUS_RULES, DEF_RULES };
// (the keyword-phrase readers, for verify/effects-extract.js: who a rule's sentence reaches, which targets it names)
Object.assign(module.exports, { norm, plain, prepBold, parseRun, friendlyUnit, needsOf, tokens, excluded, RUN });
