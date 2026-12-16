import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const salas = JSON.parse(fs.readFileSync(path.join(root, 'dados', 'salas.json'), 'utf8'));
const reservas = JSON.parse(fs.readFileSync(path.join(root, 'dados', 'reservas.json'), 'utf8'));
export const politicaTexto = fs.readFileSync(path.join(root, 'dados', 'politica-de-uso.md'), 'utf8');
export const politica = /^versao:\s*(\S+)/m.exec(politicaTexto)?.[1];
let proximoId = Math.max(...reservas.map((r) => Number(r.id.split('-')[1]))) + 1;

const mensagens = {
  janela: 'Fora da janela de uso: a politica permite reservas entre 08:00 e 20:00',
  duracao: 'Duracao acima do limite: a politica permite no maximo 2 horas',
  intervalo: 'Intervalo invalido: fim deve ser posterior a inicio',
  alternativas: 'Sem alternativas disponiveis no intervalo',
};

const sala = (id) => salas.find((item) => item.id === id);
const instante = (iso) => { const value = Date.parse(iso); return Number.isNaN(value) ? null : value; };
const minutos = (iso) => { const match = /T(\d{2}):(\d{2})/.exec(iso); return match ? +match[1] * 60 + +match[2] : null; };

export function validar(salaId, inicio, fim) {
  if (!sala(salaId)) return `Sala inexistente: ${salaId}`;
  const a = instante(inicio); const b = instante(fim);
  if (a === null || b === null || b <= a) return mensagens.intervalo;
  const mi = minutos(inicio); const mf = minutos(fim);
  if (mi === null || mf === null || mi < 480 || mf > 1200) return mensagens.janela;
  if (b - a > 7_200_000) return mensagens.duracao;
  return null;
}

export function conflitos(salaId, inicio, fim) {
  const a = instante(inicio); const b = instante(fim);
  return reservas.filter((r) => r.sala === salaId && a < instante(r.fim) && b > instante(r.inicio));
}

export function listar() { return { salas: salas.map((item) => ({ ...item })) }; }

export function consultar(salaId, inicio, fim) {
  const erro = validar(salaId, inicio, fim);
  if (erro) return { erro };
  const encontrados = conflitos(salaId, inicio, fim).map(({ id, inicio: i, fim: f, responsavel }) => ({ id, inicio: i, fim: f, responsavel }));
  return { valor: { sala: salaId, livre: encontrados.length === 0, conflitos: encontrados } };
}

export function alternativas(salaId, inicio, fim) {
  const original = sala(salaId);
  return salas.filter((item) => item.id !== salaId && item.capacidade >= original.capacidade)
    .filter((item) => conflitos(item.id, inicio, fim).length === 0)
    .sort((a, b) => a.capacidade - b.capacidade || a.id.localeCompare(b.id))
    .slice(0, 3).map((item) => item.id);
}

export function reservar(salaId, inicio, fim, responsavel) {
  const erro = validar(salaId, inicio, fim);
  if (erro) return { erro };
  if (conflitos(salaId, inicio, fim).length) return { conflito: true };
  const id = `res-${String(proximoId++).padStart(4, '0')}`;
  reservas.push({ id, sala: salaId, inicio, fim, responsavel });
  return { valor: { reserva: id, reservado: true, sala: salaId, inicio, fim, responsavel, politica, motivo: null } };
}

export function semAlternativas() { return mensagens.alternativas; }
