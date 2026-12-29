"use strict";
// All drug names, interactions and prices here are MADE UP. They test the engine, not pharmacology.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../assets/core.js");
const E = require("../assets/engine.js");

const TODAY = "2026-12-29";
function product(o) {
  const v = C.validateProduct(Object.assign({ kind: "brand", form: "Tablet", packUnits: "10", packUnit: "tablet", mrp: "50.00", priceDate: "2026-12-01", source: "pack label" }, o), TODAY);
  assert.ok(v.record, JSON.stringify(v.errors));
  v.record.id = C.newId();
  return v.record;
}
function inter(o) {
  const v = C.validateInteraction(Object.assign({ severity: "major", effect: "made-up effect", source: "Made-up reference, 3rd ed.", sourceDate: "2026-01-01" }, o), TODAY);
  assert.ok(v.record, JSON.stringify(v.errors));
  v.record.id = C.newId();
  return v.record;
}
function data(products, interactions) { return { format: C.FORMAT, version: C.VERSION, products: products || [], interactions: interactions || [] }; }

const BRAND = product({ name: "Febrinil-650", composition: "Moleculine 650 mg", mrp: "32.00", packUnits: "15" });
const COMBO = product({ name: "Duocillin", composition: "Alphacillin 500 mg + Clavulite 125 mg" });
const OTHER = product({ name: "Coagex", composition: "Betazole 5 mg" });
const IX = [inter({ a: "Moleculine", b: "Betazole", severity: "moderate", effect: "raises Betazole level" }),
  inter({ a: "Alphacillin", b: "Betazole", severity: "contraindicated", effect: "made-up danger" })];

// ---------- Risk 1: "no interaction found" when nothing was really checked ----------
test("risk 1: empty interaction data reports nothing checked, never 'no interactions'", () => {
  const r = E.checkInteractions("Febrinil-650\nCoagex", data([BRAND, OTHER], []));
  assert.equal(r.verdict.kind, "no-data");
  assert.match(r.verdict.text, /nothing was checked/);
  assert.doesNotMatch(r.verdict.text, /safe|no interaction/i);
});

test("risk 1: a molecule the interaction data never mentions makes the pair 'not covered', not clear", () => {
  const lone = product({ name: "Solox", composition: "Gammadine 10 mg" });
  const r = E.checkInteractions("Solox\nCoagex", data([lone, OTHER], IX));
  assert.equal(r.pairs.length, 1);
  assert.equal(r.pairs[0].state, "not-covered");
  assert.deepEqual(r.pairs[0].missing, ["Gammadine"]);
  assert.equal(r.verdict.kind, "incomplete");
  assert.match(r.verdict.text, /never mentions/);
});

test("risk 1: a covered pair with no record says it is not evidence of safety", () => {
  const r = E.checkInteractions("Moleculine\nAlphacillin", data([], IX));
  assert.equal(r.pairs[0].state, "no-record");
  assert.equal(r.verdict.kind, "no-record");
  assert.match(r.verdict.text, /not evidence the combination is safe/);
});

test("recorded pairs come first, most severe first, and combination products expand to every molecule", () => {
  const r = E.checkInteractions("Febrinil-650\nDuocillin\nCoagex", data([BRAND, COMBO, OTHER], IX));
  const rec = r.pairs.filter((p) => p.state === "recorded");
  assert.equal(rec.length, 2);
  assert.equal(rec[0].records[0].severity, "contraindicated");
  assert.equal(rec[0].a.label + "/" + rec[0].b.label, "Alphacillin/Betazole");
  assert.equal(rec[1].records[0].severity, "moderate");
  assert.equal(r.pairs[0].state, "recorded");
  // Clavulite is not in the interaction data: its pairs are not covered, so the check is incomplete
  assert.ok(r.pairs.some((p) => p.state === "not-covered" && p.missing.includes("Clavulite")));
  assert.equal(r.verdict.kind, "recorded");
  assert.match(r.verdict.text, /Not checked/);
});

test("a record is found whichever order the pair was entered or typed", () => {
  const a = E.checkInteractions("Betazole\nMoleculine", data([], IX));
  const b = E.checkInteractions("Moleculine\nBetazole", data([], IX));
  assert.equal(a.pairs[0].state, "recorded");
  assert.equal(b.pairs[0].state, "recorded");
});

// ---------- Risk 2: a name not recognised, ambiguous, or typed two ways ----------
test("risk 2: case, spaces and punctuation are ignored when matching names", () => {
  const r = E.checkInteractions("febrinil 650\nCOAGEX", data([BRAND, OTHER], IX));
  assert.deepEqual(r.items.map((i) => i.status), ["product", "product"]);
  assert.equal(r.pairs[0].state, "recorded");
});

test("risk 2: an unknown name is reported, not silently dropped, with look-alikes", () => {
  const r = E.checkInteractions("Febrinl-650\nCoagex", data([BRAND, OTHER], IX));
  assert.equal(r.items[0].status, "unknown");
  assert.ok(r.items[0].lookalikes.includes("Febrinil-650"));
  assert.equal(r.verdict.kind, "too-few");
  assert.match(r.verdict.text, /1 name\(s\) not recognised/);
});

test("risk 2: one name with two different compositions is ambiguous and not checked", () => {
  const a = product({ name: "Twinex", composition: "Moleculine 500 mg" });
  const b = product({ name: "TWINEX", composition: "Moleculine 650 mg" });
  const r = E.checkInteractions("Twinex\nBetazole", data([a, b], IX));
  assert.equal(r.items[0].status, "ambiguous");
  assert.equal(r.pairs.length, 0);
  assert.match(r.verdict.text, /ambiguous/);
});

test("risk 2: a molecule typed with a strength is read as the molecule, and says so", () => {
  const r = E.checkInteractions("Moleculine 650 mg\nBetazole", data([], IX));
  assert.equal(r.items[0].status, "molecule");
  assert.match(r.items[0].note, /strength you typed was ignored/);
  assert.equal(r.pairs[0].state, "recorded");
});

test("risk 2: a salt-name variant is not matched silently; it is shown as a look-alike", () => {
  const p = product({ name: "Glucofix", composition: "Deltamin hydrochloride 500 mg" });
  const ix = [inter({ a: "Deltamin", b: "Betazole" })];
  const r = E.checkInteractions("Glucofix\nBetazole", data([p], ix));
  assert.equal(r.pairs[0].state, "not-covered");
  assert.deepEqual(r.pairs[0].lookalikes["Deltamin hydrochloride"], ["Deltamin"]);
});

test("risk 2: the same molecule in two items is flagged as a duplicate", () => {
  const gen = product({ name: "Moleculine generic", kind: "janaushadhi", composition: "Moleculine 500 mg" });
  const r = E.checkInteractions("Febrinil-650\nMoleculine generic\nCoagex", data([BRAND, gen, OTHER], IX));
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.duplicates[0].molecule, "Moleculine");
  assert.deepEqual(r.duplicates[0].items, [0, 1]);
  assert.match(r.verdict.text, /same molecule appears in more than one item/);
});

// ---------- Risk 3: a "substitute" that is not equivalent ----------
const JA_EXACT = product({ kind: "janaushadhi", name: "Moleculine Tablets IP 650 mg", code: "JA-0001", composition: "Moleculine 0.65 g", form: "Tablets IP", packUnits: "10", mrp: "9.50", source: "PMBJP list (made up)" });
const JA_500 = product({ kind: "janaushadhi", name: "Moleculine 500", composition: "Moleculine 500 mg", mrp: "6.00" });
const JA_SR = product({ kind: "janaushadhi", name: "Moleculine SR", composition: "Moleculine 650 mg", form: "Tablet SR", mrp: "12.00" });
const JA_COMBO = product({ kind: "janaushadhi", name: "Moleculine + Clavulite", composition: "Moleculine 650 mg + Clavulite 50 mg", mrp: "15.00" });

test("risk 3: only same molecules, same strength (unit-converted) and same form count as a substitute", () => {
  const s = E.substitutes(BRAND, data([BRAND, JA_EXACT, JA_500, JA_SR, JA_COMBO], []));
  assert.deepEqual(s.exact.map((x) => x.product.name), ["Moleculine Tablets IP 650 mg"]);
  const why = Object.fromEntries(s.near.map((x) => [x.product.name, x.reasons.join("; ")]));
  assert.match(why["Moleculine 500"], /strength of Moleculine differs: brand 650 mg, this 500 mg/);
  assert.match(why["Moleculine SR"], /dosage form differs/);
  assert.match(why["Moleculine + Clavulite"], /also contains Clavulite/);
});

test("risk 3: strength units convert exactly (g/mg/mcg, mg/5ml vs mg/ml); IU never equals mg", () => {
  const s = (t) => C.parseComposition(t).items[0];
  assert.ok(C.sameStrength(s("X 0.5 g"), s("X 500 mg")));
  assert.ok(C.sameStrength(s("X 250 mcg"), s("X 0.25 mg")));
  assert.ok(C.sameStrength(s("X 125 mg/5ml"), s("X 25 mg/ml")));
  assert.ok(!C.sameStrength(s("X 500 mg"), s("X 501 mg")));
  assert.ok(!C.sameStrength(s("X 1000 IU"), s("X 1000 mg")));
  assert.ok(!C.sameStrength(s("X 1 %"), s("X 1 mg")));
});

test("risk 3: a pack counted in other units is never priced against the brand", () => {
  const strip = product({ kind: "janaushadhi", name: "Moleculine strip", composition: "Moleculine 650 mg", packUnits: "1", packUnit: "strip", mrp: "9.00" });
  const s = E.substitutes(BRAND, data([BRAND, strip], []));
  assert.equal(s.exact.length, 0);
  assert.match(s.near[0].reasons.join(), /prices cannot be compared/);
});

test("risk 3: no Jan Aushadhi data is distinguished from no match", () => {
  assert.equal(E.substitutes(BRAND, data([BRAND], [])).janaushadhiCount, 0);
  assert.equal(E.substitutes(BRAND, data([BRAND, JA_500], [])).janaushadhiCount, 1);
});

// ---------- Risk 4: a wrong price delta ----------
test("risk 4: different pack sizes are compared per unit — hand calculation", () => {
  // Brand: ₹32.00 for 15 tablets. JA: ₹9.50 for 10 tablets. For 15 tablets:
  // brand 32.00; generic 9.50 × 15/10 = 14.25; saving 17.75; 1 − (9.50/10)/(32/15) = 1 − 0.95/2.1333 = 55.47% → 55.5%
  const p = E.priceCompare(BRAND, JA_EXACT, 15n);
  assert.equal(p.brandCost, 3200n);
  assert.equal(p.genericCost, 1425n);
  assert.equal(p.delta, 1775n);
  assert.equal(p.cheaper, "generic");
  assert.equal(E.formatPct(p.pctTenths), "55.5%");
  assert.equal(p.brandUnit, 213n);   // 213.33 paise per tablet, shown rounded
  assert.equal(p.genericUnit, 95n);
});

test("risk 4: rounding is half away from zero at the paisa, each cost then subtracted", () => {
  // 1 tablet: brand 3200/15 = 213.333 → 213; generic 95. 7 tablets: 22400/15 = 1493.33 → 1493; generic 950 × 7/10 = 665 exactly
  assert.equal(E.priceCompare(BRAND, JA_EXACT, 1n).delta, 118n);
  const p = E.priceCompare(BRAND, JA_EXACT, 7n);
  assert.equal(p.brandCost, 1493n);
  assert.equal(p.genericCost, 665n);
  assert.equal(p.delta, 828n);
  assert.equal(C.divRound(5n, 2n), 3n);
  assert.equal(C.divRound(-5n, 2n), -3n);
});

test("risk 4: a generic that costs more says so with a negative delta", () => {
  const dear = product({ kind: "janaushadhi", name: "Moleculine dear", composition: "Moleculine 650 mg", packUnits: "10", mrp: "40.00" });
  const p = E.priceCompare(BRAND, dear, 15n);
  assert.equal(p.cheaper, "brand");
  assert.equal(p.delta, 3200n - 6000n);
  assert.equal(C.formatPaise(p.delta), "−₹28.00");
});

test("risk 4: a difference that rounds to nothing is flagged, not reported as no difference", () => {
  const a = product({ name: "A1", composition: "Moleculine 650 mg", packUnits: "3", mrp: "1.00" });
  const b = product({ kind: "janaushadhi", name: "B1", composition: "Moleculine 650 mg", packUnits: "1000", mrp: "333.30" });
  const p = E.priceCompare(a, b, 1n);
  assert.equal(p.delta, 0n);
  assert.equal(p.roundedToZero, true);
  assert.equal(p.cheaper, "generic");
  const same = E.priceCompare(a, a, 1n);
  assert.equal(same.roundedToZero, false);
  assert.equal(same.cheaper, "same");
});

test("risk 4: Indian grouping in money display", () => {
  assert.equal(C.formatPaise(12345678n), "₹1,23,456.78");
  assert.equal(C.formatPaise(5n), "₹0.05");
  assert.equal(C.formatPaise(100000n), "₹1,000.00");
});

// ---------- Risk 5: a typed number read wrongly ----------
test("risk 5: commas only as thousands separators, both groupings; others refused with the typed text", () => {
  assert.equal(C.parseMoney("1,00,000").paise, 10000000n);
  assert.equal(C.parseMoney("100,000.50").paise, 10000050n);
  assert.equal(C.parseMoney("1,234.5").paise, 123450n);
  for (const bad of ["1,5", "80,50", "1,00,00", "12,3456", "1.2.3", "₹50", "-5", "abc"]) {
    const r = C.parseMoney(bad);
    assert.ok(r.err, bad + " should be refused");
    assert.ok(r.err.includes(bad.trim()), "message names what was typed: " + r.err);
  }
  assert.match(C.parseMoney("12.345").err, /more than 2 decimal places/);
  assert.match(C.parseMoney("0").err, /more than ₹0/);
  assert.match(C.parseCount("1.5", "Pack size").err, /"1.5" must be a whole number/);
});

test("risk 5: every value the tool writes into its own form reads back unchanged", () => {
  for (const p of [BRAND, COMBO, JA_EXACT, product({ name: "Big", composition: "Vitamin D3 60,000 IU", mrp: "1,23,456.70" })]) {
    const v = C.validateProduct(C.productToRaw(p), TODAY);
    assert.ok(v.record, JSON.stringify(v.errors));
    assert.deepEqual(v.record, p);
  }
  for (const x of IX) assert.deepEqual(C.validateInteraction(C.interactionToRaw(x), TODAY).record, x);
  assert.equal(C.paiseInput(5), "0.05");
});

test("composition parsing: molecule names with digits, combinations, and refusals", () => {
  const c = C.parseComposition("Vitamin B12 500 mcg + Folic acid 1.5 mg").items;
  assert.deepEqual(c, [{ molecule: "Vitamin B12", strength: "500", unit: "mcg" }, { molecule: "Folic acid", strength: "1.5", unit: "mg" }]);
  assert.equal(C.parseComposition("Syrupine 125 mg/5 ml").items[0].unit, "mg/5ml");
  assert.match(C.parseComposition("Moleculine").err, /needs a molecule, a strength and a unit/);
  assert.match(C.parseComposition("X 5 mg + x 10 mg").err, /appears twice/);
  assert.match(C.parseComposition("X 1,5 mg").err, /comma may only separate thousands/);
  assert.match(C.parseComposition("X 0 mg").err, /zero/);
});

test("record validation: dates in the future, unknown severity and missing source are refused", () => {
  assert.ok(C.validateProduct({ kind: "brand", name: "X", composition: "X 1 mg", form: "Tablet", packUnits: "10", packUnit: "tablet", mrp: "1", priceDate: "2027-01-01", source: "s" }, TODAY).errors.some((e) => /after today/.test(e)));
  assert.ok(C.validateProduct({ kind: "generic", name: "X" }, TODAY).errors.some((e) => /Kind must be/.test(e)));
  assert.ok(C.validateInteraction({ a: "X", b: "x", severity: "bad", effect: "", source: "", sourceDate: "2026-02-30" }, TODAY).errors.length >= 5);
  assert.equal(C.parseDate("2026-02-30", TODAY, "d").err, 'd: "2026-02-30" is not a real date');
});

// ---------- Risk 6: a damaged file that opens as empty, or a partial import ----------
test("risk 6: a backup round-trips, and empty, cut-off, foreign or bad files are refused", () => {
  const d = data([BRAND, JA_EXACT], IX);
  const back = C.parseDataFile(JSON.stringify(d), TODAY);
  assert.deepEqual(back.data, d);
  assert.match(C.parseDataFile("", TODAY).err, /empty/);
  assert.match(C.parseDataFile(JSON.stringify(d).slice(0, 80), TODAY).err, /cut off/);
  assert.match(C.parseDataFile('{"products":[]}', TODAY).err, /not a backup from this tool/);
  assert.match(C.parseDataFile(JSON.stringify(data()), TODAY).err, /no records/);
  assert.ok(C.parseDataFile(JSON.stringify(data()), TODAY, { allowEmpty: true }).data);
  const broken = JSON.parse(JSON.stringify(d)); broken.products[1].mrpPaise = -5;
  const r = C.parseDataFile(JSON.stringify(broken), TODAY);
  assert.match(r.err, /1 bad record/);
  assert.match(r.details[0], /^Product 2:/);
});

test("risk 6: CSV import is all-or-nothing, with the header checked and row numbers named", () => {
  const head = C.CSV_LAYOUTS.products.join(",");
  const good = head + '\nbrand,Febrinil-650,,Made-up Pharma,Moleculine 650 mg,Tablet,15,tablet,"1,032.00",2026-12-01,pack label\r\n' +
    'janaushadhi,"Moleculine Tablets IP 650 mg",JA-1,PMBI,Moleculine 650 mg,Tablet,10,tablet,9.50,2026-11-01,"PMBJP list, Nov 2026"\n';
  const ok = C.importCsv(good, "products", TODAY);
  assert.equal(ok.records.length, 2);
  assert.equal(ok.records[0].mrpPaise, 103200);
  assert.equal(ok.records[1].source, "PMBJP list, Nov 2026");
  const bad = good + "brand,Bad,,,Moleculine,Tablet,10,tablet,1,5,2026-12-01,x\n";
  const r = C.importCsv(bad, "products", TODAY);
  assert.equal(r.records, undefined);
  assert.match(r.err, /Nothing was imported/);
  assert.match(r.details[0], /^Row 4:/);
  assert.match(C.importCsv("", "products", TODAY).err, /empty/);
  assert.match(C.importCsv(head + '\nbrand,"cut', "products", TODAY).err, /cut off/);
  assert.match(C.importCsv("name,mrp\nx,1", "products", TODAY).err, /first row must be exactly/);
  assert.match(C.importCsv(head + "\n", "products", TODAY).err, /no records/);
  const ih = C.CSV_LAYOUTS.interactions.join(",") + "\nMoleculine,Betazole,moderate,made up,,Ref 2nd ed,2026-01-01\n";
  assert.equal(C.importCsv(ih, "interactions", TODAY).records[0].severity, "moderate");
});

// ---------- The page itself ----------
const page = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8");
test("the page ships no clinical data or prices, and says the data is the operator's", () => {
  assert.match(page, /ships no interaction data and no prices/);
  assert.match(page, /this browser only/i);
  assert.match(page, /own layout/);
  for (const col of C.CSV_LAYOUTS.products.concat(C.CSV_LAYOUTS.interactions)) assert.ok(page.includes(col), "page documents column " + col);
});
test("every <option> has an explicit value and the severity list matches the engine", () => {
  for (const m of page.matchAll(/<option\b[^>]*>/g)) assert.match(m[0], /value=/);
  for (const s of C.SEVERITIES) assert.ok(page.includes('value="' + s.v + '"'), s.v);
  assert.doesNotMatch(app, /innerHTML\s*=\s*[^"']/); // no data ever goes through innerHTML
});

// ---------- Review, 29 Dec 2026 ----------
test("review: a record entered under a product name is matched, typed as the brand or as its molecule", () => {
  const brandIx = inter({ a: "Coagex", b: "Moleculine", severity: "major", effect: "made-up bleeding" });
  const cover = inter({ a: "Betazole", b: "Gammadine", severity: "minor" }); // Betazole is covered by another record too
  const d = data([BRAND, OTHER], [brandIx, cover]);
  for (const typed of ["Coagex\nFebrinil-650", "Betazole\nMoleculine"]) {
    const r = E.checkInteractions(typed, d);
    assert.equal(r.verdict.kind, "recorded", typed + ": " + r.verdict.text);
    assert.equal(r.pairs[0].records[0], brandIx);
  }
  // a combination product expands to every molecule, each pair once
  const r = E.checkInteractions("Alphacillin\nBetazole", data([COMBO, OTHER], [inter({ a: "Duocillin", b: "Coagex" })]));
  assert.equal(r.pairs[0].state, "recorded");
  assert.equal(r.pairs[0].records.length, 1);
});

test("review: an SR brand is never an exact match for an ordinary tablet, but SR matches Sustained Release", () => {
  const sr = product({ name: "Metfo SR 500", composition: "Moleculine 500 mg", form: "Tablet" });
  const plain = product({ kind: "janaushadhi", name: "Moleculine Tablets IP 500 mg", composition: "Moleculine 500 mg", form: "Tablets IP" });
  const ja = product({ kind: "janaushadhi", name: "Moleculine Sustained Release Tablets IP 500 mg", composition: "Moleculine 500 mg", form: "Tablet" });
  const s = E.substitutes(sr, data([sr, plain, ja], []));
  assert.deepEqual(s.exact.map((x) => x.product.name), [ja.name]);
  assert.equal(s.near.length, 1);
  assert.match(s.near[0].reasons.join(";"), /release type differs: brand extended\/modified release, this ordinary release/);
  const ec = product({ name: "Gastrocid EC", composition: "Moleculine 500 mg", form: "Tablet" });
  assert.equal(E.substitutes(ec, data([ec, ja], [])).exact.length, 0);
});
