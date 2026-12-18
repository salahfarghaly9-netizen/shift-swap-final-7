# Restoring a Systo backup

The app backs the database up by itself every day at **02:17 Cairo**. It writes
one gzipped JSON dump of every collection, **encrypts it**, and emails it to the
manager address as `systo-YYYY-MM-DD.json.gz.enc`. The copy then lives outside
Railway and survives the service or the database being deleted.

Two things are true of every backup taken after this change:

- **It carries no credentials.** Whole collections that exist only to hold
  sign-in tokens and one-time codes are left out (`googletokens`,
  `passwordresets`, `passwordresetthrottles`), along with the public ICD-10
  cache (`icd10codes`). Credential-shaped fields are removed from every
  document that is kept: password hashes, calendar and sign-in tokens, device
  push keys, API keys, secrets. The email lists exactly what was removed.
- **It cannot be read without the passphrase.** The file is sealed with
  AES-256-GCM under `BACKUP_PASSPHRASE`, a Railway variable on the app service.
  That passphrase is never in the email, the repository or the app's own files.

If `BACKUP_PASSPHRASE` is missing or shorter than 16 characters, the backup
**fails instead of sending** a readable copy. Check the run:

```
GET /api/ops/backup/status        (manager only)
```

`lastRun.ok` says whether the last run worked, `passphraseSet` says whether the
server can encrypt at all, and `scheduledFor` is the next 02:17 Cairo.

## What arrives in the mail

- Subject: `Systo backup YYYY-MM-DD (encrypted, NN KB)`
- Body: the collection counts, what was left out, the SHA-256 of the encrypted
  file, and the restore steps below.
- The payload: base64 between `-----BEGIN SYSTO BACKUP-----` and
  `-----END SYSTO BACKUP-----` (the mail relay cannot carry attachments).

## Restore it

1. Save the payload as `systo-YYYY-MM-DD.json.gz.enc` (strip the newlines).
2. On any machine with Node 18 or newer, with the `mongodb` package installed:

   ```
   BACKUP_PASSPHRASE='<the Railway variable>' \
     node restore-backup.js systo-YYYY-MM-DD.json.gz.enc "mongodb+srv://..."
   ```

3. **Restore into a scratch database first.** Take the connection string, change
   the database name at the end of it to something like
   `shiftswap_restore_check`, run the script, and read the counts it prints.
   Only then run it again with the real database name.

The script decrypts the file, un-gzips it, writes every collection it finds and
prints the document count per collection. Old unencrypted `.json` and `.json.gz`
backups still restore with the same command (no passphrase needed for those).

## Proving the copy from inside the app

The app can prove the copy it last emailed without anyone touching a mailbox:

```
POST /api/ops/backup/run        run the backup now, same code path as 02:17
POST /api/ops/backup/verify     decrypt the held copy, restore it into
                                <database>_restore_check, compare counts,
                                then drop the scratch database
```

Both are manager only. `verify` returns `written` and `readBack` per collection;
they must match the counts in `lastRun.counts`.
