import http from 'node:http';
import { createAgentCard } from './agent-card.js';
import { createBridge } from './bridge.js';
import { McpClient } from './mcp-client.js';
import { createTaskStore } from './task-store.js';

const port = Number(process.env.AGENT_PORT || 7300);
const publicUrl = process.env.AGENT_PUBLIC_URL || `http://localhost:${port}`;
const mcp = new McpClient(process.env.MCP_URL || 'http://localhost:7301/mcp');

async function discoverHost() {
  let discovery;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { discovery = await mcp.tools(); break; } catch { await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  if (!(discovery?.tools || []).some((tool) => tool.name === 'reservar_sala')) throw new Error('Tool reservar_sala nao descoberta');
  const resource = await mcp.resource('politica://uso');
  const policyVersion = /^versao:\s*(\S+)/m.exec(resource.contents?.[0]?.text || '')?.[1];
  if (!policyVersion) throw new Error('Politica invalida');
  return policyVersion;
}

const policyVersion = await discoverHost();
const bridge = createBridge({ mcp, store: createTaskStore(), policyVersion });
const card = createAgentCard(publicUrl);
const readBody = async (req) => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks).toString(); };
const sendJson = (res, status, value) => {
  const data = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
  res.end(data);
};

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/.well-known/agent-card.json') return sendJson(res, 200, card);
  if (req.method !== 'POST' || req.url !== '/a2a') return sendJson(res, 404, { error: 'not found' });
  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalido' } }); }
  let response;
  if (body.method === 'SendMessage') response = await bridge.sendMessage(body.id, body.params, req.headers.traceparent);
  else if (body.method === 'GetTask') response = bridge.getTask(body.id, body.params);
  else response = { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Metodo desconhecido' } };
  return sendJson(res, 200, response);
}).listen(port, () => process.stderr.write(`[agente] http://localhost:${port}/a2a\n`));
