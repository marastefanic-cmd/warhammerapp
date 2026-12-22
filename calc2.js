/* calc2.js: a standalone Warhammer 40,000 (11th edition) attack calculator. No units, no lists, no rules data:
   every number and every ability is set by hand. Pure, no dependencies; works in a page, a Web Worker and Node.

   It computes EXACT probability distributions (no dice simulation) by following the attack sequence
   (Core Rules 05) as a Markov chain over the target unit's state:

     the unit's state     each allocation group's remaining wounds. Damage always goes to the model that has lost
                          wounds if there is one (05.04 Select Model), so a group of n models with W wounds holds at most
                          one wounded model and its remaining wounds (0..n*W) say exactly how many models are left and
                          how hurt the front one is. Models destroyed and wounds lost both follow from that state.
     per weapon (a pool)  attack dice (02.02.03, [BLAST] 24.05) → hit rolls (05.01; [TORRENT] 24.37, [SUSTAINED HITS] 24.36,
                          [LETHAL HITS] 24.23; a critical hit on an unmodified X+ when a rule says so, 05.01.01) → wound
                          rolls against the unit's T at that moment (05.02, 05.02.01, 19.02; [ANTI] 24.03, a critical wound
                          on an unmodified X+, [TWIN-LINKED] 24.38, [DEVASTATING WOUNDS] 24.10) → all save rolls made together
                          and resolved from the lowest result to the highest against the current allocation group (05.03,
                          05.04), each failed save's damage to one model, excess lost; Feel No Pain per wound (24.12) →
                          [DEVASTATING WOUNDS] mortal wounds after the normal damage, one model each (24.10, 06.02).
     weapons              one after another in the order given (the attacker's choice, 04.03).

   Modifiers (02.02.01): the hit roll's and the wound roll's total modifier is kept within -1..+1 ("Hit rolls and wound
   rolls can never be modified by more than -1 or +1"); BS/WS improved or worsened by any amount (cover's worsening among
   them), then kept within 2+..6+ ("BS cannot be 1+ (or better) or 7+ (or worse)", WS the same); save rolls: no cap.

   Re-rolls (01.05.02: never more than once per die, before modifiers):
     re-roll 1s / re-roll failed rolls / re-roll every result that is not a critical ('crit': fails and normal
     successes, to fish for critical hits or wounds)  per die, exact.
     re-roll ONE hit roll / ONE wound roll (a unit ability) and the Command Re-roll (15.02: one hit, wound or damage roll;
     the defender's: one save roll) are single dice. Each is a token in the state. A token is spent by a fixed, stated
     policy (see POLICY below) at the roll its plan allows; plan 'auto' tries every plan and keeps the one that is best
     for its owner on average (most models destroyed, then most wounds lost, for the attacker; the fewest for the
     defender). The attacker plans first; the defender answers.

   evaluate(input)  → result (see the end of the file). solve() is the same thing.
   run(model, plan) → one exact run with a fixed plan (used by evaluate and by the tests).
   Rule references are to the 11th edition Core Rules (the app's rules/core-rules.md). */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc2 = factory();
})(typeof self !== 'undefined' ? self : this, function(){
'use strict';

/* ---------- small maths ---------- */
const LF = [0];
const lf = n => { while(LF.length <= n) LF.push(LF[LF.length - 1] + Math.log(LF.length)); return LF[n]; };
const BIN = new Map();
// P(K = k) for K ~ Binomial(n, p)
function binom(n, p){
  const key = n + ':' + p; let a = BIN.get(key); if(a) return a;
  a = new Float64Array(n + 1);
  if(p <= 0) a[0] = 1; else if(p >= 1) a[n] = 1;
  else { const lp = Math.log(p), lq = Math.log1p(-p); for(let k = 0; k <= n; k++) a[k] = Math.exp(lf(n) - lf(k) - lf(n - k) + k * lp + (n - k) * lq); }
  if(BIN.size > 4000) BIN.clear();
  BIN.set(key, a); return a;
}
const EPS = 1e-16;
// the k of Binomial(n, p) with P(k) ≥ EPS (a contiguous range around the mode)
const SIG = new Map();
function sigRange(n, p){
  if(p <= 0) return [0, 0]; if(p >= 1) return [n, n];
  const key = n + ':' + p; let r = SIG.get(key); if(r) return r;
  const b = binom(n, p); let lo = 0, hi = n; while(lo < n && b[lo] < EPS) lo++; while(hi > lo && b[hi] < EPS) hi--;
  r = [lo, hi]; if(SIG.size > 20000) SIG.clear(); SIG.set(key, r); return r;
}
function prune(a){ let lo = 0, hi = a.length - 1; while(hi > 0 && a[hi] < EPS) hi--; const r = a.slice(0, hi + 1); for(let i = 0; i <= hi; i++) if(r[i] < EPS) r[i] = 0; return r; }
function conv(a, b){ const r = new Float64Array(a.length + b.length - 1); for(let i = 0; i < a.length; i++){ if(!a[i]) continue; for(let j = 0; j < b.length; j++) r[i + j] += a[i] * b[j]; } return r; }
const mean = a => { let m = 0; for(let i = 0; i < a.length; i++) m += i * a[i]; return m; };

/* ---------- dice expressions: "3", "D3", "D6+1", "2D6", "D3+3" ---------- */
function parseDice(x){
  const t = String(x == null ? '' : x).trim().toUpperCase().replace(/\s+/g, '').replace(/[−–]/g, '-');
  if(/^\d+$/.test(t)) return { n:0, f:0, k:+t };
  const m = /^(\d*)D(3|6)([+-]\d+)?$/.exec(t);
  if(!m) return null;
  return { n:+(m[1] || 1), f:+m[2], k:+(m[3] || 0) };
}
const diceText = d => !d.n ? String(d.k) : (d.n > 1 ? d.n : '') + 'D' + d.f + (d.k ? (d.k > 0 ? '+' : '') + d.k : '');
// a dice expression → P(value) as an array indexed by value; D3 is a D6 halved rounding up (1-2, 3-4, 5-6)
function diceDist(d, min){
  let a = new Float64Array([1]);
  const face = d.f === 3 ? [0, 1/3, 1/3, 1/3] : [0, 1/6, 1/6, 1/6, 1/6, 1/6, 1/6];
  for(let i = 0; i < d.n; i++) a = conv(a, Float64Array.from(face));
  const out = new Float64Array(Math.max(1, a.length + d.k, (min || 0) + 1));
  for(let v = 0; v < a.length; v++) if(a[v]){ const w = Math.max(min || 0, v + d.k); out[w] += a[v]; }
  return out;
}
function powDist(a, n){ let r = new Float64Array([1]); for(let i = 0; i < n; i++) r = conv(r, a); return r; }

/* ---------- the rules' small tables ---------- */
// 05.02: S twice T or more 2+, greater 3+, equal 4+, less 5+, half or less 6+
const woundNeed = (S, T) => S >= 2 * T ? 2 : S > T ? 3 : S === T ? 4 : 2 * S <= T ? 6 : 5;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// (a number, or a box ticked: true is 1, false 0, as the page passes its toggles, −1 Damage among them; anything else the default)
const int = (v, d) => { if(typeof v === 'boolean') return v ? 1 : 0; const x = parseInt(v, 10); return isNaN(x) ? d : x; };

// one D6 of a hit or wound roll → 'F' fail, 'S' success, 'C' critical (05.01, 05.02):
// unmodified 1 fails; unmodified critThr+ is critical (6, or X+ by a rule, or Y+ with [ANTI-X Y+]: a critical is a hit or
// wound whatever the BS or the roll needed, 05.01.01 FAQ); else the modified roll ≥ need succeeds
function faceOf(x, need, mod, critThr){
  if(x === 1) return 'F';
  if(x >= critThr) return 'C';
  return x + mod >= need ? 'S' : 'F';
}
// per-die probabilities with a re-roll mode ('none' | '1s' | 'all': all failed rolls | 'crit': every roll that is not a
// critical, successes too):
// S, C success / critical; R failed and still re-rollable (by a one-die re-roll); F failed for good. fresh: a die re-rolled
// by a one-die re-roll (S, C, F: it can never be re-rolled again, 01.05.02)
function dieProbs(need, mod, critThr, rr){
  const faces = [], fresh = { S:0, C:0, F:0 };
  for(let x = 1; x <= 6; x++){ const o = faceOf(x, need, mod, critThr); faces.push(o); fresh[o] += 1/6; }
  const p = { S:0, C:0, R:0, F:0, faces, fresh, rr };
  for(let x = 1; x <= 6; x++){
    const o = faces[x - 1];
    const again = o === 'F' ? (rr === 'all' || rr === 'crit' || (rr === '1s' && x === 1)) : (o === 'S' && rr === 'crit');
    if(again){ p.S += fresh.S / 6; p.C += fresh.C / 6; p.F += fresh.F / 6; }
    else if(o === 'F') p.R += 1/6;
    else p[o] += 1/6;
  }
  return p;
}
// n dice (n itself a distribution) with nTok one-die re-rolls that each take a failed die that can still be re-rolled:
// out[used] = Float64Array over s*(N+1)+c (successes, criticals). collapse: criticals counted as successes (no rule
// cares about them)
function rollMany(nDist, p, nTok, collapse){
  const N = nDist.length - 1, W = N + 1, out = [];
  for(let u = 0; u <= nTok; u++) out.push(new Float64Array(W * W));
  const S = collapse ? p.S + p.C : p.S, C = collapse ? 0 : p.C, M = p.R + p.F;
  const fS = collapse ? p.fresh.S + p.fresh.C : p.fresh.S, fC = collapse ? 0 : p.fresh.C, fF = p.fresh.F;
  const rFrac = M > 0 ? p.R / M : 0, fFrac = M > 0 ? p.F / M : 0;
  const lS = Math.log(S), lC = Math.log(C), lM = Math.log(M);
  const term = (k, l) => k === 0 ? 0 : k * l;   // 0 * log 0 = 0
  // the fresh dice of u one-die re-rolls: [ds, dc, prob]
  const freshOf = u => u === 0 ? [[0, 0, 1]] : u === 1 ? [[1, 0, fS], [0, 1, fC], [0, 0, fF]]
    : [[2, 0, fS * fS], [1, 1, 2 * fS * fC], [0, 2, fC * fC], [1, 0, 2 * fS * fF], [0, 1, 2 * fC * fF], [0, 0, fF * fF]];
  const FR = [freshOf(0), freshOf(1), freshOf(2)];
  // only the counts that carry probability (≥ EPS): successes in all t = s+c ~ Binomial(n, S+C), criticals among them
  // c ~ Binomial(t, C/(S+C)); the rest (under 1e-16 each) is dropped, and the run's total says how much
  const SC = S + C, cFrac = SC > 0 ? C / SC : 0;
  for(let n = 0; n <= N; n++){
    const pn = nDist[n]; if(!pn) continue;
    const [tLo, tHi] = sigRange(n, SC);
    for(let t = tLo; t <= tHi; t++){ const [cLo, cHi] = sigRange(t, cFrac); for(let c = cLo; c <= cHi; c++){
      const s = t - c, m = n - s - c;
      if((s && !S) || (c && !C) || (m && !M)) continue;
      const base = pn * Math.exp(lf(n) - lf(s) - lf(c) - lf(m) + term(s, lS) + term(c, lC) + term(m, lM));
      if(base < 1e-300) continue;
      // how many failed dice can still be re-rolled (r ~ Binomial(m, rFrac)): 0, 1, 2+
      let q = [1, 0, 0];
      if(nTok > 0 && m > 0){
        const p0 = Math.pow(fFrac, m), p1 = m * rFrac * Math.pow(fFrac, m - 1);
        q = [p0, p1, Math.max(0, 1 - p0 - p1)];
      }
      for(let r = 0; r <= 2; r++){
        if(!q[r]) continue;
        const u = Math.min(r, nTok);
        for(const [ds, dc, pf] of FR[u]) if(pf) out[u][(s + ds) * W + c + dc] += base * q[r] * pf;
      }
    } }
  }
  return { out, W };
}

/* ---------- input → model ---------- */
// (Twin-linked lets every wound roll be re-rolled: 'all' unless 'crit' was asked for, which re-rolls successes too)
const RR_RANK = { none:0, '1s':1, all:2, crit:3 };
const RR_OK = x => x in RR_RANK ? x : 'none';
// 02.02.01: "Hit rolls and wound rolls can never be modified by more than -1 or +1"
const capMod = v => clamp(v, -1, 1);
// a critical threshold X+ (2..6; anything else 6, the Core Rules' unmodified 6)
const critOf = v => { const x = int(v, 6); return x >= 2 && x <= 6 ? x : 6; };
const rrBest = (...xs) => xs.reduce((b, x) => (RR_RANK[x] || 0) > (RR_RANK[b] || 0) ? x : b, 'none');

function build(input){
  const D = input.defender || {}, A = input.attacker || {};
  const notes = [];
  const groups = (D.groups && D.groups.length ? D.groups : [{}]).slice(0, 6).map((g, i) => {
    const char = !!g.char;
    const sv = int(g.Sv, 7), inv = int(g.InSv, 0), fnp = int(g.fnp, 0), fnpM = int(g.fnpM, 0);
    return {
      i, name:g.name || (char ? 'Character' : 'Group ' + (i + 1)), char,
      n:char ? 1 : clamp(int(g.n, 1), 1, 100), W:clamp(int(g.W, 1), 1, 60), T:clamp(int(g.T, 4), 1, 30),
      Sv:sv >= 2 && sv <= 6 ? sv : 7, InSv:inv >= 2 && inv <= 6 ? inv : 7,
      fnp:fnp >= 2 && fnp <= 6 ? fnp : 7, fnpM:fnpM >= 2 && fnpM <= 6 ? fnpM : 7
    };
  });
  const totalModels = groups.reduce((t, g) => t + g.n, 0), totalW = groups.reduce((t, g) => t + g.n * g.W, 0);
  const hasChar = groups.some(g => g.char), hasNC = groups.some(g => !g.char);
  const saveMod = int(D.saveMod, 0), dMinus = int(D.dMinus, 0) ? 1 : 0;
  const weapons = (input.weapons || []).map((w, k) => {
    const ranged = w.melee ? false : w.ranged !== false;
    const count = clamp(int(w.count, 1), 1, 100);
    const aD = parseDice(w.A) || { n:0, f:0, k:1 };
    const dD = parseDice(w.D) || { n:0, f:0, k:1 };
    const blastX = w.blast === true ? 1 : clamp(int(w.blast, 0), 0, 10);
    const blastAdd = blastX ? Math.floor(totalModels / 5) * blastX : 0;   // per weapon, 24.05
    // each model's A rolled, never less than 1 (02.02.01: "A cannot be less than 1"; D3-1 rolled 1 or 2 is 1)
    let nDist = prune(powDist(diceDist(aD, 1), count));
    if(nDist.length - 1 + (w.blast ? 0 : 0) > 600) throw new Error((w.name || 'Weapon ' + (k + 1)) + ': more than 600 attack dice is beyond this calculator.');
    if(blastAdd){ const s = new Float64Array(nDist.length + blastAdd * count); for(let i = 0; i < nDist.length; i++) s[i + blastAdd * count] = nDist[i]; nDist = s; }
    // cover (13.08: worsen BS by 1, ranged attacks only); Stealth (24.33) gives it; [IGNORES COVER] (24.18, as changed on
    // 9 Dec 2026) takes it away unless the target has Stealth
    const cover = ranged && (!!D.cover || !!D.stealth) && !(w.ignoresCover && !D.stealth);
    const skill = clamp(int(w.skill, 3), 2, 6);
    // BS/WS improved (+) or worsened (-) by the unit's and the weapon's modifiers and by cover, then 2+..6+ (02.02.01: after
    // all modifiers have been applied)
    const skillMod = int(A.skillMod, 0) + int(w.skillMod, 0);
    const bs = clamp(skill - skillMod + (cover ? 1 : 0), 2, 6);
    // the roll modifiers: added up, then the total kept within -1..+1 (02.02.01)
    const hitModRaw = int(A.hitMod, 0) + int(w.hitMod, 0), woundModRaw = int(A.woundMod, 0) + int(w.woundMod, 0);
    const hitMod = capMod(hitModRaw), woundMod = capMod(woundModRaw);
    const rrHit = RR_OK(w.rrHit && w.rrHit !== 'unit' ? w.rrHit : (A.rrHit || 'none'));
    const rrWound = rrBest(RR_OK(w.rrWound && w.rrWound !== 'unit' ? w.rrWound : (A.rrWound || 'none')), w.twin ? 'all' : 'none');
    let AP = int(w.AP, 0); if(AP > 0) AP = -AP;
    const melta = clamp(int(w.melta, 0), 0, 12);
    // D: the damage roll plus [MELTA X] (24.25, the target taken to be within half range when ticked), then the defender's
    // -1 Damage; D never less than 1 (02.02.01)
    const raw = diceDist(dD, 0);
    const dmg = new Float64Array(raw.length + melta + 1);
    for(let v = 0; v < raw.length; v++) if(raw[v]) dmg[Math.max(1, v + melta - dMinus)] += raw[v];
    let dmgTrim = dmg.length; while(dmgTrim > 1 && !dmg[dmgTrim - 1]) dmgTrim--;
    const dmgDist = dmg.slice(0, dmgTrim);
    const susD = w.sustained ? parseDice(w.sustained === true ? '1' : w.sustained) : null;
    const anti = clamp(int(w.anti, 0), 0, 6);
    // critical hits and wounds on an unmodified X+ (a rule that says so; 6 otherwise); [ANTI] Y+ its own: the lower of the two
    const critHit = critOf(w.critHit), critWoundSet = critOf(w.critWound);
    const critWound = Math.min(critWoundSet, anti >= 2 ? anti : 6);
    const prec = !!w.precision && hasChar;
    return {
      k, name:w.name || 'Weapon ' + (k + 1), ranged, count, aD, dD, nDist, blastX, blastAdd, cover, skill, skillMod, bs, hitMod, woundMod, hitModRaw, woundModRaw, rrHit, rrWound,
      S:clamp(int(w.S, 4), 1, 30), AP, melta, dmgDist, dmgRandom:dD.n > 0, torrent:!!w.torrent, lethal:!!w.lethal,
      sus:susD && (susD.n || susD.k) ? diceDist(susD, 0) : null, susD, dev:!!w.dev, twin:!!w.twin, anti, critHit, critWoundSet, critWound,
      precision:prec, ignoresCover:!!w.ignoresCover
    };
  });
  const precT = (() => { const t = int(D.precisionTarget, -1); if(t >= 0 && groups[t] && groups[t].char) return t; const c = groups.find(g => g.char); return c ? c.i : -1; })();
  return { groups, weapons, totalModels, totalW, hasChar, hasNC, saveMod, dMinus, precT, A, D, notes,
    radix:groups.map(g => g.n * g.W + 1) };
}

/* ---------- the plan: who spends which single re-roll where ----------
   cr   attacker's Command Re-roll:  { type:'off' } | { type:'first' } | { type:'at', w, step:'hit'|'wound'|'dmg' }
   def  defender's Command Re-roll:  { type:'off' } | { type:'first' } | { type:'at', w }
   oh / ow  "re-roll one hit roll" / "re-roll one wound roll": { type:'off' | 'first' } | { type:'at', w }
   order  the defender's allocation order: group indices (non-CHARACTER groups first, CHARACTER groups last: 05.03) */
const CRA = 1, CRD = 2, OH = 4, OW = 8;
const allows = (pl, k, step) => !!pl && (pl.type === 'first' || (pl.type === 'at' && pl.w === k && (!step || !pl.step || pl.step === step)));

/* ---------- one exact run ---------- */
function run(M, plan){
  const G = M.groups, nG = G.length, Wg = G.map(g => g.W);
  const order = (plan.order && plan.order.length === nG ? plan.order : G.map(g => g.i));
  const ordNC = order.filter(i => !G[i].char), ordC = order.filter(i => G[i].char);
  // the unit's states: an index for each tuple of groups' remaining wounds
  const regA = [], regI = new Map();
  const sid = s => { let key = 0; for(let i = 0; i < nG; i++) key = key * M.radix[i] + s[i]; let id = regI.get(key); if(id === undefined){ id = regA.length; regA.push(s); regI.set(key, id); } return id; };
  // the current allocation group (05.03, 05.04): a [PRECISION] pool's CHARACTER group while it stands (24.28); else a
  // non-CHARACTER group with a wounded model, else the first non-CHARACTER group in the order; then the CHARACTER groups,
  // a wounded one first. The same order picks the model for mortal wounds (06.02).
  const curOf = (s, precT) => {
    if(precT >= 0 && s[precT] > 0) return precT;
    let first = -1;
    for(const i of ordNC) if(s[i] > 0){ if(s[i] % Wg[i]) return i; if(first < 0) first = i; }
    if(first >= 0) return first;
    for(const i of ordC) if(s[i] > 0){ if(s[i] % Wg[i]) return i; if(first < 0) first = i; }
    return first;
  };
  // the unit's T for a wound roll (05.02.01, 19.02): the highest T of the non-CHARACTER (bodyguard) models left, else of
  // the models left
  const tOf = s => { let t = 0; for(let i = 0; i < nG; i++) if(s[i] > 0 && !G[i].char) t = Math.max(t, G[i].T);
    if(!t) for(let i = 0; i < nG; i++) if(s[i] > 0) t = Math.max(t, G[i].T); return t; };
  const modelsLeft = s => { let m = 0; for(let i = 0; i < nG; i++) m += Math.ceil(s[i] / Wg[i]); return m; };
  const woundsLeft = s => { let m = 0; for(let i = 0; i < nG; i++) m += s[i]; return m; };

  const start = sid(G.map(g => g.n * g.W));
  const f0 = (plan.cr && plan.cr.type !== 'off' ? CRA : 0) | (plan.def && plan.def.type !== 'off' ? CRD : 0) |
    (plan.oh && plan.oh.type !== 'off' ? OH : 0) | (plan.ow && plan.ow.type !== 'off' ? OW : 0);
  let dist = new Map([[start * 16 + f0, 1]]);
  const pools = [];
  const add = (m, k, p) => { if(p > 0) m.set(k, (m.get(k) || 0) + p); };

  for(const wp of M.weapons){
    const k = wp.k, st = { attacks:mean(wp.nDist), hits:0, crits:0, woundRolls:0, wounds:0, dev:0, unsaved:0, mortalsTo:0, tokens:{ oh:0, ow:0, crHit:0, crWound:0, crDmg:0, def:0 } };
    const before = expect(dist, regA, modelsLeft, woundsLeft);
    const precT = wp.precision ? M.precT : -1;
    const collapseHit = !wp.lethal && !wp.sus;
    const collapseWound = !wp.dev;
    // per-die probabilities (shown in the working too)
    const hp = wp.torrent ? null : dieProbs(wp.bs, wp.hitMod, wp.critHit, wp.rrHit);
    const woundP = new Map();   // T → die probabilities
    const wpOf = T => { let p = woundP.get(T); if(!p){ p = dieProbs(woundNeed(wp.S, T), wp.woundMod, wp.critWound, wp.rrWound); p.need = woundNeed(wp.S, T); woundP.set(T, p); } return p; };

    // ---- 1-2: hit and wound rolls, for each (T, tokens held). Kept on the weapon (wp._c) across the runs of one evaluate:
    // they depend on the plan only through which single re-rolls this weapon's rolls may take ----
    const cache = wp._c || (wp._c = { hit:new Map(), wound:new Map(), hw:new Map(), sus:[] });
    const susPow = c => cache.sus[c] || (cache.sus[c] = prune(powDist(wp.sus, c)));
    const hitStage = nTok => {
      let h = cache.hit.get(nTok); if(h) return h;
      if(wp.torrent){   // [TORRENT]: every attack hits, no hit roll, so never critical (24.37, 01.05.01)
        const N = wp.nDist.length - 1, W = N + 1, o = new Float64Array(W * W);
        for(let n = 0; n <= N; n++) o[n * W] += wp.nDist[n];
        h = { out:[o], W };
      } else h = rollMany(wp.nDist, hp, nTok, collapseHit);
      // → (wound dice, automatic wounds): [SUSTAINED HITS X] adds X hits per critical hit (X rolled for each); [LETHAL HITS]
      // makes the critical hit itself wound automatically (always taken; it then cannot be a critical wound, 24.23)
      const N = h.W - 1, susMax = wp.sus ? wp.sus.length - 1 : 0, maxWd = N + N * susMax, maxL = wp.lethal ? N : 0, LW = maxL + 1;
      h.wl = h.out.map(o => {
        const arr = new Float64Array((maxWd + 1) * LW); let eh = 0, ec = 0, mass = 0;
        for(let s = 0; s <= N; s++) for(let c = 0; c <= N - s; c++){
          const p = o[s * h.W + c]; if(p < EPS) continue;
          ec += c * p; mass += p;
          const L = wp.lethal ? c : 0, base = s + (wp.lethal ? 0 : c);
          if(wp.sus && c){ const xs = susPow(c); for(let x = 0; x < xs.length; x++) if(xs[x]){ arr[(base + x) * LW + L] += p * xs[x]; eh += (s + c + x) * p * xs[x]; } }
          else { arr[base * LW + L] += p; eh += (s + c) * p; }
        }
        return { arr, LW, maxWd, eh, ec, mass };
      });
      cache.hit.set(nTok, h); return h;
    };
    const woundStage = (T, Wd, nTok) => {
      const key = (T * 4096 + Wd) * 4 + nTok; let r = cache.wound.get(key); if(r) return r;
      const nd = new Float64Array(Wd + 1); nd[Wd] = 1;
      r = rollMany(nd, wpOf(T), nTok, collapseWound); cache.wound.set(key, r); return r;
    };
    // → { n:[Nw], d:[Dc], f:[flags out], p:[prob] } and the expected counts
    const hitWound = (T, f) => {
      const aOH = allows(plan.oh, k), aCH = allows(plan.cr, k, 'hit'), aOW = allows(plan.ow, k), aCW = allows(plan.cr, k, 'wound');
      const key = ((T * 16 + f) * 16) + (aOH ? 1 : 0) + (aCH ? 2 : 0) + (aOW ? 4 : 0) + (aCW ? 8 : 0);
      wpOf(T);   // (the per-die numbers of this T, for the working)
      let r = cache.hw.get(key); if(r) return r;
      const hTok = []; if((f & OH) && aOH) hTok.push(OH); if((f & CRA) && aCH) hTok.push(CRA);
      const H = hitStage(wp.torrent ? 0 : hTok.length);
      const ex = { hits:0, crits:0, woundRolls:0, wounds:0, dev:0, tok:{} };
      const byF = new Map();   // flags out → dense (Nw, Dc)
      const N = H.W - 1, maxWd = H.wl[0].maxWd, LW = H.wl[0].LW, NW = maxWd + LW, DW = (wp.dev ? maxWd : 0) + 1;
      const dense = fw => { let a = byF.get(fw); if(!a){ a = new Float64Array((NW + 1) * DW); byF.set(fw, a); } return a; };
      H.wl.forEach((wl, used) => {
        if(!wl.mass) return;
        let fh = f; for(let i = 0; i < used; i++){ fh &= ~hTok[i]; const nm = hTok[i] === OH ? 'oh' : 'crHit'; ex.tok[nm] = (ex.tok[nm] || 0) + wl.mass; }
        ex.hits += wl.eh; ex.crits += wl.ec;
        const wTok = []; if((fh & OW) && aOW) wTok.push(OW); if((fh & CRA) && aCW) wTok.push(CRA);
        for(let Wd = 0; Wd <= maxWd; Wd++){
          let pl = 0; const row = Wd * LW;
          for(let L = 0; L < LW; L++) pl += wl.arr[row + L];
          if(pl < EPS) continue;
          ex.woundRolls += Wd * pl;
          const R = woundStage(T, Wd, wTok.length);
          R.out.forEach((o, usedW) => {
            let fw = fh; for(let i = 0; i < usedW; i++) fw &= ~wTok[i];
            const a = dense(fw); let tokMass = 0;
            for(let s = 0; s <= Wd; s++) for(let c = 0; c <= Wd - s; c++){
              const q = o[s * R.W + c]; if(q < EPS) continue;
              tokMass += q;
              const Dc = wp.dev ? c : 0, nw0 = s + (wp.dev ? 0 : c);
              ex.dev += Dc * q * pl; ex.wounds += (nw0 + Dc) * q * pl;
              for(let L = 0; L < LW; L++){ const p = wl.arr[row + L]; if(p){ a[(nw0 + L) * DW + Dc] += p * q; ex.wounds += L * p * q; } }
            }
            for(let i = 0; i < usedW; i++){ const nm = wTok[i] === OW ? 'ow' : 'crWound'; ex.tok[nm] = (ex.tok[nm] || 0) + tokMass * pl; }
          });
        }
      });
      const n = [], d = [], fo = [], p = [];
      for(const [fw, a] of byF) for(let i = 0; i < a.length; i++) if(a[i] > 0){ const Dc = i % DW; n.push((i - Dc) / DW); d.push(Dc); fo.push(fw); p.push(a[i]); }
      r = { n, d, f:fo, p, ex, DW }; cache.hw.set(key, r); return r;
    };

    // ---- 3-4: save rolls and damage ----
    // a save die of value v against group g: fails (inflicts damage) or not (05.04 Check Save Roll): an unmodified 1 fails;
    // the result (with the defender's save modifiers) ≥ InSv passes; the result modified by AP ≥ Sv passes
    const failsAt = (g, v) => { if(v === 1) return true; const r = v + M.saveMod; if(G[g].InSv <= 6 && r >= G[g].InSv) return false; if(G[g].Sv <= 6 && r + wp.AP >= G[g].Sv) return false; return true; };
    const maskV = [0]; for(let v = 1; v <= 6; v++){ let m = 0; for(let g = 0; g < nG; g++) if(failsAt(g, v)) m |= 1 << g; maskV.push(m); }
    // runs of values that every group treats alike: their dice can be taken together
    const runs = []; for(let v = 1; v <= 6; v++){ const L = runs[runs.length - 1]; if(L && L.mask === maskV[v]) L.b = v; else runs.push({ a:v, b:v, mask:maskV[v] }); }
    while(runs.length && !runs[runs.length - 1].mask) runs.pop();   // the highest results pass against every group

    // damage to one model (05.04 Resolve Damage; 24.12; 24.10 for mortal wounds): wounds lost = min(the model's
    // remaining wounds, Binomial(D, (fnp-1)/6)); excess lost. With the attacker's Command Re-roll held for this roll, the
    // damage roll is re-rolled by POLICY.dmg.
    const dmgDist = wp.dmgDist, dmax = dmgDist.length - 1, dmean = mean(dmgDist);
    const rerollDmg = (d, w) => wp.dmgRandom && (dmax >= w ? d < w : d < dmean - 1e-9);
    const transCache = new Map();
    const trans = (uIdx, crOk, mortal) => {
      const key = (uIdx * 2 + (crOk ? 1 : 0)) * 2 + (mortal ? 1 : 0); let t = transCache.get(key); if(t) return t;
      const s = regA[uIdx], g = curOf(s, precT);
      if(g < 0){ t = { g, list:[[uIdx, 0, 1]] }; transCache.set(key, t); return t; }
      const w = s[g] % Wg[g] || Wg[g];
      const fnp = mortal ? Math.min(G[g].fnp, G[g].fnpM) : G[g].fnp, pl = (fnp - 1) / 6;
      const lost = new Float64Array(w + 1), lostCR = new Float64Array(w + 1);
      const addD = (arr, d, p) => { const b = binom(d, pl); for(let x = 0; x <= d; x++) if(b[x]) arr[Math.min(w, x)] += p * b[x]; };
      for(let d = 1; d <= dmax; d++){
        const p = dmgDist[d]; if(!p) continue;
        if(crOk && rerollDmg(d, w)) for(let d2 = 1; d2 <= dmax; d2++){ if(dmgDist[d2]) addD(lostCR, d2, p * dmgDist[d2]); }
        else addD(lost, d, p);
      }
      const list = [];
      for(const [arr, used] of [[lost, 0], [lostCR, 1]]) for(let x = 0; x <= w; x++) if(arr[x]){
        const s2 = s.slice(); s2[g] -= x; list.push([x ? sid(s2) : uIdx, used, arr[x]]);
      }
      t = { g, list }; transCache.set(key, t); return t;
    };
    const crDmgOk = f => (f & CRA) && allows(plan.cr, k, 'dmg');
    const defOk = f => (f & CRD) && allows(plan.def, k);
    // ---- the save step on dense vectors. A key is uIdx*16 + flags; the keys this pool can reach are listed first (a
    // closure under damage, mortal wounds and the defender's re-roll being spent) and numbered, so a distribution is a
    // Float64Array over (key number, Dc), Dc the [DEVASTATING WOUNDS] critical wounds still to resolve, which ride along
    // untouched until the normal damage is done ----
    const entries = [];   // [Nw, key, Dc, p]
    let DW = 1;
    {
      const byTF = new Map();
      for(const [key, p] of dist){ const f = key % 16, uIdx = (key - f) / 16, T = tOf(regA[uIdx]); const kk = T * 16 + f; let a = byTF.get(kk); if(!a){ a = []; byTF.set(kk, a); } a.push([uIdx, p]); }
      for(const [kk, list] of byTF){
        const T = Math.floor(kk / 16), f = kk % 16;
        if(!T){ for(const [uIdx, p] of list) entries.push([0, uIdx * 16 + f, 0, p]); continue; }
        const hw = hitWound(T, f); DW = Math.max(DW, hw.DW);
        let mass = 0; for(const [, p] of list) mass += p;
        st.hits += hw.ex.hits * mass; st.crits += hw.ex.crits * mass; st.woundRolls += hw.ex.woundRolls * mass; st.wounds += hw.ex.wounds * mass; st.dev += hw.ex.dev * mass;
        for(const nm in hw.ex.tok) st.tokens[nm] += hw.ex.tok[nm] * mass;
        for(let i = 0; i < hw.p.length; i++) for(const [uIdx, p] of list) entries.push([hw.n[i], uIdx * 16 + hw.f[i], hw.d[i], p * hw.p[i]]);
      }
    }
    const keyId = new Map(), keys = [];
    const idOf = key => { let i = keyId.get(key); if(i === undefined){ i = keys.length; keyId.set(key, i); keys.push(key); } return i; };
    for(const e of entries) idOf(e[1]);
    const info = [];   // per key number: { g, def (the defender's re-roll held for this pool), n:[to, q, crUsed...], m:[...] }
    for(let i = 0; i < keys.length; i++){
      const key = keys[i], f = key % 16, uIdx = (key - f) / 16, cr = crDmgOk(f);
      const tn = trans(uIdx, cr, false), tm = wp.dev ? trans(uIdx, cr, true) : null;
      const conv2 = t => { const to = [], q = [], used = []; for(const [u2, u, p] of t.list){ to.push(idOf(u2 * 16 + (u ? f - CRA : f))); q.push(p); used.push(u); } return { to, q, used }; };
      info[i] = { g:tn.g, f, def:!!defOk(f), clr:defOk(f) ? idOf(key - CRD) : -1, n:conv2(tn), m:tm ? conv2(tm) : null };
    }
    const nK = keys.length, SZ = nK * DW;
    const vec = () => new Float64Array(SZ);
    let buckets = [];
    for(const [Nw, key, Dc, p] of entries){ const b = buckets[Nw] = buckets[Nw] || vec(); b[keyId.get(key) * DW + Dc] += p; }
    const axpy = (y, x, w) => { if(w) for(let i = 0; i < SZ; i++) y[i] += x[i] * w; };
    // one die of a run applied to a distribution: the current group fails it → damage
    const step = (x, mask, w) => {
      const y = vec();
      for(let i = 0; i < nK; i++){
        const o = i * DW; let mass = 0; for(let d = 0; d < DW; d++) mass += x[o + d];
        if(!mass) continue;
        const I = info[i];
        if(I.g < 0 || !((mask >> I.g) & 1)){ for(let d = 0; d < DW; d++) y[o + d] += x[o + d]; continue; }
        st.unsaved += mass * w;
        const t = I.n;
        for(let j = 0; j < t.to.length; j++){ const q = t.q[j], o2 = t.to[j] * DW; if(t.used[j]) st.tokens.crDmg += mass * q * w; for(let d = 0; d < DW; d++) y[o2 + d] += x[o + d] * q; }
      }
      return y;
    };
    // split a bucket for a run: no re-roll held (n), held and the lowest die fails (tf: moved to the key with it spent),
    // held and it passes (tp)
    const split = (B, mask) => {
      const n = vec(), tf = vec(), tp = vec(); let any = false;
      for(let i = 0; i < nK; i++){
        const o = i * DW, I = info[i];
        if(!I.def){ for(let d = 0; d < DW; d++) n[o + d] = B[o + d]; continue; }
        let mass = 0; for(let d = 0; d < DW; d++) mass += B[o + d]; if(!mass) continue;
        any = true;
        const g = curOf(regA[(keys[i] - I.f) / 16], precT);
        if(g >= 0 && ((mask >> g) & 1)){ const o2 = I.clr * DW; for(let d = 0; d < DW; d++) tf[o2 + d] += B[o + d]; }
        else for(let d = 0; d < DW; d++) tp[o + d] = B[o + d];
      }
      return { n, tf:any ? tf : null, tp:any ? tp : null };
    };
    // the re-roll not spent after all (K = 0): back to the key that holds it
    const unspend = x => { const y = vec(); for(let i = 0; i < nK; i++){ const I = info[i]; if(!I.def) continue; const o = i * DW, o2 = I.clr * DW; for(let d = 0; d < DW; d++) y[o + d] += x[o2 + d]; } return y; };
    const massOf = x => { let t = 0; for(let i = 0; i < SZ; i++) t += x[i]; return t; };

    // the save rolls of each bucket, run by run from the lowest result (05.04). In a run, K ~ Binomial(r, run's share of
    // the dice left) dice have a value in the run; they are applied one by one (the group can change in between: 05.04
    // Current Allocation Group); the other r-K are left for the higher runs.
    // The defender's Command Re-roll (POLICY.save): the lowest die is re-rolled if it fails against the current group (if
    // it passes, so do all the others: nothing to re-roll). A re-rolled die below or in the run joins the run (it fails
    // like the run's dice against that group); above the run, it joins the dice left.
    const done = vec();
    runs.forEach((run, ri) => {
      const q = (run.b - run.a + 1) / (7 - run.a), last = ri === runs.length - 1;
      if(last){
        // whatever is left above the last run passes against every group, so every outcome ends in done:
        // Σ_r Σ_k P_r(K=k) step^k(B_r) = Σ_k step^k(Z_k), Z_k = Σ_r P_r(K=k) B_r, by Horner's scheme
        const Z = [];
        const z = j => Z[j] || (Z[j] = vec());
        for(let r = 0; r < buckets.length; r++){
          const B = buckets[r]; if(!B || massOf(B) < EPS) continue;
          if(r === 0){ axpy(z(0), B, 1); continue; }
          const pmf = binom(r, q), S = split(B, run.mask);
          for(let kk = 0; kk <= r; kk++) if(pmf[kk]) axpy(z(kk), S.n, pmf[kk]);
          if(S.tp) axpy(z(0), S.tp, 1);   // the lowest die passes (or none is in the run): nothing fails, the re-roll kept
          if(S.tf){
            axpy(z(0), unspend(S.tf), pmf[0]);
            st.tokens.def += (1 - pmf[0]) * massOf(S.tf);
            const pIn = run.b / 6, pUp = 1 - pIn;
            for(let kk = 1; kk <= r; kk++){ if(pmf[kk]){ axpy(z(kk), S.tf, pmf[kk] * pIn); axpy(z(kk - 1), S.tf, pmf[kk] * pUp); } }
          }
        }
        let Y = null;
        for(let j = Z.length - 1; j >= 0; j--){ if(Y) Y = step(Y, run.mask, 1); if(Z[j]){ if(!Y) Y = vec(); axpy(Y, Z[j], 1); } }
        if(Y) axpy(done, Y, 1);
        buckets = [];
        return;
      }
      const nb = [];
      const putV = (r, x, w) => { if(!w) return; if(r === 0){ axpy(done, x, w); return; } axpy(nb[r] = nb[r] || vec(), x, w); };
      for(let r = 0; r < buckets.length; r++){
        const B = buckets[r]; if(!B || massOf(B) < EPS) continue;
        if(r === 0){ axpy(done, B, 1); continue; }
        const pmf = binom(r, q), S = split(B, run.mask);
        // no re-roll held: step^k(n) goes with P(K = k) to r-k
        { const tail = []; let t = 0; for(let kk = r; kk >= 0; kk--){ t += pmf[kk]; tail[kk] = t; }
          let cur = S.n;
          for(let kk = 0; kk <= r; kk++){ putV(r - kk, cur, pmf[kk]); if(kk < r){ if(tail[kk + 1] > EPS && run.mask) cur = step(cur, run.mask, tail[kk + 1]); else if(!run.mask) continue; else break; } } }
        // held, the lowest die would pass: K ≥ 1 → nothing fails in this pool (the re-roll kept); K = 0 → wait
        if(S.tp){ putV(r, S.tp, pmf[0]); axpy(done, S.tp, 1 - pmf[0]); }
        // held, the lowest die would fail: K = 0 → wait (still held); K ≥ 1 → re-roll it: with P(Y ≤ b) the run keeps K
        // dice, else K-1 and one more die left: step^j goes to r-j with weight P(K=j)·b/6 + P(K=j+1)·(6-b)/6
        if(S.tf){
          putV(r, unspend(S.tf), pmf[0]);
          st.tokens.def += (1 - pmf[0]) * massOf(S.tf);
          const pIn = run.b / 6, pUp = 1 - pIn, wts = new Float64Array(r + 1);
          for(let kk = 1; kk <= r; kk++){ wts[kk] += pmf[kk] * pIn; wts[kk - 1] += pmf[kk] * pUp; }
          const tail = []; { let t = 0; for(let j = r; j >= 0; j--){ t += wts[j]; tail[j] = t; } }
          let cur = S.tf;
          for(let j = 0; j <= r; j++){ putV(r - j, cur, wts[j]); if(j < r){ if(tail[j + 1] > EPS) cur = step(cur, run.mask, tail[j + 1]); else break; } }
        }
      }
      buckets = nb;
    });
    for(const B of buckets) if(B) axpy(done, B, 1);   // no run can fail: every die passes

    // ---- [DEVASTATING WOUNDS] mortal wounds, after the normal damage (24.10, 06.02): D mortal wounds for each critical
    // wound, one model each, excess lost ----
    for(let d = DW - 1; d >= 1; d--){
      for(let i = 0; i < nK; i++){
        const p = done[i * DW + d]; if(!p) continue; done[i * DW + d] = 0;
        const t = info[i].m;
        if(info[i].g >= 0) st.mortalsTo += p;
        for(let j = 0; j < t.to.length; j++){ if(t.used[j]) st.tokens.crDmg += p * t.q[j]; done[t.to[j] * DW + d - 1] += p * t.q[j]; }
      }
    }
    const nd = new Map();
    for(let i = 0; i < nK; i++){ const p = done[i * DW]; if(p > 0) nd.set(keys[i], (nd.get(keys[i]) || 0) + p); }
    dist = nd;
    const after = expect(dist, regA, modelsLeft, woundsLeft);
    st.woundsLost = before.w - after.w; st.models = before.m - after.m;
    st.hp = hp; st.woundP = [...woundP.entries()].map(([T, p]) => ({ T, need:p.need, p }));
    st.saveFaces = G.map((g, gi) => { const f = []; for(let v = 1; v <= 6; v++) f.push(failsAt(gi, v) ? 'F' : 'P'); return f; });
    pools.push(st);
  }

  // ---- the answer ----
  const nM = M.totalModels, nW = M.totalW;
  const models = new Float64Array(nM + 1), wounds = new Float64Array(nW + 1), grp = G.map(() => ({ gone:0, lost:0 }));
  const joint = new Map();
  let tokLeft = { cr:0, def:0, oh:0, ow:0 };
  for(const [key, p] of dist){
    const f = key % 16, s = regA[(key - f) / 16];
    const km = nM - modelsLeft(s), kw = nW - woundsLeft(s);
    models[km] += p; wounds[kw] += p;
    add(joint, km * 100000 + kw, p);
    s.forEach((x, i) => { if(!x) grp[i].gone += p; grp[i].lost += (G[i].n - Math.ceil(x / Wg[i])) * p; });
    if(f & CRA) tokLeft.cr += p; if(f & CRD) tokLeft.def += p; if(f & OH) tokLeft.oh += p; if(f & OW) tokLeft.ow += p;
  }
  let total = 0; for(const p of models) total += p;
  return { models, wounds, joint, groups:grp, pools, total, states:regA.length, tokLeft,
    mean:{ models:mean(models), wounds:mean(wounds) }, wipe:models[nM] };
}
function expect(dist, regA, modelsLeft, woundsLeft){
  let m = 0, w = 0;
  for(const [key, p] of dist){ const f = key % 16, s = regA[(key - f) / 16]; m += modelsLeft(s) * p; w += woundsLeft(s) * p; }
  return { m, w };
}

/* ---------- POLICY (what "optimal" means here) ----------
   hit / wound   a one-die re-roll is spent on a failed die that has not been re-rolled yet, at the first roll its plan
                 allows where there is one ("re-roll one hit roll" before the Command Re-roll; two such dice: both).
   dmg           the Command Re-roll on a damage roll: re-rolled when the roll does not destroy the model but a re-roll
                 could (D < the model's remaining wounds ≤ the dice's highest), or, when no roll could, when it is below
                 the dice's average. Feel No Pain is not looked at.
   save          the defender's Command Re-roll: the lowest save die is re-rolled when it would fail against the current
                 group (in one group all failed dice are alike).
   plans         'first' spends it at the first chance in the sequence (weapon by weapon: hit, wound, damage). 'auto'
                 tries 'first' and every single weapon/roll and keeps the best for its owner (attacker: most models
                 destroyed on average, then most wounds; defender: the fewest). The attacker's plans are chosen first
                 (the defender's re-roll taken as 'first'), then the defender's against them. Allocation order 'auto':
                 every order of the non-CHARACTER groups (and of the CHARACTER groups) is tried with the defender's
                 objective, before the re-rolls. In a game each is decided after seeing the dice, so a real player can
                 do a little better than the plan; the plan is exact for what it says. */
const score = (r, M) => r.mean.models + r.mean.wounds / (M.totalW + 1);
function perms(a){ if(a.length <= 1) return [a.slice()]; const out = []; a.forEach((x, i) => { for(const p of perms(a.slice(0, i).concat(a.slice(i + 1)))) out.push([x].concat(p)); }); return out; }
function planOf(x, kind){
  if(!x || x === 'off' || x === false) return { type:'off' };
  if(x === true || x === 'first') return { type:'first' };
  if(x === 'auto') return { type:'auto' };
  if(typeof x === 'object' && x.w != null) return { type:'at', w:+x.w, step:x.step || (kind === 'cr' ? 'hit' : undefined) };
  if(typeof x === 'number') return { type:'at', w:x };
  return { type:'off' };
}
function evaluate(input, opt){
  const t0 = Date.now();
  const M = build(input), K = M.weapons.length;
  opt = opt || {};
  const plan = { cr:planOf(M.A.cr, 'cr'), def:planOf(M.D.cr, 'def'), oh:planOf(M.A.oneHit, 'oh'), ow:planOf(M.A.oneWound, 'ow'), order:null };
  const nG = M.groups.length;
  const nc = M.groups.filter(g => !g.char).map(g => g.i), ch = M.groups.filter(g => g.char).map(g => g.i);
  let runs = 0;
  const go = p => { runs++; return run(M, p); };
  const tryPl = (p) => Object.assign({}, p, { cr:p.cr.type === 'auto' ? { type:'first' } : p.cr, def:p.def.type === 'auto' ? { type:'first' } : p.def,
    oh:p.oh.type === 'auto' ? { type:'first' } : p.oh, ow:p.ow.type === 'auto' ? { type:'first' } : p.ow });
  // the allocation order
  const userOrder = Array.isArray(M.D.order) ? M.D.order.filter(i => i >= 0 && i < nG) : null;
  if(userOrder && userOrder.length === nG && new Set(userOrder).size === nG) plan.order = userOrder.filter(i => !M.groups[i].char).concat(userOrder.filter(i => M.groups[i].char));
  else if(M.D.order === 'auto' && (nc.length > 1 || ch.length > 1) && K){
    let best = null, bestS = Infinity;
    for(const a of perms(nc)) for(const b of perms(ch)){ const o = a.concat(b), r = go(Object.assign(tryPl(plan), { order:o })); const s = score(r, M); if(s < bestS - 1e-12){ bestS = s; best = o; } }
    plan.order = best;
  } else plan.order = nc.concat(ch);
  // the attacker's single re-rolls, then the defender's
  const opts = (kind) => { const o = [{ type:'first' }]; for(let k = 0; k < K; k++){
      if(kind === 'cr'){ const w = M.weapons[k]; if(!w.torrent) o.push({ type:'at', w:k, step:'hit' }); o.push({ type:'at', w:k, step:'wound' }); if(w.dmgRandom) o.push({ type:'at', w:k, step:'dmg' }); }
      else if(kind === 'oh'){ if(!M.weapons[k].torrent) o.push({ type:'at', w:k }); }
      else o.push({ type:'at', w:k }); }
    return o; };
  const chosen = {};
  for(const [kind, sign] of [['oh', 1], ['ow', 1], ['cr', 1], ['def', -1]]){
    if(plan[kind].type !== 'auto') continue;
    const os = opts(kind); let best = os[0], bestS = -Infinity;
    if(K) for(const o of os){ const p = tryPl(Object.assign({}, plan, { [kind]:o })); const s = sign * score(go(p), M); if(s > bestS + 1e-12){ bestS = s; best = o; } }
    plan[kind] = best; chosen[kind] = true;
  }
  const r = go(plan);
  r.plan = plan; r.auto = chosen; r.model = M; r.runs = runs; r.ms = Date.now() - t0;
  return r;
}

// the result as plain data for a page (or a Web Worker's message): distributions, means, the funnel per weapon, the
// per-die faces for the working, the plan used
function summarize(r){
  const M = r.model, fx = a => Array.from(a);
  return {
    models:fx(r.models), wounds:fx(r.wounds), mean:r.mean, wipe:r.wipe, total:r.total, totalModels:M.totalModels, totalW:M.totalW,
    groups:M.groups.map((g, i) => Object.assign({}, g, r.groups[i])), plan:r.plan, auto:r.auto, ms:r.ms, runs:r.runs, states:r.states,
    weapons:M.weapons.map((w, k) => { const p = r.pools[k];
      return { name:w.name, ranged:w.ranged, count:w.count, A:diceText(w.aD), blastAdd:w.blastAdd, cover:w.cover, skill:w.skill, skillMod:w.skillMod, bs:w.bs, hitMod:w.hitMod,
        woundMod:w.woundMod, hitModRaw:w.hitModRaw, woundModRaw:w.woundModRaw, critHit:w.critHit, critWound:w.critWound, critWoundSet:w.critWoundSet, rrHit:w.rrHit, rrWound:w.rrWound, S:w.S, AP:w.AP, D:diceText(w.dD), melta:w.melta, dmg:fx(w.dmgDist), dmgMean:mean(w.dmgDist),
        torrent:w.torrent, lethal:w.lethal, sus:w.susD ? diceText(w.susD) : '', dev:w.dev, twin:w.twin, anti:w.anti, precision:w.precision,
        attacks:p.attacks, attacksMin:w.nDist.findIndex(x => x > 0), attacksMax:w.nDist.length - 1,
        hits:p.hits, crits:p.crits, woundRolls:p.woundRolls, wounds:p.wounds, dev:p.dev, unsaved:p.unsaved, mortalsTo:p.mortalsTo,
        woundsLost:p.woundsLost, killed:p.models, tokens:p.tokens,
        hitFaces:p.hp ? p.hp.faces : null, hitP:p.hp ? { S:p.hp.S, C:p.hp.C, R:p.hp.R, F:p.hp.F } : null,
        woundP:p.woundP.map(x => ({ T:x.T, need:x.need, faces:x.p.faces, S:x.p.S, C:x.p.C, R:x.p.R, F:x.p.F })), saveFaces:p.saveFaces };
    })
  };
}
// in a Web Worker: { id, input } → { id, r } (or { id, error })
if(typeof self !== 'undefined' && typeof importScripts === 'function' && typeof document === 'undefined' && typeof module === 'undefined'){
  self.onmessage = e => { try { self.postMessage({ id:e.data.id, r:summarize(evaluate(e.data.input)) }); } catch(err){ self.postMessage({ id:e.data.id, error:String(err && err.message || err) }); } };
}

return { evaluate, solve:evaluate, summarize, run, build, parseDice, diceText, diceDist, woundNeed, dieProbs, faceOf, binom, planOf };
});
