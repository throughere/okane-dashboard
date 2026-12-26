<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { goto } from "$app/navigation";
  import { logIn, SignInError, unlockAfterSignIn } from "#lib/components/vault/session.ts";

  let stage = $state<"idle" | "unlocking" | "signing">("idle");
  let email = $state("");
  let password = $state("");
  let remember = $state(false);
  let error = $state<string | null>(null);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (stage !== "idle") return;
    error = null;
    stage = "unlocking";
    try {
      const { userId, email: address, passwordKek } = await logIn(email, password, (s) => (stage = s));
      await unlockAfterSignIn(userId, address, passwordKek, remember);
      password = "";
      await goto("/", { refreshAll: true });
    } catch (err) {
      password = "";
      error = err instanceof SignInError || (err instanceof Error && "status" in err) ? err.message : "Could not sign in. Try again.";
      stage = "idle";
    }
  }
</script>

<svelte:head><title>Sign in · Okane</title></svelte:head>

<Card.Root>
  <Card.Header>
    <Card.Title>Welcome back</Card.Title>
    <Card.Description>Sign in to your dashboard.</Card.Description>
  </Card.Header>
  <form onsubmit={submit}>
    <Card.Content class="grid gap-4">
      <div class="grid gap-2">
        <Label for="email">Email</Label>
        <Input id="email" name="email" type="email" autocomplete="email" required bind:value={email} />
      </div>
      <div class="grid gap-2">
        <Label for="password">Password</Label>
        <Input id="password" type="password" autocomplete="current-password" required bind:value={password} />
      </div>
      <Label class="flex items-center gap-2 text-sm font-normal">
        <Checkbox bind:checked={remember} />
        Remember this device
      </Label>
      {#if error}
        <p class="text-destructive text-sm" role="alert">{error}</p>
      {/if}
    </Card.Content>
    <Card.Footer class="mt-6 grid gap-4">
      <Button type="submit" class="w-full" disabled={stage !== "idle"}>
        {stage === "unlocking" ? "Unlocking…" : stage === "signing" ? "Signing in…" : "Sign in"}
      </Button>
      <a href="/recover" class="text-muted-foreground hover:text-foreground text-center text-sm">
        Forgot password? Use your recovery key
      </a>
      <a href="/register" class="text-muted-foreground hover:text-foreground text-center text-sm">
        New to Okane? Create an account
      </a>
    </Card.Footer>
  </form>
</Card.Root>
