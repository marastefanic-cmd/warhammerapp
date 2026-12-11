#!/usr/bin/env node
/* verify/gw-dec9-words.js [--write] [faction]: the words declarations of GW's 9 Dec 2026 datasheet changes (verify/sources/gw-dec9-datasheets.json,
   op ability and replace): where GW's new words are not yet on the Wahapedia datasheet page, verify/deviations-words.json declares
   { page, ability, app: GW's words, waha: the page's (or '(none)' for an ability the page does not print), reason, evidence, gw: { file,
   quote, lines } }, its quote the longest run of GW's words from the start of the new text that the document prints in those lines (as
   verify/words.js checks it). verify/tables.js --write then keeps GW's words (verify/gw-order.js gwWordsOf), and verify/from-json.js reads
   them for a list's unit. Without --write it prints what it would declare. */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), { loadData } = require('./lib'), D = loadData();
const O = require('./gw-order')(ROOT), write = process.argv.includes('--write'), only = process.argv.slice(2).find(a => !a.startsWith('--'));
const SRC = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/gw-dec9-datasheets.json'), 'utf8')).changes.filter(c => !only || c.faction === only);
const DEVF = path.join(ROOT, 'verify/deviations-words.json'), DEVS = JSON.parse(fs.readFileSync(DEVF, 'utf8'));
const GW = path.join(ROOT, 'verify/.cache/gw'), sp = t => String(t).replace(/\*\*/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[▪■]/g, ' ').replace(/\s+/g, ' ');
// the longest run of the text's words, from its start, that lines [a, b] of the document print (whitespace and quotes normalised)
function quoteOf(file, lines, text){
  const all = fs.readFileSync(path.join(GW, file), 'utf8').split('\n'), [a, b] = lines, L = sp(all.slice(a - 1, b).join('\n'));
  const words = sp(text).replace(/^\s+/, '').split(' ');
  let best = '';
  for(let n = 3; n <= words.length; n++){ const q = words.slice(0, n).join(' '); if(L.includes(q)) best = q; else break; }
  return best.split(' ').length >= 4 ? best : null;
}
const out = [], miss = [];
for(const c of SRC){
  if(!['ability', 'replace'].includes(c.op)) continue;
  const S = D.datasheets[c.datasheet]; if(!S){ miss.push(c.datasheet + ': no row'); continue; }
  // (c.model: the ability is on that model's own Wahapedia page, Canis Rex's Sir Hekhtur)
  const page = O.pageFor(S.faction, c.model || S.name); if(!page){ miss.push(c.datasheet + ': no Wahapedia page'); continue; }
  const file = path.basename(page.file || page);
  const name = c.op === 'replace' ? c.by.name : c.name, app = c.op === 'replace' ? c.by.text : c.text;
  let waha = '(none)';
  if(c.op === 'ability'){ const pa = O.pageAbility(page, { name:c.name }); if(!pa || !pa.g){ miss.push(c.datasheet + ' · ' + c.name + ': not on its page'); continue; } waha = pa.g.text; }
  const lines = String(c.gw.lines).split('-').map(Number); if(lines.length === 1) lines.push(lines[0]);
  const gwf = c.gw.file.startsWith('gw-site/') ? '../' + c.gw.file : c.gw.file;
  const q = quoteOf(gwf, lines, (c.op === 'replace' ? c.by.name + (c.by.tag ? ' (' + c.by.tag + '): ' : ': ') : '') + app);
  // (a change GW states as an instruction, not as the new words, "Dark Angels keyword changed to Adeptus Astartes keyword.": gw.instr, its words
  // in those lines, is the quote)
  const q2 = q || (c.gw.instr ? quoteOf(gwf, lines, c.gw.instr) : null);
  if(!q2){ miss.push(c.datasheet + ' · ' + name + ': no run of its words in ' + c.gw.file + ' lines ' + c.gw.lines); continue; }
  const d = { page:file, ability:name, app, waha, reason:'GW’s change of 9 Dec 2026 (' + (/gw-site/.test(c.gw.file) ? 'GW’s rules site errata' : 'the Faction Pack’s Rules Updates') + (c.op === 'replace' ? ': ' + c.name + ' is replaced by ' + c.by.name : '') + '); Wahapedia’s page has not caught up: drop this when it prints GW’s words.',
    evidence:'verify/.cache/gw/' + gwf + ' lines ' + c.gw.lines + ': ' + c.gw.quote, gw:{ file:gwf, quote:q2, lines } };
  const i = DEVS.findIndex(x => x.page === d.page && x.ability === d.ability);
  if(i >= 0) DEVS[i] = d; else DEVS.push(d);
  out.push(file + ' · ' + name);
}
console.log(out.length + ' declarations' + (out.length ? ':\n  ' + out.join('\n  ') : '') + (miss.length ? '\nnot declared:\n  ' + miss.join('\n  ') : ''));
if(write) fs.writeFileSync(DEVF, JSON.stringify(DEVS, null, 1) + '\n');
