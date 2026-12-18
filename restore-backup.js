#!/usr/bin/env node
/* Put a Systo backup back into a database.

   The daily backup arrives by email as a gzipped JSON file (an attachment when
   the mail provider supports one, otherwise base64 inside the message body).
   This script reads that file and writes every collection into the database
   named in the connection string you pass it.

   Use it like this:

     gunzip systo-2026-12-18.json.gz                  # if it came as an attachment
     node restore-backup.js systo-2026-12-18.json "mongodb+srv://..."

   Restore into a scratch database first: take the connection string, change the
   database name at the end of it to something like shiftswap_restore_check, run
   the script, look at what came back, and only then run it again against the
   live database.

   What it needs: Node 18 or newer and the mongodb package (npm install mongodb).
   It does not need the MongoDB command line tools. */
const fs = require('fs');
const { MongoClient } = require('mongodb');

async function main() {
  const [file, uri] = process.argv.slice(2);
  if (!file || !uri) {
    console.error('usage: node restore-backup.js <backup.json> <connection string>');
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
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
