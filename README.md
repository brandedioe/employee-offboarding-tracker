# Mini Employee Offboarding Tracker

Built as a take-home skills assessment (company details removed for this public version).

**Candidate:** Oluwasegun Israel Emmanuel · **Date:** 17 December 2026
**Stack:** Plain HTML + CSS + JavaScript (no framework, no build step)
**AI use:** built with AI assistance (Muse orchestrating 3 parallel subagents for spec, build and QA; final review/fixes by Claude). I reviewed the output, re-ran the full test suite myself (47/47) and own the result.

## How to run (2–3 lines)
Open `index.html` in any modern browser (double-click it — `file://` works).
No server, install, or internet needed. Data saves automatically in the browser's localStorage, so refreshing keeps everything.

## What it does
1. **Add employee** — name, department, exit type (Resignation / Termination / End of Contract / Other), last working day. All required, validated inline.
2. **Clearance checklist** — Handover, Manager, IT, Admin, Finance, HR; each toggles Done/Pending, with a progress bar.
3. **Auto status** (derived, never typed): Not Started (0/6 done) → In Progress (1–5/6) → Ready for Final Pay (6/6 done, pay incomplete) → Closed (6/6 done + final pay amount + pay date entered). Un-marking anything drops the status back correctly.
4. **Final pay** — NGN amount + pay date per employee, with the note: *"Final pay will be paid when salaries are paid, except where stated otherwise by Management."*
5. **Dashboard** — total exits, fully cleared count, overdue count, total final pay; filter by status and department, search by name.
6. **Persistence** — localStorage (`offboarding-tracker-v1`), saved on every change; empty/corrupt data falls back safely instead of crashing.
7. **Bonus** — search, edit (never overwrites clearances/final pay), overdue flag (last day passed + not Closed), delete with confirmation, optional clearly-labelled sample data button (starts empty — no fake records).

## Files
- `index.html` — page structure · `styles.css` — responsive styling, status colours, yellow editable inputs · `app.js` — logic in commented sections
- `SPEC.md` — Agent 1's 1-page spec · `QA-BUG-LOG.md` — Agent 3's bug log · `tests/status.test.js` — 47 automated tests (`node tests/status.test.js`, no dependencies)
