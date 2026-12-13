/* verify/gw-price.js: GW's price of each unit of a list, the one reading verify/points.js checks the lists with and verify/gw-reprice.js
   writes them with. GW's costs of a datasheet: GW's rules site (verify/gw-site.js) for a faction whose page is saved
   (verify/sources/factions.json gwSite; an ally's page there once the list's own faction is on it), else its Wahapedia datasheet page
   (verify/catalog.js gwCosts). A unit's part (an attached unit's parts by its ptsNote, "<leader> + <Bodyguard> <pts>") costs GW's price
   for that copy of the datasheet in the list (the k-th of it, in the list's order) and its number of models (the models lines whose model
   is a profile or UNIT COSTS line of that datasheet), plus each "per <item> N" row for every such item its models lines carry (builder.js
   wargearOf), plus the enhancement it bears (the list's detachments' rows: an enhancement on its bearer's part, an Upgrade on the
   bodyguard). An allied unit's price is the "Assigned Agent" one where GW prints both.
   require('./gw-price')(D, RAW) → { gwOf(key, armyFaction), enhPts(army, name), price(army) → per unit { u, raw, keys, pp (the parts'
   points as the list has them), parts:[{ key, part, copy, kth, n, enh, want (GW's, enhancement included), why, G }], error } }. */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
module.exports = function(D, RAW){
  const CAT = require('./catalog'), WC = require('./waha-catalog'), GS = require('./gw-site')(ROOT);
  const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'verify/sources/factions.json'), 'utf8'));
  const lc = s => String(s).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(), sing = WC.sing;
  const { wargearOf } = require(path.join(ROOT, 'builder.js'));
  // (each Wahapedia page read once)
  const WWs = {}, WW = f => WWs[f] || (WWs[f] = (W => { const p0 = W.wahaPage, memo = new Map(); W.wahaPage = (n, f2) => { const k = n + '\u0000' + f2; if(!memo.has(k)) memo.set(k, p0(n, f2)); return memo.get(k); }; return W; })(require('./waha-words')(ROOT, f)));
  // the faction's page on GW's rules site, and a datasheet's name there where the site names it otherwise (gwSiteNames)
  const siteOf = f => (FJ[f] || {}).gwSite || null;
  // (the site page that prices a datasheet: its faction's, or the page gwSitePage names for it: the Deathwatch datasheets of a Dark Angels
  // army, on GW's Deathwatch page)
  const siteFor = (f, name) => (((FJ[f] || {}).gwSitePage || {})[name]) || siteOf(f);
  const siteName = (f, name) => (((FJ[f] || {}).gwSiteNames || {})[name]) || name;
  // GW's costs of a datasheet on Wahapedia (null: no page, or no costs on it); an allied unit's: the "Assigned Agents" ones
  const wahaCosts = (S, f) => { const W = WW(f), pg = W.wahaPage(S.name, f); if(!pg) return null;
    const L = W.markup(pg.tokens, pg.P, 0, pg.P.s.length - 1).split('\n'), bare = L.map(l => l.replace(/\*\*/g, '').trim()), at = bare.findIndex((l, i) => /^Assigned Agents?$/i.test(l) && /^YOUR .*COSTS?$/.test(bare.slice(i + 1).find(Boolean) || ''));
    return { g:at < 0 ? CAT.gwCosts(L) : f !== S.faction ? CAT.gwCosts(L.slice(at + 1)) : CAT.gwCosts(L.slice(0, at)), file:pg.file }; };
  const costs = new Map();
  const gwOf = (key, army) => { const ck = key + '\u0000' + (army || ''); if(costs.has(ck)) return costs.get(ck);
    const S = D.datasheets[key]; let g = null, file = null, site = false, fac = S && S.faction;
    if(S){ const facs = [S.faction].concat(Object.values((FJ[S.faction] || {}).allies || {}), army && army !== S.faction ? Object.values((FJ[army] || {}).allies || {}) : []);
      // (an ally's page on GW's site counts once the list's own faction is on it)
      const onSite = !!siteOf(army || S.faction);
      for(const f of facs){ const allied = f !== S.faction, slug = (allied ? siteOf(f) : siteFor(f, S.name)) || (allied && onSite && GS.faction(f) ? f : null);
        if(slug){ const c = GS.costs(slug, siteName(f, S.name), { allied }); if(c){ const u = GS.unit(slug, siteName(f, S.name), { allied }); g = c; file = GS.faction(slug).file + ':' + u.line; site = true; fac = f; break; } }
        // (a list of a faction on GW's site: its prices are the site's, never Wahapedia's)
        if(onSite) continue;
        const w = wahaCosts(S, f); if(w){ fac = f; g = w.g; file = w.file; break; } } }
    const o = { g, file, site, sheet:S ? WC(ROOT).sheet(WW(fac), S.name, fac) : null }; costs.set(ck, o); return o; };
  const enhPts = (a, name) => { for(const k of a.detachments || []) for(const e of ((D.factions[a.faction].detachments[k] || {}).enhancements || [])) if(lc(e.name) === lc(name) || (e.nr && lc(e.nr) === lc(name))) return Number(e.pts) || 0; return null; };
  const nth = k => k + (k === 1 ? 'st' : k === 2 ? 'nd' : k === 3 ? 'rd' : 'th');
  function price(a){
    const raw = RAW.find(x => x.id === a.id), seen = {}, out = [];
    for(const u of a.units){
      if(u.ref) continue;
      const e = raw.units.find(x => x.id === u.id), keys = [].concat((e && e.ds) || []), r = { u, raw:e, keys, pp:[u.pts], parts:[] };
      out.push(r);
      if(!keys.length){ r.error = 'no datasheet (ds)'; continue; }
      if(keys.length > 1){ const m = String(u.ptsNote || '').split(/\s*\+\s*/).map(x => +(/(\d+)\s*$/.exec(x) || [])[1]);
        if(m.length !== keys.length || m.some(isNaN) || m.reduce((t, x) => t + x, 0) !== u.pts){ r.error = 'its ptsNote "' + u.ptsNote + '" does not give ' + keys.length + ' parts adding up to ' + u.pts; continue; } r.pp = m; }
      const lines = (u.models || []).map((l, i) => { const m = /^(\d+)× (.*?)(?: \(([^()]*)\))?$/.exec(l) || [, 1, l, '']; return { n:+m[1], name:m[2], wargear:(m[3] || '').split(/,\s*/).filter(Boolean), gear:(u.gear || [])[i] || [] }; });
      const namesOf = k => { const S = D.datasheets[k] || {}, G = gwOf(k, a.faction); return new Set([S.name].concat((S.stats || []).map(x => x.name), (S.composition || []).map(c => c.model), G.sheet ? G.sheet.models.map(m => m.model) : []).filter(Boolean).map(x => sing(String(x).replace(/\s*\(ref\. only\)$/i, '')))); };
      const partOf = l => { const b = sing(l.name.replace(/\s+w\/.*$/i, '')); let i = keys.findIndex(k => namesOf(k).has(b)); if(i < 0) i = keys.findIndex(k => [...namesOf(k)].some(x => b.startsWith(x) || x.startsWith(b))); return i < 0 ? keys.length - 1 : i; };
      const byPart = keys.map(() => []); for(const l of lines) byPart[partOf(l)].push(l);
      const enh = keys.map(() => 0);
      for(const [name, dflt] of [[u.enhancement, 0], [u.upgrade, keys.length - 1]]) if(name){ const p = enhPts(a, name);
        if(p === null){ r.error = 'enhancement ' + name + ' is none of the list’s detachments’'; break; }
        const on = u.enhOn && name === u.enhancement ? keys.findIndex(k => (D.datasheets[k] || {}).name === u.enhOn) : -1; enh[on >= 0 ? on : dflt] += p; }
      if(r.error) continue;
      r.enh = enh;
      const copies = u.copies || 1;
      for(let c = 0; c < copies; c++) keys.forEach((k, pi) => {
        const S = D.datasheets[k], G = gwOf(k, a.faction), kth = (seen[k] = (seen[k] || 0) + 1), n = byPart[pi].reduce((t, l) => t + l.n, 0);
        const P = { key:k, part:S ? S.name : k, copy:c, pi, kth, n, enh:enh[pi], G, want:null, why:null, took:[] }; r.parts.push(P);
        if(!G.g){ P.why = G.file ? 'GW’s datasheet page ' + G.file + ' prints no unit costs' : siteFor(S.faction, S.name) ? 'GW’s rules site page ' + siteFor(S.faction, S.name) + ' (verify/.cache/gw-site) prints no ' + siteName(S.faction, S.name) : 'no cached Wahapedia datasheet page'; return; }
        const grp = G.g.costs.find(x => x.from <= kth && (x.to == null || x.to >= kth));
        // (a datasheet GW prices at one size only has that price, whatever the list's models lines count: Canis Rex with Sir Hekhtur)
        const size = grp && (grp.models.find(x => x.models === n) || (grp.models.length === 1 ? grp.models[0] : null));
        if(!size){ P.why = 'GW’s ' + (G.site ? 'rules site' : 'datasheet') + ' (' + G.file + ') prices no unit of ' + n + ' models as the ' + nth(kth) + ' of the list (' + CAT.costsText(G.g) + ')'; return; }
        let wg = 0;
        for(const l of byPart[pi]){ const cnt = xs => { const o = {}; for(const x of xs) o[x] = (o[x] || 0) + 1; return o; }, cg = cnt(l.gear), cw = cnt(l.wargear), per = {};
          // (an item the models line names in brackets and among its weapons is one item)
          for(const x of new Set(l.gear.concat(l.wargear))) per[x] = Math.max(cg[x] || 0, cw[x] || 0);
          for(const [x, k2] of Object.entries(per)) for(const w of wargearOf(G.g, x)){ wg += w.pts * k2 * l.n; P.took.push(k2 * l.n + '× ' + w.name + ' ' + w.pts); } }
        if(pi === keys.length - 1) for(const x of u.unplaced || []) for(const w of wargearOf(G.g, x)){ wg += w.pts; P.took.push('1× ' + w.name + ' ' + w.pts); }
        P.size = size.pts; P.want = size.pts + wg + enh[pi];
        P.say = 'GW’s ' + (G.site ? 'rules site' : 'datasheet') + ' (' + G.file + ') gives ' + (size.pts + wg) + (enh[pi] ? ' + ' + enh[pi] : '') + ': ' + n + ' models, the ' + nth(kth) + ' of the list, ' + size.pts + (P.took.length ? ', ' + P.took.join(', ') : '');
      });
    }
    return out;
  }
  return { gwOf, enhPts, price, siteOf, siteFor, siteName, wahaCosts, GS, FJ, lc };
};
