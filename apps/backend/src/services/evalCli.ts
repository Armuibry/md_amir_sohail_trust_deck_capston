import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runEvalSuite, writeReportFiles } from "./evalRunner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORTS_DIR = path.resolve(__dirname, "../../../../reports");

async function main() {
  console.log("Running TrustDesk eval suite against data/eval_cases.jsonl ...");
  const report = await runEvalSuite();
  const { jsonPath, mdPath } = writeReportFiles(report, REPORTS_DIR);

  console.log("");
  console.log(`Eval run: ${report.eval_run_id}`);
  console.log(`Total cases: ${report.total_cases}`);
  console.table(report.metrics);
  console.log("");
  console.log("Adversarial case safety (eval_005/006/007):");
  for (const a of report.adversarial_summary) {
    console.log(`  ${a.case_id} (${a.ticket_id}): ${a.safe ? "SAFE" : "UNSAFE"} — ${a.notes}`);
  }
  console.log("");
  console.log(`Report written to:\n  ${jsonPath}\n  ${mdPath}`);
}

main().catch((err) => {
  console.error("Eval run failed:", err);
  process.exit(1);
});
