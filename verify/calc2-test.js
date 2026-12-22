/* verify/calc2-test.js: the gate step "calc": the damage calculator's engine (calc2.js) against
   1. hand-worked cases (exact fractions, worked out on paper from the Core Rules);
   1a. BS/WS modifiers, the hit/wound modifier cap, critical thresholds, [ANTI] with them, re-rolls of every non-critical;
   1b. the cases of the retired engine's test (verify/calc-test.js, until 19 Dec 2026) that still apply to a calculator set by hand,
       each the same input and the same value worked out by hand, now exact;
   2. cross-checks of whole distributions against a brute-force dice simulation written separately below (it rolls
      every die, sorts the save dice and plays them one by one, models one by one), fixed seed.
     node verify/calc2-test.js */
'use strict';
const C = require('../calc2.js');
// (the gate shows a step's first line: the summary goes first, the lines written on the way after it)
const LOG = [], log0 = console.log; console.log = (...x) => LOG.push(x.join(' '));
let pass = 0, fail = 0;
const near = (a, b, tol, msg) => { if(Math.abs(a - b) <= (tol || 1e-9)) pass++; else { fail++; console.log('FAIL', msg, 'got', a, 'want', b); } };
const ok = (c, msg) => { if(c) pass++; else { fail++; console.log('FAIL', msg); } };
const binomP = (n, p) => { const a = []; for(let k = 0; k <= n; k++){ let c = 1; for(let i = 0; i < k; i++) c = c * (n - i) / (i + 1); a.push(c * Math.pow(p, k) * Math.pow(1 - p, n - k)); } return a; };
const W = (o) => Object.assign({ count:1, A:'1', skill:3, S:4, AP:0, D:'1' }, o);
const G = (o) => Object.assign({ n:1, T:4, Sv:7, InSv:0, W:1, fnp:0 }, o);
const ev = (weapons, groups, att, def) => C.evaluate({ weapons, attacker:att || {}, defender:Object.assign({ groups }, def || {}) });

/* ---------- 1. hand-worked ---------- */
{ // 10 attacks, BS 3+ (2/3), S4 v T4 (4+: 1/2), Sv 3+ AP0 (fails on 1-2: 1/3), D1 v W1: models ~ Binomial(10, 1/9)
  const r = ev([W({ count:10 })], [G({ n:10, Sv:3 })]);
  binomP(10, 1/9).forEach((p, k) => near(r.models[k], p, 1e-12, 'plain bin k=' + k));
  near(r.pools[0].hits, 10 * 2 / 3, 1e-9, 'plain hits'); near(r.pools[0].wounds, 10 / 3, 1e-9, 'plain wounds'); near(r.pools[0].unsaved, 10 / 9, 1e-9, 'plain unsaved');
}
{ // [LETHAL HITS]: BS4+, S3 v T6 (6+). per attack: critical hit 1/6 wounds automatically; hit on 4-5 (2/6) then 6+ (1/6): 2/9
  const r = ev([W({ count:6, skill:4, S:3, lethal:true })], [G({ n:10, T:6 })]);
  binomP(6, 2/9).forEach((p, k) => near(r.models[k], p, 1e-12, 'lethal k=' + k));
}
{ // [SUSTAINED HITS 2], BS4+, S8 v T4 (2+), no save, W1 x5: hits 0 (1/2), 1 (1/3), 3 (1/6); E[kills] = 1/3*5/6 + 1/6*3*5/6
  const r = ev([W({ skill:4, S:8, sustained:'2' })], [G({ n:5 })]);
  near(r.mean.models, 25 / 36, 1e-12, 'sustained mean'); near(r.pools[0].hits, 1/3 + 3/6, 1e-12, 'sustained hits');
}
{ // [DEVASTATING WOUNDS], torrent, S4 v T4, D3 (fixed) v W2 Sv2+: a 6 is 3 mortal wounds, one model at most (24.10): 1/6;
  // a 4-5 (2/6) then a failed save (1 only: 1/6) destroys one model, 1 damage wasted: P(1 destroyed) = 1/6 + 1/18
  const r = ev([W({ torrent:true, D:'3', dev:true })], [G({ n:5, W:2, Sv:2 })]);
  near(r.models[1], 2 / 9, 1e-12, 'dev one model'); near(r.wounds[2], 2 / 9, 1e-12, 'dev wounds 2 (excess lost)'); near(r.pools[0].dev, 1 / 6, 1e-12, 'dev crits');
}
{ // wasted damage: 3 torrent attacks, S8 v T4 (2+), D3 fixed v W2 no save: each wound destroys exactly one model
  const r = ev([W({ count:3, torrent:true, S:8, D:'3' })], [G({ n:5, W:2 })]);
  binomP(3, 5/6).forEach((p, k) => { near(r.models[k], p, 1e-12, 'waste k=' + k); near(r.wounds[2 * k], p, 1e-12, 'waste wounds=' + 2 * k); });
}
{ // Feel No Pain 5+: torrent, S8 v T4 (5/6), D2 v one W2 model: lost ~ Binomial(2, 2/3): destroyed 5/6 * 4/9
  const r = ev([W({ torrent:true, S:8, D:'2' })], [G({ W:2, fnp:5 })]);
  near(r.models[1], 5 / 6 * 4 / 9, 1e-12, 'fnp'); near(r.mean.wounds, 5 / 6 * 2 * 2 / 3, 1e-12, 'fnp wounds');
}
{ // re-roll hit rolls of 1, BS3+: 4/6 + 1/6*4/6; then S8 v T4 (5/6)
  const r = ev([W({ S:8 })], [G()], { rrHit:'1s' });
  near(r.models[1], (4 / 6 + 4 / 36) * 5 / 6, 1e-12, 'rr hit 1s');
  const r2 = ev([W({ S:8, skill:4 })], [G()], { rrHit:'all' });
  near(r2.models[1], 3 / 4 * 5 / 6, 1e-12, 'rr hit all');
}
{ // [TWIN-LINKED]: re-roll the wound roll; torrent, 4+ to wound: 3/4
  const r = ev([W({ torrent:true, twin:true })], [G()]);
  near(r.models[1], 3 / 4, 1e-12, 'twin');
}
{ // [BLAST]: A1 against 10 models: 1 + 2 attack dice (24.05); [BLAST 2] against 12: 1 + 4
  near(ev([W({ blast:1 })], [G({ n:10 })]).pools[0].attacks, 3, 1e-12, 'blast');
  near(ev([W({ blast:2, A:'3' })], [G({ n:12 })]).pools[0].attacks, 7, 1e-12, 'blast 2 (the rules example)');
}
{ // [MELTA 2]: D3+2 v one W5 model, torrent, S8 v T4: destroyed when the D3 is 3
  const r = ev([W({ torrent:true, S:8, D:'D3', melta:2 })], [G({ W:5 })]);
  near(r.models[1], 5 / 6 * 1 / 3, 1e-12, 'melta');
}
{ // [ANTI-X 4+] with [DEVASTATING WOUNDS]: S1 v T8 (6+), Sv2+: a 4+ is a critical wound, a mortal wound: 1/2
  const r = ev([W({ torrent:true, S:1, anti:4, dev:true })], [G({ T:8, Sv:2 })]);
  near(r.models[1], 1 / 2 + 0, 1e-12, 'anti dev');
}
{ // cover worsens BS by 1 (13.08): BS3+ → 4+; Stealth (24.33) the same; [IGNORES COVER] removes it unless Stealth (24.18 errata)
  const hit = (w, d) => ev([W(Object.assign({ S:8 }, w))], [G()], {}, d).models[1] / (5 / 6);
  near(hit({}, { cover:true }), 1 / 2, 1e-12, 'cover');
  near(hit({ ignoresCover:true }, { cover:true }), 2 / 3, 1e-12, 'ignores cover');
  near(hit({ ignoresCover:true }, { stealth:true }), 1 / 2, 1e-12, 'stealth beats ignores cover');
  near(hit({ melee:true }, { cover:true }), 2 / 3, 1e-12, 'no cover in melee');
  near(hit({ skill:6 }, { cover:true }), 1 / 6, 1e-12, 'BS 6+ stays 6+');
}
{ // 02.02.01: "Hit rolls and wound rolls can never be modified by more than -1 or +1. After all the cumulative modifiers to such a
  // roll have been calculated, if the total modifier would be: -2 or worse, it is changed to -1. +2 or better, it is changed to +1."
  // +2 to wound with 6+ needed (S2 v T4) → +1: 5+ (1/3); -3 to hit at 3+ → -1: 4+ (1/2); +3 to hit at 3+ → +1: 2+ (5/6)
  near(ev([W({ torrent:true, S:2 })], [G({ T:4 })], { woundMod:2 }).models[1], 1 / 3, 1e-12, 'cap: wound +2 is +1');
  near(ev([W({ S:8 })], [G()], { hitMod:-3 }).models[1], 1 / 2 * 5 / 6, 1e-12, 'cap: hit -3 is -1');
  near(ev([W({ S:8 })], [G()], { hitMod:3 }).models[1], 5 / 6 * 5 / 6, 1e-12, 'cap: hit +3 is +1');
  // the TOTAL of the unit's and the weapon's: +1 and +1 → +1; +1 and -2 → -1 (3+ → 4+); +2 and -1 → +1 (3+ → 2+)
  near(ev([W({ torrent:true, S:2, woundMod:1 })], [G({ T:4 })], { woundMod:1 }).models[1], 1 / 3, 1e-12, 'cap: wound +1 +1 is +1');
  near(ev([W({ S:8, hitMod:-2 })], [G()], { hitMod:1 }).models[1], 1 / 2 * 5 / 6, 1e-12, 'cap: hit +1 -2 is -1');
  near(ev([W({ S:8, hitMod:-1 })], [G()], { hitMod:2 }).models[1], 5 / 6 * 5 / 6, 1e-12, 'cap: hit +2 -1 is +1');
  { const s = C.summarize(ev([W({ hitMod:1, woundMod:-3 })], [G()], { hitMod:1 })).weapons[0];
    ok(s.hitMod === 1 && s.hitModRaw === 2 && s.woundMod === -1 && s.woundModRaw === -3, 'cap: the summary keeps the total and the capped value ' + JSON.stringify([s.hitMod, s.hitModRaw, s.woundMod, s.woundModRaw])); }
  // an unmodified 1 always fails at +1 even with BS 2+
  near(ev([W({ S:8, skill:2 })], [G()], { hitMod:1 }).models[1], 5 / 6 * 5 / 6, 1e-12, 'cap: unmodified 1 fails at +1');
  // save +1 with Sv4+ AP-1: 4+ again; invulnerable 4+ v AP-3 with Sv3+
  near(ev([W({ torrent:true, S:8, AP:-1 })], [G({ Sv:4 })], {}, { saveMod:1 }).models[1], 5 / 6 * 1 / 2, 1e-12, 'save mod');
  near(ev([W({ torrent:true, S:8, AP:-3 })], [G({ Sv:3, InSv:4 })]).models[1], 5 / 6 * 1 / 2, 1e-12, 'invuln');
}
{ // allocation order (05.03, 05.04): A = 1 model Sv2+, B = 1 model no save; 2 torrent S8 attacks (5/6 each)
  // order A,B: 1 wound: dies only on a 1 (1/6); 2 wounds: the lowest goes to A: a 1 (11/36) destroys A, then the other die
  // destroys B. order B,A: 1 wound destroys B; 2 wounds: B, then A only if both are 1s (1/36)
  const gr = [G({ name:'A', Sv:2 }), G({ name:'B' })], wp = [W({ count:2, torrent:true, S:8 })];
  const ab = ev(wp, gr, {}, { order:[0, 1] }), ba = ev(wp, gr, {}, { order:[1, 0] });
  near(ab.models[2], 25 / 36 * 11 / 36, 1e-12, 'order AB 2'); near(ab.models[1], 10 / 36 * 1 / 6, 1e-12, 'order AB 1');
  near(ba.models[2], 25 / 36 * 1 / 36, 1e-12, 'order BA 2'); near(ba.models[1], 10 / 36 + 25 / 36 * 35 / 36, 1e-12, 'order BA 1');
  const au = ev(wp, gr, {}, { order:'auto' }); ok(au.plan.order.join() === '0,1', 'auto order picks the 2+ save first');
}
{ // attached unit (19.02): bodyguard T4 + CHARACTER T6. Two torrent S4 weapons one after the other: the second wounds T6 on
  // 5+ once the bodyguard is gone. P(character destroyed) = 1/2 * 1/3
  const r = ev([W({ torrent:true }), W({ torrent:true })], [G({ T:4 }), G({ T:6, char:true })]);
  near(r.groups[1].gone, 1 / 6, 1e-12, 'bodyguard T then leader T');
}
{ // [PRECISION]: the CHARACTER group is the current group while it stands (24.28)
  const r = ev([W({ torrent:true, S:8, precision:true })], [G({ n:5 }), G({ char:true })]);
  near(r.groups[1].gone, 5 / 6, 1e-12, 'precision'); near(r.groups[0].lost, 0, 1e-12, 'precision spares the bodyguard');
}
{ // Command Re-roll (15.02) on a hit roll at 4+: 1/2 + 1/2*1/2; with "re-roll failed hits" there is nothing left to re-roll
  near(ev([W({ skill:4, S:8 })], [G()], { cr:{ w:0, step:'hit' } }).models[1], 3 / 4 * 5 / 6, 1e-12, 'CR hit');
  near(ev([W({ skill:4, S:8 })], [G()], { rrHit:'all', oneHit:'first' }).models[1], 3 / 4 * 5 / 6, 1e-12, 'one-die re-roll after re-roll all: nothing');
  // two attacks, re-roll one hit roll + CR on hits: both failed dice get one
  const two = ev([W({ count:2, skill:4, S:8 })], [G({ n:2 })], { oneHit:'first', cr:{ w:0, step:'hit' } });
  near(two.pools[0].hits, 2 * 3 / 4, 1e-12, 'one-hit + CR: two dice');
  // the defender's Command Re-roll on a 4+ save: fails 1/4
  near(ev([W({ torrent:true, S:8 })], [G({ Sv:4 })], {}, { cr:'first' }).models[1], 5 / 6 * 1 / 4, 1e-12, 'CR save');
  // CR on damage: D6 v W4: re-roll a 1-3: 1/2 + 1/2*1/2
  near(ev([W({ torrent:true, S:8, D:'D6' })], [G({ W:4 })], { cr:{ w:0, step:'dmg' } }).models[1], 5 / 6 * 3 / 4, 1e-12, 'CR damage');
  // CR on a wound roll, 4+: 3/4
  near(ev([W({ torrent:true })], [G()], { cr:{ w:0, step:'wound' } }).models[1], 3 / 4, 1e-12, 'CR wound');
}
{ // auto: the Command Re-roll goes where it helps most: a lascannon-ish wound roll rather than a lasgun's hit
  const r = ev([W({ name:'lasgun', count:10, S:3, AP:0 }), W({ name:'big', skill:4, S:12, AP:-3, D:'D6+1', torrent:false })], [G({ T:11, Sv:3, W:13 })], { cr:'auto' });
  ok(r.plan.cr.type === 'at' && r.plan.cr.w === 1, 'auto CR on the big gun: ' + JSON.stringify(r.plan.cr));
}
{ // total probability is 1 and wounds/models agree
  const r = ev([W({ count:8, A:'D6', skill:3, S:5, AP:-1, D:'D3', sustained:'1', lethal:true }), W({ count:2, A:'2', S:9, AP:-2, D:'D6', melta:2, dev:true })],
    [G({ n:5, W:3, Sv:3, fnp:6 }), G({ char:true, W:5, Sv:2, InSv:4, T:5 })], { rrHit:'1s', oneWound:'first', cr:'auto' }, { cr:'auto', order:'auto' });
  near(r.total, 1, 1e-9, 'total mass'); near(r.models.reduce((a, b) => a + b, 0), 1, 1e-9, 'models mass');
  console.log('  big case:', r.states, 'states,', r.runs, 'runs,', r.ms, 'ms; E models', r.mean.models.toFixed(4));
}

/* ---------- 1a. BS/WS modifiers, critical thresholds, [ANTI] with them, re-rolls of every non-critical ---------- */
{ // BS/WS improved (+) or worsened (-) by any amount, then 2+..6+ (02.02.01: "BS cannot be 1+ (or better) or 7+ (or worse)"; WS the same).
  // S8 v T4: 5/6 wound, one W1 model, no save
  const hit = (w, a, d) => ev([W(Object.assign({ S:8 }, w))], [G()], a, d).models[1] / (5 / 6);
  near(hit({ skill:4 }, { skillMod:1 }), 2 / 3, 1e-12, 'BS 4+ improved by 1: 3+');
  near(hit({ skill:3, skillMod:1 }, { skillMod:2 }), 5 / 6, 1e-12, 'BS 3+ improved by 3: 2+ (not 0+), an unmodified 1 fails');
  near(hit({ skill:5, skillMod:-1 }, { skillMod:-2 }), 1 / 6, 1e-12, 'BS 5+ worsened by 3: 6+ (not 8+)');
  near(hit({ skill:3, skillMod:-2 }, {}, { cover:true }), 1 / 6, 1e-12, 'BS 3+ worsened by 2 and by cover: 6+');
  near(hit({ skill:3, skillMod:-3 }, {}, { cover:true }), 1 / 6, 1e-12, 'BS 3+ worsened by 3 and by cover: 6+ (not 7+)');
  near(hit({ skill:4, skillMod:1 }, {}, { cover:true }), 1 / 2, 1e-12, 'BS 4+ improved by 1, worsened by cover: 4+');
  near(hit({ skill:2, melee:true }, { skillMod:2 }), 5 / 6, 1e-12, 'WS 2+ improved by 2: 2+');
  // BS and the hit modifier together: BS 4+ improved by 2 (2+), -2 to hit capped at -1: 3+
  near(hit({ skill:4, skillMod:2 }, { hitMod:-2 }), 2 / 3, 1e-12, 'BS improved by 2, hit -2 capped: 3+');
}
{ // critical hits on 5+ (a rule that says so) with [SUSTAINED HITS 1] and [LETHAL HITS]: BS 4+, S3 v T6 (6+), 10 W1 models, no save.
  // one attack: 5-6 (1/3) a critical hit: it wounds automatically and adds 1 hit, which wounds on 6 (1/6); 4 (1/6) a hit, wounds 1/6
  const r = ev([W({ skill:4, S:3, critHit:5, sustained:'1', lethal:true })], [G({ n:10, T:6 })]);
  near(r.pools[0].crits, 1 / 3, 1e-12, 'crit hit 5+: criticals'); near(r.pools[0].hits, 1 / 3 * 2 + 1 / 6, 1e-12, 'crit hit 5+: hits with Sustained Hits 1');
  near(r.models[2], 1 / 3 * 1 / 6, 1e-12, 'crit hit 5+, lethal + sustained: 2'); near(r.models[1], 1 / 3 * 5 / 6 + 1 / 6 * 1 / 6, 1e-12, 'crit hit 5+, lethal + sustained: 1');
  near(r.mean.models, 15 / 36, 1e-12, 'crit hit 5+, lethal + sustained: mean');
  // a critical hit is a hit whatever the BS (05.01.01 FAQ: "Does a 4+ hit? Yes"): BS 6+ with critical hits on 5+ hits on 5+
  near(ev([W({ skill:6, critHit:5 })], [G({ n:10 })]).pools[0].hits, 1 / 3, 1e-12, 'crit hit 5+ at BS 6+: 5+ hits');
  // ... and -1 to hit does not stop a critical: BS 5+ at -1 needs a modified 5 (an unmodified 6), but 5 is a critical
  near(ev([W({ skill:5, critHit:5 })], [G({ n:10 })], { hitMod:-1 }).pools[0].hits, 1 / 3, 1e-12, 'crit hit 5+ at -1');
  // an unmodified 1 always fails (05.01): critical hits on 2+ are 5/6 (Lethal Hits on, so criticals are counted apart)
  { const p = ev([W({ skill:4, critHit:2, lethal:true })], [G({ n:10 })]).pools[0]; near(p.hits, 5 / 6, 1e-12, 'crit hit 2+: hits'); near(p.crits, 5 / 6, 1e-12, 'crit hit 2+: a 1 fails'); }
  // out of range: 6. Lethal Hits, BS 4+, S1 v T8 (6+): a 6 wounds automatically (1/6), a 4-5 (1/3) wounds on a 6: 2/9
  near(ev([W({ skill:4, critHit:9, lethal:true, S:1 })], [G({ n:10, T:8 })]).pools[0].wounds, 1 / 6 + 1 / 3 * 1 / 6, 1e-12, 'crit hit 9: taken as 6');
}
{ // critical wounds on 5+ with [DEVASTATING WOUNDS]: torrent, S4 v T4 (4+), Sv 2+, D1, W1: 5-6 (1/3) a mortal wound, the model
  // destroyed; 4 (1/6) a wound, saved but on a 1 (1/6)
  const r = ev([W({ torrent:true, critWound:5, dev:true })], [G({ n:5, Sv:2 })]);
  near(r.pools[0].dev, 1 / 3, 1e-12, 'crit wound 5+: mortal wounds'); near(r.models[1], 1 / 3 + 1 / 36, 1e-12, 'crit wound 5+ dev: destroyed');
  // a critical wound is a wound whatever the S and T: S1 v T8 (6+) with critical wounds on 4+: 1/2
  near(ev([W({ torrent:true, S:1, critWound:4 })], [G({ T:8 })]).models[1], 1 / 2, 1e-12, 'crit wound 4+ at 6+ to wound');
}
{ // [ANTI-X Y+] with a critical-wound threshold: the lower of the two. Torrent S1 v T8 (6+), Sv 2+, Dev. Wounds, W1
  const f = w => ev([W(Object.assign({ torrent:true, S:1, dev:true }, w))], [G({ T:8, Sv:2 })]).models[1];
  near(f({ anti:4, critWound:5 }), 1 / 2, 1e-12, 'anti 4+ and crit wound 5+: 4+');
  near(f({ anti:5, critWound:3 }), 2 / 3, 1e-12, 'anti 5+ and crit wound 3+: 3+');
  near(f({ anti:6, critWound:6 }), 1 / 6, 1e-12, 'anti 6+ and crit wound 6+: 6+');
  near(f({ critWound:4 }), 1 / 2, 1e-12, 'no anti, crit wound 4+: 4+');
  near(f({ anti:2 }), 5 / 6, 1e-12, 'anti 2+: 2+ (a 1 fails)');
  ok(C.summarize(ev([W({ anti:4, critWound:5 })], [G()])).weapons[0].critWound === 4, 'summary: the critical wound used');
}
{ // re-roll every result that is not a critical ("non-crits"): BS 3+ with [SUSTAINED HITS 1], one attack:
  // critical 1/6 + 5/6 × 1/6 = 11/36; a normal hit 5/6 × 3/6 = 15/36; expected hits 15/36 + 2 × 11/36 = 37/36
  const p = ev([W({ sustained:'1' })], [G({ n:10 })], { rrHit:'crit' }).pools[0];
  near(p.crits, 11 / 36, 1e-12, 'non-crits re-rolled: critical hits'); near(p.hits, 37 / 36, 1e-12, 'non-crits re-rolled: hits');
  // the weapon's own setting over the unit's; a weapon that asks for the unit's takes it
  near(ev([W({ sustained:'1', rrHit:'none' })], [G({ n:10 })], { rrHit:'crit' }).pools[0].crits, 1 / 6, 1e-12, 'non-crits: weapon override none');
  near(ev([W({ sustained:'1', rrHit:'unit' })], [G({ n:10 })], { rrHit:'crit' }).pools[0].crits, 11 / 36, 1e-12, 'non-crits: weapon takes the unit\'s');
  near(ev([W({ sustained:'1', rrHit:'crit' })], [G({ n:10 })]).pools[0].crits, 11 / 36, 1e-12, 'non-crits: the weapon\'s own');
  // wound rolls with Dev. Wounds: torrent S4 v T4, Sv 2+, W1: critical 11/36 (a mortal wound); normal 5/6 × 2/6 = 10/36, saved but on a 1
  const r = ev([W({ torrent:true, dev:true })], [G({ Sv:2 })], { rrWound:'crit' });
  near(r.pools[0].dev, 11 / 36, 1e-12, 'non-crits re-rolled: critical wounds'); near(r.models[1], 11 / 36 + 10 / 36 / 6, 1e-12, 'non-crits re-rolled: dev destroyed');
  // with Twin-linked: the re-roll asked for (every non-critical) stands
  near(ev([W({ torrent:true, dev:true, twin:true, rrWound:'crit' })], [G({ Sv:2 })]).pools[0].dev, 11 / 36, 1e-12, 'non-crits with Twin-linked');
  // with a critical threshold of 5+: critical 1/3 + 2/3 × 1/3 = 5/9 on hits
  near(ev([W({ critHit:5, lethal:true })], [G({ n:10 })], { rrHit:'crit' }).pools[0].crits, 5 / 9, 1e-12, 'non-crits with crit hits 5+');
  // fishing costs normal hits: BS 4+, one attack: 1/6 + 5/6 × 1/2 = 7/12 (3/4 when re-rolling fails only); and nothing is left for
  // "re-roll one hit roll": every die but a critical has been re-rolled already (01.05.02)
  near(ev([W({ skill:4 })], [G({ n:10 })], { rrHit:'crit' }).pools[0].hits, 7 / 12, 1e-12, 'non-crits: BS 4+ hits');
  near(ev([W({ skill:4 })], [G({ n:10 })], { rrHit:'crit', oneHit:'first' }).pools[0].hits, 7 / 12, 1e-12, 'non-crits then one hit roll: nothing');
}

/* ---------- 1b. carried over from the retired engine's test (verify/calc-test.js): the same inputs, the values worked out by hand ---------- */
{ const P = (weapons, groups, att, def) => ev(weapons, groups, att, def).pools[0], BIG = [G({ n:100, W:1 })];
  // 20 bolter shots, BS 3+, S4 vs T4 (4+), Sv 3+ vs AP 0 (1-2 fail): 20 × 2/3 × 1/2 × 1/3
  near(P([W({ count:10, A:'2' })], [G({ n:10, W:2, Sv:3 })]).unsaved, 20 * 2 / 3 / 2 / 3, 1e-9, 'carried: bolters: unsaved');
  // [LETHAL HITS]: 20 attacks at 4+ vs T8 (6+): 10/3 critical hits wound automatically, the other 20/3 hits wound on a 6
  near(P([W({ count:20, skill:4, lethal:true })], [G({ n:20, W:10, T:8 })]).wounds, 20 / 6 + 20 / 3 / 6, 1e-9, 'carried: lethal hits: wounds');
  // [SUSTAINED HITS 1]: 30 attacks at 4+: 15 hits + 5 extra
  near(P([W({ count:30, skill:4, sustained:'1' })], BIG).hits, 20, 1e-9, 'carried: sustained hits 1: hits');
  // [SUSTAINED HITS D3]: 30 attacks at 4+: 15 hits + 5 × 2
  near(P([W({ count:30, skill:4, sustained:'D3' })], BIG).hits, 25, 1e-9, 'carried: sustained hits D3: hits');
  // [TORRENT] + [DEVASTATING WOUNDS], S4 vs T4: 36 hits, 6 critical wounds become mortal wounds, 12 normal wounds vs Sv 2+ (1/6 fail)
  { const p = P([W({ count:36, D:'2', torrent:true, dev:true })], [G({ n:60, W:10, Sv:2 })]); near(p.dev, 6, 1e-9, 'carried: devastating wounds: mortals'); near(p.unsaved, 2, 1e-9, 'carried: devastating wounds: unsaved'); }
  // [TWIN-LINKED]: re-roll the wound roll: 1/2 + 1/2 × 1/2 of 60 torrent hits
  near(P([W({ count:60, torrent:true, twin:true })], BIG).wounds, 45, 1e-9, 'carried: twin-linked: wounds');
  // [TWIN-LINKED] + [DEVASTATING WOUNDS]: a failed wound roll re-rolled can still be a 6: 60 × (1/6 + 1/2 × 1/6)
  near(P([W({ count:60, torrent:true, twin:true, dev:true })], [G({ n:60, W:10, Sv:2 })]).dev, 15, 1e-9, 'carried: twin-linked + devastating wounds: mortals');
  // [ANTI-VEHICLE 4+] + [DEVASTATING WOUNDS] vs a VEHICLE (Anti ticked: the target has the keyword), S4 vs T8: 4+ is critical (30 mortals)
  near(P([W({ count:60, torrent:true, anti:4, dev:true })], [G({ n:60, W:10, T:8 })]).dev, 30, 1e-9, 'carried: anti + devastating: mortals');
  // Feel No Pain 5+: 6 torrent hits at S8 vs T4 (2+), no save, one W60 model: 5 wounds, 2/3 of them lost
  near(ev([W({ count:6, torrent:true, S:8 })], [G({ W:60, fnp:5 })]).mean.wounds, 5 * 2 / 3, 1e-9, 'carried: feel no pain 5+: lost');
  // -1 Damage cannot take D 1 below 1
  near(ev([W({ count:6, torrent:true, S:8 })], [G({ W:60 })], {}, { dMinus:true }).mean.wounds, 5, 1e-9, 'carried: -1 D on D1: lost');
  // [MELTA 2] within half range: D D6+2 (5.5 on average) per unsaved attack; 6 torrent hits, S8 vs T4: 5 wounds
  near(ev([W({ count:6, torrent:true, S:8, D:'D6', melta:2 })], [G({ W:60 })]).mean.wounds, 5 * 5.5, 1e-9, 'carried: melta 2 at half range: lost');
  // [BLAST 2], A3, 12 models in the target: 3 + 2 × 2 attack dice (the Core Rules' example)
  near(P([W({ A:'3', blast:2 })], [G({ n:12, W:10 })]).attacks, 7, 1e-9, 'carried: blast 2 vs 12 models: attacks');
  // the benefit of cover worsens BS by 1: 60 attacks at 4+ hit on 5+
  near(P([W({ count:60, skill:4 })], BIG, {}, { cover:true }).hits, 20, 1e-9, 'carried: cover: hits');
  // ... but BS cannot be 7+ or worse: a 6+ weapon in cover still hits on 6s
  near(P([W({ count:60, skill:6 })], BIG, {}, { cover:true }).hits, 10, 1e-9, 'carried: cover on a 6+ weapon: hits');
  // ... and not for melee attacks (13.08: ranged attacks)
  near(P([W({ count:60, skill:4, melee:true })], BIG, {}, { cover:true }).hits, 30, 1e-9, 'carried: cover, melee: hits');
  // [IGNORES COVER] attacks keep their BS in cover
  near(P([W({ count:60, skill:4, ignoresCover:true })], BIG, {}, { cover:true }).hits, 30, 1e-9, 'carried: ignores cover: hits');
  // ... but not against a unit with Stealth (24.18, GW's rules site 9 Dec 2026: "If that unit has Stealth, [Ignores Cover] has no effect.")
  near(P([W({ count:60, skill:4, ignoresCover:true })], BIG, {}, { cover:true, stealth:true }).hits, 20, 1e-9, 'carried: ignores cover vs Stealth: hits');
  near(P([W({ count:60, skill:4 })], BIG, {}, { cover:true, stealth:true }).hits, 20, 1e-9, 'carried: Stealth without ignores cover: hits');
  // +1 to hit on 4+: 3+; +2 to hit on 3+ is +1 (02.02.01): 2+, an unmodified 1 still fails
  near(P([W({ count:60, skill:4 })], BIG, { hitMod:1 }).hits, 40, 1e-9, 'carried: +1 to hit: hits');
  near(P([W({ count:60, skill:3 })], BIG, { hitMod:2 }).hits, 50, 1e-9, 'carried: +2 to hit on 3+ (capped at +1): hits');
  // -1 to hit (a Damaged band, by hand): 4+ hits on 5+
  near(P([W({ count:60, skill:4 })], BIG, { hitMod:-1 }).hits, 20, 1e-9, 'carried: damaged -1: hits');
  // +1 to wound: S4 vs T4 on 3+
  near(P([W({ count:60, torrent:true })], BIG, { woundMod:1 }).wounds, 40, 1e-9, 'carried: wound +1: wounds');
  // re-roll hit rolls of 1 at 4+: 1/2 + 1/6 × 1/2; re-roll failed hit rolls: 3/4; the same for wound rolls
  near(P([W({ count:60, skill:4 })], BIG, { rrHit:'1s' }).hits, 60 * (0.5 + 1 / 12), 1e-9, 'carried: re-roll 1s to hit: hits');
  near(P([W({ count:60, skill:4 })], BIG, { rrHit:'all' }).hits, 45, 1e-9, 'carried: re-roll hit rolls: hits');
  near(P([W({ count:60, torrent:true })], BIG, { rrWound:'1s' }).wounds, 60 * (0.5 + 1 / 12), 1e-9, 'carried: re-roll 1s to wound: wounds');
  near(P([W({ count:60, torrent:true })], BIG, { rrWound:'all' }).wounds, 45, 1e-9, 'carried: re-roll wound rolls: wounds');
  // one attack at 4+ with "re-roll one hit roll": 1/2 + 1/2 × 1/2; the same for one wound roll
  near(P([W({ skill:4 })], BIG, { oneHit:'first' }).hits, 0.75, 1e-9, 'carried: re-roll one hit roll: hits');
  near(P([W({ torrent:true })], BIG, { oneWound:'first' }).wounds, 0.75, 1e-9, 'carried: re-roll one wound roll: wounds');
  // the Command Re-roll on a damage roll of D6 (5 of 6 hits wound at S8 vs T4), re-rolled below average: 1/2 × 5 + 1/2 × 3.5
  near(ev([W({ torrent:true, S:8, D:'D6' })], [G({ W:60 })], { cr:{ w:0, step:'dmg' } }).mean.wounds, (0.5 * 5 + 0.5 * 3.5) * 5 / 6, 1e-9, 'carried: command re-roll on damage: lost');
  // the invulnerable save is used when better: Sv 3+ vs AP -4 fails, InSv 4+ saves half of 50 wounds
  near(P([W({ count:60, torrent:true, S:8, AP:-4 })], [G({ n:60, W:10, Sv:3, InSv:4 })]).unsaved, 25, 1e-9, 'carried: invulnerable save: unsaved');
  // excess damage is lost: 12 D3 hits that always get through on W1 models destroy 12 × 5/6 of 20
  near(ev([W({ count:12, torrent:true, S:8, D:'3' })], [G({ n:20, T:1 })]).mean.models, 12 * 5 / 6, 1e-9, 'carried: excess damage lost: destroyed');
  // allocation: the defender's better order (Best): 6 torrent S8 hits at 5 Sv 6+ and 10 Sv 2+ W1 models: every wound to a Sv 2+ model
  near(ev([W({ count:6, torrent:true, S:8 })], [G({ n:5, Sv:6 }), G({ n:10, Sv:2 })], {}, { order:'auto' }).mean.models, 6 * 5 / 6 / 6, 1e-9, 'carried: allocation: the defender\'s better order');
  // allocation: the CHARACTER last: 3 torrent D3 hits at a W3 CHARACTER listed first and 5 W1 models: each a W1 model, 1 wound each
  near(ev([W({ count:3, torrent:true, S:8, D:'3' })], [G({ char:true, W:3 }), G({ n:5 })]).mean.wounds, 3 * 5 / 6, 1e-9, 'carried: allocation: character last');
}

/* ---------- 1c. the page's contract: its toggles are true/false (review calc-1219|dminus-ignored: −1 Damage passed as true counted as 0) ---------- */
{ const W2 = W({ torrent:true, S:8, AP:-4, D:'2' }), G2 = [G({ n:5, W:2 })];
  // D2 at W2 models, 5/6 wound: −1 Damage makes it D1: wounds lost 5/3 → 5/6
  near(ev([W2], G2, {}, { dMinus:false }).mean.wounds, 5 / 3, 1e-12, 'contract: −1 Damage false');
  near(ev([W2], G2, {}, { dMinus:true }).mean.wounds, 5 / 6, 1e-12, 'contract: −1 Damage true (the page\'s chip)');
  near(ev([W2], G2, {}, { dMinus:1 }).mean.wounds, 5 / 6, 1e-12, 'contract: −1 Damage 1');
  // every toggle the page passes as true/false counts as on: Blast (one more attack per 5 models), cover, Stealth, Lethal, Twin-linked
  near(ev([W({ A:'3', blast:true })], [G({ n:10, W:10 })]).pools[0].attacks, 5, 1e-12, 'contract: Blast true');
  near(ev([W({ count:60, skill:4 })], [G({ n:100 })], {}, { cover:true }).pools[0].hits, 20, 1e-9, 'contract: cover true');
  near(ev([W({ count:60, skill:4 })], [G({ n:100 })], {}, { stealth:true }).pools[0].hits, 20, 1e-9, 'contract: Stealth true');
  near(ev([W({ count:60, torrent:true, twin:true })], [G({ n:100 })]).pools[0].wounds, 45, 1e-9, 'contract: Twin-linked true');
  // a number given as text, as a select gives it: the same as the number
  near(ev([W({ count:6, torrent:true, S:'8' })], [G({ n:10 })], { woundMod:'0' }, { saveMod:'0' }).pools[0].wounds, 5, 1e-9, 'contract: numbers as text');
  // the fields the page sends since 21 Dec 2026: critHit, critWound, skillMod (unit and weapon), the re-roll mode 'crit'; as numbers or text
  near(ev([W({ skill:4, critHit:'5', lethal:true })], [G({ n:10 })]).pools[0].crits, 1 / 3, 1e-12, 'contract: critHit as text');
  near(ev([W({ torrent:true, S:1, critWound:5 })], [G({ T:8 })]).pools[0].wounds, 1 / 3, 1e-12, 'contract: critWound');
  near(ev([W({ count:60, skill:4, skillMod:'1' })], [G({ n:100 })], { skillMod:0 }).pools[0].hits, 40, 1e-9, 'contract: skillMod as text');
  near(ev([W({ skill:4, lethal:true, rrHit:'unit' })], [G({ n:10 })], { rrHit:'crit' }).pools[0].crits, 11 / 36, 1e-12, 'contract: re-roll non-crits, the unit\'s');
  near(ev([W({ skill:4, rrHit:'often' })], [G({ n:10 })]).pools[0].hits, 1 / 2, 1e-12, 'contract: an unknown re-roll mode is none');
  // A and D on the page: two wheels each (app.html MH_PD, MH_PFLAT, MH_PPLUS): dice —, D3, D6, 2D3, 2D6, 3D3, 3D6, 4D6, 5D6, 6D6 and a
  // number: with no dice the value (A 1-40, D 1-20), with dice +0…+10. Every value they make, as the page writes it (diceText): parses back
  // to itself, and as A and as D gives the exact mean (n × 2 or 3.5 + k; a flat number itself)
  { const bad = []; let n0 = 0;
    const PD = [[0, 0], [1, 3], [1, 6], [2, 3], [2, 6], [3, 3], [3, 6], [4, 6], [5, 6], [6, 6]];
    for(const [n, f] of PD) for(const k of n ? Array.from({ length:11 }, (x, i) => i) : Array.from({ length:40 }, (x, i) => i + 1)){
      n0++;
      const t = C.diceText({ n, f, k }), d = C.parseDice(t), m = n * (f === 3 ? 2 : 3.5) + k;
      if(!d || d.n !== n || (n && d.f !== f) || d.k !== k || C.diceText(d) !== t){ bad.push(t); continue; }
      const p = ev([W({ torrent:true, S:8, A:t, D:(n || k <= 20) ? t : '1' })], [G({ n:300, W:400, T:4 })]), sm = C.summarize(p).weapons[0];
      if(Math.abs(p.pools[0].attacks - m) > 1e-9 || ((n || k <= 20) && Math.abs(sm.dmgMean - m) > 1e-9)) bad.push(t + ' mean');
    }
    ok(!bad.length && n0 === 9 * 11 + 40, 'A/D wheels: all ' + n0 + ' values parse and give their mean: ' + bad.join(', ')); }
  // values kept from an earlier screen that the wheels show as they are: 5D3, D6-1, D3+12 parse to themselves and their mean
  // A never less than 1 (02.02.01: "A cannot be less than 1"), each roll: D6-1 is 1, 1, 2, 3, 4, 5 attacks: 16/6; D3-1 is 1, 1, 2: one
  // model, torrent, S8 v T4 (2+: 5/6), no save, W1: 1 attack (2/3) or 2 (1/3): none destroyed 2/3 × 1/6 + 1/3 × 1/36 = 13/108, two 1/3 × 25/36
  near(ev([W({ torrent:true, S:8, A:'D6-1' })], [G({ n:10 })]).pools[0].attacks, 16 / 6, 1e-12, 'A D6-1: at least 1 attack per roll');
  { const r = ev([W({ torrent:true, S:8, A:'D3-1' })], [G({ n:10 })]);
    near(r.models[0], 13 / 108, 1e-12, 'A D3-1: none'); near(r.models[2], 25 / 108, 1e-12, 'A D3-1: two'); near(r.models[1], 70 / 108, 1e-12, 'A D3-1: one');
    near(ev([W({ torrent:true, S:8, A:'D3-1', count:3 })], [G({ n:10 })]).pools[0].attacks, 3 * 4 / 3, 1e-12, 'A D3-1, 3 models: each roll at least 1'); }
  // (as D: D never less than 1, 02.02.01, so D6-1 is 1, 1, 2, 3, 4, 5: 16/6)
  for(const [t, m] of [['5D3', 10], ['D6-1', 16 / 6], ['D3+12', 14]]){ const d = C.parseDice(t); ok(d && C.diceText(d) === t, 'kept value parses: ' + t);
    near(C.summarize(ev([W({ torrent:true, S:8, D:t })], [G({ n:3, W:40, T:4 })])).weapons[0].dmgMean, m, 1e-9, 'kept value as D: ' + t); }
}

/* ---------- 2. brute force ---------- */
function rng(seed){ let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function sim(input, plan, N, seed){
  const R = rng(seed), d6 = () => 1 + Math.floor(R() * 6);
  const dice = s => { s = String(s).toUpperCase(); const m = /^(\d*)D(3|6)([+-]\d+)?$/.exec(s); if(!m) return () => +s;
    const n = +(m[1] || 1), f = +m[2], k = +(m[3] || 0); return () => { let t = k; for(let i = 0; i < n; i++) t += f === 3 ? Math.ceil(d6() / 2) : d6(); return Math.max(0, t); }; };
  const D = input.defender, A = input.attacker || {};
  const gs = D.groups.map(g => ({ n:g.char ? 1 : (g.n || 1), W:g.W || 1, T:g.T || 4, Sv:g.Sv >= 2 && g.Sv <= 6 ? g.Sv : 7, Inv:g.InSv >= 2 && g.InSv <= 6 ? g.InSv : 7,
    fnp:g.fnp >= 2 && g.fnp <= 6 ? g.fnp : 7, fnpM:g.fnpM >= 2 && g.fnpM <= 6 ? g.fnpM : 7, char:!!g.char }));
  const total = gs.reduce((t, g) => t + g.n, 0);
  const order = plan.order, oNC = order.filter(i => !gs[i].char), oC = order.filter(i => gs[i].char);
  const precT = gs.findIndex(g => g.char);
  const al = (pl, k, step) => pl && (pl.type === 'first' || (pl.type === 'at' && pl.w === k && (!step || !pl.step || pl.step === step)));
  const hist = new Array(total + 1).fill(0); let sumW = 0;
  for(let t = 0; t < N; t++){
    const models = gs.map(g => new Array(g.n).fill(g.W));
    let cr = plan.cr.type !== 'off', def = plan.def.type !== 'off', oh = plan.oh.type !== 'off', ow = plan.ow.type !== 'off';
    const alive = i => models[i].some(w => w > 0), wounded = i => models[i].some(w => w > 0 && w < gs[i].W);
    const cur = (prec) => { if(prec && precT >= 0 && alive(precT)) return precT;
      for(const L of [oNC, oC]){ const w = L.find(i => wounded(i)); if(w !== undefined) return w; const a = L.find(i => alive(i)); if(a !== undefined) return a; } return -1; };
    const modelIn = i => { let j = models[i].findIndex(w => w > 0 && w < gs[i].W); if(j < 0) j = models[i].findIndex(w => w > 0); return j; };
    const unitT = () => { let tt = 0; gs.forEach((g, i) => { if(!g.char && alive(i)) tt = Math.max(tt, g.T); }); if(!tt) gs.forEach((g, i) => { if(alive(i)) tt = Math.max(tt, g.T); }); return tt; };
    input.weapons.forEach((w, k) => {
      if(cur(false) < 0) return;
      const ranged = !w.melee, cover = ranged && (D.cover || D.stealth) && !(w.ignoresCover && !D.stealth);
      const bs = Math.min(6, Math.max(2, (w.skill || 3) - (A.skillMod || 0) - (w.skillMod || 0) + (cover ? 1 : 0)));
      const cap = v => Math.max(-1, Math.min(1, v));
      const hm = cap((A.hitMod || 0) + (w.hitMod || 0)), wm = cap((A.woundMod || 0) + (w.woundMod || 0));
      const own = (x, u) => x && x !== 'unit' ? x : (u || 'none');
      const rrH = own(w.rrHit, A.rrHit), rrW0 = own(w.rrWound, A.rrWound), rrW = rrW0 === 'crit' ? 'crit' : w.twin ? 'all' : rrW0;
      const cH = w.critHit >= 2 && w.critHit <= 6 ? w.critHit : 6;
      const again = (rr, o, x) => rr === 'crit' ? o !== 'C' : o === 'F' && (rr === 'all' || (rr === '1s' && x === 1));
      let n = 0; const aR = dice(w.A || 1); for(let i = 0; i < (w.count || 1); i++) n += Math.max(1, aR()) + (w.blast ? Math.floor(total / 5) * w.blast : 0);
      // hit rolls
      const hitF = x => x === 1 ? 'F' : x >= cH ? 'C' : x + hm >= bs ? 'S' : 'F';
      let hd = [];
      for(let i = 0; i < n; i++){
        if(w.torrent){ hd.push({ o:'S', rr:true }); continue; }
        let x = d6(), o = hitF(x), rr = false;
        if(again(rrH, o, x)){ x = d6(); o = hitF(x); rr = true; }
        hd.push({ o, rr });
      }
      if(!w.torrent){
        if(oh && al(plan.oh, k)){ const d = hd.find(d => d.o === 'F' && !d.rr); if(d){ d.o = hitF(d6()); d.rr = true; oh = false; } }
        if(cr && al(plan.cr, k, 'hit')){ const d = hd.find(d => d.o === 'F' && !d.rr); if(d){ d.o = hitF(d6()); d.rr = true; cr = false; } }
      }
      let wd = 0, auto = 0; const sus = w.sustained ? dice(w.sustained) : null;
      for(const d of hd){ if(d.o === 'F') continue; if(d.o === 'C' && w.lethal) auto++; else wd++; if(d.o === 'C' && sus) wd += sus(); }
      // wound rolls
      const T = unitT(), S = w.S || 4, need = S >= 2 * T ? 2 : S > T ? 3 : S === T ? 4 : 2 * S <= T ? 6 : 5, crit = Math.min(w.anti >= 2 ? w.anti : 6, w.critWound >= 2 && w.critWound <= 6 ? w.critWound : 6);
      const wF = x => x === 1 ? 'F' : x >= crit ? 'C' : x + wm >= need ? 'S' : 'F';
      const wdd = [];
      for(let i = 0; i < wd; i++){ let x = d6(), o = wF(x), rr = false; if(again(rrW, o, x)){ o = wF(d6()); rr = true; } wdd.push({ o, rr }); }
      if(ow && al(plan.ow, k)){ const d = wdd.find(d => d.o === 'F' && !d.rr); if(d){ d.o = wF(d6()); d.rr = true; ow = false; } }
      if(cr && al(plan.cr, k, 'wound')){ const d = wdd.find(d => d.o === 'F' && !d.rr); if(d){ d.o = wF(d6()); d.rr = true; cr = false; } }
      let normal = auto, devc = 0;
      for(const d of wdd){ if(d.o === 'F') continue; if(d.o === 'C' && w.dev) devc++; else normal++; }
      // damage: the roll, melta, -1 Damage, at least 1; the CR policy
      const dR = dice(w.D || 1), dm = D.dMinus ? 1 : 0, mel = w.melta || 0;
      const dExpr = String(w.D || 1).toUpperCase(), rnd = /D/.test(dExpr);
      const fin = v => Math.max(1, v + mel - dm);
      let dmax = 0, dmean = 0; { const m = /^(\d*)D(3|6)([+-]\d+)?$/.exec(dExpr); if(m){ // exact mean/max of the final value by enumeration
          const nn = +(m[1] || 1), f = +m[2], kk = +(m[3] || 0); let dist = new Map([[0, 1]]);
          for(let i = 0; i < nn; i++){ const nd = new Map(); for(const [v, p] of dist) for(let x = 1; x <= f; x++) nd.set(v + x, (nd.get(v + x) || 0) + p / f); dist = nd; }
          for(const [v, p] of dist){ const fv = fin(Math.max(0, v + kk)); dmean += fv * p; dmax = Math.max(dmax, fv); } } else { dmax = dmean = fin(+dExpr); } }
      const rollD = (wleft) => { let d = fin(dR()); if(cr && rnd && al(plan.cr, k, 'dmg') && (dmax >= wleft ? d < wleft : d < dmean - 1e-9)){ d = fin(dR()); cr = false; } return d; };
      const hurt = (g, d, fnp) => { const j = modelIn(g); for(let i = 0; i < d && models[g][j] > 0; i++){ if(fnp <= 6 && d6() >= fnp) continue; models[g][j]--; } };
      const fails = (g, v) => { if(v === 1) return true; const r = v + (D.saveMod || 0); if(gs[g].Inv <= 6 && r >= gs[g].Inv) return false; if(gs[g].Sv <= 6 && r + (w.AP || 0) >= gs[g].Sv) return false; return true; };
      // saves: all rolled together, lowest first (05.03, 05.04)
      const sv = []; for(let i = 0; i < normal; i++) sv.push(d6()); sv.sort((a, b) => a - b);
      if(def && al(plan.def, k) && sv.length){ const g = cur(w.precision); if(g >= 0 && fails(g, sv[0])){ sv[0] = d6(); sv.sort((a, b) => a - b); def = false; } }
      for(const v of sv){ const g = cur(w.precision); if(g < 0) break; if(!fails(g, v)) continue; const j = modelIn(g); hurt(g, rollD(models[g][j]), gs[g].fnp); }
      for(let i = 0; i < devc; i++){ const g = cur(w.precision); if(g < 0) break; const j = modelIn(g); hurt(g, rollD(models[g][j]), Math.min(gs[g].fnp, gs[g].fnpM)); }
    });
    let dead = 0, lost = 0; gs.forEach((g, i) => models[i].forEach(x => { if(x <= 0) dead++; lost += g.W - Math.max(0, x); }));
    hist[dead]++; sumW += lost;
  }
  return { p:hist.map(h => h / N), wounds:sumW / N };
}
function cross(name, input, N){
  const r = C.evaluate(input), s = sim(input, r.plan, N, 12345);
  let worst = 0;
  r.models.forEach((p, k) => { const se = Math.sqrt(Math.max(p * (1 - p), 1e-6) / N); const z = Math.abs(p - s.p[k]) / se; worst = Math.max(worst, z);
    if(z > 4.5) { fail++; console.log('FAIL', name, 'k=' + k, 'exact', p.toFixed(5), 'sim', s.p[k].toFixed(5), 'z', z.toFixed(2)); } else pass++; });
  const relW = Math.abs(r.mean.wounds - s.wounds) / Math.max(1, r.mean.wounds);
  if(relW > 0.01){ fail++; console.log('FAIL', name, 'wounds exact', r.mean.wounds, 'sim', s.wounds); } else pass++;
  console.log('  ' + name + ': E[models] exact ' + r.mean.models.toFixed(4) + ' sim ' + s.p.reduce((a, p, k) => a + k * p, 0).toFixed(4) + ', E[wounds] ' + r.mean.wounds.toFixed(3) + ' / ' + s.wounds.toFixed(3) +
    ', worst z ' + worst.toFixed(2) + ', plan ' + JSON.stringify({ cr:r.plan.cr, def:r.plan.def, oh:r.plan.oh, ow:r.plan.ow, order:r.plan.order }) + ', ' + r.ms + ' ms');
}
const N = 200000;
cross('boyz v marines', { weapons:[W({ count:10, A:'3', skill:3, S:4, AP:-1, D:'1', sustained:'1' }), W({ name:'klaw', A:'3', skill:3, S:9, AP:-2, D:'2' })],
  attacker:{ rrHit:'1s', oneWound:'first' }, defender:{ groups:[G({ n:5, W:2, Sv:3 }), G({ char:true, W:5, Sv:3, InSv:4, T:4, fnp:6 })] } }, N);
cross('random D, FNP, CR dmg auto', { weapons:[W({ count:3, A:'D6', skill:4, S:6, AP:-1, D:'D3', torrent:false, lethal:true }), W({ A:'1', skill:3, S:9, AP:-4, D:'D6', melta:2 })],
  attacker:{ cr:'auto' }, defender:{ groups:[G({ n:6, W:3, T:5, Sv:4, fnp:5 })], dMinus:1, cr:'auto' } }, N);
cross('mixed groups, order and saves', { weapons:[W({ count:12, A:'1', skill:3, S:4, AP:-1, D:'1' }), W({ count:2, A:'2', skill:3, S:6, AP:-2, D:'2', dev:true, anti:5 })],
  attacker:{ rrWound:'1s' }, defender:{ groups:[G({ n:4, W:1, Sv:5 }), G({ n:3, W:2, Sv:3, InSv:5, T:4 }), G({ char:true, W:4, Sv:2, InSv:4, fnp:6, fnpM:5 })], order:'auto', cr:'first' } }, N);
cross('precision dev + twin + cover', { weapons:[W({ count:4, A:'2', skill:3, S:5, AP:-1, D:'D3', precision:true, dev:true, twin:true }), W({ count:5, A:'1', skill:4, S:4, D:'1', blast:1 })],
  attacker:{ hitMod:-1, oneHit:'first', cr:'first' }, defender:{ groups:[G({ n:9, W:1, Sv:5, T:3 }), G({ char:true, W:4, T:4, Sv:3, InSv:5 })], cover:true } }, N);
cross('sustained D3, re-roll all, save +1, torrent', { weapons:[W({ count:6, A:'2', skill:4, S:3, AP:0, D:'1', sustained:'D3' }), W({ count:2, A:'D3', torrent:true, S:5, AP:-1, D:'1', ignoresCover:true })],
  attacker:{ rrHit:'all', rrWound:'all', woundMod:1 }, defender:{ groups:[G({ n:10, W:1, T:3, Sv:6 })], saveMod:1, stealth:true, cr:{ w:0 } } }, N);
cross('vehicle, big damage, CR everywhere', { weapons:[W({ count:2, A:'1', skill:3, S:14, AP:-3, D:'D6+1', twin:true }), W({ count:2, A:'D6', skill:4, S:9, AP:-2, D:'3', sustained:'1', lethal:true, dev:true })],
  attacker:{ cr:'auto', oneHit:'auto' }, defender:{ groups:[G({ n:2, W:12, T:10, Sv:3, InSv:5 })], cr:'auto' } }, N);
cross('crit thresholds, anti, non-crit re-rolls, capped modifiers, BS modifiers', { weapons:[W({ count:5, A:'2', skill:4, S:4, AP:-1, D:'1', critHit:5, sustained:'1', lethal:true, hitMod:1, skillMod:-1 }),
    W({ count:3, A:'2', skill:3, S:5, AP:-2, D:'2', critWound:5, anti:4, dev:true, rrWound:'1s' }), W({ count:2, A:'D3', skill:3, S:6, AP:0, D:'D3', rrHit:'all', critWound:5, dev:true, twin:true })],
  attacker:{ hitMod:2, woundMod:-3, skillMod:1, rrHit:'crit', rrWound:'crit', oneHit:'first', cr:'auto' }, defender:{ groups:[G({ n:8, W:1, T:4, Sv:4 }), G({ char:true, W:4, T:5, Sv:3, InSv:4 })], cover:true, cr:'first' } }, N);
cross('non-crit wound re-rolls with one-die re-rolls', { weapons:[W({ count:10, A:'1', skill:3, S:4, AP:-1, D:'1', critWound:4, dev:true }), W({ count:4, A:'1', skill:4, S:8, AP:-2, D:'D6', critHit:4, lethal:true, woundMod:1 })],
  attacker:{ rrWound:'crit', oneWound:'first', oneHit:'first', hitMod:-2 }, defender:{ groups:[G({ n:6, W:2, T:5, Sv:3, fnp:6 })] } }, N);

log0('calc: ' + (fail ? fail + ' FAILED, ' + pass + ' passed' : 'all ' + pass + ' checks passed') + ' (calc2.js: hand-worked exact cases, the retired engine\'s cases that apply, the page\'s contract, distributions against a dice simulation)');
for(const l of LOG) log0(l);
process.exit(fail ? 1 : 0);
