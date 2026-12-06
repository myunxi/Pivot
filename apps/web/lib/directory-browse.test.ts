import { beforeEach, describe, expect, it, vi } from 'vitest';

const callRpc = vi.fn();
vi.mock('@/lib/ws-client', () => ({
  getRpcClient: () => ({ callRpc }),
  RpcError: class RpcError extends Error {
    readonly code: string;
    constructor(code: string) {
      super(`rpc call failed: ${code}`);
      this.name = 'RpcError';
      this.code = code;
    }
  },
}));

import {
  browseStartPath,
  describeDirectoryError,
  machineSupportsDirectoryBrowse,
  parentDirectory,
  pathSegments,
  rpcCreateDirectory,
  rpcListDirectories,
} from '@/lib/directory-browse';
import { RpcError } from '@/lib/ws-client';

describe('machineSupportsDirectoryBrowse', () => {
  it('reads capabilities from metadata', () => {
    expect(
      machineSupportsDirectoryBrowse({ metadata: { capabilities: ['directory-browse'] } }),
    ).toBe(true);
  });

  it('reads capabilities from machine_metadata', () => {
    expect(
      machineSupportsDirectoryBrowse({
        machine_metadata: { capabilities: ['directory-browse'] },
      }),
    ).toBe(true);
  });

  it('returns false for an older daemon', () => {
    expect(machineSupportsDirectoryBrowse({ metadata: { capabilities: ['pty'] } })).toBe(
      false,
    );
    expect(machineSupportsDirectoryBrowse({})).toBe(false);
  });
});

describe('browseStartPath', () => {
  it('prefers the configured path', () => {
    expect(browseStartPath(' /work ', '/Users/me')).toBe('/work');
  });

  it('falls back to the machine home', () => {
    expect(browseStartPath(null, '/Users/me')).toBe('/Users/me');
  });

  it('falls back to ~ with no home', () => {
    expect(browseStartPath(undefined, null)).toBe('~');
  });
});

describe('pathSegments', () => {
  it('splits an absolute path', () => {
    expect(pathSegments('/Users/me/code')).toEqual([
      { name: '/', path: '/' },
      { name: 'Users', path: '/Users' },
      { name: 'me', path: '/Users/me' },
      { name: 'code', path: '/Users/me/code' },
    ]);
  });

  it('keeps ~ as the root segment', () => {
    expect(pathSegments('~/code/pivot')).toEqual([
      { name: '~', path: '~' },
      { name: 'code', path: '~/code' },
      { name: 'pivot', path: '~/code/pivot' },
    ]);
  });

  it('returns no segments for an empty path', () => {
    expect(pathSegments('')).toEqual([]);
  });
});

describe('parentDirectory', () => {
  it('walks up from home', () => {
    expect(parentDirectory('~/code')).toBe('~');
    expect(parentDirectory('/Users/me')).toBe('/Users');
  });

  it('returns null at a root', () => {
    expect(parentDirectory('/')).toBeNull();
    expect(parentDirectory('~')).toBeNull();
  });

  it('ignores trailing slashes', () => {
    expect(parentDirectory('/Users/me/')).toBe('/Users');
  });
});

describe('describeDirectoryError', () => {
  it('explains the no_handler upgrade path', () => {
    const message = describeDirectoryError(new RpcError('no_handler'));
    expect(message).toContain('too old');
    expect(message).toContain('Update');
  });

  it('maps daemon error codes', () => {
    expect(describeDirectoryError(new RpcError('permission_denied'))).toContain(
      'Permission denied',
    );
    expect(describeDirectoryError({ code: 'exists' })).toContain('already exists');
  });

  it('falls back for unknown errors', () => {
    expect(describeDirectoryError(new Error('boom'))).toBe(
      'Could not browse folders. Try again.',
    );
  });
});

describe('rpcListDirectories', () => {
  beforeEach(() => callRpc.mockReset());

  it('calls list-directories and validates the response', async () => {
    callRpc.mockResolvedValue({
      path: '/work',
      parent: '/',
      home: '/Users/me',
      entries: [{ name: 'src', path: '/work/src' }, { nope: true }],
    });
    await expect(rpcListDirectories('m1', '/work')).resolves.toEqual({
      path: '/work',
      parent: '/',
      home: '/Users/me',
      entries: [{ name: 'src', path: '/work/src' }],
    });
    expect(callRpc).toHaveBeenCalledWith('m1', 'list-directories', { path: '/work' });
  });

  it('turns an error result into RpcError', async () => {
    callRpc.mockResolvedValue({ error: 'path_not_found' });
    await expect(rpcListDirectories('m1', '/gone')).rejects.toMatchObject({
      code: 'path_not_found',
    });
  });

  it('rejects a malformed listing', async () => {
    callRpc.mockResolvedValue({ path: '/work' });
    await expect(rpcListDirectories('m1', '/work')).rejects.toThrow(
      'invalid directory listing',
    );
  });
});

describe('rpcCreateDirectory', () => {
  beforeEach(() => callRpc.mockReset());

  it('calls create-directory and returns the new path', async () => {
    callRpc.mockResolvedValue({ path: '/work/new' });
    await expect(rpcCreateDirectory('m1', '/work', 'new')).resolves.toEqual({
      path: '/work/new',
    });
    expect(callRpc).toHaveBeenCalledWith('m1', 'create-directory', {
      parent: '/work',
      name: 'new',
    });
  });

  it('surfaces invalid_name', async () => {
    callRpc.mockResolvedValue({ error: { code: 'invalid_name' } });
    await expect(rpcCreateDirectory('m1', '/work', '..')).rejects.toMatchObject({
      code: 'invalid_name',
    });
  });
});
