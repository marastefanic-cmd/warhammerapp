/* verify/catalog-armies.js: what a phone import can place beyond the owner's lists, as lists the gate checks like the owner's. These lists
   are no part of the app (data.js ARMIES): verify/effects-migrate.js reads their sources into BOXES, verify/lines.js holds their placed
   lines to their summaries, as for the owner's lists, so an imported unit's sheet is complete.
   - a faction whose catalogue is read (its AI layers written: the catalogue file's aiRead, docs/catalog.md): for each detachment of the
     faction, one list with every datasheet of the faction once (GW's default wargear: its rows as DATASHEETS has them), each ability a rule
     of that detachment gives its units (builder.js ruleAbilities, as an import gets them), and each enhancement of the detachment on a
     CHARACTER its words allow;
   - every other catalogued faction (verify/sources/catalog): for each of its read detachments (no aiStatus: one a list of the owner's
     uses, or one read without a list, below), one list with each enhancement of it that no list of the owner's holds, on a datasheet of the faction a list holds (a read
     row), the first CHARACTER (not EPIC HERO) its words allow, with the abilities the detachment's rules give it (its own abilities are
     the owner's lists' to place, as their units have them). So an enhancement of a detachment the app has read is readable
     (its boxes, its summary) whether or not a list holds it. One no read row allows stays unread (unplaced, below): its boxes are not
     in BOXES, and builder.js refuses a value it could change (couldTouch: "no readings"). A read detachment of such a faction that no
     list of the owner's uses (read without a list: the Adeptus Custodes ones read on 7 Dec 2026, Solar Watch first) also gets every
     read row of the faction once, with the abilities its rules give them, so the lines of its rule and stratagems are placed and held
     to their summaries as a list's would be.
     const CA = require('./catalog-armies'); CA.armies(D) → resolved lists (ids "catalog:<faction>:<detachment>")
     CA.add(D) → D.armies with them appended (in place), for a script whose app reads D.armies
     CA.unplaced(D) → [{ faction, detachment, enhancement, why }]: the enhancements of read detachments no list places, and why */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const B = require('../builder.js');

function catalogs() {
  const dir = path.join(ROOT, 'verify/sources/catalog');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
const readFactions = () => catalogs().filter(c => c.aiRead).map(c => c.faction);
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// an enhancement's own restriction, its first sentence ("**WORLD EATERS MONSTER** model only."): the keywords it names, against the unit's
function allows(e, kw, name) {
  const lead = (/^(.*?\bonly\b[^.]*)\./.exec(String(e.text || '')) || [])[1]; if (!lead) return true;
  // (an apostrophe either way: GW's "VON RYAN’S LEAPERS unit only." and the datasheet's keyword Von Ryan's Leapers)
  const ap = t => String(t).replace(/[’‘]/g, "'");
  const K = kw.map(k => ap(String(k).replace(/^Faction: /i, '')).toUpperCase());
  const alts = (lead.replace(/\(excluding[^)]*\)/g, '').match(/\*\*[^*]+\*\*/g) || []).map(x => x.replace(/\*\*/g, '')).map(x => (e.kwMeans || {})[x] || x);   // (kwMeans: builder.js enhAllows)
  const has = ph => { const W = ap(ph).toUpperCase().split(/\s+/); const can = i => i === W.length || K.some(k => { const kw2 = k.split(' '); return kw2.every((x, j) => W[i + j] === x) && can(i + kw2.length); }); return can(0); };
  // (nameMeans: words the owner has ruled name a datasheet, builder.js enhAllows)
  const NM = e.nameMeans || {}, byName = x => NM[x] !== undefined && !!name && String(name).toLowerCase() === String(NM[x]).toLowerCase();
  if (alts.length && !alts.some(x => NM[x] !== undefined ? byName(x) : has(x))) return false;
  for (const m of lead.matchAll(/\(excluding ([^)]*)\)/g)) for (const x of (m[1].match(/\*\*[^*]+\*\*/g) || []).map(y => y.replace(/\*\*/g, ''))) if (has(x.replace(/S$/, ''))) return false;
  return true;
}
// (the owner's lists only: a script may have appended these lists to D.armies already, CA.add)
const ownLists = D => (D.armies || []).filter(a => !a.catalog);
// the lists, and the enhancements of read detachments none of them places (unplaced)
function place(D) {
  const out = [], unplaced = [], READ = readFactions();
  for (const fk of catalogs().map(c => c.faction)) {
    const F = (D.factions || {})[fk]; if (!F) continue;
    const read = READ.includes(fk), own = ownLists(D).filter(a => a.faction === fk);
    // (a read catalogue: every datasheet of the faction; another: its read rows, the datasheets a list of the owner's holds, those without
    // aiStatus 'not-read', verify/tables.js)
    const keys = Object.keys(D.datasheets || {}).filter(k => D.datasheets[k].faction === fk && D.datasheets[k].points && (read || D.datasheets[k].aiStatus !== 'not-read')).sort();
    // (a read row no list of the owner's holds, one the lists that left the app held (verify/sources/rows, 11 Dec 2026): its own abilities are
    // placed here, as a list's would place them, so its summaries are held all the same)
    const ownDs = new Set(ownLists(D).flatMap(a => a.units.map(u => u.ds).filter(Boolean)));
    const held = new Set(own.flatMap(a => a.units.flatMap(u => [u.enhancement, u.upgrade].filter(Boolean))));
    for (const [dk, det] of Object.entries(F.detachments || {})) {
      // (another catalogue's detachment no list uses, aiStatus 'not-read': not read, nothing of it placed)
      if (!read && det.aiStatus === 'not-read') continue;
      // (another catalogue's read detachment that no list of the owner's uses, read without a list (Solar Watch, 7 Dec 2026): every read row
      // of the faction once, so its rule's and stratagems' lines are placed on the units an import can hold, as a list's would be)
      const whole = read || !own.some(a => (a.detachments || []).includes(dk));
      const enhs = (det.enhancements || []).filter(e => read || !held.has(e.name));
      if (!whole && !enhs.length) continue;
      const RA = B.ruleAbilities(D.grants, D.ruleOptions, F, [det], D);
      // (the keywords of every datasheet of the list, as builder.js's na gives it an import: "No <KEYWORD> in this list")
      const inList = whole ? keys : [];
      const unit = (k, extra, enh) => { const S = D.datasheets[k], own = (S.abilities || []).filter(a => !/^(Leader|Support)$/.test(a.name));
        // (with the keywords its enhancement gives it, as builder.js gives an import: Murder-Forged Entity's DAEMON)
        const ek = enh ? B.enhKeywords(enh).map(x => x.k) : [];
        const granted = B.ruleAbilitiesOf(RA, (S.kw || []).concat(ek), own, S.rules || []).map(x => x.row);
        const models = (S.composition || []).filter(c => c.min > 0 || (c.groupMin && c === (S.composition || []).find(x => x.group === c.group))).map(c => (c.min || c.groupMin) + '× ' + c.model);
        // (why an ability does nothing here, as builder.js's na gives it an import: alone, leading no unit, with GW's default wargear)
        // (the weapons of GW's default wargear where the row reads its loadout: a Knight Destrier's Thundercharge needs a thundershock spear and a
        // bellatus reaper chainsword, which no default model has; else every weapon of the row)
        const dflt = S.loadout && (S.loadout.lines || []).length ? S.loadout.lines.flatMap(l => (l.default || []).concat(l.wargear || [])) : null;
        const wn = (dflt || [].concat(S.ranged || [], S.melee || []).flatMap(w => [w.name, w.group])).filter(Boolean).map(x => String(x).toLowerCase());
        const allKw = (inList.length ? inList : [k]).flatMap(k2 => D.datasheets[k2].kw || []);
        // (another catalogue's bearer: its enhancement and what the detachment's rules give it, not its datasheet's own abilities: those are
        // the owner's lists' to place, as their units have them, with their wargear and leaders)
        const abs = read || !ownDs.has(k) ? own.map(a => { const o = { name:a.name }, na = B.naOf(a.text, false, wn, allKw); if(na) o.na = na; return o; }) : [];
        return Object.assign({ id:slug(S.name), ds:k, pts:0, models:models.length ? models : ['1× ' + S.name], gear:[], abilities:abs.concat(granted) },
          ek.length ? { kw:(S.kw || []).filter(x => !/^Faction: /.test(x)).concat(ek.filter(x => !(S.kw || []).includes(x)), (S.kw || []).filter(x => /^Faction: /.test(x))) } : {}, extra || {}); };
      const units = whole ? keys.map(k => unit(k)) : [];
      // each enhancement on the first CHARACTER (not EPIC HERO) its words allow, with the keywords the detachment's rules give it, as
      // builder.js reads an import's (Shadow Legion's SHADOW LEGION: "SHADOW LEGION model only.")
      const kwOf = k0 => B.keywordsOf(RA, D.datasheets[k0].kw || []);
      // (a detachment whose rule has each unit select a mark when mustering, Pactbound Zealots' Marks of Chaos: a datasheet with none of its
      // own (not an EPIC HERO) may bear the one the enhancement's words name, "HERETIC ASTARTES TZEENTCH model only.": that mark its keyword)
      const MR = B.markRule ? B.markRule([det]) : null, isMk = x => MR && MR.marks.some(m => m.toLowerCase() === String(x).toLowerCase());
      const markFor = (e, k0) => { if (!MR) return null; const kw = kwOf(k0); if (kw.some(isMk) || kw.includes('Epic Hero')) return null; return MR.marks.find(m => allows(e, kw.concat(m), D.datasheets[k0].name)) || null; };
      const fits = (e, k0) => allows(e, kwOf(k0), D.datasheets[k0].name) || !!markFor(e, k0);
      for (const e of enhs) {
        const k = keys.find(k0 => { const kw = kwOf(k0); return kw.includes('Character') && !kw.includes('Epic Hero') && fits(e, k0); }) || keys.find(k0 => fits(e, k0));
        if (!k) { unplaced.push({ faction:fk, detachment:dk, enhancement:e.name, why:'no ' + (read ? '' : 'read ') + 'datasheet of the faction (' + (read ? 'its catalogue' : 'a list of the owner’s holds') + ') is one its words allow: “' + ((/^(.*?\bonly\b[^.]*)\./.exec(String(e.text || '')) || [])[1] || '').replace(/\*\*/g, '') + '.”' }); continue; }
        const mk = !allows(e, kwOf(k), D.datasheets[k].name) && markFor(e, k), S0 = D.datasheets[k];
        const u = unit(k, Object.assign({ id:slug(S0.name) + '-' + slug(e.name) }, mk ? { kw:(S0.kw || []).filter(x => !/^Faction: /.test(x)).concat(mk, (S0.kw || []).filter(x => /^Faction: /.test(x))) } : {}), e);
        if (e.upgrade) u.upgrade = e.name; else u.enhancement = e.name;
        u.abilities = u.abilities.concat({ name:e.name, tag:(e.upgrade ? 'Upgrade' : 'Enhancement'), text:e.text });
        units.push(u);
      }
      if (!units.length) continue;
      const a = D.resolve({ id:'catalog:' + fk + ':' + dk, name:'Catalogue ' + F.name + ' · ' + det.name, faction:fk, points:2000, pointsUsed:0, battleSize:'Strike Force',
        disposition:(det.dispositions || [])[0], detachments:[dk], source:'verify/catalog-armies.js', units });
      a.catalog = true;
      out.push(a);
    }
  }
  return { armies:out, unplaced };
}
const armies = D => place(D).armies;
const unplaced = D => place(D).unplaced;
function add(D) { if (!D.armies.some(a => a.catalog)) D.armies.push(...armies(D)); return D.armies; }
module.exports = { armies, add, unplaced, readFactions };
