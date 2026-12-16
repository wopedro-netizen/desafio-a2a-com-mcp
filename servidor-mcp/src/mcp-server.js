import { McpServer } from '@modelcontextprotocol/server';
import { politicaTexto } from './domain.js';
import { registerTools } from './tools.js';

export function createServer(codec) {
  const server = new McpServer(
    { name: 'hill-valley-salas', version: '1.0.0' },
    { requestState: { verify: (state, context) => codec.verify(state, context) } },
  );
  registerTools(server, codec);
  server.registerResource('politica-de-uso', 'politica://uso', { mimeType: 'text/markdown' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'text/markdown', text: politicaTexto }],
  }));
  return server;
}
