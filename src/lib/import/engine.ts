import "server-only";

/**
 * Import engine — parse CSV/XLSX, map columns, validate, batch-insert.
 *
 * Generic over the entity type (products, customers, etc.). The caller provides:
 *   - A column-mapping config (expected fields + which source columns map to them)
 *   - A Zod schema for validation
 *   - An insert function (batch)
 *
 * Flow:
 *   1. parseFile() → rows as Record<string, string>[]
 *   2. mapRows() → apply column mapping → typed objects
 *   3. validateRows() → Zod parse each row → { valid, invalid }
 *   4. batchInsert() → call the insert function in chunks
 *
 * The API routes handle file upload + return a preview (parsed + mapped +
 * validated, not yet inserted). The client reviews the preview, adjusts the
 * column mapping if needed, then POSTs to commit.
 */

import Papa from "papaparse";
// Use @e965/xlsx (community-maintained fork) instead of the original `xlsx`
// package — the original is frozen at 0.18.5 on npm with known CVEs
// (CVE-2023-30533 prototype pollution, CVE-2024-22363 ReDoS). The fork is
// API-compatible. See https://github.com/SheetJS/sheetjs/issues
import * as XLSX from "@e965/xlsx";
import { z } from "zod";

import { SahelFlowError } from "@/types/errors";

import { importRowError } from "./row-error";

/**
 * Import bounds (audit 7-a F4).
 *
 * Files are untrusted: without caps a multi-gigabyte upload or a zip-bomb
 * workbook can exhaust the server process. File-size and row caps are enforced
 * BEFORE/AT parse time, and magic-byte sniffing rejects binary payloads that
 * masquerade as a supported extension.
 */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 10_000;

export interface ParsedFile {
  headers: string[];
  rows: Record<string, string>[];
}

export interface MappedRow<T> {
  rowIndex: number;
  data: T;
}

export interface ValidationFailure {
  rowIndex: number;
  errors: string[];
}

export interface ValidationResult<T> {
  valid: MappedRow<T>[];
  invalid: ValidationFailure[];
}

export interface BatchInsertResult {
  inserted: number;
  errors: Array<{ rowIndex: number; error: string }>;
}

type ContainerMagic = "zip" | "ole2" | "gzip";

/**
 * Identify well-known binary container signatures from the leading bytes.
 * Returns null for text-like payloads (CSV/TXT, including UTF-8 BOM).
 */
function sniffContainerMagic(data: ArrayBuffer): ContainerMagic | null {
  const head = new Uint8Array(data, 0, Math.min(8, data.byteLength));
  if (
    head.length >= 4 &&
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07) &&
    (head[3] === 0x04 || head[3] === 0x06 || head[3] === 0x08)
  ) {
    return "zip";
  }
  if (
    head.length >= 4 &&
    head[0] === 0xd0 &&
    head[1] === 0xcf &&
    head[2] === 0x11 &&
    head[3] === 0xe0
  ) {
    return "ole2";
  }
  if (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) {
    return "gzip";
  }
  return null;
}

function rowLimitError(): SahelFlowError {
  return new SahelFlowError(
    `The import file exceeds the maximum of ${MAX_IMPORT_ROWS} data rows`,
    "IMPORT_ROW_LIMIT_EXCEEDED",
    400,
  );
}

/** Parse a CSV or XLSX file (as ArrayBuffer) into rows. */
export function parseFile(
  data: ArrayBuffer,
  filename: string,
): ParsedFile {
  const ext = filename.toLowerCase().split(".").pop();
  const magic = sniffContainerMagic(data);

  if (ext === "csv" || ext === "txt") {
    // Magic-byte sniffing: a declared CSV/TXT that actually carries a binary
    // container signature is a masquerading upload — reject before parsing.
    if (magic) {
      throw new SahelFlowError(
        "The file content does not match its extension. Upload a real CSV or XLSX file",
        "IMPORT_FILE_TYPE_MISMATCH",
        415,
      );
    }
    const text = new TextDecoder().decode(data);
    // preview caps the parse itself (memory bound), +1 sentinel detects overflow
    const result = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
      transformHeader: (h) => h.trim(),
      preview: MAX_IMPORT_ROWS + 1,
    });
    if (result.data.length > MAX_IMPORT_ROWS) {
      throw rowLimitError();
    }
    return {
      headers: result.meta.fields ?? [],
      rows: result.data,
    };
  }

  if (ext === "xlsx" || ext === "xls") {
    // XLSX is a ZIP container; legacy .xls is OLE2 (BIFF). A declared XLSX
    // without either signature is a masquerading upload — reject before the
    // parser touches it (zip-bomb / polyglot defense).
    if (magic !== "zip" && magic !== "ole2") {
      throw new SahelFlowError(
        "The file content does not match its extension. Upload a real CSV or XLSX file",
        "IMPORT_FILE_TYPE_MISMATCH",
        415,
      );
    }
    // sheetRows caps the parse itself (memory bound), +1 sentinel detects overflow
    const workbook = XLSX.read(data, { type: "array", sheetRows: MAX_IMPORT_ROWS + 1 });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      // AAA audit follow-up: a sheetless workbook is a benign user mistake —
      // coded 400, never the generic-500 branch.
      throw new SahelFlowError(
        "The XLSX file does not contain any sheet",
        "IMPORT_FILE_EMPTY",
        400,
      );
    }
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) {
      throw new SahelFlowError(
        "The first sheet of the XLSX file is empty",
        "IMPORT_FILE_EMPTY",
        400,
      );
    }
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
    });
    if (json.length > MAX_IMPORT_ROWS) {
      throw rowLimitError();
    }
    if (json.length === 0) {
      return { headers: [], rows: [] };
    }
    const headers = Object.keys(json[0]!).map((h) => h.trim());
    const rows = json.map((r) => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(r)) {
        out[k.trim()] = String(v ?? "");
      }
      return out;
    });
    return { headers, rows };
  }

  // AAA audit follow-up: the shared engine serves products/customers/expenses
  // imports too — a wrong extension is a coded 415 (same contract as the
  // canonical orders import), not a raw 500.
  throw new SahelFlowError(
    "Unsupported import file; use CSV or XLSX",
    "IMPORT_SOURCE_UNSUPPORTED",
    415,
  );
}

/** Column mapping: source column name → target field name. */
export type ColumnMapping = Record<string, string>;

/**
 * Map parsed rows to typed objects using a column mapping.
 * Only fields present in the mapping are extracted; others are ignored.
 */
export function mapRows<T>(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Array<{ rowIndex: number; data: Partial<T> }> {
  return rows.map((row, i) => {
    const data: Record<string, string> = {};
    for (const [sourceCol, targetField] of Object.entries(mapping)) {
      const value = row[sourceCol];
      if (value !== undefined) {
        data[targetField] = value;
      }
    }
    return { rowIndex: i, data: data as Partial<T> };
  });
}

/**
 * Validate mapped rows against a Zod schema.
 * Returns valid + invalid arrays (invalid rows keep their errors).
 */
export function validateRows<T>(
  rows: Array<{ rowIndex: number; data: Partial<T> }>,
  schema: z.ZodType<T>,
): ValidationResult<T> {
  const valid: MappedRow<T>[] = [];
  const invalid: ValidationFailure[] = [];

  for (const row of rows) {
    const result = schema.safeParse(row.data);
    if (result.success) {
      valid.push({ rowIndex: row.rowIndex, data: result.data });
    } else {
      invalid.push({
        rowIndex: row.rowIndex,
        errors: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      });
    }
  }

  return { valid, invalid };
}

/**
 * Batch-insert validated rows in chunks. Calls the insertFn for each chunk.
 * The insertFn receives the full MappedRow[] (so it can access rowIndex for
 * error reporting) and returns a count + optional per-row errors.
 * Collects per-row errors without failing the whole batch.
 */
export async function batchInsert<T>(
  rows: MappedRow<T>[],
  insertFn: (chunk: MappedRow<T>[]) => Promise<{ inserted: number; errors?: Array<{ rowIndex: number; error: string }> }>,
  chunkSize = 50,
): Promise<BatchInsertResult> {
  let inserted = 0;
  const errors: Array<{ rowIndex: number; error: string }> = [];

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    try {
      const result = await insertFn(chunk);
      inserted += result.inserted;
      if (result.errors) {
        errors.push(...result.errors);
      }
    } catch (err) {
      // Whole chunk failed — record each row
      for (const row of chunk) {
        errors.push({
          rowIndex: row.rowIndex,
          error: importRowError(err).message,
        });
      }
    }
  }

  return { inserted, errors };
}

/**
 * Normalize a spreadsheet header or alias across French accents, Arabic letter
 * variants (أ/إ/آ→ا, ة→ه, ى→ي, diacritics), and punctuation/underscores so
 * Google Sheets, Yalidine, Maystro, YouCan, Shopify, and Darija sheets match.
 */
function normalizeHeaderToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .replace(/[_\-./°#()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Auto-detect a column mapping by matching source headers to expected fields.
 * Runs exact normalized matches before substring matches and never assigns the
 * same source header to two different fields.
 */
export function autoDetectMapping(
  sourceHeaders: string[],
  expectedFields: Array<{ key: string; aliases: string[] }>,
): ColumnMapping {
  const mapping: ColumnMapping = {};
  const usedHeaders = new Set<number>();
  const normalizedHeaders = sourceHeaders.map(normalizeHeaderToken);
  const fieldAliases = expectedFields.map((field) => ({
    key: field.key,
    aliases: Array.from(
      new Set([field.key, ...field.aliases].map(normalizeHeaderToken).filter(Boolean)),
    ),
  }));

  // Pass 1: exact normalized match (highest confidence).
  for (const field of fieldAliases) {
    for (const alias of field.aliases) {
      const matchIdx = normalizedHeaders.findIndex(
        (header, idx) => !usedHeaders.has(idx) && header === alias,
      );
      if (matchIdx >= 0) {
        mapping[sourceHeaders[matchIdx]!] = field.key;
        usedHeaders.add(matchIdx);
        break;
      }
    }
  }

  // Pass 2: substring fallback for unmatched fields.
  const mappedFields = new Set(Object.values(mapping));
  for (const field of fieldAliases) {
    if (mappedFields.has(field.key)) continue;
    for (const alias of field.aliases) {
      if (alias.length < 3) continue;
      const matchIdx = normalizedHeaders.findIndex(
        (header, idx) => !usedHeaders.has(idx) && header.includes(alias),
      );
      if (matchIdx >= 0) {
        mapping[sourceHeaders[matchIdx]!] = field.key;
        usedHeaders.add(matchIdx);
        mappedFields.add(field.key);
        break;
      }
    }
  }

  return mapping;
}
