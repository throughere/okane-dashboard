<script lang="ts">
  import { loginPath } from "#lib/next-path.ts";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AppSidebar from "#lib/components/app-sidebar.svelte";
  import Notices from "#lib/components/app/notices.svelte";
  import HelpButton from "#lib/components/app/help-button.svelte";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import { chrome } from "#lib/components/app/page-chrome.svelte.ts";
  import { back, closeTop } from "#lib/client/back.ts";
  import Gate from "#lib/components/vault/gate.svelte";
  import { afterNavigate, beforeNavigate, goto, onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, untrack } from "svelte";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Unauthorized } from "#lib/client/api.ts";
  import { ensureCashConnection, ensureDefaultDashboard, ensureSettings, markAccountsReviewed, merge } from "#lib/client/commands/index.ts";
  import { needsWelcome, pages } from "#lib/engine/index.ts";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();

  const userId = $derived(data.user.id);
  let failure = $state.raw<unknown>(null);
  let prepared = $state(false);
  let welcomed = false;

  async function out(e: unknown) {
    if (e instanceof Unauthorized) {
      await goto(loginPath(location));
      return true;
    }
    return false;
  }

  const fonts = () =>
    Promise.race([document.fonts.load('1em "Inter Variable"', "0₴Яč"), new Promise((done) => setTimeout(done, 2000))]).catch(() => undefined);

  function ignoreHeldEnter(e: KeyboardEvent) {
    if (e.key === "Enter" && e.repeat && e.target instanceof HTMLButtonElement) e.preventDefault();
  }

  async function openHome() {
    if (page.route.id !== "/(app)" && page.route.id !== "/(app)/d") return;
    try {
      pages.home(db.ledger);
    } catch (e) {
      if (!(e instanceof pages.Redirect)) throw e;
      await goto(e.location, { replace: true });
    }
  }

  async function prepare() {
    if (db.status !== "ready" || keys.locked || keys.downgrade) return;
    const ch = merge(ensureDefaultDashboard(db.ledger), ensureCashConnection(db.ledger), ensureSettings(db.ledger));
    if (ch.puts.length) await db.commit(ch);
    if (!welcomed && needsWelcome(db.ledger) && !["/(app)/welcome", "/(app)/cli"].includes(page.route.id ?? "")) await goto("/welcome", { replace: true });
    else await openHome();
    welcomed = true;
    await fonts();
    prepared = true;
  }

  async function start() {
    failure = null;
    prepared = false;
    void fonts();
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

  $effect(() => {
    void userId;
    untrack(start);
  });

  onMount(() => {
    const onReject = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof Unauthorized)) return;
      e.preventDefault();
      goto(loginPath(location));
    };
    window.addEventListener("unhandledrejection", onReject);
    return () => window.removeEventListener("unhandledrejection", onReject);
  });

  let seenAt = Date.now();
  function onVisible() {
    if (document.hidden) seenAt = Date.now();
    else if (prepared && Date.now() - seenAt > 30_000) db.freshen().catch(out);
  }

  const gate = $derived.by((): "loading" | "locked" | "error" | "off" | null => {
    if (db.status === "locked" || ((db.status === "ready" || prepared) && keys.locked)) return "locked";
    if (keys.downgrade && db.status === "ready") return "off";
    if (prepared) return null;
    if (failure || db.status === "error") return "error";
    return "loading";
  });

  const shell = $derived(gate ? null : pages.layout(db.ledger, { user: data.user }));

  // svelte-ignore state_referenced_locally
  let sidebarOpen = $state(data.sidebarOpen ?? true);
  onMount(() => {
    if (data.sidebarOpen === null && window.innerWidth < 1280) sidebarOpen = false;
  });

  const ASKS_SERVER = new Set(["/(app)/settings", "/(app)/cli"]);
  const visited = new Set<string>();

  beforeNavigate(({ type, from, to, willUnload, cancel }) => {
    back.taken = type === "popstate" && closeTop();
    if (back.taken) return cancel();
    const id = to?.route.id;
    if (id === from?.route.id) return;
    if (id && !willUnload && !navigator.onLine && (ASKS_SERVER.has(id) || !visited.has(id))) {
      notice.fail("No internet. Try again.");
      return cancel();
    }
  });

  afterNavigate(({ to }) => {
    if (to?.route.id) visited.add(to.route.id);
  });

  onNavigate(({ from, to }) => {
    if (from?.route.id !== to?.route.id) chrome.reset();
  });

  $effect(() => {
    if (prepared && page.route.id === "/(app)/accounts" && !keys.locked && !keys.downgrade)
      untrack(() => db.run(markAccountsReviewed).catch(() => undefined));
  });

  const c = $derived(chrome.current);
  let barWidth = $state(0);
  let actionsWidth = $state(0);
  let controlsWidth = $state(0);
  let headingWidth = $state(0);
  let room = $state<HTMLElement | null>(null);
  let controls = $state<HTMLElement | null>(null);
  let actionsTop = $state(0);
  let wrapped = $state(false);
  $effect(() => {
    void [barWidth, headingWidth, actionsWidth, controlsWidth];
    actionsTop = room?.offsetTop ?? 0;
    wrapped = !!controls && controls.offsetTop > actionsTop + 28;
  });

  const BLEED = new Set(["/(app)/r/[id]"]);
  const bleed = $derived(BLEED.has(page.route.id ?? ""));
</script>

<svelte:document onvisibilitychange={onVisible} />
<svelte:window onpageshow={(e) => e.persisted && location.reload()} onkeydown={ignoreHeldEnter} />
<Notices />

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
    <Button variant="outline" class="bg-popover dark:bg-popover not-focus:sr-only fixed transition-none top-2.5 left-2.5 z-50 h-9 px-3" onclick={() => document.getElementById("main")?.focus()}>Skip to content</Button>
    <AppSidebar user={data.user} dashboards={shell.dashboards} />
    <Sidebar.Inset class="min-w-0">
      <header class="bg-background sticky top-0 z-30 border-b low:static">
        {#snippet heading()}
          <Sidebar.Trigger class="text-muted-foreground -ml-2 size-8 shrink-0 pointer-coarse:size-9" />

          <div class="flex min-w-0 items-center gap-1.5">
            {#if c.parent}
              <a href={c.parent.href} class="text-muted-foreground hover:text-foreground truncate text-[1.0625rem] max-sm:hidden">
                {c.parent.label}
              </a>
              <span class="text-muted-foreground max-sm:hidden">/</span>
            {/if}
            {#if c.title}
              <h1 class="truncate text-[1.0625rem] font-semibold tracking-[-0.01em]">
                {c.title}
              </h1>
            {/if}
            {#if c.help}<HelpButton help={c.help} />{/if}
          </div>
        {/snippet}

        {#if c.controls}
          {#snippet buttons()}
            <div bind:offsetWidth={actionsWidth} style:top="{actionsTop}px" class="absolute right-4 flex h-14 items-center gap-2 md:right-6">{@render c.actions?.()}</div>
          {/snippet}
          <div bind:offsetWidth={barWidth} class="topbar relative flow-root px-4 md:px-6">
            <div bind:offsetWidth={headingWidth} style:max-width={wrapped ? `calc(100% - ${actionsWidth}px - 2rem)` : undefined} class="float-left mr-2 flex h-14 max-w-[min(100%,max(60%,13rem))] items-center gap-2 sm:mr-4 sm:gap-4">{@render heading()}</div>
            <div bind:this={room} class="float-right ml-2 h-14 sm:ml-4" style:width="{actionsWidth}px"></div>
            {#if wrapped}{@render buttons()}{/if}
            <div bind:this={controls} bind:offsetWidth={controlsWidth} class="flex-wrap items-center gap-2 align-top {c.fillControls ? 'mt-1 flex pb-2 max-sm:clear-both sm:inline-flex sm:min-h-12 sm:py-1' : wrapped ? 'inline-flex pb-2' : 'mt-1 inline-flex min-h-12 py-1'}">{@render c.controls()}</div>
            {#if !wrapped}{@render buttons()}{/if}
          </div>
        {:else}
          <div class="topbar flex h-14 items-center gap-2 px-4 sm:gap-4 md:px-6">
            {@render heading()}
            <div class="ml-auto flex shrink-0 items-center gap-2">{@render c.actions?.()}</div>
          </div>
        {/if}
        {#if db.saving}<div class="saving" role="progressbar" aria-label="Saving"></div>{/if}
      </header>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col outline-none {bleed ? '' : 'p-4 md:p-6'}" id="main" tabindex="-1">
        {@render children()}
      </div>
    </Sidebar.Inset>
  </Sidebar.Provider>
{/if}

<style>
  .saving {
    position: absolute;
    inset: auto 0 -1px;
    height: 2px;
    overflow: hidden;
    opacity: 0;
    animation: appear 150ms 500ms forwards;
  }
  .saving::after {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 30%;
    background: var(--primary);
    animation: slide 1.2s ease-in-out infinite;
  }
  @keyframes appear {
    to {
      opacity: 1;
    }
  }
  @keyframes slide {
    from {
      translate: -100%;
    }
    to {
      translate: 334%;
    }
  }
</style>
