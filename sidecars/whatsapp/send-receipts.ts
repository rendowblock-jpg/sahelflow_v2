import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const DATA_DIR = process.env.SF_DATA_DIR ?? join(process.cwd(), "data");
const RECEIPT_FILE = resolve(DATA_DIR, "whatsapp-send-receipts.json");
const MAX_RECEIPTS = 10_000;

export interface DurableSendReceipt {
  requestBinding: string;
  id: string;
  status: string;
  completedAt: string;
}

type ReceiptJournal = Record<string, DurableSendReceipt>;

export interface DurableSendReceiptJournal {
  find(effectKey: string, requestBinding: string): DurableSendReceipt | null;
  record(effectKey: string, receipt: DurableSendReceipt): void;
}

export function createDurableSendReceiptJournal(
  receiptFile = RECEIPT_FILE,
): DurableSendReceiptJournal {
  let journal: ReceiptJournal | null = null;

  function loadJournal(): ReceiptJournal {
    if (journal) return journal;
    if (!existsSync(receiptFile)) {
      journal = {};
      return journal;
    }
    try {
      const parsed = JSON.parse(readFileSync(receiptFile, "utf8")) as unknown;
      journal = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as ReceiptJournal
        : {};
    } catch {
      // A corrupt receipt journal must not authorize a duplicate send. The
      // endpoint reports an ambiguous failure until the operator inspects it.
      throw new Error("WhatsApp send receipt journal is unreadable");
    }
    return journal;
  }

  function persistJournal(value: ReceiptJournal): void {
    mkdirSync(dirname(receiptFile), { recursive: true });
    const temp = `${receiptFile}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeSync(fd, JSON.stringify(value), undefined, "utf8");
      fsyncSync(fd);
    } catch (error) {
      try { closeSync(fd); } catch { /* ignore */ }
      try { unlinkSync(temp); } catch { /* ignore */ }
      throw error;
    }
    closeSync(fd);
    try { chmodSync(temp, 0o600); } catch { /* Windows ACL is authoritative */ }
    renameSync(temp, receiptFile);
    try { chmodSync(receiptFile, 0o600); } catch { /* Windows ACL is authoritative */ }
  }

  return {
    find(effectKey, requestBinding) {
      const receipt = loadJournal()[effectKey];
      if (!receipt) return null;
      if (receipt.requestBinding !== requestBinding) {
        throw new Error("WhatsApp effect key is already bound to different content");
      }
      return receipt;
    },
    record(effectKey, receipt) {
      const current = loadJournal();
      const existing = current[effectKey];
      if (existing) {
        if (existing.requestBinding !== receipt.requestBinding) {
          throw new Error("WhatsApp effect key is already bound to different content");
        }
        return;
      }
      const next: ReceiptJournal = { ...current, [effectKey]: receipt };
      const keys = Object.keys(next);
      if (keys.length > MAX_RECEIPTS) {
        keys
          .sort((left, right) => next[left]!.completedAt.localeCompare(next[right]!.completedAt))
          .slice(0, keys.length - MAX_RECEIPTS)
          .forEach((key) => delete next[key]);
      }
      persistJournal(next);
      journal = next;
    },
  };
}

export const durableSendReceiptJournal = createDurableSendReceiptJournal();

export function deterministicWhatsAppMessageId(effectKey: string): string {
  return createHash("sha256")
    .update("sahelflow-whatsapp-message-v1\0")
    .update(effectKey)
    .digest("hex")
    .slice(0, 20)
    .toUpperCase();
}

export function findDurableSendReceipt(
  effectKey: string,
  requestBinding: string,
): DurableSendReceipt | null {
  return durableSendReceiptJournal.find(effectKey, requestBinding);
}

export function recordDurableSendReceipt(
  effectKey: string,
  receipt: DurableSendReceipt,
): void {
  durableSendReceiptJournal.record(effectKey, receipt);
}
