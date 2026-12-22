#!/usr/bin/env node
/* verify/build-index.js: data.js's BUILD_INDEX, what builder.js needs on the phone beyond the other tables, written from them and from
   the gate's own files, never by hand. Each part is mechanical:

     labels  an enhancement's phase labels (ph, turn, turns, at), as verify/derive.js reads its words (timing, asLabel): the labels a list's
             enhancement row gets, for every enhancement of a catalogued faction
     marks   for each rule, ability or enhancement that a list's "+" mark names (from), the values it marks (a characteristic, a weapon
             keyword): which rule of the list changed a value the export shows (verify/marks.js holds every mark to GW's words of its rule)
             (and an enhancement's characteristic counted by a decision of the owner's, verify/sources/counted-marks.json)
     counted an enhancement's characteristic change with no condition, counted by a decision of the owner's (verify/sources/counted-marks.json:
             GW's words, "This model has +N **<characteristic>**.", a not-counted stat line of BOXES): builder.js marksOf gives the bearer's
             row GW's value with it, marked, where the export prints GW's value (as Shield Dome's InSv); Eagle's Eye's +1 W
     battleSizes  GW's battle sizes (Core Rules 25.03, as rules/core-rules.md has them): points, Detachment Points, enhancement and unit limits
     upgrades     an enhancement GW's Faction Pack heads "<NAME> UPGRADE" (verify/.cache/gw) that its row (Wahapedia's UPGRADE) does not mark
     gw      a catalogued datasheet's value where New Recruit prints another than GW's datasheet, as the owner's exports and PDFs show it
             (verify/deviations-nr.json), or as verify/sources/nr-values.json records it for a datasheet none shows: { "<datasheet>": { "<kind>|<row>|<field>": "<New Recruit's value>" } }, so that value in an export is
             no rule at work
     restrictions  a detachment's Restrictions (verify/sources/restrictions.json: GW's words, each part of its detachment's rule text in
             data.js, and the check its words state), by detachment; and an army rule's limits on what an army includes (its armyRules:
             GW's words, each part of its army rule's text in data.js, the check, the detachments that state otherwise, the Core Rules
             sentence it stands on), by faction; builder.js restrictionErrors refuses an import that breaks one

     node verify/build-index.js           check: data.js holds exactly what this writes (the gate's build-parity step runs it)
     node verify/build-index.js --write   write it into data.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data.js');

function index(D, RAW){
  const cat = [...new Set(Object.values(D.datasheets).filter(r => r.points).map(r => r.faction))].sort();
  const derive = require('./derive');
  const PH = ['command', 'movement', 'shooting', 'charge', 'fight'];
  const asLabel = (map, at) => {   // verify/derive.js asLabel
    const ph = PH.filter(p => map[p]);
    if(!ph.length) return at ? { at } : {};
    const count = {}; for(const p of ph) count[map[p]] = (count[map[p]] || 0) + 1;
    const turn = Object.keys(count).sort((a, b) => count[b] - count[a] || (a === 'either' ? -1 : b === 'either' ? 1 : 0))[0];
    const turns = Object.fromEntries(ph.filter(p => map[p] !== turn).map(p => [p, map[p]]));
    return Object.assign(at ? { at } : {}, { ph, turn }, Object.keys(turns).length ? { turns } : {});
  };
  const labels = {};
  // (a reading of the words that is not the signed-off label, verify/derive-unread.json: no label, as for a list's row)
  const crypto = require('crypto'), sha8 = t => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 8);
  const unread = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/derive-unread.json'), 'utf8')).items || {})
    .filter(([k]) => k.startsWith('ability-timing | ')).map(([k, v]) => k.split(' · ').pop().replace(/ #\d+$/, '') + '\n' + v.of);
  for(const f of cat) for(const d of Object.values(D.factions[f].detachments)) for(const e of d.enhancements || []){
    const t = derive.timing(e.text, { core:D.coreStratagems, self:e.name, label:true, abilities:[], option:() => null, armyAbility:() => null });
    const l = t.how === 'none' || unread.includes(e.name + '\n' + sha8(e.text)) ? {} : asLabel(t.ph, t.at);
    if(Object.keys(l).length) labels[e.name] = l;
  }
  // (each mark's effect, as the lists' rows show it over their datasheet rows: a number added ({ add }), a value set ({ set }), a weapon
  // keyword given ('kw'); a source whose rows disagree has none: the build refuses what it alone would explain)
  const marks = {}, num = v => { const m = /^(-?\d+)("?)$/.exec(String(v)); return m ? { n:+m[1], u:m[2] } : null; };
  const rowOf = (u, kind, r) => { for(const k of [].concat(u.ds)){ const S = D.datasheets[k]; if(!S) continue; const name = kind === 'stats' ? String(r.name).replace(/ ×\d+$/, '') : r.name;
    const hit = (S[kind] || []).find(x => x.name === name && (r.group === undefined || (x.group || null) === r.group) && (!r.who || S.name === r.who || [].concat(u.ds).length === 1)); if(hit) return hit; } return null; };
  for(const a of RAW.ARMIES) for(const u of a.units) for(const k of ['stats', 'ranged', 'melee']) for(const r of u[k] || []) for(const [f, by] of Object.entries(r.from || {})){
    const isKw = !/^(M|T|Sv|W|Ld|OC|InSv|range|A|BS|WS|S|AP|D)$/.test(f), base = rowOf(u, k, r);
    let op = 'kw';
    if(!isKw){ if(!base || !(f in r)) op = null; else { const x = num(base[f]), y = num(r[f]); const sk = (f === 'WS' || f === 'BS') && [base[f], r[f]].every(v => /^\d\+$/.test(String(v)));
      op = sk ? { add:parseInt(base[f], 10) - parseInt(r[f], 10) } : x && y && x.u === y.u ? { add:y.n - x.n } : { set:r[f] }; } }
    for(const s0 of [].concat(by)){ const m = marks[s0] = marks[s0] || {}, key = isKw ? f.toUpperCase() : f;
      m[key] = !(key in m) || JSON.stringify(m[key]) === JSON.stringify(op) ? op : null; }
  }
  // (and a characteristic an enhancement changes with no condition, counted by a decision of the owner's: verify/sources/counted-marks.json,
  // GW's words a line of its enhancement's text, "This model has +N **<characteristic>**.", that BOXES reads as a not-counted stat line (snc)
  // of that characteristic: its mark, { add:N }, and counted, which builder.js applies where the export prints GW's value)
  const counted = {};
  const CM = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/counted-marks.json'), 'utf8'));
  // (a sentence of a line: "… model only (excluding MONSTER units). This model has +2 W.", Swollen with Power, is one line)
  const sentencesOfText = t => String(t).split('\n').map(l => l.trim().replace(/^-\s+/, '')).flatMap(l => [l].concat(l.split(/(?<=\.)\s+(?=[A-Z*])/)));
  // (an enhancement no read row allows, verify/catalog-armies.js unplaced: not read, so an import with it is refused before any mark is
  // looked at; its decision stays here, counted again once a list or the catalogue reads a row its words allow: Eagle's Eye and Swollen
  // with Power since the owner's lists of Adeptus Custodes and Chaos Daemons were removed, 11 Dec 2026)
  const unplacedEnh = new Set(require('./catalog-armies').unplaced(D).map(u => u.faction + '/' + u.detachment + '|' + u.enhancement));
  for(const x of CM.marks){
    if(unplacedEnh.has(x.detachment + '|' + x.enhancement)) continue;
    const where = 'verify/sources/counted-marks.json: ' + x.detachment + ' · ' + x.enhancement, [fk, dk] = String(x.detachment).split('/');
    const d = ((D.factions[fk] || {}).detachments || {})[dk], e = d && (d.enhancements || []).find(y => y.name === x.enhancement);
    if(!e) throw new Error(where + ': no such enhancement in data.js FACTIONS');
    if(d.aiStatus) throw new Error(where + ': its detachment is not read (' + d.aiStatus + ')');
    if(!x.decision) throw new Error(where + ': no decision of the owner’s named');
    if(!sentencesOfText(e.text).includes(x.text)) throw new Error(where + ': “' + x.text + '” is not a line or sentence of its text');
    const m = /^This model has ([+-]\d+) \*\*(M|T|Sv|W|Ld|OC)\*\*\.$/.exec(x.text);
    if(!m) throw new Error(where + ': “' + x.text + '” is not “This model has +N **<characteristic>**.”');
    if(!Object.values(D.boxes || {}).some(b => b.n === e.name && (b.snc || []).some(y => y.quote === x.text && y.stat === m[2]))) throw new Error(where + ': BOXES has no not-counted ' + m[2] + ' line of “' + x.text + '”');
    const op = { add:+m[1] }, mk = marks[e.name] = marks[e.name] || {};
    if(m[2] in mk && JSON.stringify(mk[m[2]]) !== JSON.stringify(op)) throw new Error(where + ': a list marks its ' + m[2] + ' as ' + JSON.stringify(mk[m[2]]) + ', not ' + JSON.stringify(op));
    mk[m[2]] = op; (counted[e.name] = counted[e.name] || {})[m[2]] = op;
  }
  // (a detachment rule's invulnerable save given with no condition to the units its words name, counted by a decision of the owner's:
  // GW's words a sentence of the rule's text, "<KEYWORDS> models from your army have N+ **InSv**.", that BOXES reads as a defence box of
  // that InSv for those keywords (reach), falling back (AGREE): its mark { set:'N+' } and counted with to, the keywords it reaches, which
  // builder.js marksOf applies to a part with them where the export prints GW's value, Leader-beasts)
  for(const x of CM.rules || []){
    const where = 'verify/sources/counted-marks.json: ' + x.detachment + ' · ' + x.rule, [fk, dk] = String(x.detachment).split('/');
    const d = ((D.factions[fk] || {}).detachments || {})[dk], r = d && [d.rule].concat(d.moreRules || []).find(y => y && y.name === x.rule);
    if(!r) throw new Error(where + ': no such rule in data.js FACTIONS');
    if(d.aiStatus) throw new Error(where + ': its detachment is not read (' + d.aiStatus + ')');
    if(!x.decision) throw new Error(where + ': no decision of the owner’s named');
    if(!sentencesOfText(r.text).includes(x.text)) throw new Error(where + ': “' + x.text + '” is not a line or sentence of its text');
    const m = /models from your army have (\d)\+ \*\*InSv\*\*\.$/.exec(x.text);
    if(!m) throw new Error(where + ': “' + x.text + '” is not “<KEYWORDS> models from your army have N+ **InSv**.”');
    const b = Object.values(D.boxes || {}).find(o => o.n === r.name && (o.d || []).some(y => y.quote === x.text && (y.df || []).some(f => f[0] === 'inv' && f[1] === +m[1]) && !(y.on || []).length));
    if(!b) throw new Error(where + ': BOXES has no unconditional defence box of InSv ' + m[1] + '+ for “' + x.text + '”');
    const reach = b.d.find(y => y.quote === x.text).reach;
    if(!reach) throw new Error(where + ': its defence box names no units (reach)');
    const op = { set:m[1] + '+' }, mk = marks[r.name] = marks[r.name] || {};
    if('InSv' in mk && JSON.stringify(mk.InSv) !== JSON.stringify(op)) throw new Error(where + ': a list marks its InSv as ' + JSON.stringify(mk.InSv) + ', not ' + JSON.stringify(op));
    mk.InSv = op; counted[r.name] = Object.assign(counted[r.name] || {}, { InSv:op, to:reach });
  }
  for(const s0 of Object.keys(marks)) marks[s0] = Object.fromEntries(Object.keys(marks[s0]).sort().map(k => [k, marks[s0][k]]));
  // GW's battle sizes (Core Rules 25.03, rules/core-rules.md: points, Detachment Points, enhancement limit, unit limit)
  const core = fs.readFileSync(path.join(ROOT, 'rules/core-rules.md'), 'utf8'), bsz = {};
  const t = core.slice(core.indexOf('#### Select Battle Size 25.03'), core.indexOf('#### Fill Your Army Roster 25.04'));
  for(const m of t.matchAll(/^\*\*([A-Z ]+)\*\* \| (\d+) \| (\d+) \| (\d+) \| (\d+)\s*$/gm)) bsz[m[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase())] = { points:+m[2], dp:+m[3], enhancements:+m[4], units:+m[5] };
  if(!Object.keys(bsz).length) throw new Error('rules/core-rules.md: the 25.03 battle size table was not found');
  // an enhancement GW's Faction Pack marks UPGRADE that the row (Wahapedia's UPGRADE mark) does not
  const gwTxt = fs.readdirSync(path.join(ROOT, 'verify/.cache/gw')).filter(f => f.endsWith('.txt')).sort().map(f => fs.readFileSync(path.join(ROOT, 'verify/.cache/gw', f), 'utf8')).join('\n');
  const upgrades = [];
  for(const f of cat) for(const d of Object.values(D.factions[f].detachments)) for(const e of d.enhancements || []){
    const U = e.name.toUpperCase().replace(/[’'()]/g, '.');
    if(!e.upgrade && new RegExp('^\\s*' + U + '\\s+UPGRADE\\b', 'm').test(gwTxt) && !upgrades.includes(e.name)) upgrades.push(e.name);
  }
  upgrades.sort();
  // a catalogued datasheet's value where New Recruit prints another than GW's datasheet, as a committed export or PDF of the owner's
  // shows it (verify/deviations-nr.json: app GW's value, source New Recruit's; verify/nr.js uses every one), so that value in an export
  // is New Recruit's own and no rule at work
  const gw = {};
  const dev = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/deviations-nr.json'), 'utf8'));
  for(const x of dev){
    const m = /^(stats|ranged|melee)\[(.+)\]\.(M|T|Sv|W|Ld|OC|InSv|range|A|BS|WS|S|AP|D)$/.exec(x.field || '');
    const a = m && RAW.ARMIES.find(y => y.id === x.army), u = a && cat.includes(a.faction) && a.units.find(y => y.id === x.unit);
    if(!u || x.source == null || typeof x.source !== 'string' || typeof x.app !== 'string') continue;
    // (the datasheet of the unit whose row of that name has GW's value)
    const keys = [].concat(u.ds || []).filter(k => D.datasheets[k] && (D.datasheets[k][m[1]] || []).some(r => r.name === m[2] && String(r[m[3]]) === x.app));
    if(keys.length !== 1) continue;
    (gw[keys[0]] = gw[keys[0]] || {})[m[1] + '|' + m[2] + '|' + m[3]] = String(x.source);
  }
  // (and for a catalogued datasheet no export or PDF shows: verify/sources/nr-values.json, each with GW's value, which must be the row's)
  for(const x of JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/nr-values.json'), 'utf8')).values){
    const S = D.datasheets[x.datasheet], row = S && (S[x.kind] || []).find(r => r.name === x.row && (x.group === undefined || r.group === x.group));
    if(!row || String(row[x.field]) !== String(x.gw)) throw new Error('verify/sources/nr-values.json: ' + x.datasheet + ' ' + x.kind + ' ' + x.row + ' ' + x.field + ': GW’s value there is ' + x.gw + ', the DATASHEETS row has ' + (row ? row[x.field] : 'no such row'));
    const k = x.kind + '|' + x.row + '|' + x.field;
    if(gw[x.datasheet] && gw[x.datasheet][k] !== undefined && gw[x.datasheet][k] !== String(x.nr)) throw new Error('verify/sources/nr-values.json: ' + x.datasheet + ' ' + k + ' is ' + x.nr + ', an export or PDF shows ' + gw[x.datasheet][k]);
    (gw[x.datasheet] = gw[x.datasheet] || {})[k] = String(x.nr);
  }
  const sortObj = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
  for(const k of Object.keys(gw)) gw[k] = sortObj(gw[k]);
  return { labels:sortObj(labels), marks:sortObj(marks), counted:sortObj(counted), gw:sortObj(gw), battleSizes:bsz, upgrades:Object.fromEntries(upgrades.map(n => [n, 'GW’s Faction Pack: “' + n.toUpperCase() + ' UPGRADE”'])), restrictions:restrictions(D) };
}
// restrictions: a detachment's Restrictions (verify/sources/restrictions.json: GW's words and the check they state), each held to its
// detachment's rule text in data.js (the gate step texts holds that to GW's), every keyword of its check printed in bold in its words,
// every number in them; and every line of a read detachment's rule that reads like a restriction (the file's notRestrictions pattern)
// quoted by an entry or listed there with why. An army rule's limits on what an army includes (the file's armyRules, the owner's
// decision of 8 Dec 2026, "Yes, refuse those too"), by faction: the same, held to the army rule's text in data.js FACTIONS (and its
// table's rows), an exception (except: a detachment whose words state otherwise) to its detachment's rule text, a Core Rules sentence it
// stands on (core) to Wahapedia's core rules (verify/.cache/waha/core.txt), and every army rule's line that reads like a restriction
// quoted or listed with why
function restrictions(D){
  const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/restrictions.json'), 'utf8')), out = {};
  const fail = m => { throw new Error('verify/sources/restrictions.json: ' + m); };
  const detOf = key => { const [f, d] = String(key).split('/'); return ((D.factions[f] || {}).detachments || {})[d] || null; };
  const ruleText = d => [d.rule].concat(d.moreRules || []).filter(Boolean).map(r => String(r.text || '')).join('\n');
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bold = (t, k) => new RegExp('(\\*\\*|~~)' + esc(String(k).toUpperCase()) + '(\\*\\*|~~|\\s)').test(t);
  // (a keyword as a word of one bold run itself, "**NECRONS MONSTER**" for MONSTER: each run tested alone, never the text between two runs;
  // its fixed cases below)
  const inRun = (t, k) => [...String(t).matchAll(/\*\*(.+?)\*\*/g)].some(m => new RegExp('(^|[^A-Z’\'])' + esc(String(k).toUpperCase()) + '($|[^A-Z’\'])').test(m[1]));
  if(inRun('When **mustering** your army, each NECRONS MONSTER unit from your **army** has', 'Monster') || !inRun('When mustering your army, each **NECRONS MONSTER** unit from your army has', 'Monster'))
    fail('build-index.js inRun: its fixed cases (MONSTER between two bold runs is not bold; inside **NECRONS MONSTER** it is) do not hold');
  // (a set of keywords as one bold run itself, exactly: "**TECH-PRIEST DOMINUS**" is TECH-PRIEST and DOMINUS, "**TECH-PRIEST**/**DOMINUS**"
  // or "**TECH-PRIEST** DOMINUS" are not, nor is DOMINUS alone in "**TECH-PRIEST DOMINUS**")
  const isRun = (t, ks) => [...String(t).matchAll(/\*\*(.+?)\*\*/g)].some(m => m[1].trim().toUpperCase() === ks.map(k => String(k).toUpperCase()).join(' '));
  if(!isRun('**TECH-PRIEST DOMINUS**/**MARSHAL**', ['Tech-Priest', 'Dominus']) || isRun('**TECH-PRIEST**/**DOMINUS**', ['Tech-Priest', 'Dominus']) || isRun('**TECH-PRIEST** DOMINUS units', ['Tech-Priest', 'Dominus']) || isRun('**TECH-PRIEST DOMINUS**', ['Dominus']))
    fail('build-index.js isRun: its fixed cases (TECH-PRIEST DOMINUS one run; not two runs, not a run and a plain word, not a part of a run) do not hold');
  const WORDS = { 1:'one', 2:'two', 3:'three', 4:'four', 5:'five', 6:'six' };
  const said = (t, n) => new RegExp('\\b' + n + '\\b').test(t) || (WORDS[n] && new RegExp('\\b' + WORDS[n] + '\\b', 'i').test(t));
  const KINDS = { exclude:['all', 'factions'], none:['any', 'except'], cap:['with'], warlord:['not'], require:['with'], enhancements:['units'], tag:[], unchecked:[], count:['with'], mark:['marks', 'of', 'except'], markNot:['mark', 'not'], markAttached:['with'] };   // (mark, markNot, markAttached: Pactbound Zealots' Marks of Chaos, 14 Dec 2026)   // (count: Deathwatch Support's Deathwatch Allies, 9 Dec 2026)
  for(const x of R.restrictions){
    const d = detOf(x.detachment), c = x.check || {}, where = x.detachment + ' “' + String(x.text).slice(0, 60) + '…”';
    if(!d) fail(x.detachment + ': no such detachment in data.js FACTIONS');
    // (words GW prints on its points page for the detachment, not in its rule: gwSite { file, section }, held to that page's section,
    // its heading line to the next ENHANCEMENTS line, verify/.cache/gw-site/<file>.txt; Spearhead-At-Arms' UNIQUE: ARMIGERS)
    if(x.gwSite){ const gf = path.join(ROOT, 'verify/.cache/gw-site', x.gwSite.file + '.txt');
      if(!fs.existsSync(gf)) fail(where + ': ' + path.relative(ROOT, gf) + ' is missing, so its words cannot be held to GW’s page');
      const L = fs.readFileSync(gf, 'utf8').split('\n').map(l => l.trim()), i = L.indexOf(x.gwSite.section), j = L.indexOf('ENHANCEMENTS', i);
      if(i < 0 || j < 0 || !L.slice(i + 1, j).includes(String(x.text).replace(/\*\*|~~/g, ''))) fail(where + ': not on GW’s page ' + x.gwSite.file + ' under ' + x.gwSite.section); }
    else if(!ruleText(d).includes(x.text)) fail(where + ': not in the detachment’s rule text as data.js has it');
    if(!KINDS[c.kind]) fail(where + ': check kind ' + c.kind + ' is none of ' + Object.keys(KINDS).join(', '));
    for(const f of KINDS[c.kind]) for(const k of c[f] || []) if(!bold(x.text, k)) fail(where + ': ' + k + ' (' + f + ') is not printed in bold in its words');
    // (a cap's anyOf, units of several names: each set's keywords, in its order, are one bold run of its words by itself, "**TECH-PRIEST
    // DOMINUS**" for TECH-PRIEST and DOMINUS: each run tested alone, never across two; its fixed cases below)
    if(c.kind === 'cap' && c.anyOf){ if(c.with) fail(where + ': a cap has with or anyOf, not both');
      for(const ks of c.anyOf) if(!Array.isArray(ks) || !ks.length || !isRun(x.text, ks)) fail(where + ': ' + JSON.stringify(ks) + ' (anyOf) is not one bold run of its words'); }
    if(c.kind === 'tag' && !bold(x.text, c.tag)) fail(where + ': the tag ' + c.tag + ' is not printed in its words');
    // (an unchecked restriction that binds only units with some keywords, if:{ all }: each printed in bold in its words, "**NECRONS MONSTER**")
    if(c.kind === 'unchecked' && c.if) for(const k of c.if.all || []) if(!inRun(x.text, k)) fail(where + ': ' + k + ' (if) is not printed in bold in its words');
    if(c.kind === 'cap'){ const ps = typeof c.points === 'number' ? [c.points] : Object.values(c.points || {}); if(!ps.length || ps.some(n => !said(x.text, n))) fail(where + ': a cap its words do not print');
      if(typeof c.points === 'object') for(const b of Object.keys(c.points)) if(!x.text.includes('**' + b + ':**')) fail(where + ': battle size ' + b + ' not in its words'); }
    if(c.kind === 'require' && !(Number.isInteger(c.min) && said(x.text, c.min))) fail(where + ': a minimum its words do not print');
    // (an exception to a detachment's restriction, as an army rule's: a detachment of the list whose words state otherwise, held the same way;
    // Deathwatch Support's "This is an exception to the Space Marine Chapters army rule, as well as to the specific Chapter restrictions
    // listed in detachments." (GW's Deathwatch faction updates v1.7, 9 Dec 2026) for an exclude: its DEATHWATCH units let through)
    for(const e of x.except || []){
      const d2 = detOf(e.detachment), ts = [].concat(e.text || []);
      if(!d2) fail(where + ': exception ' + e.detachment + ': no such detachment in data.js FACTIONS');
      else if(!ts.length || ts.some(t => !ruleText(d2).includes(t))) fail(where + ': exception ' + e.detachment + ': its words are not in the detachment’s rule text as data.js has it');
      const inB = (t, k) => [...t.matchAll(/(\*\*|~~)([^*~]+?)(\*\*|~~)/g)].some(m => new RegExp('(^|[^A-Z’\'])' + String(k).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^A-Z’\'])').test(m[2]));
      for(const kw of e.units || []) if(!ts.some(t => inB(t, kw))) fail(where + ': exception ' + e.detachment + ': ' + kw + ' is not printed in bold in its words');
      if(!e.units) fail(where + ': exception ' + e.detachment + ': no units');
    }
    (out[x.detachment] = out[x.detachment] || []).push(Object.assign({ text:x.text, check:c }, x.gwSite ? { page:x.gwSite.page } : {}, x.except ? { except:x.except } : {}));
  }
  // (an army rule's limits: by faction, keyed by the faction's id; a keyword of the check, of an exception's units or allow, printed in
  // bold in the words (within a bold run: **ANATHEMA PSYKANA CHARACTER**))
  const ruleOf = key => { const i = String(key).indexOf('/'), F = D.factions[String(key).slice(0, i)]; return F && (F.armyRules || []).find(r => r.name === String(key).slice(i + 1)) || null; };
  const armyText = r => [String(r.text || '')].concat((r.table || []).map(row => row.join(': '))).join('\n');
  const inBold = (t, k) => [...t.matchAll(/(\*\*|~~)([^*~]+?)(\*\*|~~)/g)].some(m => new RegExp('(^|[^A-Z’\'])' + esc(String(k).toUpperCase()) + '($|[^A-Z’\'])').test(m[2]));
  const AKINDS = { chapters:['all'], armyFaction:['not'], faction:['not'], warlord:['not'] };
  const coreF = path.join(ROOT, 'verify/.cache/waha/core.txt'), plain = t => String(t).replace(/\*\*|~~/g, '');
  for(const x of R.armyRules || []){
    const r = ruleOf(x.armyRule), c = x.check || {}, where = x.armyRule + ' “' + String(x.text).slice(0, 60).replace(/\n/g, ' ') + '…”', f = String(x.armyRule).split('/')[0];
    if(!r) fail(x.armyRule + ': no such army rule in data.js FACTIONS');
    if(!armyText(r).includes(x.text)) fail(where + ': not in the army rule’s text as data.js has it');
    if(!AKINDS[c.kind]) fail(where + ': check kind ' + c.kind + ' is none of ' + Object.keys(AKINDS).join(', '));
    for(const k of AKINDS[c.kind]) for(const kw of c[k] || []) if(!inBold(x.text, kw)) fail(where + ': ' + kw + ' (' + k + ') is not printed in bold in its words');
    if(x.core){ if(!fs.existsSync(coreF)) fail(where + ': verify/.cache/waha/core.txt is missing (sh verify/fetch.sh), so ' + x.core.ref + ' cannot be held to it');
      if(!plain(fs.readFileSync(coreF, 'utf8')).includes(plain(x.core.text))) fail(where + ': ' + x.core.ref + ' “' + x.core.text + '” is not in Wahapedia’s core rules'); }
    for(const e of x.except || []){
      const d = detOf(e.detachment), ts = [].concat(e.text || []);
      if(!d) fail(where + ': exception ' + e.detachment + ': no such detachment in data.js FACTIONS');
      if(!ts.length || ts.some(t => !ruleText(d).includes(t))) fail(where + ': exception ' + e.detachment + ': its words are not in the detachment’s rule text as data.js has it');
      for(const kw of (e.units || []).concat(e.allow || [])) if(!ts.some(t => inBold(t, kw))) fail(where + ': exception ' + e.detachment + ': ' + kw + ' is not printed in bold in its words');
      if(!(e.units || e.allow)) fail(where + ': exception ' + e.detachment + ': no units or allow');
    }
    (out[f] = out[f] || []).push(Object.assign({ rule:r.name, text:x.text, check:c }, x.core ? { core:x.core } : {}, x.except ? { except:x.except } : {}));
  }
  // (completeness: a read detachment's line that reads like a restriction, once the entries' words are taken out)
  const N = R.notRestrictions, re = new RegExp(N.pattern, 'i');
  for(const [f, F] of Object.entries(D.factions)) for(const [k, d] of Object.entries(F.detachments || {})){
    if(d.aiStatus) continue;
    let t = ruleText(d); for(const x of out[f + '/' + k] || []) t = t.split(x.text).join('');
    for(const l of t.split('\n').map(s => s.trim()).filter(s => re.test(s)))
      if(!N.lines.some(n => n.detachment === f + '/' + k && (n.startsWith ? l.startsWith(n.line) : l === n.line))) fail(f + '/' + k + ': “' + l.slice(0, 120) + '” reads like a restriction: quote it in an entry, or list it in notRestrictions with why');
  }
  // (an allies rule of data.js RULES, by the faction that takes allies by it (FACTIONS[…].allies): its numbers only, the owner's decision
  // of 8 Dec 2026, "Check caps only"; each entry's words in the rule's text, every keyword bold, every number printed on its battle size's
  // line, its unchecked condition and notCountedText in the words)
  const alliesOf = key => { const i = String(key).indexOf('/'), f = String(key).slice(0, i), n = String(key).slice(i + 1), F = D.factions[f];
    const of = F && Object.keys(F.allies || {}).find(k => F.allies[k] === n); return of && typeof (D.rules || {})[n] === 'string' ? { f, n, of, text:D.rules[n] } : null; };
  const BKINDS = { cap:['with'], ratio:['with', 'each'], count:['with', 'notCounted'] };
  for(const x of R.alliesRules || []){
    const a = alliesOf(x.allies), c = x.check || {}, where = x.allies + ' “' + String(x.text).slice(0, 60).replace(/\n/g, ' ') + '…”';
    if(!a) fail(x.allies + ': no such allies rule (data.js FACTIONS allies and RULES)');
    if(!a.text.includes(x.text)) fail(where + ': not in the rule’s text as data.js RULES has it');
    if(!BKINDS[c.kind]) fail(where + ': check kind ' + c.kind + ' is none of ' + Object.keys(BKINDS).join(', '));
    // (ratio's units are those "you include in this way": its with, bold in the rule's words that let them in)
    if(c.kind === 'ratio' && !/\bin this way\b/.test(x.text)) fail(where + ': a ratio whose words do not say “in this way”');
    for(const k of BKINDS[c.kind]) for(const kw of c[k] || []) if(!inBold(k === 'notCounted' ? x.check.notCountedText || '' : c.kind === 'ratio' && k === 'with' ? a.text : x.text, kw)) fail(where + ': ' + kw + ' (' + k + ') is not printed in bold in its words');
    const line = b => (x.text.split('\n').find(l => l.startsWith('- ' + b + ':')) || null);
    if(c.kind === 'cap') for(const [b, n] of Object.entries(c.points || {})){ const l = line(b); if(!l || !new RegExp('\\bUp to ' + n + ' pts\\b').test(l)) fail(where + ': ' + b + ' ' + n + ' pts is not printed on its line'); }
    if(c.kind === 'ratio' && !inBold(x.text, c.base)) fail(where + ': ' + c.base + ' (base) is not printed in bold in its words');
    if(c.kind === 'count'){
      if(c.notCounted && !a.text.includes(c.notCountedText || '\u0000')) fail(where + ': notCountedText is not in the rule’s text');
      for(const [b, m] of Object.entries(c.max || {})){ const l = line(b); for(const [k, n] of Object.entries(m)) if(!l || !l.includes('**' + k.toUpperCase() + '** units ' + n)) fail(where + ': ' + b + ' ' + k + ' ' + n + ' is not printed on its line'); }
    }
    if(x.unchecked && !x.text.includes(x.unchecked)) fail(where + ': its unchecked words are not in its words');
    (out[a.f] = out[a.f] || []).push(Object.assign({ rule:a.n, of:a.of, text:x.text, check:c }, x.unchecked ? { unchecked:x.unchecked } : {}));
  }
  for(const [f, F] of Object.entries(D.factions)) for(const n of Object.values(F.allies || {})){
    if(typeof (D.rules || {})[n] !== 'string') continue;   // (an allies rule that is a detachment's rule, Mission Tactics: its detachment's entries)
    let t = D.rules[n]; for(const x of (R.alliesRules || []).filter(x => x.allies === f + '/' + n)){ t = t.split(x.text).join(''); if((x.check || {}).notCountedText) t = t.split(x.check.notCountedText).join(''); }
    for(const l of t.split('\n').map(s => s.trim()).filter(s => re.test(s)))
      if(!N.lines.some(m => m.alliesRule === f + '/' + n && (m.startsWith ? l.startsWith(m.line) : l === m.line))) fail(f + ' allies rule ' + n + ': “' + l.slice(0, 120) + '” reads like a restriction: quote it in an entry of alliesRules, or list it in notRestrictions with why');
  }
  // (and every army rule's line, once the entries' words are taken out)
  for(const [f, F] of Object.entries(D.factions)) for(const r of F.armyRules || []){
    let t = armyText(r); for(const x of (R.armyRules || []).filter(x => x.armyRule === f + '/' + r.name)) t = t.split(x.text).join('');
    for(const l of t.split('\n').map(s => s.trim()).filter(s => re.test(s)))
      if(!N.lines.some(n => n.armyRule === f + '/' + r.name && (n.startsWith ? l.startsWith(n.line) : l === n.line))) fail(f + ' army rule ' + r.name + ': “' + l.slice(0, 120) + '” reads like a restriction: quote it in an entry of armyRules, or list it in notRestrictions with why');
  }
  for(const n of N.lines){
    if(n.alliesRule){ const a = alliesOf(n.alliesRule); if(!a || !a.text.split('\n').some(l => n.startsWith ? l.trim().startsWith(n.line) : l.trim() === n.line)) fail('notRestrictions: ' + n.alliesRule + ' “' + n.line.slice(0, 60) + '” is not a line of its rule'); continue; }
    if(n.armyRule){ const r = ruleOf(n.armyRule); if(!r || !armyText(r).split('\n').some(l => n.startsWith ? l.trim().startsWith(n.line) : l.trim() === n.line)) fail('notRestrictions: ' + n.armyRule + ' “' + n.line.slice(0, 60) + '” is not a line of its army rule'); continue; }
    const d = detOf(n.detachment); if(!d || !ruleText(d).split('\n').some(l => n.startsWith ? l.trim().startsWith(n.line) : l.trim() === n.line)) fail('notRestrictions: ' + n.detachment + ' “' + n.line.slice(0, 60) + '” is not a line of its rule'); }
  return Object.fromEntries(Object.keys(out).sort().map(k => [k, out[k]]));
}
const text = I => 'const BUILD_INDEX = {\n' + Object.entries(I).map(([k, v]) => '  ' + k + ':{\n' + Object.entries(v).map(([n, x]) => '    ' + JSON.stringify(n) + ':' + JSON.stringify(x)).join(',\n') + '\n  }').join(',\n') + '\n};\n';
const MARK = ['// ---- BUILD_INDEX: written by verify/build-index.js --write from the other tables and the gate\'s files (do not edit) ----', '// ---- end of BUILD_INDEX ----'];

function load(src){
  const s = src.replace(/\nreturn \{ version:VERSION,/, '\nreturn { RAW:{ ARMIES }, version:VERSION,');
  const w = {}; new Function('window', s)(w); return w.WH_DATA;
}
if(require.main === module){
  let src = fs.readFileSync(DATA, 'utf8');
  const D = load(src), I = index(D, D.RAW);
  const want = MARK[0] + '\n' + text(I) + MARK[1] + '\n';
  const i = src.indexOf(MARK[0]), j = src.indexOf(MARK[1]);
  const have = i >= 0 && j > i ? src.slice(i, j + MARK[1].length + 1) : null;
  if(process.argv.includes('--write')){
    if(have !== null) src = src.slice(0, i) + want + src.slice(j + MARK[1].length + 1);
    else { const k = src.indexOf('// ---- end of BOXES ----\n'); if(k < 0) throw new Error('data.js: no end of BOXES'); const at = k + '// ---- end of BOXES ----\n'.length; src = src.slice(0, at) + want + src.slice(at); }
    // (and in WH_DATA: the index, and the resolver for one list, before the tables verify/tables.js --write puts last)
    if(!/buildIndex:BUILD_INDEX/.test(src)) src = src.replace(/(\nreturn \{ version:VERSION,[^\n]*?)(, datasheets:DATASHEETS| \};\n)/, '$1, buildIndex:BUILD_INDEX, resolve:function(a){ return resolveArmies([a], DATASHEETS, TABLE_ORDER, FACTIONS)[0]; }$2');
    fs.writeFileSync(DATA, src);
    console.log('build-index: wrote BUILD_INDEX (' + Object.keys(I.labels).length + ' labels, ' + Object.keys(I.marks).length + ' marks, ' + Object.keys(I.gw).length + ' datasheets with GW values)');
  } else {
    if(have !== want){ console.log('FAIL build-index: data.js BUILD_INDEX is not what verify/build-index.js writes (node verify/build-index.js --write)'); process.exit(1); }
    console.log('build-index: BUILD_INDEX is what verify/build-index.js writes');
  }
}
module.exports = { index };
