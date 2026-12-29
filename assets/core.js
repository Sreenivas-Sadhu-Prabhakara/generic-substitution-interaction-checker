/* Generic Substitution & Interaction Checker — pure logic. No DOM, no network.
   The tool ships NO clinical data and NO prices: every interaction record and every product
   is entered by the operator, with its source. This file is the engine that reads that data.
   Money is BigInt paise inside every calculation (stored as an integer number of paise).
   Works as a browser global (window.GSIC) and as a CommonJS module for node --test. */
(function (root) {
  "use strict";

  var FORMAT = "gsic-data", VERSION = 1;

  var SEVERITIES = [
    { v: "contraindicated", label: "Contraindicated / avoid", rank: 4 },
    { v: "major", label: "Major", rank: 3 },
    { v: "moderate", label: "Moderate", rank: 2 },
    { v: "minor", label: "Minor", rank: 1 },
    { v: "unspecified", label: "Severity not stated", rank: 0 }
  ];
  function severity(v) { return SEVERITIES.filter(function (s) { return s.v === v; })[0] || null; }

  // Strength units. Mass units convert to micrograms, mg/5ml to mg/ml; IU and % compare only with themselves.
  var UNITS = {
    mcg: { base: "mcg", mul: 1n, div: 1n }, mg: { base: "mcg", mul: 1000n, div: 1n }, g: { base: "mcg", mul: 1000000n, div: 1n },
    "mg/ml": { base: "mcg/ml", mul: 1000n, div: 1n }, "mg/5ml": { base: "mcg/ml", mul: 1000n, div: 5n },
    IU: { base: "IU", mul: 1n, div: 1n }, "%": { base: "%", mul: 1n, div: 1n }
  };
  function unitOf(text) {
    var u = String(text || "").toLowerCase().replace(/\s+/g, "").replace(/^(µg|ug)$/, "mcg");
    if (u === "iu") return "IU";
    return Object.prototype.hasOwnProperty.call(UNITS, u) ? u : null;
  }

  // ---- The CSV import layouts. This is THIS TOOL'S OWN layout, not any published PMBJP or
  // regulator format: copy your figures into it. Kept in this one place on purpose.
  var CSV_LAYOUTS = {
    products: ["kind", "name", "code", "maker", "composition", "form", "pack_units", "pack_unit", "mrp", "price_date", "source"],
    interactions: ["drug_a", "drug_b", "severity", "effect", "advice", "source", "source_date"]
  };

  // ---- Names. Case, spaces and punctuation are ignored, so "Dolo-650" and "dolo 650" are one name.
  // shortcut: letters outside a-z are dropped; a name in Devanagari alone has no key and is refused, add a script-aware key if needed.
  function key(s) { return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, ""); }
  function words(s) { return String(s == null ? "" : s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }
  // Dosage form: word order, plurals and a pharmacopoeia tag (IP/BP/USP) are ignored: "Tablets IP" = "tablet".
  function formKey(s) {
    return words(s).filter(function (w) { return w !== "ip" && w !== "bp" && w !== "usp"; })
      .map(function (w) { return w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w; })
      .sort().join(" ");
  }

  // ---- Numbers. A comma is read only as a thousands separator, Indian 1,00,000 or international
  // 100,000. "1,5", "80,50" and "1,00,00" are refused and named, never read as 15, 8050 or 10000.
  var INDIAN = /^\d{1,2}(,\d{2})*,\d{3}$/, INTL = /^\d{1,3}(,\d{3})+$/;
  function parseDecimal(text, dp, what) {
    var t = String(text == null ? "" : text).trim();
    if (t === "") return { err: what + " is empty" };
    var m = /^(\d[\d,]*)?(?:\.(\d+))?$/.exec(t);
    if (!m || (m[1] === undefined && m[2] === undefined)) return { err: what + ': "' + t + '" is not a number (digits, with a dot for decimals)' };
    var whole = m[1] || "0";
    if (whole.indexOf(",") >= 0) {
      if (!INDIAN.test(whole) && !INTL.test(whole)) return { err: what + ': "' + t + '" — a comma may only separate thousands, as in 1,000 or 1,00,000; use a dot for decimals' };
      whole = whole.replace(/,/g, "");
    }
    var frac = m[2] || "";
    if (frac.length > dp) return { err: what + ': "' + t + '" ' + (dp ? "has more than " + dp + " decimal place" + (dp === 1 ? "" : "s") : "must be a whole number") };
    while (frac.length < dp) frac += "0";
    return { value: BigInt(whole + frac) };
  }
  function parseMoney(text, what) {
    var r = parseDecimal(text, 2, what || "MRP");
    if (r.err) return r;
    if (r.value <= 0n) return { err: (what || "MRP") + " must be more than ₹0" };
    if (r.value > 100000000000n) return { err: (what || "MRP") + " is implausibly large" };
    return { paise: r.value };
  }
  function parseCount(text, what) {
    var r = parseDecimal(text, 0, what);
    if (r.err) return r;
    if (r.value <= 0n) return { err: what + " must be a whole number above 0" };
    if (r.value > 1000000n) return { err: what + " is implausibly large" };
    return { value: r.value };
  }
  function decimalString(v, dp) { // BigInt scaled by 10^dp -> plain string, trailing zeros trimmed
    var s = v.toString().padStart(dp + 1, "0"), w = s.slice(0, s.length - dp), f = s.slice(s.length - dp).replace(/0+$/, "");
    return f ? w + "." + f : w;
  }
  function paiseInput(p) { var s = BigInt(p).toString().padStart(3, "0"); return s.slice(0, -2) + "." + s.slice(-2); }
  function groupIndian(w) {
    if (w.length <= 3) return w;
    var head = w.slice(0, -3), out = [];
    while (head.length > 2) { out.unshift(head.slice(-2)); head = head.slice(0, -2); }
    if (head) out.unshift(head);
    return out.join(",") + "," + w.slice(-3);
  }
  function formatPaise(p) {
    p = BigInt(p);
    var neg = p < 0n, s = (neg ? -p : p).toString().padStart(3, "0");
    return (neg ? "−" : "") + "₹" + groupIndian(s.slice(0, -2)) + "." + s.slice(-2);
  }
  // Integer division rounded half away from zero. d > 0.
  function divRound(n, d) { if (n < 0n) return -divRound(-n, d); return (2n * n + d) / (2n * d); }

  // ---- Dates (YYYY-MM-DD, local calendar). "today" is always passed in by the caller at the moment of use.
  function parseDate(s, today, what) {
    var t = String(s || "").trim(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (!m) return { err: what + " is missing or not a date (YYYY-MM-DD)" };
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return { err: what + ': "' + t + '" is not a real date' };
    if (today && t > today) return { err: what + " " + t + " is after today (" + today + ")" };
    return { value: t };
  }
  function daysBetween(a, b) {
    var pa = a.split("-"), pb = b.split("-");
    return Math.round((Date.UTC(+pb[0], pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], pa[1] - 1, +pa[2])) / 86400000);
  }
  function localToday(now) {
    var d = now || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // ---- Composition: "Amoxicillin 500 mg + Clavulanic acid 125 mg".
  var PART = /^(.+?)\s+(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(mcg|µg|ug|mg\s*\/\s*5\s*ml|mg\s*\/\s*ml|mg|g|iu|%)$/i;
  function parseComposition(text) {
    var t = String(text || "").trim();
    if (!t) return { err: "Composition is empty: write each molecule with its strength, e.g. Paracetamol 500 mg" };
    var items = [], seen = {}, parts = t.split("+");
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim(), m = PART.exec(p);
      if (!m) return { err: 'Composition part "' + p + '" needs a molecule, a strength and a unit (mcg, mg, g, mg/ml, mg/5ml, IU or %), e.g. Paracetamol 500 mg' };
      var mol = m[1].trim(), k = key(mol);
      if (!k) return { err: 'Molecule "' + mol + '" has no letters a–z or digits' };
      if (seen[k]) return { err: 'Molecule "' + mol + '" appears twice in one composition' };
      seen[k] = 1;
      var v = parseDecimal(m[2], 6, "Strength of " + mol);
      if (v.err) return v;
      if (v.value === 0n) return { err: "Strength of " + mol + " is zero" };
      items.push({ molecule: mol, strength: decimalString(v.value, 6), unit: unitOf(m[3]) });
    }
    return { items: items };
  }
  function formatComposition(items) {
    return items.map(function (c) { return c.molecule + " " + c.strength + " " + c.unit; }).join(" + ");
  }
  // Exact rational strength in a base unit, so 0.5 g = 500 mg and 125 mg/5ml = 25 mg/ml.
  function canon(c) {
    var u = UNITS[c.unit], v = parseDecimal(c.strength, 6, "strength").value;
    return { base: u.base, num: v * u.mul, den: 1000000n * u.div };
  }
  function sameStrength(a, b) { var x = canon(a), y = canon(b); return x.base === y.base && x.num * y.den === y.num * x.den; }
  function compositionSig(items) {
    return items.map(function (c) { var q = canon(c); return key(c.molecule) + "@" + q.base + ":" + (q.num * 1000000000n / q.den); }).sort().join("|");
  }

  // ---- Record validation. Takes the strings a form or a CSV row holds; returns a clean record or errors.
  function validateProduct(raw, today) {
    var e = [], r = raw || {};
    var kind = String(r.kind || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (kind === "jan aushadhi" || kind === "janaushadhi" || kind === "ja") kind = "janaushadhi";
    if (kind !== "brand" && kind !== "janaushadhi") e.push('Kind must be "brand" or "janaushadhi" (got "' + (r.kind || "") + '")');
    var name = String(r.name || "").trim();
    if (!key(name)) e.push("Name is missing (it needs letters a–z or digits)");
    var comp = parseComposition(r.composition); if (comp.err) e.push(comp.err);
    var form = String(r.form || "").trim(); if (!formKey(form)) e.push("Dosage form is missing, e.g. Tablet, Capsule, Syrup");
    var pu = parseCount(r.packUnits, "Pack size"); if (pu.err) e.push(pu.err);
    var punit = String(r.packUnit || "").trim(); if (!formKey(punit)) e.push("Pack unit is missing, e.g. tablet, capsule, ml");
    var mrp = parseMoney(r.mrp, "MRP per pack"); if (mrp.err) e.push(mrp.err);
    var pd = parseDate(r.priceDate, today, "Price date"); if (pd.err) e.push(pd.err);
    var source = String(r.source || "").trim(); if (!source) e.push("Source of the price is missing (e.g. pack label, PMBJP product list of a given date)");
    if (e.length) return { errors: e };
    return { record: {
      id: r.id || null, kind: kind, name: name, code: String(r.code || "").trim(), maker: String(r.maker || "").trim(),
      composition: comp.items, form: form, packUnits: Number(pu.value), packUnit: punit,
      mrpPaise: Number(mrp.paise), priceDate: pd.value, source: source
    } };
  }
  function productToRaw(p) {
    return { id: p.id, kind: p.kind, name: p.name, code: p.code, maker: p.maker, composition: formatComposition(p.composition),
      form: p.form, packUnits: String(p.packUnits), packUnit: p.packUnit, mrp: paiseInput(p.mrpPaise), priceDate: p.priceDate, source: p.source };
  }
  function validateInteraction(raw, today) {
    var e = [], r = raw || {};
    var a = String(r.a || "").trim(), b = String(r.b || "").trim();
    if (!key(a)) e.push("Drug A is missing");
    if (!key(b)) e.push("Drug B is missing");
    if (key(a) && key(a) === key(b)) e.push("Drug A and drug B are the same name");
    var sev = String(r.severity || "").trim().toLowerCase();
    if (!severity(sev)) e.push('Severity must be one of ' + SEVERITIES.map(function (s) { return s.v; }).join(", ") + ' (got "' + (r.severity || "") + '")');
    var effect = String(r.effect || "").trim(); if (!effect) e.push("Effect is missing: what the interaction does");
    var source = String(r.source || "").trim(); if (!source) e.push("Source is missing: the reference and edition you took this from");
    var sd = parseDate(r.sourceDate, today, "Source date"); if (sd.err) e.push(sd.err);
    if (e.length) return { errors: e };
    return { record: { id: r.id || null, a: a, b: b, severity: sev, effect: effect, advice: String(r.advice || "").trim(), source: source, sourceDate: sd.value } };
  }
  function interactionToRaw(x) {
    return { id: x.id, a: x.a, b: x.b, severity: x.severity, effect: x.effect, advice: x.advice, source: x.source, sourceDate: x.sourceDate };
  }

  function emptyData() { return { format: FORMAT, version: VERSION, products: [], interactions: [] }; }

  // A saved or restored file: refuse anything empty, cut off, of another format, or holding a bad record.
  function parseDataFile(text, today, opts) {
    var t = String(text == null ? "" : text).trim();
    if (!t) return { err: "The file is empty. Nothing was loaded." };
    var d;
    try { d = JSON.parse(t); } catch (x) { return { err: "The file is not readable JSON (it may be cut off or damaged). Nothing was loaded." }; }
    if (!d || d.format !== FORMAT) return { err: "This is not a backup from this tool (format tag missing). Nothing was loaded." };
    if (d.version !== VERSION) return { err: "Backup version " + d.version + " is not supported by this version of the tool. Nothing was loaded." };
    if (!Array.isArray(d.products) || !Array.isArray(d.interactions)) return { err: "The backup is missing its product or interaction list. Nothing was loaded." };
    if (!(opts && opts.allowEmpty) && !d.products.length && !d.interactions.length) return { err: "The backup holds no records. Nothing was loaded." };
    var out = emptyData(), errs = [], ids = {};
    function take(list, toRaw, validate, label, into) {
      list.forEach(function (rec, i) {
        var v;
        try { v = validate(toRaw(rec), today); } catch (x) { v = { errors: ["unreadable record"] }; }
        if (v.errors) { errs.push(label + " " + (i + 1) + ": " + v.errors.join("; ")); return; }
        if (!v.record.id || ids[v.record.id]) v.record.id = newId(ids);
        ids[v.record.id] = 1;
        into.push(v.record);
      });
    }
    take(d.products, productToRaw, validateProduct, "Product", out.products);
    take(d.interactions, interactionToRaw, validateInteraction, "Interaction", out.interactions);
    if (errs.length) return { err: "The backup has " + errs.length + " bad record(s). Nothing was loaded.", details: errs };
    return { data: out };
  }
  var idSeq = 0;
  function newId(taken) {
    var id;
    do { id = "r" + Date.now().toString(36) + (idSeq++).toString(36); } while (taken && taken[id]);
    return id;
  }

  // ---- CSV (RFC 4180 style: quotes, doubled quotes, commas and newlines inside quotes).
  function parseCsv(text) {
    var s = String(text == null ? "" : text).replace(/^\uFEFF/, ""), rows = [], row = [], f = "", q = false, i = 0, any = false;
    for (; i < s.length; i++) {
      var c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      } else if (c === '"' && f === "") { q = true; any = true; }
      else if (c === ",") { row.push(f); f = ""; any = true; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        row.push(f); f = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = []; any = false;
      } else { f += c; any = true; }
    }
    if (q) return { err: "The CSV ends inside a quoted value: the file is cut off or a quote is unmatched. Nothing was imported." };
    if (any || f !== "") { row.push(f); rows.push(row); }
    return { rows: rows };
  }
  function importCsv(text, layout, today) {
    var cols = CSV_LAYOUTS[layout];
    if (!cols) return { err: "Unknown import layout" };
    var p = parseCsv(text);
    if (p.err) return p;
    if (!p.rows.length) return { err: "The CSV file is empty. Nothing was imported." };
    var head = p.rows[0].map(function (h) { return h.trim().toLowerCase(); });
    if (head.join(",") !== cols.join(",")) return { err: "The first row must be exactly: " + cols.join(",") + " — got: " + p.rows[0].join(",") + ". Nothing was imported." };
    if (p.rows.length < 2) return { err: "The CSV has a header row but no records. Nothing was imported." };
    var recs = [], errs = [];
    for (var i = 1; i < p.rows.length; i++) {
      var r = p.rows[i];
      if (r.length !== cols.length) { errs.push("Row " + (i + 1) + ": has " + r.length + " columns, expected " + cols.length); continue; }
      var o = {}; cols.forEach(function (c, j) { o[c] = r[j]; });
      var v = layout === "products"
        ? validateProduct({ kind: o.kind, name: o.name, code: o.code, maker: o.maker, composition: o.composition, form: o.form, packUnits: o.pack_units, packUnit: o.pack_unit, mrp: o.mrp, priceDate: o.price_date, source: o.source }, today)
        : validateInteraction({ a: o.drug_a, b: o.drug_b, severity: o.severity, effect: o.effect, advice: o.advice, source: o.source, sourceDate: o.source_date }, today);
      if (v.errors) errs.push("Row " + (i + 1) + ": " + v.errors.join("; ")); else recs.push(v.record);
    }
    if (errs.length) return { err: errs.length + " row(s) are wrong. Nothing was imported — fix them and import the whole file again.", details: errs };
    return { records: recs };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = {};
  var api = (typeof module !== "undefined" && module.exports) ? module.exports : (root.GSIC = {});
  [["FORMAT", FORMAT], ["VERSION", VERSION], ["SEVERITIES", SEVERITIES], ["CSV_LAYOUTS", CSV_LAYOUTS], ["UNITS", UNITS]].forEach(function (kv) { api[kv[0]] = kv[1]; });
  Object.assign(api, { severity: severity, unitOf: unitOf, key: key, formKey: formKey, parseDecimal: parseDecimal, parseMoney: parseMoney,
    parseCount: parseCount, paiseInput: paiseInput, formatPaise: formatPaise, divRound: divRound, parseDate: parseDate, daysBetween: daysBetween,
    localToday: localToday, parseComposition: parseComposition, formatComposition: formatComposition, sameStrength: sameStrength,
    compositionSig: compositionSig, validateProduct: validateProduct, productToRaw: productToRaw, validateInteraction: validateInteraction,
    interactionToRaw: interactionToRaw, emptyData: emptyData, parseDataFile: parseDataFile, newId: newId, parseCsv: parseCsv, importCsv: importCsv });
})(typeof window !== "undefined" ? window : this);
