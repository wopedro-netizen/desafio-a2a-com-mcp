import http from 'node:http';
import * as z from 'zod';
import { McpServer, createMcpHandler, inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { alternativas, consultar, listar, politicaTexto, reservar, semAlternativas } from './domain.js';
import { criarCodec } from './request-state.js';

const port = Number(process.env.MCP_PORT || 7301);
const text = (value) => [{ type: 'text', text: JSON.stringify(value) }];
const ok = (value) => ({ resultType: 'complete', content: text(value), structuredContent: value });
const fail = (message) => ({ resultType: 'complete', isError: true, content: [{ type: 'text', text: message }] });
const choiceKey = 'escolha_de_sala';

function build(codec) {
  const server = new McpServer(
    { name: 'hill-valley-salas', version: '1.0.0' },
    { requestState: { verify: (state, context) => codec.verify(state, context) } },
  );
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
      if (response.kind === 'elicit' && ['decline', 'cancel'].includes(response.action)) {
        return ok({ reserva: null, reservado: false, sala: null, inicio: null, fim: null, responsavel: null, politica: null, motivo: 'recusado' });
      }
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
    return inputRequired({
      inputRequests: { [choiceKey]: inputRequired.elicit({
        message: 'A sala pedida esta ocupada nesse intervalo. Escolha uma alternativa.',
        requestedSchema: { type: 'object', properties: { sala: { type: 'string', enum: options } }, required: ['sala'] },
      }) },
      requestState,
    });
  });
  server.registerResource('politica-de-uso', 'politica://uso', { mimeType: 'text/markdown' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'text/markdown', text: politicaTexto }],
  }));
  return server;
}

const body = async (req) => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks); };
const codec = await criarCodec();
const handler = createMcpHandler(() => build(codec), { legacy: 'reject', responseMode: 'json' });
http.createServer(async (req, res) => {
  if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
  const raw = await body(req);
  try { const value = JSON.parse(raw); process.stderr.write(`[mcp] method=${value.method} id=${value.id} traceparent=${value.params?._meta?.traceparent || ''}\n`); } catch {}
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(',') : value);
  const response = await handler.fetch(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers, body: raw }));
  res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => process.stderr.write(`[mcp] http://localhost:${port}/mcp\n`));
