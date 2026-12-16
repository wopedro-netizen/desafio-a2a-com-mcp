export function createAgentCard(publicUrl) {
  return {
    name: 'Agente de Reservas Hill Valley',
    description: 'Reserva salas de reuniao.',
    version: '1.0.0',
    supportedInterfaces: [{ url: `${publicUrl}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [{ id: 'reservar-sala', name: 'Reservar sala', description: 'Reserva uma sala e oferece alternativas.', tags: ['salas'], inputModes: ['text/plain'], outputModes: ['text/plain'] }],
  };
}
