import { describe, expect, it } from 'vitest';
import { androidColorToHex, contrastTextColor } from './color';

describe('androidColorToHex', () => {
  it('converts opaque and signed ARGB ints to lowercase #rrggbb', () => {
    expect(androidColorToHex(0xff2f6b5e | 0)).toBe('#2f6b5e');
    expect(androidColorToHex(0xffff0000 | 0)).toBe('#ff0000');
    expect(androidColorToHex(-16776961)).toBe('#0000ff'); // 0xFF0000FF
    expect(androidColorToHex(0x123456)).toBe('#123456');
    expect(androidColorToHex(0x80abcdef | 0)).toBe('#abcdef'); // alpha ignored
  });

  it('returns null for missing or non-finite colours', () => {
    expect(androidColorToHex(null)).toBeNull();
    expect(androidColorToHex(undefined)).toBeNull();
    expect(androidColorToHex(Number.NaN)).toBeNull();
  });
});

describe('contrastTextColor', () => {
  it('uses dark text on light colours such as yellow', () => {
    expect(contrastTextColor('#ffff00')).toBe('#1d2a26');
    expect(contrastTextColor('#ffffff')).toBe('#1d2a26');
    expect(contrastTextColor('#f5e6a8')).toBe('#1d2a26');
  });

  it('uses light text on dark colours', () => {
    expect(contrastTextColor('#000000')).toBe('#fffdf9');
    expect(contrastTextColor('#1e3a34')).toBe('#fffdf9');
    expect(contrastTextColor('#bf4e29')).toBe('#fffdf9');
  });

  it('falls back to light text for invalid colours', () => {
    expect(contrastTextColor('not-a-colour')).toBe('#fffdf9');
    expect(contrastTextColor(null)).toBe('#fffdf9');
  });
});
