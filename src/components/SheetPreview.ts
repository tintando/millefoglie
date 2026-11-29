import { PackedSheet, PackingConfig } from '../packing/types';
import { generatePackedSheetSVG } from '../packing/PackedSVGExporter';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Rod holes reach the packer as 16-gons (CIRCLE_SEGMENTS in PieceExtractor). */
function isRodHole(points: Array<{ x: number; y: number }>): boolean {
  if (points.length !== 16) return false;
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const radii = points.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const r = radii.reduce((s, v) => s + v, 0) / radii.length;
  return r > 0 && radii.every((v) => Math.abs(v - r) / r < 0.01);
}

/** "1–4, 7, 9–10": layer numbers as short runs. */
function layerRuns(numbers: number[]): string {
  const sorted = Array.from(new Set(numbers)).sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(j > i ? `${sorted[i]}\u2013${sorted[j]}` : String(sorted[i]));
    i = j;
  }
  return runs.join(', ');
}

/**
 * Draws the packed sheets on screen as cutting drawings: the sheet in ochre
 * (paper) with its margin dashed, cut lines in ink over the paper they free,
 * rod holes cobalt, layer numbers teal.
 *
 * The geometry is the exported SVG itself (generatePackedSheetSVG), parsed
 * and re-classed, so what is shown is exactly what the cutter receives. The
 * export's own colours are left untouched.
 */
export class SheetPreview {
  private container: HTMLElement;
  private meta: HTMLElement;

  private placeholder: string;

  constructor(container: HTMLElement, meta: HTMLElement) {
    this.container = container;
    this.meta = meta;
    this.placeholder = container.innerHTML;
  }

  /** Back to "not packed yet", for when the sheets no longer match the model. */
  clear(): void {
    this.container.innerHTML = this.placeholder;
    this.meta.textContent = 'not packed yet';
    this.setStale(false);
  }

  /** The drawing stays, faded and hatched, until the user re-packs. */
  setStale(stale: boolean): void {
    this.container.classList.toggle('stale', stale);
  }

  show(sheets: PackedSheet[], config: PackingConfig, paperName: string, unplaced: number): void {
    this.container.innerHTML = '';
    const avg = sheets.reduce((s, sh) => s + sh.utilization, 0) / Math.max(1, sheets.length);
    const pieces = sheets.reduce((s, sh) => s + sh.pieces.length, 0);

    const parts = [
      `<span class="mono">${sheets.length}</span> sheet${sheets.length === 1 ? '' : 's'}`,
      `${paperName} <span class="mono">${config.paperWidth} × ${config.paperHeight}</span> mm`,
      `<span class="mono">${pieces}</span> pieces`,
      `<span class="mono">${(avg * 100).toFixed(0)}</span> % paper used`,
    ];
    if (unplaced > 0) {
      parts.push(`<span class="unplaced"><span class="mono">${unplaced}</span> too large to place</span>`);
    }
    this.meta.innerHTML = parts.join(' · ');
    this.setStale(false);

    const parser = new DOMParser();
    for (const sheet of sheets) {
      this.container.appendChild(this.drawSheet(sheet, config, parser));
    }
  }

  private drawSheet(sheet: PackedSheet, config: PackingConfig, parser: DOMParser): HTMLElement {
    const { paperWidth: W, paperHeight: H, margin } = config;
    const doc = parser.parseFromString(generatePackedSheetSVG(sheet, config), 'image/svg+xml');
    const content = doc.documentElement.querySelector('g');

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `-1 -1 ${W + 2} ${H + 2}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Sheet ${sheet.index + 1}, ${sheet.pieces.length} pieces`);

    const rect = (cls: string, x: number, y: number, w: number, h: number) => {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('class', cls);
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', String(w));
      r.setAttribute('height', String(h));
      svg.appendChild(r);
    };
    rect('sd-sheet', 0, 0, W, H);
    rect('sd-margin', margin, margin, W - 2 * margin, H - 2 * margin);

    if (content) {
      const g = document.importNode(content, true) as SVGGElement;
      const pieceGroups = Array.from(g.children).filter((el) => el.tagName.toLowerCase() === 'g');
      pieceGroups.forEach((pg, i) => {
        const placed = sheet.pieces[i];
        const holes = placed?.piece.holes ?? [];
        Array.from(pg.querySelectorAll('path')).forEach((path, k) => {
          let cls = 'sd-label';
          if (k === 0) cls = 'sd-piece';
          else if (k <= holes.length) cls = isRodHole(holes[k - 1]) ? 'sd-rod' : 'sd-hole';
          path.setAttribute('class', cls);
          path.removeAttribute('stroke');
          path.removeAttribute('fill');
          path.removeAttribute('stroke-width');
        });
      });
      svg.appendChild(g);
    }

    const figure = document.createElement('figure');
    figure.className = 'sheet-thumb';
    figure.appendChild(svg);
    const caption = document.createElement('figcaption');
    const layers = sheet.pieces.map((p) => p.piece.layerIndex + 1);
    const distinct = new Set(layers).size;
    caption.innerHTML =
      `<span class="sheet-no">Sheet <span class="mono">${sheet.index + 1}</span></span>` +
      `<span class="meta">${sheet.pieces.length} pieces · ${(sheet.utilization * 100).toFixed(0)} % used</span>` +
      `<span class="sheet-layers">layer${distinct === 1 ? '' : 's'} <span class="mono">${layerRuns(layers)}</span></span>`;
    figure.appendChild(caption);
    return figure;
  }
}
