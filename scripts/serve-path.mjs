import { join, sep } from 'node:path';

// Maps a request URL to a file inside root, or null. With HOST=0.0.0.0 the server is
// reachable from the home network, so it never leaves root (an encoded backslash used
// to reach sibling folders such as dawn-survivor-art) and never serves dot paths
// (.git, .gitignore). A malformed URL is a 404, not a crash.
export function resolveRequestPath(root, rawUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\\') || pathname.includes('\0')) return null;
  const parts = pathname.split('/').filter(Boolean);
  if (parts.some((part) => part.startsWith('.'))) return null;
  const base = root.endsWith(sep) ? root : root + sep;
  const file = join(base, ...(parts.length ? parts : ['index.html']));
  return file.startsWith(base) ? file : null;
}
