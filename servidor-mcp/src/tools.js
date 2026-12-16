import * as z from 'zod';
import { inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { alternativas, consultar, listar, reservar, semAlternativas } from './domain.js';

const choiceKey = 'escolha_de_sala';
const ok = (value) => ({ resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const fail = (message) => ({ resultType: 'complete', isError: true, content: [{ type: 'text', text: message }] });

export function registerTools(server, codec) {
  const room = z.object({ id: z.string(), nome: z.string(), capacidade: z.number(), recursos: z.array(z.string()) });
  server.registerTool('listar_salas', {
    description: 'Lista as salas disponiveis.', inputSchema: z.object({}), outputSchema: z.object({ salas: z.array(room) }),
  }, async () => ok(listar()));
  server.registerTool('consultar_disponibilidade', {
    description: 'Consulta conflitos de uma sala.',
    inputSchema: z.object({ sala: z.string(), inicio: z.string(), fim: z.string() }),
    outputSchema: z.object({ sala: z.string(), livre: z.boolean(), conflitos: z.array(z.object({ id: z.string(), inicio: z.string(), fim: z.string(), responsavel: z.string() })) }),
  }, async ({ sala, inicio, fim }) => { const result = consultar(sala, inicio, fim); return result.erro ? fail(result.erro) : ok(result.valor); });
  server.registerTool('reservar_sala', {
    description: 'Reserva uma sala e solicita alternativa em caso de conflito.',
    inputSchema: z.object({ sala: z.string(), inicio: z.string(), fim: z.string(), responsavel: z.string() }),
    outputSchema: z.object({ reserva: z.string().nullable().optional(), reservado: z.boolean(), sala: z.string().nullable().optional(), inicio: z.string().nullable().optional(), fim: z.string().nullable().optional(), responsavel: z.string().nullable().optional(), politica: z.string().nullable().optional(), motivo: z.string().nullable().optional() }),
  }, async (args, context) => {
    const sealed = context.mcpReq.requestState();
    if (sealed) {
      const response = inputResponse(context.mcpReq.inputResponses, sealed.chave);
      if (response.kind === 'elicit' && ['decline', 'cancel'].includes(response.action)) return ok({ reserva: null, reservado: false, sala: null, inicio: null, fim: null, responsavel: null, politica: null, motivo: 'recusado' });
      const selected = response.kind === 'elicit' && response.action === 'accept' ? response.content?.sala : null;
      if (!selected || !sealed.alternativas.includes(selected)) return fail('Escolha invalida');
      const result = reservar(selected, sealed.inicio, sealed.fim, sealed.responsavel);
      return result.erro || result.conflito ? fail(result.erro || semAlternativas()) : ok(result.valor);
    }
    const result = reservar(args.sala, args.inicio, args.fim, args.responsavel);
    if (result.erro) return fail(result.erro);
    if (!result.conflito) return ok(result.valor);
    const options = alternativas(args.sala, args.inicio, args.fim);
    if (!options.length) return fail(semAlternativas());
    const requestState = await codec.mint({ ...args, alternativas: options, chave: choiceKey });
    return inputRequired({ inputRequests: { [choiceKey]: inputRequired.elicit({
      message: 'A sala pedida esta ocupada nesse intervalo. Escolha uma alternativa.',
      requestedSchema: { type: 'object', properties: { sala: { type: 'string', enum: options } }, required: ['sala'] },
    }) }, requestState });
  });
}
