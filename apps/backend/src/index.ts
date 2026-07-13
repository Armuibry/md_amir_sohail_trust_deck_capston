import "dotenv/config";
import { getDb } from "./db/client.js";
import { seed } from "./db/seed.js";
import { createApp } from "./app.js";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;

function bootstrap() {
  const db = getDb();
  const docCount = (db.prepare("SELECT COUNT(*) AS c FROM knowledge_documents").get() as { c: number }).c;
  if (docCount === 0) {
    console.log("Database empty — seeding from data/ ...");
    seed();
  }
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`TrustDesk backend listening on http://localhost:${PORT}`);
    console.log(`AI_PROVIDER=${process.env.AI_PROVIDER ?? "mock"}`);
  });
}

bootstrap();
