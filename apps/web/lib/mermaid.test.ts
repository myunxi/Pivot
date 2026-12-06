// @vitest-environment jsdom
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const render = vi.fn();
const initialize = vi.fn();
vi.mock('mermaid', () => ({
  default: { initialize, render },
}));

import {
  MERMAID_LANGUAGE,
  documentIsDark,
  mermaidSource,
  paintReadableLabels,
  parseCssColor,
  readableTextColor,
  relativeLuminance,
  renderMermaid,
} from '@/lib/mermaid';

const pre = (...children: React.ReactNode[]) => createElement('pre', null, ...children);
const code = (className: string, value: string) =>
  createElement('code', { className }, value);

describe('MERMAID_LANGUAGE', () => {
  it('is mermaid', () => {
    expect(MERMAID_LANGUAGE).toBe('mermaid');
  });
});

describe('mermaidSource', () => {
  it('extracts the code text from a mermaid pre block', () => {
    expect(mermaidSource(pre(code('language-mermaid', 'graph TD; A-->B')))).toBe(
      'graph TD; A-->B',
    );
  });

  it('returns null for another language', () => {
    expect(mermaidSource(pre(code('language-ts', 'const a = 1')))).toBeNull();
  });

  it('returns null when there is no code element', () => {
    expect(mermaidSource(pre('plain text'))).toBeNull();
  });

  it('returns null for an empty diagram', () => {
    expect(mermaidSource(pre(code('language-mermaid', '   ')))).toBeNull();
  });

  it('collects text from nested spans', () => {
    const nested = createElement(
      'code',
      { className: 'language-mermaid' },
      createElement('span', null, 'graph TD;'),
      createElement('span', null, ' A-->B'),
    );
    expect(mermaidSource(pre(nested))).toBe('graph TD; A-->B');
  });
});

describe('parseCssColor', () => {
  it('parses #rgb', () => {
    expect(parseCssColor('#fff')).toEqual([255, 255, 255]);
  });

  it('parses #rrggbb', () => {
    expect(parseCssColor('#112233')).toEqual([17, 34, 51]);
  });

  it('parses rgb() and rgba()', () => {
    expect(parseCssColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseCssColor('rgba(255, 0, 0, 0.5)')).toEqual([255, 0, 0]);
  });

  it('rejects unsupported values', () => {
    expect(parseCssColor('url(#gradient)')).toBeNull();
    expect(parseCssColor('rgb(300, 0, 0)')).toBeNull();
    expect(parseCssColor(null)).toBeNull();
  });
});

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(relativeLuminance([255, 255, 255])).toBe(1);
  });
});

describe('readableTextColor', () => {
  it('uses dark text on a light fill', () => {
    expect(readableTextColor('#fef08a')).toBe('#111827');
  });

  it('uses light text on a dark fill', () => {
    expect(readableTextColor('#1e293b')).toBe('#f8fafc');
  });
});

describe('documentIsDark', () => {
  it('reads the html class', () => {
    document.documentElement.classList.remove('dark');
    expect(documentIsDark()).toBe(false);
    document.documentElement.classList.add('dark');
    expect(documentIsDark()).toBe(true);
    document.documentElement.classList.remove('dark');
  });
});

describe('paintReadableLabels', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('repaints labels based on their node fill', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('fill', '#fef08a');
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('class', 'nodeLabel');
    label.textContent = 'Node';
    group.appendChild(label);
    svg.appendChild(group);
    document.body.appendChild(svg);

    paintReadableLabels(svg);
    expect(label.getAttribute('fill')).toBe('#111827');
  });

  it('leaves labels with an unknown fill untouched', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('class', 'label');
    label.textContent = 'Node';
    svg.appendChild(label);
    paintReadableLabels(svg);
    expect(label.getAttribute('fill')).toBeNull();
  });
});

describe('renderMermaid', () => {
  beforeEach(() => {
    initialize.mockReset();
    render.mockReset();
  });

  it('renders with strict security and returns painted svg', async () => {
    render.mockResolvedValue({
      svg: '<svg><g fill="#1e293b"><text class="nodeLabel">A</text></g></svg>',
    });
    const svg = await renderMermaid('diagram-1', 'graph TD; A-->B', 'dark');
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({ startOnLoad: false, securityLevel: 'strict', theme: 'dark' }),
    );
    expect(render).toHaveBeenCalledWith('diagram-1', 'graph TD; A-->B');
    expect(svg).toContain('fill="#f8fafc"');
  });
});
