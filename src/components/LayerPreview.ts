import { Slice } from '../types/slice';
import { ExportConfig } from '../types/export';
import { renderSliceContent, getSliceBounds, SlicePalette } from '../export/SliceRenderer';
import { ResolvedTheme } from '../ui/ThemeManager';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Marker colours handed to the shared slice renderer. They are never seen:
 * each one identifies what an element is, so it can be given a class and
 * drawn with the design tokens (see .ld-* in app.css). Exports never use
 * this; they fall through to DEFAULT_SLICE_PALETTE in SliceRenderer, so the
 * cutter's SVGs are unchanged.
 */
const MARKER_PALETTE: SlicePalette = {
  fill: '#000001',
  hole: '#000002',
  stroke: '#000003',
  floatingFill: '#000004',
  floatingStroke: '#000005',
  holeStroke: '#000006',
  labelStroke: '#000007',
};

/** Rods being aimed carry this id prefix (see App.placementPreviewRods). */
const PLACEMENT_PREFIX = 'placement-preview-';

/** A round step that gives about `target` px between lines at `scale` px/mm. */
function niceStep(scale: number, target: number): number {
  const raw = target / scale;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const nice = n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10;
  return nice * pow;
}

function fmtMm(value: number, step: number): string {
  const decimals = step < 1 ? Math.ceil(-Math.log10(step)) : 0;
  const text = (Math.abs(value) < step / 1e6 ? 0 : value).toFixed(decimals);
  return text.replace('-', '−');
}

export class LayerPreview {
  private container: HTMLElement;
  private svgElement: SVGSVGElement | null = null;
  private underlay: SVGSVGElement;
  private overlay: SVGSVGElement;
  private currentSlice: Slice | null = null;
  private config: ExportConfig;
  private viewBox = { x: 0, y: 0, width: 100, height: 100 };
  private isPanning = false;
  private lastMouse = { x: 0, y: 0 };
  private zoom = 1;
  private theme: ResolvedTheme = 'dark';

  constructor(container: HTMLElement, config: ExportConfig, theme: ResolvedTheme = 'dark') {
    this.container = container;
    this.config = config;
    this.theme = theme;

    // Grid behind the drawing, ticks and scale bar in front of it. Both are
    // drawn in screen pixels so they stay readable at any zoom.
    this.underlay = document.createElementNS(SVG_NS, 'svg');
    this.underlay.setAttribute('class', 'lp-under');
    this.underlay.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.underlay);

    this.createSVG();

    this.overlay = document.createElementNS(SVG_NS, 'svg');
    this.overlay.setAttribute('class', 'lp-over');
    this.overlay.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.overlay);

    this.setupInteraction();
    new ResizeObserver(() => this.drawGuides()).observe(this.container);
  }

  private createSVG(): void {
    this.svgElement = document.createElementNS(SVG_NS, 'svg');
    this.svgElement.setAttribute('class', 'layer-drawing');
    this.svgElement.setAttribute('role', 'img');
    this.svgElement.setAttribute('aria-label', 'The current layer, drawn as it will be cut');
    this.container.appendChild(this.svgElement);
  }

  /**
   * The drawing is coloured by CSS classes that read the theme tokens, so a
   * theme change needs only the guides redrawn; pan and zoom are kept.
   */
  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
    this.drawGuides();
  }

  getTheme(): ResolvedTheme {
    return this.theme;
  }

  private setupInteraction(): void {
    if (!this.svgElement) return;

    // Pan
    this.svgElement.addEventListener('mousedown', (e) => {
      this.isPanning = true;
      this.lastMouse = { x: e.clientX, y: e.clientY };
    });

    this.svgElement.addEventListener('mousemove', (e) => {
      if (!this.isPanning) return;

      const scale = this.pixelsPerUnit();
      const dx = (e.clientX - this.lastMouse.x) / scale;
      const dy = (e.clientY - this.lastMouse.y) / scale;

      this.viewBox.x -= dx;
      this.viewBox.y -= dy;

      this.lastMouse = { x: e.clientX, y: e.clientY };
      this.updateViewBox();
    });

    this.svgElement.addEventListener('mouseup', () => {
      this.isPanning = false;
    });

    this.svgElement.addEventListener('mouseleave', () => {
      this.isPanning = false;
    });

    // Zoom
    this.svgElement.addEventListener('wheel', (e) => {
      e.preventDefault();

      const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      const newZoom = this.zoom * zoomFactor;

      if (newZoom < 0.1 || newZoom > 10) return;

      // Zoom toward mouse position
      const rect = this.svgElement!.getBoundingClientRect();
      const mouseX = (e.clientX - rect.left) / rect.width;
      const mouseY = (e.clientY - rect.top) / rect.height;

      const newWidth = this.viewBox.width * zoomFactor;
      const newHeight = this.viewBox.height * zoomFactor;

      this.viewBox.x += (this.viewBox.width - newWidth) * mouseX;
      this.viewBox.y += (this.viewBox.height - newHeight) * mouseY;
      this.viewBox.width = newWidth;
      this.viewBox.height = newHeight;

      this.zoom = newZoom;
      this.updateViewBox();
    });
  }

  /** Screen pixels per millimetre under preserveAspectRatio="xMidYMid meet". */
  private pixelsPerUnit(): number {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    return Math.min(w / this.viewBox.width, h / this.viewBox.height);
  }

  private updateViewBox(): void {
    if (!this.svgElement) return;
    this.svgElement.setAttribute(
      'viewBox',
      `${this.viewBox.x} ${this.viewBox.y} ${this.viewBox.width} ${this.viewBox.height}`
    );
    this.drawGuides();
  }

  setConfig(config: ExportConfig): void {
    this.config = config;
    if (this.currentSlice) {
      this.render(this.currentSlice);
    }
  }

  render(slice: Slice): void {
    if (!this.svgElement) return;

    this.currentSlice = slice;

    // Calculate bounds
    const bounds = getSliceBounds(slice);
    if (!bounds) {
      // Empty slice
      this.svgElement.innerHTML = '';
      this.drawGuides();
      return;
    }

    // Add margin
    const margin = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.12;
    const minX = bounds.minX - margin;
    const maxX = bounds.maxX + margin;
    const minY = bounds.minY - margin;
    const maxY = bounds.maxY + margin;

    // Set viewBox (flip Y axis)
    this.viewBox = {
      x: minX,
      y: -maxY,
      width: maxX - minX,
      height: maxY - minY,
    };
    this.zoom = 1;
    this.updateViewBox();

    this.renderContent(slice);
  }

  /**
   * Redraws the layer already on screen after its content changed, such as a
   * rod hole moving under the cursor. Unlike render() this keeps the viewBox,
   * so the user's pan and zoom survive an update they did not ask for.
   */
  refresh(slice: Slice): void {
    if (!this.currentSlice) return;
    this.currentSlice = slice;
    this.renderContent(slice);
  }

  /** Draws the slice into the SVG, leaving the viewBox alone. */
  private renderContent(slice: Slice): void {
    if (!this.svgElement) return;

    // The shared renderer produces the geometry (contours, holes, labels)
    const content = renderSliceContent(slice, {
      strokeWidth: this.config.strokeWidth,
      showLabelCut: this.config.showLabelCut,
      showFloating: true,
      palette: MARKER_PALETTE,
    });

    this.svgElement.innerHTML = `<g transform="scale(1, -1)">${content}</g>`;
    const root = this.svgElement.firstElementChild as SVGGElement;

    // Sort the marks into layers so holes always sit over the paper they
    // pierce, then colour each by what it is.
    const pieces: Element[] = [];
    const floating: Element[] = [];
    const holes: Element[] = [];
    const rods: Element[] = [];
    const labels: Element[] = [];

    root.querySelectorAll('path').forEach((el) => {
      const fill = el.getAttribute('fill');
      const stroke = el.getAttribute('stroke');
      if (fill === 'none' || stroke === MARKER_PALETTE.labelStroke) {
        el.setAttribute('class', 'ld-label');
        labels.push(el.parentNode && el.parentNode !== root ? (el.parentNode as Element) : el);
      } else if (stroke === MARKER_PALETTE.floatingStroke) {
        el.setAttribute('class', 'ld-floating');
        floating.push(el);
      } else if (fill === MARKER_PALETTE.hole) {
        el.setAttribute('class', 'ld-hole');
        holes.push(el);
      } else {
        el.setAttribute('class', 'ld-piece');
        pieces.push(el);
      }
      el.removeAttribute('fill');
      el.removeAttribute('stroke');
      el.removeAttribute('stroke-width');
    });

    // Circles come out in the order of slice.rodHoles
    root.querySelectorAll('circle').forEach((el, i) => {
      const hole = slice.rodHoles[i];
      const staged = hole?.rodId?.startsWith(PLACEMENT_PREFIX) ?? false;
      el.setAttribute('class', staged ? 'ld-staged' : 'ld-rod');
      el.removeAttribute('fill');
      el.removeAttribute('stroke');
      el.removeAttribute('stroke-width');

      // A registration cross through the centre, as on a cutting drawing
      const g = document.createElementNS(SVG_NS, 'g');
      g.appendChild(el);
      const cx = parseFloat(el.getAttribute('cx') || '0');
      const cy = parseFloat(el.getAttribute('cy') || '0');
      const r = parseFloat(el.getAttribute('r') || '0') * 1.7;
      for (const [x1, y1, x2, y2] of [[cx - r, cy, cx + r, cy], [cx, cy - r, cx, cy + r]]) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', String(x1));
        line.setAttribute('y1', String(y1));
        line.setAttribute('x2', String(x2));
        line.setAttribute('y2', String(y2));
        line.setAttribute('class', staged ? 'ld-staged-cross' : 'ld-rod-cross');
        g.appendChild(line);
      }
      rods.push(g);
    });

    root.innerHTML = '';
    for (const el of [...pieces, ...floating, ...holes, ...rods, ...new Set(labels)]) {
      root.appendChild(el);
    }
  }

  /** Grid, edge ticks and scale bar, all in screen pixels. */
  private drawGuides(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.underlay.innerHTML = '';
    this.overlay.innerHTML = '';
    if (!w || !h || !this.currentSlice) return;

    const scale = this.pixelsPerUnit();
    const offX = (w - this.viewBox.width * scale) / 2;
    const offY = (h - this.viewBox.height * scale) / 2;
    // world (mm) -> screen px; the drawing is Y-flipped
    const sx = (x: number) => offX + (x - this.viewBox.x) * scale;
    const sy = (y: number) => offY + (-y - this.viewBox.y) * scale;
    const wx = (px: number) => this.viewBox.x + (px - offX) / scale;
    const wy = (py: number) => -(this.viewBox.y + (py - offY) / scale);

    const step = niceStep(scale, 90);
    const under: string[] = [];
    const over: string[] = [];

    const x0 = Math.ceil(wx(0) / step) * step;
    for (let x = x0; sx(x) <= w; x += step) {
      const px = Math.round(sx(x)) + 0.5;
      under.push(`<line class="lp-grid" x1="${px}" y1="0" x2="${px}" y2="${h}"/>`);
      if (px > 40 && px < w - 40) {
        over.push(`<line class="lp-axis-tick" x1="${px}" y1="${h - 8}" x2="${px}" y2="${h}"/>`);
        over.push(`<text class="lp-tick-label" x="${px}" y="${h - 14}" text-anchor="middle">${fmtMm(x, step)}</text>`);
      }
    }
    const y0 = Math.ceil(wy(h) / step) * step;
    for (let y = y0; sy(y) >= 0; y += step) {
      const py = Math.round(sy(y)) + 0.5;
      under.push(`<line class="lp-grid" x1="0" y1="${py}" x2="${w}" y2="${py}"/>`);
      if (py > 56 && py < h - 40) {
        over.push(`<line class="lp-axis-tick" x1="0" y1="${py}" x2="8" y2="${py}"/>`);
        over.push(`<text class="lp-tick-label" x="12" y="${py + 5}">${fmtMm(y, step)}</text>`);
      }
    }

    // Scale bar in the top-right corner: |-- 20 mm --|
    const len = niceStep(scale, 110);
    const barPx = len * scale;
    const right = w - 16;
    const left = right - barPx;
    const yBar = 34;
    const text = `${fmtMm(len, len)} mm`;
    over.push(`<rect class="lp-scale-knock" x="${left - 8}" y="8" width="${barPx + 16}" height="36"/>`);
    over.push(`<path class="lp-scale" d="M ${left} ${yBar - 6} V ${yBar + 6} M ${left} ${yBar} H ${right} M ${right} ${yBar - 6} V ${yBar + 6}"/>`);
    over.push(`<text class="lp-scale-label" x="${(left + right) / 2}" y="${yBar - 8}" text-anchor="middle">${text}</text>`);

    this.underlay.innerHTML = under.join('');
    this.overlay.innerHTML = over.join('');
  }

  fitToContent(): void {
    if (!this.currentSlice) return;
    this.render(this.currentSlice);
  }

  clear(): void {
    if (!this.svgElement) return;
    this.svgElement.innerHTML = '';
    this.currentSlice = null;
    this.drawGuides();
  }
}
