<script lang="ts">
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import AppSidebar from "#lib/components/app-sidebar.svelte";
  import FigureStrip from "#lib/components/app/figure-strip.svelte";
  import HelpButton from "#lib/components/app/help-button.svelte";
  import { chrome } from "#lib/components/app/page-chrome.svelte.ts";
  import Gate from "#lib/components/vault/gate.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, untrack } from "svelte";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Unauthorized } from "#lib/client/api.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { ensureCashConnection, ensureDefaultDashboard, ensureSettings, markAccountsReviewed, merge } from "#lib/client/commands/index.ts";
  import { needsWelcome, pages } from "#lib/engine/index.ts";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();

  const userId = $derived(data.user.id);
  let failure = $state.raw<unknown>(null);
  let prepared = $state(false);
  let accepting = $state(false);
  let acceptError = $state<string | null>(null);
  let welcomed = false;

  async function out(e: unknown) {
    if (e instanceof Unauthorized) {
      await goto("/login");
      return true;
    }
    return false;
  }

  async function prepare() {
    if (db.status !== "ready" || keys.locked || keys.downgrade) return;
    const ch = merge(ensureDefaultDashboard(db.ledger), ensureCashConnection(db.ledger), ensureSettings(db.ledger));
    if (ch.puts.length) await db.commit(ch);
    if (!welcomed && needsWelcome(db.ledger) && page.route.id !== "/(app)/welcome") await goto("/welcome", { replace: true });
    welcomed = true;
    prepared = true;
  }

  async function start() {
    failure = null;
    prepared = false;
    try {
      await keys.init(userId, data.user.email);
      await db.load();
      await prepare();
    } catch (e) {
      if (!(await out(e))) failure = e;
    }
  }

  async function afterUnlock() {
    await db.load();
    await prepare();
  }

  async function acceptStandard() {
    accepting = true;
    acceptError = null;
    try {
      keys.acceptStandard();
      if (db.broken.length) await db.load();
      await prepare();
    } catch (e) {
      if (!(await out(e))) acceptError = errorMessage(e);
    } finally {
      accepting = false;
    }
  }

  $effect(() => {
    void userId;
    untrack(start);
  });

  onMount(() => {
    const onReject = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof Unauthorized)) return;
      e.preventDefault();
      goto("/login");
    };
    window.addEventListener("unhandledrejection", onReject);
    return () => window.removeEventListener("unhandledrejection", onReject);
  });

  const gate = $derived.by((): "loading" | "locked" | "error" | null => {
    if (db.status === "locked" || ((db.status === "ready" || prepared) && keys.locked)) return "locked";
    if (prepared) return null;
    if (failure || db.status === "error") return "error";
    if (db.status !== "ready") return "loading";
    return keys.downgrade ? null : "loading";
  });

  const shell = $derived(gate ? null : pages.layout(db.ledger, { user: data.user }));

  // svelte-ignore state_referenced_locally
  let sidebarOpen = $state(data.sidebarOpen ?? true);
  onMount(() => {
    if (data.sidebarOpen === null && window.innerWidth < 1280) sidebarOpen = false;
  });

  beforeNavigate(({ from, to }) => {
    if (from?.route.id !== to?.route.id) chrome.reset();
  });

  $effect(() => {
    if (prepared && page.route.id === "/(app)/accounts" && !keys.locked && !keys.downgrade)
      untrack(() => db.run(markAccountsReviewed).catch(() => undefined));
  });

  const c = $derived(chrome.current);

  const BLEED = new Set(["/(app)/r/[id]"]);
  const bleed = $derived(BLEED.has(page.route.id ?? ""));
</script>

{#if gate || !shell}
  <Gate
    view={gate ?? "loading"}
    email={data.user.email}
    progress={db.progress}
    error={failure ?? db.error}
    retry={start}
    unlocked={afterUnlock}
  />
{:else}
  <Sidebar.Provider bind:open={sidebarOpen}>
    <AppSidebar user={data.user} dashboards={shell.dashboards} />
    <Sidebar.Inset class="min-w-0">
      {#if keys.downgrade}
        <div class="border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:px-6" role="alert">
          <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
            <ShieldAlertIcon class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div class="grid min-w-0 flex-1 gap-1 text-sm">
              <p class="font-medium">The server says encryption is off for your account</p>
              {#if keys.seenOnly}
                <p class="text-muted-foreground">
                  This browser has seen encrypted data before, so nothing is shown or saved for {data.user.email} yet. Continue only if this
                  account never had encryption on, or you turned it off yourself. Otherwise sign out and check it from a device you trust.
                </p>
              {:else}
                <p class="text-muted-foreground">
                  This browser last saw your data encrypted, so nothing is shown or saved yet. If you didn't turn encryption off, sign out and
                  check your account from a device you trust.
                </p>
              {/if}
              {#if acceptError}<p class="text-destructive">
                  {acceptError}
                </p>{/if}
            </div>
            <Button size="sm" variant="outline" disabled={accepting} onclick={acceptStandard}>
              {keys.seenOnly ? "Encryption is meant to be off" : "I turned encryption off myself"}
            </Button>
          </div>
        </div>
      {/if}
      <header class="bg-background sticky top-0 z-30 border-b">
        <div class="flex h-14 items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Sidebar.Trigger class="text-muted-foreground -ml-2 size-8 shrink-0" />

          <div class="flex min-w-0 items-center gap-1.5">
            {#if c.parent}
              <a href={c.parent.href} class="text-muted-foreground hover:text-foreground truncate text-[1.0625rem] max-sm:hidden">
                {c.parent.label}
              </a>
              <span class="text-muted-foreground/50 max-sm:hidden">/</span>
            {/if}
            <h1 class="truncate text-[1.0625rem] font-semibold tracking-[-0.01em]">
              {c.title}
            </h1>
            {#if c.help}<HelpButton help={c.help} />{/if}
          </div>

          <div
            class="min-w-0 flex-1 scrollbar-none items-center gap-2 overflow-x-auto {c.inlineControls
              ? 'flex justify-end'
              : c.wideControls ? 'hidden 2xl:flex' : 'hidden xl:flex'} [&_[data-slot=button]]:h-8 [&_[data-slot=button]]:text-[0.9375rem] [&_a.h-7]:h-8"
          >
            {#if c.controls}{@render c.controls()}{/if}
          </div>

          <div class="ml-auto flex shrink-0 items-center gap-2">
            {#if c.figures.length}<FigureStrip figures={c.figures} size="bar" />{/if}
            {#if c.actions}<div
                class="flex items-center gap-2 sm:pl-2 [&_[data-slot=button]]:h-8 [&_[data-slot=button]]:text-[0.9375rem] [&_a.h-7]:h-8"
              >
                {@render c.actions()}
              </div>{/if}
          </div>
        </div>

        {#if c.controls && !c.inlineControls}
          <div
            class="flex h-12 scrollbar-none items-center gap-2 overflow-x-auto border-t px-4 md:px-6 {c.wideControls ? '2xl:hidden' : 'xl:hidden'} [&_[data-slot=button]]:h-8 [&_[data-slot=button]]:text-[0.9375rem] [&_a.h-7]:h-8"
          >
            {@render c.controls()}
          </div>
        {/if}
      </header>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col {bleed ? '' : 'p-4 md:p-6'}">
        {@render children()}
      </div>
    </Sidebar.Inset>
  </Sidebar.Provider>
{/if}
