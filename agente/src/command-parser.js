export function parseReservation(text) {
  const match = /^reservar\s+sala=(\S+)\s+inicio=(\S+)\s+fim=(\S+)\s+responsavel=(.+)$/.exec(text.trim());
  return match ? { sala: match[1], inicio: match[2], fim: match[3], responsavel: match[4].trim() } : null;
}

export function parseChoice(text) {
  return /^escolha=(.+)$/.exec(text.trim())?.[1]?.trim() ?? null;
}
