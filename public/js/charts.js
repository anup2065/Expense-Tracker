import { daysBetweenISO, formatRs, round2, shiftDateISO } from "./metrics.js";

function escapeSvg(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildDailySpendPoints(entries) {
  const points = [];
  const prevBalanceDateByCycle = new Map();
  const topUpStartDateByCycle = new Map();

  for (const entry of entries) {
    const cKey = entry.cycleId || "__default__";

    if (entry.type === "topup") {
      if (!prevBalanceDateByCycle.has(cKey) && !topUpStartDateByCycle.has(cKey)) {
        topUpStartDateByCycle.set(cKey, entry.date);
      }
      continue;
    }

    // entry.type === "balance"
    if (prevBalanceDateByCycle.has(cKey)) {
      const prevDate = prevBalanceDateByCycle.get(cKey);
      const gapDays = Math.max(1, daysBetweenISO(prevDate, entry.date));
      const rate = round2(entry.spend / gapDays);
      const rangeStart = shiftDateISO(prevDate, 1);

      for (let offset = 1; offset <= gapDays; offset++) {
        points.push({
          date: shiftDateISO(prevDate, offset),
          rate,
          totalSpend: entry.spend,
          gapDays,
          rangeStart,
          rangeEnd: entry.date,
          isEstimated: gapDays > 1,
          cycleName: entry.cycleName || ""
        });
      }
      prevBalanceDateByCycle.set(cKey, entry.date);
    } else if (topUpStartDateByCycle.has(cKey)) {
      const startDate = topUpStartDateByCycle.get(cKey);
      const gapDays = Math.max(1, daysBetweenISO(startDate, entry.date) + 1);
      const rate = round2(entry.spend / gapDays);

      for (let offset = 0; offset < gapDays; offset++) {
        points.push({
          date: shiftDateISO(startDate, offset),
          rate,
          totalSpend: entry.spend,
          gapDays,
          rangeStart: startDate,
          rangeEnd: entry.date,
          isEstimated: gapDays > 1,
          cycleName: entry.cycleName || ""
        });
      }
      prevBalanceDateByCycle.set(cKey, entry.date);
      topUpStartDateByCycle.delete(cKey);
    } else {
      // First balance entry present in this dataset
      if (entry.spend !== 0) {
        points.push({
          date: entry.date,
          rate: round2(entry.spend),
          totalSpend: entry.spend,
          gapDays: 1,
          rangeStart: entry.date,
          rangeEnd: entry.date,
          isEstimated: false,
          cycleName: entry.cycleName || ""
        });
      }
      prevBalanceDateByCycle.set(cKey, entry.date);
    }
  }

  return points;
}

export function renderTrendChart(container, analysis, mode = "balance") {
  const entries = analysis?.entries || [];
  if (!entries.length) {
    container.innerHTML = `<p class="muted-text">Add entries to see your ${mode} trend chart.</p>`;
    return;
  }

  const width = 760;
  const height = 240;
  const pad = { top: 20, right: 24, bottom: 44, left: 64 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  if (mode === "spend") {
    const points = buildDailySpendPoints(entries);
    if (!points.length) {
      container.innerHTML = `<p class="muted-text">Add another remaining balance check-in to chart daily spend.</p>`;
      return;
    }

    const dates = points.map((p) => p.date).sort();
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];
    const totalDays = Math.max(1, daysBetweenISO(minDate, maxDate) + 1);
    const slotW = innerW / totalDays;
    const barW = Math.max(4, Math.min(42, slotW * 0.74));

    const maxVal = Math.max(10, ...points.map((p) => Math.max(0, p.rate)), analysis.dailyAverage || 0);
    const avgVal = Number(analysis.dailyAverage) || 0;
    const avgY = pad.top + innerH - (Math.max(0, avgVal) / maxVal) * innerH;
    const avgLabelY = Math.max(pad.top + 11, avgY - 6);

    const midDate = totalDays >= 5 ? shiftDateISO(minDate, Math.floor((totalDays - 1) / 2)) : "";

    const bars = points
      .map((p) => {
        const dayIndex = daysBetweenISO(minDate, p.date);
        const val = Math.max(0, p.rate);
        const h = val > 0 ? Math.max(2, (val / maxVal) * innerH) : 0;
        const x = totalDays === 1
          ? pad.left + (innerW - barW) / 2
          : pad.left + dayIndex * slotW + (slotW - barW) / 2;
        const y = pad.top + innerH - h;
        const color = val > avgVal ? "var(--warning)" : "var(--primary)";

        const cycleTag = p.cycleName ? ` [${p.cycleName}]` : "";
        let tip;
        if (p.isEstimated) {
          tip = `${p.date} (est.)${cycleTag}: ${formatRs(p.rate)}/day — part of ${formatRs(p.totalSpend)} across ${p.gapDays} days (${p.rangeStart} to ${p.rangeEnd})`;
        } else if (p.rate < 0) {
          tip = `${p.date}${cycleTag}: +${formatRs(Math.abs(p.rate))} surplus`;
        } else {
          tip = `${p.date}${cycleTag}: ${formatRs(p.rate)} spent`;
        }

        const styleAttrs = p.isEstimated
          ? `fill-opacity="0.45" stroke="${color}" stroke-width="1.5" stroke-dasharray="3 2"`
          : `fill-opacity="0.9"`;

        return `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}" ${styleAttrs}>
            <title>${escapeSvg(tip)}</title>
          </rect>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily spend chart">
        <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${width - pad.right}" y2="${pad.top + innerH}" stroke="var(--border)" />
        <line x1="${pad.left}" y1="${avgY.toFixed(1)}" x2="${width - pad.right}" y2="${avgY.toFixed(1)}" stroke="var(--muted)" stroke-dasharray="5 5" />
        <text x="${pad.left - 8}" y="${pad.top + 10}" text-anchor="end" font-size="11" fill="var(--muted)">${Math.round(maxVal)}</text>
        <text x="${pad.left - 8}" y="${pad.top + innerH}" text-anchor="end" font-size="11" fill="var(--muted)">0</text>
        <text x="${width - pad.right}" y="${avgLabelY.toFixed(1)}" text-anchor="end" font-size="11" fill="var(--muted)">Avg: ${escapeSvg(formatRs(avgVal))}</text>
        ${bars}
        <text x="${pad.left}" y="${height - 22}" font-size="11" fill="var(--muted)">${escapeSvg(minDate)}</text>
        ${midDate ? `<text x="${(pad.left + innerW / 2).toFixed(1)}" y="${height - 22}" text-anchor="middle" font-size="11" fill="var(--muted)">${escapeSvg(midDate)}</text>` : ""}
        ${maxDate !== minDate ? `<text x="${width - pad.right}" y="${height - 22}" text-anchor="end" font-size="11" fill="var(--muted)">${escapeSvg(maxDate)}</text>` : ""}
        <text x="${pad.left}" y="${height - 6}" font-size="10.5" fill="var(--muted)">Solid = exact logged day · Faded/dashed = multi-day gap average · Red = above average</text>
      </svg>
    `;
    return;
  }

  // Balance line chart on true calendar-date X-axis
  const minDate = entries[0].date;
  const maxDate = entries[entries.length - 1].date;
  const totalSpan = Math.max(0, daysBetweenISO(minDate, maxDate));
  const maxBal = Math.max(10, ...entries.map((e) => Math.max(0, e.runningBalance)));
  const midDate = totalSpan >= 4 ? shiftDateISO(minDate, Math.floor(totalSpan / 2)) : "";

  const xForDate = (date) =>
    totalSpan === 0
      ? pad.left + innerW / 2
      : pad.left + (daysBetweenISO(minDate, date) / totalSpan) * innerW;

  const yForBalance = (bal) =>
    pad.top + innerH - (Math.max(0, bal) / maxBal) * innerH;

  const coords = entries.map((e) => ({
    x: xForDate(e.date),
    y: yForBalance(e.runningBalance),
    entry: e
  }));

  const segments = [];
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const sameCycle = (prev.entry.cycleId || "__default__") === (curr.entry.cycleId || "__default__");
    if (!sameCycle) continue;

    const gapDays = daysBetweenISO(prev.entry.date, curr.entry.date);
    if (gapDays > 1) {
      segments.push(`
        <line x1="${prev.x.toFixed(1)}" y1="${prev.y.toFixed(1)}" x2="${curr.x.toFixed(1)}" y2="${curr.y.toFixed(1)}"
          stroke="var(--primary)" stroke-width="2.2" stroke-dasharray="6 4" opacity="0.65">
          <title>${escapeSvg(`Unlogged gap (${gapDays - 1} missed day(s)): ${prev.entry.date} → ${curr.entry.date}`)}</title>
        </line>
      `);
    } else {
      segments.push(`
        <line x1="${prev.x.toFixed(1)}" y1="${prev.y.toFixed(1)}" x2="${curr.x.toFixed(1)}" y2="${curr.y.toFixed(1)}"
          stroke="var(--primary)" stroke-width="2.8" stroke-linecap="round" />
      `);
    }
  }

  const dots = coords
    .map((c) => {
      const fill = c.entry.type === "topup" ? "var(--positive)" : "var(--primary)";
      const r = c.entry.type === "topup" ? 5.5 : 4;
      const cycleTag = c.entry.cycleName ? ` [${c.entry.cycleName}]` : "";
      const tip = `${c.entry.date} (${c.entry.type})${cycleTag}: ${formatRs(c.entry.runningBalance)}`;
      return `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--card)" stroke-width="2">
          <title>${escapeSvg(tip)}</title>
        </circle>
      `;
    })
    .join("");

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Balance trend chart">
      <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${width - pad.right}" y2="${pad.top + innerH}" stroke="var(--border)" />
      <text x="${pad.left - 8}" y="${pad.top + 10}" text-anchor="end" font-size="11" fill="var(--muted)">${Math.round(maxBal)}</text>
      <text x="${pad.left - 8}" y="${pad.top + innerH}" text-anchor="end" font-size="11" fill="var(--muted)">0</text>
      ${segments.join("")}
      ${dots}
      <text x="${pad.left}" y="${height - 22}" font-size="11" fill="var(--muted)">${escapeSvg(minDate)}</text>
      ${midDate ? `<text x="${(pad.left + innerW / 2).toFixed(1)}" y="${height - 22}" text-anchor="middle" font-size="11" fill="var(--muted)">${escapeSvg(midDate)}</text>` : ""}
      ${maxDate !== minDate ? `<text x="${width - pad.right}" y="${height - 22}" text-anchor="end" font-size="11" fill="var(--muted)">${escapeSvg(maxDate)}</text>` : ""}
      <text x="${pad.left}" y="${height - 6}" font-size="10.5" fill="var(--muted)">Solid line = consecutive days · Dashed line = unlogged gap · Green dot = Top-Up</text>
    </svg>
  `;
}