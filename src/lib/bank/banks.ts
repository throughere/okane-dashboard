export const PROVIDERS = [
  { id: "monobank", label: "Monobank" },
  { id: "privatbank", label: "Privatbank" },
  { id: "otp", label: "OTP bank" },
  { id: "ceska-sporitelna", label: "Česká spořitelna" },
  { id: "air-bank", label: "Air Bank" },
  { id: "revolut", label: "Revolut" },
] as const;

export type Provider = (typeof PROVIDERS)[number]["id"];

export const CASH = "Cash";

export function notStatement(provider: Provider, how: string) {
  const { label } = PROVIDERS.find((p) => p.id === provider)!;
  return new Error(`Not ${/^[AEIO]/.test(label) ? "an" : "a"} ${label} statement. Export it as ${how}.`);
}
