#!/usr/bin/env node
/* Put a Systo backup back into a database.

   The daily backup arrives by email as an encrypted file (an attachment when
   the mail provider supports one, otherwise base64 inside the message body).
   It is a gzipped JSON dump sealed with AES-256-GCM under BACKUP_PASSPHRASE,
   which is held in the server's environment (Railway variable) and is not in
   the email. This script decrypts it, reads the JSON and writes every
   collection into the database named in the connection string you pass it.

   Use it like this:

     BACKUP_PASSPHRASE='...' node restore-backup.js systo-2026-12-18.json.gz.enc "mongodb+srv://..."

   Restore into a scratch database first: take the connection string, change the
   database name at the end of it to something like shiftswap_restore_check, run
   the script, look at what came back, and only then run it again against the
   live database.

   It also still reads an old unencrypted .json or .json.gz backup, so the copies
   taken before the encryption went in can be restored the same way.

   What it needs: Node 18 or newer and the mongodb package (npm install mongodb).
   It does not need the MongoDB command line tools. */
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');

const MAGIC = Buffer.from('SYSTOENC1', 'utf8');

function decrypt(buf) {
  const pass = process.env.BACKUP_PASSPHRASE;
  if (!pass) {
    console.error('This backup is encrypted. Set BACKUP_PASSPHRASE to the passphrase from the server environment.');
    process.exit(1);
  }
  const salt = buf.slice(MAGIC.length, MAGIC.length + 16);
  const iv = buf.slice(MAGIC.length + 16, MAGIC.length + 28);
  const tag = buf.slice(MAGIC.length + 28, MAGIC.length + 44);
  const ct = buf.slice(MAGIC.length + 44);
  const key = crypto.scryptSync(pass, salt, 32);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

function plainJson(buf) {
  let b = buf;
  if (b.slice(0, MAGIC.length).equals(MAGIC)) {
    console.log('the file is encrypted, decrypting');
    b = decrypt(b);
  }
  if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b);
  return b;
}

async function main() {
  const [file, uri] = process.argv.slice(2);
  if (!file || !uri) {
    console.error('usage: BACKUP_PASSPHRASE=... node restore-backup.js <backup file> <connection string>');
    process.exit(1);
  }
  const parsed = JSON.parse(plainJson(fs.readFileSync(file)).toString('utf8'));
  if (!parsed || !parsed.collections) {
    console.error('That file is not a Systo backup: no collections inside.');
    process.exit(1);
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20000 });
  await client.connect();
  const db = client.db();
  console.log('restoring the backup taken ' + parsed.takenAt + ' into database "' + db.databaseName + '"');
  if (parsed.excluded && parsed.excluded.length) {
    console.log('left out when the backup was taken: ' + parsed.excluded.join(', '));
  }
  if (parsed.redacted && Object.keys(parsed.redacted).length) {
    console.log('credential fields removed when the backup was taken: ' +
      Object.keys(parsed.redacted).map(k => k + ' (' + parsed.redacted[k].join(', ') + ')').join('; '));
  }
  let total = 0;
  for (const name of Object.keys(parsed.collections)) {
    const docs = parsed.collections[name] || [];
    const col = db.collection(name);
    const existing = await col.countDocuments();
    if (existing) {
      console.log('  ' + name + ': ' + existing + ' documents already there, adding the backup on top');
    }
    if (docs.length) await col.insertMany(docs, { ordered: false }).catch(e => {
      if (e.code !== 11000) throw e;               /* duplicate keys are fine on a re-run */
    });
    const after = await col.countDocuments();
    console.log('  ' + name + ': wrote ' + docs.length + ', now ' + after);
    total += docs.length;
  }
  await client.close();
  console.log('done: ' + total + ' documents written');
}

main().catch(e => { console.error('restore failed: ' + e.message); process.exit(1); });
