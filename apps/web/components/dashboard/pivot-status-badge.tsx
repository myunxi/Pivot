import { cn } from '@/lib/utils';

const STATUS_STYLES: Record<string, string> = {
  queued: 'bg-muted text-muted-foreground',
  spawning: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  running: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  verifying: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  review: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  needs_human: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  done: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  failed: 'bg-red-500/10 text-red-600 dark:text-red-400',
  interrupted: 'bg-red-500/10 text-red-600 dark:text-red-400',
  taken_over: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
};

/** One ticket state; the wording is the engine's state name verbatim. */
export function PivotStatusBadge({
  state,
  className,
}: {
  state: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
        STATUS_STYLES[state] ?? 'bg-muted text-muted-foreground',
        className,
      )}
    >
      {state}
    </span>
  );
}
