// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectoryBrowsePanel } from '@/components/dashboard/directory-browse-panel';

afterEach(cleanup);

const baseProps = {
  path: '/Users/me/projects',
  parent: '/Users/me',
  home: '/Users/me',
  entries: [
    { name: 'alpha', path: '/Users/me/projects/alpha' },
    { name: 'beta', path: '/Users/me/projects/beta' },
  ],
  loading: false,
  error: null,
  onNavigate: () => {},
  onSelect: () => {},
  onCreate: async () => null,
};

describe('DirectoryBrowsePanel', () => {
  it('lists subfolders and navigates on click', () => {
    const onNavigate = vi.fn();
    render(<DirectoryBrowsePanel {...baseProps} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByText('beta'));
    expect(onNavigate).toHaveBeenCalledWith('/Users/me/projects/beta');
  });

  it('shows a breadcrumb back to each ancestor', () => {
    const onNavigate = vi.fn();
    render(<DirectoryBrowsePanel {...baseProps} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByText('projects'));
    expect(onNavigate).toHaveBeenCalledWith('/Users/me/projects');
    fireEvent.click(screen.getByText('/'));
    expect(onNavigate).toHaveBeenCalledWith('/');
  });

  it('navigates to the parent, and disables Up at a root', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DirectoryBrowsePanel {...baseProps} onNavigate={onNavigate} />,
    );
    fireEvent.click(screen.getByLabelText('Parent folder'));
    expect(onNavigate).toHaveBeenCalledWith('/Users/me');

    rerender(
      <DirectoryBrowsePanel
        {...baseProps}
        path="/"
        parent={null}
        home={null}
        onNavigate={onNavigate}
      />,
    );
    expect((screen.getByLabelText('Parent folder') as HTMLButtonElement).disabled).toBe(true);
  });

  it('submits the current folder', () => {
    const onSelect = vi.fn();
    render(<DirectoryBrowsePanel {...baseProps} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('Use this folder'));
    expect(onSelect).toHaveBeenCalledWith('/Users/me/projects');
  });

  it('creates a folder and surfaces the returned error inline', async () => {
    const onCreate = vi.fn(async () => 'A folder with that name already exists.');
    render(<DirectoryBrowsePanel {...baseProps} onCreate={onCreate} />);
    fireEvent.click(screen.getByText('New folder'));
    fireEvent.change(screen.getByPlaceholderText('Folder name'), {
      target: { value: 'gamma' },
    });
    fireEvent.click(screen.getByText('Create'));
    await waitFor(() =>
      expect(screen.getByText('A folder with that name already exists.')).toBeTruthy(),
    );
    expect(onCreate).toHaveBeenCalledWith('gamma');
  });

  it('closes the inline form after a successful create', async () => {
    const onCreate = vi.fn(async () => null);
    render(<DirectoryBrowsePanel {...baseProps} onCreate={onCreate} />);
    fireEvent.click(screen.getByText('New folder'));
    fireEvent.change(screen.getByPlaceholderText('Folder name'), {
      target: { value: 'gamma' },
    });
    fireEvent.click(screen.getByText('Create'));
    await waitFor(() => expect(screen.queryByPlaceholderText('Folder name')).toBeNull());
  });
});
