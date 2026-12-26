import { goto } from "$app/navigation";

const OPEN = ':is([role="dialog"], [role="menu"], [role="listbox"])[data-state="open"]';

export const back = { taken: false };

export function closeTop() {
  return !!document.querySelector(OPEN) && !document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
}

let seated = false;

export function takeSeat() {
  if (seated || !matchMedia("(pointer: coarse)").matches) return;
  seated = true;
  if (!window.navigation?.canGoBack) void goto(location.href, { reset: false });
}
