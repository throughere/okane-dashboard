<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import { Dialog as Primitive } from "bits-ui";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import XIcon from "@lucide/svelte/icons/x";
  import { takeSeat } from "#lib/client/back.ts";
  import { fieldOf } from "#lib/client/commands/util.ts";
  import { cn } from "#lib/utils.ts";

  let {
    open = $bindable(false),
    ref = $bindable(null),
    title,
    about,
    error,
    busy = false,
    size = "sm",
    flush = false,
    lead,
    heading,
    children,
    start,
    footer,
    onsubmit,
    onclosed,
    class: klass = "",
    bodyClass = "",
    ...rest
  }: Omit<ComponentProps<typeof Dialog.Content>, "children" | "title"> & {
    open?: boolean;
    title: string;
    about?: string;
    error?: string | null;
    busy?: boolean;
    size?: "sm" | "md" | "lg" | "xl" | "full";
    flush?: boolean;
    lead?: Snippet;
    heading?: Snippet;
    children?: Snippet;
    start?: Snippet;
    footer?: Snippet;
    onsubmit?: (e: SubmitEvent) => void;
    onclosed?: () => void;
    class?: string;
    bodyClass?: string;
  } = $props();

  let head = $state(56);

  $effect(() => {
    if (open) takeSeat();
  });

  const uid = $props.id();
  $effect(() => {
    const field = error && fieldOf(error);
    const el = field && ref?.querySelector<HTMLElement>(`[name="${field}"], [id$="-${field}"]`);
    if (!el) return;
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", `${uid}-error`);
    el.focus();
    return () => {
      el.removeAttribute("aria-invalid");
      el.removeAttribute("aria-describedby");
    };
  });

  function refocus() {
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (at === document.body || at?.closest('[role="dialog"][data-state="closed"]')) document.getElementById("main")?.focus({ preventScroll: true });
    });
  }

  function keepKeyboardShut(e: Event) {
    if (!matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    ref?.focus();
  }

  function settled(isOpen: boolean) {
    if (isOpen) return;
    refocus();
    if (onclosed) queueMicrotask(onclosed);
  }

  const WIDTH = {
    sm: "sm:max-w-md",
    md: "sm:max-w-xl",
    lg: "sm:max-w-[min(48rem,calc(100%-var(--sides)))]",
    xl: "sm:max-w-[min(76rem,calc(100%-var(--sides)))]",
    full: "h-[calc(100dvh-2rem)] sm:max-w-[min(110rem,calc(100%-var(--sides)))]",
  };
</script>

{#snippet inside()}
  {#if children}
    <div class={cn("min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain", !flush && "grid grid-cols-[minmax(0,1fr)] content-start gap-4 px-5 py-5", bodyClass)}>
      {@render children()}
    </div>
  {/if}
  {#if footer || start || error}
    <div data-popup-footer class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t px-5 py-3 max-[22rem]:px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {#if start}<div class="-ml-2.5 flex flex-wrap items-center gap-2 {error ? 'max-sm:hidden' : ''}">{@render start()}</div>{/if}
      {#if error}<p id="{uid}-error" class="text-destructive min-w-0 flex-1 text-sm leading-snug max-sm:flex-auto" role="alert">{error}</p>{/if}
      {#if footer}<div class="ml-auto flex flex-wrap items-center justify-end gap-2 max-[22rem]:gap-1">{@render footer()}</div>{/if}
    </div>
  {/if}
{/snippet}

<Dialog.Root bind:open={() => open, (v) => (open = v || busy)} onOpenChangeComplete={settled}>
  <Dialog.Content bind:ref showCloseButton={false} onOpenAutoFocus={keepKeyboardShut} onCloseAutoFocus={refocus} class={cn("flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0", WIDTH[size], klass)} {...rest}>
    <header bind:offsetHeight={head} class="flex min-h-14 shrink-0 items-center gap-3 border-b py-2.5 pr-14 pl-5 max-sm:pr-12">
      {@render lead?.()}
      <div class="grid min-w-0 flex-1 gap-0.5">
        {#if heading}{@render heading()}{:else}<Dialog.Title class="leading-snug max-sm:line-clamp-2 sm:truncate">{title}</Dialog.Title>{/if}
        {#if about}<Dialog.Description class="truncate text-xs">{about}</Dialog.Description>{/if}
      </div>
    </header>
    {#if onsubmit}
      <form class="flex min-h-0 flex-1 flex-col" {onsubmit}>{@render inside()}</form>
    {:else}
      {@render inside()}
    {/if}
    <Primitive.Close data-slot="dialog-close">
      {#snippet child({ props })}
        <Button variant="ghost" size="icon" class="text-muted-foreground absolute right-3 -translate-y-1/2 max-sm:right-2 max-sm:size-9" style="top: {head / 2}px" aria-label="Close" {...props}>
          <XIcon />
        </Button>
      {/snippet}
    </Primitive.Close>
  </Dialog.Content>
</Dialog.Root>
