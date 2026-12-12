// The Damage tab's own code (app.html: dmCalc and what it calls), run in node with data.js and calc.js, so the gate's
// calc step can check what the screen builds for real matchups without a browser.
//   const dm = require('./damage-node')(); dm.calc({ army, ph, atk, typed, left, on, off, pick, man, val, fx, ... }): your unit's attack
//   at the target set by hand (typed: { n, T, Sv, W, InSv, fnp, cover, dm1 })
//   dm.plan({ army, atk, typed, left, …, turn:{ me:dmModeTurn('both') } or the earlier steps { shoot, charge, fight }, ch:{ 'me:fight':{ on, … } }, facts }) → the turn
// Only top-level declarations are taken from app.html (the ones dmCalc needs, found by name); nothing touches a page.
const fs = require('fs'), path = require('path');
const { ROOT, loadData } = require('./lib');

// opts.agree 'all': every box counted, as if both readers confirmed it (data.js AGREE taken as "A" for each box with an effect): the
// hand-worked cases of the engine and of the screen's wiring of each box (verify/calc-test.js); without it, the boxes as the app counts
// them (the two-reader rule, effects.js agreed)
module.exports = function load(extra, opts){
  const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
  const lines = script.split('\n');
  // top-level declarations: name → source
  const START = /^(?:async )?function ([\w$]+)\(|^(?:const|let) ([\w$]+)\s*=/;
  const ENDS = /^(?:(?:async )?function |const |let |var |\/\/|\/\*|[\w$.]+\s*\(|if\s*\(|for\s*\(|try\b)/;
  const decl = new Map();
  for(let i = 0; i < lines.length; i++){
    const m = START.exec(lines[i]);
    if(!m) continue;
    let j = i + 1;
    while(j < lines.length && !ENDS.test(lines[j])) j++;
    const d = { at:i, src:lines.slice(i, j).join('\n') };
    decl.set(m[1] || m[2], d);
    // (opts.page: the other names of one "let a = null, b = null, …" line, the same declaration: a screen reads them)
    if(m[2] && opts && opts.page) for(const x of lines[i].matchAll(/,\s*([\w$]+)\s*=(?!=)/g)) if(!decl.has(x[1])) decl.set(x[1], d);
  }
  // what the Damage helpers use, followed name by name (the page's state is given here instead)
  const given = new Set(['D', 'cur', 'sess', 'store', 'session', 'BUILD', '$', '$$', 'WH_CALC', 'WH_EFFECTS']);
  const need = new Set(), todo = ['dmCalc', 'dmShown', 'dmUnits', 'dmState', 'dmSides', 'dmTypedVals', 'unitLabel', 'modelCount', 'DM_ONE_OF', 'dmPair', 'dmPlan', 'dmIn', 'dmBeatAns', 'dmFx', 'dmLevers', 'dmNums', 'dmZero', 'dmDelta', 'dmSetUnit', 'dmCleanTicks', 'dmResetPair', 'dmCharged', 'dmSetCharge', 'dmMe', 'dmModeTurn', 'dmModeOf', 'dmModeOld', 'dmStart', 'dmTotalAns', 'dmAnsOf', 'dmWorth', 'dmSources', 'dmBoxRules', 'DM_GROUPS', 'dmGroupOf', 'matches', 'inArmy', 'allStratagems', 'canTarget'].concat(extra || []);
  while(todo.length){
    const n = todo.pop();
    if(need.has(n) || given.has(n) || !decl.has(n)) continue;
    need.add(n);
    // the code's own names (not words in its comments or strings, not properties: x.back, { back:true })
    const code = decl.get(n).src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''")
      .replace(/(?<!\.)\.\s*[A-Za-z_$][\w$]*/g, ' ').replace(/[A-Za-z_$][\w$]*:(?!:)/g, ' ');
    for(const id of new Set(code.match(/[A-Za-z_$][\w$]*/g))) if(decl.has(id) && !need.has(id) && !given.has(id)) todo.push(id);
  }
  const src = [...new Set([...need].map(n => decl.get(n)))].sort((a, b) => a.at - b.at).map(d => d.src).join('\n');
  // (opts.data: another data.js to run on, a test-only fixture: verify/calc-test.js's screen cases on the owner's lists as they were before
  // their removal, verify/sources/fixtures/lists-2026-12-11.data.js)
  const D0 = loadData(opts && opts.data), WH_CALC = require(path.join(ROOT, 'calc.js')), WH_EFFECTS = require(path.join(ROOT, 'effects.js'));
  const allOk = () => ({ boxes:Object.fromEntries(Object.entries(D0.boxes || {}).map(([k, o]) => [k, Object.fromEntries(['b', 'd', 'st'].filter(f => o[f]).map(f => [f, o[f].map(() => 'A')]))])) });
  const D = opts && opts.agree === 'all' ? Object.assign({}, D0, { agree:allOk() }) : D0;
  const mem = new Map(), store = { get:k => mem.get(k), set:(k, v) => mem.set(k, v) };
  // (opts.page: a screen drawn as a string, screenPregame: the page's globals it reads at load, none of them used to draw it)
  const page = opts && opts.page ? 'const matchMedia = () => ({ matches:false, addEventListener(){} }), navigator = {}, location = { hostname:"", search:"", hash:"", pathname:"/" }, ' +
    'document = { addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }, documentElement:{ dataset:{}, style:{} } }, addEventListener = () => {}, localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} }, sessionStorage = localStorage;\n' : '';
  const env = new Function('D', 'WH_CALC', 'WH_EFFECTS', 'store', 'window', page + 'let cur = { s:"damage", army:null }, sess = {};\n' + src + '\n' +
    'return { set:(a, st) => { cur.army = a; sess.dmg = { [a]:st }; }, dmState, dmSides, dmTypedVals, dmCalc, dmShown, dmUnits, army, unitLabel, modelCount, dmPair, dmPlan, dmIn, dmBeatAns, dmFx, dmLevers, dmNums, dmZero, dmDelta, dmSetUnit, dmCleanTicks, dmResetPair, dmCharged, dmSetCharge, dmMe, dmModeTurn, dmModeOf, dmModeOld, dmStart, dmTotalAns, dmAnsOf, dmWorth, dmSources, dmBoxRules, DM_GROUPS, dmGroupOf, matches, inArmy, allStratagems, canTarget' + (extra || []).map(n => ', ' + n).join('') + ' };');
  const app = env(D, WH_CALC, WH_EFFECTS, store, { WH_DATA:D, WH_EFFECTS, WH_BUILDER:require(path.join(ROOT, 'builder.js')) });
  // one attack as the screen builds it: s = { army, ph, atk, typed, left, on, off, pick, man, val, fx }: the unit as the screen picks it
  // (dmSides), at the target set by hand; left: the models left of each models line
  const calc = s => {
    app.set(s.army, Object.assign({ dir:'me', ph:'shooting', off:{}, pick:{}, on:{}, man:{}, val:{}, fold:{}, typed:{} }, s));
    const st = app.dmState(), { A, au, tg, kind } = app.dmSides(st);
    return au ? app.dmCalc(st, A, au, tg, kind) : null;
  };
  // the whole turn as the screen plans it (its steps, each step's calculation): s as for calc, with turn, step, ch, facts, left (by unit)
  const plan = s => {
    app.set(s.army, Object.assign({ dir:'me', fold:{}, typed:{}, left:{}, turn:{}, step:{}, ch:{}, facts:{} }, s));
    return app.dmPlan(app.dmState());
  };
  return { D, WH_CALC, WH_EFFECTS, app, calc, plan, names:[...need] };
};
