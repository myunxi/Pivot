// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const renderMermaid = vi.fn();
const documentIsDark = vi.fn(() => false);
vi.mock('@/lib/mermaid', () => ({
  renderMermaid: (...args: unknown[]) => renderMermaid(...args),
  documentIsDark: () => documentIsDark(),
}));

import { MermaidBlock } from '@/components/ui/mermaid-block';

describe('MermaidBlock', () => {
  afterEach(cleanup);

  beforeEach(() => {
    renderMermaid.mockReset();
    documentIsDark.mockReturnValue(false);
  });

  it('renders the diagram once Mermaid resolves', async () => {
    renderMermaid.mockResolvedValue('<svg><text>graph</text></svg>');
    const { container } = render(<MermaidBlock source="graph TD; A-->B" />);

    expect(screen.getByText('Rendering diagram')).toBeTruthy();
    const image = await screen.findByRole('img', { name: 'Mermaid diagram' });
    expect(image.querySelector('svg')).toBeTruthy();
    expect(container.querySelector('[data-mermaid-block]')).toBeTruthy();
  });

  it('toggles to the source view', async () => {
    renderMermaid.mockResolvedValue('<svg></svg>');
    render(<MermaidBlock source="graph TD; A-->B" />);
    await screen.findByRole('img');

    fireEvent.click(screen.getByRole('button', { name: /source/i }));
    expect(screen.getByText('graph TD; A-->B')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('falls back to source when rendering fails', async () => {
    renderMermaid.mockRejectedValue(new Error('parse error'));
    render(<MermaidBlock source="not a diagram" />);

    expect(
      await screen.findByText('Diagram could not be rendered; showing its source'),
    ).toBeTruthy();
    expect(screen.getByText('not a diagram')).toBeTruthy();
    expect(screen.getByText('Diagram unavailable')).toBeTruthy();
  });

  it('re-renders when the html theme class changes', async () => {
    renderMermaid.mockResolvedValue('<svg></svg>');
    render(<MermaidBlock source="graph TD" />);
    await screen.findByRole('img');
    expect(renderMermaid).toHaveBeenCalledWith(
      expect.stringContaining('light'),
      'graph TD',
      'default',
    );

    documentIsDark.mockReturnValue(true);
    document.documentElement.classList.add('dark');
    await vi.waitFor(() => {
      expect(renderMermaid).toHaveBeenCalledWith(
        expect.stringContaining('dark'),
        'graph TD',
        'dark',
      );
    });
    document.documentElement.classList.remove('dark');
  });
});
