import { formatRs } from "./metrics.js";

export function renderTrendChart(container, analysis, mode = "balance") {
  const entries = analysis.entries;
  if (!entries.length) {
    container.innerHTML = `<p class="muted-text">Add entries to see your ${mode} trend chart.</p>`;
    return;
  }

  const width = 760;
  const height = 220;
  const pad = { top: 18, right: 20, bottom: 32, left: 60 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  if (mode === "spend") {
    const spendPoints = entries.filter((e) => e.type === "balance");
    if (!spendPoints.length) {
      container.innerHTML = `<p class="muted-text">Add remaining balance check-ins to chart daily spend.</p>`;
      return;
    }

    const maxVal = Math.max(10, ...spendPoints.map((p) => Math.max(0, p.spend)), analysis.dailyAverage);
    const barGap = 8;
    const barW = Math.max(10, Math.min(44, innerW / spendPoints.length - barGap));
    const avgY = pad.top + innerH - (analysis.dailyAverage / maxVal) * innerH;

    const bars = spendPoints.map((p, idx) => {
      const val = Math.max(0, p.spend);
      const h = (val / maxVal) * innerH;
      const x = pad.left + idx * (innerW / spendPoints.length) + 4;
      const y = pad.top + innerH - h;
      const color = val > analysis.dailyAverage ? "var(--warning)" : "var(--primary)";
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${color}" opacity="0.88">
            <title>${p.date}: ${formatRs(p.spend)}</title>
          </rect>
        </g>
      `;
    }).join("");

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily spend chart">
        <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${width - pad.right}" y2="${pad.top + innerH}" stroke="var(--border)" />
        <line x1="${pad.left}" y1="${avgY.toFixed(1)}" x2="${width - pad.right}" y2="${avgY.toFixed(1)}" stroke="var(--muted)" stroke-dasharray="5 5" />
        <text x="${pad.left - 8}" y="${pad.top + 10}" text-anchor="end" font-size="11" fill="var(--muted)">${Math.round(maxVal)}</text>
        <text x="${pad.left - 8}" y="${pad.top + innerH}" text-anchor="end" font-size="11" fill="var(--muted)">0</text>
        <text x="${width - pad.right}" y="${avgY - 6}" text-anchor="end" font-size="11" fill="var(--muted)">Avg: ${formatRs(analysis.dailyAverage)}</text>
        ${bars}
      </svg>
    `;
    return;
  }

  // Balance line chart
  const maxBal = Math.max(10, ...entries.map((e) => e.runningBalance));
  const stepX = entries.length > 1 ? innerW / (entries.length - 1) : 0;

  const coords = entries.map((e, i) => {
    const x = entries.length === 1 ? pad.left + innerW / 2 : pad.left + i * stepX;
    const y = pad.top + innerH - (e.runningBalance / maxBal) * innerH;
    return { x, y, entry: e };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const dots = coords.map((c) => {
    const fill = c.entry.type === "topup" ? "var(--positive)" : "var(--primary)";
    const r = c.entry.type === "topup" ? 5.5 : 4;
    return `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--card)" stroke-width="2">
        <title>${c.entry.date} (${c.entry.type}): ${formatRs(c.entry.runningBalance)}</title>
      </circle>
    `;
  }).join("");

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Balance trend chart">
      <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${width - pad.right}" y2="${pad.top + innerH}" stroke="var(--border)" />
      <text x="${pad.left - 8}" y="${pad.top + 10}" text-anchor="end" font-size="11" fill="var(--muted)">${Math.round(maxBal)}</text>
      <text x="${pad.left - 8}" y="${pad.top + innerH}" text-anchor="end" font-size="11" fill="var(--muted)">0</text>
      <text x="${pad.left}" y="${height - 8}" font-size="11" fill="var(--muted)">${entries[0].date}</text>
      <text x="${width - pad.right}" y="${height - 8}" text-anchor="end" font-size="11" fill="var(--muted)">${entries[entries.length - 1].date}</text>
      ${coords.length > 1 ? `<polyline fill="none" stroke="var(--primary)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${polyline}" />` : ""}
      ${dots}
    </svg>
  `;
}