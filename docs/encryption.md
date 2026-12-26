# Encryption

Chosen in Settings → Encryption.

- **Standard**: the server can read your records.
- **Encrypted**: the browser seals every record before saving it, so the server can't.

## Keys

- **Password** → Argon2id → a login key, sent instead of the password, and a key that opens the vault secret.
- **Vault secret**: random, made in the browser. Gives the data key (AES-256-GCM) and the key that hashes bank ids (HMAC).
- **Recovery key**: opens a second copy of the vault secret. Works once.

The server only has the locked copies of the vault secret.

## Records

`0x01 ‖ nonce ‖ AES-256-GCM(padded body)`. The owner, id, kind, version and links are authenticated, so one record can't be swapped for another.

To change the shape of a body, bump its `v` and add an upgrade to `src/lib/docs/upgrade.ts`.

## What the server still sees

Email, sign-ins and devices, how many records of each kind there are, how they link, when they were saved and their rough size.

## Limits

- Without the password and the recovery key, the data is gone.
- A new password doesn't change the vault secret, so a leaked one stays valid.
- Backups made before encryption stay readable.
- The server sends the app's code, so a hacked server could send code that reads the key.
