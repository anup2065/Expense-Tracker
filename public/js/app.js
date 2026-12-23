import { generateId, hashPin } from "./crypto.js";
import { analyzeCycle, analyzeRange, computeAllTimeRecords, formatRs, getLatestBalanceDate, round2, shiftDateISO, todayISO } from "./metrics.js";
import { renderTrendChart } from "./charts.js";
import {
  changePinRemote,
  fetchAuthStatus,
  getLocalPinHash,
  loadLocalState,
  loadQueue,
  loginRemote,
  saveLocalState,
  saveQueue,
  setupPinRemote,
  syncWithServer
} from "./api.js";

let state = loadLocalState();
let unlocked = false;
let hasServerPin = Boolean(getLocalPinHash());
let entryType = "balance";
let chartMode = "balance";
let rangePreset = "7";
let rangeChartMode = "spend";

const el = {
  pinGate: document.getElementById("pinGate"),
  appContent: document.getElementById("appContent"),
  pinHint: document.getElementById("pinHint"),
  pinForm: document.getElementById("pinForm"),
  pinInput: document.getElementById("pinInput"),
  pinConfirmInput: document.getElementById("pinConfirmInput"),
  pinError: document.getElementById("pinError"),
  syncStatusBtn: document.getElementById("syncStatusBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  lockBtn: document.getElementById("lockBtn"),
  activeCycleHeading: document.getElementById("activeCycleHeading"),
  activeCycleMeta: document.getElementById("activeCycleMeta"),
  renameCycleBtn: document.getElementById("renameCycleBtn"),
  cycleSettingsBtn: document.getElementById("cycleSettingsBtn"),
  resetCycleBtn: document.getElementById("resetCycleBtn"),
  entryForm: document.getElementById("entryForm"),
  dateInput: document.getElementById("dateInput"),
  amountLabel: document.getElementById("amountLabel"),
  amountInput: document.getElementById("amountInput"),
  noteInput: document.getElementById("noteInput"),
  searchInput: document.getElementById("searchInput"),
  entriesBody: document.getElementById("entriesBody"),
  historyBody: document.getElementById("historyBody"),
  chartContainer: document.getElementById("chartContainer"),
  currentBalanceMetric: document.getElementById("currentBalanceMetric"),
  totalSpentMetric: document.getElementById("totalSpentMetric"),
  avgMetric: document.getElementById("avgMetric"),
  monthlyEstimateSub: document.getElementById("monthlyEstimateSub"),
  highestSpendMetric: document.getElementById("highestSpendMetric"),
  highestBalanceMetric: document.getElementById("highestBalanceMetric"),
  safeDailyMetric: document.getElementById("safeDailyMetric"),
  safeDailySub: document.getElementById("safeDailySub"),
  highestSpendEverMetric: document.getElementById("highestSpendEverMetric"),
  highestBalanceEverMetric: document.getElementById("highestBalanceEverMetric"),
  totalCyclesMetric: document.getElementById("totalCyclesMetric"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  importJsonInput: document.getElementById("importJsonInput"),
  changePinForm: document.getElementById("changePinForm"),
  oldPinInput: document.getElementById("oldPinInput"),
  newPinInput: document.getElementById("newPinInput"),
  confirmNewPinInput: document.getElementById("confirmNewPinInput"),
  modalBackdrop: document.getElementById("modalBackdrop"),
  modalTitle: document.getElementById("modalTitle"),
  modalBody: document.getElementById("modalBody"),
  modalCloseBtn: document.getElementById("modalCloseBtn"),
  rangePeriodMeta: document.getElementById("rangePeriodMeta"),
  customRangeBar: document.getElementById("customRangeBar"),
  rangeFromInput: document.getElementById("rangeFromInput"),
  rangeToInput: document.getElementById("rangeToInput"),
  rangeTotalSpentMetric: document.getElementById("rangeTotalSpentMetric"),
  rangeAvgMetric: document.getElementById("rangeAvgMetric"),
  rangeMonthlySub: document.getElementById("rangeMonthlySub"),
  rangeTopUpsMetric: document.getElementById("rangeTopUpsMetric"),
  rangeHighestSpendMetric: document.getElementById("rangeHighestSpendMetric"),
  rangeHighestSpendSub: document.getElementById("rangeHighestSpendSub"),
  rangeHighestBalanceMetric: document.getElementById("rangeHighestBalanceMetric"),
  rangeLoggedDaysMetric: document.getElementById("rangeLoggedDaysMetric"),
  rangeChartContainer: document.getElementById("rangeChartContainer"),
  rangeSearchInput: document.getElementById("rangeSearchInput"),
  rangeEntriesBody: document.getElementById("rangeEntriesBody"),
  toastContainer: document.getElementById("toastContainer")
};

init();

function ensureRenameButton() {
  if (el.renameCycleBtn || !el.activeCycleHeading) return;
  const wrap = document.createElement("div");
  wrap.className = "btn-row";
  wrap.style.alignItems = "center";
  el.activeCycleHeading.parentNode.insertBefore(wrap, el.activeCycleHeading);
  wrap.appendChild(el.activeCycleHeading);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "renameCycleBtn";
  btn.className = "btn sm";
  btn.textContent = "Set Name";
  wrap.appendChild(btn);
  el.renameCycleBtn = btn;
}

async function init() {
  initTheme();
  el.dateInput.value = todayISO();
  ensureRenameButton();
  bindEvents();
  registerServiceWorker();
  await refreshPinPrompt();
}

async function refreshPinPrompt() {
  try {
    const status = await fetchAuthStatus();
    hasServerPin = status.hasPin;
  } catch {
    hasServerPin = Boolean(getLocalPinHash());
  }

  if (!hasServerPin) {
    el.pinHint.textContent = "Create a 4–6 digit PIN to secure your tracker.";
    el.pinConfirmInput.classList.remove("hidden");
    el.pinConfirmInput.required = true;
  } else {
    el.pinHint.textContent = navigator.onLine
      ? "Enter your PIN to unlock & sync."
      : "Offline mode: enter your PIN to unlock local cache.";
    el.pinConfirmInput.classList.add("hidden");
    el.pinConfirmInput.required = false;
  }
}

function bindEvents() {
  el.pinForm.addEventListener("submit", handlePinSubmit);
  el.entryForm.addEventListener("submit", handleAddEntry);
  el.resetCycleBtn.addEventListener("click", handleResetCycle);
  el.renameCycleBtn.addEventListener("click", () => openRenameCycleModal(state.activeCycle));
  el.cycleSettingsBtn.addEventListener("click", openCycleGoalModal);
  el.searchInput.addEventListener("input", renderEntries);
  el.exportJsonBtn.addEventListener("click", exportJson);
  el.exportCsvBtn.addEventListener("click", exportCsv);
  el.importJsonInput.addEventListener("change", handleImportJson);
  el.changePinForm.addEventListener("submit", handleChangePin);
  el.lockBtn.addEventListener("click", lockApp);
  el.themeToggleBtn.addEventListener("click", toggleTheme);
  el.syncStatusBtn.addEventListener("click", () => attemptSync(true));
  el.modalCloseBtn.addEventListener("click", closeModal);
  el.modalBackdrop.addEventListener("click", (e) => {
    if (e.target === el.modalBackdrop) closeModal();
  });

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === tab.dataset.view));
    });
  });

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      entryType = btn.dataset.entryType;
      document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
      el.amountLabel.textContent =
        entryType === "balance" ? "Remaining Amount (Rs)" : "Amount Added / Top-Up (Rs)";
    });
  });

  document.querySelectorAll("[data-chart-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      chartMode = btn.dataset.chartMode;
      document.querySelectorAll("[data-chart-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      renderChart();
    });
  });

  if (el.rangeFromInput && el.rangeToInput) {
    el.rangeToInput.value = todayISO();
    el.rangeFromInput.value = shiftDateISO(todayISO(), -6);
    el.rangeFromInput.addEventListener("change", () => {
      el.rangeFromInput.dataset.edited = "1";
      renderRangeView();
    });
    el.rangeToInput.addEventListener("change", () => {
      el.rangeFromInput.dataset.edited = "1";
      renderRangeView();
    });
  }

  document.querySelectorAll("[data-range-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      rangePreset = btn.dataset.rangePreset;
      document.querySelectorAll("[data-range-preset]").forEach((b) => b.classList.toggle("active", b === btn));
      el.customRangeBar?.classList.toggle("hidden", rangePreset !== "custom");
      if (rangePreset === "custom" && el.rangeFromInput && el.rangeToInput && !el.rangeFromInput.dataset.edited) {
        const anchor = getLatestBalanceDate(state.activeCycle, state.archivedCycles) || todayISO();
        el.rangeToInput.value = anchor;
        el.rangeFromInput.value = shiftDateISO(anchor, -6);
      }
      renderRangeView();
    });
  });

  document.querySelectorAll("[data-range-chart-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      rangeChartMode = btn.dataset.rangeChartMode;
      document.querySelectorAll("[data-range-chart-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      renderRangeView();
    });
  });

  el.rangeSearchInput?.addEventListener("input", () => renderRangeView());

  window.addEventListener("online", () => {
    if (unlocked) attemptSync(false);
  });
  window.addEventListener("offline", updateSyncPill);
}

async function handlePinSubmit(e) {
  e.preventDefault();
  el.pinError.textContent = "";

  const pin = el.pinInput.value.trim();
  if (!/^\d{4,6}$/.test(pin)) {
    el.pinError.textContent = "PIN must be 4 to 6 digits.";
    return;
  }

  try {
    const pinHash = await hashPin(pin);

    if (!hasServerPin) {
      if (pin !== el.pinConfirmInput.value.trim()) {
        el.pinError.textContent = "PIN and confirmation do not match.";
        return;
      }
      state = await setupPinRemote(pinHash);
      hasServerPin = true;
      toast("PIN created & synced!");
    } else {
      try {
        await loginRemote(pinHash);
        state = await syncWithServer();
      } catch (err) {
        if (err.status === 401) {
          el.pinError.textContent = "Invalid PIN.";
          return;
        }
        // Network offline fallback
        const localHash = getLocalPinHash();
        if (!localHash || localHash !== pinHash) {
          el.pinError.textContent = localHash ? "Invalid PIN." : "Cannot verify PIN offline on first login.";
          return;
        }
        toast("Unlocked offline using cached data.");
      }
    }

    unlocked = true;
    el.pinInput.value = "";
    el.pinConfirmInput.value = "";
    el.pinGate.classList.add("hidden");
    el.appContent.classList.remove("hidden");
    el.syncStatusBtn.classList.remove("hidden");
    el.lockBtn.classList.remove("hidden");
    renderAll();
  } catch (err) {
    el.pinError.textContent = err.message || "Authentication failed.";
  }
}

function lockApp() {
  unlocked = false;
  el.appContent.classList.add("hidden");
  el.syncStatusBtn.classList.add("hidden");
  el.lockBtn.classList.add("hidden");
  el.pinGate.classList.remove("hidden");
  refreshPinPrompt();
}

function queueOperation(kind, payload) {
  const queue = loadQueue();
  queue.push({ kind, payload, queuedAt: Date.now() });
  saveQueue(queue);
  saveLocalState(state);
  updateSyncPill();
  attemptSync(false);
}

async function attemptSync(manual = false) {
  if (!unlocked) return;
  if (!navigator.onLine) {
    updateSyncPill();
    if (manual) toast("You are offline. Changes are saved locally.", true);
    return;
  }

  el.syncStatusBtn.textContent = "Syncing...";
  try {
    state = await syncWithServer();
    renderAll();
    if (manual) toast("Synced with SQLite server.");
  } catch (err) {
    if (err.status === 401) {
      toast("Session expired. Lock & unlock to re-sync.", true);
    } else if (manual) {
      toast("Server unreachable. Saved locally.", true);
    }
  } finally {
    updateSyncPill();
  }
}

function updateSyncPill() {
  const pending = loadQueue().length;
  if (!navigator.onLine) {
    el.syncStatusBtn.textContent = pending ? `Offline (${pending} pending)` : "Offline";
    el.syncStatusBtn.classList.add("offline");
  } else if (pending) {
    el.syncStatusBtn.textContent = `Pending Sync (${pending})`;
    el.syncStatusBtn.classList.add("offline");
  } else {
    el.syncStatusBtn.textContent = "Synced";
    el.syncStatusBtn.classList.remove("offline");
  }
}

function handleAddEntry(e) {
  e.preventDefault();
  if (!unlocked) return;

  const date = el.dateInput.value;
  const amount = round2(Number(el.amountInput.value));
  const note = el.noteInput.value.trim();

  if (!date || Number.isNaN(amount) || amount < 0) {
    toast("Please enter a valid date and non-negative amount.", true);
    return;
  }

  const existingBalance =
    entryType === "balance"
      ? state.activeCycle.entries.find((x) => x.date === date && x.type === "balance")
      : null;

  const saveAction = () => {
    const now = Date.now();
    const entry = existingBalance
      ? { ...existingBalance, amount, note, updatedAt: now }
      : {
          id: generateId(),
          cycleId: state.activeCycle.id,
          date,
          type: entryType,
          amount,
          note,
          createdAt: now,
          updatedAt: now
        };

    if (existingBalance) {
      state.activeCycle.entries = state.activeCycle.entries.map((x) => (x.id === entry.id ? entry : x));
    } else {
      state.activeCycle.entries.push(entry);
    }

    queueOperation("upsert_entry", entry);
    renderAll();
    el.amountInput.value = "";
    el.noteInput.value = "";
    el.dateInput.value = todayISO();
    toast(existingBalance ? "Balance updated." : "Entry saved.");
  };

  if (existingBalance) {
    confirmModal(
      "Replace Daily Balance?",
      `You already have a remaining balance of ${formatRs(existingBalance.amount)} on ${date}. Replace it with ${formatRs(amount)}?`,
      saveAction
    );
  } else {
    saveAction();
  }
}

function openEditModal(entry) {
  openModal(
    "Edit Entry",
    `
      <form id="editEntryForm" class="stack">
        <label>Date <input id="editDate" type="date" value="${escapeHtml(entry.date)}" required></label>
        <label>Amount (Rs) <input id="editAmount" type="number" step="0.01" min="0" value="${entry.amount}" required></label>
        <label>Note <input id="editNote" type="text" maxlength="120" value="${escapeHtml(entry.note)}"></label>
        <button type="submit" class="btn primary">Save Changes</button>
      </form>
    `
  );

  document.getElementById("editEntryForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const updated = {
      ...entry,
      date: document.getElementById("editDate").value,
      amount: round2(Number(document.getElementById("editAmount").value)),
      note: document.getElementById("editNote").value.trim(),
      updatedAt: Date.now()
    };
    state.activeCycle.entries = state.activeCycle.entries.map((x) => (x.id === entry.id ? updated : x));
    queueOperation("upsert_entry", updated);
    closeModal();
    renderAll();
    toast("Entry updated.");
  });
}

function deleteEntry(entry) {
  confirmModal("Delete Entry?", `Remove ${entry.type} entry on ${entry.date} (${formatRs(entry.amount)})?`, () => {
    state.activeCycle.entries = state.activeCycle.entries.filter((x) => x.id !== entry.id);
    queueOperation("delete_entry", { id: entry.id });
    renderAll();
    toast("Entry deleted.");
  });
}

function openRenameCycleModal(cycle = state.activeCycle) {
  openModal(
    "Rename Cycle",
    `
      <form id="renameCycleForm" class="stack">
        <label>Cycle Name <input id="justCycleNameInput" type="text" maxlength="60" value="${escapeHtml(cycle.name)}" required></label>
        <button type="submit" class="btn primary">Save Name</button>
      </form>
    `
  );

  const input = document.getElementById("justCycleNameInput");
  input.focus();
  input.select();

  document.getElementById("renameCycleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const newName = input.value.trim();
    if (!newName) return;

    cycle.name = newName;
    queueOperation("update_cycle", {
      id: cycle.id,
      name: cycle.name,
      targetEndDate: cycle.targetEndDate || "",
      reserveAmount: cycle.reserveAmount || 0
    });
    closeModal();
    renderAll();
    toast("Cycle renamed.");
  });
}

function openCycleGoalModal() {
  const c = state.activeCycle;
  openModal(
    "Cycle Name & Budget Goal",
    `
      <form id="cycleGoalForm" class="stack">
        <label>Cycle Name <input id="cycleNameInput" type="text" maxlength="60" value="${escapeHtml(c.name)}" required></label>
        <label>Target End Date (optional) <input id="cycleEndInput" type="date" value="${escapeHtml(c.targetEndDate || "")}"></label>
        <label>Reserve / Savings Goal (Rs) <input id="cycleReserveInput" type="number" step="0.01" min="0" value="${c.reserveAmount || 0}"></label>
        <button type="submit" class="btn primary">Save Cycle Goal</button>
      </form>
    `
  );

  document.getElementById("cycleGoalForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.activeCycle.name = document.getElementById("cycleNameInput").value.trim() || "Current Cycle";
    state.activeCycle.targetEndDate = document.getElementById("cycleEndInput").value;
    state.activeCycle.reserveAmount = round2(Number(document.getElementById("cycleReserveInput").value) || 0);

    queueOperation("update_cycle", {
      id: state.activeCycle.id,
      name: state.activeCycle.name,
      targetEndDate: state.activeCycle.targetEndDate,
      reserveAmount: state.activeCycle.reserveAmount
    });
    closeModal();
    renderAll();
    toast("Cycle goal saved.");
  });
}

function handleResetCycle() {
  if (!state.activeCycle.entries.length) {
    toast("No entries in the current cycle to archive.", true);
    return;
  }

  const defaultNewName = new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" });
  openModal(
    "Archive & Reset Cycle?",
    `
      <p>This will move "${escapeHtml(state.activeCycle.name)}" (${state.activeCycle.entries.length} entries) to Past Cycles and start a fresh cycle.</p>
      <form id="resetCycleForm" class="stack" style="margin-top:12px;">
        <label>New Cycle Name <input id="nextCycleNameInput" type="text" maxlength="60" value="${escapeHtml(defaultNewName)}" required></label>
        <div class="btn-row">
          <button type="submit" class="btn warning">Archive &amp; Start New</button>
          <button type="button" id="cancelResetCycleBtn" class="btn">Cancel</button>
        </div>
      </form>
    `
  );

  document.getElementById("cancelResetCycleBtn").addEventListener("click", closeModal);
  document.getElementById("resetCycleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const now = Date.now();
    const archived = { ...state.activeCycle, status: "archived", archivedAt: now };
    const newCycleId = generateId();
    const newCycleName = document.getElementById("nextCycleNameInput").value.trim() || defaultNewName;

    state.archivedCycles.unshift(archived);
    state.activeCycle = {
      id: newCycleId,
      name: newCycleName,
      status: "active",
      targetEndDate: "",
      reserveAmount: 0,
      createdAt: now + 1,
      archivedAt: null,
      entries: []
    };

    queueOperation("reset_cycle", {
      archivedCycleId: archived.id,
      archivedAt: now,
      newCycleId,
      newCycleName
    });
    closeModal();
    renderAll();
    toast(`Cycle archived! "${newCycleName}" started.`);
  });
}

function renderAll() {
  const analysis = analyzeCycle(state.activeCycle);
  const allTime = computeAllTimeRecords(state.activeCycle, state.archivedCycles);

  el.activeCycleHeading.textContent = state.activeCycle.name;
  el.activeCycleMeta.textContent = analysis.startDate
    ? `${analysis.startDate} to ${analysis.endDate} · Top-ups: ${formatRs(analysis.totalTopUps)}`
    : "No entries logged in this cycle yet.";

  el.currentBalanceMetric.textContent = formatRs(analysis.currentBalance);
  el.totalSpentMetric.textContent = formatRs(analysis.totalSpent);
  el.avgMetric.textContent = formatRs(analysis.dailyAverage);
  if (el.monthlyEstimateSub) {
    el.monthlyEstimateSub.textContent = `Est. Monthly (×30): ${formatRs(round2(analysis.dailyAverage * 30))}`;
  }
  el.highestSpendMetric.textContent = formatRs(analysis.highestSpend);
  el.highestBalanceMetric.textContent = formatRs(analysis.highestBalance);

  if (analysis.safeDailyAllowance !== null) {
    el.safeDailyMetric.textContent = formatRs(analysis.safeDailyAllowance);
    el.safeDailySub.textContent = `${analysis.daysRemaining} day(s) left`;
  } else {
    el.safeDailyMetric.textContent = "No Target";
    el.safeDailySub.textContent = "Click Cycle Goal to set";
  }

  el.highestSpendEverMetric.textContent = formatRs(allTime.highestSpendEver);
  el.highestBalanceEverMetric.textContent = formatRs(allTime.highestBalanceEver);
  el.totalCyclesMetric.textContent = String(allTime.totalArchivedCycles);

  renderChart(analysis);
  renderEntries(analysis);
  renderRangeView();
  renderHistory();
  updateSyncPill();
}

function renderChart(analysis = analyzeCycle(state.activeCycle)) {
  renderTrendChart(el.chartContainer, analysis, chartMode);
}

function renderEntries(analysis = analyzeCycle(state.activeCycle)) {
  if (!analysis?.entries) analysis = analyzeCycle(state.activeCycle);
  const query = el.searchInput.value.trim().toLowerCase();

  const groupedByDate = new Map();
  for (const item of analysis.entries) {
    if (!groupedByDate.has(item.date)) {
      groupedByDate.set(item.date, {
        date: item.date,
        topUps: [],
        balanceEntry: null,
        entries: []
      });
    }
    const day = groupedByDate.get(item.date);
    day.entries.push(item);
    if (item.type === "topup") day.topUps.push(item);
    else day.balanceEntry = item;
  }

  const display = [...groupedByDate.values()]
    .reverse()
    .filter(
      (day) =>
        !query ||
        day.date.includes(query) ||
        day.entries.some(
          (e) => e.note.toLowerCase().includes(query) || e.type.includes(query)
        )
    );

  el.entriesBody.innerHTML = "";
  if (!display.length) {
    el.entriesBody.innerHTML = `<tr><td colspan="6">No matching entries.</td></tr>`;
    return;
  }

  for (const day of display) {
    const tr = document.createElement("tr");

    const topUpTotal = round2(day.topUps.reduce((sum, t) => sum + t.amount, 0));
    const topUpHtml = day.topUps.length
      ? `<span class="positive">+${formatRs(topUpTotal)}</span>`
      : `<span class="muted-text">—</span>`;

    const bal = day.balanceEntry;
    const remainingHtml = bal
      ? formatRs(bal.amount)
      : `<span class="muted-text">—</span>`;

    const spendHtml = !bal
      ? `<span class="muted-text">—</span>`
      : bal.spend > 0
        ? `<span class="negative">-${formatRs(bal.spend)} spent</span>`
        : bal.spend < 0
          ? `<span class="positive">+${formatRs(Math.abs(bal.spend))} surplus</span>`
          : `<span class="muted-text">Baseline</span>`;

    const notes = day.entries.map((e) => e.note).filter(Boolean);
    const noteHtml = notes.length
      ? escapeHtml(notes.join(" · "))
      : `<span class="muted-text">—</span>`;

    tr.innerHTML = `
      <td data-label="Date">${escapeHtml(day.date)}</td>
      <td data-label="Remaining">${remainingHtml}</td>
      <td data-label="Spend">${spendHtml}</td>
      <td data-label="Top-Up">${topUpHtml}</td>
      <td data-label="Note">${noteHtml}</td>
      <td data-label="Actions" class="btn-row">
        <button type="button" class="btn sm edit-btn">Edit</button>
        <button type="button" class="btn sm warning del-btn">Delete</button>
      </td>
    `;

    tr.querySelector(".edit-btn").addEventListener("click", () => {
      if (day.entries.length === 1) openEditModal(day.entries[0]);
      else openDayActionsModal(day.date, day.entries, "edit");
    });

    tr.querySelector(".del-btn").addEventListener("click", () => {
      if (day.entries.length === 1) deleteEntry(day.entries[0]);
      else openDayActionsModal(day.date, day.entries, "delete");
    });

    el.entriesBody.appendChild(tr);
  }
}

function openDayActionsModal(date, dayEntries, mode) {
  const title = mode === "edit" ? `Edit Entry (${date})` : `Delete Entry (${date})`;
  const rows = dayEntries
    .map(
      (entry, idx) => `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border);">
        <div>
          <span class="badge ${entry.type}">${entry.type === "topup" ? "Top-Up" : "Balance"}</span>
          <strong style="margin-left:8px;">${formatRs(entry.amount)}</strong>
          ${entry.note ? `<div class="muted-text">${escapeHtml(entry.note)}</div>` : ""}
        </div>
        <button type="button" class="btn sm ${mode === "delete" ? "warning" : "primary"}" data-day-idx="${idx}">
          ${mode === "edit" ? "Edit" : "Delete"}
        </button>
      </div>
    `
    )
    .join("");

  openModal(title, `<p class="muted-text">Multiple entries exist on ${escapeHtml(date)}. Pick one:</p>${rows}`);

  el.modalBody.querySelectorAll("[data-day-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const picked = dayEntries[Number(btn.dataset.dayIdx)];
      closeModal();
      if (mode === "edit") openEditModal(picked);
      else deleteEntry(picked);
    });
  });
}

function restoreArchivedCycle(cycle) {
  const msg = state.activeCycle.entries.length
    ? `Move "${cycle.name}" back to Dashboard as your active cycle? (Your current cycle "${state.activeCycle.name}" will be moved to Archived Cycles so nothing is lost.)`
    : `Restore "${cycle.name}" back to Dashboard as your active cycle?`;

  confirmModal("Restore Cycle to Active?", msg, () => {
    const restored = { ...cycle, status: "active", archivedAt: null };
    state.archivedCycles = state.archivedCycles.filter((c) => c.id !== cycle.id);

    if (state.activeCycle.entries.length > 0) {
      state.archivedCycles.unshift({
        ...state.activeCycle,
        status: "archived",
        archivedAt: Date.now()
      });
    }

    state.activeCycle = restored;
    queueOperation("restore_cycle", { id: cycle.id });
    renderAll();
    document.querySelector('.tab[data-view="dashboardView"]')?.click();
    toast(`"${restored.name}" restored to Dashboard!`);
  });
}

function openMergeCycleModal(cycle) {
  openModal(
    "Merge Cycle into Current",
    `
      <p>Combine all entries from <strong>"${escapeHtml(cycle.name)}"</strong> (${cycle.entries.length} entries) and your current cycle <strong>"${escapeHtml(state.activeCycle.name)}"</strong> (${state.activeCycle.entries.length} entries) into one single cycle.</p>
      <form id="mergeCycleForm" class="stack" style="margin-top:12px;">
        <label>Combined Cycle Name <input id="mergeCycleNameInput" type="text" maxlength="60" value="${escapeHtml(state.activeCycle.name)}" required></label>
        <div class="btn-row">
          <button type="button" class="btn sm" id="useArchivedNameBtn">Use "${escapeHtml(cycle.name)}"</button>
          <button type="button" class="btn sm" id="useActiveNameBtn">Use "${escapeHtml(state.activeCycle.name)}"</button>
        </div>
        <div class="btn-row" style="margin-top:8px;">
          <button type="submit" class="btn primary">Merge Cycles</button>
          <button type="button" id="cancelMergeBtn" class="btn">Cancel</button>
        </div>
      </form>
    `
  );

  const nameInput = document.getElementById("mergeCycleNameInput");
  document.getElementById("useArchivedNameBtn").addEventListener("click", () => {
    nameInput.value = cycle.name;
  });
  document.getElementById("useActiveNameBtn").addEventListener("click", () => {
    nameInput.value = state.activeCycle.name;
  });
  document.getElementById("cancelMergeBtn").addEventListener("click", closeModal);

  document.getElementById("mergeCycleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const mergedName = nameInput.value.trim() || state.activeCycle.name;

    const activeBalByDate = new Map();
    for (const item of state.activeCycle.entries) {
      if (item.type === "balance") activeBalByDate.set(item.date, item);
    }

    const mergedEntries = [...state.activeCycle.entries];
    for (const item of cycle.entries) {
      if (item.type === "balance" && activeBalByDate.has(item.date)) {
        const existing = activeBalByDate.get(item.date);
        if ((item.updatedAt || 0) > (existing.updatedAt || 0)) {
          const idx = mergedEntries.findIndex((x) => x.id === existing.id);
          if (idx >= 0) mergedEntries.splice(idx, 1);
          mergedEntries.push({ ...item, cycleId: state.activeCycle.id });
        }
      } else {
        mergedEntries.push({ ...item, cycleId: state.activeCycle.id });
      }
    }

    state.activeCycle = {
      ...state.activeCycle,
      name: mergedName,
      targetEndDate: state.activeCycle.targetEndDate || cycle.targetEndDate || "",
      reserveAmount: Number(state.activeCycle.reserveAmount) || Number(cycle.reserveAmount) || 0,
      createdAt: Math.min(state.activeCycle.createdAt || Date.now(), cycle.createdAt || Date.now()),
      entries: mergedEntries
    };
    state.archivedCycles = state.archivedCycles.filter((c) => c.id !== cycle.id);

    queueOperation("merge_cycle", {
      sourceCycleId: cycle.id,
      targetCycleId: state.activeCycle.id,
      mergedName
    });

    closeModal();
    renderAll();
    document.querySelector('.tab[data-view="dashboardView"]')?.click();
    toast(`Cycles merged into "${mergedName}"!`);
  });
}

function renderRangeView() {
  if (!el.rangePeriodMeta) return;

  const anchorDate = getLatestBalanceDate(state.activeCycle, state.archivedCycles) || todayISO();
  let startDate = shiftDateISO(anchorDate, -6);
  let endDate = anchorDate;

  if (rangePreset === "30") {
    startDate = shiftDateISO(anchorDate, -29);
    endDate = anchorDate;
  } else if (rangePreset === "custom") {
    startDate = el.rangeFromInput?.value || shiftDateISO(anchorDate, -6);
    endDate = el.rangeToInput?.value || anchorDate;
  }

  if (startDate > endDate) {
    el.rangePeriodMeta.textContent = "Start date must be on or before end date.";
    el.rangeTotalSpentMetric.textContent = formatRs(0);
    el.rangeAvgMetric.textContent = formatRs(0);
    el.rangeMonthlySub.textContent = "";
    el.rangeTopUpsMetric.textContent = formatRs(0);
    el.rangeHighestSpendMetric.textContent = formatRs(0);
    el.rangeHighestSpendSub.textContent = "";
    el.rangeHighestBalanceMetric.textContent = formatRs(0);
    el.rangeLoggedDaysMetric.textContent = "0 / 0";
    el.rangeChartContainer.innerHTML = `<p class="muted-text">Pick a valid date range.</p>`;
    el.rangeEntriesBody.innerHTML = `<tr><td colspan="6">Invalid date range.</td></tr>`;
    return;
  }

  const range = analyzeRange(state.activeCycle, state.archivedCycles, startDate, endDate);

  if (!range.firstEverDate) {
    el.rangePeriodMeta.textContent = `${range.startDate} to ${range.endDate} · No entries logged yet`;
  } else if (range.divisorDays === 0) {
    el.rangePeriodMeta.textContent =
      range.endDate < range.firstEverDate
        ? `${range.startDate} to ${range.endDate} · Before your first logged date (${range.firstEverDate})`
        : `${range.startDate} to ${range.endDate} · After your latest Balance check-in (${range.latestBalanceDate})`;
  } else if (range.effectiveStartDate !== range.startDate || range.effectiveEndDate !== range.endDate) {
    el.rangePeriodMeta.textContent = `${range.startDate} to ${range.endDate} · Average divided by ${range.divisorDays} day(s) (${range.effectiveStartDate} to ${range.effectiveEndDate})`;
  } else {
    el.rangePeriodMeta.textContent = `${range.startDate} to ${range.endDate} · ${range.rangeDays} day(s) (average divided by all ${range.divisorDays} days)`;
  }
  el.rangeTotalSpentMetric.textContent = formatRs(range.totalSpent);
  el.rangeAvgMetric.textContent = formatRs(range.dailyAverage);
  el.rangeMonthlySub.textContent = `Est. Monthly (×30): ${formatRs(round2(range.dailyAverage * 30))}`;
  el.rangeTopUpsMetric.textContent = formatRs(range.totalTopUps);
  el.rangeHighestSpendMetric.textContent = formatRs(range.highestSpend);
  el.rangeHighestSpendSub.textContent = range.highestSpendDate ? `on ${range.highestSpendDate}` : "";
  el.rangeHighestBalanceMetric.textContent = formatRs(range.highestBalance);
  el.rangeLoggedDaysMetric.textContent = `${range.loggedDays} / ${range.divisorDays || range.rangeDays}`;

  renderTrendChart(el.rangeChartContainer, range, rangeChartMode);

  const query = (el.rangeSearchInput?.value || "").trim().toLowerCase();
  const grouped = new Map();
  for (const item of range.entries) {
    const key = `${item.date}__${item.cycleId}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        date: item.date,
        cycleName: item.cycleName,
        topUps: [],
        balanceEntry: null,
        entries: []
      });
    }
    const row = grouped.get(key);
    row.entries.push(item);
    if (item.type === "topup") row.topUps.push(item);
    else row.balanceEntry = item;
  }

  const display = [...grouped.values()]
    .reverse()
    .filter(
      (row) =>
        !query ||
        row.date.includes(query) ||
        row.cycleName.toLowerCase().includes(query) ||
        row.entries.some((e) => e.note.toLowerCase().includes(query) || e.type.includes(query))
    );

  el.rangeEntriesBody.innerHTML = "";
  if (!display.length) {
    el.rangeEntriesBody.innerHTML = `<tr><td colspan="6">No entries found in this range.</td></tr>`;
    return;
  }

  for (const row of display) {
    const tr = document.createElement("tr");

    const topUpTotal = round2(row.topUps.reduce((sum, t) => sum + t.amount, 0));
    const topUpHtml = row.topUps.length
      ? `<span class="positive">+${formatRs(topUpTotal)}</span>`
      : `<span class="muted-text">—</span>`;

    const bal = row.balanceEntry;
    const remainingHtml = bal ? formatRs(bal.amount) : `<span class="muted-text">—</span>`;
    const spendHtml = !bal
      ? `<span class="muted-text">—</span>`
      : bal.spend > 0
        ? `<span class="negative">-${formatRs(bal.spend)} spent</span>`
        : bal.spend < 0
          ? `<span class="positive">+${formatRs(Math.abs(bal.spend))} surplus</span>`
          : `<span class="muted-text">Baseline</span>`;

    const notes = row.entries.map((e) => e.note).filter(Boolean);
    const noteHtml = notes.length ? escapeHtml(notes.join(" · ")) : `<span class="muted-text">—</span>`;

    tr.innerHTML = `
      <td data-label="Date">${escapeHtml(row.date)}</td>
      <td data-label="Cycle">${escapeHtml(row.cycleName)}</td>
      <td data-label="Remaining">${remainingHtml}</td>
      <td data-label="Spend">${spendHtml}</td>
      <td data-label="Top-Up">${topUpHtml}</td>
      <td data-label="Note">${noteHtml}</td>
    `;
    el.rangeEntriesBody.appendChild(tr);
  }
}

function renderHistory() {
  el.historyBody.innerHTML = "";
  if (!state.archivedCycles.length) {
    el.historyBody.innerHTML = `<tr><td colspan="6">No past cycles archived yet.</td></tr>`;
    return;
  }

  for (const cycle of state.archivedCycles) {
    const stats = analyzeCycle(cycle);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td data-label="Cycle">${escapeHtml(cycle.name)}</td>
      <td data-label="Period">${escapeHtml(stats.startDate || "—")} to ${escapeHtml(stats.endDate || "—")}</td>
      <td data-label="Total Spent">${formatRs(stats.totalSpent)}</td>
      <td data-label="Daily Avg">${formatRs(stats.dailyAverage)}</td>
      <td data-label="Highest Spend">${formatRs(stats.highestSpend)}</td>
      <td data-label="Actions" class="btn-row">
        <button type="button" class="btn sm view-cycle-btn">Inspect</button>
        <button type="button" class="btn sm primary restore-cycle-btn">Restore</button>
        <button type="button" class="btn sm merge-cycle-btn">Merge</button>
        <button type="button" class="btn sm rename-hist-btn">Rename</button>
        <button type="button" class="btn sm warning del-cycle-btn">Delete</button>
      </td>
    `;

    tr.querySelector(".view-cycle-btn").addEventListener("click", () => openCycleDetailModal(cycle, stats));
    tr.querySelector(".restore-cycle-btn").addEventListener("click", () => restoreArchivedCycle(cycle));
    tr.querySelector(".merge-cycle-btn").addEventListener("click", () => openMergeCycleModal(cycle));
    tr.querySelector(".rename-hist-btn").addEventListener("click", () => openRenameCycleModal(cycle));
    tr.querySelector(".del-cycle-btn").addEventListener("click", () => {
      confirmModal("Delete Archived Cycle?", `Permanently delete "${cycle.name}"?`, () => {
        state.archivedCycles = state.archivedCycles.filter((c) => c.id !== cycle.id);
        queueOperation("delete_archived_cycle", { id: cycle.id });
        renderAll();
        toast("Archived cycle deleted.");
      });
    });

    el.historyBody.appendChild(tr);
  }
}

function openCycleDetailModal(cycle, stats) {
  const rows = [...stats.entries]
    .reverse()
    .map(
      (e) => `
      <tr>
        <td>${escapeHtml(e.date)}</td>
        <td>${e.type === "topup" ? "Top-Up" : "Balance"}</td>
        <td>${formatRs(e.amount)}</td>
        <td>${e.type === "topup" ? "—" : formatRs(e.spend)}</td>
        <td>${escapeHtml(e.note || "—")}</td>
      </tr>
    `
    )
    .join("");

  openModal(
    `${cycle.name} (${stats.startDate} → ${stats.endDate})`,
    `
      <p class="muted-text">Total Spent: <strong>${formatRs(stats.totalSpent)}</strong> · Daily Avg: <strong>${formatRs(stats.dailyAverage)}</strong> · Top-Ups: <strong>${formatRs(stats.totalTopUps)}</strong></p>
      <div class="table-wrap" style="margin-top:12px;">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Spend</th><th>Note</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `
  );
}

function exportJson() {
  downloadFile(`expense-backup-${todayISO()}.json`, JSON.stringify(state, null, 2), "application/json");
}

function exportCsv() {
  const lines = ["cycle,date,type,amount,spend,runningBalance,note"];
  const allCycles = [state.activeCycle, ...state.archivedCycles];

  for (const cycle of allCycles) {
    const stats = analyzeCycle(cycle);
    for (const e of stats.entries) {
      const safe = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
      lines.push(
        [safe(cycle.name), e.date, e.type, e.amount, e.spend, e.runningBalance, safe(e.note)].join(",")
      );
    }
  }
  downloadFile(`expense-entries-${todayISO()}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
}

async function handleImportJson(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;

  try {
    const parsed = JSON.parse(await file.text());
    let importedState = null;

    if (parsed.version === 2 && parsed.activeCycle) {
      importedState = parsed;
    } else if (Array.isArray(parsed.currentCycle) || Array.isArray(parsed.history)) {
      // Backward-compatible import of v1 anup-expense-backup.json
      const activeId = generateId();
      importedState = {
        version: 2,
        activeCycle: {
          id: activeId,
          name: "Imported v1 Cycle",
          status: "active",
          targetEndDate: "",
          reserveAmount: 0,
          createdAt: Date.now(),
          entries: (parsed.currentCycle || []).map((item) => ({
            id: generateId(),
            cycleId: activeId,
            date: item.date,
            type: "balance",
            amount: Number(item.remaining_amount) || 0,
            note: "Imported from v1",
            createdAt: Date.now(),
            updatedAt: Date.now()
          }))
        },
        archivedCycles: []
      };
    }

    if (!importedState) {
      toast("Unrecognized backup JSON format.", true);
      return;
    }

    confirmModal(
      "Restore Backup?",
      "This will replace all current & archived cycles on this device and sync to SQLite.",
      () => {
        state = importedState;
        queueOperation("replace_all_data", importedState);
        renderAll();
        toast("Backup restored!");
      }
    );
  } catch {
    toast("Invalid JSON file.", true);
  }
}

async function handleChangePin(e) {
  e.preventDefault();
  const oldPin = el.oldPinInput.value.trim();
  const newPin = el.newPinInput.value.trim();
  const confirmPin = el.confirmNewPinInput.value.trim();

  if (!/^\d{4,6}$/.test(newPin)) {
    toast("New PIN must be 4 to 6 digits.", true);
    return;
  }
  if (newPin !== confirmPin) {
    toast("New PIN and confirmation do not match.", true);
    return;
  }

  try {
    await changePinRemote(await hashPin(oldPin), await hashPin(newPin));
    el.changePinForm.reset();
    toast("PIN updated successfully!");
  } catch (err) {
    toast(err.message || "Could not update PIN (requires connection to server).", true);
  }
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function openModal(title, html) {
  el.modalTitle.textContent = title;
  el.modalBody.innerHTML = html;
  el.modalBackdrop.classList.remove("hidden");
}

function closeModal() {
  el.modalBackdrop.classList.add("hidden");
  el.modalBody.innerHTML = "";
}

function confirmModal(title, message, onConfirm) {
  openModal(
    title,
    `
      <p>${escapeHtml(message)}</p>
      <div class="btn-row" style="margin-top:16px;">
        <button id="confirmOkBtn" type="button" class="btn primary">Confirm</button>
        <button id="confirmCancelBtn" type="button" class="btn">Cancel</button>
      </div>
    `
  );
  document.getElementById("confirmOkBtn").addEventListener("click", () => {
    closeModal();
    onConfirm();
  });
  document.getElementById("confirmCancelBtn").addEventListener("click", closeModal);
}

function toast(msg, isError = false) {
  const div = document.createElement("div");
  div.className = `toast ${isError ? "error" : ""}`;
  div.textContent = msg;
  el.toastContainer.appendChild(div);
  setTimeout(() => div.remove(), 3400);
}

function initTheme() {
  const saved = localStorage.getItem("expense_tracker_theme") || "light";
  document.documentElement.dataset.theme = saved;
  el.themeToggleBtn.textContent = saved === "dark" ? "Light" : "Dark";
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("expense_tracker_theme", next);
  el.themeToggleBtn.textContent = next === "dark" ? "Light" : "Dark";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function registerServiceWorker() {
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
    }
    return;
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}