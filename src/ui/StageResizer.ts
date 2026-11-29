/**
 * Lets the user trade space between the Model and Layer frames and resize the
 * two together, with two drawn handles:
 *
 * - a divider between the frames: across when they sit side by side, along
 *   when they are stacked (narrower windows);
 * - a bottom edge under both, which changes their height together.
 *
 * Each handle is a hairline with a grip mark, ink at rest and rose while it
 * is dragged or focused. Both work from the keyboard (arrow keys, Shift for
 * bigger steps, Home or double-click to reset). Sizes are remembered per
 * browser and per arrangement (side by side or stacked).
 *
 * The sizes are CSS custom properties on the grid; the 3D view and the layer
 * drawing follow through their own ResizeObservers.
 */

type Mode = 'side' | 'stacked';

interface Sizes {
  /** Share of the space that goes to the model, 0..1 */
  split?: number;
  /** Height of the pair in px (side by side: each frame; stacked: both together) */
  height?: number;
}

const STORAGE_KEY = 'millefoglie.stage';
const SPLIT_MIN = 0.25;
const SPLIT_MAX = 0.75;
const SIDE_SPLIT_DEFAULT = 1.3 / 2.3;
const STACK_SPLIT_DEFAULT = 0.47;
const HEIGHT_MIN = 360;

function readStored(): Record<Mode, Sizes> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { side: parsed.side ?? {}, stacked: parsed.stacked ?? {} };
    }
  } catch {
    // Storage blocked or corrupt: start from the defaults
  }
  return { side: {}, stacked: {} };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export class StageResizer {
  private grid: HTMLElement;
  private model: HTMLElement;
  private layer: HTMLElement;
  private divider: HTMLElement;
  private bottom: HTMLElement;
  private sizes = readStored();

  constructor(grid: HTMLElement, model: HTMLElement, layer: HTMLElement) {
    this.grid = grid;
    this.model = model;
    this.layer = layer;

    this.divider = this.makeHandle('stage-divider', 'Drag to share space between the model and the layer');
    this.bottom = this.makeHandle('stage-bottom', 'Drag to change the height of the model and the layer');
    this.bottom.setAttribute('aria-orientation', 'horizontal');

    this.bindDrag(this.divider, (e, start) => this.dragDivider(e, start));
    this.bindDrag(this.bottom, (e, start) => this.dragBottom(e, start));
    this.bindKeys();

    this.divider.addEventListener('dblclick', () => this.reset('split'));
    this.bottom.addEventListener('dblclick', () => this.reset('height'));

    this.apply();
    new ResizeObserver(() => this.place()).observe(grid);
    window.addEventListener('resize', () => this.apply());
  }

  private makeHandle(className: string, title: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `stage-handle ${className}`;
    el.tabIndex = 0;
    el.setAttribute('role', 'separator');
    el.title = `${title} (arrow keys, Home to reset)`;
    el.innerHTML = '<span class="stage-rule"></span><span class="stage-grip"></span>';
    this.grid.appendChild(el);
    return el;
  }

  /** Side by side when the two frames share a row. */
  private mode(): Mode {
    const a = this.model.getBoundingClientRect();
    const b = this.layer.getBoundingClientRect();
    return Math.abs(a.top - b.top) < 4 ? 'side' : 'stacked';
  }

  private defaults(mode: Mode): Required<Sizes> {
    const vh = window.innerHeight;
    if (mode === 'side') {
      return { split: SIDE_SPLIT_DEFAULT, height: clamp(vh - 200, 560, 1040) };
    }
    const narrow = window.innerWidth < 1000;
    const model = narrow ? clamp(vh * 0.78, 460, 760) : clamp(vh * 0.72, 480, 900);
    const layer = narrow ? clamp(vh * 0.92, 600, 900) : clamp(vh * 0.8, 560, 960);
    return { split: STACK_SPLIT_DEFAULT, height: model + layer };
  }

  private current(mode: Mode): Required<Sizes> {
    const d = this.defaults(mode);
    const s = this.sizes[mode];
    return { split: s.split ?? d.split, height: s.height ?? d.height };
  }

  /** Writes the sizes into the grid's custom properties. */
  private apply(): void {
    const style = this.grid.style;
    // Clear first so mode() reads the layout the stylesheet would give
    for (const prop of ['--model-col', '--layer-col', '--stage-h', '--model-h', '--layer-h']) {
      style.removeProperty(prop);
    }
    const mode = this.mode();
    const { split, height } = this.current(mode);
    if (mode === 'side') {
      style.setProperty('--model-col', `${split}fr`);
      style.setProperty('--layer-col', `${1 - split}fr`);
      if (this.sizes.side.height !== undefined) style.setProperty('--stage-h', `${height}px`);
    } else if (this.sizes.stacked.split !== undefined || this.sizes.stacked.height !== undefined) {
      style.setProperty('--model-h', `${Math.round(height * split)}px`);
      style.setProperty('--layer-h', `${Math.round(height * (1 - split))}px`);
    }
    this.divider.setAttribute('aria-orientation', mode === 'side' ? 'vertical' : 'horizontal');
    this.divider.setAttribute('aria-valuenow', String(Math.round(split * 100)));
    this.divider.setAttribute('aria-valuemin', String(SPLIT_MIN * 100));
    this.divider.setAttribute('aria-valuemax', String(SPLIT_MAX * 100));
    this.bottom.setAttribute('aria-valuenow', String(Math.round(height)));
    this.place();
  }

  /** Puts the handles in the gutters next to the frames. */
  private place(): void {
    const g = this.grid.getBoundingClientRect();
    const a = this.model.getBoundingClientRect();
    const b = this.layer.getBoundingClientRect();
    const side = Math.abs(a.top - b.top) < 4;
    this.grid.classList.toggle('stage-side', side);

    const set = (el: HTMLElement, left: number, top: number, width: number, height: number) => {
      el.style.left = `${left - g.left}px`;
      el.style.top = `${top - g.top}px`;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
    };

    if (side) {
      const gap = b.left - a.right;
      set(this.divider, a.right, a.top, gap, a.height);
      this.divider.classList.add('vertical');
      this.divider.classList.remove('horizontal');
      set(this.bottom, a.left, a.bottom, b.right - a.left, 24);
    } else {
      const gap = b.top - a.bottom;
      set(this.divider, a.left, a.bottom, a.width, gap);
      this.divider.classList.add('horizontal');
      this.divider.classList.remove('vertical');
      set(this.bottom, b.left, b.bottom, b.width, 24);
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.sizes));
    } catch {
      // Not remembered, but still applied for this visit
    }
  }

  private setSplit(split: number): void {
    this.sizes[this.mode()].split = clamp(split, SPLIT_MIN, SPLIT_MAX);
    this.apply();
    this.save();
  }

  private setHeight(height: number): void {
    const mode = this.mode();
    const max = mode === 'side' ? 2400 : 4000;
    const min = mode === 'side' ? HEIGHT_MIN : HEIGHT_MIN * 2;
    this.sizes[mode].height = clamp(height, min, max);
    // A stacked height applies through the split, so pin that too
    if (mode === 'stacked' && this.sizes.stacked.split === undefined) {
      this.sizes.stacked.split = this.current('stacked').split;
    }
    this.apply();
    this.save();
  }

  private reset(which: 'split' | 'height'): void {
    delete this.sizes[this.mode()][which];
    this.apply();
    this.save();
  }

  private bindDrag(handle: HTMLElement, onMove: (e: PointerEvent, start: DOMRect[]) => void): void {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('dragging');
      document.body.classList.add('stage-resizing');
      const start = [this.model.getBoundingClientRect(), this.layer.getBoundingClientRect()];
      const move = (ev: PointerEvent) => onMove(ev, start);
      const up = () => {
        handle.classList.remove('dragging');
        document.body.classList.remove('stage-resizing');
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        this.save();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }

  private dragDivider(e: PointerEvent, [a, b]: DOMRect[]): void {
    const mode = this.mode();
    if (mode === 'side') {
      const gap = b.left - a.right;
      const total = b.right - a.left - gap;
      this.sizes.side.split = clamp((e.clientX - a.left - gap / 2) / total, SPLIT_MIN, SPLIT_MAX);
    } else {
      const gap = b.top - a.bottom;
      const total = b.bottom - a.top - gap;
      this.sizes.stacked.split = clamp((e.clientY - a.top - gap / 2) / total, SPLIT_MIN, SPLIT_MAX);
      if (this.sizes.stacked.height === undefined) this.sizes.stacked.height = total;
    }
    this.apply();
  }

  private dragBottom(e: PointerEvent, [a, b]: DOMRect[]): void {
    const mode = this.mode();
    if (mode === 'side') {
      this.sizes.side.height = clamp(e.clientY - a.top, HEIGHT_MIN, 2400);
    } else {
      const gap = b.top - a.bottom;
      if (this.sizes.stacked.split === undefined) this.sizes.stacked.split = a.height / (a.height + b.height);
      this.sizes.stacked.height = clamp(e.clientY - a.top - gap, HEIGHT_MIN * 2, 4000);
    }
    this.apply();
  }

  private bindKeys(): void {
    const keys = (handle: HTMLElement, onStep: (dir: number, big: boolean) => void, onReset: () => void) => {
      handle.addEventListener('keydown', (e) => {
        const back = ['ArrowLeft', 'ArrowUp'].includes(e.key);
        const fwd = ['ArrowRight', 'ArrowDown'].includes(e.key);
        if (back || fwd) {
          e.preventDefault();
          e.stopPropagation();
          onStep(fwd ? 1 : -1, e.shiftKey);
        } else if (e.key === 'Home') {
          e.preventDefault();
          onReset();
        }
      });
    };
    keys(this.divider, (dir, big) => this.setSplit(this.current(this.mode()).split + dir * (big ? 0.1 : 0.02)), () => this.reset('split'));
    keys(this.bottom, (dir, big) => this.setHeight(this.current(this.mode()).height + dir * (big ? 120 : 24)), () => this.reset('height'));
  }
}
