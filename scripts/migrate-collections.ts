import "dotenv/config";
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is required");
}

const pairs = [
  ["products", "crops"],
  ["harvest_batches", "batches"],
] as const;

const client = new MongoClient(uri);

try {
  await client.connect();
  const db = client.db("krishihaatDB");
  const existing = new Set(
    (await db.listCollections().toArray()).map(
      (collection) => collection.name
    )
  );

  for (const [sourceName, targetName] of pairs) {
    if (!existing.has(sourceName)) {
      console.log(
        `Source collection ${sourceName} not found; skipping.`
      );
      continue;
    }

    if (!existing.has(targetName)) {
      await db
        .collection(sourceName)
        .rename(targetName);
      console.log(
        `Renamed ${sourceName} -> ${targetName} (data preserved).`
      );
      existing.add(targetName);
      existing.delete(sourceName);
      continue;
    }

    const source = db.collection(sourceName);
    const target = db.collection(targetName);
    const sourceDocs = await source.find({}).toArray();
    let copied = 0;

    for (const doc of sourceDocs) {
      const exists = await target.findOne({ _id: doc._id });
      if (!exists) {
        await target.insertOne(doc);
        copied += 1;
      }
    }

    console.log(
      `Copied ${copied} missing document(s) from ${sourceName} to ${targetName}. Source left untouched; pass --cleanup-legacy to remove the source only when every source document exists in the target.`
    );

    if (process.argv.includes("--cleanup-legacy")) {
      const targetIds = new Set(
        (
          await target
            .find({}, { projection: { _id: 1 } })
            .toArray()
        ).map((doc) => doc._id.toString())
      );

      const allPresent = sourceDocs.every((doc) =>
        targetIds.has(doc._id.toString())
      );

      if (allPresent) {
        await db.dropCollection(sourceName);
        console.log(
          `Verified copy and removed legacy source ${sourceName}.`
        );
      } else {
        console.log(
          `Skipped removing ${sourceName}: not every source document exists in ${targetName}.`
        );
      }
    }
  }
} finally {
  await client.close();
}
