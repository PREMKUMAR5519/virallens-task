import { parsePdf } from "./pdf.js";
import { parseDocx, parsePlainText } from "./office.js";
import type { ParsedDocument } from "./types.js";
import { badRequest } from "../../errors.js";

export const SUPPORTED_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
};

export function detectType(mimeType: string, filename: string): string {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (SUPPORTED_TYPES[mimeType]) return SUPPORTED_TYPES[mimeType];
  if (["pdf", "docx", "txt", "md", "csv"].includes(ext)) return ext;
  throw badRequest(`Unsupported file type: ${mimeType || ext}. Upload PDF, DOCX, TXT, MD or CSV.`);
}

export async function parseFile(type: string, buffer: Buffer): Promise<ParsedDocument> {
  switch (type) {
    case "pdf":
      return parsePdf(buffer);
    case "docx":
      return parseDocx(buffer);
    case "csv":
      return parsePlainText(csvToMarkdown(buffer.toString("utf8")));
    default:
      return parsePlainText(buffer.toString("utf8"));
  }
}

function csvToMarkdown(csv: string): string {
  const rows = csv.trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.trim()));
  if (rows.length < 2) return csv;
  return [`| ${rows[0].join(" | ")} |`, `| ${rows[0].map(() => "---").join(" | ")} |`, ...rows.slice(1).map((r) => `| ${r.join(" | ")} |`)].join("\n");
}
