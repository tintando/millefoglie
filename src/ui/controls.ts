/**
 * The drawn controls of the design language, built on top of native inputs so
 * every component that reads `.value` or listens for `input`/`change` keeps
 * working unchanged:
 *
 * - Ruler: a range input drawn as a 1.5px track with ticks, a triangle notch
 *   for the thumb and a rose hairline at the default value.
 * - Segmented line: 2-4 exclusive words joined by " · ", bound to a select or
 *   to a callback.
 * - Number fields that turn rose when they differ from their default.
 *
 * Code that sets a control's value from script (loading a project, selecting
 * a rod) calls syncControls() afterwards so the drawing follows.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const syncers: Array<() => void> = [];

/** Redraws every bound control from its input's current value. */
export function syncControls(): void {
  for (const sync of syncers) sync();
}

/** Writes "value unit" into a readout as mono value plus muted unit. */
export function setReadout(el: HTMLElement, value: string, unit = ''): void {
  el.innerHTML = '';
  const v = document.createElement('span');
  v.className = 'v';
  v.textContent = value;
  el.appendChild(v);
  if (unit) {
    const u = document.createElement('span');
    u.className = 'u';
    u.textContent = unit;
    el.appendChild(u);
  }
}

/** A round step that gives roughly `target` intervals over `span`. */
function niceStep(span: number, target: number): number {
  const raw = span / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const nice = n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10;
  return nice * pow;
}

export interface RulerOptions {
  /** Value marked with the rose hairline; omit for rulers without a default. */
  defaultValue?: number;
  /** Text for a major tick label. */
  tickLabel?: (value: number) => string;
  /** Element showing the value; clicking it resets to the default. */
  valueEl?: HTMLElement;
  /** About how many major intervals to draw. */
  majors?: number;
  /**
   * Ticks fall where value + offset is round. The layer ruler uses 1, so its
   * 0-based index gets ticks at layer numbers 10, 20, 30.
   */
  offset?: number;
}

export class Ruler {
  readonly input: HTMLInputElement;
  private svg: SVGSVGElement;
  private options: RulerOptions;
  private lastRange = '';

  constructor(input: HTMLInputElement, options: RulerOptions = {}) {
    this.input = input;
    this.options = options;

    const body = document.createElement('div');
    body.className = 'ruler-body';
    input.parentElement!.insertBefore(body, input);

    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'ruler-drawing');
    this.svg.setAttribute('aria-hidden', 'true');
    body.appendChild(this.svg);
    body.appendChild(input);
    input.classList.add('ruler-input');

    input.addEventListener('input', () => this.updateState());
    input.addEventListener('change', () => this.updateState());
    input.addEventListener('dblclick', () => this.reset());

    if (options.valueEl) {
      options.valueEl.addEventListener('click', () => this.reset());
    }

    syncers.push(() => this.sync());
    this.sync();
  }

  setDefault(value: number | undefined): void {
    this.options.defaultValue = value;
    this.lastRange = '';
    this.sync();
  }

  /** Redraws ticks when min/max changed and refreshes the default state. */
  sync(): void {
    const key = `${this.input.min}|${this.input.max}|${this.input.disabled}|${this.options.defaultValue}`;
    if (key !== this.lastRange) {
      this.lastRange = key;
      this.drawTicks();
    }
    this.updateState();
  }

  private isDefault(): boolean {
    const d = this.options.defaultValue;
    if (d === undefined) return true;
    const step = parseFloat(this.input.step) || 1;
    return Math.abs(parseFloat(this.input.value) - d) < step / 2;
  }

  private updateState(): void {
    const changed = !this.isDefault();
    this.options.valueEl?.classList.toggle('changed', changed);
    if (this.options.valueEl && this.options.defaultValue !== undefined) {
      this.options.valueEl.title = changed ? 'Differs from the default: click to reset' : 'Default value';
    }
  }

  private reset(): void {
    const d = this.options.defaultValue;
    if (d === undefined || this.isDefault() || this.input.disabled) return;
    this.input.value = String(d);
    this.input.dispatchEvent(new Event('input', { bubbles: true }));
    this.input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  private drawTicks(): void {
    const min = parseFloat(this.input.min) || 0;
    const max = parseFloat(this.input.max) || 0;
    const svg = this.svg;
    svg.innerHTML = '';

    const line = (x1: string, y1: number, x2: string, y2: number, cls: string) => {
      const l = document.createElementNS(SVG_NS, 'line');
      l.setAttribute('x1', x1);
      l.setAttribute('x2', x2);
      l.setAttribute('y1', String(y1));
      l.setAttribute('y2', String(y2));
      l.setAttribute('class', cls);
      svg.appendChild(l);
    };

    // The track itself, a 1.5px ink rule the notch sits on
    const TRACK_Y = 21;
    line('0%', TRACK_Y, '100%', TRACK_Y, 'ruler-track');

    const span = max - min;
    if (span <= 0) return;

    const off = this.options.offset ?? 0;
    // Positions are in "display" units (value + offset)
    const pct = (u: number) => `${((u - off - min) / span) * 100}%`;
    const lo = min + off;
    const hi = max + off;
    const major = niceStep(span, this.options.majors ?? 5);
    const minor = major / (major / Math.pow(10, Math.floor(Math.log10(major))) === 2 ? 4 : 5);
    const eps = minor / 1000;

    const first = Math.ceil((lo - eps) / minor) * minor;
    for (let v = first; v <= hi + eps; v += minor) {
      const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
      line(pct(v), TRACK_Y + 1, pct(v), TRACK_Y + (isMajor ? 9 : 5), isMajor ? 'ruler-tick major' : 'ruler-tick');
    }

    const label = this.options.tickLabel ?? ((v: number) => String(+v.toFixed(3)));
    const firstMajor = Math.ceil((lo - eps) / major) * major;
    for (let v = firstMajor; v <= hi + eps; v += major) {
      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('x', pct(v));
      t.setAttribute('y', String(TRACK_Y + 26));
      const pos = (v - lo) / span;
      t.setAttribute('text-anchor', pos < 0.04 ? 'start' : pos > 0.96 ? 'end' : 'middle');
      t.setAttribute('class', 'ruler-label');
      t.textContent = label(v);
      svg.appendChild(t);
    }

    const d = this.options.defaultValue;
    if (d !== undefined && d >= min && d <= max) {
      line(pct(d + off), 2, pct(d + off), 10, 'ruler-default');
    }
  }
}

export interface SegmentOption {
  value: string;
  label: string;
  title?: string;
}

/**
 * Renders a segmented line into `container`. Returns a setter for the
 * selected value; `onPick` runs when the user picks a word.
 */
export function segmented(
  container: HTMLElement,
  options: SegmentOption[],
  onPick: (value: string) => void,
): (value: string) => void {
  container.classList.add('seg');
  container.setAttribute('role', 'group');
  const buttons = options.map((opt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-opt';
    b.dataset.value = opt.value;
    b.textContent = opt.label;
    if (opt.title) b.title = opt.title;
    b.addEventListener('click', () => onPick(opt.value));
    container.appendChild(b);
    return b;
  });

  return (value: string) => {
    for (const b of buttons) {
      const on = b.dataset.value === value;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
}

/** A segmented line that drives a (hidden) select, firing its change event. */
export function segmentedSelect(select: HTMLSelectElement, container: HTMLElement, labels?: Record<string, string>): void {
  const options = Array.from(select.options).map((o) => ({
    value: o.value,
    label: labels?.[o.value] ?? o.textContent ?? o.value,
    title: o.title || o.textContent || undefined,
  }));
  const set = segmented(container, options, (value) => {
    if (select.value === value) return;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const sync = () => set(select.value);
  select.addEventListener('change', sync);
  syncers.push(sync);
  sync();
}

/** Number fields with data-default turn rose when they hold another value. */
export function bindNumberDefaults(root: ParentNode = document): void {
  root.querySelectorAll<HTMLInputElement>('input[type="number"][data-default]').forEach((input) => {
    const sync = () => {
      const d = parseFloat(input.dataset.default!);
      const v = parseFloat(input.value);
      input.classList.toggle('changed', !isNaN(v) && Math.abs(v - d) > 1e-9);
    };
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    syncers.push(sync);
    sync();
  });
}
