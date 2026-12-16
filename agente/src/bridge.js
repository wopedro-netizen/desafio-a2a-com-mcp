import { parseChoice, parseReservation } from './command-parser.js';
import { resultText } from './mcp-client.js';

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

export function createBridge({ mcp, store, policyVersion }) {
  const fail = (task, text) => { store.clearPause(task.id); return store.setStatus(task, 'TASK_STATE_FAILED', text); };
  const elicitation = (result) => {
    const key = Object.keys(result.inputRequests || {})[0];
    const field = result.inputRequests?.[key]?.params?.requestedSchema?.properties?.sala || {};
    return { key, options: field.enum || (field.const ? [field.const] : []) };
  };
  function pause(task, result, args, traceparent) {
    const request = elicitation(result);
    if (!request.key || !request.options.length || !result.requestState) return fail(task, 'Resposta input_required invalida');
    store.savePause(task.id, { ...request, args, requestState: result.requestState, traceparent });
    return store.setStatus(task, 'TASK_STATE_INPUT_REQUIRED', `alternativas: ${request.options.join(', ')}`);
  }
  function complete(task, result) {
    const value = result.structuredContent;
    store.addArtifact(task, { reserva: value.reserva, sala: value.sala, inicio: value.inicio, fim: value.fim, responsavel: value.responsavel, politica: policyVersion });
    store.clearPause(task.id);
    return store.setStatus(task, 'TASK_STATE_COMPLETED', `Reserva ${value.reserva} confirmada.`);
  }
  async function start(task, args, traceparent) {
    store.setStatus(task, 'TASK_STATE_WORKING');
    try {
      const result = await mcp.call('reservar_sala', args, { traceparent });
      if (result.resultType === 'input_required') return pause(task, result, args, traceparent);
      if (result.isError) return fail(task, resultText(result));
      return complete(task, result);
    } catch (error) { return fail(task, error.message); }
  }
  async function resume(task, choice, traceparent) {
    const pending = store.getPause(task.id);
    if (!pending) return fail(task, 'Task sem pausa associada');
    if (choice !== 'recusar' && !pending.options.includes(choice)) return store.setStatus(task, 'TASK_STATE_INPUT_REQUIRED', `alternativas: ${pending.options.join(', ')}`);
    const response = choice === 'recusar' ? { action: 'decline' } : { action: 'accept', content: { sala: choice } };
    try {
      const taskTraceparent = traceparent || pending.traceparent;
      const result = await mcp.call('reservar_sala', pending.args, { inputResponses: { [pending.key]: response }, requestState: pending.requestState, traceparent: taskTraceparent });
      if (result.isError) return fail(task, resultText(result));
      if (choice === 'recusar') { store.clearPause(task.id); return store.setStatus(task, 'TASK_STATE_CANCELED', 'Reserva recusada.'); }
      if (result.resultType === 'input_required') return pause(task, result, pending.args, taskTraceparent);
      return complete(task, result);
    } catch (error) { return fail(task, error.message); }
  }
  return {
    async sendMessage(id, params, traceparent) {
      const input = params?.message;
      const text = (input?.parts || []).map((part) => part.text || '').join(' ').trim();
      if (!input || !text) return rpcError(id, -32602, 'Mensagem invalida');
      if (input.taskId) {
        const task = store.get(input.taskId);
        if (!task) return rpcError(id, -32602, 'Task nao encontrada');
        if (store.isTerminal(task)) return rpcError(id, -32602, 'Task em estado terminal');
        store.addUserMessage(task, text);
        await resume(task, parseChoice(text), traceparent);
        return { jsonrpc: '2.0', id, result: { task } };
      }
      const task = store.create(text);
      const args = parseReservation(text);
      if (!args) fail(task, 'Pedido invalido'); else await start(task, args, traceparent);
      return { jsonrpc: '2.0', id, result: { task } };
    },
    getTask(id, params) {
      const task = store.get(params?.id);
      return task ? { jsonrpc: '2.0', id, result: { task } } : rpcError(id, -32602, 'Task nao encontrada');
    },
  };
}
