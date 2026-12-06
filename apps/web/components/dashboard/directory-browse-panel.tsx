'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronRight, Folder, FolderPlus, Loader2 } from 'lucide-react';
import { pathSegments, type DirectoryEntry } from '@/lib/directory-browse';

export interface DirectoryBrowsePanelProps {
  path: string;
  parent: string | null;
  home: string | null;
  entries: readonly DirectoryEntry[];
  loading: boolean;
  error: string | null;
  onNavigate: (path: string) => void;
  onSelect: (path: string) => void;
  /** Create a subfolder; returns an error message, or null on success. */
  onCreate: (name: string) => Promise<string | null>;
}

const rowClass =
  'flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[11px] text-popover-foreground transition-colors hover:bg-foreground/[0.06] dark:hover:bg-foreground/10 focus-visible:bg-foreground/10 focus-visible:outline-none';

export function DirectoryBrowsePanel({
  path,
  parent,
  home,
  entries,
  loading,
  error,
  onNavigate,
  onSelect,
  onCreate,
}: DirectoryBrowsePanelProps) {
  const [creating, setCreating] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (creating) inputRef.current?.focus();
  }, [creating]);

  // A navigation or a failed load ends any in-progress naming.
  useEffect(() => {
    setCreating(false);
    setFolderName('');
    setCreateError(null);
  }, [path]);

  const segments = pathSegments(path);

  const create = async () => {
    const name = folderName.trim();
    if (!name || submitting) return;
    setSubmitting(true);
    setCreateError(null);
    try {
      const message = await onCreate(name);
      if (message) {
        setCreateError(message);
        return;
      }
      setFolderName('');
      setCreating(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create the folder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground font-mono">Browse</span>
        <button
          type="button"
          disabled={!parent}
          onClick={() => parent && onNavigate(parent)}
          className="flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-foreground/10"
          aria-label="Parent folder"
        >
          <ArrowUp className="h-3 w-3" />
          Up
        </button>
      </div>

      <div className="custom-scrollbar flex items-center gap-0.5 overflow-x-auto whitespace-nowrap pb-0.5 text-[10px] font-mono text-muted-foreground">
        {segments.map((segment, index) => (
          <span key={`${segment.path}-${index}`} className="flex items-center gap-0.5">
            {index > 0 && <ChevronRight className="h-2.5 w-2.5 shrink-0 opacity-60" />}
            <button
              type="button"
              onClick={() => onNavigate(segment.path)}
              className="cursor-pointer rounded-sm px-1 py-0.5 transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-foreground/10"
            >
              {segment.name}
            </button>
          </span>
        ))}
        {home && path !== home && (
          <button
            type="button"
            onClick={() => onNavigate(home)}
            className="ml-auto cursor-pointer rounded-sm px-1 py-0.5 text-[10px] transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-foreground/10"
            title={home}
          >
            Home
          </button>
        )}
      </div>

      <div className="custom-scrollbar max-h-52 overflow-y-auto rounded-md border border-border/60 bg-foreground/[0.02] p-0.5">
        {loading ? (
          <div className="flex items-center gap-2 px-2 py-2 text-[11px] font-mono text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            Reading folder…
          </div>
        ) : error ? (
          <div className="px-2 py-2 text-[11px] font-mono text-destructive">{error}</div>
        ) : entries.length === 0 ? (
          <div className="px-2 py-2 text-[11px] font-mono text-muted-foreground">
            No subfolders
          </div>
        ) : (
          entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              onClick={() => onNavigate(entry.path)}
              className={rowClass}
              title={entry.path}
            >
              <Folder className="h-3 w-3 shrink-0" />
              <span className="truncate font-mono">{entry.name}</span>
              <ChevronRight className="ml-auto h-3 w-3 shrink-0 opacity-50" />
            </button>
          ))
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelect(path)}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md bg-foreground/10 px-2 py-1.5 text-[11px] font-mono text-foreground transition-colors hover:bg-foreground/20"
        >
          <Check className="h-3 w-3" />
          Use this folder
        </button>
        <button
          type="button"
          onClick={() => setCreating((value) => !value)}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-mono text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-foreground/10"
        >
          <FolderPlus className="h-3 w-3" />
          New folder
        </button>
      </div>

      {creating && (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <input
              ref={inputRef}
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void create();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setCreating(false);
                  setCreateError(null);
                }
              }}
              placeholder="Folder name"
              className="h-7 min-w-0 flex-1 rounded-md border-0 bg-foreground/5 px-2 font-mono text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <button
              type="button"
              disabled={!folderName.trim() || submitting}
              onClick={() => void create()}
              className="cursor-pointer rounded-md bg-foreground/10 px-2 py-1 text-[10px] font-mono text-foreground transition-colors hover:bg-foreground/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Create'}
            </button>
          </div>
          {createError && (
            <div className="text-[10px] font-mono text-destructive">{createError}</div>
          )}
        </div>
      )}
    </div>
  );
}
