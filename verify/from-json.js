#!/usr/bin/env node
/* verify/from-json.js: a New Recruit JSON export (the owner's, verify/sources/nr-json) -> the list in data.js, with no transcription
   by hand. BSData is not read (the owner's decision, 22 Nov 2026). What it writes, and where each part comes from:

     the list        name, points, battle size, Force Disposition, detachments: the export's top-level selections
     each unit       read from the export's own selections and profiles, New Recruit's print of the list: name, role (its primary
                     category), points, copies, leader / support and the points of each part, enhancement / upgrade / Warlord, models
                     lines with their wargear, the weapons each line carries, stat rows, weapon rows (group, profile, who carries it,
                     ×N), abilities (name, tag, who), Rules line, keywords. Every value is then compared with GW's datasheet
                     (Wahapedia's page): where they differ, a rule of the list is at work (its "+" mark) or New Recruit prints
                     another value than GW (GW's is written, and declared, verify/deviations-nr.json). Its DATASHEETS row is found by
                     an id a known export has shown (data.js NR_IDS datasheets), else by its exact New Recruit name
     wording         each ability's text with its markup from the cached Wahapedia datasheet (verify/waha-words.js), found
                     by New Recruit's words; where they differ from Wahapedia's (which transcribes GW's codex), the
                     datasheet's text by the ability's name, GW's words winning: listed as a deviation to declare (the page
                     read by the shared page reader, verify/gw-order.js; verify/tables.js --write, which it ends with, gives
                     every ability the page's words, gwWords, as verify/words.js checks)
     faction rows    a faction or detachment data.js lacks: army rules (the ones the units name), detachment rule,
                     enhancements and stratagems from the Wahapedia faction page (verify/.cache/waha/<faction>.txt, the
                     codex as Wahapedia transcribes it); Force Dispositions from the detachment's heading there (verify/dispositions.js)
     labels          phases, turn, needs, tags: verify/derive.js's fixed rules, on the words just written (never by hand);
                     where derive.js cannot derive one, or its reading is not the signed-off one (verify/derive-unread.json), the label is left out and listed
     "+" marks       the rule New Recruit prints beside the profile, or data.js BUILD_INDEX marks records for that value
                     (verify/marks.js namesFor; builder.js's marks for a catalogued faction), written by verify/write-grants.js;
                     the gate step marks holds each to GW's words of the rule
     the list        of a catalogued faction (data.js has its whole catalogue): the entry builder.js builds from the export and the
                     tables, as the phone's import does (WH_BUILDER.build; one builder, docs/catalog.md), this file's source line on it;
                     this file's own reading of the list is then a check, and the run fails where the two differ. Of another faction:
                     this file's reading, until the faction's catalogue lands
   and lists everything it could not fill mechanically (verify/out/from-json-<army>.md), each marked as what a person (or
   an AI, marked as such) still writes. A stratagem's gist is such a column: it is written AI-assisted and marked
   (data.js comment "gist: AI-written").

   Usage: node verify/from-json.js <export.json> <armyId> [--write] [--compare]
     (default)  print what it would write to verify/out/from-json-<armyId>.js and the report
     --write    put the army (and any missing faction rows) into data.js, then the "+" marks and labels
     --compare  build the units of a list data.js already has from its export, and list every difference from data.js
     --emit <f> write the reading (units, new detachments, deviations, what is left to do) as JSON to <f> and stop: nothing is
                written into data.js (verify/from-bsdata.js reads a faction's whole catalogue so)
     --refs     with --write: only the list's reference sheets (hand refs, New Recruit's reference entries) go into data.js, the
                list's other units stay as data.js has them (a list not written by this file: Mucho Mutantes' Chaos Spawn)
                (the proof that the reading of an export is the reading of the PDF the list was made from) */
'use strict';
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const NR = require('./nr');
const { nm, lc, cellV, appText, textEq, splitItems } = NR;
const { lit, block, unitSrc } = require('./waha-words').writer;
const baseGuide = require('./base-guide');

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const flag = f => argv.includes(f);
const pos = argv.filter(a => !a.startsWith('--'));
if (pos.length < 2) { console.error('usage: node verify/from-json.js <export.json> <armyId> [--write] [--compare]'); process.exit(2); }
const [srcFile, armyId] = pos;
const DATA = path.join(ROOT, 'data.js');
const loadD = () => { global.window = {}; delete require.cache[DATA]; require(DATA); return window.WH_DATA; };
let D = loadD();
// (an IRONBUILT export: read through builder.js's ibNormalize, as the phone builds it, its "<model> (<choice>)" models, its choices
// exported as their weapons and its weapon spellings back in New Recruit's form)
const J = (j => /^IRONBUILT$/i.test(String((j.roster || {}).generatedBy || '').trim()) ? require('../builder.js').ibNormalize(j, D) : j)(JSON.parse(fs.readFileSync(path.resolve(srcFile), 'utf8')));
const R = J.roster, FORCE = R.forces[0];
// (IRONBUILT's export, the same BattleScribe roster JSON as New Recruit's (verify/sources/README.md, ironbuilt/): it prints a core
// ability as an Abilities profile in its own words ("Deadly Demise 1", "Feel No Pain 5+", "Stealth"), where New Recruit lists it as a
// rule; its "Invulnerable Save N+" profile is the profile's InSv and its "Modified characteristics" its own note of the values it
// shows: none is an ability of GW's datasheet)
const IRONBUILT = /^IRONBUILT$/i.test(String(R.generatedBy || '').trim());
const ibCore = n => IRONBUILT && ((D.rules[n] !== undefined && !(D.ruleSrc || {})[n]) || (D.ruleAliases || []).some(([re, k]) => re.test(n) && D.rules[k] && !(D.ruleSrc || {})[k]));
// (and its "Upgrade: <name>" profile, the Upgrade's words on the unit, and its "Enhancement: <name>" one (Monstrous Nemesis, the export of
// 18 Dec 2026): the enhancement's ability, written from data.js as every one is)
const ibNote = n => IRONBUILT && /^(?:Invulnerable Save \d\+|Modified characteristics|(?:Upgrade|Enhancement): .+)$/i.test(n);

// ---------------------------------------------------------------- small helpers
const typo = s => String(s).replace(/'/g, '’');
// a detachment's rules: `rule`, then any further ones (`moreRules`)
const detRulesOf = d => d && d.rule ? [d.rule].concat(d.moreRules || []) : [];
const slug = s => nm(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// (builder.js's: a letter's accent dropped, "Khârn" kharn)
const slugB = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const uniq = a => [...new Set(a)];
const lastId = e => String(e || '').split('::').pop();
const ptsOf = s => (s.costs || []).filter(c => c.name === 'pts').reduce((t, c) => t + (Number(c.value) || 0), 0);
const costOf = s => ptsOf(s) + (s.selections || []).reduce((t, c) => t + costOf(c), 0);
const WEAPON = ['Ranged Weapons', 'Melee Weapons'];
// (a profile of another type with a weapon's characteristics is a weapon: BSData's "C'tan Powers" profiles of the Tesseract Vault,
// which GW's datasheet prints as RANGED WEAPONS [C'TAN POWER])
const weaponShaped = p => p.typeName !== 'Unit' && ['Range', 'A', 'S', 'AP', 'D'].every(k => (p.characteristics || []).some(c => c.name === k)) && (p.characteristics || []).some(c => c.name === 'BS' || c.name === 'WS');
const isWeaponProf = p => WEAPON.includes(p.typeName) || weaponShaped(p);
const weaponKind = p => p.typeName === 'Ranged Weapons' || (!WEAPON.includes(p.typeName) && !/^melee$/i.test(((p.characteristics || []).find(c => c.name === 'Range') || {}).$text || '')) ? 'ranged' : 'melee';
const isWeaponSel = s => (s.profiles || []).some(isWeaponProf);
// (IRONBUILT puts an Upgrade in a group "Upgrades": an enhancement's, as builder.js isEnh reads it)
const isEnh = s => /^(Enhancements|Upgrades$)/.test(s.group || '');
const kidsOf = s => s.selections || [];
// BSData's text markup (^^**KEYWORD**^^, **bold**) and its stray asterisks: the plain words New Recruit prints
const plainBS = t => String(t || '').replace(/\^\^/g, '').replace(/\*\*/g, '').replace(/(^|\s)\*(?=\S)|(?<=\S)\*(?=\s|$|[.,;:])/g, '$1').replace(/\u00a0/g, ' ');
// categories of New Recruit's export that are its own bookkeeping, not keywords it prints
// (New Recruit hides them in its own lists; they sort its entries: who may lead, what an option applies to. Each is a compound of
// keywords the unit has, or a role in New Recruit's builder, never a keyword GW's datasheet prints. A category that is none of these and
// that GW's datasheet does not print is listed below as every other difference)
const NOT_KEYWORDS = new Set(['Leader', 'Support', 'Configuration', 'Uncategorised', 'Unit Champion', 'Heretic Astartes Vehicle', 'Knight Character', 'Non-Monster Character',
  'Voidfarer Character', 'Assigned Agents - Character', 'Khorne Battleline', 'Khorne non-Battleline', 'Tzeentch Battleline', 'Tzeentch non-Battleline', 'Nurgle Battleline',
  'Nurgle non-Battleline', 'Slaanesh Battleline', 'Slaanesh non-Battleline']);
const todo = [];      // what the pipeline could not fill: [{ what, where, why, filled }]
const filled = [];    // what it filled mechanically: [{ what, from }]
const devs = [];      // deviations to declare (GW over BSData / New Recruit)
const want = (where, what, why) => todo.push({ where, what, why });
// what a person (or an AI, marked as such) wrote because it cannot be filled mechanically: verify/sources/hand/<army>.json
const HANDF = path.join(ROOT, 'verify/sources/hand', armyId + '.json');
const HAND = fs.existsSync(HANDF) ? JSON.parse(fs.readFileSync(HANDF, 'utf8')) : {};
const handDone = [];
// a list with New Recruit's PDF too (verify/sources/nr/<army>.txt, which verify/nr.js checks the list against): its stat rows named as
// the PDF names them
const PDF_FIRST = fs.existsSync(path.join(ROOT, 'verify/sources/nr', armyId + '.txt'));
// bookkeeping on a row that data.js does not get (not enumerable: the writer never sees it)
const hide = (o, extra) => { for (const [k, v] of Object.entries(extra)) Object.defineProperty(o, k, { value: v, enumerable: false, writable: true }); return o; };

// ---------------------------------------------------------------- the sources: the export, GW's documents and Wahapedia's pages
// BSData is not read (the owner's decision, 22 Nov 2026: the app works from GW and Wahapedia only). The export is New Recruit's own
// print of the list; every value it shows is compared with GW's datasheet (Wahapedia's page) below, and where the two differ either a
// rule of the list is at work (a "+" mark, named by verify/marks.js namesFor: the rule New Recruit prints beside the profile, the rule
// data.js BUILD_INDEX marks records for that value) or New Recruit prints another value than GW (GW's is written, and declared).
const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/factions.json'), 'utf8'));
const MARKS = require('./marks');
const bsChecked = { selections: 0, profiles: 0, rules: 0, modified: [] };
// (the count of what the export holds for a unit)
function bsCheck(s, where) {
  bsChecked.selections++; bsChecked.profiles += (s.profiles || []).length; bsChecked.rules += (s.rules || []).length;
  for (const c of kidsOf(s)) bsCheck(c, where);
}

// ---------------------------------------------------------------- the faction
const catName = nm(FORCE.catalogueName), facName = catName.replace(/^.* - /, '');
// (IRONBUILT's catalogue name is the faction's alone, "Adeptus Custodes" for New Recruit's "Imperium - Adeptus Custodes")
let factionId = Object.keys(FJ).find(k => k[0] !== '_' && FJ[k].bsdata && nm(FJ[k].bsdata) === catName)
  || (IRONBUILT && !/ - /.test(catName) ? Object.keys(FJ).find(k => k[0] !== '_' && FJ[k].bsdata && nm(FJ[k].bsdata).replace(/^.* - /, '') === catName) : undefined);
const newFactionEntry = !factionId;
if (!factionId) factionId = slug(catName.replace(/^.* - /, ''));
// (a faction whose catalogue is committed: its lists are builder.js's, and this reading follows builder.js's forms)
const CAT_F = fs.existsSync(path.join(ROOT, 'verify/sources/catalog', factionId + '.json'));
const WAHA = (FJ[factionId] || {}).waha || factionId;
// a list of a catalogued faction (data.js has its whole catalogue) is builder.js's (below): this reading follows builder.js's ways where
// they are the list's own, so the two agree: every stats row with its ×N, the ids its names give (builder.js's slug)
const CATALOGUED = !argv.includes('--emit') && (() => { try { return require('../builder.js').catalogued(D, factionId); } catch (e) { return false; } })();
const WW = require('./waha-words')(ROOT, factionId);
// a reference entry of the export (New Recruit's "Spore Mines (Biovore)", category Reference: the profile of a unit a rule of the list
// adds to the army, 0 pts): its datasheet page is the one of its name less the bracket (Spore-Mines)
// the ability names the hand file has GW's (Wahapedia's) capitalisation for (caseNames), where it differs only in case
const caseGW = new Set((HAND.caseNames || []).map(nm));
const isRefSel = s => (s.categories || []).some(c => c.name === 'Reference');
const REF_NAMES = new Set((FORCE.selections || []).filter(isRefSel).map(s => nm(s.name)));
const refBase = n => REF_NAMES.has(nm(n)) ? nm(n).replace(/\s*\([^()]*\)$/, '') : n;
{ const a0 = WW.wahaAddress, p0 = WW.wahaPage; WW.wahaAddress = n => a0(refBase(n)); WW.wahaPage = (n, f) => p0(refBase(n), f); }
// an allied unit (its primary category New Recruit's "Allies: Imperial Agents") has its datasheet under its own faction's Wahapedia
// pages and its base size in that faction's section of GW's base size guide: sources/factions.json names the faction (the list's
// faction's "allies", as verify/import-nr.js reads them). It does not have its own faction's army rules (the owner's ruling: a unit
// taken as an ally or agent is not of the army's faction; the Nurglings in a Chaos Knights army have no Shadow of Chaos)
const ALLIES = (FJ[factionId] || {}).allies || {};
const allyOf = s => { const c = (s.categories || []).find(x => x.primary && /^Allies: /.test(nm(x.name))); return c ? nm(c.name).replace(/^Allies: /, '') : null; };
const allyByName = new Map();   // a top-level selection's name -> its ally faction's name
// (an "Allies: X" unit whose datasheet is on the list's own faction's pages, which sources/factions.json does not name as an ally, is
// the faction's own: the Ultramarines' Deathwatch Terminator Squad, "Allies: Deathwatch" in New Recruit, is Codex: Space Marines'
// (Wahapedia space-marines/Deathwatch-Terminator-Squad), with its army rules, as the faction's note says)
for (const s of FORCE.selections || []) { const a = allyOf(s); if (a && (ALLIES[a] || !WW.wahaPage(nm(s.name), factionId))) allyByName.set(nm(s.name), a); }
const pageFac = name => { const a = allyByName.get(nm(name)); return a ? ALLIES[a] || null : factionId; };
for (const a of new Set(allyByName.values())) if (!ALLIES[a]) want('faction', 'allied faction ' + a, 'name its Wahapedia faction in verify/sources/factions.json (' + factionId + '.allies), then run again');
const wahaTxtFile = path.join(ROOT, 'verify/.cache/waha', factionId + '.txt');
const wahaTxt = fs.existsSync(wahaTxtFile) ? fs.readFileSync(wahaTxtFile, 'utf8') : null;
if (!wahaTxt) want('faction', 'Wahapedia faction page', 'verify/.cache/waha/' + factionId + '.txt is missing: add the faction to verify/sources/factions.json and run sh verify/fetch.sh');

// the Wahapedia faction page in sections ("######## Name 1DP"), lines kept with their markup
const wahaSections = () => {
  const out = []; let cur = null;
  for (const line of (wahaTxt || '').split('\n')) {
    const m = /^######## (.*)$/.exec(line);
    if (m) { cur = { title: m[1].trim(), lines: [] }; out.push(cur); continue; }
    if (cur && line.trim()) cur.lines.push(line.trim());
  }
  return out;
};
const bare = t => t.replace(/\*\*/g, '').replace(/~~/g, '').trim();
// Wahapedia's bold can run over a line break ("**KA’TAH ABILITY" / "WHEN:** Your Command phase."); the app marks up each line on
// its own, so a bold run is closed at the end of its line and opened again on the next
function balanced(lines) {
  let open = false;
  return lines.map(l => { let x = (open ? '**' : '') + l; const n = (x.match(/\*\*/g) || []).length; open = n % 2 === 1; if (open) x += '**'; return x.replace(/\*\*\*\*/g, ''); });
}
// a sub-heading inside a rule, as Wahapedia draws it (<span class="hi_custom">Furor Tactics</span>): bold in the app's text, as
// Martial Ka’tah's "**Favoured Ka’tah**" (verify/derive.js reads such headings as the rule's options)
const SUBHEADS = (() => { const f = path.join(ROOT, 'verify/.cache/waha', factionId + '.html'); if (!fs.existsSync(f)) return new Set();
  return new Set([...fs.readFileSync(f, 'utf8').matchAll(/<span class="hi_custom">([^<]+)<\/span>/g)].map(m => m[1].replace(/&rsquo;|&#8217;/g, '’').trim()).filter(x => /[a-z]/.test(x))); })();   // (one in capitals stays as printed)
const ruleLines = lines => balanced(lines).map(l => !/\*\*/.test(l) && SUBHEADS.has(l.trim()) ? '**' + l.trim() + '**' : l);
// (the Necrons' Pantheon of Woe heads its enhancements "Necrodermal Binding Abilities": GW's points page lists them under ENHANCEMENTS and GW's
// updates call them so, "Pantheon of Woe Detachment, Singularity Matrix Enhancement")
const SEGHEAD = /^(Detachment Rules?|Enhancements|Necrodermal Binding Abilities|Stratagems)$/, NOTEHEAD = /^(FAQ|Errata|FAQ \/ Errata)$/;
// the names of the detachments' rules, as the page's contents list them under "Detachment Rule" (Blood Legion: Murdercall, Blood
// Tainted): a detachment can have more than one, and a rule's heading ends an Errata or FAQ spoiler before it
const DETRULEHEADS = (() => { const f = path.join(ROOT, 'verify/.cache/waha', factionId + '.html'); if (!fs.existsSync(f)) return new Set();
  const h = fs.readFileSync(f, 'utf8'), out = new Set();
  for (const m of h.matchAll(/class="cnClrInv">Detachment Rules?<\/a><\/div>((?:<div class="[^"]*\bi50\b[^"]*"[^>]*><a href="[^"]*" class="cnClrInv">[^<]+<\/a><\/div>)+)/g))
    for (const x of m[1].matchAll(/class="cnClrInv">([^<]+)</g)) out.add(x[1].replace(/&rsquo;|&#8217;/g, '’').trim());
  return out; })();
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with']);
// GW prints stratagem names in capitals; data.js in title case (texts.js compares them case-insensitively)
const titleCase = s => typo(s).toLowerCase().split(' ').map((w, i) => i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-’'])([a-z])/g, (m, a, b) => a + b.toUpperCase())).join(' ').replace(/’S\b/g, '’s');
// a detachment on the Wahapedia page: rule, enhancements, stratagems (as verify/texts.js reads them, markup kept)
function wahaDetachment(name) {
  // (by its name; else by its letters alone, GW's spelling then the detachment's name: BSData's "Shadow Keepers" is GW's Shadowkeepers)
  const squash = x => lc(x).replace(/[^a-z0-9]/g, '');
  const sec = wahaSections().find(s => lc(s.title.replace(/ \d+DP$/, '')) === lc(name)) || wahaSections().find(s => squash(s.title.replace(/ \d+DP$/, '')) === squash(name));
  if (!sec) return null;
  const dp = /(\d+)DP$/.exec(sec.title);
  const res = { dp: dp ? +dp[1] : null, rule: null, rules: [], enh: [], strats: [] };
  if (lc(sec.title.replace(/ \d+DP$/, '')) !== lc(name)) res.gwName = sec.title.replace(/ \d+DP$/, '');
  let seg = null, cur = null, note = false, field = null;
  const L = sec.lines;
  for (let i = 0; i < L.length; i++) {
    const t = L[i], b = bare(t);
    if (SEGHEAD.test(b)) { seg = /^Detachment/.test(b) ? 'rule' : /^(Enhancements|Necrodermal Binding Abilities)$/.test(b) ? 'enh' : 'strat'; cur = null; note = false; if (seg === 'rule') { res.rule = { name: null, lines: [] }; res.rules = [res.rule]; } continue; }
    // the detachment's next rule (its heading in the page's contents): it ends the spoiler before it
    if (seg === 'rule' && res.rule.name && [...DETRULEHEADS].some(x => lc(x) === lc(b)) && !res.rules.some(r => lc(r.name) === lc(b))) { res.rule = { name: b, lines: [] }; res.rules.push(res.rule); note = false; continue; }
    if (NOTEHEAD.test(b)) { note = true; continue; }
    // (the codex's preamble, "If your Army Faction is LEGIONES DAEMONICA, you can use this Daemonic Incursion Detachment rule.",
    // before the first rule or, on Wahapedia's Shadow Legion, after the mustering rule: no rule's name or words)
    if (seg === 'rule' && /^If your Army Faction is .+, you can use this .+ Detachment rules?\.$/.test(b.replace(/\*\*/g, ''))) continue;
    // (a stratagem's heading in the rule's part, with no "Stratagems" heading before it: Wahapedia's Madcap Meks (Orks) prints Vindictive
    // Artillerists between its rule's table and its Enhancements: a stratagem, as under a "Stratagems" heading)
    if (seg === 'rule' && res.rule.name && L[i + 1] && /^\dCP$/.test(bare(L[i + 1])) && L[i + 2] && /Stratagem$/.test(bare(L[i + 2])) && !/[a-z]/.test(b)) seg = 'strat';
    if (seg === 'rule') { if (note) continue; if (!res.rule.name) res.rule.name = b; else res.rule.lines.push(t); }
    else if (seg === 'enh') {
      const m = /^- (.+?)\s*(UPGRADE)?\s*(\d+) pts$/.exec(b);
      if (m) { cur = { name: m[1].trim(), upgrade: !!m[2], pts: +m[3], lines: [] }; res.enh.push(cur); note = false; continue; }
      if (cur && !note) cur.lines.push(t);
    } else if (seg === 'strat') {
      if (L[i + 1] && /^\dCP$/.test(bare(L[i + 1])) && L[i + 2] && /Stratagem$/.test(bare(L[i + 2])) && !/[a-z]/.test(b)) {
        cur = { name: b, cp: +bare(L[i + 1])[0], fields: {} }; res.strats.push(cur); field = null; i += 2; note = false; continue;
      }
      if (!cur || note) continue;
      // "**WHEN:** Your Shooting phase." / "**EFFECT:**" (its bullets on the next lines); the colon after the bold, "**EFFECT**:"
      // (Storm of Darkness, Chaos Knights)
      // (Wahapedia's "**RESTRICTION:**", one restriction, is the RESTRICTIONS field: Fury Unleashed)
      const m = /^\*\*(WHEN|TARGET|EFFECT|RESTRICTIONS?)(?::\*\*|\*\*:)\s*(.*)$/.exec(t);
      if (m) { field = m[1].toLowerCase().replace(/^restriction$/, 'restrictions'); cur.fields[field] = m[2] ? [m[2]] : []; continue; }
      // (Wahapedia's bold running on from the heading into the words, "**EFFECT: Declare a charge** with your unit.": the heading, then
      // the words with their bold, "**Declare a charge** with your unit.")
      const m2 = /^\*\*(WHEN|TARGET|EFFECT|RESTRICTIONS?):\s+(?!\*\*)(\S.*)$/.exec(t);
      if (m2) { field = m2[1].toLowerCase().replace(/^restriction$/, 'restrictions'); cur.fields[field] = ['**' + m2[2]]; continue; }
      if (field) cur.fields[field].push(t);
    }
  }
  res.rule = res.rules[0] || null;   // (its first rule)
  return res;
}
// the army rules section: rule name lines, each followed by its text (as verify/texts.js reads them)
function wahaArmyRules() {
  const sec = wahaSections().find(s => s.title === 'Army Rules');
  if (!sec) return [];
  const L = sec.lines, out = []; let cur = null;
  // (as verify/texts.js reads it: the page's contents name its army rules; a heading inside one, "Favoured Ka’tah", is not one)
  const htmlF = path.join(ROOT, 'verify/.cache/waha', factionId + '.html');
  const toc = fs.existsSync(htmlF) ? require('./waha-words').wahaArmyRuleNames(fs.readFileSync(htmlF, 'utf8')) : null;
  const isName = toc ? (i => toc.some(n => lc(n) === lc(bare(L[i])))) : i => { const t = bare(L[i]), n = L[i + 1] && bare(L[i + 1]); return t.length < 50 && /^[A-Z]/.test(t) && /[a-z]/.test(t) && !/[.:,;]/.test(t) && !/ Army Rule$/.test(t) && !/^(Errata|FAQ|Show|FAQ \/ Errata)$/.test(t) && !!n && n.length >= 35 && (!/^- /.test(n) || ruleNames.some(r => lc(r) === lc(t))); };
  for (let i = 0; i < L.length; i++) { if (isName(i)) { cur = { name: bare(L[i]), lines: [] }; out.push(cur); continue; } if (cur) cur.lines.push(L[i]); }
  // a rule's FAQ spoiler ("FAQ" / "Show" / "Q:…" / "A:" / "No."): one line "*Wahapedia FAQ: <question> <answer>*", as data.js writes
  // Wahapedia's FAQs (verify/texts.js checks it there)
  for (const r of out) {
    const k = r.lines.findIndex(l => NOTEHEAD.test(bare(l))); if (k < 0) continue;
    const faq = r.lines.splice(k).slice(1).filter(l => bare(l) !== 'Show'), qa = [];
    for (const l of faq) { const q = /^Q:\s*(.*)$/.exec(l), a = /^A:\s*(.*)$/.exec(l); if (q) qa.push({ q: q[1], a: [] }); else if (a) { if (qa.length && a[1]) qa[qa.length - 1].a.push(a[1]); } else if (qa.length) qa[qa.length - 1].a.push(l); }
    for (const x of qa) r.lines.push('*Wahapedia FAQ: ' + bare(x.q) + ' ' + x.a.map(bare).join(' ') + '*');
  }
  return out;
}

// ---------------------------------------------------------------- the list's top-level selections
const tops = FORCE.selections.filter(s => s.type === 'upgrade');
const rootsAll = FORCE.selections.filter(s => s.type !== 'upgrade');
const topNamed = n => tops.find(s => nm(s.name) === n);
const bsz = topNamed('Battle Size'), detSel = topNamed('Detachment'), dispSel = topNamed('Force Disposition');
const bsm = /^(.*?) \((\d+) Point limit\)$/.exec(nm(((bsz || {}).selections || [{}])[0].name || '')) || [];
const detNames = ((detSel || {}).selections || []).map(c => nm(c.name));
const disposition = dispSel ? nm(((dispSel.selections || [])[0] || {}).name || '') : null;
// the other top-level selections with a value ("Code Chivalric: Deed, Quality"): the list's config, as New Recruit prints it
const config = {};
for (const t of tops) {
  if (['Battle Size', 'Detachment', 'Force Disposition', 'Show/Hide Options'].includes(nm(t.name))) continue;
  if ((t.selections || []).length) config[typo(nm(t.name))] = typo(t.selections.map(c => nm(c.name)).join(', '));
}

// ---------------------------------------------------------------- faction rows data.js lacks (from Wahapedia, BSData)
let F = D.factions[factionId];
const facSrc = { armyRules: [], detachments: {} };   // what this run adds (written into data.js FACTIONS)
const DISP = require('./dispositions').byDetachment().out;
const dispOf = n => { const k = Object.keys(DISP).find(x => lc(x) === lc(n)); return k ? DISP[k] : null; };
const stripLabel = s => s;
// an enhancement's text; a weapon it gives, printed as a table ("MELEE WEAPONS / RANGE / A / WS / … / **Imperium’s Sword** / … / 3"), is
// one line "Imperium’s Sword: Melee A6 WS2+ S7 AP-3 D3 []" (as verify/texts.js reads an enhancement's weapon)
function enhText(lines) {
  const k = lines.findIndex(l => /^(MELEE|RANGED) WEAPONS$/.test(bare(l)));
  if (k < 0) return balanced(lines).join('\n');
  const heads = []; let j = k + 1;
  while (j < lines.length && /^(RANGE|A|BS|WS|S|AP|D)$/.test(bare(lines[j]))) heads.push(bare(lines[j++]));
  const name = bare(lines[j] || ''); j++;
  if (bare(lines[j] || '') === name) j++;
  // (Wahapedia prints the name and the weapon's keywords on one line, "Da Gobshot Thunderbuss LETHAL HITS: non-MONSTER/VEHICLE RAPID
  // FIRE 6": the keywords from the first weapon ability the app's weapons have, each up to the next, "[LETHAL HITS: non-MONSTER/VEHICLE,
  // RAPID FIRE 6]")
  const kwBase = new Set(); for (const S of Object.values(D.datasheets || {})) for (const r of (S.ranged || []).concat(S.melee || [])) for (const k of r.kw || []) kwBase.add(k.replace(/^ANTI-.*$/, 'ANTI-').replace(/(?::.*|\s+[\dD+-][^\s]*)$/, '').trim());
  // (and a weapon ability the enhancement defines below the weapon, "**[BLINDING LIGHT]**: In your Shooting phase, …")
  for (const l of lines) for (const m of bare(l).matchAll(/^\[([A-Z][A-Z0-9 -]+)\]:/g)) kwBase.add(m[1].trim());
  const toks = name.split(/\s+/), baseAt = i => { if (/^ANTI-/.test(toks[i])) return 1; for (let n = 3; n >= 1; n--) if (i + n <= toks.length && kwBase.has(toks.slice(i, i + n).join(' ').replace(/:$/, ''))) return n; return 0; };
  const at = toks.findIndex((t, i) => i > 0 && baseAt(i)), kws = [];
  for (let i = at; at > 0 && i < toks.length;) { const n = baseAt(i) || 1, w = toks.slice(i, i + n); i += n; while (i < toks.length && !baseAt(i)) w.push(toks[i++]); kws.push(w.join(' ')); }
  const nameKw = at > 0 ? toks.slice(0, at).join(' ') : name;
  const vals = lines.slice(j, j + heads.length).map(bare);
  if (heads.length !== 6 || vals.length !== 6) return balanced(lines).join('\n');
  const v = Object.fromEntries(heads.map((h, i) => [h, vals[i]])), sk = v.BS !== undefined ? 'BS' : 'WS';
  const line = typo(nameKw) + ': ' + v.RANGE + ' A' + v.A + ' ' + sk + v[sk] + ' S' + v.S + ' AP' + v.AP + ' D' + v.D + ' [' + kws.join(', ') + ']';
  return balanced(lines.slice(0, k)).concat([line], balanced(lines.slice(j + heads.length))).join('\n');
}
const dispDevs = [];   // detachments whose Force Dispositions come from Wahapedia (none in BSData at the pin)
function wahaDispositions(name) {
  const f = path.join(ROOT, 'verify/.cache/waha', factionId + '.html'); if (!fs.existsSync(f)) return [];
  const h = fs.readFileSync(f, 'utf8'), anchor = nm(name).replace(/['’]/g, '-').replace(/\s+/g, '-');
  const i = h.indexOf('id="' + anchor + '"'); if (i < 0) return [];
  const j = h.indexOf('class="outline_header"', h.indexOf('>', i) + 1), seg = h.slice(i, j > 0 ? j : i + 20000);
  return uniq([...seg.matchAll(/title="Force Disposition: ([^"]+)"/g)].map(m => m[1].trim()));
}
// (the detachments the faction's catalogue file added, its detachmentRows: read again from their sources in --emit, read or not)
const CAT_DETS = new Set((() => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/catalog', factionId + '.json'), 'utf8')).detachmentRows || {}); } catch (e) { return []; } })());
const detIds = detNames.map(n => {
  // (by GW's name, or the name BSData and New Recruit spell, nr)
  // (in --emit, a detachment a faction catalogue added, aiStatus 'not-read', is read again from its sources: verify/from-bsdata.js writes it)
  const have = F && Object.keys(F.detachments).find(k => (lc(F.detachments[k].name) === lc(n) || (F.detachments[k].nr && lc(F.detachments[k].nr) === lc(n)) || (F.detachments[k].waha && lc(F.detachments[k].waha) === lc(n))) && !(argv.includes('--emit') && (F.detachments[k].aiStatus === 'not-read' || CAT_DETS.has(k))));
  if (have) return have;
  const W = wahaDetachment(n), id = slug(W && W.gwName || n);
  if (!W) { want('detachment ' + n, 'rule, enhancements, stratagems', 'not on the Wahapedia faction page'); return id; }
  const det = { name: typo(W.gwName || n) };
  // (GW's name where BSData and New Recruit spell it otherwise, by more than case: theirs as nr, as for an enhancement)
  if (W.gwName) { det.nr = typo(n); filled.push({ what: 'detachment ' + n + ': GW’s name ' + W.gwName, from: 'the Wahapedia faction page’s heading (BSData and New Recruit: ' + n + ')' }); }
  const dsp = dispOf(n);
  if (dsp) det.dispositions = dsp;
  else {
    // none in BSData at the pin (Deathwatch Support is an unfinished entry there): the ones the Wahapedia faction page shows for the
    // detachment ("Force Disposition: Disruption"), GW's, declared as a deviation
    const wd = wahaDispositions(n);
    if (wd.length) { det.dispositions = wd; dispDevs.push({ detachment: typo(n), app: wd }); filled.push({ what: 'dispositions of ' + n + ': ' + wd.join(', '), from: 'Wahapedia ' + factionId + '.html (the detachment’s "Force Disposition" marks); BSData at the pin has none' }); }
    else want('detachment ' + n, 'dispositions', 'not found in BSData or on the Wahapedia page');
  }
  det.dp = W.dp;
  // its rules: the first is `rule`, any further ones `moreRules` (Blood Legion's Blood Tainted after Murdercall)
  const ruleOf = (WR, i) => {
    const r = { name: typo(WR.name) };
    r.text = ruleLines(WR.lines).join('\n');
    return r;
  };
  det.rule = ruleOf(W.rules[0], 0);
  if (W.rules.length > 1) det.moreRules = W.rules.slice(1).map((r, i) => ruleOf(r, i + 1));
  det.enhancements = W.enh.map(e => {
    // "Memento Moritoi (one per army)": GW's name with its limit; BSData and New Recruit name it without (nr: their spelling)
    const lim = /^(.*?) \((one per army)\)$/i.exec(e.name);
    const o = { name: typo(lim ? lim[1] : e.name) };
    if (lim) o.limit = lim[2][0].toUpperCase() + lim[2].slice(1);
    o.pts = e.pts; if (e.upgrade) o.upgrade = true;
    o.text = enhText(e.lines);
    return o;
  });
  det.stratagems = W.strats.map(s => {
    const o = { id: slug(s.name) };
    // the hand file's columns for it (verify/sources/hand/<army>.json gists): its gist and GW's FAQ on it (note); its footnote (mod) and
    // When targeted line (def) are retired, BOXES has them
    const h0 = (HAND.gists || {})[id + '/' + o.id] || {};
    Object.assign(o, { gist: null, name: titleCase(s.name), cp: s.cp });
    for (const f of ['when', 'target', 'effect', 'restrictions']) if (s.fields[f]) o[f] = balanced(s.fields[f]).join('\n');
    // the gist is the app's own words: from verify/sources/hand/<army>.json, written by hand (AI-assisted, marked there)
    const h = (HAND.gists || {})[id + '/' + o.id];
    if (h) { o.gist = h.gist; if (h.gistOf) { const rest = Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'id' && k !== 'gist')); Object.keys(rest).forEach(k => delete o[k]); o.gistOf = h.gistOf; Object.assign(o, rest); } handDone.push({ what: 'gist of ' + o.name + ' (' + n + ')', by: h.by, text: h.gist }); }
    else want('stratagem ' + o.name + ' (' + n + ')', 'gist', 'a one-line summary is the app’s own words: write it in verify/sources/hand/' + armyId + '.json (gists), marked by whom');
    // (GW's FAQ on it from the Faction Pack, labelled as the pack's: the hand file's note, after the gist as data.js has notes)
    if (h0.note) { const ks = Object.keys(o), at = ks.indexOf(o.gistOf ? 'gistOf' : 'gist') + 1, rest = Object.fromEntries(ks.slice(at).map(k => [k, o[k]])); ks.slice(at).forEach(k => delete o[k]); o.note = h0.note; Object.assign(o, rest); handDone.push({ what: 'note of ' + o.name + ' (' + n + ')', by: 'hand (Claude)', text: h0.note }); }
    return o;
  });
  // GW's words where Wahapedia's transcription differs (verify/sources/hand/<army>.json fixes: { at: '<detachment>/<rule|enhancement|stratagem>/<name>',
  // field, from, to, why }): each must match exactly once
  for (const fx of (HAND.fixes || []).filter(x => x.at.split('/')[0] === id)) {
    const [, kind, nm0] = fx.at.split('/'), row = kind === 'rule' ? det.rule : (kind === 'enhancement' ? det.enhancements : det.stratagems).find(x => lc(x.name) === lc(nm0));
    const v = row && row[fx.field];
    if (!v || v.split(fx.from).length !== 2) { want('detachment ' + n, 'hand file fix ' + fx.at + ' ' + fx.field, 'its words "' + fx.from + '" are not there exactly once'); continue; }
    row[fx.field] = v.replace(fx.from, fx.to); handDone.push({ what: 'GW’s words in ' + fx.at + ' ' + fx.field + ': "' + fx.to + '"', by: 'hand (Claude)', text: fx.why });
  }
  filled.push({ what: 'detachment ' + n + ': rule' + (det.moreRules ? 's ' : ' ') + [det.rule].concat(det.moreRules || []).map(r => r.name).join(', ') + ', ' + det.enhancements.length + ' enhancements, ' + det.stratagems.length + ' stratagems, ' + W.dp + 'DP', from: 'Wahapedia ' + factionId + '.txt (' + n + ' ' + W.dp + 'DP); dispositions from BSData' });
  facSrc.detachments[id] = det;
  return id;
});

// (a detachment data.js already has, from an earlier run: its dispositions from Wahapedia are declared again)
for (const id of detIds) {
  const det = F && F.detachments[id];
  if (!det || dispOf(det.name) || !(det.dispositions || []).length || dispDevs.some(x => x.detachment === det.name)) continue;
  const wd = wahaDispositions(det.name);
  if (JSON.stringify(wd) === JSON.stringify(det.dispositions)) dispDevs.push({ detachment: det.name, app: wd });
}
// ---------------------------------------------------------------- units
const enhAll = () => Object.values(Object.assign({}, F ? F.detachments : {}, facSrc.detachments)).flatMap(d => d.enhancements || []);
// (BSData names an UPGRADE enhancement with its kind: "Furious Assault (Upgrade)")
// (an enhancement New Recruit and BSData spell otherwise than GW, not by case alone: the hand file's spellings, { "<their name>":
// { gw: "<GW's name>", why } }: "Instinctive Defense" for GW's "Instinctive Defence")
const enhSpelt = n => { const h = (HAND.spellings || {})[nm(n).replace(/\s*\((?:Upgrade|Enhancement)\)$/i, '')]; return h ? h.gw : null; };
// (an Upgrade: its row's mark, or GW's Faction Pack heading "<NAME> UPGRADE", BUILD_INDEX.upgrades, as builder.js reads it: Synaptoprescience)
const isUpgradeE = e => !!e.upgrade || !!(((D.buildIndex || {}).upgrades || {})[e.name]);
const enhOfName = n => { const b = nm(n).replace(/\s*\((?:Upgrade|Enhancement)\)$/i, ''), g = enhSpelt(n); return enhAll().find(e => [e.name, e.nr].filter(Boolean).some(x => lc(x) === lc(n) || lc(x) === lc(b) || (g && lc(x) === lc(g)))); };
const ROLES = ['Epic Hero', 'Character', 'Battleline', 'Dedicated Transport', 'Infantry', 'Mounted', 'Beast', 'Swarm', 'Vehicle', 'Monster', 'Fortification'];
const byId = new Map(rootsAll.map(s => [s.id, s]));
const leadsTo = new Map();
for (const s of rootsAll) for (const a of s.associations || []) if (a.type === 'outgoing' && a.action === 'group' && byId.has(a.to)) leadsTo.set(s, { body: byId.get(a.to), support: a.name === 'Supporting' });
const groups = [];
for (const s of rootsAll) if (!leadsTo.has(s)) groups.push({ chars: [], body: s, at: rootsAll.indexOf(s) });
for (const [s, l] of leadsTo) { const g = groups.find(x => x.body === l.body); if (g) g.chars.push({ s, support: l.support }); else want(nm(s.name), 'leader attachment', 'what it leads is not a unit of the list'); }
for (const g of groups) { g.chars.sort((a, b) => rootsAll.indexOf(a.s) - rootsAll.indexOf(b.s)); g.at = Math.min(g.at, ...g.chars.map(c => rootsAll.indexOf(c.s))); }
// a reference sheet the export has no entry for (verify/sources/hand/<army>.json refs: { entry, ref }): GW's datasheet of models a rule
// of the list adds (the Pink Horrors' Blue Horrors datasheet, "use the BLUE HORRORS datasheet for this unit"), built from the BSData root
// entry of that name as the export would carry it: one model of each model entry with its weapons, its profiles and rules (what
// GW's datasheet does not print is left out below, as for every unit)
// (such a sheet is kept as data.js has it, KEPT_REFS below: no export holds it, and its facts are its DATASHEETS row's, which the gate's
// numbers, keywords, words and bases steps hold to GW's datasheet page as every row; a new one is written from GW's datasheet as a
// catalogue row, verify/from-waha.js)
const refHands = (HAND.refs || []).filter(h => h.entry);
const KEPT_REFS = (HAND.refs || []).filter(h => h.entry || (h.of && refHands.some(x => x.entry === h.of))).map(h => ({ h, id: ((HAND.refIds || {})[h.entry || h.name]) || slug(h.entry || h.name) }));

// the selections of a part, depth first: model selections, wargear, weapons, enhancement, Warlord
const dfs = (s, f, d = 0) => { f(s, d); for (const c of kidsOf(s)) dfs(c, f, d + 1); };
// the models of a part: a model-type root is its own model; else every model selection below it (not inside a model)
function modelsOf(part) {
  if (part.type === 'model') return [part];
  const out = []; const walk = s => { for (const c of kidsOf(s)) { if (c.type === 'model') out.push(c); else walk(c); } }; walk(part); return out;
}
const weaponProfiles = s => (s.profiles || []).filter(isWeaponProf);
// a weapon profile as New Recruit names it (NR.nrWeapon), read the way verify/bsdata.js reads BSData's: a "➤" profile with no
// "Group - profile" of its own is a profile of its selection ("Melta rifle": "➤ Melta Rifle", "➤ Melta Rifle HUNTER:Monster/Vehicle";
// "Gauntlets of Ultramar": "➤ Gauntlets of Ultramar (Overhead Smash)", whose bracket is part of its name); a profile named
// "… HUNTER:Monster/Vehicle" is the one used against MONSTER/VEHICLE units (hunter)
function weaponOf(prof, sel) {
  const w = NR.nrWeapon({ name: prof.name }, []);
  // (a bracket that names no rule, ability, enhancement or selection of the export and no rule of the faction is part of the weapon's
  // name, "Gauntlets of Ultramar (Overhead Smash)"; one that does is the rule New Recruit prints beside the profile, a "+" mark's)
  if (w.parens.length) { const keep = w.parens.filter(x => !knownRuleName(x)); if (keep.length) { w.name += keep.map(x => ' (' + x + ')').join(''); w.parens = w.parens.filter(x => !keep.includes(x)); } }
  if (!w.group && /^\s*➤/.test(prof.name) && sel && weaponProfiles(sel).length > 1) w.group = nm(sel.name);
  if (/\bHUNTER:\s*\S/i.test(w.name)) w.hunter = true;
  return w;
}
// the names a bracket after a profile's name can be a rule by: every rule, ability and selection of the export, every rule and
// enhancement of the faction in data.js
let KNOWN_ = null;
function knownRuleName(x) {
  if (!KNOWN_) { KNOWN_ = new Set(); const add = n => { const t = lc(nm(n)); KNOWN_.add(t); KNOWN_.add(t.replace(/\s*\([^()]*\)$/, '')); };
    const walk = s0 => { add(s0.name); for (const r of s0.rules || []) add(r.name); for (const pr of s0.profiles || []) if (!isWeaponProf(pr) && pr.typeName !== 'Unit') add(pr.name); kidsOf(s0).forEach(walk); };
    (FORCE.selections || []).forEach(walk);
    const F0 = D.factions[factionId]; if (F0) { for (const r of F0.armyRules || []) add(r.name); for (const d0 of Object.values(F0.detachments || {})) { add(d0.name); for (const r of detRulesOf(d0)) add(r.name); for (const e of d0.enhancements || []) add(e.name); for (const st of d0.stratagems || []) add(st.name); } } }
  // (New Recruit prints several rules in one bracket, "(Supa-glowy Fing, More Dakka, Dakka! Dakka! Dakka!)")
  return KNOWN_.has(lc(nm(x))) || (/, /.test(x) && nm(x).split(/,\s+/).every(y => KNOWN_.has(lc(y))));
}
// one model's (or a model-type root's) gear: weapons (with how many each model carries) and other wargear (named on its line)
function gearOf(m, perModel) {
  const weapons = [], wargear = [];
  // (a selection's number is the total below its parent: four Prosecutors carry "4" Boltguns)
  const walk = s => {
    for (const c of kidsOf(s)) {
      if (c.type === 'model') continue;
      const n = Number(c.number) || 0;
      // (an enhancement that gives a weapon, Da Gobshot Thunderbuss, is the model's weapon: on its gear line)
      if (nm(c.name) === 'Warlord' || (isEnh(c) && !isWeaponSel(c))) continue;
      if (isWeaponSel(c)) {
        // a weapon with a ranged and a melee profile is one weapon; a "➤ Group - profile" set is its group
        const names = uniq(weaponProfiles(c).map(p => { const w = weaponOf(p, c); return w.group || w.name; }));
        for (const w of names) for (let k = 0; k < Math.round(n / perModel); k++) weapons.push(typo(w));
      } else if (kidsOf(c).some(isWeaponSel)) bundles.push(c);   // a bundle of weapons: its weapons, after the others
      else wargear.push(typo(nm(c.name)));
    }
  };
  const bundles = [];
  walk(m);
  const own = weapons.splice(0);
  for (const b of bundles) walk(b);
  // New Recruit names a weapon once with its count ("2x Combi-bolter"): the same weapon together, in first-seen order
  const grouped = xs => uniq(xs).flatMap(w => xs.filter(x => x === w));
  return { weapons: grouped(own).concat(grouped(weapons)), wargear };
}
// the datasheet's WARGEAR OPTIONS: "1 model can be equipped with 1 Vexilla" / "1 Tzaangor not equipped with a herd banner can be
// equipped with 1 brayhorn": who ('model' or the model's name) can take one of that wargear, else null
function oneModelCan(part, item) {
  const pg = WW.wahaPage(nm(part.name), pageFac(part.name)); if (!pg) return null;
  const t = nm(pg.P.s);
  const m = new RegExp('\\b1 ([A-Z][\\w’\' -]*?|model)(?: not equipped with [^.]*?)? can be equipped with 1 ' + nm(item).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').exec(t);
  return m ? (lc(m[1]) === 'model' ? 'model' : m[1]) : null;
}
// the models GW's UNIT COMPOSITION says carry a weapon no model of the list has yet ("Every Blue Horror added to this unit using the
// Split ability is equipped with: Coruscating Blue Flames; blue claws."): "Blue Horrors added by Split"
function carrierOf(part, weapon) {
  const pg = WW.wahaPage(nm(part.name), pageFac(part.name)); if (!pg) return null;
  const w = lc(nm(weapon).replace(/\s*\(ref\. only\)$/i, ''));
  for (const m of nm(pg.P.s).matchAll(/\bEvery ([A-Z][\w’' ]*?) added to this unit using the ([\w’' ]+?) ability is equipped with:\s*([^.]+)\./g))
    if (m[3].split(/\s*;\s*/).some(x => lc(x.trim()) === w)) return m[1].trim() + 's added by ' + m[2].trim();
  return null;
}
function buildGroup(g, k) {
  const parts = g.chars.map(c => c.s).concat([g.body]);
  const named = parts.length > 1;
  const partName = p => typo(nm(p.name));
  const where = parts.map(partName).join(' + ');
  parts.forEach(p => bsCheck(p, where));
  const first = parts[0];
  const u = { id: null, name: partName(first), role: ((first.categories || []).find(c => c.primary) || {}).name || null };
  const pts = parts.reduce((t, p) => t + costOf(p), 0);
  u.pts = pts;
  if (named) u.ptsNote = costOf(first) + g.chars.slice(1).map(c => ' + ' + partName(c.s) + ' ' + costOf(c.s)).join('') + ' + ' + partName(g.body) + ' ' + costOf(g.body);
  // enhancement (an UPGRADE is the bodyguard's), Warlord
  let enhancement = null, upgrade = null, warlord = false, enhOn = null, warlordOn = null;
  parts.forEach((p, i) => dfs(p, s => {
    if (isEnh(s)) { const e = enhOfName(nm(s.name)); const n = typo(e ? e.name : nm(s.name));
      // (New Recruit's and BSData's spelling where it differs from GW's: "Bane-forged weapons" for "Bane-Forged Weapons", nr)
      const spelt = typo(nm(s.name).replace(/\s*\((?:Upgrade|Enhancement)\)$/i, ''));
      if (e && spelt !== e.name && !e.nr && Object.values(facSrc.detachments).some(d => d.enhancements.includes(e))) { const o = Object.assign({ name: e.name, nr: spelt }, e); Object.keys(e).forEach(k => delete e[k]); Object.assign(e, o); filled.push({ what: 'nr ' + e.name + ': ' + spelt, from: 'the export’s selection name (New Recruit’s and BSData’s spelling)' }); } if (e && e.upgrade) upgrade = n; else { enhancement = n; if (i > 0 && i < parts.length - 1) enhOn = partName(p); } if (!e) want(where, 'enhancement ' + s.name, 'not an enhancement of the list’s detachments'); }
    if (nm(s.name) === 'Warlord' && s.type === 'upgrade') { warlord = true; if (i > 0 && i < parts.length - 1) warlordOn = partName(p); }
  }));
  if (enhancement) u.enhancement = enhancement;
  if (enhOn) u.enhOn = enhOn;
  if (upgrade) u.upgrade = upgrade;
  if (warlord) u.warlord = true;
  if (warlordOn) u.warlordOn = warlordOn;
  if (named) { u.leads = partName(g.body); if (g.chars[0].support) u.support = true; if (g.chars.length > 1) u.also = g.chars.slice(1).map(c => Object.assign({ name: partName(c.s) }, c.support ? { support: true } : {})); }
  // models lines and their gear; wargear on the unit itself (no model's) is `unplaced`
  const models = [], gear = [], unplaced = [], assoc = [];
  for (const p of parts) {
    const lines = [];   // this part's models lines: { n, name, wargear, weapons }
    for (const m of modelsOf(p)) {
      const n = m === p ? 1 : Number(m.number) || 1;
      const { weapons, wargear } = gearOf(m, n);
      // (IRONBUILT: a unit of one model printed as a model selection of the unit's own name, "Biovores", its profile the model's: "Biovore")
      const up = IRONBUILT && m === p ? (m.profiles || []).filter(x => x.typeName === 'Unit') : [];
      lines.push({ n, name: typo(nm(up.length === 1 ? up[0].name : m.name)), wargear, weapons, sel: m });
    }
    if (p.type !== 'model') for (const c of kidsOf(p)) if (c.type !== 'model' && !isEnh(c) && nm(c.name) !== 'Warlord' && !kidsOf(c).some(x => x.type === 'model')) {
      if (isWeaponSel(c)) {
        const ws = uniq(weaponProfiles(c).map(p2 => { const w = weaponOf(p2, c); return w.group || w.name; })).map(typo);
        // (a weapon upgrade on the unit the export associates with a model selection, one each: that models line's weapons, as for
        // wargear below; Pubstomper's Hellfyre missile racks on the Scarab Occult Terminators w/ soulreaper cannon)
        const kw = Number(c.number) || 1, toW = (c.associations || []).filter(a => a.type === 'outgoing').map(a => lines.find(l => l.sel && l.sel.id === a.to)).find(Boolean);
        if (toW && kw === toW.n) { toW.weapons.push(...ws); for (const w of ws) assoc.push({ gear: w, model: toW.name }); continue; }
        for (const w of ws) unplaced.push(w); continue;
      }
      // wargear the datasheet gives one model ("1 model can be equipped with 1 Vexilla", WARGEAR OPTIONS): when exactly one
      // models line of such models has more of them, that one model is a line of its own with it, as New Recruit's PDF prints
      // it ("1× Allarus Custodian (Vexilla)"); else no models line can be said to carry it (unplaced)
      const k = Number(c.number) || 1;
      // (an upgrade on the unit associated with one of its model selections, the export's "associations": that model's, as New Recruit
      // carries it: Khârn's Berzerkers' Icon of Khorne on the Khorne Berzerker Champion, Pubstomper's Icon of Flame on the Rubric Marine
      // w/ soulreaper cannon; of a line of several models, one model of it on a line of its own)
      const to = (c.associations || []).filter(a => a.type === 'outgoing').map(a => lines.find(l => l.sel && l.sel.id === a.to)).find(Boolean);
      if (to) {
        assoc.push({ gear: typo(nm(c.name)), model: to.name });
        if (to.n > k) { to.n -= k; to.splits = (to.splits || 0) + 1; lines.splice(lines.indexOf(to) + to.splits, 0, { n: k, name: to.name, wargear: to.wargear.concat(typo(nm(c.name))), weapons: to.weapons.slice() }); }
        else to.wargear.push(typo(nm(c.name)));
        continue;
      }
      const who = oneModelCan(p, nm(c.name));
      const can = who ? lines.filter(l => l.n > k && (who === 'model' || lc(l.name).startsWith(lc(who)))) : [];
      if (can.length === 1) { const l = can[0]; l.n -= k; l.splits = (l.splits || 0) + 1; lines.splice(lines.indexOf(l) + l.splits, 0, { n: k, name: l.name, wargear: l.wargear.concat(typo(nm(c.name))), weapons: l.weapons.slice() }); }
      else unplaced.push(typo(nm(c.name)));
    }
    for (const l of lines) { models.push(l.n + '× ' + l.name + (l.wargear.length ? ' (' + l.wargear.join(', ') + ')' : '')); gear.push(l.weapons); }
  }
  // stat rows: one per profile, with how many models carry it
  const stats = [];
  for (const p of parts) {
    const rows = [];
    // (IRONBUILT prints no InSv on a profile: its "Invulnerable Save N+" profile on the part, else none, "–")
    const ibInv = IRONBUILT ? (() => { let v = null; dfs(p, x => { for (const q of x.profiles || []) { const m = /^Invulnerable Save (\d)\+$/i.exec(nm(q.name)); if (m) v = m[1] + '+'; } }); return v || '–'; })() : null;
    const add = (prof, n, onUnit) => {
      const s = NR.nrStatName(prof.name, []), ch = Object.fromEntries(prof.characteristics.map(c => [c.name, c.$text || '']));
      if (IRONBUILT && ch.InSv === undefined) ch.InSv = ibInv;
      // (BSData's "Blue/Brimstone Horror (ref. only)": a profile GW's datasheet prints for models a rule adds later (the Pink Horrors'
      // Split), named as New Recruit names it)
      if (s.parens.includes('ref. only')) s.name += ' (ref. only)';
      const row = { name: typo(s.name), M: cellV(ch.M), T: cellV(ch.T), Sv: cellV(ch.Sv), W: cellV(ch.W), Ld: cellV(ch.LD), OC: cellV(ch.OC), InSv: cellV(ch.InSv), base: cellV(ch.Base).replace(/(\d)x(\d)/g, '$1×$2') };
      const same = rows.find(r => JSON.stringify(Object.assign({}, r.row, { name: 0 })) === JSON.stringify(Object.assign({}, row, { name: 0 })) && r.row.name === row.name);
      if (same) { same.n += n; same.sel++; } else rows.push({ row, n, pid: prof.id, sel: 1, onUnit, parens: s.parens.filter(x => x !== 'ref. only') });
    };
    // (a profile on the unit itself is every model's that has none of its own, as verify/bsdata.js counts)
    const own = s => (s.profiles || []).some(x => x.typeName === 'Unit');
    dfs(p, s => { for (const prof of s.profiles || []) if (prof.typeName === 'Unit') add(prof, s.type === 'unit' ? modelsOf(s).filter(m => !own(m)).reduce((t, m) => t + (Number(m.number) || 1), 0) || 1 : s.type === 'model' && s !== p ? Number(s.number) || 1 : 1, s.type === 'unit'); });
    // (a profile on the unit's own entry, every model's: New Recruit prints it with no count, "Goremongers", as the app's lists first
    // imported from its PDF have it; the app counts its models from the models lines, verify/render.js rowCounts)
    // (IRONBUILT: a datasheet of one profile whose profile it names otherwise, "Venomthrope" for GW's "Venomthropes": the row's profile, as
    // builder.js reads it)
    if (IRONBUILT && rows.length === 1) { const R1 = Object.values(D.datasheets || {}).filter(S => S.faction === factionId && lc(S.name) === lc(nm(p.name)));
      if (R1.length === 1 && (R1[0].stats || []).length === 1 && lc(R1[0].stats[0].name) !== lc(rows[0].row.name)) rows[0].row.name = R1[0].stats[0].name; }
    for (const r of rows) stats.push(hide(Object.assign({}, r.row, { name: r.row.name + (r.n > 1 && !(r.onUnit && r.sel === 1 && PDF_FIRST && !CATALOGUED) ? ' ×' + r.n : '') }), { _pid: r.pid, _part: p, _base: r.row.name, _parens: r.parens }));
  }
  // weapon rows: every profile, depth first, with the number of models carrying it
  const kinds = { ranged: [], melee: [] };
  for (const p of parts) {
    const seen = new Map();
    const walk = s => {
      for (const c of kidsOf(s)) {
        const n = Number(c.number) || 0;
        if (c.type === 'model') { walk(c); continue; }
        for (const prof of weaponProfiles(c)) {
          const kind = weaponKind(prof);
          const w = weaponOf(prof, c), ch = Object.fromEntries(prof.characteristics.map(x => [x.name, x.$text || '']));
          const o = {};
          if (w.group) o.group = typo(w.group); else o.name = typo(w.name);
          // New Recruit marks the profiles you pick one of with "➤"; a ranged group without it fires every profile (verify/choice.js)
          // (IRONBUILT marks no profile to pick, New Recruit's "➤": the DATASHEETS row's, GW's datasheet as Wahapedia prints it)
          const rowFire = () => { const R1 = Object.values(D.datasheets || {}).filter(S => S.faction === factionId && lc(S.name) === lc(nm(p.name))); return R1.length === 1 && (R1[0].ranged || []).some(x => lc(x.group || '') === lc(w.group) && lc(x.name) === lc(w.name) && x.fireAll); };
          if (kind === 'ranged' && w.group && (IRONBUILT ? rowFire() : !/^\s*➤/.test(prof.name))) o.fireAll = true;
          if (named) o.who = partName(p);
          if (w.group) o.name = typo(w.name);
          if (w.hunter) o.hunter = true;
          o.range = cellV(ch.Range); o.A = cellV(ch.A); o[kind === 'ranged' ? 'BS' : 'WS'] = cellV(ch.BS || ch.WS); o.S = cellV(ch.S); o.AP = cellV(ch.AP); o.D = cellV(ch.D);
          // (each weapon ability once, as GW's datasheet prints it: New Recruit repeats one a rule of the list gives a weapon that has it
          // already, Hunter’s Eye's IGNORES COVER on the heavy flamer: "Ignores Cover, Torrent, Ignores Cover")
          // (a catalogued faction's list: as builder.js writes it, GW's capitals with "non-" in lower case, "SUSTAINED HITS 1: non-MONSTER/VEHICLE")
          o.kw = uniq(splitItems(ch.Keywords || '').map(nm).filter(Boolean).map(x => CAT_F ? x.toUpperCase().replace(/\bNON-/g, 'non-') : x.replace(/^[^:]+/, y => y.toUpperCase())));
          if (isEnh(c)) o.enh = true;
          const key = kind + '|' + JSON.stringify(o);
          if (seen.has(key)) seen.get(key).n += n; else { const r = { kind, o, n, pid: prof.id, parens: w.parens }; seen.set(key, r); }
        }
        walk(c);
      }
    };
    // (the weapon profiles of the unit itself, carried by no model yet: BSData's "Coruscating Blue flames (ref. only)", the weapons GW's
    // Pink Horrors datasheet gives the Blue and Brimstone Horrors its Split adds; as New Recruit names them, one each)
    // (only those: no model carries them, and GW's UNIT COMPOSITION names the models that will, "Every Blue Horror added to this unit
    // using the Split ability is equipped with: Coruscating Blue Flames; blue claws." (carrier), so they are on no models line)
    const refOnly = p.type === 'unit' ? weaponProfiles(p).filter(x => /\(ref\. only\)/i.test(x.name)) : [];
    if (refOnly.length) walk({ selections: [Object.assign({}, p, { selections: [], number: 1, profiles: refOnly })] });
    walk(p);
    for (const r of seen.values()) {
      const o = Object.assign({}, r.o);
      // data.js order: group, who, n, name, hunter, values (a profile); name, who, n, values (a weapon)
      if (/\(ref\. only\)/i.test(o.name || o.group || '')) { const c = carrierOf(p, o.group || o.name); if (c) o.carrier = c; else want(nm(p.name) + ' · ' + (o.group || o.name), 'carrier', 'a "(ref. only)" weapon no UNIT COMPOSITION sentence of GW’s datasheet gives to models'); }
      const ord = o.group ? ['group', 'fireAll', 'who', 'carrier', 'n', 'name', 'hunter', 'enh'] : ['name', 'who', 'carrier', 'n', 'hunter', 'enh'];
      const row = {}; if (r.n > 1) o.n = r.n;
      for (const k of ord) if (o[k] !== undefined) row[k] = o[k];
      for (const k of ['range', 'A', 'BS', 'WS', 'S', 'AP', 'D', 'kw']) if (o[k] !== undefined) row[k] = o[k];
      kinds[r.kind].push(hide(row, { _pid: r.pid, _part: p, _parens: r.parens })); }
  }
  // abilities: every Abilities profile (and other ability tables, by their type), depth first; the enhancement's from data.js
  const abilities = [];
  for (const p of parts) {
    const tables = new Map();
    dfs(p, s => { for (const prof of s.profiles || []) if (prof.typeName !== 'Unit' && !isWeaponProf(prof)) { if (!tables.has(prof.typeName)) tables.set(prof.typeName, []); tables.get(prof.typeName).push({ prof, sel: s }); } });
    const ordered = [...(tables.get('Abilities') || []).map(x => ['Abilities', x]), ...[...tables].filter(([t]) => t !== 'Abilities').flatMap(([t, xs]) => xs.map(x => [t, x]))];
    const seenAb = new Set();
    for (const [table, { prof, sel }] of ordered) {
      // BSData's Leader / Support ability (which units it attaches to) is the app's rule of that name, as on New Recruit's sheet
      if (table === 'Abilities' && /^(Leader|Support)$/.test(nm(prof.name))) continue;
      // (IRONBUILT: a core ability is the part's rule, on its Rules line as New Recruit's export lists it; its own notes are none)
      if (table === 'Abilities' && ibNote(nm(prof.name))) continue;
      if (table === 'Abilities' && ibCore(nm(prof.name))) { if (!Object.prototype.hasOwnProperty.call(sel, '_ibRules')) Object.defineProperty(sel, '_ibRules', { value: [], enumerable: false }); if (!sel._ibRules.some(r => r.name === prof.name)) sel._ibRules.push({ name: prof.name }); continue; }
      const k0 = prof.name + '\n' + prof.characteristics.map(c => c.$text || '').join('\n');
      if (seenAb.has(k0)) continue; seenAb.add(k0);
      const a = NR.nrAbility(prof.name, []), o = {};
      const e = isEnh(sel) ? enhOfName(nm(sel.name)) : null;
      o.name = typo(e ? e.name : (a.paren !== null && /\d\+\*?$/.test(a.paren) ? a.full : a.base));
      if (table !== 'Abilities') o.who = typo(table);
      else if (named) o.who = partName(p);
      if (e) o.tag = (isUpgradeE(e) ? 'Upgrade' : 'Enhancement') + (/\(Aura\)$/.test(e.name) ? ' · Aura' : '');   // GW's "(Aura)" in its name
      else if (a.paren !== null && o.name === typo(a.base)) o.tag = a.paren;
      // (BSData's Transport profile, named after the unit, is GW's TRANSPORT box: the ability Transport, its characteristic's name
      // the tag, as New Recruit prints "Transport Capacity" and the World Eaters' Chaos Rhino has it)
      if (table === 'Transport') { o.name = 'Transport'; delete o.who; o.tag = typo(nm(prof.characteristics[0].name)); }
      o._bs = prof.characteristics.map(c => c.$text || '').join('\n');
      o._e = e; o._part = p; hide(o, { _sel: sel });
      abilities.push(o);
    }
    // an enhancement BSData gives no ability profile, only the weapon it gives (Da Gobshot Thunderbuss: “This model has the following
    // weapon”): its ability all the same, the detachment's words (shown as every enhancement is; its weapon is on the weapon rows)
    dfs(p, s => { const e = isEnh(s) ? enhOfName(nm(s.name)) : null;
      if (e && !abilities.some(a => a._e === e)) { const o = { name: typo(e.name) }; if (named) o.who = partName(p); o.tag = (isUpgradeE(e) ? 'Upgrade' : 'Enhancement') + (/\(Aura\)$/.test(e.name) ? ' · Aura' : ''); o._bs = null; o._e = e; o._part = p; hide(o, { _sel: s }); abilities.push(o); } });
  }
  // the Rules line and the keywords
  const rules = [];
  // (in the app's apostrophes, as the army rules are named: Martial Ka’tah)
  // (BSData's "Cabal of Sorcerers (Aspiring Sorcerer only)" in an attached unit: the rule Cabal of Sorcerers, which only that model of
  // the part has; with the parts that have it themselves, the unit's partialRules, below. A unit of one datasheet keeps the name, "Deadly
  // Demise D6+3 (Szarekh model only)", as GW prints it)
  const onlyRules = {}, partOwn = new Map();
  parts.forEach(p => dfs(p, s => { for (const r of (s.rules || []).concat(s._ibRules || [])) {
    // (and, of a catalogued faction, one datasheet's too, as verify/from-waha.js writes its catalogue row: "Deadly Demise D6+3 (Szarekh model
    // only)" the rule Deadly Demise D6+3, partialRules { 'Deadly Demise D6+3':'Szarekh model' }, The Silent King; builder.js builds the list
    // from that row, so its row and the list's reading agree)
    const n0 = typo(nm(r.name)), m = (parts.length > 1 || CAT_F) && /^(.*?) \(([^()]+?) only\)$/.exec(n0);
    if (m) { rules.push(m[1]); (onlyRules[m[1]] = onlyRules[m[1]] || []).push({ p, model: m[2] }); continue; }
    rules.push(n0); if (s.type === 'unit' || s.type === 'model') { if (!partOwn.has(p)) partOwn.set(p, new Set()); partOwn.get(p).add(n0); } } }));
  // (a category New Recruit keeps for its own bookkeeping and does not print is no keyword: NOT_KEYWORDS)
  const catsOf = p => { const c = []; dfs(p, s => { if (!isWeaponSel(s)) for (const x of s.categories || []) if (!NOT_KEYWORDS.has(nm(x.name))) c.push(nm(x.name)); }); return uniq(c).sort(); };
  const own = catsOf(first), extra = [];
  for (const p of parts.slice(1)) for (const c of catsOf(p)) if (!own.includes(c) && !extra.includes(c)) extra.push(c);
  Object.assign(u, { models, gear });
  if (unplaced.length) u.unplaced = unplaced;
  if (assoc.length) hide(u, { _assoc: assoc });
  Object.assign(u, { stats, ranged: kinds.ranged, melee: kinds.melee, abilities, rules: uniq(rules), kw: own.concat(extra) });
  if (extra.length) u.kwNote = extra.join(', ') + (extra.length > 1 ? ' come' : ' comes') + ' from the ' + (g.chars.length > 1 ? 'combined unit' : (g.chars[0].support ? 'supported ' : 'led ') + partName(g.body)) + '.';
  u._at = g.at; u._parts = parts; hide(u, { _partNames: parts.map(p => nm(p.name)), _exportKw: u.kw.slice(), _partKw: parts.map(catsOf) });
  // the rules of the datasheet itself (the unit and its models), not those its wargear, weapons or enhancement bring
  const dsRules = []; parts.forEach(p => dfs(p, s => { if (s.type === 'unit' || s.type === 'model') for (const r of (s.rules || []).concat(s._ibRules || [])) dsRules.push(typo(nm(r.name))); }));
  u._dsRules = uniq(dsRules);
  // (and those BSData links to a weapon entry: a weapon ability, on the Rules line for the weapon that has it)
  const wRules = []; parts.forEach(p => dfs(p, s => { if (isWeaponSel(s)) for (const r of s.rules || []) wRules.push(typo(nm(r.name))); }));
  hide(u, { _wRules: uniq(wRules) });
  if (Object.keys(onlyRules).length && parts.length === 1 && CAT_F) u.partialRules = Object.fromEntries(Object.entries(onlyRules).map(([r, xs]) => [r, xs[0].model]));
  if (Object.keys(onlyRules).length && parts.length > 1) {
    const pr = {};
    for (const [r, xs] of Object.entries(onlyRules)) pr[r] = parts.flatMap(p => (partOwn.get(p) || new Set()).has(r) ? [typo(nm(p.name))] : xs.filter(x => x.p === p).map(x => x.model)).filter((x, i, l) => l.indexOf(x) === i).join(' and ');
    hide(u, { _onlyRules: pr });
  }
  u._exportRules = uniq(rules);   // (as the export has them, before the comparison with GW's datasheet)
  return u;
}
let units = groups.map(buildGroup);
// identical units are one, with copies
{
  const sig = u => JSON.stringify(Object.assign({}, u, { _at: 0, _parts: 0, _dsRules: 0, _exportRules: 0, copies: 0, abilities: u.abilities.map(a => Object.assign({}, a, { _e: 0, _part: 0 })) }));
  const out = [];
  for (const u of units) { const twin = out.find(x => sig(x) === sig(u)); if (twin) twin.copies = (twin.copies || 1) + 1; else out.push(u); }
  units = out;
  for (const u of units) if (u.copies) { const c = u.copies; delete u.copies; const o = {}; for (const [k, v] of Object.entries(u)) { o[k] = v; if (k === 'pts') o.copies = c; } Object.keys(u).forEach(k => delete u[k]); Object.assign(u, o); }
}
// a reference entry (category Reference) and a reference sheet of the hand file: the role New Recruit lists it under, Reference;
// New Recruit's "Reference" category is no keyword of GW's (declared); listed last, as New Recruit lists it
for (const u of units) if (isRefSel(u._parts[0]) || u._parts[0]._refHand) {
  hide(u, { _ref: true }); if (u._parts[0]._refHand) hide(u, { _refHand: u._parts[0]._refHand });
  u.role = 'Reference';
  u.kw = u.kw.filter(k => k !== 'Reference');
}
units.sort((a, b) => (a._ref ? 1 : 0) - (b._ref ? 1 : 0) || (ROLES.indexOf(a.role) + 1 || 99) - (ROLES.indexOf(b.role) + 1 || 99) || ((a.leads ? 1 : 0) - (b.leads ? 1 : 0)) || (a._at - b._at));
for (const u of units) {
  let id = [u.name].concat((u.also || []).map(c => c.name), u.leads ? [u.leads] : []).map(CATALOGUED ? slugB : slug).join('-');
  if (units.some(x => x !== u && slug(x.name) === slug(u.name) && (x.leads || null) === (u.leads || null))) id += u.enhancement ? '-' + slug(u.enhancement) : '';
  let k = 2; const base = id; while (units.some(x => x.id === id)) id = base + '-' + k++;
  u.id = id;
}
// a list data.js already has keeps its units' ids (what the app keeps per unit, ticks and picks, is by id): each unit takes the id of
// the list's unit it is, found as --compare finds it (name, leader, points and enhancement; else name and leader), where no other
// unit of this run has that id (Shooty's Wazdakka Gutsmek stays "wazdakka", the id it was first imported with)
{
  const A0 = (D.armies || []).find(a => a.id === armyId);
  if (A0 && !flag('--refs') && !CATALOGUED) {
    const pool = A0.units.slice(), taken = new Map();
    const same = (x, u) => nm(x.name) === nm(typo(u.name)) && (x.leads || null) === (u.leads || null);
    for (const u of units) {
      const m = pool.find(x => same(x, u) && x.pts === u.pts && (x.enhancement || null) === (u.enhancement || null) && (x.copies || 1) === (u.copies || 1)) || pool.find(x => same(x, u) && x.pts === u.pts && (x.enhancement || null) === (u.enhancement || null)) || pool.find(x => same(x, u));
      if (!m) continue; pool.splice(pool.indexOf(m), 1); taken.set(u, m.id);
    }
    const ids0 = new Map(units.map(u => [u, u.id]));
    for (const u of units) if (taken.has(u)) u.id = taken.get(u);
    // (a unit with no match, whose own id another unit now keeps: numbered on)
    for (const u of units) if (!taken.has(u)) { let id = ids0.get(u), k = 2; const base = id; while (units.some(x => x !== u && x.id === id)) id = base + '-' + k++; u.id = id; }
    // (an id other than the one its names give is kept only where the hand file names it, ids: { <id>: why }: an id renamed in data.js by
    // hand is not taken over unseen)
    for (const u of units) if (u.id !== ids0.get(u)) {
      if ((HAND.ids || {})[u.id]) filled.push({ what: 'id ' + u.id + ' (not ' + ids0.get(u) + ')', from: 'the unit’s id in data.js, as the hand file names it (ids)' });
      else want(u.name, 'id', 'data.js has the id ' + u.id + ' where its names give ' + ids0.get(u) + ': name it in verify/sources/hand/' + armyId + '.json ids, with why');
    }
  }
}

// (the export's reading, before GW's documents change anything: --compare tells the two apart)
const readOf = new Map(units.map(u => [u, JSON.parse(JSON.stringify(u, (k, v) => k === '_parts' ? undefined : v))]));
// ---------------------------------------------------------------- GW over BSData: the datasheet's facts against Wahapedia's
// (which transcribes the codex). Every stat, weapon value and keyword of BSData's entry (its own values, before a rule of the
// list changes them) is compared with the datasheet; where they differ GW's value is the app's, when New Recruit shows
// BSData's own value (else it is listed to do by hand), and the difference is a deviation to declare.
const wahaHtml = new Map();
const wahaDs = name => {
  const dir = path.join(ROOT, 'verify/.cache/waha/ds'), f = pageFac(name) + '_' + WW.wahaAddress(name) + '.html';
  if (!wahaHtml.has(f)) { const hit = fs.existsSync(dir) && fs.readdirSync(dir).find(x => x.toLowerCase() === f.toLowerCase()); wahaHtml.set(f, hit ? { file: hit, ds: require('./waha-words').wahaDatasheet(fs.readFileSync(path.join(dir, hit), 'utf8'), WW.chapter) } : null); }
  return wahaHtml.get(f);
};
// a model of a unit with a GW datasheet of its own that the unit's own page does not print (Sir Hekhtur, a model of BSData's and New
// Recruit's Canis Rex unit, on Wahapedia his own EPIC HERO datasheet): { name, part, W } for each; its profile, weapons, abilities,
// CORE ABILITIES and keywords are read from its page
const ownModels = u => uniq(u.stats.filter(r => r._part && lc(r._base) !== lc(nm(r._part.name))).map(r => r._base)).map(n => {
  const r = u.stats.find(x => x._base === n), P = wahaDs(nm(r._part.name)), W = wahaDs(nm(n));
  if (!W || !W.ds || !P || !P.ds || P.file === W.file || P.ds.profiles.some(x => x.name && lc(x.name) === lc(n))) return null;
  return { name: typo(nm(n)), part: r._part, W };
}).filter(Boolean);
// GW's own values where Wahapedia's transcription differs, as declared (verify/deviations-numbers.json: { ds, kind, row, field, app, waha })
const DEVN = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/deviations-numbers.json'), 'utf8')); } catch (e) { return []; } })();
// (a profile's row as verify/numbers.js names it, "Fellbore – strike", or as here, "Fellbore - strike": the same row)
const dashN = x => nm(x || '').replace(/\s*[–—-]\s*/g, ' - ');
const numDecl = (ds, kind, row, field, waha) => DEVN.find(x => x.ds === ds && x.kind === kind && dashN(x.row) === dashN(row) && x.field === field && gwN(x.waha) === gwN(waha));
const gwN = v => nm(String(v == null ? '' : v)).replace(/\s*x\s*/gi, '×').replace(/^(?:-|–|N\/A)?$/, '–').replace(/- (?=[A-Z])/g, '-').toLowerCase();
const gwKw = k => nm(k).toUpperCase().replace(/- (?=[A-Z])/g, '-');
// keyword pairs the Core Rules make one keyword: "A/B" in a core stratagem's TARGET where the Core Rules say "The <B> Stratagem is the same
// as the <that> stratagem" (EXPLOSIVES/GRENADES)
const KW_PAIRS = (() => { let core = ''; try { core = fs.readFileSync(path.join(ROOT, 'rules/core-rules.md'), 'utf8').replace(/\*\*/g, ''); } catch (e) {}
  const out = []; for (const st of D.coreStratagems || []) for (const m of String(st.target).matchAll(/\*\*([A-Z][A-Z -]*)\/([A-Z][A-Z -]*)\*\*/g)) {
    const same = [...core.matchAll(/The (\S+) Stratagem is the same as the (.+?) stratagem/gi)].some(x => lc(x[2]) === lc(st.name) && gwKw(m[2]).startsWith(gwKw(x[1])));
    if (same) out.push([gwKw(m[1]), gwKw(m[2])]); }
  return out; })();
const gwDevs = [];    // { unit, kind, row, field, app, bsdata, gw, file }
const gwFixed = [];
const gwNames = [];   // a weapon BSData names otherwise than GW's datasheet (the app keeps BSData's name: New Recruit's)   // BSData's entry differs from GW, but New Recruit's export already has GW's value
const gwFacts = new Map();   // unit|kind|row|field -> { gw, pin, nr, file }: every value where BSData's entry and GW's datasheet differ
// a value the export shows otherwise than GW's datasheet: is a rule of the list at work? (verify/marks.js namesFor: the unit's rules that
// data.js BUILD_INDEX marks, or the hand file's marks, record as changing that value; of those New Recruit prints beside the profile,
// its brackets, where it prints any). The rules it names are the value's "+" mark (markOf, written below); an answer that is not one
// rule set is listed for a person, and the value is kept as the export shows it
const MARK_IDX = Object.assign({}, (D.buildIndex || {}).marks || {}, HAND.marks || {});
// the DATASHEETS row of a part: the one a known export has shown its id for (data.js NR_IDS datasheets), else the faction's one row of
// exactly its New Recruit name
// GW's datasheet changes of 9 Dec 2026 (verify/sources/gw-dec9-datasheets.json), and whether a unit has a part of that datasheet
const DEC9 = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/gw-dec9-datasheets.json'), 'utf8')).changes; } catch (e) { return []; } })();
const dec9Of = (u, key) => u._parts.some(p => { const k = dsKeyOf(p); return k === key || (!k && key === factionId + '/' + slug(nm(p.name))); });
const dsKeyOf = p => { const S = D.datasheets || {}, k0 = ((D.nrIds || {}).datasheets || {})[lastId(p.entryId)];
  if (k0 && S[k0] && S[k0].faction === factionId) return k0;
  const hit = Object.keys(S).filter(k => S[k].faction === factionId && lc(S[k].name) === lc(nm(p.name))); return hit.length === 1 ? hit[0] : null; };
const markOf = new Map();   // unit|kind|group|name|who -> { field: [rule names] }
const rowKey = (u, kind, row) => [u.id, kind, row.group || '', row.name, row.who || '', row.hunter ? 'h' : ''].join('|');
function markSources(u, row) {
  const S = new Map(), add = (name, text, kind, who) => { if (!name) return; const x = S.get(name) || { text: '', kind, who: new Set() }; x.text += '\n' + (text || ''); if (who) x.who.add(who); S.set(name, x); };
  for (const a of u.abilities || []) add(a.name, a.text || (typeof a._bs === 'string' ? a._bs : '') || (a._e && a._e.text) || '', 'ability', a._part ? nm(a._part.name) : a.who || null);
  for (const r of ((F || {}).armyRules || []).concat(facSrc.armyRules || [])) add(r.name, r.text, 'army rule');
  for (const id of detIds) { const d0 = (F && F.detachments[id]) || facSrc.detachments[id]; if (!d0) continue; for (const r of detRulesOf(d0)) add(r.name, r.text, 'detachment rule'); }
  const pr = (row._parens || []).flatMap(x => [x].concat(nm(x).split(/,\s+/))).map(lc);
  // (the rules New Recruit prints beside the profile, where it prints any that the index knows)
  // (a rule New Recruit prints beside this profile reaches it, whichever part of the unit has it)
  const named = new Map([...S].filter(([n]) => pr.includes(lc(n)) || pr.includes(lc(n).replace(/\s*\([^()]*\)$/, ''))).map(([n, x]) => [n, Object.assign({}, x, { who: new Set() })]));
  if (named.size) hide(named, { _printed: true, _all: S });
  return named.size ? named : S;
}
// a list of a catalogued faction is the one builder.js builds (one builder, below): its "+" marks are builder.js's, from the export and
// data.js's tables as the phone names them (the agreed boxes, BUILD_INDEX marks), so this reading takes the mark of each row from there
let BUILT_ = undefined;
function builtMarks() {
  if (BUILT_ !== undefined) return BUILT_;
  BUILT_ = null;
  try {
    const E = require('../effects.js'); globalThis.WH_EFFECTS = E; if (global.window) global.window.WH_EFFECTS = E;
    delete require.cache[require.resolve('../builder.js')];
    const W = require('../builder.js'), w = {}; new Function('window', fs.readFileSync(DATA, 'utf8'))(w);
    if (W.catalogued(w.WH_DATA, factionId)) { const r = W.build(J, w.WH_DATA, { id: armyId, builtIn: true, ownerList: true });
      if (r.ok) { BUILT_ = new Map(); BUILT_.rows = new Map(); for (const u2 of r.army.units) for (const kind of ['stats', 'ranged', 'melee']) for (const r2 of u2[kind] || []) if (r2 && r2.from) { BUILT_.set([u2.id, kind, r2.group || '', r2.name, r2.who || ''].join('|'), r2.from); BUILT_.rows.set([u2.id, kind, r2.name].join('|'), r2); } } }
    delete require.cache[require.resolve('../builder.js')];
  } catch (e) { BUILT_ = null; }
  return BUILT_;
}
function ruleAtWork(u, p, kind, row, field, gwV, shown) {
  { const B0 = builtMarks();
    if (B0) { const get = base => B0.get(base + '|' + (row.who || '')) || (u._parts.length > 1 ? B0.get(base + '|' + typo(nm(p.name))) : null) || B0.get(base + '|');
      // (a profile of a group: builder.js's entry names it by its own name where no other row of the unit has it)
      const f0 = get([u.id, kind, row.group || '', row.name].join('|')) || (row.group ? get([u.id, kind, '', row.name].join('|')) : null);
      const key = f0 && Object.keys(f0).find(k => k === field || k.toUpperCase() === String(field).toUpperCase());
      if (!key) return false;
      const k = rowKey(u, kind, row), m = markOf.get(k) || {}; m[field] = [].concat(f0[key]); markOf.set(k, m); return true; } }
  const S0 = markSources(u, row);
  const r = MARKS.namesFor(S0, MARK_IDX, { field, gw: gwV, shown, part: nm(p.name), parts: u._parts.map(x => nm(x.name)), printed: !!S0._printed });
  // (an army or detachment rule the index records for this value changes it wherever it reaches, printed beside the profile or not:
  // Relentless Rage's Attacks on a weapon New Recruit prints only "(Berzerker Glaive)" beside)
  if (r.names && S0._printed && MARKS.isChar(field)) for (const [n, x] of S0._all) if (!r.names.includes(n) && x.kind !== 'ability' && MARK_IDX[n] && field in MARK_IDX[n]) r.names.push(n);
  if (r.none) return false;
  if (r.unsure) want(u.name + ' · ' + (row.group || row.name) + ' ' + field, '"+" mark', 'the export shows ' + shown + ', GW’s datasheet ' + gwV + ': more than one of ' + r.unsure.join(', ') + ' could change it (name the rule in the hand file’s marks)');
  const k = rowKey(u, kind, row), m = markOf.get(k) || {}; m[field] = r.names || r.unsure; markOf.set(k, m); if (r.unsure) m['?' + field] = true;
  return true;
}
for (const u of units) {
  for (const p of u._parts) {
    const W = wahaDs(nm(p.name));
    if (!W || !W.ds) { want(u.name, 'GW check of ' + nm(p.name), 'no cached Wahapedia datasheet'); continue; }
    const ds0 = W.ds, where0 = 'verify/.cache/waha/ds/' + W.file;
    // stat rows
    for (const row of u.stats.filter(r => r._part === p)) {
      // (a model of the unit with a GW datasheet of its own, which the unit's page does not print: Sir Hekhtur, in BSData's and New
      // Recruit's Canis Rex unit, his own EPIC HERO datasheet on Wahapedia: his row against his page)
      const own = lc(row._base) !== lc(nm(p.name)) && wahaDs(nm(row._base)), ownP = own && own.ds && !ds0.profiles.some(x => x.name && lc(x.name) === lc(row._base)) && (own.ds.profiles.find(x => x.name && lc(x.name) === lc(row._base)) || (own.ds.profiles.length === 1 && !own.ds.profiles[0].name ? own.ds.profiles[0] : null));
      const ds = ownP ? own.ds : ds0, where = ownP ? 'verify/.cache/waha/ds/' + own.file : where0;
      if (ownP) filled.push({ what: u.name + ' · ' + row.name + ': checked against ' + where, from: 'the model’s own GW datasheet (the unit’s page does not print its profile)' });
      // by its name; else, when every profile of the datasheet has the same values, any (BSData's "Heavy intercessor Squad" for
      // GW's Heavy Intercessor Sergeant and Heavy Intercessor); Wahapedia's "rn" read as "m" ("Dainal Komelius") is the same name
      const pn = x => lc(x).replace(/rn/g, 'm');
      const STATK = ['M', 'T', 'SV', 'W', 'LD', 'OC', 'INSV'], same = ds.profiles.every(x => STATK.every(k => x[k] === ds.profiles[0][k]));
      // (and BSData's "Blue/Brimstone Horror (ref. only)" for GW's "BLUE HORROR/BRIMSTONE HORROR")
      const pair = x => lc(x).replace(/\s*\(ref\. only\)$/, '').replace(/^([a-z]+)\/([a-z]+) ([a-z]+)$/, '$1 $3/$2 $3');
      // (a profile BSData names otherwise than GW, the hand file's profileNames: { "<BSData's>": "<GW's>" }, "Ravener" for GW's "Raveners")
      const gwP = (HAND.profileNames || {})[row._base];
      const wp = (gwP && ds.profiles.find(x => x.name && lc(x.name) === lc(gwP))) || ds.profiles.find(x => x.name && lc(x.name) === lc(row._base)) || ds.profiles.find(x => x.name && pn(x.name) === pn(row._base)) || ds.profiles.find(x => x.name && pair(x.name) === pair(row._base)) || (ds.profiles.length === 1 || (ds.profiles.length && same) ? ds.profiles[0] : null);
      if (!wp) { want(u.name + ' · ' + row.name, 'GW check of the stat row', 'no Wahapedia profile of this name'); continue; }
      const MAP = { M: ['M', 'M'], T: ['T', 'T'], Sv: ['SV', 'Sv'], W: ['W', 'W'], Ld: ['LD', 'LD'], OC: ['OC', 'OC'], InSv: ['INSV', 'InSv'] };
      for (const [k, [wk, bk]] of Object.entries(MAP)) {
        const gw0 = wp[wk] === undefined ? '–' : wp[wk], dn = numDecl(factionId + '/' + slug(nm(p.name)), 'stats', row._base, k, gw0), gw = dn ? dn.app : gw0,
          // (New Recruit's own value: GW's where a rule of the list changed what it shows, else what it shows)
          bs = gwN(row[k]) !== gwN(gw) && ruleAtWork(u, p, 'stats', row, k, cellV(gw), row[k]) ? gw : row[k];
        // a value a rule of the list changed (New Recruit's 4 W from the Storm Shield): the datasheet's own value goes with it (own),
        // for the DATASHEETS row when no list shows it unchanged (verify/tables.js)
        if (gwN(gw) === gwN(bs)) { if (gwN(row[k]) !== gwN(gw)) row.own = Object.assign(row.own || {}, { [k]: cellV(gw) }); continue; }
        gwFacts.set(u.id + '|stats|' + nm(row._base) + '|' + k, { gw: cellV(gw), pin: cellV(bs), nr: row[k], file: where });
        if (gwN(row[k]) === gwN(gw)) { gwFixed.push(u.name + ' · ' + row.name + ' ' + k + ': BSData’s entry at the pin has ' + bs + ', the export (a newer catalogue, or a modifier) GW’s ' + gw); continue; }
        if (gwN(row[k]) === gwN(bs)) { gwDevs.push({ unit: u.id, kind: 'stats', row: row.name, field: k, app: cellV(gw), bsdata: cellV(bs), file: where }); row[k] = cellV(gw); }
        else want(u.name + ' · ' + row.name + ' ' + k, 'GW value ' + gw, 'BSData’s own value is ' + bs + ', New Recruit shows ' + row[k] + ' (a rule of the list changed it): set by hand');
      }
      // the base size: New Recruit's (BSData has none) against the datasheet's
      // the base size: GW's base size guide (verify/base-guide.js, the Event Companion), else the Wahapedia datasheet's
      // (a model verify/deviations-bases.json declares: its declared row or base, as the gate's bases step checks it; an allied unit: its
      // own faction's section of the guide)
      const ally = allyByName.get(nm(p.name));
      const BG = baseGuide.declared(factionId + '/' + slug(nm(p.name)), nm(row._base)) || baseGuide.lookup(ally ? (FJ[ALLIES[ally]] || {}).baseGuide || ally : (FJ[factionId] || {}).baseGuide || facName, [nm(p.name), row._base], nm(p.name));
      const wb = wp.base || ds.base;
      // (Wahapedia's "⌀75 x 42mm" is an oval base: "75×42mm Oval", as GW's guide writes one)
      const gb = BG ? BG.base : wb ? wb.replace(/\s*x\s*/g, '×').replace(/^(\d+(?:\.\d+)?×\d+(?:\.\d+)?mm)$/, '$1 Oval') : null;
      const bWhere = BG && BG.declaredIn ? BG.declaredIn + (BG.line ? '; ' + BG.file + ' line ' + BG.line + ': "' + BG.entry + '  ' + (BG.how === 'declared' ? BG.printed : '…') + '"' : '') : BG ? BG.file + ' line ' + BG.line + ': "' + BG.entry + '  ' + BG.printed + '"' : where + ': "(⌀' + wb + ')"';
      if (!BG) want(u.name + ' · ' + row.name, 'base size', 'not in GW’s base size guide' + (wb ? ': Wahapedia’s datasheet used' : ''));
      if (gb && gwN(gb) !== gwN(row.base)) {
        gwFacts.set(u.id + '|stats|' + nm(row._base) + '|base', { gw: gb, pin: null, nr: row.base, file: bWhere, src: BG && BG.declaredIn ? 'verify/deviations-bases.json (' + BG.how + ')' : BG ? 'GW’s base size guide (Event Companion)' : 'Wahapedia’s datasheet' });
        gwDevs.push({ unit: u.id, kind: 'base', row: row.name, field: 'base', app: gb, bsdata: row.base, file: bWhere });
        row.base = gb;
      }
    }
    // weapon rows
    const ownPages = ownModels(u).filter(o => o.part === p).map(o => o.W);
    for (const kind of ['ranged', 'melee']) for (const row of u[kind].filter(r => r._part === p)) {
      // (Wahapedia's "Slaughter and Carnage – strike": its en dash is the " - " of a profile's name)
      const nameOf = x => lc(x).replace(/’/g, "'").replace(/\s[–—]\s/g, ' - ');
      const wn = row.group ? [row.group + ' - ' + row.name, row.name, row.group] : [row.name];
      // (a weapon BSData names otherwise than GW's datasheet by more than spelling rules can tell, the hand file's weaponNames:
      // { "<BSData's name>": "<GW's name>" }, BSData's "Tarsis buckler" for GW's "Tarsus Buckler": found by GW's name, listed below as
      // named otherwise; the app keeps BSData's name, New Recruit's)
      const wn0 = wn.slice(); for (const n of wn0) if ((HAND.weaponNames || {})[n]) wn.push(HAND.weaponNames[n]);
      // (BSData's spellings of GW's names: "The Emperor's Sword", "Force weapon [Psychic]", "Melta Rifle HUNTER:Monster/Vehicle" for
      // "Melta Rifle - Hunter", "Chainfist - Hunter: Monster/Vehicle" for "Chainfist - Hunter")
      const gwName = x => nameOf(x).replace(/\s*\(ref\. only\)$/, '').replace(/^the /, '').replace(/\s*\[[^\]]*\]$/, '').replace(/ - hunter: .*$/, ' - hunter').replace(/\s+hunter:\s*\S.*$/, ' - hunter').replace(/\s+\(([^()]+)\)$/, ' - $1');
      const sameKind = x => (x.range === 'Melee') === (kind === 'melee');
      let ww = null, ds = ds0, where = where0;
      // (and a name whose apostrophe GW puts elsewhere: New Recruit's "Attendant's hellblades", GW's "Attendants’ hellblades")
      const noApos = x => gwName(x).replace(/'/g, '');
      // (and GW's plural name for a pair, the Maulerfiend's "Magma cutters" for New Recruit's "Magma cutter" ×2: listed below as named
      // otherwise)
      for (const n of wn) { ww = ds.weapons.find(x => sameKind(x) && nameOf(n) === nameOf(x.name)) || ds.weapons.find(x => sameKind(x) && gwName(n) === gwName(x.name)) || ds.weapons.find(x => sameKind(x) && noApos(n) === noApos(x.name)); if (ww) break; }
      // (a weapon of a model with a GW datasheet of its own, which the unit's page does not print: Sir Hekhtur's pistol, on his page)
      if (!ww) for (const o of ownPages) { for (const n of wn) { ww = o.ds.weapons.find(x => sameKind(x) && (nameOf(n) === nameOf(x.name) || gwName(n) === gwName(x.name) || noApos(n) === noApos(x.name))); if (ww) break; } if (ww) { ds = o.ds; where = 'verify/.cache/waha/ds/' + o.file; break; } }
      // (GW's one profile for the pair is one weapon row: its A is the pair's, so the app counts it once, n 1, declared; the gear keeps
      // New Recruit's two)
      // (only when one model carries both: two models with one each, 2 Meganobz with twin killsaws, are two weapons)
      const gl = u.gear.map((g, i) => i).filter(i => u.gear[i].includes(row.name));
      const onOne = gl.length === 1 && u.gear[gl[0]].filter(x => x === row.name).length === 2 && /^1× /.test(u.models[gl[0]]);
      if (!ww && row.n === 2 && !row.group && onOne) {
        ww = ds.weapons.find(x => sameKind(x) && gwName(x.name) === gwName(wn[0]) + 's') || null;
        if (ww) { gwFacts.set(u.id + '|' + kind + '|' + nm(row.name) + '|n', { gw: '1', pin: '2', nr: '2', file: where, src: 'GW’s datasheet (one profile, ' + ww.name + ', for the pair)' }); gwDevs.push({ unit: u.id, kind, row: row.name, field: 'n', app: '1', bsdata: '2', file: where }); delete row.n; }
      }
      // (GW's plural name for N of one weapon that GW's composition counts on the model, the Tesseract Vault's "4 tesla spheres" with
      // the profile "Tesla spheres": N weapons, as New Recruit has them; only the name is GW's, listed below as named otherwise)
      if (!ww && row.n > 2 && !row.group && gl.length === 1 && u.gear[gl[0]].filter(x => x === row.name).length === row.n && /^1× /.test(u.models[gl[0]])) {
        const pg = WW.wahaPage(nm(p.name), pageFac(p.name)), pl = ds.weapons.find(x => sameKind(x) && gwName(x.name) === gwName(wn[0]) + 's');
        if (pg && pl && new RegExp('\\bequipped with:[^.]*\\b' + row.n + ' ' + lc(pl.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(nm(pg.P.s))) ww = pl;
      }
      // (GW's plural name for one weapon each model carries, the Meganobz' "Twin Killsaws" ("replaced with 1 Twin Killsaws") for New
      // Recruit's "Twin Killsaw", one on each model: the same weapon, New Recruit's name kept, listed below as named otherwise)
      if (!ww && !row.group && gl.length && gl.every(i => u.gear[i].filter(x => x === row.name).length === 1)) {
        const pg = WW.wahaPage(nm(p.name), pageFac(p.name)), pl = ds.weapons.find(x => sameKind(x) && gwName(x.name) === gwName(wn[0]) + 's');
        if (pg && pl && new RegExp('\\b1 ' + lc(pl.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(nm(pg.P.s))) ww = pl;
      }
      // (a weapon an enhancement gives, Da Gobshot Thunderbuss: GW's profile is the enhancement's, its weapon line as the detachment
      // prints it (Wahapedia's faction page), "Da Gobshot Thunderbuss: 24" A6 BS4+ S7 AP-2 D2 [LETHAL HITS: …, RAPID FIRE 6]")
      if (!ww && row.enh) for (const id of detIds) for (const e of (((F && F.detachments[id]) || facSrc.detachments[id] || {}).enhancements || [])) {
        const m = String(e.text || '').split('\n').map(l => /^(.+?): (\S+) A(\S+) (BS|WS)(\S+) S(\S+) AP(\S+) D(\S+) \[(.*)\]$/.exec(bare(l))).find(x => x && nameOf(x[1]) === nameOf(row.name));
        if (m && !ww) ww = { name: m[1], range: m[2], A: m[3], BS: m[5], WS: m[5], S: m[6], AP: m[7], D: m[8], kw: m[9] ? m[9].split(/,\s*/) : [] };
      }
      if (ww && row.hunter && / - hunter$/i.test(ww.name)) gwFacts.set(u.id + '|' + kind + '|' + nm(row.name) + '|hunter', { gw: 'true', pin: 'no Hunter profile', nr: row.name, file: where, src: 'GW’s datasheet names it ' + ww.name + ' (its Hunter profile, used against MONSTER/VEHICLE units)' });
      if (ww && nameOf(ww.name) !== nameOf(wn0[0]) && !wn0.slice(1).some(n => nameOf(n) === nameOf(ww.name))) gwNames.push({ unit: u.id, kind, app: row.group ? row.group + ' - ' + row.name : row.name, gw: ww.name, file: where });
      if (!ww) {
        // (a weapon GW's page names otherwise: its values against the DATASHEETS row of its name, which verify/numbers.js holds to GW's
        // page by the declared name; a rule of the list that changes one is its "+" mark all the same)
        const R0 = (D.datasheets || {})[dsKeyOf(p)], r0 = R0 && (R0[kind] || []).find(x => x.name === row.name && (x.group || null) === (row.group || null));
        if (r0) { for (const k of ['range', 'A', 'BS', 'WS', 'S', 'AP', 'D']) if (row[k] !== undefined && r0[k] !== undefined && gwN(row[k]) !== gwN(r0[k]) && ruleAtWork(u, p, kind, row, k, r0[k], row[k])) row.own = Object.assign(row.own || {}, { [k]: r0[k] });
          for (const k of row.kw || []) if (!(r0.kw || []).some(x => gwKw(x) === gwKw(k))) ruleAtWork(u, p, kind, row, k, null, null); }
        want(u.name + ' · ' + (row.group || row.name), 'GW check of the weapon', 'not on the Wahapedia datasheet under this name'); continue; }
      // (GW's 9 Dec 2026 profile where the cached Wahapedia page is older, verify/sources/gw-dec9-datasheets.json op weapon, as
      // verify/gw-dec9-rows.js writes it on the catalogue row: GW's documents win; the Hive Tyrant's and the Carnifexes' Stranglethorn
      // cannon [BLAST 2])
      { const k9 = dsKeyOf(p) || factionId + '/' + slug(nm(p.name)), full = row.group ? row.group + ' - ' + row.name : row.name;
        const c9 = !argv.includes('--emit') && DEC9.find(c => c.op === 'weapon' && c.datasheet === k9 && c.kind === kind && [full, row.name].some(n => dashN(n).toLowerCase() === dashN(c.name).toLowerCase()));
        if (c9) { ww = Object.assign({}, ww); for (const [k, v] of Object.entries(c9.values || {})) ww[k === 'WS' ? 'BS' : k] = v; if (c9.kw) ww.kw = c9.kw.slice();
          filled.push({ what: 'GW’s 9 Dec 2026 profile ' + u.name + ' · ' + full + ': ' + JSON.stringify(c9.values) + (c9.kw ? ' ' + c9.kw.join(', ') : ''), from: (c9.gw || {}).file || 'verify/sources/gw-dec9-datasheets.json' }); } }
      const bc = {};
      const F2 = { range: ['range', 'Range'], A: ['A', 'A'], [kind === 'ranged' ? 'BS' : 'WS']: ['BS', kind === 'ranged' ? 'BS' : 'WS'], S: ['S', 'S'], AP: ['AP', 'AP'], D: ['D', 'D'] };
      for (const [k, [wk, bk]] of Object.entries(F2)) {
        // (GW's own value where Wahapedia's differs, as verify/deviations-numbers.json declares it: the Master of Executions' bolt pistol BS 3+)
        const dn = numDecl(factionId + '/' + slug(nm(p.name)), kind, row.group ? row.group + ' - ' + row.name : row.name, k, ww[wk]) || numDecl(factionId + '/' + slug(nm(p.name)), kind, row.name, k, ww[wk]);
        const gwV = dn ? dn.app : ww[wk];
        bc[bk] = gwN(row[k]) !== gwN(gwV) && ruleAtWork(u, p, kind, row, k, cellV(gwV), row[k]) ? gwV : row[k];
        // (a value a rule of the list changed, the Daemon Prince of Chaos's S 10 from Daemonic Allegiance: the datasheet's own value goes
        // with it, as for a stat)
        if (gwN(gwV) === gwN(bc[bk])) { if (gwN(row[k]) !== gwN(gwV)) row.own = Object.assign(row.own || {}, { [k]: cellV(gwV) }); continue; }
        gwFacts.set(u.id + '|' + kind + '|' + nm(row.group || row.name) + '|' + k, { gw: cellV(gwV), pin: cellV(bc[bk]), nr: row[k], file: where });
        if (gwN(row[k]) === gwN(gwV)) { gwFixed.push(u.name + ' · ' + (row.group || row.name) + ' ' + k + ': BSData’s entry at the pin has ' + bc[bk] + ', the export (a newer catalogue, or a modifier) GW’s ' + gwV); continue; }
        if (gwN(row[k]) === gwN(bc[bk])) { gwDevs.push({ unit: u.id, kind, row: row.group || row.name, field: k, app: cellV(gwV), bsdata: cellV(bc[bk]), file: where }); row[k] = cellV(gwV); }
        else want(u.name + ' · ' + (row.group || row.name) + ' ' + k, 'GW value ' + gwV, 'BSData’s own value is ' + bc[bk] + ', New Recruit shows ' + row[k] + ': set by hand');
      }
      // (New Recruit's own keywords: the ones it shows less those a rule of the list gives, GW's datasheet not having them)
      const gk = ww.kw.map(gwKw).sort(), bk2 = (row.kw || []).filter(k => gk.includes(gwKw(k)) || !ruleAtWork(u, p, kind, row, k, null, null)).map(gwKw).filter(Boolean).sort();
      bc.Keywords = (row.kw || []).filter(k => bk2.includes(gwKw(k))).join(', ');
      // GW's weapon keywords where New Recruit shows BSData's own (and those a rule of the list adds, kept: Furious Assault's
      // [SUSTAINED HITS 1: …]): the Wardens' Master-crafted Power Weapon is [PRECISION]
      const appKw = (row.kw || []).map(gwKw), added = appKw.filter(k => !bk2.includes(k));
      if (JSON.stringify(gk) !== JSON.stringify(bk2) && JSON.stringify(appKw.filter(k => !added.includes(k)).sort()) === JSON.stringify(bk2) && !added.some(k => gk.includes(k))) {
        const kwApp = k => k.replace(/^[^:]+/, y => y.toUpperCase());
        const nk = ww.kw.map(nm).map(kwApp).concat((row.kw || []).filter(k => added.includes(gwKw(k))));
        gwFacts.set(u.id + '|' + kind + '|' + nm(row.group || row.name) + '|kw', { gw: ww.kw.map(kwApp).join(', ') || '–', app: nk.join(', '), pin: bc.Keywords || '–', nr: (row.kw || []).join(', '), file: where });
        gwDevs.push({ unit: u.id, kind, row: row.group || row.name, field: 'kw', app: nk.join(', '), bsdata: (row.kw || []).join(', ') || '–', file: where });
        row.kw = nk;
      } else if (JSON.stringify(gk) !== JSON.stringify(bk2)) want(u.name + ' · ' + (row.group || row.name), 'weapon keywords', 'Wahapedia ' + JSON.stringify(gk) + ', BSData ' + JSON.stringify(bk2) + ': compare by hand');
    }
  }
  // keywords: every keyword the datasheets print (KEYWORDS and FACTION KEYWORDS) is the unit's
  const kwOf = W => W && W.ds ? W.ds.keywords.concat(W.ds.factionKeywords.map(k => 'Faction: ' + k)) : [];
  const printed = uniq(u._parts.flatMap(p => kwOf(wahaDs(nm(p.name)))).concat(ownModels(u).flatMap(o => kwOf(o.W))));
  // a keyword only some models of the unit have (Wahapedia "Dainal Komelius: PSYKER"): kwOnly names the model (BSData's spelling,
  // the stats row of that name), and the kwNote leaves it out
  for (const p of u._parts) {
    const W = wahaDs(nm(p.name)); if (!W || !W.ds) continue;
    for (const [mn0, ks] of Object.entries(W.ds.modelKeywords || {})) for (const k0 of ks) {
      // (GW's "SZAREKH MODEL: CHARACTER": the model Szarekh)
      let mn = mn0.replace(/\s+model$/i, '');
      // (Wahapedia's last one can run into the detachment keyword after it: "BRIMSTONE HORRORS: BRIMSTONE: SHADOW LEGION")
      const k = k0.replace(/\s*:\s*$/, '').trim(); if (!k) continue;
      if (W.ds.keywords.some(x => gwKw(x) === gwKw(k))) continue;
      let have = u.kw.find(x => gwKw(x) === gwKw(k));
      // a keyword GW prints for some models that the export lacks (the Pink Horrors' BRIMSTONE, for the Brimstone Horrors Split adds):
      // GW's, added and declared, as for a keyword of all models
      if (!have) { have = k.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m0, a, b) => a + b.toUpperCase()); u.kw.push(have);
        gwDevs.push({ unit: u.id, kind: 'kw', field: 'kw', app: have, bsdata: null, file: W.file }); }
      // (GW's plural, "PINK HORRORS: PINK", is the row of one such model, "Pink Horror"; no row: GW's name of the models, in title case)
      const pn = x => lc(x).replace(/rn/g, 'm'), row = u.stats.find(r => pn(r.name.replace(/ ×\d+$/, '')) === pn(mn)) || u.stats.find(r => pn(r.name.replace(/ ×\d+$/, '')) + 's' === pn(mn));
      if (!row) mn = mn.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (m0, a, b) => a + b.toUpperCase());
      // (and every other part of the attached unit whose datasheet gives all its models the keyword: the Master of Executions'
      // CHARACTER next to the Dark Apostle's, "Dark Apostle and Master of Executions", as Wahapedia names each model that has it)
      // (in the unit's order of its parts: the leader first, "Exalted Sorcerer and Aspiring Sorcerer")
      const also = u._parts.filter(p2 => p2 !== p).filter(p2 => { const W2 = wahaDs(nm(p2.name)); return W2 && W2.ds && W2.ds.keywords.some(x => gwKw(x) === gwKw(k)); }).map(p2 => ({ n: typo(nm(p2.name)), i: u._parts.indexOf(p2) }));
      const who0 = [{ n: row ? row.name.replace(/ ×\d+$/, '') : mn, i: u._parts.indexOf(row && row._part || p) }].concat(also).sort((a, b) => a.i - b.i).map(x => x.n);
      // (several models of one part with the keyword, the Decimus Kill Team's TACTICUS Deathwatch Veterans and Kill Team Sergeant: each
      // named, in the page's order)
      const was = (u._kwOnlyWho || (u._kwOnlyWho = {}))[have] || [];
      u._kwOnlyWho[have] = was.concat(who0.filter(x => !was.includes(x)));
      u.kwOnly = Object.assign(u.kwOnly || {}, { [have]: u._kwOnlyWho[have].join(' and ') });
      if (u.kwNote) { const ex = u.kwNote.replace(/ comes? from .*$/, '').split(', ').filter(x => x !== have), tail = (/ from .*$/.exec(u.kwNote) || [' from the led ' + u.leads + '.'])[0]; u.kwNote = ex.length ? ex.join(', ') + (ex.length > 1 ? ' come' : ' comes') + tail : undefined; if (!u.kwNote) delete u.kwNote; }
      filled.push({ what: 'kwOnly ' + u.name + ': ' + have + ' (' + u.kwOnly[have] + ')', from: 'verify/.cache/waha/ds/' + W.file + ' ("' + mn + ': ' + k + '")' });
    }
  }
  // a keyword the export has that GW's datasheet gives only in a detachment the list does not take (BSData's SHADOW LEGION on
  // Chaos Daemons units, which the Shadow Legion detachment gives; Wahapedia shows it only with that detachment picked): GW wins
  for (const p of u._parts) {
    const W = wahaDs(nm(p.name)); if (!W || !W.ds) continue;
    for (const [k, det] of Object.entries(W.ds.detachmentKeywords || {})) {
      // (in --emit, a faction catalogue's reading of the datasheet alone: a detachment's keyword is never the datasheet's, though the
      // catalogue's export takes every detachment)
      if (printed.some(x => gwKw(x) === gwKw(k)) || (detNames.some(n => lc(n) === lc(det)) && !argv.includes('--emit'))) continue;
      const have = u.kw.find(x => gwKw(x) === gwKw(k)); if (!have) continue;
      u.kw.splice(u.kw.indexOf(have), 1);
      gwDevs.push({ unit: u.id, kind: 'kw', field: 'kw', app: null, bsdata: have, file: W.file, det });
      if (u.kwNote) { const ex = u.kwNote.replace(/ comes? from .*$/, '').split(', ').filter(x => x !== have), tail = / from .*$/.exec(u.kwNote)[0]; u.kwNote = ex.length ? ex.join(', ') + (ex.length > 1 ? ' come' : ' comes') + tail : undefined; if (!u.kwNote) delete u.kwNote; }
    }
  }
  // one keyword under two names: a core stratagem's TARGET names "A/B" as one keyword, and the Core Rules say the stratagem named for B is
  // the same as it ("**EXPLOSIVES/GRENADES**"; "The Grenade Stratagem is the same as the Explosives stratagem"): the export's name that
  // GW's datasheet does not print, where it prints the other, is GW's (BSData's GRENADES on an Orks Warboss, whose datasheet has EXPLOSIVES)
  // (and a keyword that names one of the unit's faction keywords, BSData's ANATHEMA PSYKANA category beside FACTION KEYWORDS: ANATHEMA
  // PSYKANA: GW prints it under FACTION KEYWORDS only, so it is that one)
  const pageOf = () => u._parts.map(p => (wahaDs(nm(p.name)) || {}).file).filter(Boolean).join(', ');
  for (const [a, b] of KW_PAIRS) for (const [x, y] of [[a, b], [b, a]]) {
    if (!printed.some(k => gwKw(k) === y) || printed.some(k => gwKw(k) === x)) continue;
    const have = u.kw.find(k => gwKw(k) === x); if (!have) continue;
    u.kw.splice(u.kw.indexOf(have), 1);
    gwDevs.push({ unit: u.id, kind: 'kw', field: 'kw', app: null, bsdata: have, file: pageOf(), why: 'the Core Rules’ ' + a + '/' + b + ': one keyword; GW’s datasheet prints ' + y });
  }
  for (const k of printed.filter(k => /^Faction: /.test(k))) {
    const f = k.replace(/^Faction: /, ''); if (printed.some(x => gwKw(x) === gwKw(f))) continue;
    const have = u.kw.find(x => gwKw(x) === gwKw(f)); if (!have) continue;
    u.kw.splice(u.kw.indexOf(have), 1);
    gwDevs.push({ unit: u.id, kind: 'kw', field: 'kw', app: null, bsdata: have, file: pageOf(), why: 'GW’s datasheet prints ' + f.toUpperCase() + ' under FACTION KEYWORDS only (Faction: ' + f + ')' });
  }
  for (const k of printed) {
    if (u.kw.some(x => gwKw(x) === gwKw(k))) continue;
    const tc = k.replace(/^Faction: /, '').toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    const kk = (/^Faction: /.test(k) ? 'Faction: ' : '') + tc;
    // (the export's keyword in the singular where GW prints the plural, BSData's "Biovore" for GW's BIOVORES: GW's in its place)
    const sing = u.kw.find(x => gwKw(x) + 'S' === gwKw(k) && !printed.some(y => gwKw(y) === gwKw(x)));
    if (sing) u.kw.splice(u.kw.indexOf(sing), 1);
    gwDevs.push({ unit: u.id, kind: 'kw', field: 'kw', app: kk, bsdata: sing || null, file: u._parts.map(p => (wahaDs(nm(p.name)) || {}).file).filter(Boolean).join(', ') });
    u.kw.push(kk);   // (in GW's order: verify/tables.js --write, verify/gw-order.js)
    // (a keyword only the datasheet of a part after the first prints, the led Pink Horrors' INFANTRY: from that unit, as the kwNote says
    // of the export's own)
    const firstDs = wahaDs(nm(u._parts[0].name)), fromFirst = firstDs && firstDs.ds && firstDs.ds.keywords.concat(firstDs.ds.factionKeywords.map(x => 'Faction: ' + x)).some(x => gwKw(x) === gwKw(k));
    if (u._parts.length > 1 && !fromFirst) {
      const ex = u.kwNote ? u.kwNote.replace(/ comes? from .*$/, '').split(', ') : [], tail = u.kwNote ? (/ from .*$/.exec(u.kwNote) || [' from the led ' + u.leads + '.'])[0] : ' from the ' + (u.also ? 'combined unit' : (u.support ? 'supported ' : 'led ') + u.leads) + '.';
      ex.push(kk); u.kwNote = ex.join(', ') + (ex.length > 1 ? ' come' : ' comes') + tail;
    }
  }
}
for (const d of gwDevs) filled.push({ what: 'GW over BSData: ' + d.unit + ' ' + (d.row ? d.row + ' ' : '') + d.field + ' = ' + (d.app === null ? 'without ' + d.bsdata + (d.why ? ' (' + d.why + ')' : ' (the ' + d.det + ' detachment’s keyword; BSData/New Recruit give it always)') : d.app + (d.bsdata ? ' (BSData/New Recruit: ' + d.bsdata + ')' : ' (not in BSData)')), from: 'Wahapedia datasheet ' + d.file });

// ---------------------------------------------------------------- wording: Wahapedia's datasheet (GW's codex), found by BSData's words
const wahaPagesOf = u => uniq(u._parts.map(p => nm(p.name))).map(n => pageFac(n) && WW.wahaPage(n, pageFac(n))).concat(ownModels(u).map(o => WW.wahaPage(o.name, pageFac(o.part.name)))).filter(Boolean);
// a Wahapedia datasheet page in its sections (CORE ABILITIES / ARMY RULES, ABILITIES, a header box, DAMAGED, LEADER, SUPPORT): the shared
// page reader (verify/gw-order.js wahaSectionsOf, on the datasheet cut out of its page), as verify/tables.js --write and verify/words.js
// read it
const GWO = require('./gw-order')(ROOT);
const wahaSectionsOf = page => GWO.sectionsOf(page, WW);
const { selectsFrom } = require('./gw-order');
// the box GW prints after a unit's composition whose heading is an ability's name ("HORRORS ARE PINK. HORRORS ARE BLUE. …", Wahapedia
// after YOUR UNIT COSTS): its lines up to the keywords, a Designer’s Note as an italic line (as data.js writes GW's Designer’s Notes)
function boxAfterComposition(name, pages) {
  const sq = t => bare(String(t)).toLowerCase().replace(/[^a-z]/g, '');
  for (const pg of pages) {
    const L = WW.markup(pg.tokens, pg.P, 0, pg.P.s.length - 1).split('\n'), i = L.findIndex(l => sq(l) === sq(name));
    if (i < 0 || !L.slice(0, i).some(l => /^UNIT COMPOSITION$/.test(l.trim()))) continue;
    const out = [];
    for (let j = i + 1; j < L.length && !/^(\*\*)?(FACTION )?KEYWORDS/.test(L[j].trim()); j++) out.push(/^\*\*Designer’s Note:\*\*/.test(L[j]) ? '*' + L[j].replace(/\*/g, '').trim() + '*' : L[j].trim());
    if (out.length) return { text: out.join('\n'), file: wahaFile(pg) };
  }
  return null;
}
const partName0 = p => typo(nm(p.name));
// the abilities the rules this list has in force give its units by keyword (builder.js ruleAbilities: GRANTS and RULE_OPTIONS, the rule's
// words; a faction data.js does not have yet has none: GRANTS are read from data.js's rules)
const BW = require('../builder.js');
const RA = F ? BW.ruleAbilities(D.grants, D.ruleOptions, F, detIds.map(id => F.detachments[id] || facSrc.detachments[id]).filter(Boolean), D) : { rows: [], errors: [] };
const wahaFile = page => 'verify/.cache/waha/ds/' + page.file;
const dsWant = new Set();
const gwRules = new Map();   // unit id -> { core, army, leader, files }
for (const u of units) {
  for (const p of u._parts) if (pageFac(p.name)) dsWant.add(pageFac(p.name) + ' ' + WW.wahaAddress(nm(p.name)));
  const pages = wahaPagesOf(u);
  if (!pages.length) want(u.name, 'ability wording', 'no cached Wahapedia datasheet (add it to verify/sources/waha-datasheets.txt, sh verify/fetch.sh)');
  const secs = pages.map(pg => Object.assign(wahaSectionsOf(pg), { file: wahaFile(pg) }));
  const gwAbs = secs.flatMap(x => x.abilities.map(a => Object.assign({ file: x.file }, a)));
  // (an allied unit: its own faction's army rules are not the unit's, see ALLIES)
  const isAlly = u._parts.some(p => allyByName.has(nm(p.name)));
  gwRules.set(u.id, { core: uniq(secs.flatMap(x => x.core)), army: isAlly ? [] : uniq(secs.flatMap(x => x.army)), allyArmy: isAlly ? uniq(secs.flatMap(x => x.army)).map(typo) : [], ally: isAlly ? allyByName.get(nm(u._parts[0].name)) : null, leader: uniq(secs.flatMap(x => x.leader)), support: uniq(secs.flatMap(x => x.support)), files: secs.map(x => x.file),
    byPart: u._parts.map(p => { const pg = pageFac(p.name) && WW.wahaPage(nm(p.name), pageFac(p.name)); return pg ? { name: partName0(p), core: wahaSectionsOf(pg).core.map(typo), army: wahaSectionsOf(pg).army.map(typo) } : null; }) });
  const used = new Set();
  // an ability of a box of named abilities that another ability selects from ("select one of the abilities in the Daemon Primarch of
  // Slaanesh section"): who '<box>: pick one', as Angron's Wrathful Presence abilities (one model: who names no part)
  // ("<box>: pick one" where the ability that selects is named for the box, Angron's Wrathful Presence, the Silent King's Triarch Abilities,
  // as verify/effects-migrate.js reads the pick; else the section as the selecting ability's words name it, Magnus's "Crimson King" from
  // Unearthly Power, Wazdakka's "Throttlerokkit Shokka Engine" from Full Throttle's "select one Throttlerokkit Shokka Engine ability")
  const pickOf = g => {
    if (!g.group || u._parts.length !== 1) return null;
    const sel = gwAbs.filter(x => !x.box && selectsFrom(bare(x.text), g.group)); if (!sel.length) return null;
    // ("select up to two of the abilities in the … section", Lion El'Jonson's Primarch of the First Legion: "pick up to two", not one)
    if (sel.some(x => lc(x.name) === lc(g.group))) { const n = /\bselect up to (\w+) of the abilities in the\b/i.exec(bare(sel[0].text)); return g.group + ': pick ' + (n && n[1] !== 'one' ? 'up to ' + n[1] : 'one'); }
    const t = bare(sel[0].text), m = /select (?:one|up to \w+) of the abilities in the (.+?) section/i.exec(t) || /select one (.+?) ability\b/i.exec(t);
    return m ? m[1] : g.group;
  };
  for (const ab of u.abilities) {
    const plain = plainBS(ab._bs);
    // an enhancement: its text from the detachment (data.js or this run's rows)
    if (ab._e) {
      // (without a line that defines a weapon ability the rules glossary has, "**[SUPA-HAZARDOUS]:** Each time …" of Supa-glowy Fing:
      // the Rules line names it, and its words are the glossary's, data.js RULES)
      ab.text = String(ab._e.text).split('\n').filter(l => { const m = /^\*\*\[([^\]]+)\]:\*\*/.exec(l); return !(m && Object.keys(D.rules || {}).some(k => lc(k) === lc(m[1]))); }).join('\n');
      if (ab._bs !== null && !textEq(ab._e.text, plain)) devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.text', name: ab.name, app: ab.text, bsdata: plain, why: 'the enhancement as the detachment prints it (Wahapedia, the codex): BSData leaves out its first sentence or words it otherwise', file: 'verify/.cache/waha/' + factionId + '.txt' });
      continue;
    }
    // a detachment rule BSData shows on the unit ("Flare Shields", "This unit has a 4+ InSv against ranged attacks."): not an ability of
    // the datasheet, which GW's page does not print; the unit has it as the list's detachment rule ("Friendly GRAV-ASSAULT units have
    // 4+ InSv against ranged attacks."), whose boxes it gets: left out (as deviations-nr.json declares for Lite Knights' Caladius)
    const dr = detIds.flatMap(id => detRulesOf((F && F.detachments[id]) || facSrc.detachments[id])).find(r => r && lc(r.name) === lc(ab.name));
    if (dr) {
      hide(ab, { _detRule: true });
      filled.push({ what: u.name + ' without the ability ' + ab.name, from: 'the list’s detachment rule ' + dr.name + ' (GW’s datasheet does not print it)' });
      continue;
    }
    // an ability a rule of the list gives the unit ("Friendly NORN EMISSARY/NORN ASSIMILATOR units have the following ability: Protean
    // Purpose", Talons of the Norn Queen): not the export's to say; the rule's row is written below, from the rule (builder.js
    // ruleAbilities), whether or not the export prints it
    if (RA.rows.some(x => x.name === ab.name)) { hide(ab, { _drop: true }); continue; }
    // the datasheet's ability: the one with BSData's words, else the one of BSData's name (GW's name, tag and words win)
    // (BSData's "[Psychic Abilities] - Shrouding" is GW's Shrouding)
    // (and without its articles: BSData's "Master of the Ka'tahs" is GW's Master of Ka’tahs)
    const loose = n => lc(n).replace(/^\[[^\]]*\]\s*-\s*/, '').replace(/[^a-z ]/g, '').split(' ').filter(w => !['the', 'a', 'an'].includes(w)).map(w => w.replace(/s$/, '')).join(' ');
    // (and, last, the one whose words are BSData's but for one or two words in place, the name among them: BSData's "Daemon Prince of
    // Slaanesh", "… select one of the abilities in the Daemon Prince of Slaanesh section …", is GW's Daemon Primarch of Slaanesh)
    const wordsOf = t => lc(appText(t).s).replace(/[^a-z0-9+" ]/g, ' ').split(/\s+/).filter(Boolean);
    const nearly = (a, b) => { const x = wordsOf(a), y = wordsOf(b); return x.length > 8 && x.length === y.length && x.filter((w, k) => w !== y[k]).length <= 2; };
    // (GW's words but for a layout cross-reference, "select one Triarch ability (see left)": BSData leaves it out)
    const seeL = t => String(t).replace(/ \(see (?:left|right|next page|overleaf)\)/gi, '');
    // (a selector ability and the box of the same name it selects from, which BSData writes as one text: Belisarius Cawl's Canticles of
    // the Omnissiah, "At the start of your Command phase, select one of the abilities in the Canticles of the Omnissiah section. …" and
    // its box: the two as one ability, GW's words, as verify/gw-order.js reads it ("merged"))
    const twin = gwAbs.filter(x => !used.has(x) && lc(x.name) === lc(ab.name)), sel = twin.find(x => !x.box), selBox = twin.find(x => x.box);
    if (twin.length === 2 && sel && selBox && !textEq(sel.text, plain) && textEq(sel.text, plainBS(ab._bs).split(/\n/)[0])) {
      used.add(selBox); used.add(sel); hide(ab, { _gw: sel.file });
      ab.text = sel.text + '\n' + selBox.text;
      if (!textEq(ab.text, plain)) devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.text', name: typo(sel.name), app: ab.text, bsdata: plain, why: 'Wahapedia’s datasheet (the codex) words it otherwise than BSData (the ability and the box it selects from)', file: sel.file });
      filled.push({ what: 'ability ' + u.name + ' · ' + ab.name, from: sel.file + ' (the ability and the box of its name it selects from, as one text)' });
      continue;
    }
    let g = gwAbs.find(x => !used.has(x) && textEq(x.text, plain)) || gwAbs.find(x => !used.has(x) && !x.box && /\(see (?:left|right|next page|overleaf)\)/i.test(x.text) && textEq(seeL(x.text), plain)) || gwAbs.find(x => !used.has(x) && lc(x.name) === lc(ab.name)) || gwAbs.find(x => !used.has(x) && loose(x.name) === loose(ab.name))
      || gwAbs.find(x => !used.has(x) && !x.box && nearly(x.text, plain) && lc(ab.name).split(' ').filter(w => !lc(x.name).split(' ').includes(w)).length <= 1);
    // (an ability GW's 9 Dec 2026 changes replace, op replace, that the export still prints, where the page now prints GW's replacement
    // (Wahapedia caught up, 12 Dec 2026): the page's replacement, at its place; the export's Hive Commander is the Swarmlord's Tactical Leader)
    if (!g && !argv.includes('--emit')) { const c = DEC9.find(c => c.op === 'replace' && c.name === ab.name && dec9Of(u, c.datasheet));
      if (c) g = gwAbs.find(x => !used.has(x) && lc(typo(x.name)) === lc(typo(c.by.name))); }
    // an ability of the unit itself (not of its wargear) that GW's datasheet does not print (Roboute Guilliman's "Supreme
    // Commander"): GW wins, the app leaves it out
    // (BSData's "Invulnerable Save (4+*)" is GW's INSV* box with its footnote, "* against ranged attacks only": a header box GW prints,
    // kept with BSData's words, as the approved Knights lists have it; verify/texts.js reads it as the box)
    // (and BSData's "*Invulnerable Save", the Chaos Knights' name of the same box)
    const box = /^\*?invulnerable save\b/i.test(ab.name) && u._parts.some(p => { const W = wahaDs(nm(p.name)); return W && W.ds && W.ds.profiles.some(x => x.INSV && /\*$/.test(x.INSV) && (ab.name.includes('(' + x.INSV + ')') || /^\*/.test(ab.name))); });
    if (box) { ab.text = typo(nm(plain)); filled.push({ what: 'ability ' + u.name + ' · ' + ab.name, from: 'the INSV* box of GW’s datasheet (Wahapedia: "* against ranged attacks only"), BSData’s words' }); continue; }
    // a box GW prints after the unit's composition, its heading the ability's name (the Pink Horrors' "HORRORS ARE PINK. HORRORS ARE
    // BLUE. …": use the Blue Horrors datasheet once no Pink Horror is left): GW's words, its Designer’s Note an italic line
    const bx = !g && boxAfterComposition(ab.name, pages);
    if (bx) {
      ab.text = bx.text;
      if (!textEq(bx.text, plain)) devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.text', name: ab.name, app: ab.text, bsdata: plain, why: 'GW’s datasheet (Wahapedia) prints the box ' + ab.name + ' otherwise than BSData', file: bx.file });
      filled.push({ what: 'ability ' + u.name + ' · ' + ab.name, from: bx.file + ' (the box after the unit composition, its heading the ability’s name)' });
      continue;
    }
    // a BSData ability named for a box of abilities GW's page prints each as a box of its own (Thulia Ghuld's Icon of War: Fanatical
    // Devotion, Adaptive Tactics, The Fires of Mars): one ability, the box's abilities as its named parts ("**Fanatical Devotion:** …"),
    // as verify/gw-order.js reads it ("parts") and the app's Rod of the War Forge selects from it
    const grp = !g ? gwAbs.filter(x => !used.has(x) && x.box && x.group && lc(x.group) === lc(ab.name)) : [];
    if (grp.length > 1) {
      for (const x of grp) used.add(x); hide(ab, { _gw: grp[0].file });
      ab.text = grp.map(x => '**' + typo(x.name) + (x.tag ? ' (' + x.tag + ')' : '') + ':** ' + x.text).join('\n');
      devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.text', name: ab.name, app: ab.text, bsdata: plain, why: 'GW’s datasheet prints the abilities of ' + ab.name + ' each as a box of its own (Wahapedia)', file: grp[0].file });
      filled.push({ what: 'ability ' + u.name + ' · ' + ab.name, from: grp[0].file + ' (the box ' + ab.name + ': its abilities as the ability’s named parts)' });
      continue;
    }
    if (!g && ab._sel && (ab._sel.type === 'model' || ab._sel.type === 'unit') && pages.length === u._parts.length) {
      devs.push({ kind: 'bsdata', unit: u.id, field: 'ability', name: ab.name, app: null, bsdata: ab.name, why: 'GW’s datasheet does not print the ability ' + ab.name, file: pages.map(wahaFile).join(', ') });
      ab._drop = true; continue;
    }
    if (!g) {
      const w = WW.wording(plain, pages);
      ab.text = w ? w.text : typo(nm(plain));
      want(u.name + ' · ' + ab.name, 'ability', 'not among the Wahapedia datasheet’s abilities (by its words or its name): ' + (w ? 'BSData’s words, marked up from the page' : 'BSData’s plain words kept'));
      continue;
    }
    used.add(g); hide(ab, { _gw: g.file });
    ab.text = g.text;
    // (GW's own words where the page prints others, as verify/deviations-words.json declares them: the Swarmlord's Malign Presence in
    // the Faction Pack's words)
    // (not where the hand file puts GW's words in itself, its texts: they are applied below, once)
    const handTexts = Object.values(HAND.units || {}).some(h => (h.texts || {})[ab.name] || (h.texts || {})[typo(g.name)]) || Object.values(HAND.texts || {}).some(by => (by || {})[ab.name] || (by || {})[typo(g.name)]);
    // (and not in a faction catalogue's reading, --emit: verify/from-bsdata.js puts the Faction Pack's words in itself, applyPack)
    { const dw = !handTexts && !argv.includes('--emit') && GWO.DEVW.find(d => d.page === path.basename(g.file) && [ab.name, typo(g.name)].includes(d.ability) && GWO.norm(d.waha) === GWO.norm(g.text));
      if (dw) { ab.text = dw.app; filled.push({ what: 'ability ' + u.name + ' · ' + ab.name + ': GW’s words as declared', from: 'verify/deviations-words.json (' + dw.page + ')' }); } }
    // (an ability GW's 9 Dec 2026 changes replace by another, verify/sources/gw-dec9-datasheets.json op replace: Tactical Leader for
    // Direct the Slaughter; its name, tag and words GW's, the page's not yet)
    { const rp = !argv.includes('--emit') && DEC9.find(c => c.op === 'replace' && [ab.name, typo(g.name)].includes(c.name) && dec9Of(u, c.datasheet));
      // (and a tag GW's change of the ability's words sets or removes, op ability: the Defiler's Destroyer of Futures, untagged)
      { const at = !argv.includes('--emit') && DEC9.find(c => c.op === 'ability' && c.tag !== undefined && [ab.name, typo(g.name)].includes(c.name) && dec9Of(u, c.datasheet));
        if (at) { if (at.tag) ab.tag = at.tag; else delete ab.tag; g = Object.assign({}, g, { tag: at.tag || null }); } }
      if (rp) { ab.name = rp.by.name; ab.text = rp.by.text; if (rp.by.tag) ab.tag = rp.by.tag; else delete ab.tag; g = Object.assign({}, g, { name: rp.by.name, tag: rp.by.tag || null, text: rp.by.text }); filled.push({ what: 'ability ' + u.name + ' · ' + rp.name + ' → ' + rp.by.name, from: 'verify/sources/gw-dec9-datasheets.json (' + rp.gw.file + ' lines ' + rp.gw.lines + ')' }); } }
    if (g.damaged) ab.damaged = g.damaged;
    // (Aura) is only what GW tags so (Core Rules 22.01): BSData's "One Head Looks Back (Aura)" is GW's One Head Looks Back, untagged
    if (!g.tag && ab.tag === 'Aura' && lc(typo(g.name)) === lc(ab.name)) { delete ab.tag; devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.tag', name: ab.name, app: null, bsdata: 'Aura', why: 'GW’s datasheet does not tag ' + ab.name + ' (Aura); BSData names it "' + ab.name + ' (Aura)"', file: g.file }); }
    if (pickOf(g)) { ab.who = pickOf(g); filled.push({ what: 'who ' + u.name + ' · ' + g.name + ': ' + ab.who, from: g.file + ' (an ability of the box ' + g.group + ', which "select one of the abilities in the ' + g.group + ' section" picks from)' }); }
    // (GW's spelling of a tag BSData has too: "psychic level 1" for "Psychic Level 1")
    if (g.tag && ab.tag) ab.tag = ab.tag.split(' · ').map(x => lc(x) === lc(g.tag) ? g.tag : x).join(' · ');
    if (g.tag && !(ab.tag || '').split(' · ').includes(g.tag)) { ab.tag = ab.tag ? ab.tag + ' · ' + g.tag : g.tag; filled.push({ what: 'tag ' + u.name + ' · ' + g.name + ': ' + g.tag, from: g.file + ' (the ability’s name)' }); }
    if (!textEq(g.text, plain)) devs.push({ kind: 'bsdata', unit: u.id, field: 'ability.text', name: typo(g.name), app: g.text, bsdata: plain, why: 'Wahapedia’s datasheet (the codex) words it otherwise than BSData', file: g.file });
    // (GW's capitalisation too, only for a name the hand file lists, caseNames: "Chittering swarm" for New Recruit's "Chittering
    // Swarm", as Wahapedia prints it; Wahapedia's casing goes both ways, so every other name and a Damaged band keep New Recruit's)
    if (g.damaged || !caseGW.has(nm(ab.name)) ? lc(typo(g.name)) !== lc(ab.name) : typo(g.name) !== ab.name) { devs.push({ kind: 'bsdata', unit: u.id, field: 'ability', name: typo(g.name), app: typo(g.name), bsdata: ab.name, why: 'GW’s name for the ability (Wahapedia’s datasheet); BSData names it ' + ab.name, file: g.file }); ab.name = typo(g.name); }
  }
  // (an ability GW's 9 Dec 2026 changes remove, op remove: Lion El'Jonson's The Watchers)
  if (!argv.includes('--emit')) for (const ab of u.abilities) if (DEC9.some(c => c.op === 'remove' && c.name === ab.name && dec9Of(u, c.datasheet))) ab._drop = true;
  u.abilities = u.abilities.filter(a => !a._drop);
  // the abilities a rule of the list gives it (the owner's rule: every one its own row, marked with the rule, wherever the rule is in force
  // and the part has its keywords, never from what the export prints; in GW's words, builder.js ruleAbilities, as the phone builds it):
  // each part's after its datasheet's abilities, before its enhancement's (not in a faction catalogue's reading, --emit: the datasheets
  // alone, verify/from-bsdata.js; there the rule's ability is only left off, as above)
  if (!argv.includes('--emit')) u._parts.forEach((p, pi) => {
    const multi = u._parts.length > 1, pn = partName0(p), mine = a => !multi || a.who === pn;
    // (its Rules line: GW's datasheet page's CORE and army rules for the part, else the DATASHEETS row's; never the export's)
    const G0 = gwRules.get(u.id), gp = G0 && G0.byPart[pi], row = (D.datasheets || {})[dsKeyOf(p)];
    const partRules = gp ? gp.core.concat(gp.army) : row ? row.rules || [] : [];
    for (const e of BW.ruleAbilityErrorsOf(RA, u._partKw[pi], partRules)) want(u.name + (multi ? ' · ' + pn : ''), 'ability', e.error);
    const add = BW.ruleAbilitiesOf(RA, u._partKw[pi], u.abilities.filter(mine), partRules).map(x => { const o = Object.assign({}, x.row); if (multi) { const r = { name: o.name, who: pn }; delete o.name; Object.assign(r, o); return hide(r, { _ra: x.rule }); } return hide(o, { _ra: x.rule }); });
    if (!add.length) return;
    let at = -1; u.abilities.forEach((a, i) => { if (mine(a) && !a._e) at = i; });
    if (at < 0) { const i = u.abilities.findIndex(mine); at = i < 0 ? u.abilities.length - 1 : i - 1; }
    u.abilities.splice(at + 1, 0, ...add);
    for (const o of add) filled.push({ what: 'ability ' + u.name + ' · ' + o.name, from: 'the list’s rule ' + o._ra + ' (its words in the rule, RULE_OPTIONS phases; builder.js ruleAbilities): the list’s own, not the datasheet’s' });
  });
  // a rule GW prints in a header box of its own that BSData's entry does not have (the Daemon Prince of Chaos's Daemonic Allegiance):
  // GW wins, the app adds it with GW's words (an ability BSData has that GW does not print is left out, above)
  for (const g of gwAbs) if (g.box && !used.has(g) && !u.abilities.some(a => lc(a.name) === lc(g.name))) {
    used.add(g);
    const p = u._parts.find(x => wahaFile((pageFac(x.name) && WW.wahaPage(nm(x.name), pageFac(x.name))) || { file: '' }) === g.file) || u._parts[0];
    const o = { name: typo(g.name) }; if (u._parts.length > 1) o.who = partName0(p); else if (pickOf(g)) o.who = pickOf(g); if (g.tag) o.tag = g.tag; o.text = g.text;
    // (GW's own words where verify/deviations-words.json declares them over the page's: Martial Exemplar's ADEPTUS ASTARTES, 9 Dec 2026)
    { const dw = !argv.includes('--emit') && GWO.DEVW.find(d => d.page === path.basename(g.file) && d.ability === o.name && GWO.norm(d.waha) === GWO.norm(g.text)); if (dw) o.text = dw.app; }
    u.abilities.push(o);
    devs.push({ kind: 'bsdata', unit: u.id, field: 'ability', name: o.name, app: o.name, bsdata: null, why: 'GW’s datasheet prints the ability ' + o.name + ' (a box of its own); BSData’s entry does not have it', file: g.file });
    filled.push({ what: 'ability ' + u.name + ' · ' + o.name, from: g.file + ' (a header box of GW’s datasheet; not in BSData)' });
  }
  for (const g of gwAbs) if (!used.has(g) && !u.abilities.some(a => lc(a.name) === lc(g.name))) want(u.name + ' · ' + g.name, 'ability', 'on the Wahapedia datasheet (' + g.file + ') but not in BSData / the export: add by hand if the unit has it');
}

// the Rules line against the datasheet's CORE ABILITIES and ARMY RULES (GW's wins): a rule GW prints that the unit lacks is
// added (in place of BSData's of the same kind: "Deadly Demise 1" for GW's "Deadly Demise D3"); a datasheet rule GW does not
// print is dropped, except BSData's starred Feel No Pain ("Feel No Pain 5+*", from an army rule: GW prints the army rule)
for (const u of units) {
  const G = gwRules.get(u.id); if (!G || !G.files.length) continue;
  // (and the rules GW's 9 Dec 2026 changes add to its datasheet's Rules line, verify/sources/gw-dec9-datasheets.json op rule: Strategic
  // Commander, the Faction Abilities GW's Rules Updates add)
  const gw = G.core.concat(G.army).map(typo).concat(DEC9.filter(c => c.op === 'rule' && dec9Of(u, c.datasheet)).map(c => c.rule)), kind = n => lc(n).replace(/\s+(?:\d+\+?\*?|d\d+(?:[+-]\d+)?|\d+")$/, '');
  // (an army rule the faction leaves out, verify/sources/factions.json leftOutRules: World Eaters' Pact of Blood, a mustering
  // restriction that does nothing in play)
  const leftOut = (FJ[factionId] || {}).leftOutRules || {};
  for (const r of gw) {
    if (u.rules.some(x => lc(x) === lc(r))) continue;
    // (GW's "Cabal of Sorcerers (Aspiring Sorcerer only)" on the Rubric Marines' page: the rule Cabal of Sorcerers, which only that
    // model of the part has (partialRules, below))
    { const m = u._parts.length > 1 && /^(.*?) \(([^()]+?) only\)$/.exec(r); if (m) { if (!u.rules.some(x => lc(x) === lc(m[1]))) u.rules.push(typo(m[1])); continue; } }
    if (Object.keys(leftOut).some(x => lc(x) === lc(r))) { filled.push({ what: 'Rules line of ' + u.name + ' without ' + r, from: 'verify/sources/factions.json leftOutRules: ' + leftOut[Object.keys(leftOut).find(x => lc(x) === lc(r))] }); continue; }
    const same = u._dsRules.find(x => kind(x) === kind(r) && !/\*$/.test(x));
    if (same) { u.rules[u.rules.indexOf(same)] = r; u._dsRules[u._dsRules.indexOf(same)] = r; devs.push({ kind: 'bsdata', unit: u.id, field: 'rules', name: r, app: r, bsdata: same, why: 'GW’s datasheet prints ' + r + ' (BSData: ' + same + ')', file: G.files.join(', ') }); }
    // (a rule GW's 9 Dec 2026 changes add, Strategic Commander: last on the line, as verify/gw-dec9-rows.js writes it)
    else if (DEC9.some(c => c.op === 'rule' && !c.remove && c.rule === r && dec9Of(u, c.datasheet))) { u.rules.push(r); u._dsRules.push(r); devs.push({ kind: 'bsdata', unit: u.id, field: 'rules', name: r, app: r, bsdata: null, why: 'GW’s datasheet prints ' + r + '; BSData’s entry does not', file: G.files.join(', ') }); }
    else { u.rules.splice(u._dsRules.length ? u.rules.indexOf(u._dsRules[u._dsRules.length - 1]) + 1 : 0, 0, r); u._dsRules.push(r); devs.push({ kind: 'bsdata', unit: u.id, field: 'rules', name: r, app: r, bsdata: null, why: 'GW’s datasheet prints ' + r + '; BSData’s entry does not', file: G.files.join(', ') }); }
  }
  for (const r of u._dsRules.slice()) {
    if (gw.some(x => lc(x) === lc(r)) || /\*$/.test(r)) continue;
    // a weapon ability of a weapon of the unit ("Devastating Wounds" for the Vigilators' [DEVASTATING WOUNDS: PSYKER]): GW prints it on
    // the weapon, not under CORE ABILITIES; the Rules line names the weapons' abilities, so it stays
    { const k = lc(r); if (u.ranged.concat(u.melee).some(w => (w.kw || []).some(x => lc(x) === k || lc(x).startsWith(k + ' ') || lc(x).startsWith(k + ':')))) { filled.push({ what: 'Rules line of ' + u.name + ' keeps ' + r, from: 'a weapon ability of its weapons' }); continue; } }
    // (and a weapon ability one of the unit's own abilities gives this model's attacks: the Knight Warden's Thin Their Ranks, "Each time
    // this model makes a ranged attack that targets … that attack has the [DEVASTATING WOUNDS] ability"; not a Bondsman's, which gives
    // another model's weapons it, "weapons equipped by that model")
    { const k = lc(r), by = u.abilities.find(a => !a._e && bare(a.text || '').split(/(?<=\.)\s+/).some(t => /\bthis model makes an? (?:ranged |melee )?attack\b/i.test(t) && lc(t).includes('[' + k)));
      if (by) { filled.push({ what: 'Rules line of ' + u.name + ' keeps ' + r, from: 'the weapon ability ' + by.name + ' gives this model’s attacks' }); continue; } }
    // (and a core ability one of the unit's own abilities gives its own model, where the unit meets its condition: the Slaughterbound's
    // Lord of the Eightbound, "If this model is attached to a WORLD EATERS POSSESSED unit …, this model has the Deep Strike and Scouts 6"
    // abilities", leading Exalted Eightbound)
    { const re = new RegExp('\\bthis model has the\\b[^.]*\\b' + r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s.,*]|$)', 'i');
      const by = u.abilities.find(a => !a._e && bare(a.text || '').split(/(?<=\.)\s+/).some(t => re.test(t) && !/\bagainst\b/i.test(t)) && (m => !m || u.kw.some(k => lc(k) === lc(m[1].split(/\s+/).pop())))(/\battached to an? ([^.,]*?) unit\b/i.exec(bare(a.text || ''))));
      if (by) { filled.push({ what: 'Rules line of ' + u.name + ' keeps ' + r, from: by.name + ' gives its model ' + r }); continue; } }
    // an army rule of the faction that GW's datasheet names as the tag of one of its abilities ("Defender’s Duty (Bondsman)"): the
    // datasheet names it, so it stays on the Rules line, as on every approved Imperial Knights list
    if (F && (F.armyRules || []).some(x => lc(x.name) === lc(r)) && u.abilities.some(a => (a.tag || '').split(' · ').some(t => lc(t) === lc(r)))) { filled.push({ what: 'Rules line of ' + u.name + ' keeps ' + r, from: 'the army rule its ability’s tag names (' + u.abilities.filter(a => (a.tag || '').split(' · ').some(t => lc(t) === lc(r))).map(a => a.name + ' (' + r + ')').join(', ') + ', ' + G.files.join(', ') + ')' }); continue; }
    u.rules.splice(u.rules.indexOf(r), 1); u._dsRules.splice(u._dsRules.indexOf(r), 1);
    if (G.allyArmy.some(x => lc(x) === lc(r))) { devs.push({ kind: 'ally', unit: u.id, field: 'rules', name: r, app: null, bsdata: r, why: r + ' is an army rule of the unit’s own faction (' + G.ally + '): an allied unit does not have it', file: G.files.join(', ') }); continue; }
    devs.push({ kind: 'bsdata', unit: u.id, field: 'rules', name: r, app: null, bsdata: r, why: 'GW’s datasheet does not print ' + r, file: G.files.join(', ') });
  }
  // (a weapon ability of its rows' weapons none of its own weapons has: not its rule, as builder.js has it, 12 Dec 2026. A datasheet's
  // rules hold the weapon abilities of every option: the Hive Tyrant's Blast is its cannons', not the rule of one with no ranged weapon;
  // kept where one of its abilities, an enhancement's among them, names it: "that attack has the [DEVASTATING WOUNDS] ability")
  { const hk = (ks, r) => ks.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
    const rowW = u._parts.flatMap(p => { const S = (D.datasheets || {})[dsKeyOf(p)] || {}; return (S.ranged || []).concat(S.melee || []); }).flatMap(w => w.kw || []).map(lc);
    const own = u.ranged.concat(u.melee).flatMap(w => w.kw || []).map(lc);
    for (const r of u.rules.slice()) if (hk(rowW, r) && !hk(own, r) && !u.abilities.some(a => lc(bare(a.text || '')).includes('[' + lc(r)))) {
      u.rules.splice(u.rules.indexOf(r), 1); if (u._dsRules.includes(r)) u._dsRules.splice(u._dsRules.indexOf(r), 1);
      filled.push({ what: 'Rules line of ' + u.name + ' without ' + r, from: 'none of its weapons has [' + r.toUpperCase() + ']' }); } }
  // (IRONBUILT: it prints a core ability at the unit's level and the army rules at the models', so its order is not the datasheets': the
  // Rules line in the order of each part's DATASHEETS row, as builder.js writes it, the rest as read)
  if (IRONBUILT) { const ord = uniq(u._parts.flatMap(p => (((D.datasheets || {})[dsKeyOf(p)] || {}).rules || []).map(lc))), at = r => { const i = ord.indexOf(lc(r)); return i < 0 ? ord.length : i; };
    u.rules = u.rules.map((r, i) => [r, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(x => x[0]); }
  // a weapon ability BSData links to a weapon entry whose profiles (BSData's, New Recruit's and GW's) do not have it: not on the Rules line
  // (Belisarius Cawl's Blast, linked to the Solar atomiser, [MELTA 3]; deviations-nr.json declares it, play-test finding B10)
  for (const r of u.rules.slice()) {
    if (!(u._wRules || []).includes(r) || u._dsRules.includes(r) || gw.some(x => lc(x) === lc(r))) continue;
    const k = lc(r); if (u.ranged.concat(u.melee).some(w => (w.kw || []).some(x => lc(x) === k || lc(x).startsWith(k + ' ') || lc(x).startsWith(k + ':') || lc(x).startsWith(k + '-')))) continue;
    if (u.abilities.some(a => lc(bare(a.text || '')).includes(k))) continue;
    u.rules.splice(u.rules.indexOf(r), 1);
    devs.push({ kind: 'nr', unit: u.id, field: 'rules', name: r, app: null, bsdata: r, why: 'no weapon of the unit has [' + r.toUpperCase() + '] (BSData links ' + r + ' to a weapon entry whose profile does not have it)', file: G.files.join(', ') });
    filled.push({ what: 'Rules line of ' + u.name + ' without ' + r, from: 'none of its weapons has [' + r.toUpperCase() + ']' });
  }
  // a Feel No Pain its wargear gives only "against …" (Karanak's Brass Collar of Bloody Vengeance: "against Psychic Attacks and mortal
  // wounds"): not on the Rules line, where it would read as unconditional (GW's CORE ABILITIES do not print it); its When targeted line
  // keeps the condition
  for (const r of u.rules.slice()) {
    if (!/^Feel No Pain(?: \d\+)?$/i.test(r) || u._dsRules.some(x => lc(x) === lc(r)) || gw.some(x => lc(x) === lc(r))) continue;
    const by = u.abilities.find(a => new RegExp('\\bFeel No Pain' + (/\d\+$/.test(r) ? ' ' + r.slice(-2).replace('+', '\\+') : '') + '(?![\\d+])[^.]*?\\bagainst\\b', 'i').test(bare(a.text || '')));
    if (!by) continue;
    u.rules.splice(u.rules.indexOf(r), 1);
    devs.push({ kind: 'nr', unit: u.id, field: 'rules', name: r, app: null, bsdata: r, why: by.name + ' gives Feel No Pain only against what it names', file: G.files.join(', ') });
    filled.push({ what: 'Rules line of ' + u.name + ' without ' + r, from: by.name + ': “' + bare(by.text) + '” (its When targeted line keeps the condition)' });
  }
  // a core ability only some parts of an attached unit have (Trajann's Feel No Pain 5+, not the Allarus Custodians'): the model
  // that has it (partialRules), from each datasheet's CORE ABILITIES (Leader / Support: a character's own, never marked)
  if (u._parts.length > 1 && G.byPart.every(Boolean)) {
    const pr = {};
    for (const r of u.rules) {
      if (/^(Leader|Support)$/.test(r)) continue;
      const has = G.byPart.filter(x => x.core.some(c => lc(c) === lc(r)));
      // (not when an ability of each part without it gives it that rule: the Lord Exultant's Lord of the Host, "If this model is
      // attached to an EMPEROR’S CHILDREN BATTLELINE unit …, this model has the Infiltrators and Scouts 6" abilities", attached to
      // Infractors, a BATTLELINE unit: every model then has Scouts 6")
      const re = new RegExp('\\bthis model has the\\b[^.]*\\b' + r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s.,]|$)', 'i');
      const gives = p => u.abilities.find(a => a.who === p.name && re.test(bare(a.text || '')) && (m => !m || u.kw.some(k => lc(k) === lc(m[1].split(/\s+/).pop())))(/\battached to an? ([^.,]*?) unit\b/i.exec(bare(a.text || ''))));
      const lack = G.byPart.filter(x => !has.includes(x));
      // (nor when the part that has it gives it to the whole unit, "This unit has Deep Strike": Nazdreg’s Know-wotz; a leader’s “this
      // unit” is the attached unit, Core Rules 19.04)
      const reU = new RegExp('\\bthis unit has\\b[^.]*\\b' + r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s.,*]|$)', 'i');
      const toUnit = has.length === 1 && u.abilities.find(a => a.who === has[0].name && reU.test(bare(a.text || '')));
      if (toUnit) { filled.push({ what: 'no partialRules ' + u.name + ' for ' + r, from: toUnit.name + ' (' + has[0].name + ') gives the unit ' + r + ' (“This unit has”: the attached unit)' }); continue; }
      if (has.length === 1 && lack.length && lack.every(gives)) { filled.push({ what: 'no partialRules ' + u.name + ' for ' + r, from: lack.map(p => p.name + '’s ' + gives(p).name).join(', ') + ' gives it ' + r + ' (the unit has the keyword its condition names)' }); continue; }
      if (has.length === 1) pr[r] = has[0].name;
      // (a core ability no part's page prints, which an ability of one part gives that part's model: the Slaughterbound's Scouts 6", from
      // Lord of the Eightbound)
      if (!has.length) { const giv = G.byPart.filter(x => u.abilities.some(a => a.who === x.name && re.test(bare(a.text || ''))));
        if (giv.length && giv.length < G.byPart.length) pr[r] = giv.map(x => x.name).join(' and '); }
    }
    // (and a rule BSData gives one model of a part only, "Cabal of Sorcerers (Aspiring Sorcerer only)": that model and the parts that
    // have it themselves)
    for (const [r, who] of Object.entries(u._onlyRules || {})) if (u.rules.includes(r) && !pr[r]) pr[r] = who;
    // (a core ability an enhancement gives its bearer, "The bearer has the Deep Strike ability" (Disciple of Khorne), where the other
    // parts' pages do not print it: the bearer's)
    for (const ab of u.abilities.filter(a => a._e && a.who)) {
      const m = /\bThe bearer has the (.+?) abilit(?:y|ies)\b/.exec(bare(ab.text || '')); if (!m) continue;
      for (const n of m[1].split(/,\s*|\s+and\s+/)) { const r = u.rules.find(x => lc(x) === lc(n.trim())); if (!r || pr[r]) continue;
        const has = G.byPart.filter(x => x.core.some(c => lc(c) === lc(r))); if (!has.length) pr[r] = ab.who; }
    }
    for (const r of u.rules) {
      const only = G.byPart.map(x => (x.army.concat(x.core).map(y => /^(.*?) \(([^()]+?) only\)$/.exec(y)).find(m => m && lc(m[1]) === lc(r)) || [])[2]);
      if (pr[r] || !only.some(Boolean)) continue;
      pr[r] = G.byPart.map((x, i) => x.army.concat(x.core).some(y => lc(y) === lc(r)) ? x.name : only[i]).filter(Boolean).join(' and ');
    }
    if (Object.keys(pr).length) { u.partialRules = pr; filled.push({ what: 'partialRules ' + u.name + ': ' + JSON.stringify(pr), from: 'the datasheets’ CORE ABILITIES (' + G.files.join(', ') + ')' + (u._onlyRules ? ' and BSData’s "(… only)" rules' : '') }); }
  }
  // (a rule GW's 9 Dec 2026 changes take off a datasheet's Rules line, op rule remove: Lion El'Jonson's Feel No Pain 4+*, The Watchers')
  if (!argv.includes('--emit')) for (const c of DEC9.filter(c => c.op === 'rule' && c.remove && dec9Of(u, c.datasheet))) if (u.rules.includes(c.rule)) { u.rules = u.rules.filter(x => x !== c.rule); filled.push({ what: 'Rules line of ' + u.name + ' without ' + c.rule, from: 'verify/sources/gw-dec9-datasheets.json (' + c.gw.file + ')' }); }
  // a model with a GW datasheet of its own (ownModels: Sir Hekhtur): a core ability only its page prints is that model's (partialRules,
  // his Lone Operative), and a keyword only one of the two pages prints is that page's model's (kwOnly: VEHICLE … CANIS REX the Canis
  // Rex model's, INFANTRY and SIR HEKHTUR his), each in its page's order sorted by name
  for (const o of ownModels(u)) {
    const P = wahaDs(nm(o.part.name)), coreOf = W => wahaSectionsOf(WW.wahaPage(nm(W === P ? o.part.name : o.name), pageFac(o.part.name))).core.map(typo);
    const mainCore = coreOf(P), pr = {};
    for (const r of coreOf(o.W)) if (u.rules.some(x => lc(x) === lc(r)) && !mainCore.some(x => lc(x) === lc(r))) pr[u.rules.find(x => lc(x) === lc(r))] = o.name;
    if (Object.keys(pr).length) { u.partialRules = Object.assign(u.partialRules || {}, pr); filled.push({ what: 'partialRules ' + u.name + ': ' + JSON.stringify(pr), from: 'verify/.cache/waha/ds/' + o.W.file + ' (CORE ABILITIES of the model’s own datasheet)' }); }
    const kOf = W => W.ds.keywords.map(gwKw), kA = kOf(P), kB = kOf(o.W), app = k => u.kw.find(x => gwKw(x) === k);
    const mainRow = (u.stats.find(r => r._part === o.part && lc(r._base) === lc(nm(o.part.name))) || {})._base || nm(o.part.name);
    const ko = {};
    for (const k of kA.filter(k => !kB.includes(k)).map(app).filter(Boolean).sort()) ko[k] = typo(nm(mainRow));
    for (const k of kB.filter(k => !kA.includes(k)).map(app).filter(Boolean).sort()) ko[k] = o.name;
    if (Object.keys(ko).length) { u.kwOnly = Object.assign(u.kwOnly || {}, ko); filled.push({ what: 'kwOnly ' + u.name + ': ' + JSON.stringify(ko), from: 'verify/.cache/waha/ds/' + P.file + ' and ' + o.W.file + ' (KEYWORDS of each)' }); }
  }
  // a leader: the unit it leads must be one GW's LEADER section names
  if (u.leads && G.leader.length && !G.leader.some(x => lc(x) === lc(u.leads))) want(u.name, 'leads ' + u.leads, 'GW’s LEADER section (' + G.files[0] + ') does not name it');
}

// ---------------------------------------------------------------- army rules data.js lacks: the ones the units name
const ruleNames = uniq(units.flatMap(u => u.rules));
if (!F) {
  const W = wahaArmyRules();
  // the army rules the units name, and those the list's detachment rules name ("Favoured ka’tah: RENDAX")
  const detText = detIds.flatMap(id => detRulesOf((F && F.detachments[id]) || facSrc.detachments[id])).map(r => bare(r.text)).join('\n');
  // and the ones named as a keyword of the list's units ("Anathema Psykana": the rule that lets the list take those units)
  const kws = new Set(units.flatMap(u => u.kw.map(k => lc(k.replace(/^Faction: /, '')))));
  // and the ones whose sub-headings a unit's ability names (Special Move Types: the Impulsor's Rapid Disembarkation names the
  // "shock disembark move")
  const abText = lc(units.flatMap(u => u.abilities.map(a => bare(a.text || ''))).join('\n'));
  const heads = r => r.lines.map(l => bare(l).replace(/\d+\.\d+$/, '').trim()).filter(t => /^[A-Z][A-Z -]{5,}$/.test(t));
  // (a faction to be catalogued, verify/sources/factions.json catalogFactions: every army rule of its page, the faction's whatever list
  // comes first: an import of any list of it, builder.js, finds them all; The Ravenwing and The Deathwing of the Dark Angels give keywords)
  const all = !!(FJ[factionId] || {}).catalogFactions;
  for (const r of W) {
    if (!all && !ruleNames.some(n => lc(n) === lc(r.name)) && !lc(detText).includes(lc(r.name)) && !kws.has(lc(r.name)) && !heads(r).some(t => abText.includes(lc(t)))) continue;
    const ar = { name: typo(r.name) };
    ar.text = ruleLines(r.lines).join('\n');
    // a FAQ GW's Faction Pack prints about it (its Rules Updates), quoted: verify/sources/hand/<army>.json armyRules.<name>.faq, each
    // "*FAQ (Faction Pack 1.2): <question> <answer>*" (verify/texts.js checks it in the pack)
    // GW's Faction Pack words where Wahapedia's differ (armyRules.<name>.texts: { from, to, why }, exactly once): Reanimation Protocols,
    // whose Rules Update "Change to" has no Example paragraph
    { const fx = ((HAND.armyRules || {})[ar.name] || {}).texts;
      if (fx) { if (ar.text.split(fx.from).length !== 2) want('army rule ' + ar.name, 'hand file text', 'its words are not there exactly once'); else { ar.text = ar.text.replace(fx.from, fx.to); handDone.push({ what: 'GW’s words in ' + ar.name, by: 'hand (Claude)', text: fx.why }); } } }
    for (const q of ((HAND.armyRules || {})[ar.name] || {}).faq || []) { ar.text += '\n' + q; handDone.push({ what: 'FAQ on ' + ar.name, by: 'hand (Claude), quoted', text: q }); }
    facSrc.armyRules.push(ar);
    filled.push({ what: 'army rule ' + r.name, from: 'Wahapedia ' + factionId + '.txt (Army Rules)' });
  }
}
// rules no glossary entry opens
const known = n => (F ? F.armyRules : facSrc.armyRules).some(r => lc(r.name) === lc(n)) || D.ruleAliases.some(([re]) => re.test(n)) || Object.keys(D.rules).some(k => lc(k) === lc(n)) ||
  detIds.some(id => detRulesOf((F && F.detachments[id]) || facSrc.detachments[id]).some(r => lc(r.name) === lc(n)));
// a core ability data.js lacks ("Damaged 5"): its section in Wahapedia's core rules ("DAMAGED24.39"); a line GW's Core Rules PDF
// does not print is marked as Wahapedia's (verify/texts.js checks it there)
const newRules = {}, newAliases = [];
const coreTxt = fs.readFileSync(path.join(ROOT, 'verify/.cache/waha/core.txt'), 'utf8').split('\n');
const gwCore = fs.readdirSync(path.join(ROOT, 'verify/.cache/gw')).filter(f => /core_rules.*\.txt$|universal_rules.*\.txt$/.test(f)).map(f => fs.readFileSync(path.join(ROOT, 'verify/.cache/gw', f), 'utf8')).join('\n');
const squashT = t => nm(t.replace(/\*\*/g, '')).toLowerCase().replace(/[^a-z0-9]/g, '');
for (const n of ruleNames) {
  if (known(n)) continue;
  const base = nm(n).replace(/\s+(?:\d+\+?\*?|D\d+(?:[+-]\d+)?|\d+")$/, '');
  const k = coreTxt.findIndex(l => new RegExp('^\\[?' + base.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\]?\\d\\d\\.\\d\\d$').test(l.trim()));
  if (k < 0 || newRules[base]) { if (k < 0) want('rules', 'rule ' + n, 'no entry in data.js RULES or the faction’s army rules, and no core rules section of that name: add GW’s wording'); continue; }
  const body = [];
  for (let j = k + 1; j < coreTxt.length && !/^\[?[A-Z][A-Z \-’']+\]?\d\d\.\d\d$/.test(coreTxt[j].trim()) && !/^#/.test(coreTxt[j]); j++) if (coreTxt[j].trim()) body.push(coreTxt[j].trim());
  const inGW = l => squashT(gwCore).includes(squashT(l));
  newRules[base] = body.map(l => inGW(l) ? l : '*Wahapedia core rules (not in GW’s Core Rules PDF, 01-06): ' + l + '*').join('\n');
  newAliases.push(base);
  filled.push({ what: 'glossary rule ' + base + ' (for ' + n + ')', from: 'Wahapedia core rules ' + coreTxt[k].trim() + (body.every(inGW) ? ', every line also in GW’s Core Rules' : ', marked as Wahapedia’s: GW’s Core Rules PDF (01-06) does not print it') });
}

// ---------------------------------------------------------------- --emit <file>: the reading as data (verify/from-bsdata.js)
// The units as read from BSData and checked against GW's datasheets (stats, weapons, keywords, base sizes, ability words, the Rules
// line: every GW-over-BSData step above), the detachments data.js lacks (from Wahapedia), and everything listed on the way, before
// anything of data.js's own lists is taken over (a datasheet row another list has) and before anything is written: the faction
// catalogue import builds its DATASHEETS rows and FACTIONS detachments from this, with the same code as every list.
if (argv.includes('--emit')) {
  const outF = path.resolve(argv[argv.indexOf('--emit') + 1]);
  const clean = v => JSON.parse(JSON.stringify(v, (k, x) => k.startsWith('_') ? undefined : x));
  const parts = u => u._parts.map(p => ({ name: typo(nm(p.name)), entryId: lastId(p.entryId) }));
  const raw = new Map([...readOf.entries()].map(([u, r]) => [u, clean(r)]));
  fs.mkdirSync(path.dirname(outF), { recursive: true });
  fs.writeFileSync(outF, JSON.stringify({
    units: units.map(u => Object.assign(clean(u), { parts: parts(u), dsRules: u._dsRules, raw: raw.get(u) || null, stats: u.stats.map(r => Object.assign(clean(r), { base0: r._base })) })),
    detachments: clean(facSrc.detachments), detachmentIds: detIds, newRules, devs: clean(devs), gwDevs: clean(gwDevs), gwFixed, gwNames: clean(gwNames),
    gwFacts: Object.fromEntries(gwFacts), gwRules: Object.fromEntries([...gwRules].map(([k, v]) => [k, clean(v)])), dispDevs: clean(dispDevs), todo, filled, datasheets: [...dsWant], bsChecked
  }, null, 1) + '\n');
  console.log('emitted ' + units.length + ' units, ' + Object.keys(facSrc.detachments).length + ' new detachments to ' + path.relative(ROOT, outF) + '; ' + todo.length + ' not filled mechanically');
  process.exit(0);
}

// ---------------------------------------------------------------- the army
const army = { id: armyId, name: typo(nm(R.name)), faction: factionId, points: +bsm[2] || null, pointsUsed: ptsOf(R), battleSize: bsm[1] || null, disposition, detachments: detIds };
if (Object.keys(config).length) army.config = config;
// the export carries no date: the day it was committed (git), else the file's
// (a copy of the folder without git, verify/reimport.js's: the git of the folder it copies, KODEX_GIT_ROOT)
const gitDate = spawnSync('git', ['log', '-1', '--format=%cs', '--', path.relative(ROOT, path.resolve(srcFile))], { cwd: process.env.KODEX_GIT_ROOT || ROOT, encoding: 'utf8' }).stdout.trim();
const dt = gitDate ? new Date(gitDate + 'T12:00:00Z') : fs.statSync(srcFile).mtime;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
army.source = 'New Recruit, exported ' + dt.getUTCDate() + ' ' + MON[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear() + ' (JSON)';
filled.push({ what: 'source date ' + army.source, from: gitDate ? 'the commit that added ' + path.basename(srcFile) + ' (the export has no date)' : 'the file date (the export has no date)' });
// (the hand file's source, where the list was first imported from New Recruit's PDF of the same list, which prints the day it was
// exported: that line, as the list has always shown it)
if (HAND.source) { army.source = HAND.source.text; handDone.push({ what: 'source ' + army.source, by: 'hand (Claude)', text: HAND.source.why || '' }); }

// ---------------------------------------------------------------- --compare: the reading against a list data.js already has
if (flag('--compare')) {
  const A = D.armies.find(a => a.id === armyId);
  if (!A) { console.error('no army ' + armyId + ' in data.js'); process.exit(2); }
  const out = [], gwOut = [];
  const clean = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o, (k, v) => ['from', 'printed'].includes(k) ? undefined : v));
  const F2 = ['role', 'pts', 'copies', 'ptsNote', 'enhancement', 'enhOn', 'upgrade', 'warlord', 'warlordOn', 'leads', 'support', 'also', 'models', 'unplaced', 'gear', 'stats', 'ranged', 'melee', 'rules', 'kw', 'kwNote'];
  for (const k of ['name', 'faction', 'points', 'pointsUsed', 'battleSize', 'disposition', 'detachments', 'config']) if (JSON.stringify(A[k]) !== JSON.stringify(army[k])) out.push('army.' + k + ': data.js ' + JSON.stringify(A[k]) + ', export ' + JSON.stringify(army[k]));
  const pool = A.units.slice();
  for (const u of units) {
    const m = pool.find(x => x.name === u.name && (x.leads || null) === (u.leads || null) && x.pts === u.pts && (x.enhancement || null) === (u.enhancement || null)) || pool.find(x => x.name === u.name && (x.leads || null) === (u.leads || null));
    if (!m) { out.push(u.id + ': not in data.js'); continue; }
    pool.splice(pool.indexOf(m), 1);
    // a difference the export's reading already has, or one GW's documents made (base guide, datasheet): listed apart
    const raw = readOf.get(u) || {}, eq = (x, y) => JSON.stringify(clean(x) || null) === JSON.stringify(clean(y) || null);
    for (const k of F2) { const hk = k === 'kwNote' ? ((HAND.units || {})[m.id] || {}).kwNote : undefined, a = clean(m[k]), b = clean(hk !== undefined ? hk : u[k]); if (!eq(a, b)) (eq(a, raw[k]) ? gwOut : out).push(m.id + '.' + k + ':\n    data.js ' + JSON.stringify(a) + '\n    export  ' + JSON.stringify(b)); }
    const an = m.abilities.map(a => [a.who || '', a.name, a.tag || ''].join('|')), bn = u.abilities.map(a => [a.who || '', a.name, a.tag || ''].join('|'));
    if (JSON.stringify(an) !== JSON.stringify(bn)) out.push(m.id + '.abilities (who|name|tag):\n    data.js ' + JSON.stringify(an) + '\n    export  ' + JSON.stringify(bn));
    for (const ab of u.abilities) { const x = m.abilities.find(y => y.name === ab.name && (y.who || '') === (ab.who || '')); if (x && x.text !== ab.text) out.push(m.id + '.abilities[' + ab.name + '].text:\n    data.js ' + JSON.stringify(x.text) + '\n    export  ' + JSON.stringify(ab.text)); }
  }
  // (a reference sheet of models on another sheet's datasheet, ref.of: built after this comparison, from that sheet)
  for (const x of pool) if (!(x.ref && x.ref.of)) out.push(x.id + ': in data.js, not in the export');
  console.log('# ' + armyId + ': ' + units.length + ' units from the export; ' + out.length + ' difference(s) in the reading; ' + gwOut.length + ' more from GW’s documents\n' + out.map(x => '- ' + x).join('\n') +
    (gwOut.length ? '\n## from GW’s documents (base size guide, datasheet), where data.js has the export’s value\n' + gwOut.map(x => '- ' + x).join('\n') : ''));
  process.exit(0);
}

// ---------------------------------------------------------------- labels: verify/derive.js on the words written
// (done after the rows are in data.js, so derive.js reads them as the app will; see writeLabels below)

// ---------------------------------------------------------------- a datasheet another list has: its row's facts are the app's
// One datasheet, one truth (docs/tables.md): a unit whose datasheet DATASHEETS already has (the same faction and BSData id; that row
// passed the gate and was signed off) takes the row's facts, not this run's reading of the same sources: stats, weapon values and
// keywords, abilities (words, tags, labels, When targeted lines), the Rules line. What the list itself changes stays the list's: a value
// a rule of the list gives (the row's `own` value is then the datasheet's), an enhancement's ability, a rule only the list's wargear or
// enhancement brings (Hunter’s Eye's Ignores Cover). Where the two readings differ, the row's value is kept and the difference is
// listed in the report ("Kept from the datasheet row"): a fact to settle on the datasheet, for every list that has it.
// GW's words where Wahapedia's transcription of an ability differs (the hand file's units.<id>.texts: { <ability>: { from, to, why } }),
// exactly once: before a datasheet row another list has is compared with this reading (the Faction Pack's words on both)
for (const [uid, h] of Object.entries(HAND.units || {})) {
  const u = units.find(x => x.id === uid); if (!u) continue;
  for (const [an, fx] of Object.entries(h.texts || {})) {
    const ab = u.abilities.find(a => a.name === an);
    if (!ab || String(ab.text).split(fx.from).length !== 2) { want(uid + ' · ' + an, 'hand file text', 'its words "' + fx.from + '" are not there exactly once'); continue; }
    ab.text = ab.text.replace(fx.from, fx.to); handDone.push({ what: 'GW’s words in ' + u.name + ' · ' + an + ': "' + fx.to + '"', by: 'hand (Claude)', text: fx.why });
  }
}
// (the rows the hand file names (keptRows), and the rows the owner's lists held when they left the app (verify/sources/rows, 11 Dec
// 2026: verify/tables.js keptRows): signed-off facts, the app's, as when another list has the datasheet)
const KEPT_ROWS = (HAND.keptRows || []).concat([...require('./tables').keptRows().keys()]);
const reusedRows = [];        // { unit, what, row, reading }
const gwRows = [];            // { unit, key, what, row, gw }: GW's value where the row has another (the row is to be settled on it)
const reusedAbs = new Set();  // "<unit name> · <ability>": the row's labels, which the labels step below leaves as they are
{
  const S0 = (D.datasheets || {});
  const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  // (a unit of several parts, a leader and the unit it leads: each part whose datasheet another list has, its own rows: its stats
  // row, the weapons and abilities that part carries (who), its Rules line kept in the unit's)
  for (const u of units) for (const p of u._parts) {
    const multi = u._parts.length > 1, pn = partName0(p);
    const hit = (k => k && S0[k] ? [k, S0[k]] : undefined)(dsKeyOf(p));
    // (another list's: a row only this list has, from an earlier run of this file, is this run's to write again)
    // (and a row this list took over from a list the owner retired, the hand file's keptRows: its signed-off facts stay the app's, as
    // when another list has it; Simple but effective's from Melee and Ooga booga)
    const other = hit && (D.armies.some(a => a.id !== armyId && a.faction === factionId && a.units.some(x => x.name === hit[1].name || x.leads === hit[1].name || (x.also || []).some(c => c.name === hit[1].name))) || KEPT_ROWS.includes(hit[0]));
    if (!other) continue;
    const [key, S] = hit, note = (what, row, reading) => reusedRows.push({ unit: u.id, key, what, row, reading });
    const mineW = r => !multi || r.who === pn;
    for (const r of u.stats) {
      const sr = (S.stats || []).find(x => x.name === r._base || x.name === r.name); if (!sr) continue;
      for (const k of ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InSv', 'base']) {
        if (!(k in sr)) continue;
        const mine = r.own && k in r.own ? r.own[k] : r[k];
        if (same(mine, sr[k])) continue;
        note('stats ' + r.name + ' ' + k, sr[k], mine);
        if (r.own && k in r.own) r.own[k] = sr[k]; else r[k] = sr[k];
      }
      // (a datasheet value the row has no column for, the Norn Assimilator's InSv – under Synaptoprescience's 4+: the row's, none)
      if (r.own) { for (const k of Object.keys(r.own)) if (!(k in sr)) delete r.own[k]; if (!Object.keys(r.own).length) delete r.own; }
    }
    for (const kind of ['ranged', 'melee']) for (const r of u[kind]) {
      if (!mineW(r)) continue;
      const sr = (S[kind] || []).find(x => x.name === r.name && (x.group || null) === (r.group || null)); if (!sr) continue;
      for (const k of ['range', 'A', 'BS', 'WS', 'S', 'AP', 'D']) {
        if (!(k in sr)) continue;
        const mine = r.own && k in r.own ? r.own[k] : r[k];
        if (same(mine, sr[k])) continue;
        note(kind + ' ' + (r.group ? r.group + ' - ' : '') + r.name + ' ' + k, sr[k], mine);
        if (r.own && k in r.own) r.own[k] = sr[k]; else r[k] = sr[k];
      }
      if ('kw' in sr && !same([...(r.kw || [])].sort(), [...sr.kw].sort())) note(kind + ' ' + (r.group ? r.group + ' - ' : '') + r.name + ' keywords (not changed: a rule of the list may add one)', sr.kw.join(', ') || '–', (r.kw || []).join(', ') || '–');
    }
    // abilities: the row's, in its order, then the list's own (an enhancement's); a part's in the place its abilities had
    const mineAbs = u.abilities.filter(a => !multi || a.who === pn), out = [];
    for (const sa of S.abilities || []) {
      // (one datasheet: by its name, its who this reading's, "Crimson King: pick one" where the row has another list's)
      let i = mineAbs.findIndex(a => a.name === sa.name && (multi || (a.who || null) === (sa.who || null)));
      if (i < 0 && !multi) i = mineAbs.findIndex(a => a.name === sa.name && !(S.abilities || []).some(x => x !== sa && x.name === sa.name));
      // (the row's ability under another name, word for word the same: Wahapedia's "Unnatural Resilience" for the row's (BSData's)
      // "Unnatural Resistance"; GW's name, below, else the row's is kept and the difference listed)
      const bareT = t => lc(plainBS(t)).replace(/[^a-z0-9]+/g, ' ').trim();
      if (i < 0 && sa.text) { i = mineAbs.findIndex(a => !a._e && a.text && !(S.abilities || []).some(x => x.name === a.name) && bareT(a.text) === bareT(sa.text)); if (i >= 0 && !mineAbs[i]._gw) note('ability ' + sa.name + ' name', sa.name, mineAbs[i].name); }
      const a = i >= 0 ? mineAbs.splice(i, 1)[0] : null;
      // (a row ability this reading lacks is carried only where another list shows it: one the catalogue alone gave the row, a
      // datasheet's Leader text no list's unit has, stays off the list, as for every list (docs/catalog.md: what a list shows does not change))
      if (!a && !(HAND.keptRows || []).includes(key) && !D.armies.some(ar => ar.id !== armyId && ar.units.some(x => (x.name === S.name || x.leads === S.name || (x.also || []).some(c => c.name === S.name))
        && (x.abilities || []).some(y => y.name === sa.name && (!y.who || y.who === S.name || /: pick one$/.test(y.who)))))) {
        note('ability ' + sa.name + ' (the catalogue’s: no list shows it, not carried)', 'on the row', 'not in this reading'); continue; }
      // (nor where this list, as data.js has it, does not show it: a re-import gives the list what it shows (docs/catalog.md); the row's
      // Leader ability, which Emperor's Chosen shows for Trajann Valoris and Lite Knights does not)
      { const A0u = ((D.armies.find(x => x.id === armyId) || {}).units || []).find(x => x.id === u.id);
        if (!a && A0u && !(A0u.abilities || []).some(y => y.name === sa.name)) { note('ability ' + sa.name + ' (this list does not show it, not carried)', 'on the row', 'not in this reading'); continue; } }
      // (GW's name and words, where this reading has them from GW's datasheet and the row has others, BSData's: GW's, for the row too;
      // markup alone keeps the row's: GW's markup normalisation, as verify/words.js compares (bold, "- " bullets, line breaks, a
      // typographic hyphen; Bloody Fury's bullets, Driven by Ultimate Rage's "Re‐roll **hit rolls**"))
      const gwName = a && a._gw && a.name !== sa.name, gwText = a && a._gw && a.text !== undefined && GWO.norm(a.text) !== GWO.norm(sa.text || '');
      for (const k of new Set(Object.keys(sa).concat(a ? Object.keys(a) : []))) {
        if (k === 'name' || k === 'who' || k.startsWith('_') || (k === 'text' && gwText)) continue;
        // (labels and When targeted lines come later in this run, from derive.js and the hand file: only a value it has is compared)
        if (!a || (a[k] === undefined && !['text', 'tag', 'damaged'].includes(k))) continue;
        if (!same(a[k], sa[k])) note('ability ' + sa.name + ' ' + k, sa[k], a[k]);
      }
      if (!a) note('ability ' + sa.name, 'on the row', 'not in this reading');
      const o = Object.assign({}, sa); if (multi) o.who = pn; else if (a) { if (a.who) o.who = a.who; else delete o.who; }
      if (gwName) { o.name = a.name; gwRows.push({ unit: u.id, key, what: 'ability ' + sa.name + ' name', row: sa.name, gw: a.name }); }
      if (gwText) { o.text = a.text; gwRows.push({ unit: u.id, key, what: 'ability ' + a.name + ' text', row: sa.text, gw: a.text }); }
      // (a note that names another list's detachment rule, Singular Purpose's "With Enraged Behemoths’ …": that list's, not carried)
      if (o.note) { const F1 = (D.factions || {})[factionId] || {}, mine = new Set(army.detachments);
        const theirs = Object.entries(F1.detachments || {}).filter(([id]) => !mine.has(id)).flatMap(([, x]) => [x.rule].concat(x.moreRules || []).filter(Boolean).map(r => r.name));
        const by = theirs.find(n => n && o.note.includes(n)); if (by) { note('ability ' + sa.name + ' note (' + by + ', another list’s detachment rule: not carried)', o.note, a ? a.note : undefined); delete o.note; } }
      if (a) for (const k of Object.keys(a)) if (k.startsWith('_')) Object.defineProperty(o, k, { value: a[k], enumerable: false, writable: true, configurable: true });
      out.push(o); reusedAbs.add(u.name + ' · ' + (multi ? pn + ' · ' : '') + o.name);
    }
    for (const a of mineAbs) { if (!a._e && !a._ra) note('ability ' + a.name, 'not on the row', 'in this reading'); out.push(a); }
    if (!multi) u.abilities = out;
    else { const at = u.abilities.findIndex(a => a.who === pn), rest = u.abilities.filter(a => a.who !== pn); rest.splice(at < 0 ? rest.length : u.abilities.slice(0, at).filter(a => a.who !== pn).length, 0, ...out); u.abilities = rest; }
    // the Rules line: the row's, then a rule only this list's units bring (its wargear's or enhancement's); a part's row: its rules
    // stay in the unit's line (the other part's too)
    if (S.rules) {
      // (a rule the row spells otherwise, New Recruit's straight apostrophe in "Martial Ka'tah": the row's spelling, one rule)
      u.rules = uniq(u.rules.map(r => S.rules.find(x => typo(x) === typo(r)) || r));
      // (but not a weapon ability of the row's weapons none of the unit's weapons has, as builder.js has it (12 Dec 2026): the row's
      // rules hold every option's)
      const hk = (ks, r) => ks.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
      const rowW = (S.ranged || []).concat(S.melee || []).flatMap(w => w.kw || []).map(lc), ownW = u.ranged.concat(u.melee).flatMap(w => w.kw || []).map(lc);
      const notCarried = r => hk(rowW, r) && !hk(ownW, r) && !u.abilities.some(a => lc(bare(a.text || '')).includes('[' + lc(r)));
      const extra = u.rules.filter(r => !S.rules.includes(r)), lost = S.rules.filter(r => !u.rules.includes(r) && !notCarried(r));
      if (lost.length) note('rules', S.rules.join(', '), u.rules.join(', '));
      if (!multi) {
        u.rules = S.rules.filter(r => u.rules.includes(r) || !notCarried(r)).concat(extra);
        if (extra.length) filled.push({ what: 'Rules line of ' + u.name + ': the datasheet row’s, and ' + extra.join(', ') + ' (not on the row: this list’s own)', from: 'DATASHEETS ' + key });
      } else if (lost.length) u.rules = uniq(u.rules.concat(lost));
    }
    // (a keyword the row spells otherwise by case alone, IRONBUILT's "GRAV-ASSAULT" read as "Grav-Assault" where the row has New
    // Recruit's "Grav-assault": the row's spelling, one keyword)
    if (S.kw) u.kw = u.kw.map(k => { const r = S.kw.find(x => x !== k && lc(x) === lc(k)); if (r) note('keyword ' + k, r, k); return r || k; });
    // keywords: a keyword GW's datasheet prints that the export lacks, which the row was settled without (the Tyrannofex's FRAME,
    // from Wahapedia's errata line GW's Faction Pack does not print: the row's srcNote says so): the row's, as for every list
    if (!multi && S.kw) for (const d of gwDevs.filter(x => x.unit === u.id && x.kind === 'kw' && x.app && !x.bsdata && !S.kw.includes(x.app) && u.kw.includes(x.app))) {
      note('keyword ' + d.app, 'not on the row', 'GW’s datasheet (' + d.file + ')'); u.kw.splice(u.kw.indexOf(d.app), 1); d.kept = true;
    }
    // (and the row's note on its sources, srcNote: the Tyrannofex's FRAME)
    if (!multi && S.srcNote !== undefined && u.srcNote === undefined) u.srcNote = S.srcNote;
    filled.push({ what: (multi ? u.name + ' (' + pn + ')' : u.name) + ': the facts of the datasheet row ' + key + ' (another list has it)', from: 'data.js DATASHEETS' });
  }
}

// ---------------------------------------------------------------- source for data.js
// ---------------------------------------------------------------- the hand file's unit columns (verify/sources/hand/<army>.json units)
// an ability's When targeted line (def, AI-written, with its fingerprint), the unit's weapon footnotes (mods) and auras, and a stats
// value a rule of the list gives that the export does not show (the Impulsor's Shield Dome 5+ InSv)
// a model on a base of its own for its wargear (GW's base size guide: "Skitarii Rangers/Skitarii Vanguard: Transuranic Arquebus  60x35.5mm
// Oval Base"): its stats row's baseWith { <wargear>: <base> }, as Bases & proxies counts it (verify/bases.js checks it)
{
  const G0 = baseGuide.guide(), secRows = secs => [].concat(secs).flatMap(x => { const k = Object.keys(G0.factions).find(y => baseGuide.norm(y) === baseGuide.norm(x)); return k ? G0.factions[k] : []; });
  for (const u of units) for (const p of u._parts) {
    const ally = allyByName.get(nm(p.name)), rowsG = secRows(ally ? (FJ[ALLIES[ally]] || {}).baseGuide || ally : (FJ[factionId] || {}).baseGuide || facName)
      .filter(g => g.models && g.models.units.some(x => baseGuide.loose(x) === baseGuide.loose(nm(p.name))) && g.models.models.length);
    for (const g of rowsG) for (const gear of uniq(u.gear.flat())) {
      if (!g.models.models.some(x => baseGuide.loose(x) === baseGuide.loose(gear))) continue;
      const mine = u.stats.filter(r => r._part === p); const r = mine.length === 1 ? mine[0] : null;
      if (!r || r.base === g.base) continue;
      r.baseWith = Object.assign(r.baseWith || {}, { [gear]: g.base });
      filled.push({ what: u.name + ' · ' + r.name + ' baseWith ' + gear + ': ' + g.base, from: G0.file + ' line ' + g.line + ' ("' + g.name + '  ' + g.printed + '")' });
    }
  }
}
// an enhancement whose words give the bearer an invulnerable save ("The bearer has a 5+ invulnerable save.", Sanctuary), better than the
// row's (or the same against all attacks where the datasheet's is against ranged attacks only, "5+*"): the row's InSv, marked as that
// enhancement's (from), with what New Recruit prints (printed): BSData's enhancement changes no InSv (deviations-nr.json declares it)
// (the bearer's row only: the stats row of the part that has the enhancement, when that part has one row)
for (const u of units) {
  for (const ab of u.abilities.filter(a => a._e)) {
    const m = /\bThe bearer has an? (\d)\+ invulnerable save\.(?!\S)/.exec(bare(ab.text || '')); if (!m) continue;
    const rows = u.stats.filter(r => r._part === ab._part);
    if (rows.length !== 1) { want(u.name + ' · ' + ab.name, 'InSv', 'the bearer’s stats row is not one row of its part: set by hand'); continue; }
    for (const r of rows) {
      const cur = String(r.InSv || '–'), n = parseInt(cur, 10);
      if (!(isNaN(n) || n > +m[1] || (n === +m[1] && /\*$/.test(cur)))) continue;
      r.printed = Object.assign(r.printed || {}, { InSv: cur }); r.InSv = m[1] + '+'; r.from = Object.assign(r.from || {}, { InSv: ab.name });
      filled.push({ what: u.name + ' · ' + r.name + ' InSv ' + r.InSv + ' (New Recruit: ' + cur + ')', from: ab.name + ': “' + m[0] + '”' });
    }
  }
}
// a characteristic an ability of the unit's own sets with no condition where the export leaves GW's value (the Impulsor's Shield Dome,
// "This unit has 5+ InSv.", New Recruit prints none): a catalogued faction's list has builder.js's value and mark (its marksOf, from
// the agreed box and BUILD_INDEX marks), and this reading takes them from there
{ const B0 = builtMarks();
  if (B0 && B0.rows) for (const u of units) for (const r of u.stats) {
    const b = B0.rows.get([u.id, 'stats', r.name].join('|')); if (!b) continue;
    for (const k of Object.keys(b.from || {})) { if (!(k in b) || gwN(r[k] === undefined ? '–' : r[k]) === gwN(b[k]) || (r.from && r.from[k])) continue;
      const was = r[k] === undefined ? '–' : r[k]; r[k] = b[k]; r.from = Object.assign(r.from || {}, { [k]: b.from[k] });
      filled.push({ what: u.name + ' · ' + r.name + ' ' + k + ' ' + b[k] + ' (New Recruit: GW’s ' + was + ')', from: [].concat(b.from[k]).join(', ') + ' (builder.js: its agreed box and BUILD_INDEX marks)' }); } } }
// why an ability does nothing in this list (na: "Not leading a unit in this list", "Needs … : not this loadout", "No WAR DOG in this list"), by
// verify/derive.js naOf's closed patterns over its words, the unit and the list, on every unit's ability where they give one
{ const { naOf } = require('./derive');
  for (const u of units) for (const ab of u.abilities || []) { const na = naOf(ab, u, units); if (!na) continue;
    const t = ab.text; delete ab.text; ab.na = na; ab.text = t; filled.push({ what: 'na on ' + u.name + ' · ' + ab.name + ': ' + na, from: 'its words (verify/derive.js naOf)' }); } }
const handKw = [], handStats = [];
// (an ability by its name, or, where two parts of the unit have one of that name, "<name> / <who>")
const handAb = (u, an) => { const m = /^(.*) \/ ([^/]+)$/.exec(an); return m ? u.abilities.find(a => a.name === m[1] && a.who === m[2]) : u.abilities.find(a => a.name === an); };
for (const [uid, h] of Object.entries(HAND.units || {})) {
  const u = units.find(x => x.id === uid);
  if (!u) { want(uid, 'hand file', 'verify/sources/hand/' + armyId + '.json names a unit the list does not have'); continue; }
  // (GW's words where Wahapedia's transcription differs, texts: applied before the datasheet rows are compared, above)
  // (why an ability does nothing in this list, na, is derived, below: never the hand file's)
  for (const an of Object.keys(h.na || {})) want(uid + ' · ' + an, 'hand file na', 'na is derived from the words (verify/derive.js naOf): take it out of the hand file');
  for (const [an, note] of Object.entries(h.notes || {})) {
    const ab = handAb(u, an);
    if (!ab) { want(uid + ' · ' + an, 'hand file note', 'no ability of this name'); continue; }
    const t = ab.text; delete ab.text; ab.note = note; ab.text = t;
    handDone.push({ what: 'note on ' + u.name + ' · ' + an, by: 'hand (Claude)', text: note });
  }
  // (it is derived: verify/tables.js --write writes it by verify/gw-order.js kwNoteOf's templates, never the hand file's)
  if (h.kwNote) want(uid, 'hand file kwNote', 'kwNote is derived (verify/gw-order.js kwNoteOf): take it out of the hand file');
  // the unit's short name on the screen (short: "Daemon Prince" for the Daemon Prince of Khorne), its note on its sources (srcNote:
  // { at, note }), and which model has a keyword or a core ability only some of its models have (kwOnly / partialRules: { <keyword or
  // rule>: <model> }, the whole column, null for none) where GW's datasheet pages do not give it mechanically (Sir Hekhtur's)
  // (srcNote is derived: verify/tables.js --write writes it by verify/gw-order.js srcNoteOf, never the hand file's)
  if (h.srcNote !== undefined) want(uid, 'hand file srcNote', 'srcNote is derived (verify/gw-order.js srcNoteOf): take it out of the hand file');
  for (const k of ['short', 'kwOnly', 'partialRules']) if (h[k] !== undefined) {
    if (h[k] === null) delete u[k]; else u[k] = JSON.parse(JSON.stringify(h[k]));
    handDone.push({ what: k + ' of ' + u.name + ': ' + JSON.stringify(h[k]), by: 'hand (Claude)', text: (h.whyCols || {})[k] || h.why || '' });
  }
  for (const [rn, vals0] of Object.entries(h.stats || {})) {
    const r = u.stats.find(x => x.name.replace(/ ×\d+$/, '') === rn);
    if (!r) { want(uid + ' · ' + rn, 'hand file stats', 'no stats row of this name'); continue; }
    // (its reason, `from`: the rule that gives the value, shown on the screen as for a "+" mark; { InSv: 'Soul Forge Boons' })
    // (and what New Recruit prints for it, printed, where BSData's modifiers do not give the value: the Destrier's InSv 5+* before Sanctuary)
    const vals = Object.assign({}, vals0); delete vals.from; delete vals.printed;
    if (vals0.from) r.from = Object.assign(r.from || {}, vals0.from);
    if (vals0.printed) r.printed = Object.assign(r.printed || {}, vals0.printed);
    for (const k of Object.keys(vals)) if (r[k] !== undefined && r[k] !== vals[k] && !(r.own && k in r.own)) r.own = Object.assign(r.own || {}, { [k]: r[k] });
    Object.assign(r, vals); handDone.push({ what: 'stats ' + u.name + ' · ' + rn + ': ' + JSON.stringify(vals), by: 'hand (Claude)', text: h.why || '' });
    // (a value BSData's modifiers do not give either: declared with the hand file's evidence, statsEvidence)
    if (h.statsEvidence) for (const [k, v] of Object.entries(vals)) handStats.push({ unit: uid, row: rn, field: k, value: v, from: (vals0.from || {})[k], why: h.why, evidence: h.statsEvidence });
  }
  // keywords a rule of the list gives that BSData's entry and the export lack (the Forgefiend's SOUL FORGE: Soul Forge Boons)
  // (and a category of BSData's GW's datasheet does not print, kw.drop: the Chaos Spawn's SPAWN; verify/bsdata.js's difference is declared below)
  for (const k of (h.kw || {}).drop || []) { const i = u.kw.indexOf(k); if (i < 0) { want(uid + ' · ' + k, 'hand file kw.drop', 'no keyword of this name'); continue; } u.kw.splice(i, 1); handDone.push({ what: 'keyword ' + k + ' of ' + u.name + ' left out', by: 'hand (Claude)', text: h.kw.why }); }
  for (const k of (h.kw || {}).add || []) { if (!u.kw.includes(k)) { u.kw.push(k); } handKw.push({ unit: uid, kw: k, why: h.kw.why, evidence: h.kw.evidence }); handDone.push({ what: 'keyword ' + k + ' of ' + u.name, by: 'hand (Claude)', text: h.kw.why }); }
}
// ---------------------------------------------------------------- an ability row's own fingerprint (readOf) and short summary (short)
// (the readings a hand file once wrote, footnotes, auras and guard lines, and the When targeted lines, def, are retired: data.js BOXES
// has every list's, made from GW's words by verify/effects-extract.js; an ability keeps the fingerprint data.js's row has for the same
// words, readOf)
{
  // (by New Recruit's spelling of the name both ways: GW's “Lion El’Jonson” is New Recruit's “Lion El'Jonson”)
  const dsRow = name => Object.values(D.datasheets || {}).find(S => S.faction === factionId && nm(S.name) === nm(name));
  for (const u of units) {
    const parts = [u.name].concat((u.also || []).map(x => x.name), u.leads ? [u.leads] : []);
    // (a rule the list's own row spells otherwise, New Recruit's straight apostrophe in "Martial Ka'tah": the row's spelling, as for a row
    // another list has, above)
    { const rs = parts.flatMap(pn => (dsRow(pn) || {}).rules || []); u.rules = uniq(u.rules.map(r => rs.find(x => typo(x) === typo(r)) || r));
      // (but, of an IRONBUILT export, an army rule of the faction spelt otherwise but for apostrophe or case: GW's spelling, the army
      // rule's, "Martial Ka’tah" for a kept row's "Martial Ka'tah", so the list has one popup of it; as builder.js writes it. Ability names
      // follow GW, 12 Dec 2026)
      if (IRONBUILT) { const an = (((D.factions || {})[factionId] || {}).armyRules || []).map(r => r.name);
        u.rules = uniq(u.rules.map(r => an.find(n => n !== r && lc(typo(n)) === lc(typo(r))) || r)); }
      // (a catalogued faction's attached unit: each part's datasheet rules the export does not name after the rest, as builder.js gives
      // them: the Inner Circle Companions' Sustained Hits and Lethal Hits, their Calibanite Greatsword's)
      if (CAT_F && parts.length > 1) for (const r of rs) if (!u.rules.some(x => typo(x) === typo(r))) u.rules.push(r);
      // (but, as builder.js has it, a weapon ability no weapon its models carry has: the Terminator Assault Squad's Twin-linked, its twin
      // lightning claws', where all ten took thunder hammers and storm shields; its datasheet row lists its default loadout's)
      // (on every catalogued faction's attached unit since 12 Dec 2026, as builder.js has it: Healybois' Hive Tyrant with Tyrant Guard has
      // no Blast, Norns go Choo Choo's Old One Eye with Carnifexes no Extra Attacks)
      const rows = parts.map(dsRow);
      if (CAT_F && parts.length > 1 && rows.every(S => S)) {
        const lk = k => String(k).toLowerCase(), has = (ks, r) => ks.some(k => k === lk(r) || k.startsWith(lk(r) + ' ') || k.startsWith(lk(r) + ':') || k.startsWith(lk(r) + '-'));
        const allW = rows.flatMap(S => (S.ranged || []).concat(S.melee || [])), all = allW.flatMap(w => w.kw || []).map(lk);
        const kwOfW = w => w.kw || ((allW.find(y => y.name === w.name && (!w.group || y.group === w.group)) || {}).kw) || [];
        const carried = (u.ranged || []).concat(u.melee || []).flatMap(kwOfW).map(lk);
        u.rules = u.rules.filter(r => !has(all, r) || has(carried, r) || !rs.some(x => typo(x) === typo(r)));
      }
      // (IRONBUILT's attached unit: its Rules line in builder.js's order, after the rows' rules joined it above: each part's CORE
      // ABILITIES in turn, then the ARMY RULES, then the weapons' abilities)
      if (IRONBUILT && CAT_F && parts.length > 1 && rows.every(S => S)) {
        const army = new Set((((D.factions || {})[factionId] || {}).armyRules || []).map(r => lc(r.name)));
        const at = r => { for (let i = 0; i < rows.length; i++) { const j = (rows[i].rules || []).findIndex(x => typo(x) === typo(r)); if (j >= 0) return i * 1000 + j; } return -1; };
        const wk = rows.flatMap(S => (S.ranged || []).concat(S.melee || []).flatMap(w => w.kw || [])).map(lc), isW = r => wk.some(k => k === lc(r) || k.startsWith(lc(r) + ' ') || k.startsWith(lc(r) + ':') || k.startsWith(lc(r) + '-'));
        const grp = r => isW(r) ? 2 : at(r) >= 0 && !army.has(lc(r)) ? 0 : army.has(lc(r)) ? 1 : 2;
        u.rules = u.rules.map((r, k) => [r, k]).sort((a, b) => grp(a[0]) - grp(b[0]) || (grp(a[0]) === 0 ? at(a[0]) - at(b[0]) : a[1] - b[1])).map(x => x[0]);
      }
      // (and, as builder.js gives it, the keyword an army rule of the faction gives units by their keywords, GRANTS' rows: The Deathwing's
      // DEATHWING for a Deathwatch Terminator Squad, The Ravenwing's RAVENWING for a Corvus Blackstar; verify/tables.js writes its reason
      // and its note)
      if (CAT_F) { const F = (D.factions || {})[factionId] || {}, pre = F.name + ' army rule · ', MT = require('../builder.js').meetsTo, kw0 = (u.kw || []).slice();
        const tc = x => String(x).toLowerCase().split(' ').map((w, i) => i && /^(of|the|and|a|an|in|to)$/.test(w) ? w : w.replace(/^./, c => c.toUpperCase())).join(' ');
        for (const g of (D.grants || []).filter(g => String(g.rule).startsWith(pre) && /keyword/.test(g.type) && g.to && typeof g.to === 'object' && /^[A-Z’' -]+$/.test(g.grants)))
          if (MT(g.to, kw0) && !(u.kw || []).some(k => String(k).toLowerCase() === String(g.grants).toLowerCase())) { u.kw.push(tc(g.grants)); filled.push({ what: 'keyword ' + tc(g.grants) + ' of ' + u.name, from: g.rule + ' (“' + String(g.text || '').replace(/\*\*/g, '') + '”)' }); } } }
    // (GW's words as a row of data.js has them, where they are this reading's but for markup and layout, verify/gw-order.js norm: the
    // row's, as verify/tables.js --write keeps them (Bloody Fury's paragraphs, a bold "**Hit roll**"))
    for (const ab of u.abilities) for (const pn of parts) { const row = dsRow(pn), sa = row && (row.abilities || []).find(x => x.name === ab.name && x.text !== ab.text && typeof x.text === 'string' && GWO.norm(x.text) === GWO.norm(ab.text)); if (sa) { ab.text = sa.text; break; } }
    for (const ab of u.abilities) for (const pn of parts) { const row = dsRow(pn), sa = row && (row.abilities || []).find(x => x.name === ab.name && x.text === ab.text && x.readOf); if (sa && ab.readOf === undefined) { ab.readOf = sa.readOf; break; } }
    // (and its summaries, AI-written, one per placement, with their fingerprints: data.js's row's for the same words, as a gist is the hand file's)
    for (const c of ['sumAtk', 'sumDef', 'sumSt', 'sumFoe', 'sumOv']) for (const ab of u.abilities) for (const pn of parts) { const row = dsRow(pn), sa = row && (row.abilities || []).find(x => x.name === ab.name && x.text === ab.text && typeof x[c] === 'string'); if (sa && ab[c] === undefined) { ab[c] = sa[c]; if (sa[c + 'Of'] !== undefined) ab[c + 'Of'] = sa[c + 'Of']; break; } }
  }
}
// a reference sheet's reason (ref: { by, rule, quote }): the ability of a unit of the list whose words add a unit of its keyword to the
// army ("you can add one new SPORE MINES unit to your army", Seed Spore Mines), quoted as GW prints it
// (or a stratagem of the list's detachments, "add one TZEENTCH CHAOS SPAWN unit containing one model to your army", Gift of Change: no
// unit adds it, strat names the stratagem; a keyword phrase is the unit's keywords one after another, TZEENTCH + CHAOS SPAWN)
const addsRe = /\badd (?:one|a|an|\d+|D\d) (?:new )?([A-Z][A-Z’' -]+?) units?(?: containing [^.]*?)? to your army\b/;
const kwPhrase = (p, kws) => { const K = [...new Set(kws.map(gwKw))].sort((a, b) => b.length - a.length);
  const go = r => !r || K.some(k => (r === k || r.startsWith(k + ' ')) && go(r.slice(k.length).trim())); return go(gwKw(p).trim()); };
const listStrats = () => army.detachments.flatMap(id => ((((D.factions || {})[factionId] || {}).detachments || {})[id] || (facSrc.detachments || {})[id] || {}).stratagems || []);
for (const u of units) if (u._ref) {
  const hit = units.filter(x => !x._ref).flatMap(x => x.abilities.map(a => ({ x, a }))).map(({ x, a }) => {
    const sent = bare(a.text || '').split(/(?<=\.)\s+/).find(t => { const m = addsRe.exec(t); return m && kwPhrase(m[1], u.kw); });
    return sent ? { by: x.id, rule: a.name, quote: sent } : null; }).find(Boolean)
    || listStrats().map(st => { const sent = bare(st.effect || '').split(/(?<=\.)\s+/).find(t => { const m = addsRe.exec(t); return m && kwPhrase(m[1], u.kw); });
      return sent ? { rule: st.name, quote: sent, strat: st.id } : null; }).find(Boolean);
  const hr = u._refHand ? u._refHand.ref : ((HAND.units || {})[u.id] || {}).ref;
  if (hr) { u.ref = hr; handDone.push({ what: 'reference sheet ' + u.name, by: 'hand (Claude)', text: JSON.stringify(hr) }); }
  else if (hit) { u.ref = hit; filled.push({ what: 'reference sheet ' + u.name + ': added by ' + hit.rule + ' (' + (hit.by || 'stratagem ' + hit.strat) + ')', from: (hit.strat ? 'the stratagem’s EFFECT: "' : 'the ability’s words: "') + hit.quote + '"' }); }
  else want(u.name, 'reference sheet', 'no ability of the list’s units adds a unit of its keywords: write units.' + u.id + '.ref in the hand file');
}
// a reference sheet of models GW prints on another reference sheet's datasheet, with no datasheet (nor BSData entry) of their own
// (the hand file's refs: { of, name, model, carrier, dropKw, abilities, notes, ref }): the Brimstone Horrors, on GW's Blue Horrors
// datasheet ("Every Brimstone Horror added to this unit using the Split ability is equipped with: …"): that datasheet's profile and
// rules, the abilities about these models (abilities: their names; GW's Split and Sullen Malevolence are about BLUE HORROR models),
// a note on one (notes: { ability: note }, GW's Designer's Note), the weapons of its carrier line, its keywords but the other models'
// (BLUE); listed after the sheet it is from
for (const h of (HAND.refs || []).filter(x => x.of && !KEPT_REFS.some(k => k.h === x))) {
  const src = units.find(x => x._ref && x.name === h.of);
  if (!src) { want(h.name, 'reference sheet', 'no reference sheet ' + h.of + ' in this list to build it from'); continue; }
  const rows = k => (src[k] || []).filter(w => w.carrier === h.carrier).map(w => { const o = JSON.parse(JSON.stringify(w)); delete o.carrier; o.name = o.name.replace(/ \(ref\. only\)$/, ''); return o; });
  const ranged = rows('ranged'), melee = rows('melee');
  if (!ranged.length && !melee.length) { want(h.name, 'reference sheet', 'no weapon of ' + h.of + ' has the carrier "' + h.carrier + '"'); continue; }
  const u = { id: slug(h.name), name: h.name, role: 'Reference', pts: 0, ref: h.ref, models: ['1× ' + h.model], gear: [ranged.concat(melee).map(w => w.name)],
    stats: [Object.assign(JSON.parse(JSON.stringify(src.stats[0])), { name: h.model })], ranged, melee, abilities: JSON.parse(JSON.stringify(src.abilities.filter(a => !h.abilities || h.abilities.includes(a.name)))),
    rules: src.rules.slice(), kw: src.kw.filter(k => !(h.dropKw || []).includes(k)) };
  for (const [an, note] of Object.entries(h.notes || {})) { const ab = u.abilities.find(a => a.name === an); if (!ab) { want(h.name + ' · ' + an, 'hand file note', 'no ability of this name'); continue; } const t = ab.text; delete ab.text; ab.note = note; ab.text = t; }
  // (no GW page of its own to order its keywords: the order data.js's row of it has, where its keywords are the same)
  { const row = Object.values(D.datasheets || {}).find(S => S.faction === factionId && S.name === h.name);
    if (row && Array.isArray(row.kw) && JSON.stringify([...row.kw].sort()) === JSON.stringify([...u.kw].sort())) u.kw = row.kw.slice(); }
  hide(u, { _ref: true, _at: src._at }); u._parts = [];
  units.splice(units.indexOf(src) + 1, 0, u);
  handDone.push({ what: 'reference sheet ' + h.name + ' (from ' + h.of + ')', by: 'hand (Claude)', text: JSON.stringify(h.ref) });
}
const abOrder = ['name', 'who', 'tag', 'damaged', 'at', 'ph', 'turn', 'turns', 'na', 'text'];
// (a rule GW's 9 Dec 2026 changes add to a datasheet's Rules line, Strategic Commander: last on the line, as verify/gw-dec9-rows.js writes it)
// (a rule GW's 9 Dec 2026 changes add to one part's datasheet, Strategic Commander on the Exalted Sorcerer or Ahriman: that part's, as
  // verify/gw-dec9-rows.js writes it; a catalogued faction's list is builder.js's, which has the rows' own)
for (const u of units) if (u._parts.length > 1 && !fs.existsSync(path.join(ROOT, 'verify/sources/catalog', factionId + '.json')))
  for (const r of u.rules) { if ((u.partialRules || {})[r]) continue;
      const on = u._parts.filter(p => DEC9.some(c => c.op === 'rule' && !c.remove && c.rule === r && c.datasheet === dsKeyOf(p)));
      if (on.length && on.length < u._parts.length) u.partialRules = Object.assign(u.partialRules || {}, { [r]: on.map(p => nm(p.name)).join(' and ') }); }
// (for a single datasheet only where its page does not list it yet: a page that caught up (12 Dec 2026) has it in its place, as
// verify/gw-order.js orders it; an attached unit's stays last, as builder.js puts a part's rule the export does not name)
const onPageRules = u => u._parts.some(p => { const P = GWO.pageFor(factionId, nm(p.name)); return P && Object.values(P.labels || {}).flat().some(x => DEC9.some(c => c.op === 'rule' && !c.remove && lc(c.rule) === lc(x))); });
for (const u of units) { const late = (u.rules || []).filter(r => DEC9.some(c => c.op === 'rule' && !c.remove && c.rule === r && dec9Of(u, c.datasheet))); if (late.length && (u._parts.length > 1 || !onPageRules(u))) u.rules = u.rules.filter(r => !late.includes(r)).concat(late); }
for (const u of units) { u.abilities = u.abilities.filter(a => !a._detRule); for (const ab of u.abilities) { delete ab._bs; delete ab._e; delete ab._part; } delete u._parts; delete u._kwOnlyWho; }
const armySrc = () => '{\n' + ['id', 'name', 'faction', 'points', 'pointsUsed'].map(k => k + ':' + lit(army[k])).join(', ').replace(/^/, '  ') + ',\n' +
  '  battleSize:' + lit(army.battleSize) + ', disposition:' + lit(army.disposition) + ',\n' +
  '  detachments:' + lit(army.detachments) + ',\n' + (army.config ? '  config:' + lit(army.config) + ',\n' : '') + '  source:' + lit(army.source) + ',\n  units:[\n' + units.map(u => { const v = Object.assign({}, u); delete v._at; return unitSrc(v); }).join(',\n') + '\n  ]\n},\n';
function factionSrc() {
  const I = '    ';
  const det = (id, d) => {
    let s = I + '  // ' + d.name + ': Wahapedia (the codex), written by verify/from-json.js; gists AI-written (see the report)\n';
    s += I + "  '" + id + "': {\n" + I + '    name:' + lit(d.name) + ', dispositions:' + lit(d.dispositions || []) + ', dp:' + d.dp + ',\n';
    s += I + '    rule:' + lit(d.rule) + ',\n';
    if (d.moreRules) s += I + '    moreRules:[\n' + d.moreRules.map(r => I + '      ' + lit(r)).join(',\n') + '\n' + I + '    ],\n';
    s += I + '    enhancements:[\n' + d.enhancements.map(e => I + '      ' + lit(e)).join(',\n') + '\n' + I + '    ],\n';
    s += I + '    stratagems:[\n' + d.stratagems.map(x => I + '      ' + lit(x)).join(',\n') + '\n' + I + '    ]\n' + I + '  }';
    return s;
  };
  return { armyRules: facSrc.armyRules.map(r => I + '  ' + lit(r)).join(',\n'), dets: Object.entries(facSrc.detachments).map(([id, d]) => det(id, d)).join(',\n') };
}

// ---------------------------------------------------------------- the report
const report = () => ['# ' + army.name + ' (' + armyId + ') from its ' + (IRONBUILT ? 'IRONBUILT' : 'New Recruit') + ' JSON export', '',
  'From `' + path.relative(ROOT, path.resolve(srcFile)) + '` by `verify/from-json.js`. ' + units.length + ' units (' + units.reduce((t, u) => t + (u.copies || 1), 0) + ' with copies), ' + units.reduce((t, u) => t + u.pts * (u.copies || 1), 0) + ' pts.', '',
  '## Filled mechanically', '',
  '- every unit fact from the export’s selections: ' + bsChecked.selections + ' selections, ' + bsChecked.profiles + ' profiles and ' + bsChecked.rules + ' rules read, each value compared with GW’s datasheet (Wahapedia’s page)',
  ...filled.map(f => '- ' + f.what + ' (' + f.from + ')'),
  '', '## Values a rule of the list changes (' + markOf.size + ' rows)', '', 'The export shows another value than GW’s datasheet and a rule of the list explains it: its "+" mark (verify/marks.js holds each to GW’s words of the rule).', '',
  ...[...markOf].map(([k, m]) => '- ' + k.split('|').slice(0, 4).filter(Boolean).join(' · ') + ': ' + Object.entries(m).filter(([f]) => f[0] !== '?').map(([f, n]) => f + ' (' + n.join(', ') + ')').join(', ')),
  '', '## (retired) BSData entries that differ from GW where the export has GW’s value (' + gwFixed.length + ')', '', ...gwFixed.map(x => '- ' + x),
  '', '## Weapons BSData (and New Recruit) name otherwise than GW’s datasheet (' + gwNames.length + ')', '', 'The app keeps New Recruit’s name (the name the export carries); the values are checked against GW’s profile of this name.', '', ...gwNames.map(x => '- ' + x.unit + ' ' + x.kind + ': ' + x.app + ' (GW: ' + x.gw + ', ' + x.file + ')'),
  '', '## Written by hand (' + handDone.length + ', from verify/sources/hand/' + armyId + '.json)', '', ...handDone.map(h => '- ' + h.what + ' — ' + h.by + ': ' + h.text),
  '', '## GW’s words where the datasheet row had others (' + gwRows.length + ')', '', 'A datasheet another list has, whose row had BSData’s name or words: GW’s (Wahapedia’s datasheet), written for this list; the row is to be settled on them (every list that has it), and BSData’s and New Recruit’s declared.', '',
  ...gwRows.map(x => '- ' + x.unit + ' (' + x.key + ') · ' + x.what + ': row ' + JSON.stringify(x.row) + ', GW ' + JSON.stringify(x.gw)),
  '', '## Kept from the datasheet row (' + reusedRows.length + ')', '', 'A datasheet another list has: the row’s value is the app’s (docs/tables.md, one datasheet, one truth); this run read the sources otherwise. Settle each on the datasheet, for every list that has it.', '',
  ...reusedRows.map(x => '- ' + x.unit + ' · ' + x.what + ': row ' + JSON.stringify(x.row) + ', this reading ' + JSON.stringify(x.reading)),
  '', '## Not filled mechanically (' + todo.length + ')', '',
  ...todo.map(t => '- **' + t.where + '**: ' + t.what + ' — ' + t.why),
  '', '## Deviations to declare (' + devs.length + ')', '',
  ...devs.map(d => '- ' + d.unit + ' ' + d.field + ' (' + d.why + ')\n  - app: ' + JSON.stringify(d.app) + '\n  - BSData: ' + JSON.stringify(d.bsdata)),
  '', '## Wahapedia datasheets used', '', ...[...dsWant].map(x => '- ' + x), ''].join('\n');

// ---------------------------------------------------------------- write
fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive: true });
const outJs = path.join(ROOT, 'verify/out/from-json-' + armyId + '.js');
fs.writeFileSync(outJs, armySrc());
fs.writeFileSync(path.join(ROOT, 'verify/out/from-json-' + armyId + '.json'), JSON.stringify({ todo, filled, devs, modified: bsChecked.modified, datasheets: [...dsWant], faction: facSrc }, null, 1) + '\n');
if (!flag('--write')) { fs.writeFileSync(path.join(ROOT, 'verify/out/from-json-' + armyId + '.md'), report()); console.log('wrote verify/out/from-json-' + armyId + '.js and .md: ' + units.length + ' units, ' + todo.length + ' not filled'); process.exit(0); }

let d = fs.readFileSync(DATA, 'utf8');
const REFS = flag('--refs'), refUnits = units.filter(u => u._ref), refIds = new Set(refUnits.map(u => u.id)), refNames = new Set(refUnits.map(u => u.name));
if (REFS && !D.armies.some(a => a.id === armyId)) { console.error('--refs: data.js has no list ' + armyId); process.exit(2); }
if (REFS) for (const k of Object.keys(newRules)) delete newRules[k];
// core abilities data.js lacked (glossary entries and the alias that opens them: "Damaged 5" -> Damaged)
for (const [k, v] of Object.entries(newRules)) {
  const at = d.indexOf('\n};\n', d.indexOf('const RULES = {'));
  d = d.slice(0, at) + ',\n  // ' + k + ': Wahapedia core rules, written by verify/from-json.js\n  ' + lit(k) + ': ' + lit(v) + d.slice(at);
  const al = d.indexOf('\n];\n', d.indexOf('const RULE_ALIASES = ['));
  d = d.slice(0, al) + ',\n  [/^' + k.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\b/i, ' + lit(k) + ']' + d.slice(al);
}
// the faction (new) or its new detachments
if (REFS) { /* (the faction and its detachments: data.js's) */ }
else if (!F) {
  const fs2 = factionSrc();
  const entry = "  '" + factionId + "': {\n    name: " + lit(typo(catName.replace(/^.* - /, ''))) + ',\n    // army rules: Wahapedia, ' + catName.replace(/^.* - /, '') + ', Army Rules (the ones the list’s units name), written by verify/from-json.js\n    armyRules: [\n' + fs2.armyRules + '\n    ],\n    detachments: {\n' + fs2.dets + '\n    }\n  },\n';
  const at = d.indexOf('\n};\n', d.indexOf('const FACTIONS = {'));
  d = d.slice(0, at + 1) + entry + d.slice(at + 1);
} else if (Object.keys(facSrc.detachments).length) {
  const fs2 = factionSrc();
  const fAt = d.indexOf("  '" + factionId + "': {"), dAt = d.indexOf('    detachments: {\n', fAt);
  d = d.slice(0, dAt + 19) + fs2.dets + ',\n' + d.slice(dAt + 19);
}
// the army: replacing the one with this id, else last
const start = d.indexOf("{\n  id:'" + armyId + "',");
if (start >= 0 && REFS) {
  // (only its reference sheets: an earlier run's taken out, this run's last in its units)
  const end = d.indexOf('\n},\n', start); let blk = d.slice(start, end);
  for (const id of refIds) { const i = blk.indexOf("\n    {\n      id:'" + id + "',"); if (i < 0) continue; const j = blk.indexOf('\n    }', i + 1); blk = blk.slice(0, i) + blk.slice(j + 6).replace(/^,/, ''); blk = blk.replace(/,(\n  \])$/, '$1'); }
  const ue = blk.lastIndexOf('\n  ]');
  blk = blk.slice(0, ue).replace(/\s*$/, '') + ',\n' + refUnits.map(u => { const v = Object.assign({}, u); delete v._at; return unitSrc(v); }).join(',\n') + blk.slice(ue);
  d = d.slice(0, start) + blk + d.slice(end);
}
else {
  // (a reference sheet no export holds, KEPT_REFS: its entry as data.js has it, after the list's units)
  const old = start >= 0 ? d.slice(start, d.indexOf('\n},\n', start)) : '', kept = [];
  for (const k of KEPT_REFS) { const i = old.indexOf("\n    {\n      id:'" + k.id + "',"), j = i < 0 ? -1 : old.indexOf('\n    }', i + 1);
    if (i < 0 || j < 0) { want(k.h.entry || k.h.name, 'reference sheet', 'no export holds it and data.js has no entry ' + k.id + ' of this list to keep: write its datasheet from GW’s page as a catalogue row (verify/from-waha.js), then its entry'); continue; }
    kept.push(old.slice(i + 1, j + 6)); handDone.push({ what: 'reference sheet ' + (k.h.entry || k.h.name) + ': kept as data.js has it (no export holds it)', by: 'data.js', text: k.id }); }
  let mine = armySrc();
  if (kept.length) { const ue = mine.lastIndexOf('\n  ]'); mine = mine.slice(0, ue).replace(/\s*$/, '') + ',\n' + kept.join(',\n') + mine.slice(ue); }
  if (start >= 0) { const end = d.indexOf('\n},\n', start); d = d.slice(0, start) + mine + d.slice(end + 4); }
  else { const at = d.indexOf('const ARMIES = [\n'), end = d.indexOf('\n];', at); d = d.slice(0, end + 1) + mine + d.slice(end + 1); }
}
// a detachment a faction catalogue added (aiStatus 'not-read') that this list uses: its GW text stays the catalogue's, the hand file's
// gists go on its stratagems and the mark goes (docs/catalog.md: read, then drop the mark); verify/from-bsdata.js --write then leaves it
for (const id of REFS ? [] : detIds.filter(k => F && F.detachments[k] && F.detachments[k].aiStatus === 'not-read')) {
  const C0 = d.indexOf("\n      '" + id + "': {\n", d.indexOf("  '" + factionId + "': {")), c0 = d.lastIndexOf('\n      // ', C0), e0 = d.indexOf('\n      }', C0);
  let blk = d.slice(c0, e0).replace(/\n      \/\/ .*/, '\n      // ' + F.detachments[id].name + ': Wahapedia (the codex), first from the catalogue (verify/from-bsdata.js ' + factionId + '); gists AI-written for ' + armyId + ' (see the report)').replace(", aiStatus:'not-read'", '');
  for (const s of F.detachments[id].stratagems || []) {
    const h = (HAND.gists || {})[id + '/' + s.id];
    if (!h) { want('stratagem ' + s.name + ' (' + F.detachments[id].name + ')', 'gist', 'a one-line summary is the app’s own words: write it in verify/sources/hand/' + armyId + '.json (gists), marked by whom'); continue; }
    blk = blk.replace("{ id:" + lit(s.id) + ', ', "{ id:" + lit(s.id) + ', gist:' + lit(h.gist) + ', ' + (h.gistOf ? 'gistOf:' + lit(h.gistOf) + ', ' : '') + (h.note ? 'note:' + lit(h.note) + ', ' : ''));
    handDone.push({ what: 'gist of ' + s.name + ' (' + F.detachments[id].name + ', the catalogue’s)', by: h.by, text: h.gist });
  }
  d = d.slice(0, c0) + blk + d.slice(e0);
}
fs.writeFileSync(DATA, d);
// verify/sources/factions.json and the Wahapedia datasheets list
if (newFactionEntry) want('faction', 'verify/sources/factions.json entry', 'add ' + factionId + ' (waha, bsdata ' + catName + ', pack) by hand: which GW document is the faction’s is a judgement');
const dsList = path.join(ROOT, 'verify/sources/waha-datasheets.txt');
const listed = new Set(fs.readFileSync(dsList, 'utf8').split('\n').map(l => l.trim().toLowerCase()).filter(Boolean));
const newDs = [...dsWant].filter(l => !listed.has(l.toLowerCase()));
if (newDs.length) { fs.appendFileSync(dsList, newDs.join('\n') + '\n'); filled.push({ what: 'verify/sources/waha-datasheets.txt: ' + newDs.join(', '), from: 'the units’ names (Wahapedia addresses as the faction page links them)' }); }

// labels: derive.js on what is now in data.js; written where it derives one, listed where it cannot
// (the labels data.js had for this list before this run: where derive.js read them as it reads the words now, "identical", their form
// is kept: { turn:'either', turns:{ movement:'your', shooting:'your' } } and { turn:'your', turns:{ fight:'either' } } are one label)
const D_OLD = D;
D = loadD();
const derive = require('./derive');
const items = derive.derive(D);
const oldItems = new Map(derive.derive(D_OLD).filter(it => it.where.startsWith(armyId + ' · ') && it.status === 'identical').map(it => [it.kind + '|' + it.where, it]));
const mineWhere = it => it.where.startsWith(armyId + ' · ') || (Object.keys(facSrc.detachments).some(id => it.where.startsWith(D.factions[factionId].name + ' · ' + facSrc.detachments[id].name + ' ')) ) || (!F && it.where.startsWith(D.factions[factionId].name + ' '));
const labels = items.filter(it => !it.coverage && mineWhere(it) && (!REFS || refNames.has(String(it.where.split(' · ')[1] || '').replace(/ \[.*\]$/, ''))));
d = fs.readFileSync(DATA, 'utf8');
const setIn = (needle, from, ins) => { const i = d.indexOf(needle, from); if (i < 0) return -1; d = d.slice(0, i + needle.length) + ins + d.slice(i + needle.length); return i; };
const lab = x => { const o = {}; if (x.at) o.at = x.at; if (x.ph && x.ph.length) { o.ph = x.ph; o.turn = x.turn; } if (x.turns) o.turns = x.turns; return o; };
const litKV = o => Object.entries(o).map(([k, v]) => k + ':' + lit(v)).join(', ');
const aStart = () => d.indexOf("{\n  id:'" + armyId + "',");
// where this run's faction starts in FACTIONS, and one of its detachments ("<faction> · <detachment> · <name>", "<faction> · <detachment>
// rule · <name>"): a rule or stratagem is looked for there, not in another faction of the same rule's name
const facAt = () => d.indexOf("\n  '" + factionId + "': {", d.indexOf("const FACTIONS = {"));
const detAt = it => { const dn = String(it.where.split(' · ')[1] || '').replace(/ rule$/, ''), F2 = D.factions[factionId] || { detachments: {} };
  const id = Object.keys(F2.detachments).find(k => F2.detachments[k].name === dn); const f0 = facAt();
  return id ? d.indexOf("\n      '" + id + "': {", f0) : f0; };
// an ability of the list: its unit entry and where its row starts in data.js
const abAt = it => {
  const [, uName, ...rest] = it.where.split(' · '); const abName = rest[rest.length - 1].replace(/ #\d+$/, '');
  const u = D.armies.find(a => a.id === armyId).units.find(x => x.name === uName.replace(/ \[.*\]$/, '') && (!/\[/.test(uName) || x.id === /\[(.*)\]/.exec(uName)[1]));
  if (!u) return null;
  const us = d.indexOf("      id:'" + u.id + "',", aStart());
  // (in its abilities: a model row of the same name, the Technomancer's "Technomancer" ability, comes first in its stats)
  return { u, abName, ai: d.indexOf("{ name:" + lit(abName), d.indexOf('      abilities:[', us)) };
};
for (const it of labels) {
  // (an ability of a datasheet row another list has: its labels are the row's, kept as they are; a unit named by its id too, "Chaos
  // Terminators [chaos-terminators-2]", where the list has two of its name)
  if ((it.kind === 'ability-timing' || it.kind === 'ability-tag') && reusedAbs.has(it.where.split(' · ').slice(1).join(' · ').replace(/ #\d+$/, '').replace(/^(.*?) \[[^\]]*\]( · )/, '$1$2'))) continue;
  // a timing label comes from verify/derive.js only: where its reading is not the signed-off one (verify/derive-unread.json), no label
  if (it.status === 'unread') { filled.push({ what: 'no timing label ' + it.where, from: 'not read by the program (verify/derive-unread.json): it reads ' + JSON.stringify(it.derived) }); continue; }
  // a stratagem's needs written by hand (verify/sources/hand/<army>.json gists.<id>.needs) where derive.js reads none from its TARGET
  // ("Your NECRONS WARLORD"; "TRIARCH PRAETORIANS", a keyword no unit of the lists has)
  if (it.kind === 'strat-needs' && (it.status === 'not-derivable' || it.derived == null)) {
    const sName = it.where.split(' · ').pop(), hg = Object.entries(HAND.gists || {}).find(([k, v]) => v.needs && k.split('/').pop() === slug(sName));
    const si = hg ? d.indexOf("name:" + lit(sName) + ", cp:", detAt(it)) : -1;
    if (si >= 0) { const ci = d.indexOf(" when:'", si); d = d.slice(0, ci) + ' needs:' + lit(hg[1].needs) + ',' + d.slice(ci); handDone.push({ what: 'needs of ' + sName + ': ' + JSON.stringify(hg[1].needs), by: 'hand (Claude)', text: hg[1].needsWhy || '' }); continue; }
  }
  if (it.status === 'not-derivable' || it.derived == null) {
    if (it.kind === 'ability-tag') continue;   // the tag the source names ("(Aura)" in BSData's name, Wahapedia's "(Once per battle, per army)") is kept
    want(it.where, it.kind.replace('-', ' '), 'derive.js has no rule that gives it from the words: left out (no label)'); continue;
  }
  if (it.kind === 'ability-timing') {
    // (a Damaged band, an always-on protection, a text opening "Each time an enemy unit … targets this model": verify/derive.js reads
    // no label for them, label-damaged and label-no-defence)
    const was = oldItems.get(it.kind + '|' + it.where), o = was && JSON.stringify(was.derived) === JSON.stringify(it.derived) ? lab(Object.assign({}, was.stored, { ph: was.stored.ph || was.stored.phases })) : lab(it.derived); if (!Object.keys(o).length) continue;
    const [, uName, ...rest] = it.where.split(' · '); const abName = rest[rest.length - 1].replace(/ #\d+$/, '');
    const u = D.armies.find(a => a.id === armyId).units.find(x => x.name === uName.replace(/ \[.*\]$/, '') && (!/\[/.test(uName) || x.id === /\[(.*)\]/.exec(uName)[1]));
    const us = d.indexOf("      id:'" + u.id + "',", aStart());
    const ai = d.indexOf("{ name:" + lit(abName), d.indexOf('      abilities:[', us));
    const after = d.indexOf(', ', ai + 8 + lit(abName).length) ;
    // after name (and who, tag): insert the labels before text
    // (before its When targeted line when it has one: data.js's order is ph, turn, turns, def, text)
    const ti0 = d.indexOf(" text:'", ai), cand = [" note:'"].map(x => d.indexOf(x, ai)).filter(x => x >= 0 && x < ti0), ti = cand.length ? Math.min(...cand) : ti0;
    d = d.slice(0, ti) + ' ' + litKV(o) + ',' + d.slice(ti);
    filled.push({ what: 'label ' + it.where + ': ' + JSON.stringify(o), from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') });
  } else if (it.kind === 'ability-tag') {
    if (it.status === 'identical') continue;
    // a tag the words give ("Once per battle, at the start of any phase, …") where the source prints none: the derived tag, as the
    // approved lists store an untagged once-per-battle ability
    if (it.stored == null && it.derived) {
      const at = abAt(it); if (!at || at.ai < 0) continue;
      const end = d.indexOf(' }', at.ai), row = d.slice(at.ai, end), wm = /^\{ name:'(?:[^'\\]|\\.)*',(?: who:'(?:[^'\\]|\\.)*',)?/.exec(row);
      if (!wm || /\btag:'/.test(row)) continue;
      d = d.slice(0, at.ai + wm[0].length) + ' tag:' + lit(it.derived) + ',' + d.slice(at.ai + wm[0].length);
      filled.push({ what: 'tag ' + it.where + ': ' + it.derived, from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') + ' (the source prints no tag)' });
      continue;
    }
    // an enhancement whose words add a limit after its "… model only." restriction ("Once per turn, just after making a Hit roll …",
    // Pledge of Unholy Fortune): the export's "Enhancement" and the limit, as the approved lists store Necromechanic's
    // "Enhancement · Once per battle round" (review result-derive.json 209e61b314704242)
    // (and its limit per army: "Once per battle, per army", Archslaughterer's, one limit)
    { const parts = String(it.derived || '').replace(/(Once per [a-z ]+?), (per army)\b/gi, '$1\u0001$2').split(/\s*[,·]\s*/).map(x => x.replace(/\u0001/g, ', ')), lim = parts.filter(x => /^Once per /i.test(x));
      if (it.stored === 'Enhancement' && parts[0] === 'Enhancement' && lim.length === 1 && parts.length === 2) {
        const at = abAt(it), row = at && at.ai >= 0 ? d.slice(at.ai, d.indexOf(' }', at.ai)) : '';
        if (row.includes("tag:'Enhancement',")) { const k = at.ai + row.indexOf("tag:'Enhancement',"); d = d.slice(0, k) + "tag:" + lit('Enhancement · ' + lim[0]) + ',' + d.slice(k + "tag:'Enhancement',".length);
          filled.push({ what: 'tag ' + it.where + ': Enhancement · ' + lim[0], from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') + ' (the limit after its “model only.”, as Necromechanic’s)' }); continue; }
      } }
    // (an Aura whose words open with its limit, "Once per turn, when your opponent targets …" (The Swarmlord's Malign Presence): the export's
    // "Aura" and the limit, "Aura · Once per turn", as the approved lists stored it while another list's row of the datasheet kept it, until
    // 11 Dec 2026)
    { const lim = /^Once per [a-z ]+?(?:, per (?:army|unit))?$/i.exec(String(it.derived || ''));
      if (it.stored === 'Aura' && lim) {
        const at = abAt(it), row = at && at.ai >= 0 ? d.slice(at.ai, d.indexOf(' }', at.ai)) : '';
        if (row.includes("tag:'Aura',")) { const k = at.ai + row.indexOf("tag:'Aura',"); d = d.slice(0, k) + "tag:" + lit('Aura · ' + lim[0]) + ',' + d.slice(k + "tag:'Aura',".length);
          filled.push({ what: 'tag ' + it.where + ': Aura · ' + lim[0], from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') + ' (the limit its words open with, beside the export’s Aura)' }); continue; }
      } }
    want(it.where, 'ability tag', 'derive.js gives ' + it.derived + ', the export ' + JSON.stringify(it.stored) + ': kept as the export has it');
  } else if (it.kind === 'strat-timing' || it.kind === 'strat-needs') {
    const sName = it.where.split(' · ').pop();
    // (in its own faction's detachment: another faction's stratagem of the same name, the Ultramarines' Armour of Contempt, is not it)
    const si = d.indexOf("name:" + lit(sName) + ", cp:", detAt(it));
    if (si < 0) continue;
    if (it.kind === 'strat-timing') { const o = it.derived; const ins = ' phases:' + lit(o.ph) + ', turn:' + lit(o.turn) + (o.turns ? ', turns:' + lit(o.turns) : '') + ','; const ci = d.indexOf(',', d.indexOf('cp:', si)); d = d.slice(0, ci + 1) + ins + d.slice(ci + 1); }
    else { const ci = d.indexOf(" when:'", si); d = d.slice(0, ci) + ' needs:' + lit(it.derived) + ',' + d.slice(ci); }
    filled.push({ what: 'label ' + it.where + ' ' + it.kind + ': ' + JSON.stringify(it.derived), from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') });
  } else if (it.kind === 'rule-timing' || it.kind === 'rule-needs') {
    const rName = it.where.split(' · ').pop().replace(/^.* rule · /, '');
    const ri = d.indexOf("{ name:" + lit(rName) + ",", it.where.includes(' rule · ') ? detAt(it) : facAt());
    if (ri < 0) continue;
    const ins = it.kind === 'rule-timing' ? litKV(lab(it.derived)) : 'needs:' + lit(it.derived);
    if (!ins) continue;
    const after = ri + 7 + lit(rName).length;   // just after "{ name:'…'"
    d = d.slice(0, after) + ', ' + ins + d.slice(after);
    filled.push({ what: 'label ' + it.where + ' ' + it.kind + ': ' + JSON.stringify(it.derived), from: 'verify/derive.js ' + (it.reasons || []).map(r => r.rule).join(', ') });
  }
}
fs.writeFileSync(DATA, d);
// the "+" marks: each value the export shows otherwise than GW's datasheet by a rule of the list (ruleAtWork above), on its row, with
// the rule's name (verify/write-grants.js writes them; the gate's marks step, verify/marks.js, holds each to GW's words of that rule)
const writeMarks = () => {
  const D2 = loadD(), a2 = D2.armies.find(a => a.id === armyId), grants = [], lost = new Set(markOf.keys());
  for (const u of a2 ? a2.units.concat(a2.refs || []) : []) for (const kind of ['stats', 'ranged', 'melee']) (u[kind] || []).forEach((row, idx) => {
    const k = rowKey(u, kind, row), m = markOf.get(k); if (!m) return; lost.delete(k);
    for (const [key, names] of Object.entries(m)) if (key[0] !== '?' && !m['?' + key]) grants.push({ army: armyId, unit: u.id, kind, idx, key, names });
  });
  for (const k of lost) want(k.split('|').slice(0, 4).join(' · '), '"+" mark', 'the row a rule of the list changes was not found in the list as written');
  fs.mkdirSync(path.join(ROOT, 'verify/out'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'verify/out/marks-' + armyId + '.json'), JSON.stringify({ grants }, null, 1) + '\n');
  return spawnSync(process.execPath, [path.join(ROOT, 'verify/write-grants.js'), ROOT, path.join(ROOT, 'verify/out/marks-' + armyId + '.json')], { cwd: ROOT, encoding: 'utf8' });
};
const g = writeMarks();
filled.push({ what: '"+" marks: ' + (g.stdout || g.stderr).trim(), from: 'the export’s values against GW’s datasheets, the rules by verify/marks.js namesFor; verify/write-grants.js' });
// ---------------------------------------------------------------- deviations: GW's value where New Recruit prints another
// (this run's deviations replace the ones an earlier run wrote: those are taken out first)
const ours = x => x.army === armyId && x.by === 'verify/from-json.js' && (!REFS || refIds.has(x.unit));
// (and written where the earlier run's stood, so a re-run leaves the files as they were: the place among the others' entries)
const oursAt = l => { const i = l.findIndex(ours); return i < 0 ? -1 : l.slice(0, i).filter(x => !ours(x)).length; };
const inPlace = (l, at) => { if (at < 0) return l; const rest = l.filter(x => !ours(x)); rest.splice(at, 0, ...l.filter(ours)); return rest; };
let nrDevAt = -1;
{ const NRDEVF0 = path.join(ROOT, 'verify/deviations-nr.json'), l = JSON.parse(fs.readFileSync(NRDEVF0, 'utf8')); nrDevAt = oursAt(l); fs.writeFileSync(NRDEVF0, JSON.stringify(l.filter(x => !ours(x)), null, 1) + '\n'); }
const EXP = 'verify/sources/nr-json/' + path.basename(srcFile), expRev = FORCE.catalogueRevision;
// (IRONBUILT's export says so: its roster's generatedBy)
const expS = IRONBUILT ? 'IRONBUILT’s export' : 'New Recruit’s export (catalogue revision ' + expRev + ')';
const clip = (t, n) => { t = nm(String(t || '').replace(/\*\*/g, '')); return t.length > (n || 160) ? t.slice(0, n || 160) + '…' : t; };
// and what verify/nr.js checks against the export itself (New Recruit's base sizes)
spawnSync(process.execPath, [path.join(ROOT, 'verify/nr.js'), '--quiet'], { cwd: ROOT, encoding: 'utf8' });
const NRDEVF = path.join(ROOT, 'verify/deviations-nr.json');
const nrDevs = JSON.parse(fs.readFileSync(NRDEVF, 'utf8')).filter(x => !ours(x));
const nrFails = (JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/out/nr.json'), 'utf8')).failures || []).filter(f => f.army === armyId && (!REFS || refIds.has(f.unit)));
// what New Recruit's PDF of the list (verify/sources/nr/<army>.txt, the list as first imported) prints otherwise than its JSON export and
// GW's datasheets give: each such difference by a fixed reason
const PDFS = 'New Recruit’s PDF of the list (verify/sources/nr/' + armyId + '.txt)', nrOwn = (f, reason, evidence) => nrDevs.push({ army: f.army, unit: f.unit, field: f.field, app: f.app, source: f.source, reason, evidence, by: 'verify/from-json.js' });
const nrPlain = l => String(l).replace(/^(\d+)x /, '$1× '), nrLine = l => /^(\d+)[x×] (.*?)(?: \(([^()]*)\))?$/.exec(l);
const nrModelsUnplaced = (u, src, app) => {
  // (the PDF's models lines with the wargear the export carries on the unit itself, unplaced, taken out and like lines added up: the app's)
  if (!u || !u.unplaced || !Array.isArray(src) || !Array.isArray(app)) return false;
  const out = [];
  for (const l of src) { const m = nrLine(l); if (!m) return false; const w = (m[3] || '').split(/,\s*/).filter(x => x && !u.unplaced.includes(typo(x))); const k = m[2] + (w.length ? ' (' + w.join(', ') + ')' : ''); const o = out.find(x => x.k === k); if (o) o.n += +m[1]; else out.push({ n: +m[1], k }); }
  return JSON.stringify(out.map(x => x.n + 'x ' + x.k)) === JSON.stringify(app.map(x => String(x).replace(/×/g, 'x')));
};
// (or the other way: the export puts a wargear on one model that the PDF prints apart; both sides without their models' wargear, like
// lines added up, the same: Pubstomper's Icon of Flame, on one Rubric Marine w/ warpflamer in the export)
const nrBare = ls => { const out = []; for (const l of ls || []) { const m = nrLine(String(l).replace(/×/g, 'x')); if (!m) return null; const o = out.find(x => x.k === m[2]); if (o) o.n += +m[1]; else out.push({ n: +m[1], k: m[2] }); } return JSON.stringify(out); };
const nrPlacedUnits = new Set(nrFails.filter(f => f.field === 'models' && Array.isArray(f.app) && Array.isArray(f.source) && nrBare(f.app) && nrBare(f.app) === nrBare(f.source)).map(f => f.unit));
const nrUnplacedUnits = new Set(nrFails.filter(f => f.field === 'models' && nrModelsUnplaced(units.find(x => x.id === f.unit), f.source, f.app)).map(f => f.unit));
for (const f of nrFails) {
  const u = units.find(x => x.id === f.unit) || {};
  if (nrUnplacedUnits.has(f.unit) && (f.field === 'models' || /^gear\[/.test(f.field))) { nrOwn(f, PDFS + ' prints ' + (u.unplaced || []).join(', ') + ' on a models line; ' + expS + ' carries ' + ((u.unplaced || []).length > 1 ? 'them' : 'it') + ' on the unit itself, not on a model, so the app lists ' + ((u.unplaced || []).length > 1 ? 'them' : 'it') + ' as the unit’s (unplaced), its models lines added up as the export gives them; GW’s datasheet lets any one model carry it ("1 model can be equipped with …").', EXP + ': the unit’s own selections; ' + (f.where || PDFS) + '.'); continue; }
  // (a models line's weapons with a weapon the export associates with that model, which the PDF prints apart: the same line otherwise)
  if (/^gear\[/.test(f.field) && (u._assoc || []).length && Array.isArray(f.app) && Array.isArray(f.source)) {
    const L = xs => xs.map(x => lc(x)), A = L(f.app), S = L(f.source), extra = A.filter(x => !S.includes(x)), gone = S.filter(x => !A.includes(x)), ag = L(u._assoc.map(x => x.gear));
    if (!gone.length && extra.length && extra.every(x => ag.includes(x))) { nrOwn(f, PDFS + ' prints ' + u._assoc.filter(x => extra.includes(lc(x.gear))).map(x => x.gear).filter((x, i, l) => l.indexOf(x) === i).join(', ') + ' apart from the models lines; ' + expS + ' associates ' + u._assoc.filter(x => extra.includes(lc(x.gear))).map(x => x.gear + ' with the ' + x.model).join(', ') + ' (the upgrade’s association to that model selection), so the app gives it to those models.', EXP + ': the unit’s selections and their associations; ' + (f.where || PDFS) + '.'); continue; }
  }
  if (f.field === 'unplaced' && (u._assoc || []).length) { nrOwn(f, PDFS + ' prints wargear apart from the models lines that ' + expS + ' associates with a model (' + u._assoc.map(x => x.gear + ': the ' + x.model).join(', ') + '); the app gives it to that model.', EXP + ': the unit’s selections and their associations; ' + (f.where || PDFS) + '.'); continue; }
  if (!nrUnplacedUnits.has(f.unit) && nrPlacedUnits.has(f.unit) && (f.field === 'models' || /^gear\[/.test(f.field))) { nrOwn(f, PDFS + ' prints the unit’s wargear on its models lines otherwise than ' + expS + ', which ' + ((u._assoc || []).length ? 'associates ' + u._assoc.map(x => x.gear + ' with the ' + x.model).join(', ') + ' (the upgrade’s association to that model selection)' : 'puts each on the model whose selection has it') + '; the app’s models lines are the export’s (the same models and weapons).', EXP + ': the unit’s selections and their associations; ' + (f.where || PDFS) + '.'); continue; }
  // (an ability GW's datasheet prints as a box of its own that the PDF does not, Supreme Commander; one it does not print, Icon of War)
  const am = /^abilities\[(.*?)(?: \| (.*))?\]$/.exec(f.field);
  if (am && f.app === 'present' && !f.source) { const rec = devs.find(x => x.unit === f.unit && x.field === 'ability' && x.bsdata == null && x.app === am[1]); if (rec) { nrOwn(f, 'GW’s datasheet prints the ability ' + am[1] + ' (a box of its own); ' + PDFS + ' does not. GW wins.', rec.file + ': "' + am[1] + '".'); continue; } }
  if (am && !f.app && f.source === 'present') { const rec = devs.find(x => x.unit === f.unit && x.field === 'ability' && x.app == null && x.bsdata === am[1]); if (rec) { nrOwn(f, 'GW’s datasheet does not print the ability ' + am[1] + ' (its abilities are each a box of their own); ' + PDFS + ' prints it. GW wins.', rec.file + ': no ability ' + am[1] + '.'); continue; } }
  // (a rule GW's datasheet does not print, which the PDF's Rules line has)
  if (f.field === 'rules' && !f.app && f.source) { const rec = devs.find(x => x.unit === f.unit && x.field === 'rules' && x.app == null && x.name === f.source && x.kind === 'bsdata'); if (rec) { nrOwn(f, PDFS + ' lists ' + f.source + ' on the Rules line; ' + rec.why + '. GW wins.', rec.file + ': CORE ABILITIES / ARMY RULES.'); continue; } }
  const m = /^stats\[(.*)\]\.base$/.exec(f.field), fact = m && gwFacts.get(f.unit + '|stats|' + nm(m[1]) + '|base');
  const nrRule = f.field === 'rules' || /^rules\b/.test(f.field) ? devs.find(x => x.kind === 'nr' && x.unit === f.unit && x.field === 'rules' && (x.name === f.source || String(f.source || '').includes(x.name))) : null;
  // (an allied unit's own faction's army rule, which New Recruit's Rules line has: left out, the reason as in deviations-bsdata.json)
  const allyRule = f.field === 'rules' || /^rules\b/.test(f.field) ? devs.find(x => x.kind === 'ally' && x.unit === f.unit && (x.name === f.source || String(f.source || '').includes(x.name))) : null;
  if (allyRule) { nrDevs.push({ army: f.army, unit: f.unit, field: f.field, app: f.app, source: f.source, reason: expS + ' lists ' + allyRule.name + ' on the Rules line; ' + allyRule.why + ' (the owner’s ruling: a unit taken as an ally or agent does not get its own faction’s army rule, as the Nurglings in Chaos Knights lists have no Shadow of Chaos).', evidence: allyRule.file + ': ARMY RULES "' + allyRule.name + '"; ' + EXP + ': rule ' + allyRule.name + '.', by: 'verify/from-json.js' }); continue; }
  if (nrRule) { nrDevs.push({ army: f.army, unit: f.unit, field: f.field, app: f.app, source: f.source, reason: expS + ' lists ' + nrRule.name + ' on the Rules line; ' + nrRule.why + ', so the app leaves it off the Rules line (' + (/^Feel No Pain/i.test(nrRule.name) ? 'its When targeted line keeps the condition; ' : '') + 'GW’s datasheet does not print it among CORE ABILITIES). GW wins.', evidence: nrRule.file + '; ' + EXP + ': rule ' + nrRule.name + '.', by: 'verify/from-json.js' }); continue; }
  if (fact && gwN(fact.gw) === gwN(f.app)) nrDevs.push({ army: f.army, unit: f.unit, field: f.field, app: f.app, source: f.source, reason: expS + ' gives the base as ' + f.source + '; ' + fact.src + ' has ' + fact.gw + '. GW wins (base sizes too).', evidence: fact.file + '; ' + EXP + ': Base ' + f.source + '.', by: 'verify/from-json.js' });
  else want(f.unit + ' ' + f.field, 'verify/nr.js: app ' + JSON.stringify(f.app) + ', export ' + JSON.stringify(f.source), 'no GW evidence from this run: look at it by hand');
}
fs.writeFileSync(NRDEVF, JSON.stringify(inPlace(nrDevs, nrDevAt), null, 1) + '\n');
// the in-app import's id table (so the export imports to this list): the ids this export shows, with every other committed export's
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'verify/import-ids.js'), '--write'], { cwd: ROOT, encoding: 'utf8' });
  filled.push({ what: (r.stdout || r.stderr).trim().split('\n')[0], from: 'verify/import-ids.js --write' });
}
// the list was written in full (the old form): its units become references to their datasheets (DATASHEETS), as
// verify/import-nr.js does; new datasheets are added, ones another list has are shared
{
  const t = spawnSync(process.execPath, [path.join(ROOT, 'verify/tables.js'), '--write'], { cwd: ROOT, encoding: 'utf8' });
  filled.push({ what: 'table form: ' + (t.stdout || t.stderr).trim().split('\n')[0], from: 'verify/tables.js --write' });
  // (and once more through the old form: the key order of the lists' objects, TABLE_ORDER, is then the one --expand/--write keeps)
  for (const a of ['--expand', '--write']) spawnSync(process.execPath, [path.join(ROOT, 'verify/tables.js'), a], { cwd: ROOT, encoding: 'utf8' });
}
// GW's points (verify/gw-reprice.js: GW's rules site for a faction on it): the units' points, the export's kept beside them (gwPoints), the
// total, and whether they put the list over its limit (illegal); the list's choices are the export's
if (!REFS) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'verify/gw-reprice.js'), '--write', armyId], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) want('list', 'GW’s points', 'verify/gw-reprice.js failed: ' + (r.stdout + r.stderr).trim());
  else filled.push({ what: 'GW’s points: ' + (r.stdout || '').trim().split('\n')[0], from: 'verify/gw-reprice.js --write' });
}
// what data.js makes from the words written: the Phase checklist table (CHECKLIST, verify/derive.js --write) and the Damage tab's and the
// When targeted lines' boxes (BOXES, verify/effects-migrate.js --write), so the list's data.js is whole (the gate's derive, evidence and
// defence steps check both against the words)
for (const sc of ['verify/derive.js', 'verify/effects-migrate.js']) {
  const r = spawnSync(process.execPath, [path.join(ROOT, sc), '--write'], { cwd: ROOT, encoding: 'utf8' });
  filled.push({ what: (r.stdout || r.stderr || '').trim().split('\n').pop(), from: sc + ' --write' });
}
// ---------------------------------------------------------------- the list itself: builder.js, as on the phone (one builder)
// A list of a catalogued faction (data.js has its whole catalogue: DATASHEETS rows with GW's points) is the list builder.js
// (WH_BUILDER.build, the phone's import) builds from the export and data.js's tables alone: its ARMIES entry is builder.js's, byte for
// byte, with this file's source line (the day the export was committed, or the hand file's). This file's own reading above is what
// gives the tables their facts (BSData, Wahapedia's pages, GW's documents, the hand file: the Node-only part); its own entry for the list
// is kept only as a check: where it is not builder.js's, the list is builder.js's, the difference is listed and this run fails (so the
// two never part silently; verify/reimport.js fails on it). A faction with no catalogue keeps this file's entry (builder.js refuses it:
// the phone copies such a list, import.js) until its catalogue lands (verify/from-bsdata.js).
const listFrom = (() => {
  if (REFS) return { from: 'verify/from-json.js', why: '--refs: only the list’s reference sheets are this run’s' };
  // (builder.js and effects.js keep their tables on window where there is one, as in the browser: this file's loadD made one)
  const E = require('../effects.js'); globalThis.WH_EFFECTS = E; if (global.window) global.window.WH_EFFECTS = E;
  // (a fresh copy: builder.js keeps the window it was first loaded with, and this file's ruleAbilities (RA) loaded it on an earlier loadD's
  // window, which has no WH_EFFECTS; the build would then not see the agreed boxes)
  delete require.cache[require.resolve('../builder.js')];
  const W = require('../builder.js');
  const loadRaw = () => { const w = {}; new Function('window', fs.readFileSync(DATA, 'utf8').replace(/\nreturn \{ version:VERSION,/, '\nreturn { RAW:{ ARMIES }, version:VERSION,'))(w); return w.WH_DATA; };
  let D1 = loadRaw();
  if (!W.catalogued(D1, factionId)) return { from: 'verify/from-json.js', why: (D1.factions[factionId] || {}).name + ' has no faction catalogue in data.js (catalogued: ' + W.catalogues(D1).join(', ') + ')' };
  // (what builder.js reads beyond the other tables, BUILD_INDEX, written from them: this list's "+" marks among them)
  spawnSync(process.execPath, [path.join(ROOT, 'verify/build-index.js'), '--write'], { cwd: ROOT, encoding: 'utf8' });
  D1 = loadRaw();
  const r = W.build(J, D1, { id: armyId, builtIn: true, ownerList: true });
  if (!r.ok) { want('list', 'builder.js', 'builder.js refuses the export: ' + r.errors.join('; ') + ' (the phone would refuse it too)'); return { from: 'builder.js', refused: r.errors }; }
  const built = Object.assign({}, r.army, { source: army.source });
  const have = (D1.RAW.ARMIES || []).find(a => a.id === armyId);
  if (have && JSON.stringify(have) === JSON.stringify(built)) return { from: 'builder.js', same: true };
  // (this reading's entry is not builder.js's: builder.js's is the list, and the difference is this run's failure)
  const a = JSON.stringify(have || null), b = JSON.stringify(built); let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const diff = { at: i, reading: a.slice(Math.max(0, i - 80), i + 80), builder: b.slice(Math.max(0, i - 80), i + 80) };
  let d2 = fs.readFileSync(DATA, 'utf8');
  const s0 = d2.indexOf("{\n  id:'" + armyId + "',");
  if (s0 < 0) { want('list', 'builder.js', 'no entry ' + armyId + ' in data.js to put builder.js’s in'); return { from: 'builder.js', same: false, diff }; }
  const e0 = d2.indexOf('\n},\n', s0);
  d2 = d2.slice(0, s0) + lit(built) + d2.slice(e0 + 2);
  fs.writeFileSync(DATA, d2);
  for (const sc of [['verify/tables.js', '--write'], ['verify/derive.js', '--write'], ['verify/effects-migrate.js', '--write'], ['verify/build-index.js', '--write']])
    spawnSync(process.execPath, [path.join(ROOT, sc[0]), sc[1]], { cwd: ROOT, encoding: 'utf8' });
  want('list', 'builder.js', 'this run’s reading of the list is not builder.js’s entry (at ' + i + ': reading …' + diff.reading + '…, builder.js …' + diff.builder + '…): data.js has builder.js’s; make the two agree');
  return { from: 'builder.js', same: false, diff };
})();
filled.push({ what: 'the list’s entry: ' + (listFrom.from === 'builder.js' ? 'builder.js (WH_BUILDER.build, as the phone builds it)' + (listFrom.same ? ', the same as this reading’s' : '') : 'this file’s reading (' + listFrom.why + ')'), from: listFrom.from });
fs.writeFileSync(path.join(ROOT, 'verify/out/from-json-' + armyId + '.md'), report());
fs.writeFileSync(path.join(ROOT, 'verify/out/from-json-' + armyId + '.json'), JSON.stringify({ todo, filled, devs, modified: bsChecked.modified, datasheets: [...dsWant], list: listFrom }, null, 1) + '\n');
console.log('wrote ' + armyId + ' into data.js: ' + units.length + ' units; ' + todo.length + ' not filled mechanically (verify/out/from-json-' + armyId + '.md); the list’s entry: ' + listFrom.from);
if (listFrom.from === 'builder.js' && !listFrom.same) { console.error('from-json: ' + armyId + ': ' + (listFrom.refused ? 'builder.js refuses the export: ' + listFrom.refused.join('; ') : 'this reading’s entry is not builder.js’s (verify/out/from-json-' + armyId + '.json list.diff)')); process.exit(1); }
