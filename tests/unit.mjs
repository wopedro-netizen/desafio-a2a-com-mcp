import assert from 'node:assert/strict';
import test from 'node:test';
import { parseChoice, parseReservation } from '../agente/src/command-parser.js';
import { createAgentCard } from '../agente/src/agent-card.js';
import { createTaskStore } from '../agente/src/task-store.js';
import { alternativas, consultar, listar, validar } from '../servidor-mcp/src/domain.js';

test('parser aceita somente o contrato fixo de reserva', () => {
  assert.deepEqual(parseReservation('reservar sala=sala-porao inicio=2026-11-03T09:00:00-03:00 fim=2026-11-03T10:00:00-03:00 responsavel=Doc Brown'), {
    sala: 'sala-porao', inicio: '2026-11-03T09:00:00-03:00', fim: '2026-11-03T10:00:00-03:00', responsavel: 'Doc Brown',
  });
  assert.equal(parseReservation('reserve qualquer sala'), null);
  assert.equal(parseChoice('escolha=sala-fusca'), 'sala-fusca');
});

test('store separa pausa privada da representacao publica da Task', () => {
  const store = createTaskStore();
  const task = store.create('pedido');
  store.savePause(task.id, { requestState: 'segredo-opaco' });
  assert.equal(JSON.stringify(task).includes('segredo-opaco'), false);
  assert.equal(store.getPause(task.id).requestState, 'segredo-opaco');
  store.setStatus(task, 'TASK_STATE_COMPLETED', 'ok');
  assert.equal(store.isTerminal(task), true);
});

test('card publica A2A v1.0 e a skill obrigatoria', () => {
  const card = createAgentCard('http://localhost:7300');
  assert.equal(card.supportedInterfaces[0].protocolVersion, '1.0');
  assert.equal(card.skills[0].id, 'reservar-sala');
});

test('dominio preserva dados e regras do desafio', () => {
  assert.equal(listar().salas.length, 5);
  assert.equal(validar('sala-inexistente', '2026-11-03T09:00:00-03:00', '2026-11-03T10:00:00-03:00'), 'Sala inexistente: sala-inexistente');
  assert.equal(consultar('sala-garagem', '2026-11-03T14:00:00-03:00', '2026-11-03T15:00:00-03:00').valor.livre, false);
  assert.deepEqual(alternativas('sala-garagem', '2026-11-03T14:00:00-03:00', '2026-11-03T15:00:00-03:00'), ['sala-fusca', 'sala-mirante']);
});
