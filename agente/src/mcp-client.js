const protocol = '2026-07-28';
const capabilities = { elicitation: { form: {} } };

export class McpClient {
  constructor(url) { this.url = url; this.id = 1; }
  async request(method, params = {}, name, traceparent) {
    const id = this.id++;
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': protocol, 'Mcp-Method': method };
    if (name) headers['Mcp-Name'] = name;
    const meta = { 'io.modelcontextprotocol/protocolVersion': protocol, 'io.modelcontextprotocol/clientCapabilities': capabilities };
    if (traceparent) meta.traceparent = traceparent;
    const response = await fetch(this.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta: meta } }) });
    const value = await response.json();
    if (value.error) throw new Error(value.error.message);
    return value.result;
  }
  tools(traceparent) { return this.request('tools/list', {}, undefined, traceparent); }
  resource(uri, traceparent) { return this.request('resources/read', { uri }, uri, traceparent); }
  call(name, arguments_, extra = {}) {
    const params = { name, arguments: arguments_ };
    if (extra.inputResponses) params.inputResponses = extra.inputResponses;
    if (extra.requestState) params.requestState = extra.requestState;
    return this.request('tools/call', params, name, extra.traceparent);
  }
}

export const resultText = (result) => (result?.content || []).map((part) => part.text || '').join(' ');
