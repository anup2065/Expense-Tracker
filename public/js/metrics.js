export function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function formatRs(val) {
  const num = Number(val) || 0;
  return `Rs ${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// On the same date, 'topup' applies before end-of-day 'balance'
export function sortEntriesChronological(entries = []) {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.type !== b.type) return a.type === "topup" ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

export function daysBetweenISO(startISO, endISO) {
  const [y1, m1, d1] = startISO.split("-").map(Number);
  const [y2, m2, d2] = endISO.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function analyzeCycle(cycle) {
  const sorted = sortEntriesChronological(cycle?.entries || []);
  let runningBalance = 0;
  let hasBaseline = false;
  let startedWithTopUp = false;
  let firstEntryDate = null;
  let lastSpendDate = null;
  let totalSpent = 0;
  let totalTopUps = 0;
  let highestSpend = 0;
  let highestBalance = 0;

  const computed = sorted.map((entry) => {
    let spend = 0;
    if (!firstEntryDate) firstEntryDate = entry.date;

    if (entry.type === "topup") {
      if (!hasBaseline) startedWithTopUp = true;
      runningBalance = round2(runningBalance + entry.amount);
      totalTopUps = round2(totalTopUps + entry.amount);
      hasBaseline = true;
    } else {
      if (!hasBaseline) {
        runningBalance = round2(entry.amount);
        hasBaseline = true;
      } else {
        spend = round2(runningBalance - entry.amount);
        runningBalance = round2(entry.amount);
        totalSpent = round2(totalSpent + spend);
        lastSpendDate = entry.date;
        if (spend > highestSpend) highestSpend = spend;
      }
    }
  
    if (runningBalance > highestBalance) highestBalance = runningBalance;

    return {
      ...entry,
      spend,
      runningBalance
    };
  });

  let elapsedSpendDays = 0;
  if (firstEntryDate && lastSpendDate) {
    elapsedSpendDays = daysBetweenISO(firstEntryDate, lastSpendDate) + (startedWithTopUp ? 1 : 0);
    elapsedSpendDays = Math.max(1, elapsedSpendDays);
  }

  const dailyAverage = elapsedSpendDays > 0 ? round2(totalSpent / elapsedSpendDays) : 0;

  // Budget pace
  let safeDailyAllowance = null;
  let daysRemaining = null;
  if (cycle?.targetEndDate) {
    const start = new Date(todayISO() + "T00:00:00");
    const end = new Date(cycle.targetEndDate + "T00:00:00");
    const diffDays = Math.floor((end - start) / 86400000) + 1;
    daysRemaining = Math.max(diffDays, 0);
    if (daysRemaining > 0) {
      const spendable = Math.max(0, runningBalance - (Number(cycle.reserveAmount) || 0));
      safeDailyAllowance = round2(spendable / daysRemaining);
    }
  }

  return {
    entries: computed,
    currentBalance: round2(runningBalance),
    totalSpent,
    totalTopUps,
    dailyAverage,
    highestSpend: round2(highestSpend),
    highestBalance: round2(highestBalance),
    startDate: computed.length ? computed[0].date : null,
    endDate: computed.length ? computed[computed.length - 1].date : null,
    daysRemaining,
    safeDailyAllowance
  };
}

export function computeAllTimeRecords(activeCycle, archivedCycles = []) {
  let highestSpendEver = 0;
  let highestBalanceEver = 0;

  for (const cycle of [activeCycle, ...archivedCycles].filter(Boolean)) {
    const stats = analyzeCycle(cycle);
    highestSpendEver = Math.max(highestSpendEver, stats.highestSpend);
    highestBalanceEver = Math.max(highestBalanceEver, stats.highestBalance);
  }

  return {
    highestSpendEver: round2(highestSpendEver),
    highestBalanceEver: round2(highestBalanceEver),
    totalArchivedCycles: archivedCycles.length
  };
}

export function shiftDateISO(dateISO, deltaDays) {
  const [y, m, d] = dateISO.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getLatestBalanceDate(activeCycle, archivedCycles = []) {
  let latest = null;
  for (const cycle of [activeCycle, ...archivedCycles].filter(Boolean)) {
    for (const entry of cycle.entries || []) {
      if (entry.type === "balance" && (!latest || entry.date > latest)) {
        latest = entry.date;
      }
    }
  }
  return latest;
}

export function analyzeRange(activeCycle, archivedCycles = [], startDate, endDate) {
  const rangeDays = startDate && endDate && startDate <= endDate
    ? daysBetweenISO(startDate, endDate) + 1
    : 0;

  let firstEverDate = null;
  let latestBalanceDate = null;
  const allEntries = [];
  for (const cycle of [activeCycle, ...archivedCycles].filter(Boolean)) {
    const analyzed = analyzeCycle(cycle);
    for (const entry of analyzed.entries) {
      if (!firstEverDate || entry.date < firstEverDate) {
        firstEverDate = entry.date;
      }
      if (entry.type === "balance" && (!latestBalanceDate || entry.date > latestBalanceDate)) {
        latestBalanceDate = entry.date;
      }
      if (entry.date >= startDate && entry.date <= endDate) {
        allEntries.push({
          ...entry,
          cycleName: cycle.name,
          cycleId: cycle.id
        });
      }
    }
  }

  const sorted = sortEntriesChronological(allEntries);
  let totalSpent = 0;
  let totalTopUps = 0;
  let highestSpend = 0;
  let highestSpendDate = "";
  let highestBalance = 0;
  const uniqueDates = new Set();

  for (const e of sorted) {
    uniqueDates.add(e.date);
    if (e.type === "topup") {
      totalTopUps = round2(totalTopUps + e.amount);
    } else {
      totalSpent = round2(totalSpent + e.spend);
      if (e.spend > highestSpend) {
        highestSpend = round2(e.spend);
        highestSpendDate = e.date;
      }
    }
    if (e.runningBalance > highestBalance) highestBalance = round2(e.runningBalance);
  }

  const effectiveStartDate =
    firstEverDate && startDate < firstEverDate ? firstEverDate : startDate;

  const effectiveEndDate =
    latestBalanceDate && endDate > latestBalanceDate ? latestBalanceDate : endDate;

  const divisorDays =
    firstEverDate && effectiveStartDate && effectiveEndDate && effectiveStartDate <= effectiveEndDate
      ? daysBetweenISO(effectiveStartDate, effectiveEndDate) + 1
      : 0;

  const dailyAverage = divisorDays > 0 ? round2(totalSpent / divisorDays) : 0;

  return {
    entries: sorted,
    startDate,
    endDate,
    firstEverDate,
    latestBalanceDate,
    effectiveStartDate,
    effectiveEndDate,
    rangeDays,
    divisorDays,
    loggedDays: uniqueDates.size,
    totalSpent,
    totalTopUps,
    dailyAverage,
    highestSpend,
    highestSpendDate,
    highestBalance
  };
}