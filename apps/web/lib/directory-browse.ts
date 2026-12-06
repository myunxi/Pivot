/**
 * Directory browsing over the daemon RPC.
 *
 * The daemon advertises a `directory-browse` capability; an older daemon does
 * not, and the UI must hide the browser instead of failing every click with
 * `no_handler`.
 */

import { getRpcClient, RpcError } from '@/lib/ws-client';

export interface DirectoryEntry {
  name: string;
  path: string;
}

export interface DirectoryListing {
  path: string;
  parent: string | null;
  home: string | null;
  entries: DirectoryEntry[];
}

export interface MachineCapabilities {
  metadata?: unknown;
  machine_metadata?: unknown;
}

function capabilitiesOf(machine: MachineCapabilities): unknown[] {
  for (const source of [machine.metadata, machine.machine_metadata]) {
    if (!source || typeof source !== 'object') continue;
    const capabilities = (source as Record<string, unknown>).capabilities;
    if (Array.isArray(capabilities)) return capabilities;
  }
  return [];
}

export function machineSupportsDirectoryBrowse(machine: MachineCapabilities): boolean {
  return capabilitiesOf(machine).includes('directory-browse');
}

function rpcErrorCode(error: unknown): string | null {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const code = (error as Record<string, unknown>).code;
    if (typeof code === 'string') return code;
  }
  return null;
}

function throwRpcError(result: Record<string, unknown>): string | null {
  if (!('error' in result) || result.error == null) return null;
  const code = rpcErrorCode(result.error) ?? 'rpc_failed';
  throw new RpcError(code);
}

function parseEntry(value: unknown): DirectoryEntry | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.name !== 'string' || typeof record.path !== 'string') return null;
  return { name: record.name, path: record.path };
}

function parseListing(result: Record<string, unknown>): DirectoryListing {
  const error = throwRpcError(result);
  if (error) throw new RpcError(error);
  if (typeof result.path !== 'string' || !Array.isArray(result.entries)) {
    throw new Error('invalid directory listing');
  }
  const entries: DirectoryEntry[] = [];
  for (const raw of result.entries) {
    const entry = parseEntry(raw);
    if (entry) entries.push(entry);
  }
  return {
    path: result.path,
    parent: typeof result.parent === 'string' ? result.parent : null,
    home: typeof result.home === 'string' ? result.home : null,
    entries,
  };
}

export async function rpcListDirectories(
  machineId: string,
  path: string,
): Promise<DirectoryListing> {
  const result = await getRpcClient(machineId).callRpc(machineId, 'list-directories', {
    path,
  });
  return parseListing(result);
}

export async function rpcCreateDirectory(
  machineId: string,
  parent: string,
  name: string,
): Promise<{ path: string }> {
  const result = await getRpcClient(machineId).callRpc(machineId, 'create-directory', {
    parent,
    name,
  });
  const error = throwRpcError(result);
  if (error) throw new RpcError(error);
  return { path: typeof result.path === 'string' ? result.path : parent };
}

/** Start browsing at the configured path, then the machine home, then `~`. */
export function browseStartPath(value: string | null | undefined, homeDir: string | null): string {
  const configured = value?.trim();
  if (configured) return configured;
  const home = homeDir?.trim();
  if (home) return home;
  return '~';
}

export interface PathSegment {
  name: string;
  path: string;
}

/** Breadcrumb segments from the filesystem root (or home) to `path`. */
export function pathSegments(path: string): PathSegment[] {
  if (!path) return [];
  const normalized = path.replace(/\\/g, '/');
  const segments: PathSegment[] = [];
  let rest = normalized;

  const drive = /^([A-Za-z]:)\//.exec(normalized);
  if (drive) {
    rest = normalized.slice(drive[0].length);
    segments.push({ name: drive[1], path: `${drive[1]}\\` });
  } else if (normalized.startsWith('/')) {
    rest = normalized.replace(/^\/+/, '');
    segments.push({ name: '/', path: '/' });
  } else if (normalized === '~' || normalized.startsWith('~/')) {
    rest = normalized.slice(1).replace(/^\/+/, '');
    segments.push({ name: '~', path: '~' });
  }

  const separator = drive ? '\\' : '/';
  let current = segments[0]?.path ?? '';
  for (const name of rest.split('/').filter(Boolean)) {
    const needsSeparator = current !== '' && !current.endsWith('/') && !current.endsWith('\\');
    current = `${current}${needsSeparator ? separator : ''}${name}`;
    segments.push({ name, path: current });
  }
  return segments;
}

/** Parent folder for the picker's "up" action; null at a root. */
export function parentDirectory(path: string): string | null {
  const trimmed = path.trim().replace(/[\\/]+$/, '');
  if (!trimmed || trimmed === '~' || trimmed === '/' || /^[A-Za-z]:$/.test(trimmed)) {
    return null;
  }
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (index < 0) return null;
  if (index === 0) return '/';
  const parent = trimmed.slice(0, index);
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`;
  return parent;
}

const DIRECTORY_ERROR_MESSAGES: Record<string, string> = {
  path_not_found: 'That folder no longer exists.',
  not_a_directory: 'That path is not a folder.',
  permission_denied: 'Permission denied for that folder.',
  invalid_name: 'Folder names cannot be empty, "." or "..", or contain a path separator.',
  exists: 'A folder with that name already exists.',
  target_disconnected: 'That machine is offline. Reconnect it and try again.',
  not_connected: 'Not connected to that machine. Try again in a moment.',
  timeout: 'The machine did not respond. Try again.',
  no_handler:
    "This machine's agent is too old to browse folders. Update the agent on that machine, then try again.",
};

/** Human-readable text for an RPC failure. */
export function describeDirectoryError(error: unknown): string {
  const code =
    error instanceof RpcError
      ? error.code
      : rpcErrorCode(error) ??
        (error instanceof Error ? 'rpc_failed' : 'rpc_failed');
  return DIRECTORY_ERROR_MESSAGES[code] ?? 'Could not browse folders. Try again.';
}
