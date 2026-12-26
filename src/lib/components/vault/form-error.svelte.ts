import { tick } from "svelte";

type Rule = [field: string, good: unknown, text: string];

const ADDRESS = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export const emailRule = (field: string, value: string): Rule => [field, ADDRESS.test(value.trim()), "Enter a valid email"];
export const nameRule = (field: string, value: string): Rule => [field, value.trim(), "Enter a name"];
export const passwordRule = (field: string, value: string): Rule => [field, value, "Enter a password"];
export const newPasswordRules = (field: string, value: string): Rule[] => [
  passwordRule(field, value),
  [field, value.length >= 8, "Password needs at least 8 characters"],
];

export class FormError {
  text = $state<string | null>(null);
  field = $state<string | null>(null);

  clear() {
    this.text = null;
    this.field = null;
  }

  async show(text: string, field: string | null = null) {
    this.text = text;
    this.field = field;
    await tick();
    const input = field ? document.getElementById(field) : null;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    input.focus();
    input.select();
  }

  check(...rules: Rule[]) {
    this.clear();
    const broken = rules.find(([, good]) => !good);
    if (broken) void this.show(broken[2], broken[0]);
    return !broken;
  }
}
