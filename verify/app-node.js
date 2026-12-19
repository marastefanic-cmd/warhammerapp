// The app's own code (app.html: the functions named, and what they call), run in node with data.js, so a gate step can check what a
// screen draws (a unit's lines, its "When targeted" lines, the Overview) without a browser.
//   const app = require('./app-node')(['unitMods', 'defenceItems']); app.app.inArmy(army, () => app.app.unitMods(u, 'ranged'))
// Only top-level declarations are taken from app.html (the ones the names given need, found by name); nothing touches a page.
//   opts.page: the page's globals a screen reads at load stubbed (screenPregame), and the other names of a "let a = …, b = …" line
//   opts.agree 'all': every box counted, as if data.js AGREE confirmed it (a check of what the two-reader rule changes on the screens)
const fs = require('fs'), path = require('path');
const { ROOT, loadData } = require('./lib');

module.exports = function load(names, opts){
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
    if(m[2] && opts && opts.page) for(const x of lines[i].matchAll(/,\s*([\w$]+)\s*=(?!=)/g)) if(!decl.has(x[1])) decl.set(x[1], d);
  }
  // what the names use, followed name by name (the page's state is given here instead)
  const given = new Set(['D', 'cur', 'sess', 'store', 'session', 'BUILD', '$', '$$', 'WH_EFFECTS']);
  const want = ['army', 'unitLabel', 'modelCount', 'matches', 'inArmy', 'allStratagems', 'canTarget', 'dmSources'].concat(names || []);
  const need = new Set(), todo = want.slice();
  while(todo.length){
    const n = todo.pop();
    if(need.has(n) || given.has(n) || !decl.has(n)) continue;
    need.add(n);
    // the code's own names (not words in its comments or strings, not properties: x.back, { back:true })
    const code = decl.get(n).src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''")
      .replace(/(?<!\.)\.\s*[A-Za-z_$][\w$]*/g, ' ').replace(/[A-Za-z_$][\w$]*:(?!:)/g, ' ');
    for(const id of new Set(code.match(/[A-Za-z_$][\w$]*/g))) if(decl.has(id) && !need.has(id) && !given.has(id)) todo.push(id);
  }
  const missing = want.filter(n => !decl.has(n));
  if(missing.length) throw new Error('verify/app-node.js: not in app.html: ' + missing.join(', '));
  const src = [...new Set([...need].map(n => decl.get(n)))].sort((a, b) => a.at - b.at).map(d => d.src).join('\n');
  const D0 = loadData(opts && opts.data), WH_EFFECTS = require(path.join(ROOT, 'effects.js'));
  const allOk = () => ({ boxes:Object.fromEntries(Object.entries(D0.boxes || {}).map(([k, o]) => [k, Object.fromEntries(['b', 'd', 'st'].filter(f => o[f]).map(f => [f, o[f].map(() => 'A')]))])) });
  const D = opts && opts.agree === 'all' ? Object.assign({}, D0, { agree:allOk() }) : opts && opts.agree === 'none' ? Object.assign({}, D0, { agree:{ boxes:{} } }) : D0;
  const mem = new Map(), store = { get:(k, d) => mem.has(k) ? mem.get(k) : d, set:(k, v) => mem.set(k, v) };
  const page = opts && opts.page ? 'const matchMedia = () => ({ matches:false, addEventListener(){} }), navigator = {}, location = { hostname:"", search:"", hash:"", pathname:"/" }, ' +
    'document = { addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }, documentElement:{ dataset:{}, style:{} } }, addEventListener = () => {}, innerWidth = 390, innerHeight = 844, localStorage = { getItem(){ return null; }, setItem(){}, removeItem(){} }, sessionStorage = localStorage;\n' : '';
  const env = new Function('D', 'WH_EFFECTS', 'store', 'window', page + 'let cur = { s:"army", army:null }, sess = {};\n' + src + '\n' +
    'return { set:a => { cur.army = a; }, cur:() => cur, ' + want.join(', ') + ' };');
  const app = env(D, WH_EFFECTS, store, { WH_DATA:D, WH_EFFECTS, WH_BUILDER:require(path.join(ROOT, 'builder.js')) });
  return { D, WH_EFFECTS, app, names:[...need] };
};
