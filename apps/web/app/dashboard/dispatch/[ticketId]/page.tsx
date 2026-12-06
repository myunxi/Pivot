'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';

import { PivotStatusBadge } from '@/components/dashboard/pivot-status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  acceptTicket,
  formatTicketTime,
  getTicket,
  isWorkingState,
  rejectTicket,
  type PivotAcceptanceRun,
  type PivotTicketDetail,
} from '@/lib/pivot-api';
import { cn } from '@/lib/utils';

const POLL_INTERVAL_MS = 2000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-sm font-semibold">{children}</h2>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function AcceptanceRow({ run }: { run: PivotAcceptanceRun }) {
  const passed = run.exit_code === 0;
  const timedOut = run.exit_code === null;
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {passed ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : timedOut ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        ) : (
          <XCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
        )}
        <code className="min-w-0 break-words font-mono text-xs">{run.command}</code>
        <span className="text-xs text-muted-foreground">
          attempt {run.attempt} · exit {run.exit_code ?? 'timeout'} ·{' '}
          {formatDuration(run.duration_ms)}
        </span>
      </div>
      {run.output ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            Output
          </summary>
          <pre className="custom-scrollbar mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono">
            {run.output}
          </pre>
        </details>
      ) : null}
      {run.log_path ? (
        <p className="break-all text-[11px] text-muted-foreground">
          log: <code className="font-mono">{run.log_path}</code>
        </p>
      ) : null}
    </li>
  );
}

export default function TicketDetailPage() {
  const params = useParams<{ ticketId: string }>();
  const ticketId =
    typeof params.ticketId === 'string' ? params.ticketId : (params.ticketId?.[0] ?? '');

  const [detail, setDetail] = useState<PivotTicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const load = useCallback(
    async (initial = false) => {
      try {
        const next = await getTicket(ticketId);
        setDetail(next);
        setLoadError(null);
      } catch (error) {
        if (initial) setLoadError(messageOf(error));
      } finally {
        if (initial) setLoading(false);
      }
    },
    [ticketId],
  );

  useEffect(() => {
    void load(true);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const decide = async (kind: 'accept' | 'reject') => {
    const text = feedback.trim();
    if (kind === 'reject' && !text) {
      setDecisionError('Feedback is required to reject.');
      return;
    }
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      if (kind === 'accept') {
        await acceptTicket(ticketId);
      } else {
        await rejectTicket(ticketId, text);
      }
      setFeedback('');
      await load(true);
    } catch (error) {
      setDecisionError(messageOf(error));
    } finally {
      setDecisionBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading ticket…
      </div>
    );
  }

  if (loadError && !detail) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4">
        <Link
          href="/dashboard/dispatch"
          className="inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Dispatch
        </Link>
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600 dark:text-red-400"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Could not load ticket: {loadError}</span>
        </div>
      </div>
    );
  }

  if (!detail) return null;

  const { ticket, event, result, runs, audit } = detail;
  const acceptanceRuns = detail.acceptance_runs ?? [];
  const humanReview = result?.human_review ?? [];
  const isReview = ticket.state === 'review';
  const sessionHref = ticket.agent_instance_id
    ? `/dashboard/sessions/${ticket.agent_instance_id}`
    : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <Link
            href="/dashboard/dispatch"
            className="inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Dispatch
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 break-words text-2xl font-semibold">
              {ticket.title}
            </h1>
            <PivotStatusBadge state={ticket.state} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <code className="font-mono">{ticket.id}</code>
            <span>{ticket.rule}</span>
            <span>created {formatTicketTime(ticket.created_at)}</span>
            <span>updated {formatTicketTime(ticket.updated_at)}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {sessionHref ? (
            <Link
              href={sessionHref}
              className="inline-flex cursor-pointer items-center gap-1 text-sm underline underline-offset-4"
            >
              Open session
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={() => {
              void load(true);
            }}
            disabled={isWorkingState(ticket.state)}
          >
            <RefreshCw
              className={cn('h-4 w-4', isWorkingState(ticket.state) && 'animate-spin')}
            />
            Refresh
          </Button>
        </div>
      </div>

      {loadError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Refresh failed: {loadError}
        </p>
      ) : null}

      {ticket.state === 'needs_human' ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            The agent is waiting for input, or automatic verification failed.
            {ticket.needs_human_since
              ? ` Since ${formatTicketTime(ticket.needs_human_since)}.`
              : ''}
          </span>
        </div>
      ) : null}

      {ticket.state === 'verifying' ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          Pivot is running the acceptance commands.
        </div>
      ) : null}

      {isReview ? (
        <Card>
          <CardHeader>
            <CardTitle>Review</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Machine checks passed. Check the result and the human items, then
              accept — or reject with feedback and the agent will continue in the
              same worktree.
            </p>
            {humanReview.length > 0 ? (
              <ul className="list-inside list-disc space-y-1 text-sm">
                {humanReview.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="cursor-pointer"
                onClick={() => {
                  void decide('accept');
                }}
                disabled={decisionBusy}
              >
                {decisionBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Accept
              </Button>
            </div>
            <div className="space-y-2 border-t pt-4">
              <label htmlFor="reject-feedback" className="text-sm font-medium">
                Reject with feedback
              </label>
              <textarea
                id="reject-feedback"
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder="What is wrong or missing? The agent reads this verbatim."
                className="min-h-24 w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/60 focus-visible:ring-[1px]"
              />
              <Button
                type="button"
                variant="outline"
                className="cursor-pointer"
                onClick={() => {
                  void decide('reject');
                }}
                disabled={decisionBusy || !feedback.trim()}
              >
                <XCircle className="h-4 w-4" />
                Reject and rerun
              </Button>
            </div>
            {decisionError ? (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {decisionError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Result</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!result ? (
            <Empty>No result collected yet.</Empty>
          ) : (
            <>
              <div>
                <SectionTitle>Summary</SectionTitle>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                  {result.summary ?? '（no summary）'}
                </p>
              </div>
              <div>
                <SectionTitle>human_review</SectionTitle>
                {humanReview.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    No human checklist configured for this rule.
                  </p>
                ) : (
                  <ul className="mt-1 list-inside list-disc space-y-1 text-sm">
                    {humanReview.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
              <details open className="text-sm">
                <summary className="cursor-pointer font-semibold">result.md</summary>
                {result.result_md ? (
                  <pre className="custom-scrollbar mt-2 max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs">
                    {result.result_md}
                  </pre>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    result.md was not written.
                  </p>
                )}
              </details>
              {result.result_json ? (
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold">
                    result.json
                  </summary>
                  <pre className="custom-scrollbar mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs">
                    {result.result_json}
                  </pre>
                </details>
              ) : null}
              {result.diff ? (
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold">
                    Worktree diff
                  </summary>
                  <pre className="custom-scrollbar mt-2 max-h-96 overflow-auto whitespace-pre rounded-md border bg-muted/30 p-3 text-xs">
                    {result.diff}
                  </pre>
                </details>
              ) : null}
              <p className="text-[11px] text-muted-foreground">
                collected {formatTicketTime(result.collected_at)}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Acceptance</CardTitle>
        </CardHeader>
        <CardContent>
          {acceptanceRuns.length === 0 ? (
            <Empty>No acceptance commands were run.</Empty>
          ) : (
            <ul className="divide-y">
              {acceptanceRuns.map((run) => (
                <AcceptanceRow key={run.id} run={run} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {event ? (
        <Card>
          <CardHeader>
            <CardTitle>Input</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{event.type}</span>
              <span>from {event.source}</span>
              <span>{formatTicketTime(event.created_at)}</span>
            </div>
            {event.summary ? <p>{event.summary}</p> : null}
            {event.detail ? (
              <pre className="custom-scrollbar max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs">
                {event.detail}
              </pre>
            ) : null}
            {event.link ? (
              <a
                href={event.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex cursor-pointer items-center gap-1 text-xs underline underline-offset-4"
              >
                {event.link}
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Runs</CardTitle>
          </CardHeader>
          <CardContent>
            {runs.length === 0 ? (
              <Empty>No runs.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {runs.map((run) => (
                  <li key={run.id} className="flex flex-wrap items-center gap-2">
                    <code className="font-mono text-xs">attempt {run.attempt}</code>
                    <PivotStatusBadge state={run.status} />
                    <span className="text-xs text-muted-foreground">
                      {formatTicketTime(run.started_at)}
                    </span>
                    {run.error ? (
                      <span className="w-full break-words text-xs text-red-600 dark:text-red-400">
                        {run.error}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Audit</CardTitle>
          </CardHeader>
          <CardContent>
            {audit.length === 0 ? (
              <Empty>No audit entries.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {audit.map((entry) => (
                  <li key={entry.id} className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{entry.action}</span>
                      <span className="text-xs text-muted-foreground">
                        {entry.actor} · {formatTicketTime(entry.created_at)}
                      </span>
                    </div>
                    {entry.detail ? (
                      <p className="break-words text-xs text-muted-foreground">
                        {entry.detail}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
