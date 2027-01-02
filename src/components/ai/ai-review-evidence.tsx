"use client";

import Link from "next/link";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Inbox,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from "lucide-react";

import { AiActionProposalCard } from "@/components/ai/ai-action-proposal-card";
import { StateSurface } from "@/components/system";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAiWorkspace } from "@/hooks/use-ai-workspace";
import { getAiDecisionCopy } from "@/lib/i18n/ai-decision-workspace";
import { getAiToolLabel } from "@/lib/i18n/ai-tool-labels";
import { DZ_CLOCK, intlLocale } from "@/lib/utils";

function decisionClock(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(
    intlLocale(locale),
    { dateStyle: "short", timeStyle: "short", ...DZ_CLOCK },
  ).format(date);
}

/**
 * True when the review column would carry actual work. An empty rail is not
 * a third of the Agents workspace — Founder-installed Internal.37 rejected
 * that furniture. The sheet remains the reachability path at every width.
 */
export function aiReviewHasWork(
  workspace: ReturnType<typeof useAiWorkspace>,
): boolean {
  const { proposals, inbox, inboxDecisions } = workspace;
  if (proposals.length > 0 || inboxDecisions.length > 0) return true;
  return inbox.some(
    (entry) => !proposals.some((p) => p.proposal.id === entry.proposal.id),
  );
}

/**
 * Phase 2E Progressive Disclosure: true ONLY when an active approval is
 * genuinely pending seller action. Historical decision logs and provider
 * diagnostics remain 1 click away in the slide-over sheet so the main chat
 * and merchant job surface stays uncluttered.
 */
export function aiReviewHasPendingApproval(
  workspace: Pick<ReturnType<typeof useAiWorkspace>, "proposals" | "inbox">,
): boolean {
  const { proposals, inbox } = workspace;
  if (proposals.length > 0) return true;
  return inbox.length > 0;
}

/**
 * Ledger AI-20: the review surface shows REAL state only — session-scoped
 * proposals, the shop-wide cross-session pending inbox (AI-19), and the
 * recent approve/deny/execution timeline derived from proposal rows. Slices
 * with no data render truthful empty states, never placeholders.
 */
export function AiReviewEvidence({
  workspace,
}: {
  workspace: ReturnType<typeof useAiWorkspace>;
}) {
  const {
    proposals,
    inbox,
    inboxDecisions,
    inboxLoading,
    inboxError,
    refreshInbox,
    actionHistoryError,
    setup,
    setupError,
    approvingProposalId,
    approveProposal,
    rejectingProposalId,
    rejectProposal,
    retry,
    locale,
    selectSession,
  } = workspace;
  const setupReady = setup?.ready === true;

  // The session-scoped list already renders the current session's proposals;
  // the cross-session inbox adds every OTHER still-approvable proposal.
  const elsewhere = inbox.filter(
    (entry) => !proposals.some((p) => p.proposal.id === entry.proposal.id),
  );

  // The rail used to render THREE stacked dashed boxes when there was nothing
  // to review — and two of them printed the same sentence — so an idle rail
  // spent a third of the screen announcing its own emptiness three times
  // (register UI-01). When every review slice is genuinely empty the rail now
  // says it once, calmly, and the provider section below still carries real
  // state. Errors and loading are excluded: those are not emptiness.
  const reviewEmpty =
    !actionHistoryError &&
    !inboxError &&
    !inboxLoading &&
    proposals.length === 0 &&
    elsewhere.length === 0 &&
    inboxDecisions.length === 0;

  return (
    <aside
      data-ai-review-evidence="true"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div className="border-b px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-surface border border-primary/15 bg-gradient-to-b from-primary-strong to-primary-subtle text-primary">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight">
                {getAiDecisionCopy(locale, "reviewEvidence")}
              </h2>
              <p className="mt-1 text-caption leading-4 text-muted-foreground">
                {getAiDecisionCopy(locale, "reviewEvidenceDescription")}
              </p>
            </div>
          </div>
          {proposals.length + elsewhere.length > 0 ? (
            <Badge
              variant="secondary"
              className="shrink-0 rounded-full px-2 text-caption font-semibold tabular-nums text-muted-foreground"
            >
              {proposals.length + elsewhere.length}
            </Badge>
          ) : null}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-6 p-4">
          {reviewEmpty ? (
            <StateSurface
              icon={CheckCircle2}
              tone="neutral"
              size="panel"
              title={getAiDecisionCopy(locale, "noReviewItems")}
              description={getAiDecisionCopy(locale, "noReviewItemsDescription")}
              testId="ai-review-empty"
            />
          ) : (
            <>
          <section aria-labelledby="ai-review-actions-title">
            <div className="mb-2.5">
              <h3 id="ai-review-actions-title" className="text-sm font-semibold">
                {workspace.copy("actions")}
              </h3>
              <p className="mt-1 text-caption leading-4 text-muted-foreground">
                {getAiDecisionCopy(locale, "proposedChangesDescription")}
              </p>
            </div>

            {actionHistoryError ? (
              <div className="rounded-surface border border-warning/25 bg-warning-soft p-3.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-warning"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">
                      {getAiDecisionCopy(locale, "actionHistoryIssue")}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {getAiDecisionCopy(locale, "actionHistoryIssueDescription")}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-3"
                      onClick={() => void retry()}
                    >
                      <RefreshCw className="size-4" aria-hidden="true" />
                      {workspace.copy("retry")}
                    </Button>
                  </div>
                </div>
              </div>
            ) : proposals.length === 0 ? (
              <div className="rounded-surface border border-dashed border-border/70 bg-muted/20 p-5 text-center">
                <span className="mx-auto flex size-9 items-center justify-center rounded-full bg-muted/50">
                  <CheckCircle2
                    className="size-5 text-muted-foreground"
                    aria-hidden="true"
                  />
                </span>
                <p className="mt-2.5 text-sm font-semibold">
                  {getAiDecisionCopy(locale, "noReviewItems")}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {getAiDecisionCopy(locale, "noReviewItemsDescription")}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {proposals.map((handle) => (
                  <div
                    key={handle.proposal.id}
                    data-ai-proposal-id={handle.proposal.id}
                  >
                    <AiActionProposalCard
                      handle={handle}
                      approving={approvingProposalId === handle.proposal.id}
                      onApprove={approveProposal}
                      rejecting={rejectingProposalId === handle.proposal.id}
                      onReject={rejectProposal}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>

          <section
            className="border-t pt-5"
            aria-labelledby="ai-review-elsewhere-title"
          >
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Inbox className="size-4 text-primary" aria-hidden="true" />
                <h3
                  id="ai-review-elsewhere-title"
                  className="text-sm font-semibold"
                >
                  {workspace.copy("pendingElsewhere")}
                </h3>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={workspace.copy("retry")}
                disabled={inboxLoading}
                onClick={() => void refreshInbox()}
              >
                {inboxLoading ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>
            <p className="mb-3 text-caption leading-4 text-muted-foreground">
              {workspace.copy("pendingElsewhereDescription")}
            </p>

            {inboxError ? (
              <div className="rounded-surface border border-warning/25 bg-warning-soft p-3.5">
                <p className="text-sm font-semibold">
                  {workspace.copy("crossSessionUnavailable")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => void refreshInbox()}
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {workspace.copy("retry")}
                </Button>
              </div>
            ) : elsewhere.length === 0 ? (
              <p className="rounded-surface border border-dashed border-border/70 bg-muted/20 p-3.5 text-center text-xs text-muted-foreground">
                {inboxLoading
                  ? getAiDecisionCopy(locale, "setupChecking")
                  : getAiDecisionCopy(locale, "noReviewItemsDescription")}
              </p>
            ) : (
              <div className="space-y-3">
                {elsewhere.map((entry) => (
                  <div
                    key={entry.proposal.id}
                    data-ai-proposal-id={entry.proposal.id}
                  >
                    <AiActionProposalCard
                      handle={entry}
                      approving={approvingProposalId === entry.proposal.id}
                      onApprove={approveProposal}
                      rejecting={rejectingProposalId === entry.proposal.id}
                      onReject={rejectProposal}
                    />
                    <button
                      type="button"
                      onClick={() => selectSession(entry.sessionId)}
                      className="mt-1 flex w-full items-center gap-1.5 rounded-control px-1 py-0.5 text-caption text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      title={entry.sessionTitle || entry.sessionId}
                    >
                      <Clock3 className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {entry.sessionTitle ||
                          `${workspace.copy("sessionLabel")} · ${entry.sessionId.slice(-6)}`}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section
            className="border-t pt-5"
            aria-labelledby="ai-review-decisions-title"
          >
            <div className="mb-2.5">
              <h3
                id="ai-review-decisions-title"
                className="text-sm font-semibold"
              >
                {workspace.copy("recentDecisions")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {workspace.copy("recentDecisionsDescription")}
              </p>
            </div>

            {inboxLoading ? (
              <div aria-hidden="true" className="space-y-1.5">
                {[0, 1].map((row) => (
                  <div key={row} className="rounded-surface border border-border/60 px-3 py-2">
                    <span data-ai-skeleton="true" className="block h-3 w-2/3 rounded-full" />
                    <span data-ai-skeleton="true" className="mt-1.5 block h-2.5 w-1/3 rounded-full" />
                  </div>
                ))}
              </div>
            ) : inboxDecisions.length === 0 ? (
              <p className="rounded-surface border border-dashed border-border/70 bg-muted/20 p-3.5 text-center text-xs text-muted-foreground">
                {workspace.copy("noRecentDecisions")}
              </p>
            ) : (
              <ol className="space-y-1.5">
                {inboxDecisions.map((decision) => {
                  const settled =
                    decision.status === "succeeded" ||
                    decision.status === "approved";
                  const denied =
                    decision.status === "rejected" ||
                    decision.status === "expired" ||
                    decision.status === "conflict";
                  return (
                    <li
                      key={decision.id}
                      className="flex items-start gap-2.5 rounded-surface border border-border/60 bg-card/60 px-3 py-2"
                    >
                      {settled ? (
                        <CheckCircle2
                          className="mt-0.5 size-3.5 shrink-0 text-success"
                          aria-hidden="true"
                        />
                      ) : denied ? (
                        <AlertTriangle
                          className="mt-0.5 size-3.5 shrink-0 text-warning"
                          aria-hidden="true"
                        />
                      ) : (
                        <Loader2
                          className="mt-0.5 size-3.5 shrink-0 animate-spin text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium">
                            {getAiToolLabel(locale, decision.toolName)}
                          </span>
                          <TechnicalValue>
                            {decision.status}
                          </TechnicalValue>
                        </p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
                          <span className="shrink-0 tabular-nums">
                            {decisionClock(decision.decidedAt, locale)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => selectSession(decision.sessionId)}
                            className="min-w-0 flex-1 truncate rounded-control text-start outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                            title={decision.sessionTitle || decision.sessionId}
                          >
                            {decision.sessionTitle ||
                              `${workspace.copy("sessionLabel")} · ${decision.sessionId.slice(-6)}`}
                          </button>
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
            </>
          )}

          <section className="border-t pt-5" aria-labelledby="ai-provider-title">
            <details
              data-ai-provider-diagnostics="true"
              open={Boolean(setupError) || !setupReady}
              className="group"
            >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <div className="flex items-center gap-2">
                <BrainCircuit className="size-4 text-primary" aria-hidden="true" />
                <h3 id="ai-provider-title" className="text-sm font-semibold">
                  {getAiDecisionCopy(locale, "providerPrivacy")}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {setupReady ? (
                  <Badge variant="outline" className="rounded-full text-caption">
                    {getAiDecisionCopy(locale, "providerReady")}
                  </Badge>
                ) : null}
                <ChevronDown
                  className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                  aria-hidden="true"
                />
              </div>
            </summary>

            <dl className="mt-3 space-y-2 rounded-surface border border-border/60 bg-card/60 p-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  {workspace.copy("consent")}
                </dt>
                <dd className="font-medium">
                  {setup
                    ? setup.consentAccepted
                      ? workspace.copy("accepted")
                      : workspace.copy("missing")
                    : workspace.copy("unknown")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {workspace.copy("gemini")}
                </dt>
                <dd className="font-medium">
                  {setup
                    ? setup.keyConfigured
                      ? workspace.copy("configured")
                      : workspace.copy("notConfigured")
                    : workspace.copy("unknown")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {workspace.copy("groq")}
                </dt>
                <dd className="font-medium">
                  {setup?.providers
                    ? setup.providers.groq.configured
                      ? workspace.copy("configured")
                      : workspace.copy("notConfigured")
                    : workspace.copy("unknown")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {workspace.copy("chatgpt")}
                </dt>
                <dd className="font-medium">
                  {setup?.providers?.openai
                    ? setup.providers.openai.configured
                      ? workspace.copy("configured")
                      : workspace.copy("notConfigured")
                    : workspace.copy("unknown")}
                </dd>
              </div>
            </dl>

            {setupError || !setupReady ? (
              <div className="mt-3 rounded-surface bg-muted/30 px-3 py-2.5">
                <p className="text-xs leading-5 text-muted-foreground">
                  {setupError
                    ? workspace.copy("setupUnavailableDescription")
                    : getAiDecisionCopy(locale, "savedHistoryAvailable")}
                </p>
                <Button asChild variant="ghost" size="sm" className="mt-1 px-0">
                  <Link href="/settings?group=intelligence">
                    <Settings2 className="size-4" aria-hidden="true" />
                    {workspace.copy("openSettings")}
                  </Link>
                </Button>
              </div>
            ) : null}
            </details>
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}
