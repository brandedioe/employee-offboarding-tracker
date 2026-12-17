"use strict";
/*
 * HR Offboarding Tracker — automated tests (no npm deps).
 * Run:  node tests/status.test.js
 *
 * app.js is browser-only (top-level document/localStorage access, no
 * module.exports), so these tests load the REAL app.js into a Node `vm`
 * sandbox with minimal DOM/localStorage stubs and exercise its actual
 * functions and event handlers — no logic is duplicated here.
 * The only harness addition is a one-line epilogue appended to the source
 * string in memory (app.js on disk is untouched by the harness) exposing
 * its script-scoped functions/state for assertions.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const APP_SRC = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const STORAGE_KEY = "offboarding-tracker-v1"; // key app.js actually uses

/* ---------------- tiny test runner ---------------- */
let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (e) { failed++; failures.push(name + " :: " + e.message); console.log("FAIL  " + name + " :: " + e.message); }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg || "") + " expected " + b + ", got " + a);
}
function ok(cond, msg) { if (!cond) throw new Error(msg || "expected truthy"); }

/* ---------------- browser stubs ---------------- */
function loadApp(seedRaw) {
  const elements = {};
  function makeEl(id) {
    const el = {
      id, value: "", textContent: "", innerHTML: "", hidden: false,
      dataset: {}, listeners: {},
      addEventListener(type, fn) { el.listeners[type] = fn; },
      closest() { return { classList: { toggle() {} } }; },
      focus() {}, scrollIntoView() {},
      reset() { ["empName", "empDepartment", "empExitType", "empLastDay"]
        .forEach((i) => { if (elements[i]) elements[i].value = ""; }); },
    };
    return el;
  }
  const store = new Map();
  if (seedRaw !== undefined) store.set(STORAGE_KEY, seedRaw);
  const alerts = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: { getElementById(id) { return elements[id] || (elements[id] = makeEl(id)); } },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    crypto: globalThis.crypto,
    confirm: () => true,
    alert: (m) => alerts.push(m),
    Intl, Date, JSON, Math, Number, String, Object, Array, Set, Map,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  // Defaults the real HTML provides:
  sandbox.document.getElementById("statusFilter").value = "All";
  sandbox.document.getElementById("departmentFilter").value = "All";
  sandbox.document.getElementById("searchInput").value = "";

  const epilogue = `
;globalThis.__api = { getStatus, isOverdue, loadEmployees, saveEmployees,
  sanitiseEmployee, isValidDateString, formatNaira, getFilteredEmployees,
  employeeCardHtml, doneCount, isFullyCleared, hasFinalPay, startEditing,
  findEmployee, render,
  get employees() { return employees; }, set employees(v) { employees = v; } };`;
  vm.createContext(sandbox);
  vm.runInContext(APP_SRC + epilogue, sandbox, { filename: "app.js" });
  return { api: sandbox.__api, elements, store, alerts };
}

/* ---------------- fixtures ---------------- */
const KEYS = ["handover", "manager", "it", "admin", "finance", "hr"];
function emp(doneN, extra) {
  const clearances = {};
  KEYS.forEach((k, i) => { clearances[k] = i < doneN ? "Done" : "Pending"; });
  return Object.assign({
    id: "id-" + Math.random().toString(36).slice(2, 9),
    name: "Adaeze Okafor", department: "Operations", exitType: "Resignation",
    lastWorkingDay: "2099-01-01", clearances,
    finalPayAmount: null, finalPayDate: null,
    createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  }, extra || {});
}
function offsetDate(days) {
  const d = new Date(); d.setDate(d.getDate() + days);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const { api } = loadApp(undefined); // for pure-logic tests

/* ---------------- status rules ---------------- */
console.log("\nStatus derivation");
test("0 of 6 done = Not Started", () => eq(api.getStatus(emp(0)), "Not Started"));
test("1 of 6 done = In Progress", () => eq(api.getStatus(emp(1)), "In Progress"));
test("5 of 6 done = In Progress", () => eq(api.getStatus(emp(5)), "In Progress"));
test("6 of 6, no pay = Ready for Final Pay", () => eq(api.getStatus(emp(6)), "Ready for Final Pay"));
test("6 of 6, amount only = Ready", () =>
  eq(api.getStatus(emp(6, { finalPayAmount: 250000 })), "Ready for Final Pay"));
test("6 of 6, pay date only = Ready", () =>
  eq(api.getStatus(emp(6, { finalPayDate: "2026-12-31" })), "Ready for Final Pay"));
test("6 of 6 + amount + date = Closed", () =>
  eq(api.getStatus(emp(6, { finalPayAmount: 250000, finalPayDate: "2026-12-31" })), "Closed"));
test("amount 0 explicitly entered + date = Closed (spec: 0 counts)", () =>
  eq(api.getStatus(emp(6, { finalPayAmount: 0, finalPayDate: "2026-12-31" })), "Closed"));
test("negative amount never closes", () =>
  eq(api.getStatus(emp(6, { finalPayAmount: -5, finalPayDate: "2026-12-31" })), "Ready for Final Pay"));
test("pay entered early does not skip stages (3 done + pay = In Progress)", () =>
  eq(api.getStatus(emp(3, { finalPayAmount: 1, finalPayDate: "2026-12-31" })), "In Progress"));
test("isFullyCleared only at 6/6", () => {
  eq(api.isFullyCleared(emp(6)), true); eq(api.isFullyCleared(emp(5)), false);
});

/* ---------------- transitions via real event handlers ---------------- */
console.log("\nTransitions (toggle / final-pay handlers)");
function clickToggle(app, id, key) {
  const btn = { dataset: { action: "toggle-clearance", id, clearance: key } };
  app.elements.employeeList.listeners.click({ target: { closest: () => btn } });
}
function changePay(app, id, action, value) {
  const card = {
    classList: { toggle() {} },
    querySelector: () => ({ innerHTML: "" }),
  };
  const input = { dataset: { action, id }, value, closest(selector) { return selector === ".employee-card" ? card : input; } };
  app.elements.employeeList.listeners.change({ target: input });
}
test("In Progress -> Closed directly when pay pre-entered, reverse drops back", () => {
  const e = emp(5, { id: "t1", finalPayAmount: 100000, finalPayDate: "2026-12-31" });
  const app = loadApp(JSON.stringify([e]));
  eq(app.api.getStatus(app.api.employees[0]), "In Progress");
  clickToggle(app, "t1", "hr");
  eq(app.api.getStatus(app.api.employees[0]), "Closed");
  clickToggle(app, "t1", "hr"); // reverse
  eq(app.api.getStatus(app.api.employees[0]), "In Progress");
  KEYS.slice(0, 5).forEach((k) => clickToggle(app, "t1", k));
  eq(app.api.getStatus(app.api.employees[0]), "Not Started");
});
test("Ready -> Closed on entering amount+date; clearing either drops to Ready", () => {
  const app = loadApp(JSON.stringify([emp(6, { id: "t2" })]));
  eq(app.api.getStatus(app.api.employees[0]), "Ready for Final Pay");
  changePay(app, "t2", "final-pay-amount", "250000");
  eq(app.api.getStatus(app.api.employees[0]), "Ready for Final Pay");
  changePay(app, "t2", "final-pay-date", "2026-12-31");
  eq(app.api.getStatus(app.api.employees[0]), "Closed");
  changePay(app, "t2", "final-pay-amount", ""); // clear amount
  eq(app.api.employees[0].finalPayAmount, null);
  eq(app.api.getStatus(app.api.employees[0]), "Ready for Final Pay");
  changePay(app, "t2", "final-pay-amount", "0"); // explicit zero
  eq(app.api.getStatus(app.api.employees[0]), "Closed");
  changePay(app, "t2", "final-pay-date", ""); // clear date
  eq(app.api.getStatus(app.api.employees[0]), "Ready for Final Pay");
});
test("half-typed year in the pay date is not saved", () => {
  const app = loadApp();
  app.elements.empName.value = "Year Test";
  app.elements.empDepartment.value = "IT";
  app.elements.empExitType.value = "Resignation";
  app.elements.empLastDay.value = "2026-12-31";
  app.elements.employeeForm.listeners.submit({ preventDefault() {} });
  const saved = () => JSON.parse(app.store.get("offboarding-tracker-v1"))[0];
  changePay(app, saved().id, "final-pay-date", "0002-12-18");
  if (saved().finalPayDate !== null) throw new Error("saved " + saved().finalPayDate);
});

test("negative amount via input rejected with alert, value unchanged", () => {
  const app = loadApp(JSON.stringify([emp(6, { id: "t3", finalPayAmount: 5000 })]));
  changePay(app, "t3", "final-pay-amount", "-100");
  eq(app.api.employees[0].finalPayAmount, 5000);
  eq(app.alerts.length, 1);
});
test("toggle + pay changes persist to localStorage immediately", () => {
  const app = loadApp(JSON.stringify([emp(0, { id: "t4" })]));
  clickToggle(app, "t4", "it");
  changePay(app, "t4", "final-pay-amount", "75000");
  const saved = JSON.parse(app.store.get(STORAGE_KEY));
  eq(saved[0].clearances.it, "Done");
  eq(saved[0].finalPayAmount, 75000);
});

/* ---------------- overdue ---------------- */
console.log("\nOverdue");
test("last day yesterday + not Closed = overdue", () =>
  eq(api.isOverdue(emp(2, { lastWorkingDay: offsetDate(-1) })), true));
test("last day today = not overdue", () =>
  eq(api.isOverdue(emp(2, { lastWorkingDay: offsetDate(0) })), false));
test("last day tomorrow = not overdue", () =>
  eq(api.isOverdue(emp(0, { lastWorkingDay: offsetDate(1) })), false));
test("past last day but Closed = never overdue", () =>
  eq(api.isOverdue(emp(6, { lastWorkingDay: offsetDate(-30), finalPayAmount: 1, finalPayDate: "2026-01-01" })), false));
test("past last day + Ready = overdue", () =>
  eq(api.isOverdue(emp(6, { lastWorkingDay: offsetDate(-1) })), true));
test("invalid/missing last day = not overdue, no crash", () => {
  eq(api.isOverdue(emp(0, { lastWorkingDay: "" })), false);
  eq(api.isOverdue(emp(0, { lastWorkingDay: "garbage" })), false);
});

/* ---------------- persistence ---------------- */
console.log("\nPersistence");
test("serialize/deserialize round-trip preserves records exactly", () => {
  const seed = [emp(3, { id: "p1", finalPayAmount: 185000 }),
                emp(6, { id: "p2", name: "Tunde Bakare", finalPayAmount: 0, finalPayDate: "2026-12-31" })];
  const app1 = loadApp(JSON.stringify(seed));
  app1.api.saveEmployees();
  const stored = app1.store.get(STORAGE_KEY);
  eq(JSON.parse(stored), seed, "stored JSON");
  const app2 = loadApp(stored); // simulate refresh
  eq(app2.api.employees, seed, "reloaded employees");
  eq(app2.api.getStatus(app2.api.employees[1]), "Closed");
});
test("missing key = empty list", () => eq(loadApp(undefined).api.employees, []));
test("corrupt JSON falls back to [] without crashing", () =>
  eq(loadApp("{not json!!").api.employees, []));
test("non-array JSON falls back to []", () => {
  eq(loadApp('{"a":1}').api.employees, []);
  eq(loadApp('"hello"').api.employees, []);
  eq(loadApp("42").api.employees, []);
});
test("broken records filtered, salvageable records normalised", () => {
  const app = loadApp(JSON.stringify([null, 42, "x", { name: "  " },
    { name: "  Ngozi  ", exitType: "Fired", clearances: { it: true, hr: "done" } }]));
  eq(app.api.employees.length, 1);
  const e = app.api.employees[0];
  eq(e.name, "Ngozi"); eq(e.exitType, "Other");
  eq(e.clearances.it, "Done"); eq(e.clearances.hr, "Pending"); // only exact "Done"/true
  eq(e.clearances.handover, "Pending");
  eq(e.finalPayAmount, null); eq(e.finalPayDate, null);
  ok(e.id, "id generated");
});
test("corrupt negative final-pay amount is discarded, not kept", () => {
  const app = loadApp(JSON.stringify([emp(6, { id: "n1", finalPayAmount: -50000, finalPayDate: "2026-12-31" })]));
  eq(app.api.employees[0].finalPayAmount, null);
});
test("corrupt blank-string amount is 'not entered', not ₦0", () => {
  const app = loadApp(JSON.stringify([emp(6, { id: "n2", finalPayAmount: "   ", finalPayDate: "2026-12-31" })]));
  eq(app.api.employees[0].finalPayAmount, null);
  eq(app.api.getStatus(app.api.employees[0]), "Ready for Final Pay");
});
test("impossible calendar date 2026-02-31 rejected (no JS rollover)", () => {
  eq(api.isValidDateString("2026-02-31"), false);
  eq(api.isValidDateString("2026-02-28"), true);
  eq(api.isValidDateString("2024-02-29"), true);  // leap year
  eq(api.isValidDateString("2026-02-29"), false); // not a leap year
  eq(api.isValidDateString("2026-13-01"), false);
  eq(api.isValidDateString("17/12/2026"), false);
  eq(api.isValidDateString(null), false);
});
test("duplicate ids in storage are made unique (toggle/delete hit one record)", () => {
  const app = loadApp(JSON.stringify([emp(0, { id: "dup", name: "A" }), emp(0, { id: "dup", name: "B" })]));
  const ids = app.api.employees.map((e) => e.id);
  eq(new Set(ids).size, 2);
});
test("duplicate names allowed and kept as separate records", () => {
  const app = loadApp(JSON.stringify([emp(0, { id: "d1" }), emp(1, { id: "d2" })]));
  eq(app.api.employees.length, 2);
  eq(app.api.employees[0].name, app.api.employees[1].name);
});

/* ---------------- add / edit ---------------- */
console.log("\nAdd / edit");
function submitForm(app, fields) {
  Object.entries(fields).forEach(([id, v]) => { app.elements[id].value = v; });
  app.elements.employeeForm.listeners.submit({ preventDefault() {} });
}
test("add employee: all Pending, no pay, Not Started, persisted", () => {
  const app = loadApp(undefined);
  submitForm(app, { editingId: "", empName: "  New Person ", empDepartment: "IT",
                    empExitType: "Termination", empLastDay: "2026-12-20" });
  eq(app.api.employees.length, 1);
  const e = app.api.employees[0];
  eq(e.name, "New Person");
  eq(api.doneCount(e), 0); eq(e.finalPayAmount, null); eq(e.finalPayDate, null);
  eq(app.api.getStatus(e), "Not Started");
  eq(JSON.parse(app.store.get(STORAGE_KEY)).length, 1);
});
test("invalid add (blank name/department/exit type/date) blocked with error", () => {
  const app = loadApp(undefined);
  submitForm(app, { editingId: "", empName: " ", empDepartment: "", empExitType: "", empLastDay: "" });
  eq(app.api.employees.length, 0);
  eq(app.elements.formError.hidden, false);
  ok(app.elements.formError.textContent.includes("employee name"), "error names missing fields");
});
test("edit preserves clearances, final pay, id and createdAt", () => {
  const before = emp(3, { id: "e1", finalPayAmount: 320000, finalPayDate: "2026-12-31" });
  const app = loadApp(JSON.stringify([before]));
  app.api.startEditing(app.api.employees[0]);
  eq(app.elements.empName.value, before.name); // pre-filled
  submitForm(app, { empName: "Renamed Person", empDepartment: "Finance",
                    empExitType: "Other", empLastDay: "2027-01-15" }); // editingId set by startEditing
  const after = app.api.employees[0];
  eq(app.api.employees.length, 1, "edit must not create a second record");
  eq(after.name, "Renamed Person"); eq(after.department, "Finance");
  eq(after.clearances, before.clearances, "clearances preserved");
  eq(after.finalPayAmount, 320000); eq(after.finalPayDate, "2026-12-31");
  eq(after.id, "e1"); eq(after.createdAt, before.createdAt);
  const saved = JSON.parse(app.store.get(STORAGE_KEY))[0];
  eq(saved.clearances, before.clearances, "persisted clearances preserved");
});

/* ---------------- dashboard totals ---------------- */
console.log("\nDashboard");
test("total final pay sums entered amounts only (blank excluded, 0 adds 0)", () => {
  const app = loadApp(JSON.stringify([
    emp(6, { id: "s1", finalPayAmount: 250000 }), emp(2, { id: "s2", finalPayAmount: 185000 }),
    emp(0, { id: "s3" }), emp(6, { id: "s4", finalPayAmount: 0, finalPayDate: "2026-12-31" })]));
  eq(app.elements.statTotal.textContent, 4);
  eq(app.elements.statCleared.textContent, 2);
  eq(app.elements.statFinalPay.textContent, "₦435,000");
});
test("empty data: zeroed dashboard + empty state shown, no-results hidden", () => {
  const app = loadApp(undefined);
  eq(app.elements.statTotal.textContent, 0);
  eq(app.elements.statCleared.textContent, 0);
  eq(app.elements.statFinalPay.textContent, "₦0");
  eq(app.elements.emptyState.hidden, false);
  eq(app.elements.noResultsState.hidden, true);
});
test("formatNaira formats with commas and ₦", () => {
  eq(api.formatNaira(250000), "₦250,000");
  eq(api.formatNaira(0), "₦0");
  eq(api.formatNaira(null), "₦0");
});

/* ---------------- filters & search ---------------- */
console.log("\nFilters / search");
const filterSeed = JSON.stringify([
  emp(0, { id: "f1", name: "Adaeze Okafor", department: "Operations" }),
  emp(3, { id: "f2", name: "adaeze Bello", department: "Finance" }),
  emp(6, { id: "f3", name: "Tunde Bakare", department: "Finance" }),
  emp(6, { id: "f4", name: "Funmi Ade", department: "IT", finalPayAmount: 1, finalPayDate: "2026-12-31" }),
]);
function filteredIds(app, { search = "", status = "All", dept = "All" }) {
  app.elements.searchInput.value = search;
  app.elements.statusFilter.value = status;
  app.elements.departmentFilter.value = dept;
  return app.api.getFilteredEmployees().map((e) => e.id);
}
test("All/All/no search returns everyone", () =>
  eq(filteredIds(loadApp(filterSeed), {}), ["f1", "f2", "f3", "f4"]));
test("search is partial + case-insensitive", () =>
  eq(filteredIds(loadApp(filterSeed), { search: "ADAEZE" }), ["f1", "f2"]));
test("status filter (incl. Ready vs Closed distinction)", () => {
  const app = loadApp(filterSeed);
  eq(filteredIds(app, { status: "Ready for Final Pay" }), ["f3"]);
  eq(filteredIds(app, { status: "Closed" }), ["f4"]);
  eq(filteredIds(app, { status: "Not Started" }), ["f1"]);
});
test("department filter", () =>
  eq(filteredIds(loadApp(filterSeed), { dept: "Finance" }), ["f2", "f3"]));
test("filters combine with AND (search + status + department)", () => {
  const app = loadApp(filterSeed);
  eq(filteredIds(app, { search: "adaeze", status: "In Progress", dept: "Finance" }), ["f2"]);
  eq(filteredIds(app, { search: "adaeze", status: "Closed", dept: "Finance" }), []);
});
test("no-match filter shows no-results state, not empty state", () => {
  const app = loadApp(filterSeed);
  app.elements.searchInput.value = "zzzz";
  app.api.render();
  eq(app.elements.noResultsState.hidden, false);
  eq(app.elements.emptyState.hidden, true);
});

/* ---------------- rendering safety / copy ---------------- */
console.log("\nRendering");
test("employee name is HTML-escaped in card (XSS-safe)", () => {
  const html = api.employeeCardHtml(emp(0, { name: '<script>alert(1)</script>', department: '"><img src=x>' }));
  ok(!html.includes("<script>alert"), "raw script tag leaked");
  ok(html.includes("&lt;script&gt;"), "escaped name missing");
});
test("exact Management final-pay note shown on card", () => {
  const html = api.employeeCardHtml(emp(0));
  ok(html.includes("Final pay will be paid when salaries are paid, except where stated otherwise by Management."),
     "note verbatim");
});
test("overdue badge only when overdue", () => {
  ok(api.employeeCardHtml(emp(1, { lastWorkingDay: offsetDate(-2) })).includes("Overdue"));
  ok(!api.employeeCardHtml(emp(1, { lastWorkingDay: offsetDate(2) })).includes("badge-overdue"));
});

/* ---------------- summary ---------------- */
console.log(`\n${passed} passed, ${failed} failed`);
if (failures.length) { console.log("Failures:\n - " + failures.join("\n - ")); process.exit(1); }
