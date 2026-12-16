const TTL = 600;

export async function criarCodec() {
  const secret = process.env.REQUEST_STATE_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('REQUEST_STATE_SECRET deve conter no minimo 32 bytes');
  }
  const { createRequestStateCodec } = await import('@modelcontextprotocol/server');
  return createRequestStateCodec({ key: secret, ttlSeconds: TTL });
}
