"use client";

import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "@/hooks/use-i18n";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface ImportPanelProps {
  entity: "orders" | "products" | "customers";
  title: string;
  description: string;
}

interface PreviewResult {
  totalRows: number;
  headers?: string[];
  mapping: Record<string, string>;
  validCount: number;
  invalidCount: number;
  invalid: Array<{ rowIndex: number; errors: string[] }>;
  preview: Record<string, unknown>[];
}

interface CommitResult {
  ok: boolean;
  inserted: number;
  errors: Array<{ rowIndex: number; error: string }>;
  totalRows: number;
}

const CSV_TEMPLATES: Record<
  ImportPanelProps["entity"],
  { filename: string; content: string }
> = {
  orders: {
    filename: "sahelflow-orders-template.csv",
    content: [
      "customer_name,phone,wilaya,commune,product,quantity,price,delivery_cost,notes",
      "أمين بن علي,0555123456,Alger,Bab Ezzouar,حذاء رياضي,1,4500,600,توصيل صباحي",
    ].join("\n"),
  },
  products: {
    filename: "sahelflow-products-template.csv",
    content: [
      "name,sku,price,cost,stock,low_stock_threshold,category",
      "عطر عود فاخر,PERF-001,6800,3200,25,5,عطور",
    ].join("\n"),
  },
  customers: {
    filename: "sahelflow-customers-template.csv",
    content: [
      "name,phone,phone2,wilaya,commune,address,notes",
      "سارة منصوري,0661234567,,Oran,Bir El Djir,حي السلام,",
    ].join("\n"),
  },
};

export function ImportPanel({ entity, title, description }: ImportPanelProps) {
  const { t, locale } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  function selectFile(nextFile: File | undefined) {
    if (!nextFile) return;
    setFile(nextFile);
    setPreview(null);
    setCommitResult(null);
    setError(null);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0]);
  }

  function handleDownloadTemplate() {
    const template = CSV_TEMPLATES[entity];
    const blob = new Blob(["\uFEFF" + template.content], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = template.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handlePreview() {
    if (!file) return;
    setPreviewing(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("commit", "false");
      const response = await fetch(`/api/import/${entity}`, {
        method: "POST",
        body: formData,
      });
      const data = (await response.json()) as PreviewResult & { error?: string };
      if (!response.ok) throw new Error(data.error ?? t("import.previewFailed"));
      setPreview(data);
    } catch (caught) {
      setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("import.failed"));
    } finally {
      setPreviewing(false);
    }
  }

  async function handleCommit() {
    if (!file || !preview) return;
    setCommitting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("commit", "true");
      formData.append("mapping", JSON.stringify(preview.mapping));
      const response = await fetch(`/api/import/${entity}`, {
        method: "POST",
        body: formData,
      });
      const data = (await response.json()) as CommitResult & { error?: string };
      if (!response.ok) throw new Error(data.error ?? t("import.importFailed"));
      setCommitResult(data);
      setPreview(null);
      void mutatePrefix(`/api/${entity}`);
      toast.success(
        t("import.insertedCount", {
          inserted: data.inserted,
          total: data.totalRows,
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("import.failed"));
    } finally {
      setCommitting(false);
    }
  }

  return (
    <Card id={`import-${entity}`}>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="size-4" aria-hidden="true" />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleDownloadTemplate}
          className="shrink-0"
        >
          <Download className="me-1.5 size-4" aria-hidden="true" />
          {locale === "ar"
            ? "تحميل قالب CSV"
            : locale === "fr"
              ? "Télécharger le modèle CSV"
              : "Download CSV template"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor={`file-${entity}`}>{t("import.fileLabel")}</Label>
          <div className="flex items-center gap-2">
            {/* The native file input's "Choose File / No file chosen" text
                follows the browser, not the app language; it stays for
                keyboard and assistive access but the visible control is ours. */}
            <input
              id={`file-${entity}`}
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.txt"
              onChange={handleFileChange}
              className="sr-only"
            />
            <label
              htmlFor={`file-${entity}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                selectFile(event.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-surface border-2 border-dashed border-border/80 bg-surface-2/30 px-4 py-3 text-sm transition-colors hover:border-primary/55 hover:bg-surface-2/60 focus-within:ring-2 focus-within:ring-ring",
                dragging && "border-primary bg-primary-subtle",
              )}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-border/70 bg-card text-muted-foreground">
                <Upload className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{t("import.chooseFile")}</span>
                <p className="truncate text-xs text-muted-foreground" dir="auto">
                  {file ? `${file.name} (${(file.size / 1024).toFixed(1)} KB)` : t("import.noFileChosen")}
                </p>
              </div>
            </label>
            <Button onClick={handlePreview} disabled={!file || previewing} className="shrink-0">
              {previewing ? (
                <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="me-1.5 size-4" aria-hidden="true" />
              )}
              {previewing ? t("import.analyzing") : t("import.analyze")}
            </Button>
          </div>
        </div>

        {preview ? (
          <section className="space-y-3 rounded-control border p-4" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span>{t("import.totalLabel")} <strong>{preview.totalRows}</strong></span>
                <Badge className="gap-1 border-success/20 bg-success-soft text-success-ink">
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                  {preview.validCount} {t("import.valid")}
                </Badge>
                {preview.invalidCount > 0 ? (
                  <Badge variant="destructive" className="gap-1">
                    <AlertCircle className="size-3" aria-hidden="true" />
                    {preview.invalidCount} {t("import.errors")}
                  </Badge>
                ) : null}
              </div>
              <Button onClick={handleCommit} disabled={committing || preview.validCount === 0}>
                {committing ? (
                  <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="me-1.5 size-4" aria-hidden="true" />
                )}
                {committing
                  ? t("import.importing")
                  : t("import.importRows", { count: preview.validCount })}
              </Button>
            </div>

            {Object.keys(preview.mapping).length > 0 ? (
              <div
                className="flex flex-wrap items-center gap-1.5 rounded-control border border-border/70 bg-surface-2/40 px-3 py-2 text-xs"
                data-testid="import-detected-columns"
              >
                <span className="font-medium text-muted-foreground">
                  {t("import.detectedColumns", { count: Object.keys(preview.mapping).length })}
                </span>
                {Object.entries(preview.mapping).map(([sourceCol, targetField]) => (
                  <Badge key={sourceCol} variant="outline" className="gap-1 font-normal">
                    <span dir="auto">{sourceCol}</span>
                    <span aria-hidden="true" className="text-muted-foreground">
                      {locale === "ar" ? "←" : "→"}
                    </span>
                    <span className="font-mono text-[11px]">{targetField}</span>
                  </Badge>
                ))}
              </div>
            ) : null}

            {preview.preview.length > 0 ? (() => {
              const previewCols = Object.keys(preview.preview[0]!);
              return (
              <div className="max-h-64 overflow-auto rounded-control border">
                <Table scrollLabel={t("import.previewTableLabel")}>
                  <TableHeader>
                    <TableRow>
                      {previewCols.map((key) => (
                        <TableHead key={key}>{key}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.preview.map((row, rowIndex) => (
                      <TableRow key={rowIndex}>
                        {previewCols.map((key) => (
                          <TableCell key={key} className="text-xs">
                            {String(row[key] ?? "")}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              );
            })() : null}

            {preview.invalid.length > 0 ? (
              <div className="max-h-32 space-y-1 overflow-auto">
                <p className="text-xs font-medium text-destructive">
                  {t("import.invalidLines", { count: preview.invalid.length })}
                </p>
                {preview.invalid.map((invalid, index) => (
                  <p key={index} className="text-xs text-muted-foreground">
                    {t("import.lineN", { n: invalid.rowIndex + 2 })} {invalid.errors.join(", ")}
                  </p>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {commitResult ? (
          <section className="space-y-2 rounded-control border p-4" aria-live="polite">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              <span className="font-medium">
                {t("import.insertedCount", {
                  inserted: commitResult.inserted,
                  total: commitResult.totalRows,
                })}
              </span>
            </div>
            {commitResult.errors.length > 0 ? (
              <div className="max-h-32 space-y-1 overflow-auto">
                <p className="text-xs font-medium text-warning">
                  {t("import.errorCount", { count: commitResult.errors.length })}
                </p>
                {commitResult.errors.slice(0, 10).map((entry, index) => (
                  <p key={index} className="text-xs text-muted-foreground">
                    {t("import.lineN", { n: entry.rowIndex + 2 })} {entry.error}
                  </p>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-control border border-destructive/25 bg-destructive-subtle p-3 text-sm text-destructive-ink" role="alert">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ExportButton({
  entity,
  label,
}: {
  entity: "orders" | "customers" | "products";
  label: string;
}) {
  return (
    <Button asChild variant="outline" size="sm">
      <a href={`/api/export/${entity}`} download>
        <Download className="me-1.5 size-4" aria-hidden="true" />
        {label}
      </a>
    </Button>
  );
}
