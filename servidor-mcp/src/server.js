import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer } from './mcp-server.js';
import { criarCodec } from './request-state.js';

const port = Number(process.env.MCP_PORT || 7301);
const readBody = async (req) => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks); };
const codec = await criarCodec();
const handler = createMcpHandler(() => createServer(codec), { legacy: 'reject', responseMode: 'json' });

http.createServer(async (req, res) => {
  if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
  const raw = await readBody(req);
  try {
    const value = JSON.parse(raw);
    process.stderr.write(`[mcp] method=${value.method} id=${value.id} traceparent=${value.params?._meta?.traceparent || ''}\n`);
  } catch {}
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(',') : value);
  const response = await handler.fetch(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers, body: raw }));
  res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => process.stderr.write(`[mcp] http://localhost:${port}/mcp\n`));
