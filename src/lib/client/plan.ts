import type { Commit, Plan } from "#lib/bank/plan.ts";
import { data, type DataStore } from "./store.svelte.ts";
import { planChange as toChange, type Change } from "./commands/util.ts";

export const planChange = (plan: Plan, store: DataStore = data): Change => toChange(plan, (id) => store.get(id)?.createdAt);

export const commitPlan = (store: DataStore = data): Commit => (plan) => store.commit(planChange(plan, store));
