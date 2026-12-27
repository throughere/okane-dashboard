<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import Field from "#lib/components/app/field.svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { wantedPath } from "#lib/next-path.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { FormError, emailRule, passwordRule } from "#lib/components/vault/form-error.svelte.ts";
  import { logIn, unlockAfterSignIn } from "#lib/components/vault/session.ts";

  let busy = $state(false);
  let email = $state("");
  let password = $state("");
  let remember = $state(false);

  const error = new FormError();

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !error.check(emailRule("email", email), passwordRule("password", password))) return;
    busy = true;
    try {
      const { userId, email: address, passwordKek } = await logIn(email, password);
      await unlockAfterSignIn(userId, address, passwordKek, remember);
      password = "";
      await goto(wantedPath(page.url), { refreshAll: true });
    } catch (err) {
      busy = false;
      const text = errorMessage(err);
      await error.show(text, /^Wrong/.test(text) ? "password" : /email/.test(text) ? "email" : null);
    }
  }
</script>

<svelte:head><title>Sign in · Okane</title></svelte:head>

<Card.Root>
  <Card.Header>
    <Card.Title><h1>Sign in</h1></Card.Title>
    {#if page.state.signedOut}<Card.Description>You were signed out. Sign in and try again.</Card.Description>{/if}
  </Card.Header>
  <form method="POST" onsubmit={submit} oninput={() => error.clear()} novalidate>
    <Card.Content class="grid gap-4">
      <Field label="Email" for="email">
        <!-- svelte-ignore a11y_autofocus -->
        <Input id="email" name="email" type="email" autocomplete="email" required autofocus aria-invalid={error.field === "email"} bind:value={email} />
      </Field>
      <Field label="Password" for="password">
        <Input id="password" type="password" autocomplete="current-password" required aria-invalid={error.field === "password"} bind:value={password} />
      </Field>
      <Label class="flex items-center gap-2 text-sm font-normal">
        <Checkbox bind:checked={remember} />
        Remember this device
      </Label>
    </Card.Content>
    <Card.Footer class="mt-6 flex-col gap-3">
      <Button type="submit" class="w-full" disabled={busy}>Sign in</Button>
      {#if error.text}<p class="text-destructive w-full text-sm" role="alert">{error.text}</p>{/if}
    </Card.Footer>
  </form>
</Card.Root>
<div class="flex flex-wrap justify-between gap-x-2 px-4 text-sm whitespace-nowrap">
  <a href="/recover{page.url.search}{page.url.hash}" class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2">Forgot password?</a>
  <a href="/register{page.url.search}{page.url.hash}" class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2">Create account</a>
</div>
