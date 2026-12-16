import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const port = 7311;
const url = `http://localhost:${port}/mcp`;
const secret = crypto.randomBytes(32).toString('hex');
let nextId = 1;
let server;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function start() {
  server = spawn(process.execPath, ['servidor-mcp/src/server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, MCP_PORT: String(port), REQUEST_STATE_SECRET: secret },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  server.kill();
  await new Promise((resolve) => server.once('exit', resolve));
}
async function ready() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(url, { method: 'POST', headers: headers('tools/list'), body: JSON.stringify(request('tools/list', {})) });
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error('Servidor MCP nao iniciou');
}
function headers(method, name) {
  return { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...(name ? { 'Mcp-Name': name } : {}) };
}
function request(method, params) {
  return { jsonrpc: '2.0', id: nextId++, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } } } } };
}
async function call(params) {
  const response = await fetch(url, { method: 'POST', headers: headers('tools/call', 'reservar_sala'), body: JSON.stringify(request('tools/call', params)) });
  return response.json();
}

try {
  start();
  await ready();
  const args = { sala: 'sala-garagem', inicio: '2026-11-03T14:00:00-03:00', fim: '2026-11-03T15:00:00-03:00', responsavel: 'Restart' };
  const paused = await call({ name: 'reservar_sala', arguments: args });
  const key = Object.keys(paused.result.inputRequests)[0];
  const state = paused.result.requestState;
  assert.equal(paused.result.resultType, 'input_required');
  await stop();
  start();
  await ready();
  const resumed = await call({ name: 'reservar_sala', arguments: args, inputResponses: { [key]: { action: 'accept', content: { sala: 'sala-mirante' } } }, requestState: state });
  assert.equal(resumed.result.resultType, 'complete');
  assert.equal(resumed.result.structuredContent.sala, 'sala-mirante');
  console.log('PASS requestState continua valido apos reinicio do MCP');
} finally {
  await stop();
}
