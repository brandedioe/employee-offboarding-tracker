# HR Offboarding Tracker — QA Bug Log

**Date:** 17 Dec 2026 · **Tester:** Agent 3 (TEST/QA) · **Files tested:** `index.html`, `styles.css`, `app.js` (against `SPEC.md`)

## Automated tests

`tests/status.test.js` — run with `node tests/status.test.js` (no npm deps).
`app.js` is browser-only, so the suite loads the **real** `app.js` into a Node
`vm` sandbox with minimal DOM/`localStorage` stubs and drives its actual
functions and event handlers (toggle, final-pay change, form submit, filters).
No logic is duplicated in the tests.

| Run | Result |
|---|---|
| Before fixes | **42 passed, 4 failed** |
| After fixes | **46 passed, 0 failed** (exit 0) |

Coverage: status derivation (0/1/5/6 done; Ready vs Closed; amount-only,
date-only, explicit ₦0, negative amount), transitions incl. reverse
(In Progress → Closed directly, Closed → Ready on clearing amount/date,
→ Not Started), overdue (yesterday/today/tomorrow, Closed never, Ready yes),
persistence round-trip + simulated refresh, corrupt-data fallback, add/edit
(edit preserves clearances/pay/id/createdAt), invalid-input blocking,
dashboard totals (blank pay excluded), search + status + department filters
combined (AND), empty vs no-results states, XSS escaping, exact final-pay note.

## Bugs found

All four failing tests were on the **corrupt-storage path only** — every
normal UI path passed on the first run. All four are fixed in `app.js`
(small, targeted edits; no rewrite) and covered by regression tests.

### B1 — Impossible dates accepted via JS rollover · Low · ✅ Fixed
`isValidDateString("2026-02-31")` returned `true` because
`new Date("2026-02-31T00:00:00")` silently rolls over to 3 Mar. A corrupt
stored last-working-day/pay-date could display a different date than stored.
Not reachable from the date inputs. **Fix:** components must round-trip
(year/month/day), rejecting 2026-02-31 and 2026-02-29, keeping 2024-02-29.

### B2 — Corrupt negative final-pay amount kept · Low · ✅ Fixed
`sanitiseEmployee` kept `finalPayAmount: -50000` from storage (displayed as
"Entered: ₦-50,000"; dashboard sum and Closed rule already ignored it).
**Fix:** non-finite or negative amounts normalise to `null` (not entered).

### B3 — Blank-string amount became an entered ₦0 · Low · ✅ Fixed
Stored `"   "` (or `false`) became `0` via `Number(...)`, which with a pay
date would wrongly mark an employee **Closed** — spec says ₦0 counts only
when explicitly typed. **Fix:** only a real number or non-blank numeric
string counts as entered pay.

### B4 — Duplicate ids in storage kept · Low · ✅ Fixed
Two stored records sharing an `id` stayed duplicated; toggle/edit would hit
the first match and delete would remove both. **Fix:** `loadEmployees`
re-keys duplicate ids on load.

### B5 — No testable export from app.js · Low · ⚠️ Partly fixed
Originally no `window.OffboardingLogic` / `module.exports`, and top-level
`document` access means plain `require("./app.js")` in Node still throws
`ReferenceError: document is not defined` (verified). **Fix applied:** guarded
export block at end of `app.js` exposing `window.OffboardingLogic` (and
`module.exports` where present). Making `require()` work would need guarding
all DOM init — left alone as a bigger refactor; tests use the `vm` harness.

### B6 — Storage key differs from SPEC · Info · Open (decision for owner)
SPEC §4 says `localStorage["offboarding-tracker"]`; app uses
`"offboarding-tracker-v1"`. Harmless in itself (versioning is arguably
better), but anything checking the spec key literally would find no data.
Not changed — renaming now would orphan data already saved under `-v1`.

### B7 — Re-render drops keyboard focus · Low (a11y) · Open
Every toggle/pay change re-renders the whole list (`innerHTML`), destroying
the focused button/input; keyboard users lose their place after each toggle.
Mouse/touch unaffected. Fix would be focus restoration after render.

### B8 — Editing a since-deleted record silently no-ops · Low · Open
If the record being edited no longer exists at submit, the form resets with
no message, looking like a successful save. Edge case (needs delete-while-
editing, e.g. second tab). Suggest an error message in that branch.

### B9 — Sample-data button duplicates on repeat clicks · Info · Open
Each confirmed click adds another two "Sample — …" records. Clearly labelled
and deletable, confirm-gated; noted only.

### B10 — Salvaged records may lack department / last working day · Info · Open
`sanitiseEmployee` keeps a named record with blank department/date (shown as
"No department" / "Not set", never overdue). Reasonable salvage behaviour;
form validation still blocks creating such records through the UI.

## Manual checklist

| Check | Result | How verified |
|---|---|---|
| Empty data | ✅ Pass | Automated: zeroed dashboard (0 / 0 / ₦0), empty state shown, no-results hidden, no errors |
| Refresh persistence | ✅ Pass (simulated) | Automated round-trip: save → fresh load from stored JSON → records identical, Closed status intact. **Not** yet verified in a real browser refresh |
| Mobile layout | ✅ Pass (static review) | Viewport meta present; mobile-first CSS — dashboard 2-col, checklist/filters/final-pay 1-col, widening at 640px/960px; container `min(1180px, 100% - 32px)`; no fixed widths >100px; long names/amounts `overflow-wrap: anywhere`. **Not** visually rendered — worth one real-device/browser look |
| DOM wiring | ✅ Pass | Every `getElementById` in `app.js` exists in `index.html` (scripted cross-check) |
| Final-pay note verbatim | ✅ Pass | Exact Management note on every employee card (automated) |
| Exit types | ✅ Pass | All 4 spec options in the form select |

## Verdict

Core logic is correct and spec-compliant: status rules, reverse transitions,
overdue, filters/search, edit-preserves-clearances, and persistence all pass.
Remaining open items are low/info only. Recommended before submission: one
real-browser pass (add → toggle → pay → refresh; narrow/mobile width) since
QA here was Node-harness + static review, not a live browser.

## Real-browser pass (found after the Node run, both fixed)

### B11 — Typing the pay date saved year 0002 · High
The list was rebuilt on the first digit of the year, so `0002-..` was saved and the
employee could show as Closed. **Fix:** ignore years before 2000 and update only the
pay-related parts of the card. Regression test added (47 tests).

### B12 — First click after typing an amount was ignored · Medium
Leaving the amount field rebuilt the list, removing the button being clicked, so
the statement above that mouse/touch is unaffected was wrong. **Fix:** same
targeted card update. Checked in headless Chromium.
