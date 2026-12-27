import type { Condition, Outcome } from "#lib/rules/match.ts";
import type { Every } from "./regular.ts";

export type TxEdit = {
  date?: string | null;
  amount?: number | null;
  description?: string | null;
  category?: string | null;
  status?: string | null;
  note?: string | null;
  excluded?: boolean | null;
};

export type Onboarding = {
  welcomeSeenAt: string | null;
  checklistDismissedAt: string | null;
  accountsReviewedAt: string | null;
  encryptionDecidedAt: string | null;
  startedAt: string | null;
};

export type Bodies = {
  connection: { provider: string; label: string; lastSyncedAt: string | null };
  account: { title: string | null; type: string; currency: number; externalId: string; part?: string; lastSyncedAt?: string | null };
  transaction: {
    externalId: string; date: string; amount: number; currency: number;
    originalAmount: number | null; originalCurrency: number | null;
    description: string | null; mcc: number | null; category: string | null;
    status: string; commission: number | null; edit: TxEdit | null; importedAt?: string;
  };
  raw: { payload: unknown; fetchedAt: string };
  group: { name: string; kind: string; sort: number };
  category: { name: string; groupId: string | null; color: string | null; icon: string | null; sort: number };
  rule: {
    name: string; priority: number; enabled: boolean; conditions: Condition[] | null; match: string;
    setCategory: string | null; setDescription: string | null; setExcluded: boolean | null; createdAt: string;
  };
  dashboard: { name: string; range: unknown; currency: number | null; sort: number; isDefault: boolean };
  widget: { name: string; config: unknown; updatedAt: string };
  placement: { sort: number; w: number };
  asset: {
    name: string; boughtOn: string | null; price: number; currency: number;
    currentPrice: number | null; usedPrice: number | null; note: string | null;
    photoUrl: string | null; photoType: string | null; photoAt: string | null;
    soldOn: string | null; soldPrice: number | null; purchases: string[];
  };
  photo: Uint8Array | null;
  regular: { payee: string; amount: number | null; currency: number | null; every: Every | null; ignored: boolean };
  settings: {
    onboarding: Onboarding; country?: string | null; currency?: number; secondCurrency?: number | null;
    dateFormat?: string; numberFormat?: string; weekStart?: number;
  };
};

export type Kind = keyof Bodies;

export type Doc<B> = {
  id: string;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  v: number;
  body: B;
  createdAt: string;
  updatedAt: string;
};

export type Docs = { [K in Kind]?: Doc<Bodies[K]>[] };

export type Rate = { quote: number; day: string; rate: number };

export type Store = { docs: Docs; rates: Rate[]; today?: string; now?: number };

export type Computed = Outcome;
