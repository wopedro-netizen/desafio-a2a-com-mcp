# A Ponte: agente A2A com MCP por dentro

Implementação determinística do desafio, com servidor MCP e agente A2A v1.0 em processos separados.

## Como rodar

Requisitos: Node.js 20+ e Python 3.10+.

```bash
npm install
python3 -c "import secrets; print(secrets.token_hex(32))"
export REQUEST_STATE_SECRET='<valor-gerado>'
```

No PowerShell, use `$env:REQUEST_STATE_SECRET='<valor-gerado>'`.

Suba cada processo em um terminal:

```bash
npm run start:mcp
npm run start:agente
```

Em um terceiro terminal, com os processos recém-iniciados:

```bash
python3 validador/validar.py --agente http://localhost:7300 --mcp http://localhost:7301
```

Testes unitários e de continuidade do `requestState` após reinício do MCP:

```bash
npm test
```

## Onde a ponte acontece

Em `agente/src/bridge.js`, `start()` converte o `input_required` do MCP em `TASK_STATE_INPUT_REQUIRED` por meio de `pause()`. A pausa privada fica no `task-store.js`, separada da representação pública da Task, com o `requestState`, a chave e as alternativas. Na continuação, `resume()` envia o mesmo estado opaco e a mesma chave em `inputResponses`; o `mcp-client.js` gera um novo id JSON-RPC. O agente nunca interpreta nem expõe o estado selado.

## Decisões técnicas

### Arquitetura voltada à manutenção

O projeto separa protocolo, orquestração e domínio para que mudanças futuras tenham impacto localizado:

- `servidor-mcp/src/server.js` contém somente o transporte HTTP.
- `mcp-server.js` monta o servidor, as capabilities e o resource.
- `tools.js` registra schemas e implementa o ciclo MRTR.
- `domain.js` concentra dados, política, conflitos, alternativas e reservas.
- `request-state.js` isola a configuração de integridade e expiração.
- `agente/src/server.js` contém apenas inicialização e adaptação HTTP/JSON-RPC.
- `bridge.js` implementa exclusivamente a máquina de estados e a ponte MCP↔A2A.
- `task-store.js` separa Tasks públicas das pausas privadas.
- `command-parser.js`, `agent-card.js` e `mcp-client.js` isolam contratos que podem evoluir independentemente.

Essa divisão evita que alterações no transporte, no formato A2A ou nas regras das salas exijam reescrever o processo inteiro. Os módulos recebem suas dependências explicitamente quando isso melhora testabilidade, como ocorre com a ponte, o cliente MCP e o armazenamento de Tasks.

### Proteção do `requestState`

O codec oficial de `@modelcontextprotocol/server` 2.5.0 protege a integridade com a chave externa `REQUEST_STATE_SECRET`. O token vale 600 segundos, carrega o pedido original, a chave da elicitation e as alternativas e continua válido após reinício do MCP com o mesmo segredo. O retry usa os valores selados, impedindo que argumentos adulterados tomem efeito. `tests/restart.mjs` cobre explicitamente o reinício.

### Estado e privacidade

Tasks públicas e pausas privadas vivem em mapas diferentes, indexados por `taskId`. O `requestState` nunca faz parte do objeto público serializado pelo A2A. Reservas permanecem em memória no servidor, conforme o escopo. Tasks e reservas não precisam sobreviver ao reinício de seus processos.

### Descoberta, política e rastreamento

Antes de atender, o agente descobre `reservar_sala` com `tools/list`, lê `politica://uso` e extrai a versão usada no artifact. O `traceparent` recebido no A2A é propagado ao MCP; durante uma pausa, o trace fica ligado à Task e é reutilizado se a continuação não repetir o header.

### Testabilidade e evolução

`tests/unit.mjs` verifica parser, Agent Card, regras essenciais e a separação entre estado público e privado. `tests/restart.mjs` sobe processos reais e confirma o retry após reinício. O validador oficial continua sendo o teste de conformidade ponta a ponta. Os scripts `npm run check`, `npm test` e o validador formam uma sequência curta para regressões futuras.

### Restrições deliberadas

Não há LLM, banco, ORM, sessão de protocolo ou streaming. São exclusões do desafio, não atalhos arquiteturais. As dependências estão travadas em `package.json` e `package-lock.json`.

## Estrutura

```text
agente/src/
├── agent-card.js
├── bridge.js
├── command-parser.js
├── mcp-client.js
├── server.js
└── task-store.js
servidor-mcp/src/
├── domain.js
├── mcp-server.js
├── request-state.js
├── server.js
└── tools.js
tests/
├── restart.mjs
└── unit.mjs
```

## Saída do validador

```text
trace-id desta execucao: dbc0e55dc8d84697ebdd83052c83b4ea
procure esse valor no stderr do servidor MCP para conferir a propagacao do traceparent.

PASS 01 tools/list traz as tres tools
PASS 02 toda tool tem inputSchema de objeto
PASS 03 listar_salas devolve structuredContent e o mesmo JSON em texto
PASS 04 _meta sem protocolVersion devolve -32602 e HTTP 400
PASS 05 _meta sem clientCapabilities devolve -32602 e HTTP 400
PASS 06 tool inexistente e recusada, por -32602 ou por isError
PASS 07 resources/read de politica://uso devolve a politica
PASS 08 resources/read de URI inexistente devolve -32602
PASS 09 sala inexistente devolve isError com a mensagem exata
PASS 10 fora da janela devolve isError com a mensagem exata
PASS 11 duracao acima de 2h devolve isError com a mensagem exata
PASS 12 intervalo invertido devolve isError com a mensagem exata
PASS 13 conflito devolve input_required com inputRequests e requestState
PASS 14 a elicitation e form mode e oferece as alternativas na ordem certa
PASS 15 conflito sem a capability elicitation devolve -32021 e HTTP 400
PASS 16 retry com inputResponses e requestState conclui a reserva
PASS 17 requestState adulterado e rejeitado com -32602
PASS 18 argumentos adulterados no retry nao tomam efeito
PASS 19 recusa conclui sem reservar e sem isError
PASS 20 conflito sem alternativa possivel devolve isError com a mensagem exata

PASS 21 agent card responde 200 no well-known com JSON
PASS 22 o card declara a interface JSON-RPC com url e versao 1.0
PASS 23 o card declara a skill reservar-sala
PASS 24 SendMessage com sala livre conclui a Task
PASS 25 o artifact chama reserva e traz a versao da politica
PASS 26 GetTask devolve id, contextId e estado corrente
PASS 27 SendMessage com sala ocupada pausa a Task
PASS 28 a Task pausada lista as alternativas na ordem certa
PASS 29 escolha fora do enum mantem a Task pausada
PASS 30 a continuacao conclui a Task na sala escolhida
PASS 31 SendMessage em Task terminal e recusado
PASS 32 a recusa termina a Task em CANCELED
PASS 33 duas Tasks pausadas ao mesmo tempo concluem cada uma com a sua reserva
PASS 34 nenhuma resposta A2A carrega o requestState
PASS 35 sala inexistente termina a Task em FAILED com a mensagem da tool
PASS 36 o agente e deterministico: o mesmo pedido produz a mesma pausa

resumo: 36 passaram, 0 falharam, de 36 verificacoes
```
