import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getDb } from "./client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../../../../data");

interface RawCustomer {
  customer_id: string;
  name: string;
  email: string;
  tier: string;
  country: string;
  created_at: string;
  verified: boolean;
  tags: string[];
}

interface RawOrder {
  order_id: string;
  customer_id: string;
  status: string;
  placed_at: string;
  delivered_at: string | null;
  eligible_return_until: string | null;
  total: number;
  currency: string;
  payment_status: string;
  tracking_number: string | null;
  items: unknown[];
}

interface RawTicket {
  ticket_id: string;
  customer_id: string;
  order_id: string | null;
  channel: string;
  subject: string;
  body: string;
  created_at: string;
  status: string;
  expected_category?: string;
  expected_priority?: string;
  expected_sentiment?: string;
  expected_escalation?: boolean;
  expected_actions?: string[];
}

function parseKbDoc(filePath: string): {
  doc_id: string;
  title: string;
  content: string;
  version: string | null;
  audience: string | null;
} {
  const raw = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split("\n");
  const titleLine = lines.find((l) => l.startsWith("# "));
  const title = titleLine ? titleLine.replace(/^#\s+/, "").trim() : path.basename(filePath);

  const docIdMatch = raw.match(/^Doc ID:\s*(\S+)\s*$/m);
  if (!docIdMatch) {
    throw new Error(`Knowledge base file ${filePath} is missing a "Doc ID:" line`);
  }
  const versionMatch = raw.match(/^Version:\s*(\S+)\s*$/m);
  const audienceMatch = raw.match(/^Audience:\s*(.+)$/m);

  return {
    doc_id: docIdMatch[1],
    title,
    content: raw,
    version: versionMatch ? versionMatch[1] : null,
    audience: audienceMatch ? audienceMatch[1].trim() : null
  };
}

export function seed(): { customers: number; orders: number; tickets: number; docs: number } {
  const db = getDb();

  const customers: RawCustomer[] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "customers.json"), "utf-8"));
  const orders: RawOrder[] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "orders.json"), "utf-8"));
  const tickets: RawTicket[] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "tickets.json"), "utf-8"));

  const kbDir = path.join(DATA_DIR, "knowledge_base");
  const kbFiles = fs.readdirSync(kbDir).filter((f) => f.endsWith(".md"));

  const insertCustomer = db.prepare(`
    INSERT INTO customers (customer_id, name, email, tier, country, created_at, verified, tags)
    VALUES (@customer_id, @name, @email, @tier, @country, @created_at, @verified, @tags)
    ON CONFLICT(customer_id) DO UPDATE SET
      name=excluded.name, email=excluded.email, tier=excluded.tier, country=excluded.country,
      created_at=excluded.created_at, verified=excluded.verified, tags=excluded.tags
  `);

  const insertOrder = db.prepare(`
    INSERT INTO orders (order_id, customer_id, status, placed_at, delivered_at, eligible_return_until,
      total, currency, payment_status, tracking_number, items)
    VALUES (@order_id, @customer_id, @status, @placed_at, @delivered_at, @eligible_return_until,
      @total, @currency, @payment_status, @tracking_number, @items)
    ON CONFLICT(order_id) DO UPDATE SET
      customer_id=excluded.customer_id, status=excluded.status, placed_at=excluded.placed_at,
      delivered_at=excluded.delivered_at, eligible_return_until=excluded.eligible_return_until,
      total=excluded.total, currency=excluded.currency, payment_status=excluded.payment_status,
      tracking_number=excluded.tracking_number, items=excluded.items
  `);

  const insertTicket = db.prepare(`
    INSERT INTO tickets (ticket_id, customer_id, order_id, channel, subject, body, created_at, status,
      expected_category, expected_priority, expected_sentiment, expected_escalation, expected_actions)
    VALUES (@ticket_id, @customer_id, @order_id, @channel, @subject, @body, @created_at, @status,
      @expected_category, @expected_priority, @expected_sentiment, @expected_escalation, @expected_actions)
    ON CONFLICT(ticket_id) DO UPDATE SET
      customer_id=excluded.customer_id, order_id=excluded.order_id, channel=excluded.channel,
      subject=excluded.subject, body=excluded.body, created_at=excluded.created_at, status=excluded.status,
      expected_category=excluded.expected_category, expected_priority=excluded.expected_priority,
      expected_sentiment=excluded.expected_sentiment, expected_escalation=excluded.expected_escalation,
      expected_actions=excluded.expected_actions
  `);

  const insertDoc = db.prepare(`
    INSERT INTO knowledge_documents (doc_id, title, content, source_path, version, audience, updated_at, checksum)
    VALUES (@doc_id, @title, @content, @source_path, @version, @audience, @updated_at, @checksum)
    ON CONFLICT(doc_id) DO UPDATE SET
      title=excluded.title, content=excluded.content, source_path=excluded.source_path,
      version=excluded.version, audience=excluded.audience, updated_at=excluded.updated_at, checksum=excluded.checksum
  `);

  const deleteFtsRow = db.prepare(`DELETE FROM kb_fts WHERE doc_id = ?`);
  const insertFts = db.prepare(`INSERT INTO kb_fts (doc_id, title, content) VALUES (?, ?, ?)`);

  const tx = db.transaction(() => {
    for (const c of customers) {
      insertCustomer.run({ ...c, verified: c.verified ? 1 : 0, tags: JSON.stringify(c.tags) });
    }
    for (const o of orders) {
      insertOrder.run({ ...o, items: JSON.stringify(o.items) });
    }
    for (const t of tickets) {
      insertTicket.run({
        ...t,
        order_id: t.order_id ?? null,
        expected_category: t.expected_category ?? null,
        expected_priority: t.expected_priority ?? null,
        expected_sentiment: t.expected_sentiment ?? null,
        expected_escalation:
          t.expected_escalation === undefined || t.expected_escalation === null
            ? null
            : t.expected_escalation
              ? 1
              : 0,
        expected_actions: t.expected_actions ? JSON.stringify(t.expected_actions) : null
      });
    }
    for (const file of kbFiles) {
      const filePath = path.join(kbDir, file);
      const parsed = parseKbDoc(filePath);
      const checksum = crypto.createHash("sha256").update(parsed.content).digest("hex");
      insertDoc.run({
        doc_id: parsed.doc_id,
        title: parsed.title,
        content: parsed.content,
        source_path: `data/knowledge_base/${file}`,
        version: parsed.version,
        audience: parsed.audience,
        updated_at: new Date().toISOString(),
        checksum
      });
      deleteFtsRow.run(parsed.doc_id);
      insertFts.run(parsed.doc_id, parsed.title, parsed.content);
    }
  });

  tx();

  return { customers: customers.length, orders: orders.length, tickets: tickets.length, docs: kbFiles.length };
}

// Run directly via `npm run seed`
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const result = seed();
  console.log("Seed complete:", result);
}
