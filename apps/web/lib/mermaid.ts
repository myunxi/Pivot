/**
 * Mermaid rendering for the markdown `pre` renderer.
 *
 * Mermaid is ~1 MB, so it is imported lazily the first time a diagram is
 * encountered. After rendering, node labels are repainted for contrast: the
 * dark theme can keep a light node fill whose default label color is
 * unreadable.
 */

import { createElement, isValidElement, type ReactNode } from 'react';

export const MERMAID_LANGUAGE = 'mermaid';

type MermaidTheme = 'default' | 'dark';

const DARK_TEXT = '#111827';
const LIGHT_TEXT = '#f8fafc';
const LUMINANCE_THRESHOLD = 0.55;

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) {
    return textOf((node.props as { children?: ReactNode }).children);
  }
  return '';
}

function classNameOf(node: ReactNode): string {
  if (!isValidElement(node)) return '';
  const raw = (node.props as { className?: unknown }).className;
  return typeof raw === 'string' ? raw : '';
}

/** Source of the first `language-mermaid` code block inside a `<pre>`. */
export function mermaidSource(children: ReactNode): string | null {
  const found: string[] = [];

  const search = (node: ReactNode): void => {
    if (found.length > 0) return;
    if (Array.isArray(node)) {
      node.forEach(search);
      return;
    }
    if (!isValidElement(node)) return;
    const className = classNameOf(node);
    if (node.type === 'code' && /(?:^|\s)language-mermaid(?:\s|$)/.test(className)) {
      found.push(textOf((node.props as { children?: ReactNode }).children));
      return;
    }
    search((node.props as { children?: ReactNode }).children);
  };

  search(children);
  const source = (found[0] ?? '').trim();
  return source === '' ? null : source;
}

/** Parse `#rgb`, `#rrggbb`, `rgb()`/`rgba()` into channels. */
export function parseCssColor(value: string | null | undefined): [number, number, number] | null {
  if (!value) return null;
  const input = value.trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(input);
  if (short) {
    return short[1].split('').map((part) => parseInt(part + part, 16)) as [
      number,
      number,
      number,
    ];
  }
  const long = /^#([0-9a-f]{6})$/.exec(input);
  if (long) {
    return [
      parseInt(long[1].slice(0, 2), 16),
      parseInt(long[1].slice(2, 4), 16),
      parseInt(long[1].slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(input);
  if (rgb) {
    const channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    if (channels.every((channel) => channel >= 0 && channel <= 255)) {
      return channels as [number, number, number];
    }
  }
  return null;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Dark or light label color for a fill, by WCAG luminance. */
export function readableTextColor(fill: string): string | null {
  const rgb = parseCssColor(fill);
  if (!rgb) return null;
  return relativeLuminance(rgb) >= LUMINANCE_THRESHOLD ? DARK_TEXT : LIGHT_TEXT;
}

export function documentIsDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function fillOf(element: Element): string | null {
  let current: Element | null = element;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const styleFill = (current as HTMLElement).style?.fill;
    if (styleFill) return styleFill;
    const attributeFill = current.getAttribute('fill');
    if (attributeFill && attributeFill !== 'none') return attributeFill;
    current = current.parentElement;
  }
  return null;
}

/** Repaint diagram labels so light fills stay readable. */
export function paintReadableLabels(svg: Element): void {
  const nodes = svg.querySelectorAll('.nodeLabel, .label, text');
  for (const node of Array.from(nodes)) {
    const fill = fillOf(node);
    if (!fill) continue;
    const color = readableTextColor(fill);
    if (!color) continue;
    node.setAttribute('fill', color);
    const style = (node as HTMLElement).style;
    if (style) style.color = color;
  }
}

/** Render a diagram to SVG markup. Throws on a Mermaid parse error. */
export async function renderMermaid(
  id: string,
  source: string,
  theme: MermaidTheme,
): Promise<string> {
  const mermaid = (await import('mermaid')).default;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme,
    fontFamily: 'var(--font-geist-sans), system-ui, sans-serif',
  });
  const { svg } = await mermaid.render(id, source);
  if (typeof document === 'undefined') return svg;
  const host = document.createElement('div');
  host.innerHTML = svg;
  const element = host.querySelector('svg');
  if (!element) return svg;
  paintReadableLabels(element);
  return element.outerHTML;
}

/** Helper for tests and callers that already have a React element to wrap. */
export function mermaidCodeElement(source: string): ReactNode {
  return createElement('code', { className: `language-${MERMAID_LANGUAGE}` }, source);
}
