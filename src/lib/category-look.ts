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

export const categoryColor = (key: string | null | undefined) => (key && CATEGORY_COLORS[key]) || null;
