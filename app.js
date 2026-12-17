"use strict";

/* ============================================================
   HR — Employee Offboarding Tracker
   Plain JavaScript, no framework. Data persists in localStorage.
   Open index.html directly (file://) — no server needed.
   ============================================================ */

/* ---------- Constants ---------- */

const STORAGE_KEY = "offboarding-tracker-v1";

// The six clearance steps every exiting employee must complete.
const CLEARANCES = [
  { key: "handover", label: "Handover" },
  { key: "manager",  label: "Manager" },
  { key: "it",       label: "IT" },
  { key: "admin",    label: "Admin" },
  { key: "finance",  label: "Finance" },
  { key: "hr",       label: "HR" },
];

// A date input reports years like 0002 while the year is still being typed.
const EARLIEST_DATE = "2000-01-01";

const EXIT_TYPES = ["Resignation", "Termination", "End of Contract", "Other"];

const FINAL_PAY_NOTE =
  "Final pay will be paid when salaries are paid, except where stated otherwise by Management.";

const STATUS_BADGE_CLASS = {
  "Not Started": "badge-not-started",
  "In Progress": "badge-in-progress",
  "Ready for Final Pay": "badge-ready",
  "Closed": "badge-closed",
};

/* ---------- State ---------- */

let employees = loadEmployees();

/* ---------- DOM references ---------- */

const form = document.getElementById("employeeForm");
const editingIdInput = document.getElementById("editingId");
const nameInput = document.getElementById("empName");
const departmentInput = document.getElementById("empDepartment");
const exitTypeInput = document.getElementById("empExitType");
const lastDayInput = document.getElementById("empLastDay");
const formHeading = document.getElementById("formHeading");
const formNote = document.getElementById("formNote");
const formError = document.getElementById("formError");
const submitBtn = document.getElementById("submitBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");

const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const departmentFilter = document.getElementById("departmentFilter");
const employeeList = document.getElementById("employeeList");
const emptyState = document.getElementById("emptyState");
const noResultsState = document.getElementById("noResultsState");
const resultCount = document.getElementById("resultCount");

/* ---------- Persistence (localStorage) ---------- */

// Load saved employees. Empty, missing or corrupt data must never crash
// the app — in those cases we simply start with an empty list.
function loadEmployees() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const records = parsed.map(sanitiseEmployee).filter(Boolean);
    // Corrupt/merged data could contain duplicate ids; toggle/edit/delete
    // look records up by id, so duplicates must be re-keyed, not kept.
    const seenIds = new Set();
    records.forEach((record) => {
      if (seenIds.has(record.id)) record.id = createId();
      seenIds.add(record.id);
    });
    return records;
  } catch (error) {
    console.warn("Saved offboarding data could not be read; starting empty.", error);
    return [];
  }
}

function saveEmployees() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(employees));
  } catch (error) {
    console.warn("Offboarding data could not be saved.", error);
  }
}

// Normalise one stored record into a safe, complete employee object.
// Returns null for records too broken to use.
function sanitiseEmployee(record) {
  if (!record || typeof record !== "object") return null;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!name) return null;

  const clearances = {};
  CLEARANCES.forEach(({ key }) => {
    const value = record.clearances && record.clearances[key];
    clearances[key] = value === "Done" || value === true ? "Done" : "Pending";
  });

  // Only a real number (or numeric string) counts as entered pay.
  // Blank strings, booleans and negatives are corrupt data -> not entered.
  // (Number(" ") and Number(false) are 0, which would fake an entered ₦0.)
  const rawAmount = record.finalPayAmount;
  const amount =
    typeof rawAmount === "number" ||
    (typeof rawAmount === "string" && rawAmount.trim() !== "")
      ? Number(rawAmount)
      : NaN;

  return {
    id: typeof record.id === "string" && record.id ? record.id : createId(),
    name,
    department: typeof record.department === "string" ? record.department.trim() : "",
    exitType: EXIT_TYPES.includes(record.exitType) ? record.exitType : "Other",
    lastWorkingDay: isValidDateString(record.lastWorkingDay) ? record.lastWorkingDay : "",
    clearances,
    finalPayAmount: Number.isFinite(amount) && amount >= 0 ? amount : null,
    finalPayDate: isValidDateString(record.finalPayDate) ? record.finalPayDate : null,
    createdAt: typeof record.createdAt === "string" ? record.createdAt : new Date().toISOString(),
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
  };
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "emp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}

/* ---------- Status logic ---------- */

function doneCount(employee) {
  return CLEARANCES.filter(({ key }) => employee.clearances[key] === "Done").length;
}

function isFullyCleared(employee) {
  return doneCount(employee) === CLEARANCES.length;
}

function hasFinalPay(employee) {
  return (
    typeof employee.finalPayAmount === "number" &&
    Number.isFinite(employee.finalPayAmount) &&
    employee.finalPayAmount >= 0 &&
    isValidDateString(employee.finalPayDate)
  );
}

/*
  Status is always derived from the checklist + final pay, never stored:
    0 of 6 done                                  -> Not Started
    1–5 of 6 done                                -> In Progress
    6 of 6 done, final pay incomplete            -> Ready for Final Pay
    6 of 6 done AND amount + pay date entered    -> Closed
*/
function getStatus(employee) {
  const done = doneCount(employee);
  if (done === 0) return "Not Started";
  if (done < CLEARANCES.length) return "In Progress";
  return hasFinalPay(employee) ? "Closed" : "Ready for Final Pay";
}

// Overdue = last working day is in the past and the exit is not Closed.
function isOverdue(employee) {
  return (
    isValidDateString(employee.lastWorkingDay) &&
    employee.lastWorkingDay < todayString() &&
    getStatus(employee) !== "Closed"
  );
}

/* ---------- Helpers ---------- */

// Escape user-entered text before putting it into HTML (XSS-safe).
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isValidDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00");
  if (Number.isNaN(date.getTime())) return false;
  // JS rolls impossible dates over (2026-02-31 -> 3 Mar), so verify the
  // components round-trip to reject dates that do not exist.
  const [year, month, day] = value.split("-").map(Number);
  return (
    date.getFullYear() === year &&
    date.getMonth() + 1 === month &&
    date.getDate() === day
  );
}

// Today's date as YYYY-MM-DD in the user's local timezone.
function todayString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// "2026-12-17" -> "17 Dec 2026" (parsed as a local date, no timezone shift).
function formatDate(value) {
  if (!isValidDateString(value)) return "Not set";
  return new Date(value + "T00:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const nairaFormatter = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function formatNaira(amount) {
  return nairaFormatter.format(amount || 0);
}

function findEmployee(id) {
  return employees.find((employee) => employee.id === id);
}

/* ---------- Rendering ---------- */

function render() {
  renderDashboard();
  renderDepartmentFilter();
  renderEmployeeList();
}

function renderDashboard() {
  const totalFinalPay = employees.reduce(
    (sum, employee) => sum + (employee.finalPayAmount >= 0 ? employee.finalPayAmount : 0),
    0
  );

  document.getElementById("statTotal").textContent = employees.length;
  document.getElementById("statCleared").textContent = employees.filter(isFullyCleared).length;
  document.getElementById("statOverdue").textContent = employees.filter(isOverdue).length;
  document.getElementById("statFinalPay").textContent = formatNaira(totalFinalPay);
}

// Department filter options come from the departments actually in use,
// so custom departments typed into the form are filterable too.
function renderDepartmentFilter() {
  const selected = departmentFilter.value || "All";
  const departments = [...new Set(employees.map((e) => e.department).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));

  departmentFilter.innerHTML =
    '<option value="All">All departments</option>' +
    departments
      .map((dept) => `<option value="${escapeHtml(dept)}">${escapeHtml(dept)}</option>`)
      .join("");

  // Keep the current selection if that department still exists.
  departmentFilter.value = departments.includes(selected) ? selected : "All";
}

function getFilteredEmployees() {
  const search = searchInput.value.trim().toLowerCase();
  const status = statusFilter.value;
  const department = departmentFilter.value;

  return employees.filter((employee) => {
    if (search && !employee.name.toLowerCase().includes(search)) return false;
    if (status !== "All" && getStatus(employee) !== status) return false;
    if (department !== "All" && employee.department !== department) return false;
    return true;
  });
}

function renderEmployeeList() {
  const filtered = getFilteredEmployees();

  emptyState.hidden = employees.length !== 0;
  noResultsState.hidden = !(employees.length > 0 && filtered.length === 0);
  resultCount.textContent =
    employees.length === 0
      ? ""
      : `Showing ${filtered.length} of ${employees.length} employee${employees.length === 1 ? "" : "s"}`;

  employeeList.innerHTML = filtered.map(employeeCardHtml).join("");
}

function finalPaySummaryHtml(employee) {
  if (employee.finalPayAmount === null) return "No final pay amount entered yet.";
  const amount = `Entered: <strong>${escapeHtml(formatNaira(employee.finalPayAmount))}</strong>`;
  if (!employee.finalPayDate) return amount;
  return `${amount} · Pay date: <strong>${escapeHtml(formatDate(employee.finalPayDate))}</strong>`;
}

/*
  Refresh only the parts of a card that depend on final pay. Rebuilding the
  whole list here would remove the field being typed in, and the button the
  user is in the middle of clicking.
*/
function updateCardAfterPayChange(card, employee) {
  const status = getStatus(employee);
  const overdue = isOverdue(employee);
  card.classList.toggle("is-overdue", overdue);
  card.classList.toggle("is-closed", status === "Closed");
  card.querySelector(".badges").innerHTML =
    (overdue ? '<span class="badge badge-overdue">⚠ Overdue</span>' : "") +
    `<span class="badge ${STATUS_BADGE_CLASS[status]}">${escapeHtml(status)}</span>`;
  card.querySelector(".final-pay-entered").innerHTML = finalPaySummaryHtml(employee);
  renderDashboard();
}

function employeeCardHtml(employee) {
  const status = getStatus(employee);
  const done = doneCount(employee);
  const percent = Math.round((done / CLEARANCES.length) * 100);
  const overdue = isOverdue(employee);

  const checklistItems = CLEARANCES.map(({ key, label }) => {
    const isDone = employee.clearances[key] === "Done";
    return `
      <li class="clearance-item">
        <span class="clearance-name">${escapeHtml(label)} clearance</span>
        <button type="button"
                class="toggle-btn ${isDone ? "toggle-done" : "toggle-pending"}"
                data-action="toggle-clearance"
                data-id="${escapeHtml(employee.id)}"
                data-clearance="${escapeHtml(key)}"
                aria-pressed="${isDone}"
                aria-label="${escapeHtml(label)} clearance for ${escapeHtml(employee.name)}: ${isDone ? "Done" : "Pending"}. Activate to mark ${isDone ? "Pending" : "Done"}.">
          ${isDone ? "✓ Done" : "Pending"}
        </button>
      </li>`;
  }).join("");

  return `
  <article class="employee-card ${overdue ? "is-overdue" : ""} ${status === "Closed" ? "is-closed" : ""}">
    <div class="card-top">
      <div>
        <h3 class="employee-name">${escapeHtml(employee.name)}</h3>
        <p class="employee-meta">
          ${escapeHtml(employee.department || "No department")} ·
          ${escapeHtml(employee.exitType)} ·
          Last working day: <strong>${escapeHtml(formatDate(employee.lastWorkingDay))}</strong>
        </p>
      </div>
      <div class="badges">
        ${overdue ? '<span class="badge badge-overdue">⚠ Overdue</span>' : ""}
        <span class="badge ${STATUS_BADGE_CLASS[status]}">${escapeHtml(status)}</span>
      </div>
    </div>

    <div class="progress-row">
      <div class="progress-track" role="progressbar" aria-valuenow="${done}"
           aria-valuemin="0" aria-valuemax="${CLEARANCES.length}"
           aria-label="Clearance progress for ${escapeHtml(employee.name)}">
        <div class="progress-fill" style="width: ${percent}%"></div>
      </div>
      <span>${done} of ${CLEARANCES.length} clearances done</span>
    </div>

    <h4 class="checklist-heading">Clearance checklist</h4>
    <ul class="checklist">${checklistItems}</ul>

    <div class="final-pay">
      <h4>Final pay</h4>
      <div class="final-pay-grid">
        <div class="field">
          <label for="pay-amount-${escapeHtml(employee.id)}">Final pay amount (₦)</label>
          <input class="editable" type="number" min="0" step="0.01" inputmode="decimal"
                 id="pay-amount-${escapeHtml(employee.id)}"
                 data-action="final-pay-amount" data-id="${escapeHtml(employee.id)}"
                 placeholder="e.g. 250000"
                 value="${employee.finalPayAmount === null ? "" : escapeHtml(employee.finalPayAmount)}" />
        </div>
        <div class="field">
          <label for="pay-date-${escapeHtml(employee.id)}">Pay date</label>
          <input class="editable" type="date" min="${EARLIEST_DATE}"
                 id="pay-date-${escapeHtml(employee.id)}"
                 data-action="final-pay-date" data-id="${escapeHtml(employee.id)}"
                 value="${escapeHtml(employee.finalPayDate || "")}" />
        </div>
      </div>
      <p class="final-pay-entered">${finalPaySummaryHtml(employee)}</p>
      <p class="final-pay-note">${escapeHtml(FINAL_PAY_NOTE)}</p>
    </div>

    <div class="card-actions">
      <button type="button" class="btn btn-secondary btn-small"
              data-action="edit" data-id="${escapeHtml(employee.id)}">Edit details</button>
      <button type="button" class="btn btn-danger-outline btn-small"
              data-action="delete" data-id="${escapeHtml(employee.id)}">Delete</button>
    </div>
  </article>`;
}

/* ---------- Add / edit employee ---------- */

function showFormError(message, invalidInputs) {
  formError.textContent = message;
  formError.hidden = !message;
  [nameInput, departmentInput, exitTypeInput, lastDayInput].forEach((input) => {
    input.closest(".field").classList.toggle("field-error", invalidInputs.includes(input));
  });
  if (invalidInputs.length) invalidInputs[0].focus();
}

function resetForm() {
  form.reset();
  editingIdInput.value = "";
  formHeading.textContent = "Add employee";
  formNote.innerHTML =
    'Fields marked <span class="required">*</span> are required. Yellow fields are editable.';
  submitBtn.textContent = "Add employee";
  cancelEditBtn.hidden = true;
  showFormError("", []);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = nameInput.value.trim();
  const department = departmentInput.value.trim();
  const exitType = exitTypeInput.value;
  const lastWorkingDay = lastDayInput.value;

  // Validate required fields and say exactly what is missing.
  const missing = [];
  const invalidInputs = [];
  if (!name) { missing.push("employee name"); invalidInputs.push(nameInput); }
  if (!department) { missing.push("department"); invalidInputs.push(departmentInput); }
  if (!EXIT_TYPES.includes(exitType)) { missing.push("exit type"); invalidInputs.push(exitTypeInput); }
  if (!isValidDateString(lastWorkingDay)) { missing.push("last working day"); invalidInputs.push(lastDayInput); }

  if (missing.length) {
    showFormError(`Please fill in: ${missing.join(", ")}.`, invalidInputs);
    return;
  }
  showFormError("", []);

  const editingId = editingIdInput.value;
  if (editingId) {
    // Editing updates only the basic details. Clearances and final pay
    // are deliberately left untouched.
    const employee = findEmployee(editingId);
    if (employee) {
      employee.name = name;
      employee.department = department;
      employee.exitType = exitType;
      employee.lastWorkingDay = lastWorkingDay;
      employee.updatedAt = new Date().toISOString();
    }
  } else {
    employees.unshift({
      id: createId(),
      name,
      department,
      exitType,
      lastWorkingDay,
      clearances: Object.fromEntries(CLEARANCES.map(({ key }) => [key, "Pending"])),
      finalPayAmount: null,
      finalPayDate: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  saveEmployees();
  resetForm();
  render();
});

cancelEditBtn.addEventListener("click", resetForm);

function startEditing(employee) {
  editingIdInput.value = employee.id;
  nameInput.value = employee.name;
  departmentInput.value = employee.department;
  exitTypeInput.value = employee.exitType;
  lastDayInput.value = employee.lastWorkingDay;

  formHeading.textContent = "Edit employee";
  formNote.textContent =
    "Editing basic details only — clearance checklist and final pay will not be changed.";
  submitBtn.textContent = "Save changes";
  cancelEditBtn.hidden = false;
  showFormError("", []);

  form.scrollIntoView({ behavior: "smooth", block: "start" });
  nameInput.focus();
}

/* ---------- Employee card actions (event delegation) ---------- */

employeeList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const employee = findEmployee(button.dataset.id);
  if (!employee) return;

  if (button.dataset.action === "toggle-clearance") {
    const key = button.dataset.clearance;
    if (key in employee.clearances) {
      employee.clearances[key] = employee.clearances[key] === "Done" ? "Pending" : "Done";
      employee.updatedAt = new Date().toISOString();
      saveEmployees();
      render();
    }
  } else if (button.dataset.action === "edit") {
    startEditing(employee);
  } else if (button.dataset.action === "delete") {
    const confirmed = window.confirm(
      `Delete ${employee.name} from the offboarding tracker? This cannot be undone.`
    );
    if (!confirmed) return;
    employees = employees.filter((item) => item.id !== employee.id);
    if (editingIdInput.value === employee.id) resetForm();
    saveEmployees();
    render();
  }
});

// Final-pay inputs save on change (when the field loses focus / a date is
// picked), so typing an amount is never interrupted by a re-render.
employeeList.addEventListener("change", (event) => {
  const input = event.target.closest("[data-action]");
  if (!input) return;

  const employee = findEmployee(input.dataset.id);
  if (!employee) return;

  if (input.dataset.action === "final-pay-amount") {
    if (input.value.trim() === "") {
      employee.finalPayAmount = null;
    } else {
      const amount = Number(input.value);
      if (!Number.isFinite(amount) || amount < 0) {
        window.alert("Final pay amount must be a number of ₦0 or more.");
        render();
        return;
      }
      employee.finalPayAmount = amount;
    }
  } else if (input.dataset.action === "final-pay-date") {
    if (input.value && input.value < EARLIEST_DATE) return; // still typing the year
    employee.finalPayDate = isValidDateString(input.value) ? input.value : null;
  } else {
    return;
  }

  employee.updatedAt = new Date().toISOString();
  saveEmployees();
  updateCardAfterPayChange(input.closest(".employee-card"), employee);
});

/* ---------- Filters & search ---------- */

searchInput.addEventListener("input", renderEmployeeList);
statusFilter.addEventListener("change", renderEmployeeList);
departmentFilter.addEventListener("change", renderEmployeeList);

/* ---------- Optional sample data (demo only, never seeded) ---------- */

document.getElementById("loadSampleBtn").addEventListener("click", () => {
  const confirmed = window.confirm(
    "Add two sample employees (clearly labelled \"Sample\") so you can try the tracker? You can delete them at any time."
  );
  if (!confirmed) return;

  const offsetDate = (days) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  const clearanceState = (doneKeys) =>
    Object.fromEntries(CLEARANCES.map(({ key }) => [key, doneKeys.includes(key) ? "Done" : "Pending"]));

  employees.unshift(
    {
      id: createId(),
      name: "Sample — Chiamaka Eze",
      department: "Operations",
      exitType: "Resignation",
      lastWorkingDay: offsetDate(7),
      clearances: clearanceState(["handover", "manager", "it"]),
      finalPayAmount: null,
      finalPayDate: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: createId(),
      name: "Sample — Tunde Bakare",
      department: "Finance",
      exitType: "End of Contract",
      lastWorkingDay: offsetDate(-3),
      clearances: clearanceState(["handover", "manager", "it", "admin", "finance", "hr"]),
      finalPayAmount: 185000,
      finalPayDate: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
  );

  saveEmployees();
  render();
});

/* ---------- Start ---------- */

render();

/* ---------- Test hook ---------- */
// Expose the pure logic for automated tests / console checks. Guarded so
// it is a no-op anywhere these globals do not exist.
const OffboardingLogic = {
  CLEARANCES, EXIT_TYPES, FINAL_PAY_NOTE, STORAGE_KEY,
  getStatus, isOverdue, isFullyCleared, hasFinalPay, doneCount,
  isValidDateString, formatNaira, sanitiseEmployee, loadEmployees,
};
if (typeof window !== "undefined") window.OffboardingLogic = OffboardingLogic;
if (typeof module !== "undefined" && module.exports) module.exports = OffboardingLogic;
