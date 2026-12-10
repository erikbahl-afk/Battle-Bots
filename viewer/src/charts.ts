// Small SVG charts for the results scenes.
import type { StandingRow } from '../../src/shared/types';
import { esc, tcolor } from './util';

/** Cumulative score after each battle, one line per team, labelled at the end. */
export function standingsChart(rows: StandingRow[], opts: { battlesPerRound?: number; width?: number; height?: number } = {}): string {
  const W = opts.width ?? 560, H = opts.height ?? 240, padL = 34, padR = 64, padT = 12, padB = 26;
  const n = Math.max(1, ...rows.map((r) => r.history?.length ?? 0));
  const max = Math.max(1, ...rows.flatMap((r) => r.history ?? [0]));
  const x = (i: number) => padL + ((W - padL - padR) * i) / Math.max(1, n);
  const y = (v: number) => H - padB - ((H - padT - padB) * v) / max;
  const s: string[] = [];
  const step = niceStep(max);
  for (let v = 0; v <= max + 1e-9; v += step) s.push(`<line x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="ch-grid"/><text x="${padL - 6}" y="${(y(v) + 4).toFixed(1)}" class="ch-ax" text-anchor="end">${Math.round(v)}</text>`);
  const bpr = opts.battlesPerRound ?? 0;
  for (let i = 0; i <= n; i++) {
    const roundEdge = bpr > 0 && i % bpr === 0 && i > 0 && i < n;
    if (roundEdge) s.push(`<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${padT}" y2="${H - padB}" class="ch-round"/>`);
    if (i > 0) s.push(`<text x="${x(i).toFixed(1)}" y="${H - 8}" class="ch-ax" text-anchor="middle">${bpr ? `R${Math.ceil(i / bpr)}B${((i - 1) % bpr) + 1}` : `B${i}`}</text>`);
  }
  // end labels, nudged apart
  const ends = rows.map((r) => ({ r, v: r.history?.[r.history.length - 1] ?? 0, ly: y(r.history?.[r.history.length - 1] ?? 0) })).sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < ends.length; i++) if (ends[i].ly - ends[i - 1].ly < 13) ends[i].ly = ends[i - 1].ly + 13;
  for (const { r } of [...ends].reverse()) {
    const pts = [[x(0), y(0)], ...(r.history ?? []).map((v, i) => [x(i + 1), y(v)])].map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
    s.push(`<polyline points="${pts}" fill="none" stroke="${esc(tcolor(r.team))}" stroke-width="${r.rank === 1 ? 3.2 : 2}" stroke-linejoin="round" opacity="${r.rank === 1 ? 1 : 0.85}"/>`);
    const h = r.history ?? [];
    if (h.length) s.push(`<circle cx="${x(h.length).toFixed(1)}" cy="${y(h[h.length - 1]).toFixed(1)}" r="3.5" fill="${esc(tcolor(r.team))}"/>`);
  }
  for (const e of ends) s.push(`<text x="${W - padR + 8}" y="${(e.ly + 4).toFixed(1)}" class="ch-lbl" fill="${esc(tcolor(e.r.team))}">${esc(e.r.team)} ${Math.round(e.v * 10) / 10}</text>`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Standings over time">${s.join('')}</svg>`;
}

function niceStep(max: number): number {
  const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= raw) ?? raw;
}
