"use client";

import { ReauthFailureMessage } from "@/components/auth/reauth-failure-message";
import { reauthenticateWithPin, type ReauthFailure } from "@/lib/auth/reauthenticate-client";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  DatabaseBackup,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { PinInput } from "@/components/auth/pin-input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "@/hooks/use-i18n";
import { isTauriEnv } from "@/lib/env";
import {
  getSettingsWorkspaceCopy,
  type SettingsWorkspaceLocale,
} from "@/lib/i18n/settings-workspace";
import { toast } from "@/lib/toast";
import {
  COPY,
  errorMessage,
  formatBackupAge,
  formatSize,
  STALE_BACKUP_AFTER_MS,
  type SupportedLocale,
} from "./backup-restore-copy";
import { IconTile } from "@/components/system";
import { intlLocale } from "@/lib/utils";

interface BackupEntry {
  backupId: string;
  createdAtUnixMs: number;
  verifiedAtUnixMs: number;
  retentionClass: string;
  pinned: boolean;
  workspaceId: string;
  sourceInstallationId: string;
  shopCount: number;
  plaintextBytes: number;
  containerBytes: number;
  status: "verified" | "available" | "recovery-kit-required" | "corrupt";
  location: string;
  requiresRecoveryKit: boolean;
  independentRecoveryReady: boolean;
}

interface RecoveryKitResult {
  kitId: string;
  path: string;
  recoveryCode: string;
  workspaceId: string;
  brkId: string;
  createdAtUnixMs: number;
}

type BackupCopy = Record<keyof (typeof COPY)["en"], string>;
type ApiPayload = { error?: string; code?: string };
type SensitiveAction =
  | { kind: "kit" }
  | { kind: "restore"; backup: BackupEntry }
  | { kind: "delete"; backup: BackupEntry };

function localeKey(locale: string): SupportedLocale {
  return locale === "ar" || locale === "en" ? locale : "fr";
}

/** The integrity column in words (the raw state never renders). */
function verificationLabel(entry: BackupEntry, copy: BackupCopy): string {
  if (entry.status === "verified") return copy.verifiedState;
  if (entry.status === "corrupt") return copy.corrupt;
  if (entry.status === "recovery-kit-required") return copy.kitRequired;
  return copy.availableState;
}

function statusLabel(entry: BackupEntry, copy: BackupCopy): string {
  if (entry.status === "corrupt") return copy.corrupt;
  if (entry.requiresRecoveryKit) return copy.kitRequired;
  if (entry.independentRecoveryReady) return copy.ready;
  return copy.localAuthority;
}

function requiresReauthentication(response: Response, payload: ApiPayload): boolean {
  return response.status === 403 && payload.code === "REAUTHENTICATION_REQUIRED";
}

export function BackupRestorePanel({
  canRead,
  canCreate,
  canRestore,
}: {
  canRead: boolean;
  canCreate: boolean;
  canRestore: boolean;
}) {
  const { locale } = useI18n();
  const resolvedLocale = localeKey(locale);
  const copy: BackupCopy = COPY[resolvedLocale];
  const workspaceLocale = resolvedLocale as SettingsWorkspaceLocale;
  const workspaceCopy = (key: Parameters<typeof getSettingsWorkspaceCopy>[1]) =>
    getSettingsWorkspaceCopy(workspaceLocale, key);
  const desktop = isTauriEnv();
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(desktop && canRead);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [creatingKit, setCreatingKit] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [automaticAt, setAutomaticAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupEntry | null>(null);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [kitResult, setKitResult] = useState<RecoveryKitResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [reauthPending, setReauthPending] = useState<SensitiveAction | null>(null);
  const [pin, setPin] = useState("");
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<ReauthFailure | null>(null);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    if (!desktop || !canRead) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [desktop, canRead]);

  useEffect(() => {
    if (!desktop || !canRead) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await fetch("/api/backup/list", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          backups?: BackupEntry[];
          automatic?: { lastBackupAtUnixMs?: number | null };
          error?: string;
        };
        if (!response.ok) throw new Error(payload.error ?? copy.loadFailed);
        if (!cancelled) {
          setBackups(payload.backups ?? []);
          const automatic = payload.automatic?.lastBackupAtUnixMs;
          setAutomaticAt(typeof automatic === "number" ? automatic : null);
          setNow(Date.now());
        }
      } catch (error) {
        if (!cancelled) {
          const message = errorMessage(error, copy.loadFailed);
          setLoadError(message);
          toast.error(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canRead, copy.loadFailed, desktop, reloadKey]);

  async function createBackup() {
    if (!canCreate) return;
    setCreating(true);
    try {
      const response = await fetch("/api/backup/create", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as ApiPayload;
      if (!response.ok) throw new Error(payload.error ?? copy.actionFailed);
      toast.success(copy.createSuccess);
      if (canRead) reload();
    } catch (error) {
      toast.error(errorMessage(error, copy.actionFailed));
    } finally {
      setCreating(false);
    }
  }

  async function createRecoveryKit(proofRefreshed = false) {
    if (!canRestore) return;
    setCreatingKit(true);
    try {
      const response = await fetch("/api/backup/recovery-kit", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as RecoveryKitResult &
        ApiPayload;
      if (requiresReauthentication(response, payload) && !proofRefreshed) {
        setReauthPending({ kind: "kit" });
        return;
      }
      if (!response.ok) throw new Error(payload.error ?? copy.actionFailed);
      setKitResult(payload);
      toast.success(copy.kitSuccess);
      if (canRead) reload();
    } catch (error) {
      toast.error(errorMessage(error, copy.actionFailed));
    } finally {
      setCreatingKit(false);
    }
  }

  async function prepareRestore(
    target: BackupEntry = restoreTarget as BackupEntry,
    proofRefreshed = false,
  ) {
    if (!canRestore || !target) return;
    setBusyId(target.backupId);
    try {
      const response = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          backupId: target.backupId,
          recoveryCode: recoveryCode.trim() || undefined,
          confirm: "RESTORE",
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiPayload;
      if (requiresReauthentication(response, payload) && !proofRefreshed) {
        setReauthPending({ kind: "restore", backup: target });
        return;
      }
      if (!response.ok) throw new Error(payload.error ?? copy.actionFailed);
      toast.success(copy.restoreSuccess);
      setRestoreTarget(null);
      setRecoveryCode("");
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (error) {
      toast.error(errorMessage(error, copy.actionFailed));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteBackup(
    target: BackupEntry = deleteTarget as BackupEntry,
    proofRefreshed = false,
  ) {
    if (!canRestore || !target) return;
    setBusyId(target.backupId);
    try {
      const response = await fetch(
        `/api/backup/${encodeURIComponent(target.backupId)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as ApiPayload;
      if (requiresReauthentication(response, payload) && !proofRefreshed) {
        setReauthPending({ kind: "delete", backup: target });
        return;
      }
      if (!response.ok) throw new Error(payload.error ?? copy.actionFailed);
      toast.success(copy.deleteSuccess);
      setDeleteTarget(null);
      if (canRead) reload();
    } catch (error) {
      toast.error(errorMessage(error, copy.actionFailed));
    } finally {
      setBusyId(null);
    }
  }

  async function verifyPinAndResume() {
    if (!reauthPending || !pin.trim() || reauthBusy) return;
    const pending = reauthPending;
    setReauthBusy(true);
    setReauthError(null);
    try {
      const result = await reauthenticateWithPin(pin);
      if (result.kind !== "ok") {
        setReauthError(result);
        return;
      }
      setReauthPending(null);
      setPin("");
      if (pending.kind === "kit") {
        await createRecoveryKit(true);
      } else if (pending.kind === "restore") {
        await prepareRestore(pending.backup, true);
      } else {
        await deleteBackup(pending.backup, true);
      }
    } catch {
      setReauthError({ kind: "unavailable" });
    } finally {
      setReauthBusy(false);
    }
  }

  const dateLocale = intlLocale(resolvedLocale);
  const newestBackupAt = backups.reduce<number | null>(
    (newest, entry) =>
      newest === null || entry.createdAtUnixMs > newest ? entry.createdAtUnixMs : newest,
    null,
  );
  const backupIsStale =
    newestBackupAt !== null && now - newestBackupAt > STALE_BACKUP_AFTER_MS;
  const automaticLine =
    automaticAt === null
      ? copy.lastAutomaticNone
      : copy.lastAutomatic.replace(
          "{age}",
          formatBackupAge(now - automaticAt, dateLocale, copy.ageJustNow),
        );

  return (
    <div dir={resolvedLocale === "ar" ? "rtl" : "ltr"} data-settings-leadless-wrapper="true">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <IconTile icon={DatabaseBackup} tone="primary" size="sm" />
            {copy.title}
          </CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!desktop ? (
            <p className="rounded-surface border border-dashed p-4 text-sm text-muted-foreground">
              {copy.desktopOnly}
            </p>
          ) : (
            <>
              {canCreate || canRestore ? (
                <div className="flex flex-wrap gap-2">
                  {canCreate ? (
                    <Button
                      type="button"
                      onClick={() => void createBackup()}
                      disabled={creating || creatingKit}
                    >
                      {creating ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="size-4" aria-hidden="true" />
                      )}
                      {creating ? copy.creating : copy.create}
                    </Button>
                  ) : null}
                  {canRestore ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void createRecoveryKit()}
                      disabled={creating || creatingKit}
                    >
                      {creatingKit ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <KeyRound className="size-4" aria-hidden="true" />
                      )}
                      {creatingKit ? copy.creatingKit : copy.createKit}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {canRead && !loading && !loadError ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">{automaticLine}</p>
                  {backupIsStale && newestBackupAt !== null ? (
                    <div
                      role="alert"
                      className="flex items-start gap-3 rounded-surface border border-warning/40 bg-warning-subtle p-3 text-sm"
                    >
                      <AlertTriangle
                        className="mt-0.5 size-4 shrink-0 text-warning"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="font-medium">{copy.staleTitle}</p>
                        <p className="text-muted-foreground">
                          {copy.staleBody.replace(
                            "{age}",
                            formatBackupAge(now - newestBackupAt, dateLocale, copy.ageJustNow),
                          )}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {!canRead ? (
                <p className="rounded-surface border border-dashed p-4 text-sm text-muted-foreground">
                  {workspaceCopy("backupHistoryRestricted")}
                </p>
              ) : loading ? (
                <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                  <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                  {workspaceCopy("loading")}
                </div>
              ) : loadError ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-surface border border-destructive/30 bg-destructive-subtle p-4 text-sm"
                >
                  <p className="font-medium text-destructive-ink">
                    {workspaceCopy("unavailable")}
                  </p>
                  <p className="text-muted-foreground">
                    {workspaceCopy("unavailableDescription")}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={reload}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    {workspaceCopy("retry")}
                  </Button>
                </div>
              ) : backups.length === 0 ? (
                <div className="rounded-surface border border-dashed p-6 text-center">
                  <ShieldCheck className="mx-auto mb-2 size-8 text-muted-foreground" />
                  <p className="text-sm font-medium">{copy.empty}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {copy.emptyDescription}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-surface border">
                  <Table scrollLabel={copy.title}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{copy.backup}</TableHead>
                        <TableHead>{copy.shops}</TableHead>
                        <TableHead>{copy.size}</TableHead>
                        <TableHead>{copy.verified}</TableHead>
                        <TableHead>{copy.recovery}</TableHead>
                        {canRestore ? (
                          <TableHead className="text-end">{copy.actions}</TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {backups.map((entry) => {
                        const busy = busyId === entry.backupId;
                        return (
                          <TableRow key={entry.backupId}>
                            <TableCell>
                              <div className="space-y-1">
                                <p className="font-mono text-xs" dir="ltr">
                                  {entry.backupId}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {new Date(entry.createdAtUnixMs).toLocaleString(
                                    dateLocale,
                                  )}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {entry.shopCount}
                            </TableCell>
                            <TableCell className="tabular-nums" dir="ltr">
                              {formatSize(entry.containerBytes)}
                            </TableCell>
                            <TableCell>{verificationLabel(entry, copy)}</TableCell>
                            <TableCell>{statusLabel(entry, copy)}</TableCell>
                            {canRestore ? (
                              <TableCell className="text-end">
                                <div className="inline-flex gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy || entry.status === "corrupt"}
                                    onClick={() => {
                                      setRecoveryCode("");
                                      setRestoreTarget(entry);
                                    }}
                                  >
                                    {busy ? (
                                      <Loader2
                                        className="size-3.5 animate-spin"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <RotateCcw className="size-3.5" aria-hidden="true" />
                                    )}
                                    {copy.restore}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    disabled={busy}
                                    className="text-destructive hover:text-destructive"
                                    onClick={() => setDeleteTarget(entry)}
                                    aria-label={copy.delete}
                                  >
                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                  </Button>
                                </div>
                              </TableCell>
                            ) : null}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {canRestore ? (
        <Dialog
          open={restoreTarget !== null}
          onOpenChange={(open) => {
            if (!open && busyId === null) {
              setRestoreTarget(null);
              setRecoveryCode("");
            }
          }}
        >
          <DialogContent className="sm:max-w-lg" dir={resolvedLocale === "ar" ? "rtl" : "ltr"}>
            <DialogHeader>
              <DialogTitle>{copy.restoreTitle}</DialogTitle>
              <DialogDescription>{copy.restoreDescription}</DialogDescription>
            </DialogHeader>
            {restoreTarget ? (
              <div className="space-y-4">
                <p className="break-all rounded-control bg-muted p-2.5 font-mono text-xs" dir="ltr">
                  {restoreTarget.backupId}
                </p>
                {restoreTarget.requiresRecoveryKit ? (
                  <div className="block space-y-2 text-sm">
                    {/* IA-05: this was one <label> wrapping the field AND its hint,
                        so the accessible name became "Recovery code" with the whole
                        hint sentence concatenated onto it. The label now names the
                        field and the hint is referenced, not absorbed. */}
                    <label htmlFor="backup-recovery-code" className="block font-medium">
                      {copy.recoveryCode}
                    </label>
                    <Input
                      id="backup-recovery-code"
                      aria-describedby="backup-recovery-code-hint"
                      value={recoveryCode}
                      onChange={(event) => setRecoveryCode(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      dir="ltr"
                    />
                    <span
                      id="backup-recovery-code-hint"
                      className="block text-xs text-muted-foreground"
                    >
                      {copy.recoveryCodeHint}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setRestoreTarget(null);
                  setRecoveryCode("");
                }}
                disabled={busyId !== null}
              >
                {copy.cancel}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void prepareRestore()}
                disabled={
                  !restoreTarget ||
                  busyId !== null ||
                  (restoreTarget.requiresRecoveryKit && !recoveryCode.trim())
                }
              >
                {busyId ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {busyId ? copy.preparingRestore : copy.confirmRestore}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {canRestore ? (
        <Dialog
          open={kitResult !== null}
          onOpenChange={(open) => {
            if (!open) {
              setKitResult(null);
              setCopiedCode(false);
            }
          }}
        >
          <DialogContent className="sm:max-w-lg" dir={resolvedLocale === "ar" ? "rtl" : "ltr"}>
            <DialogHeader>
              <DialogTitle>{copy.kitTitle}</DialogTitle>
              <DialogDescription>{copy.kitDescription}</DialogDescription>
            </DialogHeader>
            {kitResult ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">{copy.kitPath}</p>
                  <p
                    className="break-all rounded-control bg-muted p-2.5 font-mono text-xs"
                    dir="ltr"
                  >
                    {kitResult.path}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">{copy.codeLabel}</p>
                  <div className="flex items-start gap-2 rounded-control border bg-muted/40 p-3">
                    <p
                      className="min-w-0 flex-1 break-all font-mono text-sm select-all"
                      dir="ltr"
                    >
                      {kitResult.recoveryCode}
                    </p>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={copy.codeLabel}
                      onClick={() => {
                        void navigator.clipboard.writeText(kitResult.recoveryCode).then(() => {
                          setCopiedCode(true);
                          window.setTimeout(() => setCopiedCode(false), 2000);
                        });
                      }}
                    >
                      {copiedCode ? (
                        <Check className="size-3.5 text-success-ink" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                onClick={() => {
                  setKitResult(null);
                  setCopiedCode(false);
                }}
              >
                {copy.saved}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      <Dialog
        open={reauthPending !== null}
        onOpenChange={(open) => {
          if (!open && !reauthBusy) {
            setReauthPending(null);
            setPin("");
            setReauthError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md" dir={resolvedLocale === "ar" ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              {workspaceCopy("verificationRequired")}
            </DialogTitle>
            <DialogDescription id="backup-reauth-hint">
              {workspaceCopy("verificationDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <PinInput
              inputMode="numeric"
              aria-describedby={reauthError ? "backup-reauth-hint backup-reauth-error" : "backup-reauth-hint"}
              aria-invalid={reauthError ? true : undefined}
              autoComplete="current-password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              aria-label={workspaceCopy("verificationRequired")}
              onKeyDown={(event) => {
                if (event.key === "Enter") void verifyPinAndResume();
              }}
            />
            {reauthError ? (
              <ReauthFailureMessage id="backup-reauth-error" failure={reauthError} className="text-sm text-destructive-ink" />
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setReauthPending(null);
                setPin("");
                setReauthError(null);
              }}
              disabled={reauthBusy}
            >
              {copy.cancel}
            </Button>
            <Button
              type="button"
              onClick={() => void verifyPinAndResume()}
              disabled={!pin.trim() || reauthBusy}
            >
              {reauthBusy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {workspaceCopy("verify")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canRestore ? (
        <ConfirmDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title={copy.deleteTitle}
          description={copy.deleteDescription}
          confirmLabel={copy.delete}
          cancelLabel={copy.cancel}
          destructive
          onConfirm={() => deleteBackup()}
        />
      ) : null}
    </div>
  );
}
