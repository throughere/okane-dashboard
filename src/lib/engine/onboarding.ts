import type { Ledger } from "./ledger.ts";
import type { Onboarding } from "./model.ts";
import { MANUAL_PROVIDER } from "./transactions.ts";

export type StepId = "bank" | "accounts" | "rule" | "encryption" | "widget";

export type Step = { id: StepId; title: string; body?: string; href: string; done: boolean };

export function onboardingOf(l: Ledger): Onboarding & { startedAt: string } {
  const o: Partial<Onboarding> = l.settings?.body.onboarding ?? {};
  return {
    welcomeSeenAt: o.welcomeSeenAt ?? null,
    checklistDismissedAt: o.checklistDismissedAt ?? null,
    accountsReviewedAt: o.accountsReviewedAt ?? null,
    encryptionDecidedAt: o.encryptionDecidedAt ?? null,
    startedAt: o.startedAt ?? l.settings?.createdAt ?? new Date(l.now).toISOString(),
  };
}

export const hasImport = (l: Ledger) => l.txs.some((t) => t.provider !== MANUAL_PROVIDER);

export const needsWelcome = (l: Ledger) => !onboardingOf(l).welcomeSeenAt;

export const bankHref = (l: Ledger) => (l.connections.some((c) => c.body.provider !== MANUAL_PROVIDER) ? "/connections" : "/connections#new");

export function checklist(l: Ledger, encrypted: boolean, board?: string) {
  const o = onboardingOf(l);
  const since = Date.parse(o.startedAt);
  const imported = hasImport(l);
  const steps: Step[] = [
    { id: "bank", title: "Import a bank statement", href: bankHref(l), done: imported },
    { id: "accounts", title: "Check your accounts", href: "/accounts", done: imported && !!o.accountsReviewedAt },
    { id: "rule", title: "Add a rule", body: "Sorts transactions into categories for you.", href: "/rules", done: l.rules.length > 0 },
    {
      id: "encryption",
      title: "Choose encryption",
      body: "When it’s on, only you can read your data. Lose your password and your recovery key, and it’s gone.",
      href: "/settings#s-encryption",
      done: encrypted || !!o.encryptionDecidedAt,
    },
    {
      id: "widget",
      title: "Add a widget",
      href: board ? `/r/new#on=${board}` : "/widgets",
      done: l.widgets.some((w) => Date.parse(w.body.updatedAt) > since),
    },
  ];
  const done = steps.filter((s) => s.done).length;
  return { steps, done, total: steps.length, show: !o.checklistDismissedAt && done < steps.length };
}
