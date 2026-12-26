import airBank from "#lib/assets/banks/air-bank.svg";
import cash from "#lib/assets/banks/cash.svg";
import ceskaSporitelna from "#lib/assets/banks/ceska-sporitelna.png";
import monobank from "#lib/assets/banks/monobank.png";
import otp from "#lib/assets/banks/otp.png";
import privatbank from "#lib/assets/banks/privatbank.png";
import revolut from "#lib/assets/banks/revolut.svg";

export type BankLogo = { src: string; style: string };

const logo = (src: string, tile: string, inset: string): BankLogo => ({ src, style: `--tile: ${tile}; --inset: ${inset}` });

export const BANK_LOGOS: Record<string, BankLogo> = {
  manual: logo(cash, "linear-gradient(#3aa76d, #23804f)", "20%"),
  monobank: logo(monobank, "linear-gradient(#373b45, #18191d)", "0%"),
  privatbank: logo(privatbank, "#fff", "17%"),
  otp: logo(otp, "#fff", "14%"),
  revolut: logo(revolut, "#fff", "20%"),
  "ceska-sporitelna": logo(ceskaSporitelna, "#2870ed", "0%"),
  "air-bank": logo(airBank, "#9c3", "0%"),
};
