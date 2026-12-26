<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import DownloadIcon from "@lucide/svelte/icons/download";

  let { value, email }: { value: string; email: string } = $props();

  const halves = $derived.by(() => {
    const groups = value.split("-");
    const mid = Math.ceil(groups.length / 2);
    return [`${groups.slice(0, mid).join("-")}-`, groups.slice(mid).join("-")];
  });

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    await navigator.clipboard.writeText(value);
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1600);
  }

  function download() {
    const text = [
      "Okane recovery key",
      "",
      `Account: ${email}`,
      `Created: ${new Date().toISOString().slice(0, 10)}`,
      "",
      value,
      "",
      `If you forget your password, open ${location.origin}/recover and enter this key to set a new one.`,
      "Anyone with this key and your email can do the same, so keep it private.",
      "",
    ].join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "okane-recovery-key.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<div class="bg-muted/50 grid justify-items-center gap-3 rounded-xs border p-4">
  <code class="text-center font-mono text-[0.9375rem] leading-relaxed tracking-wide select-all sm:text-[1.0625rem]">
    {#each halves as half, i (i)}{#if i}<wbr />{/if}<span class="whitespace-nowrap">{half}</span>{/each}
  </code>
  <div class="flex flex-wrap justify-center gap-2">
    <Button variant="outline" size="sm" class="touch:h-9" onclick={copy}>
      {#if copied}<CheckIcon />Copied{:else}<CopyIcon />Copy{/if}
    </Button>
    <Button variant="outline" size="sm" class="touch:h-9" onclick={download}>
      <DownloadIcon />Download
    </Button>
  </div>
</div>
