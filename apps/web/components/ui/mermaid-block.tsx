'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, Code2, Image as ImageIcon, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { documentIsDark, renderMermaid } from '@/lib/mermaid';

interface MermaidBlockProps {
  source: string;
  className?: string;
}

type RenderState =
  | { status: 'loading' }
  | { status: 'ready'; svg: string }
  | { status: 'error' };

/**
 * Renders a Mermaid diagram lazily and offers a source fallback. The diagram is
 * re-rendered when the app's light/dark class changes.
 */
export function MermaidBlock({ source, className }: MermaidBlockProps) {
  const reactId = useId();
  const renderId = useMemo(
    () => `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [reactId],
  );
  const [dark, setDark] = useState(false);
  const [state, setState] = useState<RenderState>({ status: 'loading' });
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    setDark(documentIsDark());
    const root = document.documentElement;
    const observer = new MutationObserver(() => setDark(documentIsDark()));
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    renderMermaid(`${renderId}-${dark ? 'dark' : 'light'}`, source, dark ? 'dark' : 'default')
      .then((svg) => {
        if (!cancelled) setState({ status: 'ready', svg });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [dark, renderId, source]);

  const sourceNode = (
    <pre
      className="max-h-80 overflow-auto custom-scrollbar bg-muted border border-border rounded-md p-3 text-xs text-foreground whitespace-pre-wrap"
      data-mermaid-source
    >
      {source}
    </pre>
  );

  return (
    <div
      className={`mb-2 overflow-hidden rounded-md border border-border bg-background ${className ?? ''}`}
      data-mermaid-block
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1.5">
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {state.status === 'loading' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : state.status === 'error' ? (
            <AlertTriangle className="h-3 w-3" />
          ) : (
            <ImageIcon className="h-3 w-3" />
          )}
          {state.status === 'loading'
            ? 'Rendering diagram'
            : state.status === 'error'
              ? 'Diagram unavailable'
              : 'Diagram'}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
          onClick={() => setShowSource((value) => !value)}
        >
          <Code2 className="h-3 w-3" />
          {showSource ? 'Diagram' : 'Source'}
        </Button>
      </div>

      {showSource ? (
        sourceNode
      ) : state.status === 'ready' ? (
        <div
          role="img"
          aria-label="Mermaid diagram"
          className="overflow-auto custom-scrollbar p-2 [&_svg]:mx-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: state.svg }}
        />
      ) : state.status === 'error' ? (
        <div className="space-y-2 p-2">
          <p className="text-xs text-muted-foreground">
            Diagram could not be rendered; showing its source
          </p>
          {sourceNode}
        </div>
      ) : (
        <div className="flex h-20 items-center justify-center text-xs text-muted-foreground">
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          Rendering diagram…
        </div>
      )}
    </div>
  );
}
