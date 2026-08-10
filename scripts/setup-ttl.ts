import { MongoClient } from "mongodb";

async function main() {
  const uri = process.env.DATABASE_URL;
  if (!uri) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const dbName =
    new URL(uri.replace("mongodb+srv://", "mongodb://")).pathname
      .replace(/^\//, "")
      .split("?")[0] || "monitoring";
  const client = new MongoClient(uri);
  await client.connect();

  const db = client.db(dbName);

  await db
    .collection("metric")
    .createIndex(
      { ts: 1 },
      { name: "ttl_metric_ts", expireAfterSeconds: 7 * 24 * 3600 },
    );

  await db.collection("metric_rollup").createIndex(
    { startAt: 1 },
    {
      name: "ttl_rollup_1m",
      expireAfterSeconds: 30 * 24 * 3600,
      partialFilterExpression: { bucket: "1m" },
    },
  );

  await db
    .collection("pm2_log")
    .createIndex(
      { ts: 1 },
      { name: "ttl_pm2_log_ts", expireAfterSeconds: 7 * 24 * 3600 },
    );
  await db.collection("metric_rollup").createIndex(
    { startAt: 1 },
    {
      name: "ttl_rollup_5m",
      expireAfterSeconds: 90 * 24 * 3600,
      partialFilterExpression: { bucket: "5m" },
    },
  );

  console.log("TTL indexes created");
  await client.close();
}

main().catch((err) => {
  console.error("TTL bootstrap failed:", err);
  process.exit(1);
});
