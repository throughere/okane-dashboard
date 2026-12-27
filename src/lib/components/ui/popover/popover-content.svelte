<script lang="ts">
	import { Popover as PopoverPrimitive } from "bits-ui";
	import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";
	import PopoverPortal from "./popover-portal.svelte";
	import type { ComponentProps } from "svelte";

	let {
		ref = $bindable(null),
		class: className,
		sideOffset = 4,
		align = "center",
		portalProps,
		...restProps
	}: PopoverPrimitive.ContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof PopoverPortal>>;
	} = $props();

	$effect(() => {
		if (!ref || restProps["aria-label"]) return;
		const trigger = document.querySelector(`[aria-controls="${CSS.escape(ref.id)}"]`);
		if (trigger?.id) ref.setAttribute("aria-labelledby", trigger.id);
	});
</script>

<PopoverPortal {...portalProps}>
	<PopoverPrimitive.Content
		bind:ref
		data-slot="popover-content"
		{sideOffset}
		{align}
		preventScroll={matchMedia("(pointer: coarse)").matches}
		class={cn(
			"bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 ring-foreground/10 flex flex-col gap-2.5 rounded-lg p-2.5 text-sm shadow-md ring-1 dark:ring-white/16 dark:shadow-[0_12px_32px_oklch(0_0_0/0.5)] duration-100 z-50 w-72 origin-(--bits-popover-content-transform-origin) outline-hidden",
			className
		)}
		onOpenAutoFocus={(e) => {
			if (matchMedia("(pointer: coarse)").matches) e.preventDefault();
		}}
		{...restProps}
	/>
</PopoverPortal>
