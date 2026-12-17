# HR — Mini Employee Offboarding Tracker: Spec

**Goal:** Single-page web app to track employee exits, department clearances, and final pay. No backend; data persists in browser.

## 1. Features

### Add / Edit Employee
- Fields: **Name** (required), **Department** (required), **Exit Type** (required: `Resignation` / `Termination` / `End of Contract` / `Other`), **Last Working Day** (required, date).
- Bonus: **Edit** an existing record (same form, pre-filled). Editing must preserve clearances and final pay unless explicitly changed in the form.

### Clearance Checklist (per employee)
Six items, each `Pending` (default) or `Done`:
1. Handover
2. Manager
3. IT
4. Admin
5. Finance
6. HR

Toggling an item updates status and dashboard immediately and persists.

### Final Pay
- **Amount** in NGN (₦), numeric, ≥ 0; display formatted (e.g. ₦250,000).
- **Pay Date** (date, optional until ready).
- Exact note shown wherever final pay is displayed/entered:
  > Final pay will be paid when salaries are paid, except where stated otherwise by Management.

### Dashboard
- Summary cards: **Total Exits**, **Fully Cleared** (all 6 Done), **Total Final Pay** (sum of entered amounts, ₦ formatted).
- **Filters:** by Status and by Department (plus `All`); filters combine (AND). Department options derived from existing records.
- Bonus: **Search** by name (case-insensitive, partial match; combines with filters).
- Bonus: **Overdue** indicator (see §3).

### Persistence
- All records saved to `localStorage` on every change; loaded on start. No server, no account.

## 2. Status Rules (auto-derived, never manually set)

Status is computed from clearances + final pay — it is not stored as an editable field.

| Status | Rule |
|---|---|
| **Not Started** | 0 of 6 clearances Done. |
| **In Progress** | 1–5 of 6 clearances Done. |
| **Ready for Final Pay** | All 6 Done, **but** final pay amount and/or pay date not yet entered. |
| **Closed** | All 6 Done **AND** final pay amount entered **AND** pay date entered. |

**Transitions:**
- Not Started → In Progress: first clearance marked Done.
- In Progress → Ready for Final Pay: sixth clearance marked Done (pay incomplete).
- Ready for Final Pay → Closed: both amount and date entered.
- In Progress → Closed directly: sixth clearance marked Done when amount + date were already entered.
- **Reverse transitions allowed:** marking any clearance back to Pending drops Closed/Ready → In Progress (or Not Started if none Done). Clearing amount or date drops Closed → Ready for Final Pay. This keeps status always truthful to current data.
- Note: amount `0` counts as entered only if explicitly typed; blank/`null` = not entered.

## 3. Edge Cases

- **Blank final pay:** Allowed at any stage; employee cannot reach Closed until amount + date present. Blank amounts excluded from Total Final Pay (not counted as ₦0 in a misleading way — sum of entered amounts only).
- **Overdue (bonus):** `Last Working Day < today` **AND** status ≠ Closed. Show badge/highlight. Closed records are never overdue; due today is not overdue.
- **Edit safety:** Opening/saving edit form must not reset clearances or final pay. Only fields changed by user change.
- **Empty data:** Friendly empty state (“No employees yet — add your first exit”) and zeroed dashboard (₦0, 0, 0); no errors. Filter/search with no matches shows “No results” state, distinct from empty-data state.
- **Invalid dates / input:** Require valid Last Working Day; reject empty name/department/exit type with inline validation. Pay amount must be a non-negative number (reject negative/non-numeric). Pay date, if entered, must be a valid date. Do not save invalid records.
- **Duplicate names:** Allowed (names are not unique IDs); each record has its own `id`. Do not block or merge duplicates. Search/filter may return multiple same-name records — department/last day disambiguates.

## 4. Data Model

```js
Employee {
  id: string,               // unique, e.g. crypto.randomUUID() / timestamp
  name: string,
  department: string,
  exitType: "Resignation" | "Termination" | "End of Contract" | "Other",
  lastWorkingDay: "YYYY-MM-DD",
  clearances: {
    handover: "Pending" | "Done",
    manager:  "Pending" | "Done",
    it:       "Pending" | "Done",
    admin:    "Pending" | "Done",
    finance:  "Pending" | "Done",
    hr:       "Pending" | "Done"
  },
  finalPayAmount: number | null,   // NGN, null = not entered
  finalPayDate: "YYYY-MM-DD" | null,
  createdAt: string, updatedAt: string  // ISO timestamps
  // status: derived, not stored (or cached + recomputed on load)
}
```
Storage: `localStorage["offboarding-tracker"] = JSON.stringify(Employee[])`. Guard parse errors → fall back to `[]`.

## 5. Acceptance Checklist

- [ ] Can add employee with name/department/exit type (4 options)/last working day; invalid input blocked with message.
- [ ] Six clearances each toggle Pending/Done; new employee starts all Pending = Not Started.
- [ ] Status auto-updates per §2, including Ready vs Closed distinction and reverse transitions.
- [ ] Final pay amount (₦ formatted) + pay date enterable; exact Management note displayed verbatim.
- [ ] Dashboard shows Total Exits, Fully Cleared, Total Final Pay; updates live on any change.
- [ ] Filter by status and department works (combined); bonus search by name works.
- [ ] Bonus: edit preserves clearances/pay; overdue badge only when last day passed and not Closed.
- [ ] Refresh page → all data, clearances, and pay persist via localStorage.
- [ ] Empty state, no-results state, duplicate names, and blank-pay cases handled without errors.
