import pg from "pg";
export const config = { schedule: "*/20 * * * *" };
export default async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM jobs LIMIT 1");
    if (rowCount)
      await fetch(process.env.URL + "/.netlify/functions/dispatch-background", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.WORKER_KEY },
      });
  } finally {
    await client.end();
  }
};
