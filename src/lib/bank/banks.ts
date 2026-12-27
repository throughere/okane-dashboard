export const PROVIDERS = [
  { id: "air-bank", label: "Air Bank", file: "PDF in Czech", country: "CZ" },
  { id: "ceska-sporitelna", label: "Česká spořitelna", file: "CSV in Czech", country: "CZ" },
  { id: "monobank", label: "Monobank", file: "CSV in English or Ukrainian", country: "UA" },
  { id: "otp", label: "OTP bank", file: "Excel in Ukrainian", country: "UA" },
  { id: "privatbank", label: "Privatbank", file: "Excel in English or Ukrainian", country: "UA" },
  { id: "revolut", label: "Revolut", file: "CSV in English", country: null },
] as const;

export type Provider = (typeof PROVIDERS)[number]["id"];

export const CASH = "Cash";

export function banksFor(country: string | null) {
  const place = (p: (typeof PROVIDERS)[number]) => (!country || p.country === country ? 0 : p.country ? 2 : 1);
  return PROVIDERS.toSorted((a, b) => place(a) - place(b));
}

export const statementFile = (provider: string) => PROVIDERS.find((p) => p.id === provider)?.file;

export function notStatement(provider: Provider) {
  const { label, file } = PROVIDERS.find((p) => p.id === provider)!;
  return new Error(`Not ${/^[AEIO]/.test(label) ? "an" : "a"} ${label} statement. Export it as ${file}.`);
}
