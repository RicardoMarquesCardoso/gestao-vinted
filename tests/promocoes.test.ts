// Testes das promoções recebidas de outra app (src/lib/promocoes.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chaveLoja, descontoDe, extraPadrao, lojasRecebidas, mesmaLoja, promocoesNovas, setsDaPromocao } from '../src/lib/promocoes.ts';
import type { Promocao } from '../src/lib/promocoes.ts';

const existe = (n: string) => ['75375', '42151', '10280'].includes(n);

test('sets, preços e descontos: itens arrumados primeiro, texto completa', () => {
  const p: Promocao = {
    id: '1', recebida: '2026-10-30T10:00:00Z', loja: 'Continente',
    itens: [{ set: '75375-1', preco: '63,74' }, { set: 42151, desconto: '30%' }],
    texto: 'LEGO 42151 Bugatti 37,49 €\nLEGO 10280 Flower Bouquet -40%',
  };
  assert.deepEqual(setsDaPromocao(p, existe), {
    sets: ['75375', '42151', '10280'],
    precos: { '75375': 63.74, '42151': 37.49, '10280': null },
    descontos: { '75375': null, '42151': 0.3, '10280': 0.4 },
    pvps: { '75375': null, '42151': null, '10280': null },
  });
});

test('itens completos: set, pvp, preço final e desconto em %', () => {
  const p: Promocao = {
    id: '2', recebida: '2026-10-30T10:00:00Z', loja: 'Continente',
    itens: [
      { set: '75375', pvp: 84.99, preco: 63.74, desconto: 25 },
      { set: '42151', pvp: 49.99, desconto: 30 },
      { set: '10280', preco: 35.99 },
    ],
  };
  assert.deepEqual(setsDaPromocao(p, existe), {
    sets: ['75375', '42151', '10280'],
    precos: { '75375': 63.74, '42151': null, '10280': 35.99 },
    descontos: { '75375': 0.25, '42151': 0.3, '10280': null },
    pvps: { '75375': 84.99, '42151': 49.99, '10280': null },
  });
});

test('promoções novas: válidas ou recebidas há até 7 dias, e não dispensadas', () => {
  const lista: Promocao[] = [
    { id: 'a', recebida: '2026-10-29T09:00:00Z', loja: 'Continente' },
    { id: 'b', recebida: '2026-10-01T09:00:00Z', loja: 'Fnac' }, // antiga
    { id: 'c', recebida: '2026-10-01T09:00:00Z', loja: 'Toys R Us', valida_ate: '2026-11-05' }, // antiga mas ainda válida
    { id: 'e', recebida: '2026-10-28T09:00:00Z', loja: 'El Corte Inglés' }, // dispensada
  ];
  const defs = [
    { chave: 'promocoes', valor: lista as never },
    { chave: 'promocoes_vistas', valor: ['e'] as never },
  ];
  assert.deepEqual(promocoesNovas(defs, '2026-10-30').map((p) => p.id), ['a', 'c']);
  assert.equal(descontoDe({ ...lista[0], desconto: 25 }), 0.25);
  assert.equal(descontoDe(lista[0]), 0);
});

test('lojas: a lista mais recente de cada uma, e o extra por defeito (Continente 10%)', () => {
  const lista: Promocao[] = [
    { id: 'c2', recebida: '2026-10-31T09:00:00Z', loja: 'Continente' },
    { id: 'f1', recebida: '2026-10-30T09:00:00Z', loja: 'Fnac' },
    { id: 'c1', recebida: '2026-10-29T09:00:00Z', loja: 'continente' },
  ];
  const defs = [{ chave: 'promocoes', valor: lista as never }];
  assert.deepEqual(lojasRecebidas(defs).map((x) => [x.loja, x.ultima.id]), [['Continente', 'c2'], ['Fnac', 'f1']]);
  assert.equal(extraPadrao('Continente'), 0.1);
  assert.equal(extraPadrao('Fnac'), 0);
});

test('Painel: só a lista mais recente de cada loja (as anteriores da mesma loja já não aparecem)', () => {
  const lista: Promocao[] = [
    { id: 'e3', recebida: '2026-11-28T21:50:00Z', loja: 'El Corte Inglés' },
    { id: 'c3', recebida: '2026-11-28T21:44:00Z', loja: 'Continente' },
    { id: 'e2', recebida: '2026-11-27T21:50:00Z', loja: ' el corte ingles ' },
    { id: 'c2', recebida: '2026-11-27T21:44:00Z', loja: 'Continente' },
    { id: 'c1', recebida: '2026-11-26T21:44:00Z', loja: 'continente' },
  ];
  const defs = [{ chave: 'promocoes', valor: lista as never }];
  assert.deepEqual(promocoesNovas(defs, '2026-11-28').map((p) => p.id), ['e3', 'c3']);
  // A mais recente de uma loja dispensada: as anteriores dessa loja não voltam a aparecer
  const vistas = [...defs, { chave: 'promocoes_vistas', valor: ['c3'] as never }];
  assert.deepEqual(promocoesNovas(vistas, '2026-11-28').map((p) => p.id), ['e3']);
});

test('El Corte Inglés: o nome escrito de formas diferentes é a mesma loja, e não tem desconto extra', () => {
  assert.equal(chaveLoja('El Corte Inglés'), 'el corte ingles');
  assert.ok(mesmaLoja('El Corte Inglés', ' el corte ingles '));
  assert.ok(mesmaLoja('EL CORTE INGLÉS', 'El Corte Ingles'));
  assert.ok(!mesmaLoja('El Corte Inglés', 'Continente'));
  assert.ok(!mesmaLoja('', ''));
  assert.equal(extraPadrao('El Corte Inglés'), 0);
  assert.equal(extraPadrao('el corte ingles'), 0);
  assert.equal(extraPadrao('Continente'), 0.1);
  const lista: Promocao[] = [
    { id: 'e2', recebida: '2026-11-28T21:50:00Z', loja: 'El Corte Inglés' },
    { id: 'c1', recebida: '2026-11-28T21:44:00Z', loja: 'Continente' },
    { id: 'e1', recebida: '2026-11-27T21:50:00Z', loja: 'el corte ingles' },
  ];
  const defs = [{ chave: 'promocoes', valor: lista as never }];
  assert.deepEqual(lojasRecebidas(defs).map((x) => [x.loja, x.ultima.id]), [['El Corte Inglés', 'e2'], ['Continente', 'c1']]);
});
