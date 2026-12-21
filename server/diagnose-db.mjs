import "dotenv/config";
import pg from "pg";

const url = process.env.DATABASE_URL;

console.log("DATABASE_URL exists:", Boolean(url));

if (url) {
  try {
    const parsed = new URL(url);
    console.log("Host:", parsed.hostname);
    console.log("Database:", parsed.pathname);
    console.log("Username configured:", Boolean(parsed.username));
    console.log("Password configured:", Boolean(parsed.password));
    console.log("SSL mode:", parsed.searchParams.get("sslmode"));
  } catch (e) {
    console.log("Connection string format: INVALID");
  }
}

const client = new pg.Client({
  connectionString: url,
  connectionTimeoutMillis: 10000
});

try {
  await client.connect();
  console.log("Neon connection: SUCCESS");
  await client.end();
} catch (e) {
  console.log("Connection failed");
  console.log("Error name:", e.name);
  console.log("Error code:", e.code);
  console.log("Error message:", JSON.stringify(e.message));
  console.log("Cause:", e.cause?.message || "None");

  if (e.errors) {
    for (const item of e.errors) {
      console.log("Nested error:", item.code, item.message);
    }
  }
  try { await client.end(); } catch {}
}
