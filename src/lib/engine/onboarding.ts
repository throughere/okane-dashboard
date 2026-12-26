import type { Ledger } from "./ledger.ts";
import type { Onboarding } from "./model.ts";
import { MANUAL_PROVIDER } from "./transactions.ts";

export type StepId = "bank" | "accounts" | "rule" | "encryption" | "widget";

export type Step = { id: StepId; title: string; body: string; href: string; action: string; done: boolean };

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

export const needsWelcome = (l: Ledger) => !onboardingOf(l).welcomeSeenAt;

export function checklist(l: Ledger, encrypted: boolean, board?: string) {
  const o = onboardingOf(l);
  const since = Date.parse(o.startedAt);
  const steps: Step[] = [
    {
      id: "bank",
      title: "Add a bank or import a statement",
      body: "Upload a statement file from your bank's app.",
      href: "/connections",
      action: "Open Connections",
      done: l.txs.some((t) => t.provider !== MANUAL_PROVIDER),
    },
    {
      id: "accounts",
      title: "Review your accounts",
      body: "Check the cards, jars and deposits that came in, and rename them if you like.",
      href: "/accounts",
      action: "Open Accounts",
      done: !!o.accountsReviewedAt,
    },
    {
      id: "rule",
      title: "Create a rule",
      body: "Rules put transactions into categories for you, now and on every future import.",
      href: "/rules",
      action: "Open Rules",
      done: l.rules.length > 0,
    },
    {
      id: "encryption",
      title: "Decide on encryption",
      body: "Encrypted mode hides your data from the server. Standard is simpler if you might lose the password.",
      href: "/settings#s-encryption",
      action: "Open Settings",
      done: encrypted || !!o.encryptionDecidedAt,
    },
    {
      id: "widget",
      title: "Make the dashboard yours",
      body: "Add a widget or change one of the starters, e.g. spending by category for this month.",
      href: board ? `/r/new#on=${board}` : "/widgets",
      action: "Add a widget",
      done: l.widgets.some((w) => Date.parse(w.body.updatedAt) > since),
    },
  ];
  const done = steps.filter((s) => s.done).length;
  return { steps, done, total: steps.length, show: !o.checklistDismissedAt && done < steps.length };
}
