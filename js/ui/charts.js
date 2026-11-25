/**
 * BizSim Hot-Seat — Generator wykresów SVG (bez bibliotek zewnętrznych)
 * ---------------------------------------------------------------------
 *  Charts.bar({ items:[{label, value, color}], format })
 *  Charts.pie({ items:[{label, value, color}], format, centerLabel })
 *  Charts.line({ xLabels:[], series:[{label, color, values:[]}], format })
 *
 * Każda funkcja zwraca SafeHtml (gotowy do wstawienia w html``).
 * Kolory tekstu/siatki pochodzą z CSS (klasy .chart-*), więc wykresy
 * automatycznie dopasowują się do motywu jasnego i ciemnego.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { raw, escapeHtml } = BizSim.Dom;

  /**
   * Kolory zespołów są zmiennymi CSS (--team-0 … --team-7) zdefiniowanymi
   * w css/base/themes.css: flamastry w zeszycie, kolorowa kreda na tablicy.
   * Dlatego w SVG kolor ustawiamy przez style="fill:…", a nie atrybut fill.
   */
  const TEAM_COLOR_COUNT = 8;
  const teamColor = (index) => `var(--team-${index % TEAM_COLOR_COUNT})`;

  const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  /** "Ładne" wartości osi (1, 2, 5 × 10^k). */
  function niceTicks(min, max, count) {
    if (min === max) {
      const pad = Math.abs(min) || 1;
      min -= pad;
      max += pad;
    }
    const span = max - min;
    const rough = span / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const norm = rough / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
    return { lo, hi, ticks };
  }

  // -------------------------------------------------------------------- bar
  function bar({ items, format, height = 300 }) {
    const W = 640;
    const H = height;
    const m = { top: 28, right: 16, bottom: 44, left: 78 };
    const innerW = W - m.left - m.right;
    const innerH = H - m.top - m.bottom;
    const values = items.map((i) => i.value);
    const { lo, hi, ticks } = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 5);
    const y = (v) => m.top + innerH - ((v - lo) / (hi - lo)) * innerH;
    const slot = innerW / Math.max(1, items.length);
    const bw = Math.min(64, slot * 0.6);

    let out = `<svg class="chart chart-bar" viewBox="0 0 ${W} ${H}" role="img" preserveAspectRatio="xMidYMid meet">`;
    ticks.forEach((t) => {
      out += `<line class="chart-grid" x1="${m.left}" x2="${W - m.right}" y1="${y(t)}" y2="${y(t)}"/>`;
      out += `<text class="chart-axis" x="${m.left - 8}" y="${y(t) + 4}" text-anchor="end">${escapeHtml(format(t))}</text>`;
    });
    out += `<line class="chart-zero" x1="${m.left}" x2="${W - m.right}" y1="${y(0)}" y2="${y(0)}"/>`;
    items.forEach((item, i) => {
      const cx = m.left + slot * i + slot / 2;
      const top = y(Math.max(0, item.value));
      const h = Math.max(1, Math.abs(y(item.value) - y(0)));
      const neg = item.value < 0;
      out += `<rect class="chart-bar-rect" x="${cx - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="2" style="fill:${item.color}">`;
      out += `<title>${escapeHtml(item.label)}: ${escapeHtml(format(item.value))}</title></rect>`;
      // ujemne wartości: etykieta wewnątrz słupka (nie nachodzi na nazwę zespołu)
      const inside = neg && h > 24;
      const vy = neg ? (inside ? y(item.value) - 8 : y(item.value) + 16) : top - 7;
      out += `<text class="chart-value${inside ? ' chart-value--inside' : ''}" x="${cx}" y="${vy}" text-anchor="middle">${escapeHtml(format(item.value))}</text>`;
      out += `<text class="chart-label" x="${cx}" y="${H - m.bottom + 20}" text-anchor="middle">${escapeHtml(truncate(item.label, Math.max(6, Math.floor(slot / 8))))}</text>`;
    });
    out += '</svg>';
    return raw(out);
  }

  // -------------------------------------------------------------------- pie
  function pie({ items, format, centerLabel }) {
    const size = 260;
    const r = 110;
    const ri = 62;
    const c = size / 2;
    const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
    let out = `<svg class="chart chart-pie" viewBox="0 0 ${size} ${size}" role="img">`;
    if (total <= 0) {
      out += `<circle cx="${c}" cy="${c}" r="${r}" class="chart-empty"/>`;
    } else {
      let angle = -Math.PI / 2;
      items.forEach((item) => {
        const v = Math.max(0, item.value);
        if (v <= 0) return;
        const frac = v / total;
        const title = `<title>${escapeHtml(item.label)}: ${escapeHtml(format(frac * 100))}</title>`;
        if (frac >= 0.9999) {
          out += `<circle cx="${c}" cy="${c}" r="${(r + ri) / 2}" fill="none" style="stroke:${item.color}" stroke-width="${r - ri}">${title}</circle>`;
          return;
        }
        const a2 = angle + frac * Math.PI * 2;
        const large = frac > 0.5 ? 1 : 0;
        const p = (rad, a) => `${c + rad * Math.cos(a)} ${c + rad * Math.sin(a)}`;
        out +=
          `<path class="chart-slice" style="fill:${item.color}" d="M ${p(r, angle)} A ${r} ${r} 0 ${large} 1 ${p(r, a2)} ` +
          `L ${p(ri, a2)} A ${ri} ${ri} 0 ${large} 0 ${p(ri, angle)} Z">${title}</path>`;
        if (frac > 0.06) {
          const mid = (angle + a2) / 2;
          const lr = (r + ri) / 2;
          out += `<text class="chart-slice-label" x="${c + lr * Math.cos(mid)}" y="${c + lr * Math.sin(mid) + 5}" text-anchor="middle">${Math.round(frac * 100)}%</text>`;
        }
        angle = a2;
      });
    }
    if (centerLabel) {
      out += `<text class="chart-center" x="${c}" y="${c + 6}" text-anchor="middle">${escapeHtml(centerLabel)}</text>`;
    }
    out += '</svg>';
    return raw(out);
  }

  // ------------------------------------------------------------------- line
  function line({ xLabels, series, format, height = 320 }) {
    const W = 1100;
    const H = height;
    const m = { top: 20, right: 20, bottom: 36, left: 78 };
    const innerW = W - m.left - m.right;
    const innerH = H - m.top - m.bottom;
    const all = series.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined));
    const { lo, hi, ticks } = niceTicks(Math.min(0, ...all), Math.max(0, ...all), 5);
    const n = Math.max(2, xLabels.length);
    const x = (i) => m.left + (innerW * i) / (n - 1);
    const y = (v) => m.top + innerH - ((v - lo) / (hi - lo)) * innerH;

    let out = `<svg class="chart chart-line" viewBox="0 0 ${W} ${H}" role="img">`;
    ticks.forEach((t) => {
      out += `<line class="chart-grid" x1="${m.left}" x2="${W - m.right}" y1="${y(t)}" y2="${y(t)}"/>`;
      out += `<text class="chart-axis" x="${m.left - 8}" y="${y(t) + 4}" text-anchor="end">${escapeHtml(format(t))}</text>`;
    });
    out += `<line class="chart-zero" x1="${m.left}" x2="${W - m.right}" y1="${y(0)}" y2="${y(0)}"/>`;
    xLabels.forEach((lbl, i) => {
      out += `<text class="chart-axis" x="${x(i)}" y="${H - 12}" text-anchor="middle">${escapeHtml(lbl)}</text>`;
    });
    series.forEach((s) => {
      const pts = s.values.map((v, i) => (v === null || v === undefined ? null : [x(i), y(v)])).filter(Boolean);
      if (!pts.length) return;
      out += `<polyline class="chart-polyline" style="stroke:${s.color}" points="${pts.map((p) => p.join(',')).join(' ')}"/>`;
      pts.forEach((p, i) => {
        out += `<circle class="chart-dot" cx="${p[0]}" cy="${p[1]}" r="5" style="fill:${s.color}"><title>${escapeHtml(s.label)} — ${escapeHtml(xLabels[i] || '')}: ${escapeHtml(format(s.values[i]))}</title></circle>`;
      });
    });
    out += '</svg>';
    return raw(out);
  }

  BizSim.Charts = { bar, pie, line, teamColor, niceTicks };
})(typeof window !== 'undefined' ? window : globalThis);
