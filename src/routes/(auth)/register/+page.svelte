<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { goto } from "$app/navigation";
  import { register, SignInError, unlockAfterSignIn } from "#lib/components/vault/session.ts";

  let busy = $state(false);
  let name = $state("");
  let email = $state("");
  let password = $state("");
  let confirm = $state("");
  let error = $state<string | null>(null);

  function problem() {
    if (!name.trim()) return "Enter your name.";
    if (name.trim().length > 80) return "Keep the name under 80 characters.";
    if (!email.trim()) return "Enter your email.";
    if (password.length < 8) return "Use at least 8 characters for the password.";
    if (password !== confirm) return "The passwords do not match.";
    return null;
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    error = problem();
    if (error) return;
    busy = true;
    try {
      const { userId, passwordKek } = await register(name.trim(), email.trim(), password);
      password = confirm = "";
      await unlockAfterSignIn(userId, email.trim(), passwordKek, false);
      await goto("/", { refreshAll: true });
    } catch (err) {
      error = err instanceof SignInError || (err instanceof Error && "status" in err) ? err.message : "Could not create the account. Try again.";
      busy = false;
    }
  }
</script>

<svelte:head><title>Create an account · Okane</title></svelte:head>

<Card.Root>
  <Card.Header>
    <Card.Title>Create an account</Card.Title>
    <Card.Description>Your password never leaves this browser.</Card.Description>
  </Card.Header>
  <form onsubmit={submit} novalidate>
    <Card.Content class="grid gap-4">
      <div class="grid gap-2">
        <Label for="name">Name</Label>
        <Input id="name" name="name" autocomplete="name" maxlength={80} required bind:value={name} />
      </div>
      <div class="grid gap-2">
        <Label for="email">Email</Label>
        <Input id="email" name="email" type="email" autocomplete="email" required bind:value={email} />
      </div>
      <div class="grid gap-2">
        <Label for="password">Password</Label>
        <Input id="password" type="password" autocomplete="new-password" required bind:value={password} />
        <p class="text-muted-foreground text-xs">At least 8 characters.</p>
      </div>
      <div class="grid gap-2">
        <Label for="confirm">Confirm password</Label>
        <Input id="confirm" type="password" autocomplete="new-password" required bind:value={confirm} />
      </div>
      {#if error}
        <p class="text-destructive text-sm" role="alert">{error}</p>
      {/if}
    </Card.Content>
    <Card.Footer class="mt-6 grid gap-4">
      <Button type="submit" class="w-full" disabled={busy}>
        {busy ? "Creating account…" : "Create account"}
      </Button>
      <a href="/login" class="text-muted-foreground hover:text-foreground text-center text-sm">
        Already have an account? Sign in
      </a>
    </Card.Footer>
  </form>
</Card.Root>
