const STEP: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

export function radioKeys(e: KeyboardEvent & { currentTarget: HTMLElement }) {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]:not(:disabled)")];
  const at = all.indexOf(e.target as HTMLElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : e.key in STEP ? (at + STEP[e.key] + all.length) % all.length : -1;
  if (at < 0 || next < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  all[next].focus();
  all[next].click();
}
