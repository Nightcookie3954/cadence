/** Colour helpers for device-calendar imports and readable event chips. */

const DARK_TEXT = '#1d2a26';
const LIGHT_TEXT = '#fffdf9';

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseHex(hex: string | null | undefined): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (!match) return null;
  const raw = match[1];
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

/**
 * Converts Android's signed/unsigned ARGB int (for example 0xFF2F6B5E or
 * -13604002) into Cadence's #RRGGBB format. Alpha is ignored.
 */
export function androidColorToHex(argb: number | null | undefined): string | null {
  if (typeof argb !== 'number' || !Number.isFinite(argb)) return null;
  const rgb = (argb >>> 0) & 0xffffff;
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

/** Returns #ffffff or #000000 for an RGB colour, or null for invalid input. */
export function rgbToHex(red: number, green: number, blue: number): string {
  const toHex = (value: number) => clampChannel(value).toString(16).padStart(2, '0');
  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: number, b: number): number {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks dark or light text for a background colour, whichever has the higher
 * WCAG contrast ratio. Keeps yellow/light imported calendar colours readable.
 */
export function contrastTextColor(background: string | null | undefined): string {
  const rgb = parseHex(background);
  if (!rgb) return LIGHT_TEXT;
  const bgLum = relativeLuminance(rgb);
  const darkLum = relativeLuminance(parseHex(DARK_TEXT)!);
  const lightLum = relativeLuminance(parseHex(LIGHT_TEXT)!);
  return contrastRatio(bgLum, darkLum) >= contrastRatio(bgLum, lightLum)
    ? DARK_TEXT
    : LIGHT_TEXT;
}
