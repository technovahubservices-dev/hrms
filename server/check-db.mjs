import "dotenv/config";
import pg from "pg";

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL
});

try {
  await client.connect();
  console.log("Neon connection: SUCCESS");

  const result = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename",
    ["public"]
  );

  console.log("Existing public tables:", result.rows.length);
  console.log(result.rows.map(row => row.tablename));
} catch (error) {
  console.error("Database check failed:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
