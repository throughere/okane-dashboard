<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { wantedPath } from "#lib/next-path.ts";
  import Field from "#lib/components/app/field.svelte";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { FormError, emailRule, nameRule, newPasswordRules } from "#lib/components/vault/form-error.svelte.ts";
  import { register, unlockAfterSignIn } from "#lib/components/vault/session.ts";

  let busy = $state(false);
  let name = $state("");
  let email = $state("");
  let password = $state("");
  let confirm = $state("");

  const error = new FormError();

  const complete = () =>
    error.check(
      nameRule("name", name),
      emailRule("email", email),
      ...newPasswordRules("password", password),
      ["confirm", password === confirm, "The passwords don’t match"],
    );

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !complete()) return;
    busy = true;
    try {
      const { userId, passwordKek } = await register(name.trim(), email.trim(), password);
      password = confirm = "";
      await unlockAfterSignIn(userId, email.trim(), passwordKek, false);
      await goto(wantedPath(page.url), { refreshAll: true });
    } catch (err) {
      busy = false;
      const text = errorMessage(err);
      await error.show(text, /email/.test(text) ? "email" : null);
    }
  }
</script>

<svelte:head><title>Create account · Okane</title></svelte:head>

<Card.Root>
  <Card.Header>
    <Card.Title><h1>Create account</h1></Card.Title>
  </Card.Header>
  <form method="POST" onsubmit={submit} oninput={() => error.clear()} novalidate>
    <Card.Content class="grid gap-4">
      <Field label="Name" for="name">
        <!-- svelte-ignore a11y_autofocus -->
        <Input id="name" name="name" autocomplete="name" maxlength={80} required autofocus aria-invalid={error.field === "name"} bind:value={name} />
      </Field>
      <Field label="Email" for="email">
        <Input id="email" name="email" type="email" autocomplete="email" required aria-invalid={error.field === "email"} bind:value={email} />
      </Field>
      <Field label="Password" for="password" hint="At least 8 characters">
        <Input id="password" type="password" autocomplete="new-password" required aria-invalid={error.field === "password"} bind:value={password} />
      </Field>
      <Field label="Repeat password" for="confirm">
        <Input id="confirm" type="password" autocomplete="new-password" required aria-invalid={error.field === "confirm"} bind:value={confirm} />
      </Field>
    </Card.Content>
    <Card.Footer class="mt-6 flex-col gap-3">
      <Button type="submit" class="w-full" disabled={busy}>Create account</Button>
      {#if error.text}<p class="text-destructive w-full text-sm" role="alert">{error.text}</p>{/if}
    </Card.Footer>
  </form>
</Card.Root>
<div class="flex px-4 text-sm">
  <a href="/login{page.url.search}{page.url.hash}" class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2">Sign in</a>
</div>
