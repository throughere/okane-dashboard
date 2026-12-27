export const PROVIDERS = [
  { id: "monobank", label: "Monobank", file: "CSV in English or Ukrainian" },
  { id: "privatbank", label: "Privatbank", file: "Excel in English or Ukrainian" },
  { id: "otp", label: "OTP bank", file: "Excel in Ukrainian" },
  { id: "ceska-sporitelna", label: "Česká spořitelna", file: "CSV in Czech" },
  { id: "air-bank", label: "Air Bank", file: "PDF in Czech" },
  { id: "revolut", label: "Revolut", file: "CSV in English" },
] as const;

export type Provider = (typeof PROVIDERS)[number]["id"];

export const CASH = "Cash";

export const statementFile = (provider: string) => PROVIDERS.find((p) => p.id === provider)?.file;

export function notStatement(provider: Provider) {
  const { label, file } = PROVIDERS.find((p) => p.id === provider)!;
  return new Error(`Not ${/^[AEIO]/.test(label) ? "an" : "a"} ${label} statement. Export it as ${file}.`);
}
