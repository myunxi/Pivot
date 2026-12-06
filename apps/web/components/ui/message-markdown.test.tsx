// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MessageMarkdown } from '@/components/ui/message-markdown';

afterEach(cleanup);

function paragraph(container: HTMLElement): HTMLParagraphElement {
  const p = container.querySelector('p');
  if (!p) throw new Error('missing paragraph');
  return p;
}

describe('MessageMarkdown conclusion heading', () => {
  it('promotes a leading conclusion label', () => {
    const { container } = render(
      <MessageMarkdown>{'**结论：** 完成了升级。'}</MessageMarkdown>,
    );
    expect(paragraph(container).className).toContain('text-[1.08rem]');
  });

  it('can be suppressed for earlier conclusions in a turn', () => {
    const { container } = render(
      <MessageMarkdown promoteConclusionHeading={false}>
        {'**结论：** 中间结论。'}
      </MessageMarkdown>,
    );
    expect(paragraph(container).className).not.toContain('text-[1.08rem]');
  });

  it('does not promote prose that merely starts with 结论', () => {
    const { container } = render(
      <MessageMarkdown>{'**结论不一致** 的地方需要复核。'}</MessageMarkdown>,
    );
    expect(paragraph(container).className).not.toContain('text-[1.08rem]');
  });
});

describe('MessageMarkdown callouts', () => {
  it('renders a GitHub warning alert as a callout', () => {
    const { container } = render(
      <MessageMarkdown>{'> [!WARNING]\n> 这一步会删除数据。'}</MessageMarkdown>,
    );
    const callout = container.querySelector('[data-callout="warning"]');
    expect(callout).toBeTruthy();
    expect(callout?.textContent).toContain('风险');
    expect(callout?.textContent).toContain('这一步会删除数据。');
    expect(callout?.textContent).not.toContain('[!WARNING]');
  });

  it('leaves a normal blockquote alone', () => {
    const { container } = render(
      <MessageMarkdown>{'> 普通引用。'}</MessageMarkdown>,
    );
    expect(container.querySelector('[data-callout]')).toBeNull();
    expect(container.querySelector('blockquote')?.textContent).toContain('普通引用。');
  });
});
