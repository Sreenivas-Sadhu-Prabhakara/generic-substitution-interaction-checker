/* Engine: resolve typed names against the operator's data, check every pair, match Jan Aushadhi
   substitutes and price the difference. Pure functions over a dataset; no DOM, no network.
   It never says a combination is safe: a pair with no record is reported as "no record in your
   data", and a molecule the interaction data never mentions is reported as "not checked". */
(function (root) {
  "use strict";
  var C = (typeof module !== "undefined" && module.exports) ? require("./core.js") : root.GSIC;
  var key = C.key;

  function pairKey(a, b) { return a < b ? a + "|" + b : b + "|" + a; }
  function push(o, k, v) { (o[k] = o[k] || []).push(v); }

  function buildIndex(data) {
    var ix = { names: {}, mols: {}, inter: {}, pairs: {}, labels: [] };
    function mol(label) { var k = key(label); if (!ix.mols[k]) ix.mols[k] = label; return k; }
    data.products.forEach(function (p) { push(ix.names, key(p.name), p); p.composition.forEach(function (c) { mol(c.molecule); }); });
    // A record may name a product ("Ecosprin + Warfarin") instead of a molecule. Expand it to the
    // product's molecules, as a typed line is, or the record is never matched and the pair reads "no record".
    function sides(name) {
      var ps = ix.names[key(name)], out = [];
      if (!ps) return [mol(name)];
      ps.forEach(function (p) { p.composition.forEach(function (c) { var k = key(c.molecule); if (out.indexOf(k) < 0) out.push(k); }); });
      return out;
    }
    data.interactions.forEach(function (x) {
      sides(x.a).forEach(function (a) {
        sides(x.b).forEach(function (b) {
          if (a === b || (ix.pairs[pairKey(a, b)] || []).indexOf(x) >= 0) return;
          ix.inter[a] = (ix.inter[a] || 0) + 1; ix.inter[b] = (ix.inter[b] || 0) + 1;
          push(ix.pairs, pairKey(a, b), x);
        });
      });
    });
    var seen = {};
    function label(l) { var k = key(l); if (k && !seen[k]) { seen[k] = 1; ix.labels.push(l); } }
    data.products.forEach(function (p) { label(p.name); });
    Object.keys(ix.mols).forEach(function (k) { label(ix.mols[k]); });
    return ix;
  }

  // Levenshtein distance, stopping early once it passes max.
  function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i]; var best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // Names that are probably the same thing typed another way: shared first word, one a prefix of
  // the other, or a typo away. Exact matches (same key) are not look-alikes.
  function lookalikes(text, labels, limit) {
    var k = key(text), w0 = (String(text).toLowerCase().match(/[a-z0-9]+/) || [""])[0], out = [];
    if (!k) return out;
    labels.forEach(function (l) {
      var lk = key(l), lw = (String(l).toLowerCase().match(/[a-z0-9]+/) || [""])[0];
      if (!lk || lk === k) return;
      var hit = (w0.length >= 4 && w0 === lw) ||
        (k.length >= 4 && lk.indexOf(k) === 0) || (lk.length >= 4 && k.indexOf(lk) === 0) ||
        (k.length >= 5 && editDistance(k, lk, 2) <= 2);
      if (hit) out.push(l);
    });
    return out.slice(0, limit || 6);
  }

  var STRENGTH_TAIL = /^(.*?\S)\s*\d[\d.,]*\s*(mcg|µg|ug|mg|g|iu|ml|%)?$/i;
  function resolve(input, ix) {
    var k = key(input), r = { input: input, status: "unknown", molecules: [], products: [], note: "", lookalikes: [] };
    if (!k) { r.note = "no letters or digits"; return r; }
    var ps = ix.names[k];
    if (ps) {
      var sigs = {};
      ps.forEach(function (p) { push(sigs, C.compositionSig(p.composition), p); });
      var groups = Object.keys(sigs);
      r.products = ps;
      if (groups.length > 1) { r.status = "ambiguous"; r.note = "your data has " + groups.length + " different compositions under this name"; return r; }
      r.status = "product";
      r.molecules = ps[0].composition.map(function (c) { return { key: key(c.molecule), label: c.molecule }; });
      return r;
    }
    if (ix.mols[k]) { r.status = "molecule"; r.molecules = [{ key: k, label: ix.mols[k] }]; return r; }
    var m = STRENGTH_TAIL.exec(String(input).trim());
    if (m && ix.mols[key(m[1])]) {
      r.status = "molecule"; r.molecules = [{ key: key(m[1]), label: ix.mols[key(m[1])] }];
      r.note = "read as the molecule " + ix.mols[key(m[1])] + "; the strength you typed was ignored";
      return r;
    }
    r.lookalikes = lookalikes(input, ix.labels);
    return r;
  }

  function splitLines(text) {
    return String(text == null ? "" : text).split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function checkInteractions(text, data) {
    var ix = buildIndex(data), items = splitLines(text).map(function (l) { return resolve(l, ix); });
    var usable = [], pairs = [], dupBy = {}, interLabels = Object.keys(ix.inter).map(function (k) { return ix.mols[k]; });
    items.forEach(function (it, n) { if (it.status === "product" || it.status === "molecule") usable.push(n); });
    for (var x = 0; x < usable.length; x++) for (var y = x + 1; y < usable.length; y++) {
      var i = usable[x], j = usable[y];
      items[i].molecules.forEach(function (a) {
        items[j].molecules.forEach(function (b) {
          if (a.key === b.key) {
            var d = dupBy[a.key] = dupBy[a.key] || { molecule: a.label, items: [] };
            [i, j].forEach(function (n) { if (d.items.indexOf(n) < 0) d.items.push(n); });
            return;
          }
          var recs = (ix.pairs[pairKey(a.key, b.key)] || []).slice().sort(function (p, q) { return C.severity(q.severity).rank - C.severity(p.severity).rank; });
          var missing = [a, b].filter(function (m) { return !ix.inter[m.key]; });
          var state = recs.length ? "recorded" : missing.length ? "not-covered" : "no-record";
          var alike = {};
          missing.forEach(function (m) { var l = lookalikes(m.label, interLabels); if (l.length) alike[m.label] = l; });
          pairs.push({ i: i, j: j, a: a, b: b, state: state, records: recs, missing: missing.map(function (m) { return m.label; }), lookalikes: alike });
        });
      });
    }
    var order = { recorded: 0, "not-covered": 1, "no-record": 2 };
    pairs.sort(function (p, q) {
      return order[p.state] - order[q.state] ||
        (q.records[0] ? C.severity(q.records[0].severity).rank : -1) - (p.records[0] ? C.severity(p.records[0].severity).rank : -1);
    });
    var duplicates = Object.keys(dupBy).map(function (k) { dupBy[k].items.sort(); return dupBy[k]; });
    var n = {
      items: items.length, usable: usable.length,
      unknown: items.filter(function (it) { return it.status === "unknown"; }).length,
      ambiguous: items.filter(function (it) { return it.status === "ambiguous"; }).length,
      recorded: pairs.filter(function (p) { return p.state === "recorded"; }).length,
      notCovered: pairs.filter(function (p) { return p.state === "not-covered"; }).length,
      noRecord: pairs.filter(function (p) { return p.state === "no-record"; }).length,
      duplicates: duplicates.length, records: data.interactions.length
    };
    return { items: items, pairs: pairs, duplicates: duplicates, counts: n, verdict: verdict(n) };
  }

  // The one-line headline. It never says "safe" and never says "no interactions".
  function verdict(n) {
    var gaps = [];
    if (n.unknown) gaps.push(n.unknown + " name(s) not recognised");
    if (n.ambiguous) gaps.push(n.ambiguous + " name(s) ambiguous");
    if (n.notCovered) gaps.push(n.notCovered + " pair(s) with a molecule your interaction data never mentions");
    var tail = gaps.length ? " Not checked: " + gaps.join(", ") + "." : "";
    var dup = n.duplicates ? " The same molecule appears in more than one item (" + n.duplicates + ")." : "";
    if (!n.records) return { kind: "no-data", text: "Your interaction data is empty, so nothing was checked. Add interaction records from a reference you trust (Your data tab)." };
    if (n.usable < 2) return { kind: "too-few", text: "Need at least two recognised drugs to check a pair (" + n.usable + " recognised of " + n.items + ")." + tail };
    if (n.recorded) return { kind: "recorded", text: n.recorded + " pair(s) have an interaction recorded in your data." + dup + tail };
    if (gaps.length) return { kind: "incomplete", text: "Incomplete check: no interaction is recorded for the pairs that could be checked, but some could not." + dup + tail };
    return { kind: "no-record", text: "None of these " + n.noRecord + " pair(s) has an interaction recorded in your data. That is not evidence the combination is safe: your data holds " + n.records + " record(s) and covers only what you entered." + dup };
  }

  // ---- Substitution
  function findBrand(text, data) {
    var k = key(text), ix = buildIndex(data);
    var brands = data.products.filter(function (p) { return p.kind === "brand" && key(p.name) === k; });
    var ja = data.products.filter(function (p) { return p.kind === "janaushadhi" && key(p.name) === k; });
    return { brands: brands, janaushadhi: ja, lookalikes: brands.length ? [] : lookalikes(text, data.products.map(function (p) { return p.name; })), index: ix };
  }

  function compare(brand, g) {
    var reasons = [], bk = {}, gk = {};
    brand.composition.forEach(function (c) { bk[key(c.molecule)] = c; });
    g.composition.forEach(function (c) { gk[key(c.molecule)] = c; });
    var shared = Object.keys(bk).filter(function (k) { return gk[k]; });
    if (!shared.length) return null;
    var lacks = Object.keys(bk).filter(function (k) { return !gk[k]; }).map(function (k) { return bk[k].molecule; });
    var adds = Object.keys(gk).filter(function (k) { return !bk[k]; }).map(function (k) { return gk[k].molecule; });
    if (lacks.length) reasons.push("does not contain " + lacks.join(", "));
    if (adds.length) reasons.push("also contains " + adds.join(", "));
    shared.forEach(function (k) {
      if (!C.sameStrength(bk[k], gk[k])) reasons.push("strength of " + bk[k].molecule + " differs: brand " + bk[k].strength + " " + bk[k].unit + ", this " + gk[k].strength + " " + gk[k].unit);
    });
    if (C.formKey(brand.form) !== C.formKey(g.form)) reasons.push('dosage form differs: brand "' + brand.form + '", this "' + g.form + '"');
    var rb = release(brand), rg = release(g);
    if (rb !== rg) reasons.push("release type differs: brand " + (rb || "ordinary release") + ", this " + (rg || "ordinary release") + " (read from the name and form)");
    if (C.formKey(brand.packUnit) !== C.formKey(g.packUnit)) reasons.push('pack counted in different units (brand per ' + brand.packUnit + ", this per " + g.packUnit + "), so prices cannot be compared");
    return reasons;
  }

  // Release type is often only in the name ("Glycomet SR 500") while both forms say "Tablet"; an SR
  // brand must never be matched to an ordinary tablet. SR and "Sustained Release" are one class here.
  var EXTENDED = /^(sr|er|xr|cr|mr|xl|pr|la|cd|od|retard|prolonged|sustained|extended|controlled|modified)$/, DELAYED = /^(dr|ec|enteric|delayed|gastro)$/;
  function release(p) {
    var w = String(p.name + " " + p.form).toLowerCase().split(/[^a-z0-9]+/), out = [];
    if (w.some(function (x) { return EXTENDED.test(x); })) out.push("extended/modified release");
    if (w.some(function (x) { return DELAYED.test(x); })) out.push("delayed release/enteric coated");
    return out.join(" + ");
  }

  // Cost of qty units of each, each rounded half away from zero to the paisa, then subtracted.
  function priceCompare(brand, g, qty) {
    var q = BigInt(qty), mb = BigInt(brand.mrpPaise), pb = BigInt(brand.packUnits), mg = BigInt(g.mrpPaise), pg = BigInt(g.packUnits);
    var brandCost = C.divRound(q * mb, pb), genericCost = C.divRound(q * mg, pg), delta = brandCost - genericCost;
    var exact = q * (mb * pg - mg * pb); // sign of the unrounded difference, times pb*pg
    return {
      qty: q, brandCost: brandCost, genericCost: genericCost, delta: delta,
      roundedToZero: exact !== 0n && delta === 0n,
      cheaper: exact > 0n ? "generic" : exact < 0n ? "brand" : "same",
      pctTenths: C.divRound(1000n * (mb * pg - mg * pb), mb * pg),
      brandUnit: C.divRound(mb, pb), genericUnit: C.divRound(mg, pg)
    };
  }
  function formatPct(t) { var neg = t < 0n, a = neg ? -t : t; return (neg ? "−" : "") + (a / 10n) + "." + (a % 10n) + "%"; }

  function substitutes(brand, data) {
    var exact = [], near = [];
    data.products.forEach(function (g) {
      if (g.kind !== "janaushadhi") return;
      var r = compare(brand, g);
      if (r === null) return;
      if (r.length) near.push({ product: g, reasons: r }); else exact.push({ product: g });
    });
    // cheapest per unit first: a/pa < b/pb  <=>  a*pb < b*pa
    exact.sort(function (x, y) {
      var l = BigInt(x.product.mrpPaise) * BigInt(y.product.packUnits), r = BigInt(y.product.mrpPaise) * BigInt(x.product.packUnits);
      return l < r ? -1 : l > r ? 1 : 0;
    });
    return { exact: exact, near: near, janaushadhiCount: data.products.filter(function (p) { return p.kind === "janaushadhi"; }).length };
  }

  var api = (typeof module !== "undefined" && module.exports) ? module.exports : (root.GSIE = {});
  Object.assign(api, { pairKey: pairKey, buildIndex: buildIndex, editDistance: editDistance, lookalikes: lookalikes, resolve: resolve,
    splitLines: splitLines, checkInteractions: checkInteractions, verdict: verdict, findBrand: findBrand, compare: compare,
    priceCompare: priceCompare, formatPct: formatPct, substitutes: substitutes });
})(typeof window !== "undefined" ? window : this);
