export const CATEGORY_COLORS: Record<string, string> = {
  red: "oklch(0.64 0.19 25)",
  orange: "oklch(0.7 0.16 55)",
  amber: "oklch(0.77 0.15 85)",
  lime: "oklch(0.75 0.17 130)",
  green: "oklch(0.66 0.15 150)",
  teal: "oklch(0.68 0.11 185)",
  sky: "oklch(0.7 0.12 230)",
  blue: "oklch(0.6 0.17 260)",
  violet: "oklch(0.6 0.18 295)",
  pink: "oklch(0.68 0.18 350)",
  brown: "oklch(0.58 0.07 60)",
  slate: "oklch(0.62 0.03 260)",
};

const HEX = /^#[0-9a-f]{6}$/i;

export const categoryColor = (key: string | null | undefined) => (key && (Object.hasOwn(CATEGORY_COLORS, key) ? CATEGORY_COLORS[key] : HEX.test(key) ? key : null)) || null;

export type Hsl = { h: number; s: number; l: number };

export function toHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0, l: l * 100 };
}

export function toHex({ h, s, l }: Hsl): string {
  const part = (n: number) => {
    const k = (n + h / 30) % 12, light = l / 100;
    return Math.round((light - (s / 100) * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return `#${[0, 8, 4].map((n) => part(n).toString(16).padStart(2, "0")).join("")}`;
}

export function oneEmoji(text: string): string | null {
  const first = [...new Intl.Segmenter().segment(text.trim())][0]?.segment ?? "";
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(first) ? first : null;
}
