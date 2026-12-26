# Encryption

Settings → Encryption. When it's off, the server can read your data. When it's on, the browser or the terminal encrypts every record before saving it, so the server can't.

## Keys

- **Password**: Argon2id turns it into a login key, sent instead of the password, and a key that opens the vault secret.
- **Vault secret**: random, made in the browser. Gives the data key (AES-256-GCM) and the key that hashes bank ids (HMAC).
- **Recovery key**: opens a second copy of the vault secret. Works until you make a new one.

The server only has the two locked copies of the vault secret.

## Records

`0x01 ‖ nonce ‖ AES-256-GCM(padded body)`. The owner, id, kind, version and links are authenticated, so one record can't be swapped for another.

To change the shape of a body, add an upgrade to `src/lib/docs/upgrade.ts`. The version goes up by itself.

## What the server still sees

Email, sign-ins and devices, how many records of each kind there are, how they link, when they were saved and their rough size.

## Limits

- Without the password and the recovery key, the data is gone.
- A new password doesn't change the vault secret, so a leaked one still works.
- The terminal keeps the vault secret in `~/.config/okane/config.json` while it's signed in through the browser.
- Backups made before encryption stay readable.
- The server sends the app's code, so a hacked server could send code that reads the key.
