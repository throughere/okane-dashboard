<script lang="ts">
  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import { useSidebar } from "#lib/components/ui/sidebar/index.ts";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import LogOutIcon from "@lucide/svelte/icons/log-out";
  import SunIcon from "@lucide/svelte/icons/sun";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import CompassIcon from "@lucide/svelte/icons/compass";
  import { goto } from "$app/navigation";
  import { Action } from "#lib/client/action.svelte.ts";
  import { resetOnboarding } from "#lib/client/commands/index.ts";
  import { setMode, userPrefersMode } from "mode-watcher";
  import type { SessionUser } from "#lib/server/auth.ts";
  import { signOut } from "#lib/components/vault/session.ts";

  let { user }: { user: SessionUser } = $props();
  const sidebar = useSidebar();
  const tour = new Action();

  async function showTour() {
    if (await tour.run(resetOnboarding)) await goto("/welcome");
  }

  const THEMES = [
    { value: "light", label: "Light", icon: SunIcon },
    { value: "dark", label: "Dark", icon: MoonIcon },
    { value: "system", label: "System", icon: MonitorIcon },
  ] as const;

  const initials = $derived(
    user.name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join(""),
  );
</script>

{#snippet identity()}
  <Avatar.Root class="bg-muted size-8 rounded-lg">
    {#if user.image}
      <Avatar.Image src={user.image} alt="" />
    {/if}
    <Avatar.Fallback class="rounded-lg">{initials}</Avatar.Fallback>
  </Avatar.Root>
  <div class="grid flex-1 text-start text-sm leading-tight">
    <span class="truncate font-medium">{user.name}</span>
    <span class="truncate text-xs">{user.email}</span>
  </div>
{/snippet}

<Sidebar.Menu>
  <Sidebar.MenuItem>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Sidebar.MenuButton
            size="lg"
            class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            {...props}
          >
            {@render identity()}
            <ChevronsUpDownIcon class="ms-auto size-4" />
          </Sidebar.MenuButton>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        class="w-(--bits-dropdown-menu-anchor-width) min-w-56 rounded-lg"
        side={sidebar.isMobile ? "bottom" : "right"}
        align="end"
        sideOffset={4}
      >
        <DropdownMenu.Label class="p-0 font-normal">
          <div class="flex items-center gap-2 px-1 py-1.5 text-start text-sm">
            {@render identity()}
          </div>
        </DropdownMenu.Label>
        <DropdownMenu.Separator />
        <div class="grid gap-1.5 px-2 py-1.5">
          <span class="text-muted-foreground text-xs">Theme</span>
          <div class="bg-muted grid grid-cols-3 gap-0.5 rounded-md p-0.5" role="radiogroup" aria-label="Theme">
            {#each THEMES as t (t.value)}
              {@const on = userPrefersMode.current === t.value}
              <button
                type="button"
                role="radio"
                aria-checked={on}
                class="flex h-7 items-center justify-center gap-1.5 rounded-[0.3125rem] text-xs font-medium transition-colors {on
                  ? 'bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)]'
                  : 'text-muted-foreground hover:text-foreground'}"
                onclick={() => setMode(t.value)}
              >
                <t.icon class="size-3.5" />{t.label}
              </button>
            {/each}
          </div>
        </div>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={showTour} disabled={tour.pending}>
          <CompassIcon />
          Show the tour again
        </DropdownMenu.Item>
        {#if tour.error}<p class="text-destructive px-2 py-1 text-xs">{tour.error}</p>{/if}
        <DropdownMenu.Separator />
        <form method="POST" action="/logout" onsubmit={signOut}>
          <DropdownMenu.Item closeOnSelect={false}>
            {#snippet child({ props })}
              <button type="submit" {...props} class="{props.class} w-full">
                <LogOutIcon />
                Sign out
              </button>
            {/snippet}
          </DropdownMenu.Item>
        </form>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </Sidebar.MenuItem>
</Sidebar.Menu>
