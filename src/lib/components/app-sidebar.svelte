<script lang="ts">
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import ArrowLeftRightIcon from "@lucide/svelte/icons/arrow-left-right";
  import WalletIcon from "@lucide/svelte/icons/wallet";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import WandIcon from "@lucide/svelte/icons/wand-sparkles";
  import PlugIcon from "@lucide/svelte/icons/plug";
  import RegularIcon from "@lucide/svelte/icons/calendar-sync";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import TagsIcon from "@lucide/svelte/icons/tags";
  import RatesIcon from "@lucide/svelte/icons/coins";
  import ThingsIcon from "@lucide/svelte/icons/package";
  import LibraryIcon from "@lucide/svelte/icons/library-big";
  import NavUser from "./nav-user.svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import { chrome } from "#lib/components/app/page-chrome.svelte.ts";
  import Popup from "#lib/components/app/popup.svelte";
  import Field from "#lib/components/app/field.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { page } from "$app/state";
  import { afterNavigate, goto } from "$app/navigation";
  import { Action } from "#lib/client/action.svelte.ts";
  import { takeSeat } from "#lib/client/back.ts";
  import { createDashboard, newId } from "#lib/client/commands/index.ts";
  import XIcon from "@lucide/svelte/icons/x";
  import type { SessionUser } from "#lib/server/auth.ts";

  let { user, dashboards }: { user: SessionUser; dashboards: { id: string; name: string }[] } = $props();

  let creating = $state(false);
  const act = new Action();
  let fresh = "";
  function begin() {
    fresh = newId();
    creating = true;
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const name = new FormData(e.currentTarget as HTMLFormElement).get("name");
    const ch = await act.run((l) => createDashboard(l, { id: fresh, name }));
    if (!ch?.id) return;
    creating = false;
    await goto(`/d/${ch.id}`);
  }

  const sidebar = Sidebar.useSidebar();
  afterNavigate(({ from, to }) => from?.url.href !== to?.url.href && sidebar.setOpenMobile(false));
  $effect(() => {
    if (sidebar.openMobile) takeSeat();
  });

  const sections = [
    {
      label: "Money",
      items: [
        {
          title: "Transactions",
          url: "/transactions",
          icon: ArrowLeftRightIcon,
        },
        { title: "Regular payments", url: "/regular", icon: RegularIcon },
        { title: "Rules", url: "/rules", icon: WandIcon },
        { title: "Categories", url: "/categories", icon: TagsIcon },
        { title: "Exchange rates", url: "/rates", icon: RatesIcon },
        { title: "Things", url: "/things", icon: ThingsIcon },
      ],
    },
    {
      label: "Setup",
      items: [
        { title: "Accounts", url: "/accounts", icon: WalletIcon },
        { title: "Connections", url: "/connections", icon: PlugIcon },
        { title: "Settings", url: "/settings", icon: SettingsIcon },
      ],
    },
  ];

  function initials(name: string) {
    const [first = "?", second] = name.trim().split(/\s+/);
    return second ? [...first][0] + (/^\d{1,2}/.exec(second)?.[0] ?? [...second][0]) : [...first].slice(0, 2).join("");
  }
  const path = $derived(page.url.pathname.startsWith("/r/") ? (chrome.current.parent?.href.split("#")[0] ?? "") : page.url.pathname);
  const activeBoard = $derived(path.startsWith("/d/") ? path.split("/")[2] : null);
</script>

<Sidebar.Root collapsible="icon">
  <Sidebar.Header class="h-14 flex-row items-center border-b px-3 py-0 group-data-[collapsible=icon]:px-2">
    <a href="/" class="-mx-1 flex h-9 min-w-0 items-center gap-2.5 rounded-md px-1">
      <span class="bg-brand text-brand-foreground grid size-7 shrink-0 place-items-center rounded-md text-sm font-semibold"> 金 </span>
      <span class="truncate text-[1.0625rem] font-semibold tracking-[-0.01em] group-data-[collapsible=icon]:hidden"> Okane </span>
    </a>
    {#if sidebar.isMobile}
      <button
        type="button"
        class="text-muted-foreground hover:bg-sidebar-accent hover:text-foreground -mr-2 ml-auto grid size-9 place-items-center rounded-md"
        aria-label="Close menu"
        onclick={() => sidebar.setOpenMobile(false)}
      >
        <XIcon class="size-4" />
      </button>
    {/if}
  </Sidebar.Header>

  <Sidebar.Content class="gap-0 pt-2">
    <Sidebar.Group>
      <Sidebar.GroupLabel>Dashboards</Sidebar.GroupLabel>
      <Sidebar.GroupAction title="New dashboard" onclick={begin}>
        <PlusIcon /><span class="sr-only">New dashboard</span>
      </Sidebar.GroupAction>
      <Sidebar.Menu>
        {#each dashboards as d (d.id)}
          <Sidebar.MenuItem>
            <Sidebar.MenuButton isActive={activeBoard === d.id} tooltipContent={d.name}>
              {#snippet child({ props })}
                <a href="/d/{d.id}" title={sidebar.state === "expanded" && d.name.length > 22 ? d.name : undefined} {...props}>
                  <LayoutIcon class="group-data-[collapsible=icon]:hidden" />
                  <span class="hidden w-4 shrink-0 justify-center text-[0.8125rem] font-medium group-data-[collapsible=icon]:flex" aria-hidden="true">{initials(d.name)}</span>
                  <span>{d.name}</span>
                </a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        {/each}
        <Sidebar.MenuItem class="hidden group-data-[collapsible=icon]:block">
          <Sidebar.MenuButton tooltipContent="New dashboard" aria-label="New dashboard" onclick={begin}><PlusIcon /></Sidebar.MenuButton>
        </Sidebar.MenuItem>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton isActive={path.startsWith("/widgets")} tooltipContent="Widgets">
            {#snippet child({ props })}
              <a href="/widgets" {...props}>
                <LibraryIcon />
                <span>Widgets</span>
              </a>
            {/snippet}
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Group>

    {#each sections as s (s.label)}
      <Sidebar.Group>
        <Sidebar.GroupLabel>{s.label}</Sidebar.GroupLabel>
        <Sidebar.Menu>
          {#each s.items as item (item.url)}
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={path.startsWith(item.url)} tooltipContent={item.title}>
                {#snippet child({ props })}
                  <a href={item.url} {...props}>
                    <item.icon />
                    <span>{item.title}</span>
                  </a>
                {/snippet}
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          {/each}
        </Sidebar.Menu>
      </Sidebar.Group>
    {/each}
  </Sidebar.Content>

  <Sidebar.Footer class="border-t">
    <NavUser {user} />
  </Sidebar.Footer>
  <Sidebar.Rail />
</Sidebar.Root>

<Popup bind:open={creating} title="New dashboard" error={act.error} busy={act.pending} onsubmit={create} onclosed={() => act.reset()}>
  <Field label="Name" for="new-dashboard">
    <Input id="new-dashboard" name="name" maxlength={80} autofocus oninput={() => act.reset()} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (creating = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Add</Button>
  {/snippet}
</Popup>
