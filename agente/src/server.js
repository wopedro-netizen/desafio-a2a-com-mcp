import http from 'node:http';
import crypto from 'node:crypto';
import { McpClient, resultText } from './mcp-client.js';

const port = Number(process.env.AGENT_PORT || 7300);
const publicUrl = process.env.AGENT_PUBLIC_URL || `http://localhost:${port}`;
const mcp = new McpClient(process.env.MCP_URL || 'http://localhost:7301/mcp');
const tasks = new Map();
const pauses = new Map();
const terminal = new Set(['TASK_STATE_COMPLETED', 'TASK_STATE_CANCELED', 'TASK_STATE_FAILED']);
let policyVersion;
const id = (prefix) => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;
const now = () => new Date().toISOString();

const message = (role, text, task) => ({ messageId: id('msg'), role, parts: [{ text }], ...(task ? { taskId: task.id, contextId: task.contextId } : {}) });
const setStatus = (task, state, text) => {
  task.status = { state, ...(text ? { message: message('ROLE_AGENT', text, task) } : {}), timestamp: now() };
  if (task.status.message) task.history.push(task.status.message);
  return task;
};
const fail = (task, text) => { pauses.delete(task.id); return setStatus(task, 'TASK_STATE_FAILED', text); };
const parseRequest = (text) => { const match = /^reservar\s+sala=(\S+)\s+inicio=(\S+)\s+fim=(\S+)\s+responsavel=(.+)$/.exec(text.trim()); return match && { sala: match[1], inicio: match[2], fim: match[3], responsavel: match[4].trim() }; };
const parseChoice = (text) => /^escolha=(.+)$/.exec(text.trim())?.[1]?.trim();
const elicitation = (result) => {
  const key = Object.keys(result.inputRequests || {})[0];
  const field = result.inputRequests?.[key]?.params?.requestedSchema?.properties?.sala || {};
  return { key, options: field.enum || (field.const ? [field.const] : []) };
};

function pause(task, result, args, traceparent) {
  const request = elicitation(result);
  if (!request.key || !request.options.length || !result.requestState) return fail(task, 'Resposta input_required invalida');
  pauses.set(task.id, { ...request, args, requestState: result.requestState, traceparent });
  return setStatus(task, 'TASK_STATE_INPUT_REQUIRED', `alternativas: ${request.options.join(', ')}`);
}
function complete(task, result) {
  const value = result.structuredContent;
  task.artifacts.push({ artifactId: id('artifact'), name: 'reserva', parts: [{ text: JSON.stringify({ reserva: value.reserva, sala: value.sala, inicio: value.inicio, fim: value.fim, responsavel: value.responsavel, politica: policyVersion }) }] });
  pauses.delete(task.id);
  return setStatus(task, 'TASK_STATE_COMPLETED', `Reserva ${value.reserva} confirmada.`);
}
async function start(task, args, traceparent) {
  setStatus(task, 'TASK_STATE_WORKING');
  try {
    const result = await mcp.call('reservar_sala', args, { traceparent });
    if (result.resultType === 'input_required') return pause(task, result, args, traceparent);
    if (result.isError) return fail(task, resultText(result));
    return complete(task, result);
  } catch (error) { return fail(task, error.message); }
}
async function resume(task, choice, traceparent) {
  const pending = pauses.get(task.id);
  if (!pending) return fail(task, 'Task sem pausa associada');
  if (choice !== 'recusar' && !pending.options.includes(choice)) return setStatus(task, 'TASK_STATE_INPUT_REQUIRED', `alternativas: ${pending.options.join(', ')}`);
  const response = choice === 'recusar' ? { action: 'decline' } : { action: 'accept', content: { sala: choice } };
  try {
    const taskTraceparent = traceparent || pending.traceparent;
    const result = await mcp.call('reservar_sala', pending.args, { inputResponses: { [pending.key]: response }, requestState: pending.requestState, traceparent: taskTraceparent });
    if (result.isError) return fail(task, resultText(result));
    if (choice === 'recusar') { pauses.delete(task.id); return setStatus(task, 'TASK_STATE_CANCELED', 'Reserva recusada.'); }
    if (result.resultType === 'input_required') return pause(task, result, pending.args, taskTraceparent);
    return complete(task, result);
  } catch (error) { return fail(task, error.message); }
}

async function sendMessage(rpcId, params, traceparent) {
  const input = params?.message;
  const text = (input?.parts || []).map((part) => part.text || '').join(' ').trim();
  if (!input || !text) return { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Mensagem invalida' } };
  if (input.taskId) {
    const task = tasks.get(input.taskId);
    if (!task) return { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Task nao encontrada' } };
    if (terminal.has(task.status.state)) return { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Task em estado terminal' } };
    task.history.push(message('ROLE_USER', text, task));
    await resume(task, parseChoice(text), traceparent);
    return { jsonrpc: '2.0', id: rpcId, result: { task } };
  }
  const task = { id: id('task'), contextId: id('context'), status: { state: 'TASK_STATE_SUBMITTED' }, history: [message('ROLE_USER', text)], artifacts: [] };
  tasks.set(task.id, task);
  const args = parseRequest(text);
  if (!args) fail(task, 'Pedido invalido'); else await start(task, args, traceparent);
  return { jsonrpc: '2.0', id: rpcId, result: { task } };
}

const card = { name: 'Agente de Reservas Hill Valley', description: 'Reserva salas de reuniao.', version: '1.0.0', supportedInterfaces: [{ url: `${publicUrl}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false }, defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'], skills: [{ id: 'reservar-sala', name: 'Reservar sala', description: 'Reserva uma sala e oferece alternativas.', tags: ['salas'], inputModes: ['text/plain'], outputModes: ['text/plain'] }] };
const read = async (req) => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks).toString(); };
const json = (res, status, value) => { const data = JSON.stringify(value); res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }); res.end(data); };

let discovery;
for (let attempt = 0; attempt < 60; attempt++) { try { discovery = await mcp.tools(); break; } catch { await new Promise((resolve) => setTimeout(resolve, 250)); } }
if (!(discovery?.tools || []).some((tool) => tool.name === 'reservar_sala')) throw new Error('Tool reservar_sala nao descoberta');
const resource = await mcp.resource('politica://uso');
policyVersion = /^versao:\s*(\S+)/m.exec(resource.contents?.[0]?.text || '')?.[1];
if (!policyVersion) throw new Error('Politica invalida');

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/.well-known/agent-card.json') return json(res, 200, card);
  if (req.method !== 'POST' || req.url !== '/a2a') return json(res, 404, { error: 'not found' });
  let body; try { body = JSON.parse(await read(req)); } catch { return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalido' } }); }
  let response;
  if (body.method === 'SendMessage') response = await sendMessage(body.id, body.params, req.headers.traceparent);
  else if (body.method === 'GetTask') { const task = tasks.get(body.params?.id); response = task ? { jsonrpc: '2.0', id: body.id, result: { task } } : { jsonrpc: '2.0', id: body.id, error: { code: -32602, message: 'Task nao encontrada' } }; }
  else response = { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Metodo desconhecido' } };
  return json(res, 200, response);
}).listen(port, () => process.stderr.write(`[agente] http://localhost:${port}/a2a\n`));
