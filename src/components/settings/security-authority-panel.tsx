"use client";

import { ReauthFailureMessage } from "@/components/auth/reauth-failure-message";
import { reauthenticateWithPin, type ReauthFailure } from "@/lib/auth/reauthenticate-client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, KeyRound, LogOut, MonitorSmartphone, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/hooks/use-i18n";
import { intlLocale } from "@/lib/utils";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";

type AuthorityResponse = {
  authority: {
    revision: number;
    workspace: { id: string; policyVersion: number; revocationEpoch: number };
    installation: { id: string; revocationEpoch: number; enrolledAt: string };
    currentActor: {
      personId: string;
      workspaceMemberId: string;
      deviceId: string;
      role: string;
      policyVersion: number;
      revocationEpoch: number;
    };
    devices: Array<{
      id: string;
      revocationEpoch: number;
      enrolledAt: string;
      lastSeenAt: string;
      current: boolean;
    }>;
    sessions: Array<{
      sessionId: string;
      deviceId: string;
      policyVersion: number;
      boundAt: string;
      controlRevokedAt: string | null;
      databaseIssuedAt: string | null;
      databaseLastSeenAt: string | null;
      databaseRevokedAt: string | null;
      databaseState: "active" | "revoked" | "missing";
      current: boolean;
    }>;
  };
};

type ApiError = { error?: string; code?: string };
type SecuritySession = AuthorityResponse["authority"]["sessions"][number];

const ACTIVE_PAGE_SIZE = 5;
const HISTORY_PAGE_SIZE = 8;

function shortId(value: string): string {
  return value.length <= 12 ? value : `…${value.slice(-12)}`;
}

function isSessionRevokedOrStale(session: SecuritySession): boolean {
  return (
    session.controlRevokedAt !== null ||
    session.databaseState === "revoked" ||
    session.databaseState === "missing"
  );
}

function sessionTimestamp(session: SecuritySession): number {
  const raw = session.databaseLastSeenAt ?? session.databaseIssuedAt ?? session.boundAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function SecurityAuthorityPanel() {
  const { t, locale } = useI18n();
  const [authority, setAuthority] = useState<AuthorityResponse["authority"] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [reauthAction, setReauthAction] = useState<
    { kind: "single"; sessionId: string } | { kind: "all"; sessionIds: string[] } | null
  >(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<ReauthFailure | null>(null);
  const [activeLimit, setActiveLimit] = useState(ACTIVE_PAGE_SIZE);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(
        intlLocale(locale),
        { dateStyle: "medium", timeStyle: "short" },
      ),
    [locale],
  );

  const formatDate = useCallback(
    (value: string | null): string => {
      if (!value) return "—";
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? dateFormatter.format(date) : "—";
    },
    [dateFormatter],
  );

  const requestAuthority = useCallback(async () => {
    const response = await fetch("/api/auth/authority", { cache: "no-store" });
    const body = (await response.json()) as AuthorityResponse & ApiError;
    if (!response.ok) throw new Error(body.error ?? t("settings.security.loadError"));
    return body.authority;
  }, [t]);

  const loadAuthority = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAuthority(await requestAuthority());
    } catch (caught) {
      setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("settings.security.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t, requestAuthority]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialAuthority(): Promise<void> {
      try {
        const nextAuthority = await requestAuthority();
        if (!cancelled) setAuthority(nextAuthority);
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("settings.security.loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialAuthority();
    return () => {
      cancelled = true;
    };
  }, [t, requestAuthority]);

  const { activeSessions, otherActiveSessions, pastSessions } = useMemo(() => {
    const all = authority?.sessions ?? [];
    const active: SecuritySession[] = [];
    const past: SecuritySession[] = [];
    for (const session of all) {
      if (session.current || !isSessionRevokedOrStale(session)) {
        active.push(session);
      } else {
        past.push(session);
      }
    }
    active.sort((a, b) => {
      if (a.current !== b.current) return a.current ? -1 : 1;
      return sessionTimestamp(b) - sessionTimestamp(a);
    });
    past.sort((a, b) => sessionTimestamp(b) - sessionTimestamp(a));
    return {
      activeSessions: active,
      otherActiveSessions: active.filter((session) => !session.current),
      pastSessions: past,
    };
  }, [authority]);

  const revokeSession = useCallback(
    async (sessionId: string, proofAlreadyRefreshed = false) => {
      setBusySessionId(sessionId);
      setError(null);
      try {
        const response = await fetch(
          `/api/auth/sessions/${encodeURIComponent(sessionId)}/revoke`,
          { method: "POST" },
        );
        const body = (await response.json()) as ApiError;
        if (
          response.status === 403 &&
          body.code === "REAUTHENTICATION_REQUIRED" &&
          !proofAlreadyRefreshed
        ) {
          setReauthAction({ kind: "single", sessionId });
          setPin("");
          setPinError(null);
          return;
        }
        if (!response.ok) throw new Error(body.error ?? t("settings.security.revokeError"));
        setReauthAction(null);
        setPin("");
        await loadAuthority();
      } catch (caught) {
        setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("settings.security.revokeError"));
      } finally {
        setBusySessionId(null);
      }
    },
    [t, loadAuthority],
  );

  const revokeAllOtherSessions = useCallback(
    async (sessionIds: string[], proofAlreadyRefreshed = false) => {
      if (sessionIds.length === 0) return;
      setRevokingAll(true);
      setError(null);
      try {
        for (let index = 0; index < sessionIds.length; index += 1) {
          const id = sessionIds[index]!;
          const response = await fetch(
            `/api/auth/sessions/${encodeURIComponent(id)}/revoke`,
            { method: "POST" },
          );
          const body = (await response.json().catch(() => ({}))) as ApiError;
          if (
            response.status === 403 &&
            body.code === "REAUTHENTICATION_REQUIRED" &&
            !proofAlreadyRefreshed
          ) {
            setReauthAction({ kind: "all", sessionIds: sessionIds.slice(index) });
            setPin("");
            setPinError(null);
            return;
          }
          if (!response.ok) {
            throw new Error(body.error ?? t("settings.security.revokeError"));
          }
        }
        setReauthAction(null);
        setPin("");
        await loadAuthority();
      } catch (caught) {
        setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("settings.security.revokeError"));
      } finally {
        setRevokingAll(false);
      }
    },
    [t, loadAuthority],
  );

  const verifyPinAndRevoke = useCallback(async () => {
    if (!reauthAction || !pin.trim()) return;
    if (reauthAction.kind === "single") setBusySessionId(reauthAction.sessionId);
    else setRevokingAll(true);
    setPinError(null);
    try {
      const result = await reauthenticateWithPin(pin);
      if (result.kind !== "ok") {
        setPinError(result);
        return;
      }
      const pending = reauthAction;
      setReauthAction(null);
      setPin("");
      if (pending.kind === "single") {
        await revokeSession(pending.sessionId, true);
      } else {
        await revokeAllOtherSessions(pending.sessionIds, true);
      }
    } catch {
      setPinError({ kind: "unavailable" });
    } finally {
      setBusySessionId(null);
      setRevokingAll(false);
    }
  }, [pin, reauthAction, revokeAllOtherSessions, revokeSession]);

  const visibleActive = activeSessions.slice(0, activeLimit);
  const visiblePast = pastSessions.slice(0, historyLimit);

  return (
    <section className="space-y-5" aria-labelledby="security-authority-title">
      <h3 id="security-authority-title" className="sr-only">
        {t("settings.security.title")}
      </h3>

      {loading && !authority ? (
        <div className="rounded-surface border p-5 text-sm text-muted-foreground">
          {t("settings.security.loading")}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="rounded-surface border border-destructive/30 p-4 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {authority ? (
        <>
          <div className="overflow-hidden rounded-surface border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold">{t("settings.security.activeSessions")}</h4>
                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-primary-ink">
                  {activeSessions.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadAuthority()}
                  disabled={loading}
                >
                  <RefreshCw
                    className={`me-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  {loading ? t("settings.security.refreshing") : t("settings.security.refresh")}
                </Button>
                {otherActiveSessions.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={revokingAll || busySessionId !== null}
                    onClick={() =>
                      void revokeAllOtherSessions(
                        otherActiveSessions.map((session) => session.sessionId),
                      )
                    }
                    className="text-destructive hover:text-destructive"
                  >
                    <LogOut className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {revokingAll
                      ? t("settings.security.revokingAll")
                      : t("settings.security.revokeAllOthers")}
                  </Button>
                ) : null}
              </div>
            </div>
            {activeSessions.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{t("settings.security.noSessions")}</p>
            ) : (
              <>
                <ul className="divide-y">
                  {visibleActive.map((session) => (
                    <li
                      key={session.sessionId}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-sm font-medium"
                            title={shortId(session.sessionId)}
                          >
                            {session.current
                              ? t("settings.security.currentSessionLabel")
                              : t("settings.security.otherSession")}
                          </span>
                          {session.current ? (
                            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary-ink">
                              {t("settings.security.current")}
                            </span>
                          ) : null}
                          <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success-ink">
                            {t("settings.security.active")}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {t("settings.security.bound")}: {formatDate(session.databaseIssuedAt ?? session.boundAt)} · {t("settings.security.lastSeen")}: {formatDate(session.databaseLastSeenAt)}
                        </p>
                      </div>
                      {!session.current ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={revokingAll || busySessionId === session.sessionId}
                          onClick={() => void revokeSession(session.sessionId)}
                        >
                          {t("settings.security.revoke")}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {activeSessions.length === 1 ? (
                  <p className="border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                    {t("settings.security.noOtherActive")}
                  </p>
                ) : null}
                {activeSessions.length > activeLimit ? (
                  <div className="border-t px-4 py-2.5 text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setActiveLimit((current) => current + ACTIVE_PAGE_SIZE)}
                    >
                      {t("settings.security.showMore")} ({activeSessions.length - activeLimit})
                    </Button>
                  </div>
                ) : null}
              </>
            )}

            {pastSessions.length > 0 ? (
              <div className="border-t bg-muted/15">
                <button
                  type="button"
                  aria-expanded={historyOpen}
                  onClick={() => setHistoryOpen((open) => !open)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <span>{t("settings.security.historyTitle")}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 tabular-nums text-muted-foreground">
                      {pastSessions.length}
                    </span>
                  </span>
                  {historyOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                </button>
                {historyOpen ? (
                  <>
                    <ul className="divide-y border-t">
                      {visiblePast.map((session) => {
                        const status =
                          session.databaseState === "missing"
                            ? t("settings.security.missing")
                            : t("settings.security.revoked");
                        return (
                          <li
                            key={session.sessionId}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-muted-foreground"
                          >
                            <div className="min-w-0">
                              <span
                                className="font-medium text-foreground/80"
                                title={shortId(session.sessionId)}
                              >
                                {t("settings.security.otherSession")}
                              </span>
                              <span className="mx-1.5">·</span>
                              <span>
                                {formatDate(session.databaseIssuedAt ?? session.boundAt)}
                              </span>
                            </div>
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
                              {status}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {pastSessions.length > historyLimit ? (
                      <div className="border-t px-4 py-2 text-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setHistoryLimit((current) => current + HISTORY_PAGE_SIZE)}
                        >
                          {t("settings.security.showMore")} ({pastSessions.length - historyLimit})
                        </Button>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <details
            data-security-support-details="true"
            className="group rounded-surface border border-border/70 bg-muted/20"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-medium text-muted-foreground select-none hover:text-foreground">
              <span className="flex items-center gap-2">
                <MonitorSmartphone className="size-4" aria-hidden="true" />
                <span>
                  {locale === "ar"
                    ? "تفاصيل تقنية للدعم (معرّف المساحة والجهاز)"
                    : locale === "fr"
                      ? "Détails techniques pour le support (espace et appareil)"
                      : "Technical support details (workspace & device IDs)"}
                </span>
              </span>
              <ChevronDown
                className="size-4 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="grid gap-4 border-t border-border/60 p-4 md:grid-cols-2">
              <div className="rounded-surface border bg-card p-3.5">
                <p className="text-xs font-semibold">{t("settings.security.workspace")}</p>
                <dl className="mt-2.5 space-y-2 text-xs">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">ID</dt>
                    <dd dir="ltr" className="min-w-0 font-mono [overflow-wrap:anywhere]">
                      {shortId(authority.workspace.id)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t("settings.security.policy")}</dt>
                    <dd className="tabular-nums">{authority.workspace.policyVersion}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-surface border bg-card p-3.5">
                <p className="text-xs font-semibold">{t("settings.security.device")}</p>
                {authority.devices.map((device) => (
                  <dl key={device.id} className="mt-2.5 space-y-2 text-xs">
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">ID</dt>
                      <dd dir="ltr" className="min-w-0 font-mono [overflow-wrap:anywhere]">
                        {shortId(device.id)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t("settings.security.lastSeen")}</dt>
                      <dd>{formatDate(device.lastSeenAt)}</dd>
                    </div>
                  </dl>
                ))}
              </div>
            </div>
          </details>
        </>
      ) : null}

      {reauthAction ? (
        <div className="rounded-surface border p-4" role="dialog" aria-modal="false" aria-labelledby="session-reauth-title">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <h4 id="session-reauth-title" className="text-sm font-semibold">
              {t("settings.security.reauthTitle")}
            </h4>
          </div>
          <p id="session-reauth-hint" className="mt-1 text-sm text-muted-foreground">
            {t("settings.security.reauthDescription")}
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Input
              type="password"
              inputMode="numeric"
              aria-describedby="session-reauth-hint"
              autoComplete="current-password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder={t("settings.security.pinPlaceholder")}
              aria-label={t("settings.security.pinPlaceholder")}
              onKeyDown={(event) => {
                if (event.key === "Enter") void verifyPinAndRevoke();
              }}
            />
            <Button
              type="button"
              onClick={() => void verifyPinAndRevoke()}
              disabled={!pin.trim() || busySessionId !== null || revokingAll}
            >
              {t("settings.security.confirm")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setReauthAction(null);
                setPin("");
                setPinError(null);
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
          {pinError ? (
            <ReauthFailureMessage failure={pinError} className="mt-2 text-sm text-destructive" />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
