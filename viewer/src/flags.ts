// The six national flags as simplified inline SVG (never emoji). 30×20 viewBox.
import type { TeamId } from '../../src/shared/types';

function trigram(x: number, y: number, rot: number, broken: boolean[]): string {
  let s = `<g transform="translate(${x} ${y}) rotate(${rot})" fill="#111">`;
  broken.forEach((b, i) => {
    const yy = (i - 1) * 1.15 - 0.4;
    s += b
      ? `<rect x="-2.1" y="${yy}" width="1.85" height=".8"/><rect x=".25" y="${yy}" width="1.85" height=".8"/>`
      : `<rect x="-2.1" y="${yy}" width="4.2" height=".8"/>`;
  });
  return s + '</g>';
}

function usa(): string {
  let s = '<rect width="30" height="20" fill="#fff"/>';
  for (let i = 0; i < 13; i += 2) s += `<rect y="${((i * 20) / 13).toFixed(2)}" width="30" height="${(20 / 13).toFixed(2)}" fill="#b22234"/>`;
  s += '<rect width="12.6" height="10.77" fill="#3c3b6e"/>';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) s += `<circle cx="${(1.6 + c * 2.35).toFixed(2)}" cy="${(1.6 + r * 2.5).toFixed(2)}" r=".52" fill="#fff"/>`;
  return s;
}

const FLAG: Record<TeamId, string> = {
  KOR:
    '<rect width="30" height="20" fill="#fff"/><g transform="rotate(33.7 15 10)"><path d="M10 10a5 5 0 0 1 10 0z" fill="#cd2e3a"/><path d="M10 10a5 5 0 0 0 10 0z" fill="#0047a0"/><circle cx="12.5" cy="10" r="2.5" fill="#cd2e3a"/><circle cx="17.5" cy="10" r="2.5" fill="#0047a0"/></g>' +
    trigram(6.2, 4.4, -56.3, [false, false, false]) + trigram(23.8, 4.4, 56.3, [true, false, true]) +
    trigram(6.2, 15.6, 56.3, [false, true, false]) + trigram(23.8, 15.6, -56.3, [true, true, true]),
  JPN: '<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#bc002d"/>',
  GER: '<rect width="30" height="20" fill="#ffce00"/><rect width="30" height="13.34" fill="#dd0000"/><rect width="30" height="6.67" fill="#000"/>',
  USA: usa(),
  FRA: '<rect width="30" height="20" fill="#fff"/><rect width="10" height="20" fill="#0055a4"/><rect x="20" width="10" height="20" fill="#ef4135"/>',
  BRA: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.2 27 10 15 17.8 3 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.4" fill="#002776"/><path d="M10.9 8.8a8 8 0 0 1 8.4 2.7" fill="none" stroke="#fff" stroke-width=".9"/>',
};

export function flagSvg(id: TeamId, cls = 'flag'): string {
  return `<svg class="${cls}" viewBox="0 0 30 20" role="img" aria-label="${id} flag" preserveAspectRatio="xMidYMid slice">${FLAG[id] ?? ''}</svg>`;
}

const images = new Map<string, HTMLImageElement>();
/** Same artwork as an image for canvas drawing (a data URL: no network request). */
export function flagImage(id: TeamId): HTMLImageElement {
  let img = images.get(id);
  if (!img) {
    img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="60" height="40">${FLAG[id] ?? ''}</svg>`)}`;
    images.set(id, img);
  }
  return img;
}
