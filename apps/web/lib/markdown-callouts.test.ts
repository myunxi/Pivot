import { describe, expect, it } from 'vitest';
import {
  calloutTypeFromClassName,
  markdownCallouts,
} from '@/lib/markdown-callouts';

type Node = Record<string, unknown>;

const text = (value: string): Node => ({ type: 'text', value });
const element = (
  tagName: string,
  children: Node[],
  properties: Record<string, unknown> = {},
): Node => ({ type: 'element', tagName, properties, children });
const root = (children: Node[]): { type: 'root'; children: Node[] } => ({
  type: 'root',
  children,
});
const p = (...children: Node[]): Node => element('p', children);
const blockquote = (children: Node[]): Node => element('blockquote', children);

function run(tree: { type: 'root'; children: Node[] }): void {
  markdownCallouts()(tree as never);
}

function propertiesOf(node: Node): Record<string, unknown> {
  return node.properties as Record<string, unknown>;
}

describe('calloutTypeFromClassName', () => {
  it('recognizes every type', () => {
    for (const type of ['note', 'tip', 'important', 'warning', 'caution']) {
      expect(calloutTypeFromClassName(`markdown-callout-${type}`)).toBe(type);
    }
  });

  it('accepts an array of classes', () => {
    expect(
      calloutTypeFromClassName(['markdown-callout', 'markdown-callout-warning']),
    ).toBe('warning');
  });

  it('returns null for unrelated classes', () => {
    expect(calloutTypeFromClassName('foo bar')).toBeNull();
    expect(calloutTypeFromClassName(undefined)).toBeNull();
  });
});

describe('markdownCallouts', () => {
  it('tags a blockquote and removes the marker', () => {
    const quote = blockquote([p(text('[!NOTE]\nThis is a note.'))]);
    run(root([quote]));
    expect((quote.properties as Record<string, unknown>).className).toEqual([
      'markdown-callout',
      'markdown-callout-note',
    ]);
    const paragraph = (quote.children as Node[])[0];
    expect((paragraph.children as Node[])[0]).toMatchObject({ value: 'This is a note.' });
  });

  it('keeps an existing class list', () => {
    const quote = blockquote([
      p(text('[!WARNING]')),
    ]);
    quote.properties = { className: ['custom'] };
    run(root([quote]));
    expect(propertiesOf(quote).className).toEqual([
      'custom',
      'markdown-callout',
      'markdown-callout-warning',
    ]);
  });

  it('drops the paragraph when the marker was its only content', () => {
    const quote = blockquote([p(text('[!TIP]'))]);
    run(root([quote]));
    expect(quote.children).toEqual([]);
  });

  it('leaves a normal blockquote untouched', () => {
    const quote = blockquote([p(text('Just a quote.'))]);
    run(root([quote]));
    expect(quote.properties).toEqual({});
    expect((quote.children as Node[])[0]).toMatchObject({
      type: 'element',
      tagName: 'p',
    });
  });

  it('is case-insensitive', () => {
    const quote = blockquote([p(text('[!Caution]\nCareful.'))]);
    run(root([quote]));
    expect(calloutTypeFromClassName(propertiesOf(quote).className)).toBe('caution');
  });

  it('ignores a marker that is not at the start of the paragraph', () => {
    const quote = blockquote([p(text('Text [!NOTE]'))]);
    run(root([quote]));
    expect(quote.properties).toEqual({});
  });
});
