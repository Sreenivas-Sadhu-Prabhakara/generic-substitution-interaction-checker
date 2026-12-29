# Generic substitution & interaction checker

A free, offline, single-page tool for clinics and pharmacies in India. Type two or more drugs to see
the interactions recorded in **your own reference data**, or type a brand to see its molecule, the
matching **Jan Aushadhi** generic and the rupee price difference. Part of **Open MSME**, open-source
tools for micro and small businesses in India and the Philippines.

**It ships no interaction data and no prices.** Every interaction record and every product (with its
MRP) is entered by you, each with its source and date. The tool is the engine that reads that data
carefully; it is an aid to your own judgement, not a clinical decision system.

## What it does

- **Interactions.** Each typed line is matched to a product or molecule in your data (case, spaces and
  punctuation ignored). Products expand to all their molecules, and so does an interaction record entered under a product name; every pair of molecules from different
  lines is looked up. Each pair is reported as **recorded** (with severity, effect, advice, source and
  source date), **not checked** (a molecule that no interaction record mentions), or **no record in your
  data** (both molecules known, this pair not recorded — explicitly *not* evidence of safety). Unrecognised
  and ambiguous names are listed and not checked, with similar names beside them. The same molecule
  arriving from two lines is flagged as a duplicate.
- **Generic substitute.** For a brand, lists Jan Aushadhi products with exactly the same molecules, the
  same strength of each (unit-converted exactly: 0.5 g = 500 mg; 125 mg/5 ml = 25 mg/ml), the same dosage
  form, the same release type read from the name and form (SR/ER/XL and similar never match an ordinary
  product; delayed-release/enteric-coated is a separate class) and a pack counted in the same unit. Each is priced against the brand for a quantity you choose.
  Products that share a molecule but differ are listed as *not equivalent*, with the reason, and never priced.
- **Your data.** Add, edit and delete products and interaction records; import them from CSV (this tool's
  own layout, all-or-nothing); download and restore a JSON backup.

### The price arithmetic

Money is held as integer paise and computed with BigInt; no binary floating point touches a rupee.
For `Q` units: brand cost = `Q × brand MRP ÷ brand pack size`, generic cost = `Q × generic MRP ÷ generic
pack size`, each rounded half away from zero to the paisa, then subtracted. The saving percentage is
`1 − (generic per-unit ÷ brand per-unit)`, to one decimal place. A real difference that rounds to
₹0.00 is reported as "less than ₹0.01"; a generic that costs more is reported as costing more.

Worked example (made up): brand 15 tablets for ₹32.00, Jan Aushadhi 10 tablets for ₹9.50, Q = 15:
brand ₹32.00, generic ₹14.25, difference ₹17.75, 55.5% less per tablet.

## Who it's for

Solo doctors and pharmacists who want to check a combination against the reference they already trust,
and offer a cheaper Jan Aushadhi product, at the counter.

## Rules it refers to

| Rule | What the tool does with it | Source | Checked |
|---|---|---|---|
| Pradhan Mantri Bhartiya Janaushadhi Pariyojana (PMBJP), Department of Pharmaceuticals | Jan Aushadhi products and MRPs are entered by you from the current PMBJP product list. No list or price is shipped: no current figure could be confirmed for this release (the build's law check returned "not settled"). | https://pharma-dept.gov.in/janaushadhi-scheme ; product search at janaushadhi.gov.in | 29 Dec 2026 |
| Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations, 2002 | Background only: doctors are expected to prescribe by generic name. The tool judges no prescription. | Reported back in force after the 2023 regulations were held in abeyance (next row) | 29 Dec 2026 |
| NMC Registered Medical Practitioner (Professional Conduct) Regulations, 2023 | Held in abeyance by NMC on 23 Aug 2023 "till further Gazette Notification". Not applied. A later notification was not found; check NMC. | https://theprint.in/india/amid-row-over-generic-drug-prescription-rule-nmc-puts-new-conduct-norms-for-doctors-on-hold/1729315 | 29 Dec 2026 |
| Drug interactions | None shipped. Every record is yours, from a reference you name, with its date. | Your reference | — |

No rate, threshold or deadline is built in.

## Install and run

A static page: no build step, no dependencies, no network calls.

```sh
python3 -m http.server 20262 --bind 127.0.0.1
```

Then open <http://127.0.0.1:20262/>. Tests (Node 18+): `node --test`.

### CSV layout (this tool's own, not a published format)

Products: `kind,name,code,maker,composition,form,pack_units,pack_unit,mrp,price_date,source`
— `kind` is `brand` or `janaushadhi`; `composition` like `Molecule 500 mg + Other 125 mg`
(units mcg, mg, g, mg/ml, mg/5ml, IU, %); `mrp` in rupees per pack; dates `YYYY-MM-DD`.

Interaction records: `drug_a,drug_b,severity,effect,advice,source,source_date` — `severity` is one of
`contraindicated`, `major`, `moderate`, `minor`, `unspecified`.

A comma in a number is accepted only as a thousands separator (`1,000`, `1,00,000`); `1,5` is refused.
A file with any bad row imports nothing and names each bad row.

## Where the data lives, and who can read it

In the browser's local storage for this page, on this device only. Nothing is sent anywhere and nothing
syncs between devices or browsers. Anyone who can use this browser profile can read it. No patient data
is stored: the drugs typed into the check are not saved. Backups are plain JSON files named
`generic-interaction-data-<date>.json`; keep them where only you can read them.

## Scope and accuracy — what it does NOT do

- It knows no interaction, dose, contraindication or price you have not entered. Its answers are only as
  good, and as current, as your data. Each result shows its source and date; each price its age in days.
- It does not decide whether a substitution may be dispensed, or whether two products are bioequivalent.
  Matching is on the composition, strength, dosage form and pack unit you entered.
- Molecule names must match: "Metformin" and "Metformin hydrochloride" are different names to the tool.
  It shows them as look-alikes but will not treat them as one.
- It does not check pairs inside one combination product, or allergies, doses, age, pregnancy, kidney or
  liver function.
- Dosage forms are compared ignoring word order, plurals and an IP/BP/USP tag; "Tablet" and
  "Film-coated tablet" are treated as different.
- Names are matched on the letters a–z and digits only; a name written only in another script is refused.

MIT licensed.
