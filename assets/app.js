/* Page wiring: tabs, forms, rendering, local storage. Logic lives in core.js and engine.js.
   Every value shown comes from the operator's own data; all DOM text is set with textContent. */
(function () {
  "use strict";
  var C = window.GSIC, E = window.GSIE, KEY = "gsic-data";
  var data = C.emptyData(), broken = false;
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, kids) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach(function (k) {
      if (k == null || k === false) return;
      n.appendChild(typeof k === "string" ? document.createTextNode(k) : k);
    });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function today() { return C.localToday(); } // taken at the moment of use, never cached

  // ---- storage: memory changes only after the save succeeded
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (x) { storageError("This browser blocks local storage, so nothing can be saved here."); broken = true; return; }
    if (raw === null) return;
    var r = C.parseDataFile(raw, null, { allowEmpty: true });
    if (r.err) {
      broken = true;
      storageError("The data saved in this browser could not be read (" + r.err.replace(" Nothing was loaded.", "") + "). Nothing will be saved until you restore a backup or delete all data (Your data tab).");
      return;
    }
    data = r.data;
  }
  function save(next) {
    if (broken) { storageError("Saving is blocked because the saved data could not be read. Restore a backup or delete all data first."); return false; }
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (x) { storageError("Could not save in this browser (" + x.name + "). Your last change was NOT saved."); return false; }
    data = next; storageError("");
    renderAll();
    return true;
  }
  // Another tab of this browser saved: take its data, or this tab would check against a stale copy and
  // its next save would silently overwrite what the other tab added.
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY && e.key !== null) return;
    data = C.emptyData(); broken = false; storageError(""); load(); renderAll();
  });
  function storageError(t) { $("storage-error").textContent = t; }
  function copy(d) { return JSON.parse(JSON.stringify(d)); }

  function renderStatus() {
    var b = data.products.filter(function (p) { return p.kind === "brand"; }).length, j = data.products.length - b, n = data.interactions.length;
    var srcs = {}; data.interactions.forEach(function (x) { srcs[x.source] = 1; });
    $("data-status").textContent = "Your data in this browser: " + b + " brand product(s), " + j + " Jan Aushadhi product(s), " + n +
      " interaction record(s) from " + Object.keys(srcs).length + " source(s)." + (n ? "" : " With no interaction records, the interaction check cannot check anything.");
  }

  // ---- tabs
  var tabs = [].slice.call(document.querySelectorAll("[role=tab]"));
  function openTab(t) {
    tabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute("aria-selected", on ? "true" : "false");
      x.tabIndex = on ? 0 : -1;
      $(x.getAttribute("aria-controls")).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { openTab(t); });
    t.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      var n = tabs[(i + d + tabs.length) % tabs.length]; openTab(n); n.focus(); e.preventDefault();
    });
  });
  [].forEach.call(document.querySelectorAll("[data-print]"), function (b) { b.addEventListener("click", function () { window.print(); }); });

  // ---- interactions
  var STATE = { recorded: "Interaction recorded", "not-covered": "Not checked", "no-record": "No record in your data" };
  function sourceLine(x) { return el("p", "src", "Source: " + x.source + " (dated " + x.sourceDate + ")"); }
  function renderIx(r) {
    var out = clear($("ix-out"));
    out.appendChild(el("p", "verdict v-" + r.verdict.kind, r.verdict.text));
    out.appendChild(el("h3", "sub", "What each line was read as"));
    var ol = el("ol", "items");
    r.items.forEach(function (it) {
      var li = el("li", "item s-" + it.status, [el("strong", null, it.input), " — "]);
      if (it.status === "product") {
        var p = it.products[0];
        li.appendChild(document.createTextNode((p.kind === "brand" ? "brand" : "Jan Aushadhi product") + ": " + C.formatComposition(p.composition)));
      } else if (it.status === "molecule") {
        li.appendChild(document.createTextNode("molecule " + it.molecules[0].label + (it.note ? " (" + it.note + ")" : "")));
      } else if (it.status === "ambiguous") {
        li.appendChild(el("span", "bad", "AMBIGUOUS, not checked: " + it.note + ": " +
          it.products.map(function (p) { return C.formatComposition(p.composition); }).join(" | ") + ". Type the molecule names instead, or fix your data."));
      } else {
        li.appendChild(el("span", "bad", "NOT RECOGNISED, not checked." + (it.lookalikes.length ? " Similar names in your data: " + it.lookalikes.join(", ") + "." : " No similar name in your data.")));
      }
      ol.appendChild(li);
    });
    out.appendChild(ol);
    if (r.duplicates.length) {
      out.appendChild(el("h3", "sub", "Same molecule more than once"));
      var ul = el("ul", "pairs");
      r.duplicates.forEach(function (d) {
        ul.appendChild(el("li", "pair dup", d.molecule + " comes from lines " + d.items.map(function (n) { return n + 1; }).join(", ") +
          " (" + d.items.map(function (n) { return r.items[n].input; }).join(", ") + "). Check the total dose."));
      });
      out.appendChild(ul);
    }
    if (r.pairs.length) {
      out.appendChild(el("h3", "sub", "Pairs"));
      var pl = el("ul", "pairs");
      r.pairs.forEach(function (p) {
        var li = el("li", "pair st-" + p.state, [
          el("p", "ptop", [el("strong", null, p.a.label + " + " + p.b.label), el("span", "state", STATE[p.state])]),
          el("p", "from", "from line " + (p.i + 1) + " (" + r.items[p.i].input + ") and line " + (p.j + 1) + " (" + r.items[p.j].input + ")")
        ]);
        p.records.forEach(function (x) {
          var expanded = [C.key(x.a), C.key(x.b)].sort().join("|") !== [p.a.key, p.b.key].sort().join("|");
          li.appendChild(el("div", "rec sev-" + x.severity, [
            el("p", "sev", C.severity(x.severity).label),
            expanded ? el("p", null, "Recorded as " + x.a + " + " + x.b + " (a product, expanded to its molecules).") : null,
            el("p", null, x.effect), x.advice ? el("p", null, "Advice: " + x.advice) : null, sourceLine(x)]));
        });
        if (p.state === "not-covered") li.appendChild(el("p", null, p.missing.join(" and ") + (p.missing.length > 1 ? " have" : " has") + " no interaction record in your data, so this pair was not checked."));
        if (p.state === "no-record") li.appendChild(el("p", null, "Both molecules appear in other records, but not together. This is not evidence the pair is safe."));
        Object.keys(p.lookalikes).forEach(function (m) {
          li.appendChild(el("p", "bad", "Your interaction data has a similar name: " + p.lookalikes[m].join(", ") + ". If it is the same molecule as " + m + ", record both under one name."));
        });
        pl.appendChild(li);
      });
      out.appendChild(pl);
    }
    out.appendChild(el("p", "fine", "Checked " + today() + " against " + data.interactions.length + " interaction record(s) in this browser."));
  }
  $("ix-form").addEventListener("submit", function (e) { e.preventDefault(); renderIx(E.checkInteractions($("ix-drugs").value, data)); });
  $("ix-clear").addEventListener("click", function () { $("ix-drugs").value = ""; clear($("ix-out")).appendChild(el("p", "fine", "Enter at least two drugs and press Check.")); });

  // ---- substitution
  function age(d) { var n = C.daysBetween(d, today()); return n === 0 ? "today" : n + " day" + (n === 1 ? "" : "s") + " ago"; }
  function productFacts(p) {
    return el("dl", "facts", [
      el("dt", null, "Composition"), el("dd", null, C.formatComposition(p.composition)),
      el("dt", null, "Form"), el("dd", null, p.form),
      el("dt", null, "Pack"), el("dd", null, p.packUnits + " × " + p.packUnit + " for " + C.formatPaise(p.mrpPaise) + " MRP"),
      el("dt", null, "Price"), el("dd", null, "as on " + p.priceDate + " (" + age(p.priceDate) + "), source: " + p.source),
      p.code ? el("dt", null, "Code") : null, p.code ? el("dd", null, p.code) : null,
      p.maker ? el("dt", null, "Maker") : null, p.maker ? el("dd", null, p.maker) : null
    ]);
  }
  function matchedBrands() { return E.findBrand($("sub-brand").value, data).brands; }
  var lastBrand = null;
  $("sub-brand").addEventListener("input", function () {
    var b = matchedBrands(), k = C.key($("sub-brand").value);
    if (k !== lastBrand) { $("sub-qty").value = b.length === 1 ? String(b[0].packUnits) : ""; lastBrand = k; } // the quantity belongs to the brand: reset it when the brand changes
  });
  $("sub-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var out = clear($("sub-out")), text = $("sub-brand").value.trim();
    if (!text) { out.appendChild(el("p", "bad", "Type a brand name.")); return; }
    var f = E.findBrand(text, data);
    if (!f.brands.length) {
      out.appendChild(el("p", "verdict v-incomplete", '"' + text + '" is not a brand in your data.' +
        (f.janaushadhi.length ? " It is a Jan Aushadhi product in your data." : "") +
        (f.lookalikes.length ? " Similar names: " + f.lookalikes.join(", ") + "." : " Add it in Your data with its composition and MRP.")));
      return;
    }
    var q = C.parseCount($("sub-qty").value, "Quantity");
    if (q.err) { out.appendChild(el("p", "bad", q.err + ".")); return; }
    if (f.brands.length > 1) out.appendChild(el("p", "verdict v-incomplete", "Your data has " + f.brands.length + " brand records under this name. Each is shown separately; check which one you mean."));
    f.brands.forEach(function (b) {
      var box = el("div", "brandbox", [el("h3", "sub", b.name + (b.maker ? " — " + b.maker : "")), productFacts(b)]);
      var s = E.substitutes(b, data);
      if (!s.janaushadhiCount) box.appendChild(el("p", "verdict v-no-data", "Your data holds no Jan Aushadhi products, so nothing was compared. This does not mean no generic exists."));
      else if (!s.exact.length) box.appendChild(el("p", "verdict v-incomplete", "No Jan Aushadhi product in your data (" + s.janaushadhiCount + " held) matches exactly. That does not mean none exists: check the current PMBJP product list."));
      s.exact.forEach(function (x) {
        var g = x.product, pc = E.priceCompare(b, g, q.value), line;
        if (pc.cheaper === "same") line = "Same price per " + b.packUnit + ".";
        else if (pc.roundedToZero) line = "The difference is less than ₹0.01 for " + pc.qty + " × " + b.packUnit + " (it rounds to ₹0.00); the " + pc.cheaper + " is cheaper.";
        else if (pc.cheaper === "generic") line = "Saving " + C.formatPaise(pc.delta) + " for " + pc.qty + " × " + b.packUnit + " (" + E.formatPct(pc.pctTenths) + " less per unit).";
        else line = "The Jan Aushadhi product costs MORE: " + C.formatPaise(-pc.delta) + " extra for " + pc.qty + " × " + b.packUnit + ".";
        box.appendChild(el("div", "match", [
          el("p", "ptop", [el("strong", null, g.name), el("span", "state", "Same composition, strength and form")]),
          el("p", "result-line", line),
          el("table", "breakdown", [el("tbody", null, [
            el("tr", null, [el("td", null, "Brand, " + pc.qty + " × " + b.packUnit), el("td", "num", C.formatPaise(pc.brandCost))]),
            el("tr", null, [el("td", null, "Jan Aushadhi, " + pc.qty + " × " + g.packUnit), el("td", "num", C.formatPaise(pc.genericCost))]),
            el("tr", "total", [el("td", null, "Difference"), el("td", "num", C.formatPaise(pc.delta))]),
            el("tr", "sub", [el("td", null, "Per " + b.packUnit + ", rounded"), el("td", "num", C.formatPaise(pc.brandUnit) + " vs " + C.formatPaise(pc.genericUnit))])
          ])]),
          productFacts(g)
        ]));
      });
      if (s.near.length) {
        box.appendChild(el("h3", "sub", "Shares a molecule but NOT equivalent (not priced)"));
        var ul = el("ul", "pairs");
        s.near.forEach(function (x) { ul.appendChild(el("li", "pair st-not-covered", [el("strong", null, x.product.name), ": " + x.reasons.join("; ") + "."])); });
        box.appendChild(ul);
      }
      out.appendChild(box);
    });
    out.appendChild(el("p", "fine", "Each cost is rounded half away from zero to the paisa, then subtracted. Compared " + today() + "."));
  });

  // ---- data forms
  var PF = { kind: "pf-kind", name: "pf-name", code: "pf-code", maker: "pf-maker", composition: "pf-comp", form: "pf-form", packUnit: "pf-packunit", packUnits: "pf-pack", mrp: "pf-mrp", priceDate: "pf-date", source: "pf-source" };
  var IF = { a: "if-a", b: "if-b", severity: "if-sev", effect: "if-effect", advice: "if-advice", source: "if-source", sourceDate: "if-date" };
  var editing = { p: null, i: null };
  function readForm(map) { var o = {}; Object.keys(map).forEach(function (k) { o[k] = $(map[k]).value; }); return o; }
  function fillForm(map, raw) { Object.keys(map).forEach(function (k) { $(map[k]).value = raw[k] == null ? "" : raw[k]; }); }
  function showErrs(id, errs) { var ul = clear($(id)); (errs || []).forEach(function (e) { ul.appendChild(el("li", null, e)); }); }
  function setMode(w, id) {
    editing[w] = id;
    $(w === "p" ? "pf-mode" : "if-mode").textContent = id ? "editing" : "new";
    $(w === "p" ? "pf-cancel" : "if-cancel").hidden = !id;
  }
  function resetForm(w) {
    if (w === "p") { fillForm(PF, { kind: "brand" }); showErrs("pf-errs"); } else { fillForm(IF, {}); showErrs("if-errs"); }
    setMode(w, null);
  }
  function upsert(list, rec, id) {
    var next = copy(data), arr = next[list];
    if (id) { var at = arr.map(function (r) { return r.id; }).indexOf(id); rec.id = id; if (at < 0) return null; arr[at] = rec; }
    else { rec.id = C.newId(); arr.push(rec); }
    return next;
  }
  $("p-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = C.validateProduct(readForm(PF), today());
    if (v.errors) return showErrs("pf-errs", v.errors);
    var next = upsert("products", v.record, editing.p);
    if (!next) return showErrs("pf-errs", ["The record being edited no longer exists."]);
    if (save(next)) resetForm("p");
  });
  $("i-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = C.validateInteraction(readForm(IF), today());
    if (v.errors) return showErrs("if-errs", v.errors);
    var next = upsert("interactions", v.record, editing.i);
    if (!next) return showErrs("if-errs", ["The record being edited no longer exists."]);
    if (save(next)) resetForm("i");
  });
  $("pf-cancel").addEventListener("click", function () { resetForm("p"); });
  $("if-cancel").addEventListener("click", function () { resetForm("i"); });

  function recButtons(list, rec, w) {
    var ed = el("button", "btn ghost small", "Edit"), del = el("button", "btn ghost small", "Delete");
    ed.type = del.type = "button";
    ed.setAttribute("aria-label", "Edit " + (rec.name || rec.a + " + " + rec.b));
    del.setAttribute("aria-label", "Delete " + (rec.name || rec.a + " + " + rec.b));
    ed.addEventListener("click", function () {
      if (w === "p") { fillForm(PF, C.productToRaw(rec)); showErrs("pf-errs"); $("pf-name").focus(); }
      else { fillForm(IF, C.interactionToRaw(rec)); showErrs("if-errs"); $("if-a").focus(); }
      setMode(w, rec.id);
    });
    del.addEventListener("click", function () {
      if (!window.confirm("Delete this record? This cannot be undone (keep a backup).")) return;
      var next = copy(data); next[list] = next[list].filter(function (r) { return r.id !== rec.id; });
      if (save(next) && editing[w] === rec.id) resetForm(w);
    });
    return el("div", "btnrow", [ed, del]);
  }
  function renderRecords() {
    var f = $("rec-filter").value.trim().toLowerCase(), pl = clear($("prod-list")), il = clear($("inter-list"));
    var ps = data.products.filter(function (p) { return !f || JSON.stringify(p).toLowerCase().indexOf(f) >= 0; });
    var xs = data.interactions.filter(function (x) { return !f || JSON.stringify(x).toLowerCase().indexOf(f) >= 0; });
    ps.forEach(function (p) {
      pl.appendChild(el("li", "rec-item", [el("p", "ptop", [el("strong", null, p.name), el("span", "state", p.kind === "brand" ? "Brand" : "Jan Aushadhi")]), productFacts(p), recButtons("products", p, "p")]));
    });
    xs.forEach(function (x) {
      il.appendChild(el("li", "rec-item", [el("p", "ptop", [el("strong", null, x.a + " + " + x.b), el("span", "state", C.severity(x.severity).label)]),
        el("p", null, x.effect), x.advice ? el("p", null, "Advice: " + x.advice) : null, sourceLine(x), recButtons("interactions", x, "i")]));
    });
    if (!ps.length) pl.appendChild(el("li", "fine", data.products.length ? "No product matches the filter." : "No products yet. Add one above, or import a CSV."));
    if (!xs.length) il.appendChild(el("li", "fine", data.interactions.length ? "No record matches the filter." : "No interaction records yet. Until you add some, the interaction check cannot check anything."));
  }
  $("rec-filter").addEventListener("input", renderRecords);
  function renderBrandList() {
    var dl = clear($("brand-list")), seen = {};
    data.products.forEach(function (p) { if (p.kind === "brand" && !seen[C.key(p.name)]) { seen[C.key(p.name)] = 1; var o = el("option"); o.value = p.name; dl.appendChild(o); } });
  }

  // ---- import / backup
  function ioMsg(text, details, bad) {
    var m = clear($("io-msg"));
    m.appendChild(el("p", bad ? "bad" : "ok", text));
    if (details && details.length) { var ul = el("ul", "errs"); details.slice(0, 50).forEach(function (d) { ul.appendChild(el("li", null, d)); }); if (details.length > 50) ul.appendChild(el("li", null, "… and " + (details.length - 50) + " more")); m.appendChild(ul); }
  }
  function readFile(input, fn) {
    var f = input.files && input.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { input.value = ""; fn(String(rd.result)); };
    rd.onerror = function () { input.value = ""; ioMsg("The file could not be read. Nothing was changed.", null, true); };
    rd.readAsText(f);
  }
  function showHead() { $("csv-head").textContent = C.CSV_LAYOUTS[$("csv-layout").value].join(","); }
  $("csv-layout").addEventListener("change", showHead);
  $("csv-file").addEventListener("change", function () {
    var layout = $("csv-layout").value;
    readFile($("csv-file"), function (text) {
      var r = C.importCsv(text, layout, today());
      if (r.err) return ioMsg(r.err, r.details, true);
      var next = copy(data);
      r.records.forEach(function (rec) { rec.id = C.newId(); next[layout].push(rec); });
      if (save(next)) ioMsg("Imported " + r.records.length + " " + (layout === "products" ? "product" : "interaction") + " record(s).");
      else ioMsg("Import read correctly but could NOT be saved in this browser. Nothing was imported.", null, true);
    });
  });
  $("backup").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }), a = el("a");
    a.href = URL.createObjectURL(blob); a.download = "generic-interaction-data-" + today() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    ioMsg("Backup downloaded: " + data.products.length + " product(s), " + data.interactions.length + " interaction record(s).");
  });
  $("restore-file").addEventListener("change", function () {
    readFile($("restore-file"), function (text) {
      var r = C.parseDataFile(text, today());
      if (r.err) return ioMsg(r.err, r.details, true);
      if (!window.confirm("Replace ALL data in this browser with this backup (" + r.data.products.length + " products, " + r.data.interactions.length + " interaction records)?")) return ioMsg("Restore cancelled. Nothing was changed.");
      broken = false;
      if (save(r.data)) { resetForm("p"); resetForm("i"); ioMsg("Restored " + r.data.products.length + " product(s) and " + r.data.interactions.length + " interaction record(s)."); }
    });
  });
  $("wipe").addEventListener("click", function () {
    if (!window.confirm("Delete ALL products and interaction records from this browser? Download a backup first if you may need them.")) return;
    try { localStorage.removeItem(KEY); } catch (x) { return ioMsg("Could not delete the saved data in this browser.", null, true); }
    broken = false; data = C.emptyData(); storageError(""); resetForm("p"); resetForm("i"); renderAll();
    ioMsg("All data deleted from this browser.");
  });

  function renderAll() { renderStatus(); renderRecords(); renderBrandList(); }
  load(); showHead(); resetForm("p"); resetForm("i"); renderAll();
})();
