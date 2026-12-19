// The gate. Runs every check, then writes verify/report.json; build.js refuses to build unless
// that report is clean and was made from exactly the current app.html and data.js.
//
//   node verify/run.js            run everything (fetch sources first: sh verify/fetch.sh)
//   node verify/run.js --accept   also accept the current screen snapshots (after reading the diff)
//
// Steps (each must pass):
//   data        check.js: the data is complete and consistent
//   tables      verify/tables.js: data.js is in table form (every unit entry a reference to its datasheet, as --write writes it),
//               every column has a source (verify/columns.json); datasheet facts two lists have differently: verify/out/tables.md
//   fingerprints  verify/tables.js --fingerprints: every AI-written column (gist, def) matches the text it was written from, and
//               every reading (mods, aura, guard, a rule's or ability's reading columns) the text it was read from (readOf)
//   readings    verify/readings.js: every ability whose text states a conditional bonus ("if this unit is riled up, … [X]") has a
//               reading on its unit; today's gaps are listed for the owner (verify/readings-gaps.json), a new one fails
//   evidence    verify/evidence.js: every box of data.js BOXES (what places a unit's lines) is made by script from GW's words (effects.js),
//               stands on them (G1-G7, G9); every stratagem's TARGET is read by fixed rules and a unit is shown exactly the stratagems
//               its keywords meet
//   lines       verify/lines.js: the lines the app writes itself on a unit or stratagem screen stand on GW's words by fixed rules:
//               columns a rule derives (Damaged ranges, the once-per-battle chip), stored = derived; a footnote's effects are its
//               unit's boxes
//   defence     verify/defence.js: the "When targeted" lines are a unit's defence boxes (data.js BOXES d, dnc), made by script from GW's
//               words (effects.js DF, DCOND, DNC), standing on them (D1-D8) and said in their labels (DL); none left out
//   agree       verify/agree.js: the two-reader rule (the owner's decision, 3 Nov 2026): a box (BOXES b, d, st) counts only where reader2
//               (verify/reader2/, an independent second reading that never imports the app's reading code) agrees with it, or a reviewed
//               verdict with GW's quote (verify/sources/agree-verdicts.json) shows the app right; data.js AGREE is the table this computes,
//               every verdict's quote is GW's and its pair current; any other box is shown as GW's words, "see the rule"
//   invariants  verify/invariants.js: mechanical rules (phases, eligibility, cited numbers, counts)
//   derive      verify/derive.js: phases, turn, needs and tags derived from the rules text by fixed rules; every label
//               that agrees with data.js today must keep agreeing (verify/derive-agreed.json); differences are listed, not failed
//   choice      verify/choice.js: every weapon with several profiles is "pick one" or "all fire" as New Recruit's exports and Wahapedia mark it
//   marks       verify/marks.js: every "+" mark names a rule the unit has whose GW words name what it marks, on a value that is not its
//               DATASHEETS row's own; no changed value is unmarked (it stands where the retired bsdata step held the marks to BSData's modifiers)
//   dispositions  verify/dispositions.js: each detachment's Force Dispositions are the ones GW prints in its heading (Wahapedia's faction page)
//   gw-site     verify/gw-site.js: the pages of GW's rules site saved by hand (verify/sources/gw-site.json) are there, unchanged (sha256), and read
//   points      verify/points.js: every list unit's points (each part, each copy), less its enhancement, are GW's costs (GW's rules site for a
//               faction on it, else its Wahapedia datasheet page) for that copy and unit size, with GW's "per <item>" wargear costs; a list's
//               export's points kept beside (gwPoints) and its limit (illegal); Wahapedia behind GW's site declared (deviations-gw-site.json)
//   bases       verify/bases.js: every model's base is GW's, as GW's base size guide (Event Companion) prints it; a row the
//               guide has under another name, or not at all, declared in verify/deviations-bases.json
//   catalog     verify/catalog.js: every faction catalogue (verify/sources/catalog: every current datasheet and detachment of a faction)
//               is complete against Wahapedia's faction page (Legends left out), in DATASHEETS, its models, wargear and points GW's
//               (the datasheet page's UNIT COMPOSITION, WARGEAR OPTIONS and unit costs), its words on GW's datasheets, and agrees with
//               every list's units
//   nr          verify/nr.js: everything the owner's New Recruit PDFs print is in the app, identically
//   texts       verify/texts.js: every rules text equals GW's official documents (or Wahapedia)
//   numbers     verify/numbers.js: every profile number shown (stats per model type, weapon Range A BS WS S AP D, the number in a weapon
//               keyword) is the Wahapedia datasheet's, GW's documents on top; each difference declared in verify/deviations-numbers.json
//   keywords    verify/keywords.js: every unit's keywords are its GW datasheets' (KEYWORDS, FACTION KEYWORDS, the name keyword), and the
//               list's own only by a named rule, model or detachment; each difference declared in verify/deviations-keywords.json
//   words       verify/words.js: every datasheet ability text a unit screen shows is its GW datasheet page's (Wahapedia), word for word
//               after markup normalisation, a Leader line's units as a list, the name in GW's spelling; each difference declared in
//               verify/deviations-words.json (GW's own document's words over the page's quoted from verify/.cache/gw)
//   calc        verify/calc2-test.js: the damage calculator's engine (calc2.js, every value set by hand) gives the exact odds worked out by
//               hand from the Core Rules, and whole distributions a separate dice simulation gives
//   import      verify/import-test.js: the list import (import.js) turns each New Recruit JSON export into exactly its list in data.js
//   reimport    verify/reimport.js: each list with a New Recruit JSON export, imported again alone (verify/from-json.js --write from its
//               export and hand file), gives data.js (and the deviation files it writes) byte for byte
//   derived     verify/derived-proof.js: every "derived" column of verify/columns.json is held by a script it names: one the gate runs,
//               whose code reads its key, and whose step fails when one value of the column in data.js is changed (in a copy)
//   screens     verify/render.js: every screen and popup renders; screen-level checks; no sideways scroll
//   small phone the same at 320px wide
//   snapshots   the text of every screen equals the accepted snapshot (verify/snapshots/)
//   helpers     verify/helpers.js: every judgement the app adds is signed off (verify/approvals.json)
// Not part of the gate: verify/currency.js checks that the sources are still the newest (run by hand).
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { ROOT, sha, writeJSON } = require('./lib');

const accept = process.argv.includes('--accept');
// one run at a time in this folder: two would overwrite each other's verify/out (use a separate worktree instead)
const LOCK = path.join(ROOT, 'verify/out/.run.lock');
fs.mkdirSync(path.dirname(LOCK), { recursive:true });
try { fs.writeFileSync(LOCK, String(process.pid), { flag:'wx' }); }
catch(e){
  const pid = +fs.readFileSync(LOCK, 'utf8');
  let alive = false; try { process.kill(pid, 0); alive = true; } catch(_){}
  if(alive){ console.error('another verify/run.js (pid ' + pid + ') is running in ' + ROOT + '; wait for it, or run in a separate git worktree'); process.exit(2); }
  fs.writeFileSync(LOCK, String(process.pid));   // left over from a run that was killed
}
process.on('exit', () => { try { if(fs.readFileSync(LOCK, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK); } catch(e){} });
const node = (args, env) => spawnSync(process.execPath, args, { cwd:ROOT, encoding:'utf8', env:Object.assign({}, process.env, env || {}, { VERIFY_LISTS:'' }) });
const steps = {};
const step = (name, args, env) => {
  const file = args[0];
  if(!fs.existsSync(path.join(ROOT, file))){ steps[name] = { ok:false, out:'missing ' + file }; return; }
  const t0 = Date.now(), r = node(args, Object.assign({ VERIFY_PASSED:JSON.stringify(Object.fromEntries(Object.entries(steps).filter(([, v]) => v.ok).map(([k, v]) => [k, v.ms]))) }, env || {}));
  const out = (r.stdout + r.stderr).trim();
  steps[name] = { ok:r.status === 0, out:out.split('\n').slice(0, 40).join('\n'), ms:Date.now() - t0 };
  console.log((r.status === 0 ? 'PASS ' : 'FAIL ') + name + '  ' + out.split('\n')[0]);
};

// the verified files: the app, its data, the calculator's engine, the effects catalogue, the chat, the builder and the list import
const hash = sha(['app.html', 'data.js', 'calc2.js', 'effects.js', 'ask.js', 'builder.js', 'import.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join(''));
step('data', ['check.js']);
step('tables', ['verify/tables.js']);
step('fingerprints', ['verify/tables.js', '--fingerprints']);
step('readings', ['verify/readings.js']);   // abilities with a conditional bonus have a reading
step('evidence', ['verify/evidence.js']);   // the boxes of a unit's lines: by script from GW's words; stratagems by TARGET
step('lines', ['verify/lines.js']);   // the app's own lines on a unit or stratagem screen: from GW's words by fixed rules (L0-L8)
step('defence', ['verify/defence.js']);   // the "When targeted" lines: defence boxes from GW's words by fixed rules (D1-D8, DL)
step('agree', ['verify/agree.js']);   // the two-reader rule: a box counts only where reader2 agrees or a reviewed verdict shows the app right
step('invariants', ['verify/invariants.js']);
step('derive', ['verify/derive.js']);
step('choice', ['verify/choice.js']);
step('marks', ['verify/marks.js']);   // every "+" mark: a rule the unit has, whose GW words name what it marks
step('dispositions', ['verify/dispositions.js']);   // each detachment's Force Dispositions against its heading on Wahapedia's faction page
step('gw-site', ['verify/gw-site.js']);   // GW's rules site pages, saved by hand: there and unchanged
step('points', ['verify/points.js']);   // every list unit's points against GW's costs on its datasheet page
step('bases', ['verify/bases.js']);   // every base size against GW's base size guide
step('catalog', ['verify/catalog.js']);   // every faction catalogue (verify/sources/catalog) against GW's datasheets (Wahapedia) and the lists
step('nr', ['verify/nr.js']);
step('texts', ['verify/texts.js']);
step('numbers', ['verify/numbers.js']);   // every profile number against GW's datasheet (Wahapedia), GW's documents on top
step('keywords', ['verify/keywords.js']);   // every unit's keywords are GW's datasheets', and the list's own by its rules
step('words', ['verify/words.js']);   // every datasheet ability's words are its GW datasheet page's, and GW's documents' where declared
step('calc', ['verify/calc2-test.js']);   // the damage calculator's engine against hand-worked cases and a dice simulation
step('import', ['verify/import-test.js']);   // the list import against every New Recruit JSON export
step('reimport', ['verify/reimport.js']);   // every export, re-imported alone, gives data.js byte for byte
step('derived', ['verify/derived-proof.js']);   // every derived column: a change of one value fails the step of the script it names
// the screens need the built page: build it without the gate, check it, and the real build follows
const b = node(['build.js'], { VERIFY_BUILDING:'1' });
if(b.status !== 0){ console.log(b.stdout + b.stderr); process.exit(1); }
const NODE_PATH = process.env.NODE_PATH || spawnSync('npm', ['root', '-g'], { encoding:'utf8' }).stdout.trim();
step('screens', ['verify/render.js'], { NODE_PATH });
step('small phone', ['verify/render.js'], { NODE_PATH, VERIFY_WIDTH:'320' });   // the same checks at 320px, where layouts break first
step('build-parity', ['verify/build-parity.js'], { NODE_PATH });   // an imported list is the list the app would have built in (P1-P3, formats, refusals)

// snapshots: any change to any screen is shown, and must be accepted on purpose
const snapDir = path.join(ROOT, 'verify/snapshots'), outDir = path.join(ROOT, 'verify/out/snapshots');
const changed = [];
if(fs.existsSync(outDir)) for(const f of fs.readdirSync(outDir)){
  const now = fs.readFileSync(path.join(outDir, f), 'utf8'), old = fs.existsSync(path.join(snapDir, f)) ? fs.readFileSync(path.join(snapDir, f), 'utf8') : '';
  if(now !== old){
    if(accept){ fs.mkdirSync(snapDir, { recursive:true }); fs.writeFileSync(path.join(snapDir, f), now); }
    else changed.push(f);
  }
}
steps.snapshots = { ok:!changed.length, out:changed.length ? 'changed: ' + changed.join(', ') + ' (git diff --no-index verify/snapshots verify/out/snapshots; then --accept)' : 'unchanged' };
console.log((changed.length ? 'FAIL ' : 'PASS ') + 'snapshots  ' + steps.snapshots.out);
step('helpers', ['verify/helpers.js']);

const ok = Object.values(steps).every(s => s.ok);
writeJSON(path.join(ROOT, 'verify/report.json'), { hash, at:new Date().toISOString(), ok, steps:Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, { ok:v.ok, summary:v.out.split('\n')[0] }])) });
writeVerified(ok);

// verified.js: what the app shows under "Checked <date>" (the sources and what was compared)
function writeVerified(ok){
  const { readJSON, loadData, columnSources } = require('./lib');
  const D = loadData(), out = n => readJSON(path.join(ROOT, 'verify/out', n + '.json'), {});
  const total = c => typeof c === 'number' ? c : Object.values(c || {}).reduce((t, v) => t + total(v), 0);
  const help = readJSON(path.join(ROOT, 'verify/out/helpers.json.summary'), {});
  const render = out('render');
  const screens = Object.values(render.checked || {}).reduce((t, c) => t + (c.screens || 0), 0);   // per layout
  const checks = [
    { label:'Your New Recruit lists:', detail:'every unit, model count, wargear, enhancement, stat line, weapon profile and ability matches the PDF (' + total(out('nr').checked) + ' facts).' },
    { label:'Games Workshop’s datasheets,', detail:'as Wahapedia transcribes them: every stat and weapon number (' + total(out('numbers').counts) + ' numbers), every keyword and every ability text.' },
    { label:'Granted values:', detail:'every keyword or value marked + is one New Recruit shows otherwise than GW’s datasheet, named as a rule your unit has whose GW wording names it (' + ((out('marks').checked || {}).marks || 0) + ' values).' },
    { label:'Games Workshop’s rules text:', detail:'every rule, enhancement and stratagem is the wording of GW’s newest official document, or Wahapedia where GW has none (' + total(out('texts').checked) + ' texts).' },
    { label:'Rules logic:', detail:'each stratagem is offered in the phases its WHEN names and to the units its TARGET names; every number in a footnote is in the rule it cites.' },
    { label:'The app’s own notes:', detail:(help.approved || 0) + ' footnotes, phase tags and summaries, each read against its rule and signed off; a changed rule voids its sign-off.' },
    { label:'Every screen:', detail:screens + ' screens and popups render on a 390 and a 320px-wide phone; they list every ability, open every link and find every name in search.' }
  ];
  const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/factions.json'), 'utf8'));
  const noPack = Object.keys(D.factions).filter(k => !(FJ[k] && FJ[k].pack)).map(k => D.factions[k].name);
  const packs = new Set(Object.keys(D.factions).map(k => FJ[k] && FJ[k].pack && FJ[k].pack.file).filter(Boolean));
  const gw = fs.existsSync(path.join(ROOT, 'verify/.cache/gw')) ? fs.readdirSync(path.join(ROOT, 'verify/.cache/gw')).filter(f => f.endsWith('.pdf') && (!/faction_pack/.test(f) || packs.has(f))).map(f => f.replace(/^eng_(\d\d-\d\d_)?|-[a-z0-9]{10}-[a-z0-9]{10}\.pdf$/g, '').replace(/_/g, ' ')) : [];
  const sources = [
    { label:'New Recruit:', detail:D.armies.map(a => a.name).join(', ') + ' (your exports and PDFs).' },
    { label:'Games Workshop:', detail:gw.join('; ') + '.' },
    { label:'Wahapedia:', detail:'faction pages for ' + Object.values(D.factions).map(f => f.name).join(', ') + ' and the errata and FAQs they list' +
      (noPack.length ? ' (the only source for ' + noPack.join(', ') + ': no GW Faction Pack yet)' : '') + '.' }
  ];
  // (steps: each step of this run and whether it passed, in order: the How screen's release gate counts them)
  const v = { ok, build:hash.slice(0, 10), data:D.version, date:new Date().toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' }), checks, sources, tables:columnSources(),
    steps:Object.entries(steps).map(([name, x]) => ({ name, ok:x.ok })) };
  fs.writeFileSync(path.join(ROOT, 'verified.js'), '// written by verify/run.js: the last verification of this app.html + data.js\nwindow.WH_VERIFIED = ' + JSON.stringify(v, null, 1) + ';\n');
}
console.log(ok ? '\nVERIFIED: every check passes for this app.html + data.js' : '\nNOT VERIFIED: build.js will refuse to build');
process.exit(ok ? 0 : 1);
