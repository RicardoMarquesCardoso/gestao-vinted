// Promoções recebidas automaticamente de outra app (ex.: a app do Ricardo que tira as listas de LEGO
// em promoção no Continente e no El Corte Inglés).
//
// COMO CHEGAM: a outra app chama a função receber_promocao do Supabase (ver supabase/schema.sql)
// com o código secreto definicoes.token_promocoes. Cada promoção fica em definicoes.promocoes
// (as 7 mais recentes de cada loja, a primeira é a mais nova), no formato Promocao abaixo.
// A loja compara-se sem acentos nem maiúsculas (chaveLoja; no Supabase, chave_loja).
//
// O QUE A VINTEDUO FAZ: ao abrir, o Painel mostra a lista mais recente de cada loja, se for nova
// (dos últimos 7 dias, ou ainda válida) e não dispensada, com quantos sets compensam; tocar abre o
// Vale a pena? → Promoção da loja já preenchido.
// Uma promoção pode ser dispensada do Painel (fica em definicoes.promocoes_vistas).

import { diasEntre } from './calc';
import { extrairItens } from './avaliar';
import type { Definicao } from './types';

export const CHAVE_PROMOCOES = 'promocoes';
export const CHAVE_PROMOCOES_VISTAS = 'promocoes_vistas';
export const CHAVE_TOKEN_PROMOCOES = 'token_promocoes';
/** Durante quantos dias uma promoção sem data de fim aparece no Painel. */
export const DIAS_PROMOCAO_NOVA = 7;

/**
 * Desconto extra por defeito em cada loja (%), para promoções que a lista não mostra e valem para
 * tudo: ex.: o Continente dá 10% em cartão. Aplica-se sobre o preço final de cada set e pode
 * mudar-se no ecrã quando houver uma promoção melhor (pedido do Ricardo).
 */
export const EXTRA_POR_LOJA: Record<string, number> = { continente: 10, 'el corte ingles': 0 };

/**
 * Nome da loja sem acentos, maiúsculas nem espaços nas pontas ("El Corte Inglés" → "el corte ingles").
 * Fica escrita à parte de propósito: tem de dar sempre o mesmo que a função SQL chave_loja.
 */
export const chaveLoja = (loja: string) => loja.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** true se os dois nomes são a mesma loja. */
export const mesmaLoja = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && chaveLoja(a) === chaveLoja(b);

/** Desconto extra por defeito de uma loja, em fração (Continente → 0,1). */
export const extraPadrao = (loja: string | null | undefined) => (loja ? (EXTRA_POR_LOJA[chaveLoja(loja)] ?? 0) / 100 : 0);

/** Lojas com listas recebidas e a lista mais recente de cada uma (a mais recente primeiro). */
export function lojasRecebidas(defs: Definicao[]): { loja: string; ultima: Promocao }[] {
  const vistas = new Map<string, { loja: string; ultima: Promocao }>();
  for (const p of promocoesRecebidas(defs)) if (!vistas.has(chaveLoja(p.loja))) vistas.set(chaveLoja(p.loja), { loja: p.loja, ultima: p });
  return [...vistas.values()];
}

export interface Promocao {
  id: string;
  recebida: string; // data e hora (ISO)
  loja: string;
  /** A lista em texto livre, como se colava na app. */
  texto?: string;
  /** % de desconto sobre o PVP (ex.: 25), quando é igual para todos os sets. */
  desconto?: number;
  /**
   * Ou a lista arrumada, um item por set:
   *   set      n.º do set (obrigatório)
   *   pvp      preço original na loja, em € (opcional; senão usa-se o PVP da Brickset)
   *   preco    preço final, já com desconto, em € (opcional)
   *   desconto desconto em %, ex.: 30 (opcional; usado se não houver preço final)
   *   url      endereço da página do produto na loja (opcional; o nome do set na lista passa a ser
   *            um link para lá, pedido do Ricardo a 29/11/2026)
   */
  itens?: {
    set?: string | number;
    pvp?: number | string | null;
    preco?: number | string | null;
    desconto?: number | string | null;
    url?: string | null;
  }[];
  valida_ate?: string;
}

const valor = <T,>(defs: Definicao[], chave: string, padrao: T): T => (defs.find((d) => d.chave === chave)?.valor as unknown as T) ?? padrao;

/** Promoções recebidas, das mais recentes para as mais antigas. */
export const promocoesRecebidas = (defs: Definicao[]): Promocao[] => {
  const v = valor<unknown>(defs, CHAVE_PROMOCOES, []);
  return Array.isArray(v) ? (v as Promocao[]).filter((p) => p && p.id && p.loja) : [];
};

/** Ids das promoções dispensadas do Painel. */
export const promocoesVistas = (defs: Definicao[]): string[] => {
  const v = valor<unknown>(defs, CHAVE_PROMOCOES_VISTAS, []);
  return Array.isArray(v) ? (v as string[]) : [];
};

/**
 * Promoções a mostrar no Painel: a lista mais recente de cada loja (as anteriores da mesma loja já não
 * contam, pedido do Ricardo a 28/11/2026), se ainda for válida (ou recebida há até 7 dias) e não
 * tiver sido dispensada.
 */
export function promocoesNovas(defs: Definicao[], hoje: string): Promocao[] {
  const vistas = new Set(promocoesVistas(defs));
  return lojasRecebidas(defs).map((x) => x.ultima).filter(
    (p) => !vistas.has(p.id) && (p.valida_ate ? p.valida_ate >= hoje : diasEntre(p.recebida.slice(0, 10), hoje) <= DIAS_PROMOCAO_NOVA),
  );
}

/** Desconto da promoção em fração (25 → 0,25), ou 0 se não tiver. */
export const descontoDe = (p: Promocao) => (typeof p.desconto === 'number' && p.desconto > 0 ? Math.min(p.desconto, 90) / 100 : 0);

/** Número de um campo que pode vir como texto ("63,74", "30%"); null se não for um número > 0. */
const numero = (v: unknown): number | null => {
  const x = typeof v === 'string' ? Number(v.replace('%', '').replace(',', '.').trim()) : v;
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null;
};

/**
 * O endereço da página do produto na loja, se for um link web válido (http/https, até 1000 carateres).
 * Qualquer outra coisa (texto, "javascript:…", endereços estranhos) é ignorada: a lista vem de outra app.
 */
export function urlLoja(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.length > 1000) return null;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Sets, preços finais, descontos, PVP da loja e link da loja de uma promoção: os da lista arrumada (itens) e os encontrados
 * no texto. Os itens têm prioridade (são exatos); o texto completa o que faltar.
 * Os descontos vêm em fração (30% → 0,3).
 */
export function setsDaPromocao(
  p: Promocao,
  existe: (n: string) => boolean,
): {
  sets: string[];
  precos: Record<string, number | null>;
  descontos: Record<string, number | null>;
  pvps: Record<string, number | null>;
  urls: Record<string, string | null>;
} {
  const urls: Record<string, string | null> = {};
  const precos: Record<string, number | null> = {};
  const descontos: Record<string, number | null> = {};
  const pvps: Record<string, number | null> = {};
  const sets: string[] = [];
  for (const i of p.itens ?? []) {
    const n = String(i?.set ?? '').trim().replace(/-\d+$/, '');
    if (!/^\d{3,7}$/.test(n) || sets.includes(n)) continue;
    sets.push(n);
    precos[n] = numero(i.preco);
    pvps[n] = numero(i.pvp);
    urls[n] = urlLoja(i.url);
    const d = numero(i.desconto);
    descontos[n] = d !== null && d <= 90 ? d / 100 : null;
  }
  for (const i of extrairItens(p.texto ?? '', existe)) {
    if (!sets.includes(i.set)) {
      sets.push(i.set);
      precos[i.set] = null;
      descontos[i.set] = null;
      pvps[i.set] = null;
      urls[i.set] = null;
    }
    if (precos[i.set] === null) precos[i.set] = i.preco;
    if (descontos[i.set] === null) descontos[i.set] = i.desconto;
  }
  return { sets, precos, descontos, pvps, urls };
}
