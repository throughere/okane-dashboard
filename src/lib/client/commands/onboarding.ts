import { isDateFormat } from "#lib/dates.ts";
import type { Onboarding } from "#lib/engine/model.ts";
import { hasImport, onboardingOf } from "#lib/engine/onboarding.ts";
import { change, fail, ledgerOf, none, now, patch, put, type Change, type Source } from "./util.ts";

function setOnboarding(s: Source, p: Partial<Onboarding>): Change {
  const l = ledgerOf(s);
  const cur = onboardingOf(l);
  const next = { ...cur, ...p };
  if (l.settings) {
    if (Object.keys(p).every((k) => cur[k as keyof Onboarding] === next[k as keyof Onboarding])) return none();
    return change([patch("settings", l.settings, { onboarding: next })]);
  }
  return change([put("settings", { onboarding: next })]);
}

export function ensureSettings(s: Source): Change {
  const l = ledgerOf(s);
  if (l.settings) return none();
  const at = now();
  const known = (l.docs.transaction?.length ?? 0) > 0;
  return change([
    put("settings", {
      onboarding: {
        welcomeSeenAt: known ? at : null,
        checklistDismissedAt: known ? at : null,
        accountsReviewedAt: null,
        encryptionDecidedAt: null,
        startedAt: at,
      },
    }),
  ]);
}

export function setDateFormat(s: Source, format: string): Change {
  const l = ledgerOf(s);
  if (!isDateFormat(format)) return fail("Choose one of the date formats");
  if (!l.settings) return change([put("settings", { onboarding: onboardingOf(l), dateFormat: format })], [], "Saved");
  return change([patch("settings", l.settings, { dateFormat: format })], [], "Saved");
}

export const markWelcomeSeen = (s: Source): Change => {
  const o = onboardingOf(ledgerOf(s));
  return o.welcomeSeenAt ? none() : setOnboarding(s, { welcomeSeenAt: now() });
};

export const dismissChecklist = (s: Source): Change => setOnboarding(s, { checklistDismissedAt: now() });

export const markAccountsReviewed = (s: Source): Change => {
  const l = ledgerOf(s);
  return onboardingOf(l).accountsReviewedAt || !hasImport(l) ? none() : setOnboarding(s, { accountsReviewedAt: now() });
};

export const keepStandard = (s: Source): Change => setOnboarding(s, { encryptionDecidedAt: now() });

export const resetOnboarding = (s: Source): Change =>
  setOnboarding(s, { welcomeSeenAt: null, checklistDismissedAt: null, accountsReviewedAt: null, encryptionDecidedAt: null });
