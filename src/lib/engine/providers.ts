import { CASH, PROVIDERS } from "#lib/bank/banks.ts";
import { MANUAL_PROVIDER } from "./transactions.ts";

export { PROVIDERS };

export const PROVIDER_LABELS: Record<string, string> = {
  ...Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label])),
  [MANUAL_PROVIDER]: CASH,
};
