export const NUMBER_FORMATS = ["1,234.56", "1.234,56", "1 234,56", "1 234.56", "1’234.56"] as const;

export type NumberFormat = (typeof NUMBER_FORMATS)[number];

export const DEFAULT_NUMBER_FORMAT: NumberFormat = "1,234.56";

export const isNumberFormat = (v: unknown): v is NumberFormat => NUMBER_FORMATS.includes(v as NumberFormat);

let chosen: () => NumberFormat = () => DEFAULT_NUMBER_FORMAT;

export const useNumberFormat = (read: () => NumberFormat) => void (chosen = read);

export function localised(text: string): string {
  const format = chosen();
  if (format === DEFAULT_NUMBER_FORMAT) return text;
  const group = format[1].replace(" ", " "), point = format[5];
  return text.replace(/(?<=\d)[.,](?=\d)/g, (c) => (c === "," ? group : point));
}

export const formatNumber = (n: number, digits?: Intl.NumberFormatOptions) => localised(n.toLocaleString("en-GB", digits));

export const swapPoint = (text: string) =>
  chosen()[5] === "," ? text.replace(/[.,]/g, (c) => (c === "," ? "." : ",")) : text;
