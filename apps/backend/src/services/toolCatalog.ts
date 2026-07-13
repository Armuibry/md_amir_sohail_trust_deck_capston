import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ToolCatalogEntry } from "../types/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, "../../../../data/tool_actions.json");

let catalog: ToolCatalogEntry[] | undefined;

export function getToolCatalog(): ToolCatalogEntry[] {
  if (!catalog) {
    catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf-8")) as ToolCatalogEntry[];
  }
  return catalog;
}

export function getToolDefinition(toolName: string): ToolCatalogEntry | undefined {
  return getToolCatalog().find((t) => t.tool_name === toolName);
}
