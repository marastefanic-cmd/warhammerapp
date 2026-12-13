#!/usr/bin/env node
/* verify/gw-dec9-rows.js: GW's datasheet changes of 9 Dec 2026 (the Faction Packs' Rules Updates and GW's rules site's errata), written
   into the faction catalogues' rows (verify/sources/catalog/<faction>.json) from verify/sources/gw-dec9-datasheets.json, each change
   with GW's words and where GW prints them. A changed row is listed in the catalogue's handApplied (verify/catalog.js: its words are GW's
   update document's, not the Wahapedia page's yet), and verify/tables.js --write then puts the rows in DATASHEETS.
   Changes (one entry per datasheet and change): { faction, datasheet (DATASHEETS key), op, …, gw: { file, lines, quote } }
     op ability     { name, text, tag?, set? }           the ability's words (and tag) are GW's new ones; set: its summary columns rewritten from them
     op replace     { name, by:{ name, tag?, text } }    the ability is replaced by another (Tactical Leader)
     op remove      { name }                             the ability is removed
     op rule        { rule, remove? }                    the datasheet's Rules line gains a rule (Faction Abilities: Strategic Commander), or
                                                         loses it (remove: The Watchers' Feel No Pain 4+*)
     op weapon      { kind, name, values:{ A, BS|WS, S, AP, D, range? }, kw? }   a weapon's profile (and keywords)
     op stat        { name, values }                     a profile's characteristics (InSv, T, …)
     op keyword     { add?:[…], remove?:[…] }            keywords
     op composition { models:{ <model>:n } }             how many of a model the unit has (the Talonstrike Kill Team's, GW's Deathwatch errata)
   node verify/gw-dec9-rows.js [--write] [faction]   what it changes (with --write: writes it, then verify/tables.js --write) */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), SRC = path.join(ROOT, 'verify/sources/gw-dec9-datasheets.json');
const write = process.argv.includes('--write'), only = process.argv.slice(2).find(a => !a.startsWith('--'));
const all = JSON.parse(fs.readFileSync(SRC, 'utf8')).changes.filter(c => !only || c.faction === only);
const cats = {}, out = [], miss = [];
const cat = f => cats[f] || (cats[f] = fs.existsSync(path.join(ROOT, 'verify/sources/catalog', f + '.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/catalog', f + '.json'), 'utf8')) : null);
const mark = (C, id, field, app, c) => { C.handApplied = C.handApplied || []; const i = C.handApplied.findIndex(x => x.id === id && x.field === field);
  const e = { id, field, app, why:'GW’s 9 Dec 2026 change (' + (c.gw.file || '') + (c.gw.lines ? ' lines ' + c.gw.lines : '') + ')', by:'verify/gw-dec9-rows.js' };
  if(i >= 0) C.handApplied[i] = e; else C.handApplied.push(e); };
for(const c of all){
  const C = cat(c.faction); if(!C) continue;   // (a faction with no catalogue: its rows are its lists', data.js below)
  const R = C.datasheets[c.datasheet]; if(!R){ miss.push(c.datasheet + ': no catalogue row'); continue; }
  const abs = R.abilities = R.abilities || [];
  if(c.op === 'ability'){ const a = abs.find(x => x.name === c.name); if(!a){ miss.push(c.datasheet + ': no ability ' + c.name); continue; }
    const setOk = !c.set || Object.entries(c.set).every(([k, v]) => JSON.stringify(a[k]) === JSON.stringify(v));
    if(a.text !== c.text || (c.tag !== undefined && a.tag !== c.tag) || !setOk){ a.text = c.text; if(c.tag !== undefined){ if(c.tag) a.tag = c.tag; else delete a.tag; } if(c.set) Object.assign(a, c.set); out.push(c.datasheet + ' · ' + c.name + ': GW’s new words'); }
    mark(C, c.datasheet, 'ability[' + c.name + '].text', c.text, c); }
  else if(c.op === 'replace'){ const i = abs.findIndex(x => x.name === c.name), j = abs.findIndex(x => x.name === c.by.name);
    if(i < 0 && j < 0){ miss.push(c.datasheet + ': no ability ' + c.name); continue; }
    const n = Object.assign({ name:c.by.name }, c.by.tag ? { tag:c.by.tag } : {}, { text:c.by.text });
    if(i >= 0){ abs.splice(i, 1, n); out.push(c.datasheet + ' · ' + c.name + ' → ' + c.by.name); } else abs.splice(j, 1, n);
    mark(C, c.datasheet, 'ability[' + c.by.name + '].text', c.by.text, c); }
  else if(c.op === 'remove'){ const i = abs.findIndex(x => x.name === c.name); if(i >= 0){ abs.splice(i, 1); out.push(c.datasheet + ' · ' + c.name + ' removed'); } }
  else if(c.op === 'rule' && c.remove){ R.rules = R.rules || []; if(R.rules.includes(c.rule)){ R.rules = R.rules.filter(r => r !== c.rule); out.push(c.datasheet + ' · Rules line − ' + c.rule); } mark(C, c.datasheet, 'rules[' + c.rule + ']', '(removed)', c); }
  else if(c.op === 'rule'){ R.rules = R.rules || []; if(!R.rules.includes(c.rule)){ R.rules.push(c.rule); out.push(c.datasheet + ' · Rules line + ' + c.rule); } mark(C, c.datasheet, 'rules[' + c.rule + ']', c.rule, c); }
  else if(c.op === 'composition'){ for(const [m, n] of Object.entries(c.models)){ const x = (R.composition || []).find(y => y.model === m);
      if(!x){ miss.push(c.datasheet + ': no model ' + m + ' in its composition'); continue; } if(x.min !== n || x.max !== n){ x.min = n; x.max = n; out.push(c.datasheet + ' · ' + m + ': ' + n + ' models'); } }
    mark(C, c.datasheet, 'composition', JSON.stringify(c.models), c); }
  else if(c.op === 'weapon'){ const w = (R[c.kind] || []).filter(x => x.name === c.name || (x.group && x.group + ' - ' + x.name === c.name));
    if(!w.length){ miss.push(c.datasheet + ': no ' + c.kind + ' weapon ' + c.name); continue; }
    for(const x of w){ for(const [k, v] of Object.entries(c.values || {})) x[k] = v; if(c.kw) x.kw = c.kw.slice(); }
    out.push(c.datasheet + ' · ' + c.kind + ' ' + c.name + ': ' + JSON.stringify(c.values) + (c.kw ? ' ' + c.kw.join(', ') : '')); mark(C, c.datasheet, c.kind + '[' + c.name + ']', JSON.stringify(c.values), c); }
  else if(c.op === 'stat'){ const s = (R.stats || []).filter(x => !c.name || x.name === c.name); if(!s.length){ miss.push(c.datasheet + ': no profile ' + c.name); continue; }
    for(const x of s) for(const [k, v] of Object.entries(c.values)) x[k] = v; out.push(c.datasheet + ' · ' + (c.name || 'profiles') + ': ' + JSON.stringify(c.values)); mark(C, c.datasheet, 'stats[' + (c.name || '*') + ']', JSON.stringify(c.values), c); }
  else if(c.op === 'keyword'){ R.kw = (R.kw || []).filter(k => !(c.remove || []).includes(k)).concat((c.add || []).filter(k => !(R.kw || []).includes(k))); out.push(c.datasheet + ' · keywords ' + JSON.stringify(c)); mark(C, c.datasheet, 'kw', R.kw.join(', '), c); }
}
console.log(out.length + ' changes\n' + out.map(x => '  ' + x).join('\n') + (miss.length ? '\nnot applied:\n' + miss.map(x => '  ' + x).join('\n') : ''));
// the DATASHEETS rows of data.js too (a row a list holds keeps its lists' facts over the catalogue's: verify/tables.js): each change on
// the row's own line in data.js (an ability, weapon or stats line is one object literal on one line; the Rules line and keywords one line)
const { lit } = require('./waha-words').writer;
const DATA = path.join(ROOT, 'data.js'); let src = fs.readFileSync(DATA, 'utf8'); const rowOut = [];
const DD = require('./lib').loadData(DATA);
const rowAt = key => { const a = src.indexOf("\n'" + key + "':{\n"); if(a < 0) return null; const b = src.indexOf('\n},\n', a); return [a, b]; };
const objLine = (blk, re) => { const L = blk.split('\n'); const i = L.findIndex(l => re.test(l)); return i; };
for(const c of all){
  const at = rowAt(c.datasheet); if(!at){ continue; }
  let blk = src.slice(at[0], at[1]); const L = blk.split('\n'), esc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "\\\\'");
  const abLine = name => L.findIndex(l => new RegExp("^\\s*\\{ name:'" + esc(name) + "'[,}]").test(l));
  const parse = l => { const m = /^(\s*)(\{.*\})(,?)$/.exec(l); return m ? { ind:m[1], o:Function('return ' + m[2])(), comma:m[3] } : null; };
  const put = (i, ind, o, comma) => { L[i] = ind + lit(o) + comma; };
  // (a summary column written from the old words goes with them: the AI's to write again from GW's, its fingerprint stale)
  const AI = ['sumAtk', 'sumDef', 'sumSt', 'sumFoe', 'sumOv', 'sumAtkOf', 'sumDefOf', 'sumStOf', 'sumFoeOf', 'sumOvOf'];
  if(c.op === 'ability'){ const i = abLine(c.name); if(i < 0) continue; const x = parse(L[i]);
    if(x.o.text === c.text && (c.tag === undefined || x.o.tag === c.tag) && (!c.set || Object.entries(c.set).every(([k, v]) => JSON.stringify(x.o[k]) === JSON.stringify(v)))) continue;
    x.o.text = c.text; if(c.tag !== undefined){ if(c.tag) x.o.tag = c.tag; else delete x.o.tag; } if(c.set) Object.assign(x.o, c.set); put(i, x.ind, x.o, x.comma); rowOut.push(c.datasheet + ' · ' + c.name); }
  else if(c.op === 'replace'){ const i = abLine(c.name); if(i < 0) continue; const x = parse(L[i]);
    const o = Object.assign({ name:c.by.name }, c.by.tag ? { tag:c.by.tag } : {}); for(const k of ['ph', 'turn', 'turns', 'at']) if(x.o[k] !== undefined && false) o[k] = x.o[k]; o.text = c.by.text;
    put(i, x.ind, o, x.comma); rowOut.push(c.datasheet + ' · ' + c.name + ' → ' + c.by.name); }
  else if(c.op === 'remove'){ const i = abLine(c.name); if(i < 0) continue; L.splice(i, 1); const j = i - 1; if(L[j] && !/,$/.test(L[j]) === false && /^\s*\]/.test(L[i])) L[j] = L[j].replace(/,$/, ''); rowOut.push(c.datasheet + ' · ' + c.name + ' removed'); }
  else if(c.op === 'rule'){ const i = L.findIndex(l => /^  rules:\[/.test(l)); if(i < 0) continue; const m = /^(  rules:)(\[.*\])(,?)$/.exec(L[i]); let r = Function('return ' + m[2])();
    if(c.remove){ if(!r.includes(c.rule)) continue; r = r.filter(x => x !== c.rule); L[i] = m[1] + lit(r) + m[3]; rowOut.push(c.datasheet + ' · Rules line − ' + c.rule); continue; }
    if(r.includes(c.rule)) continue; r.push(c.rule); L[i] = m[1] + lit(r) + m[3]; rowOut.push(c.datasheet + ' · Rules line + ' + c.rule); }
  else if(c.op === 'weapon'){ for(let i = 0; i < L.length; i++){ const x = /^\s*\{ (?:group:'[^']*', )?name:'/.test(L[i]) && parse(L[i]); if(!x || !(x.o.name === c.name || (x.o.group && x.o.group + ' - ' + x.o.name === c.name))) continue;
      Object.assign(x.o, c.values || {}); if(c.kw) x.o.kw = c.kw.slice(); put(i, x.ind, x.o, x.comma); rowOut.push(c.datasheet + ' · weapon ' + c.name); } }
  else if(c.op === 'stat'){ for(let i = 0; i < L.length; i++){ const x = /^\s*\{ name:'.*\bM:'/.test(L[i]) && parse(L[i]); if(!x || (c.name && x.o.name !== c.name)) continue; Object.assign(x.o, c.values); put(i, x.ind, x.o, x.comma); rowOut.push(c.datasheet + ' · stats ' + x.o.name); } }
  else if(c.op === 'keyword'){ const i = L.findIndex(l => /^  kw:\[/.test(l)); if(i < 0) continue; const m = /^(  kw:)(\[.*\])(,?)$/.exec(L[i]); let k = Function('return ' + m[2])(); k = k.filter(x => !(c.remove || []).includes(x)).concat((c.add || []).filter(x => !k.includes(x))); L[i] = m[1] + lit(k) + m[3]; rowOut.push(c.datasheet + ' · keywords'); }
  blk = L.join('\n'); src = src.slice(0, at[0]) + blk + src.slice(at[1]);
}
// a list's unit whose own entry holds its Rules line (an attached unit: its parts' rules together, partialRules naming the part only some
// models are): a rule a part's datasheet gains goes on that line, named as that part's (partialRules)
{ const A0 = src.indexOf('\nconst ARMIES = ['), A1 = src.indexOf('\n];\n', A0);
  let arm = src.slice(A0, A1);
  for(const c of all.filter(c => c.op === 'rule' && !c.remove)){
    const re = new RegExp("\\n      id:'[^']*', ds:(?:'" + c.datasheet.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + "'|\\[[^\\]]*'" + c.datasheet.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + "'[^\\]]*\\])", 'g');
    let m; const at = []; while((m = re.exec(arm))) at.push(m.index);
    for(const i of at.reverse()){
      const j = arm.indexOf('\n    }', i), blk = arm.slice(i, j); const L = blk.split('\n');
      const ri = L.findIndex(l => /^      rules:\[/.test(l)); if(ri < 0) continue;
      const mm = /^(      rules:)(\[.*\])(,?)$/.exec(L[ri]), r = Function('return ' + mm[2])(); if(r.includes(c.rule)) continue;
      r.push(c.rule); L[ri] = mm[1] + lit(r) + mm[3];
      const ds = Function('return ' + /ds:(\[[^\]]*\]|'[^']*')/.exec(L[1])[1])();
      if(Array.isArray(ds) && ds.length > 1){ const S0 = (DD.datasheets || {})[c.datasheet], nm = S0 ? S0.name : c.datasheet;
        const pi = L.findIndex(l => /^      partialRules:\{/.test(l));
        if(pi >= 0){ const pm = /^(      partialRules:)(\{.*\})(,?)$/.exec(L[pi]), o = Function('return ' + pm[2])(); o[c.rule] = nm; L[pi] = pm[1] + lit(o) + pm[3]; }
        else L.splice(ri + 1, 0, '      partialRules:' + lit({ [c.rule]:nm }) + (/,$/.test(L[ri]) ? ',' : '')); }
      arm = arm.slice(0, i) + L.join('\n') + arm.slice(j); rowOut.push('list unit ' + /id:'([^']*)'/.exec(L[1])[1] + ' · Rules line + ' + c.rule);
    }
  }
  src = src.slice(0, A0) + arm + src.slice(A1); }
if(rowOut.length) console.log('data.js DATASHEETS rows: ' + rowOut.length + ' changes\n' + rowOut.map(x => '  ' + x).join('\n'));
if(write){ fs.writeFileSync(DATA, src); for(const [f, C] of Object.entries(cats)) if(C) fs.writeFileSync(path.join(ROOT, 'verify/sources/catalog', f + '.json'), JSON.stringify(C, null, 1) + '\n');
  // (--no-tables: a catalogued faction's lists are rebuilt first, verify/gw-rebuild-lists.js, which runs verify/tables.js --write after: a
  // row a list holds keeps what its list's entry names, so the entry goes first)
  if(!process.argv.includes('--no-tables')){ const t = spawnSync(process.execPath, [path.join(ROOT, 'verify/tables.js'), '--write'], { cwd:ROOT, encoding:'utf8' }); console.log((t.stdout + t.stderr).trim().split('\n').pop()); } }
