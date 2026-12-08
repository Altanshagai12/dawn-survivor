import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRequestPath } from './serve-path.mjs';

const root = normalize(join(fileURLToPath(new URL('.', import.meta.url)), '..'));
const port = Number(process.env.PORT || 4173);
// Only this computer by default; HOST=0.0.0.0 opens it to the home network so a phone
// on the same Wi-Fi can play it.
const host = process.env.HOST || '127.0.0.1';
const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function addresses() {
  if (host !== '0.0.0.0') return [host];
  const lan = Object.values(networkInterfaces()).flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
  return ['127.0.0.1', ...lan];
}

const server = createServer((request, response) => {
  const file = resolveRequestPath(root, request.url || '/');
  if (!file || !isFile(file)) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': types[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  createReadStream(file).on('error', () => response.destroy()).pipe(response);
});

server.on('error', (error) => {
  process.stderr.write(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Stop the other server or set PORT.\n`
    : `${error.message}\n`);
  process.exit(1);
});

server.listen(port, host, () => {
  for (const address of addresses()) {
    process.stdout.write(`Dawn Survivor: http://${address}:${port}/?lang=mn\n`);
  }
});
