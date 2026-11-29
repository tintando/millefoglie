/**
 * Reads the design tokens defined on :root in src/styles/app.css, so the
 * drawings (three.js scene, layer preview, sheet previews) use exactly the
 * colours the CSS uses and switch with the theme.
 *
 * Tokens are OKLCH strings. SVG takes them as they are; three.js needs an
 * sRGB number, which is obtained by painting the colour into a 1px canvas
 * and reading it back, so the browser does the gamut mapping.
 */

let probe: CanvasRenderingContext2D | null = null;

function probeContext(): CanvasRenderingContext2D {
  if (!probe) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    probe = canvas.getContext('2d', { willReadFrequently: true });
    if (!probe) throw new Error('2D canvas unavailable');
  }
  return probe;
}

/** The raw value of a custom property, such as "oklch(65% 0.184 0)". */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Any CSS colour as a 0xRRGGBB number in sRGB. */
export function cssColorToHex(css: string): number {
  const ctx = probeContext();
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return (r << 16) | (g << 8) | b;
}

/** A token as a three.js-ready 0xRRGGBB number. */
export function tokenHex(name: string): number {
  return cssColorToHex(token(name) || '#000');
}
