// Testes automáticos (correm com: npx tsx --test tests/*.test.ts).
// Cada test() monta um pequeno cenário e confirma (assert) que os cálculos dão o esperado.
// Servem para garantir que uma alteração nova não estraga contas que já funcionavam.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  distribuirCompra, repartir, lucroVenda, liquidoVenda, estadoAposVendas, estadoAposNovaVenda, usoConta,
  periodoConta, intervaloDe, estatisticas, chaveComparacao, unidadesDisponiveis,
} from '../src/lib/calc.ts';
import type { Conta, Produto, Venda, Dados } from '../src/lib/types.ts';

const produto = (x: Partial<Produto>): Produto => ({
  id: 'p1', compra_id: null, nome: 'Set', descricao: null, marca: 'LEGO', tema: null, set_numero: null,
  condicao: null, quantidade: 1, data_compra: '2026-01-01', preco_compra: 10, custos_adicionais: 0,
  pessoa_id: null, tipo_pagamento: 'pessoa', estado: 'anunciado', conta_id: 'c1', data_anuncio: null, preco_anuncio: null,
  notas: null, fotos: [], ...x,
});
const venda = (x: Partial<Venda>): Venda => ({
  id: 'v1', produto_id: 'p1', quantidade: 1, data_venda: '2026-01-10', data_conclusao: null,
  preco_venda: 30, conta_id: 'c1', pessoa_id: null, comissao: 0, portes: 0, outros_custos: 0,
  estado: 'concluida', notas: null, ...x,
});
const conta = (x: Partial<Conta>): Conta => ({
  id: 'c1', nome: 'A', utilizador_vinted: null, notas: null, ativa: true, limite_anuncios: null,
  limite_vendas: null, limite_valor: null, periodo: 'mensal', periodo_dias: null, periodo_inicio: null,
  periodo_fim: null, alerta_pct: 80, titular_id: null, ...x,
});

test('repartir mantém o total exato', () => {
  const r = repartir(10, [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(r, [3.33, 3.33, 3.34]);
});

test('distribuir compra em partes iguais por unidade, com portes proporcionais', () => {
  const r = distribuirCompra({ valor_artigos: 90, portes: 6, outros_custos: 0, distribuicao: 'igual' }, [
    { quantidade: 1, preco: 0 },
    { quantidade: 2, preco: 0 },
  ]);
  assert.deepEqual(r, [
    { preco_compra: 30, custos_adicionais: 2 },
    { preco_compra: 60, custos_adicionais: 4 },
  ]);
});

test('distribuir compra com preços individuais', () => {
  const r = distribuirCompra({ valor_artigos: 0, portes: 5, outros_custos: 0, distribuicao: 'individual' }, [
    { quantidade: 1, preco: 40 },
    { quantidade: 1, preco: 10 },
  ]);
  assert.deepEqual(r, [
    { preco_compra: 40, custos_adicionais: 4 },
    { preco_compra: 10, custos_adicionais: 1 },
  ]);
});

test('lucro considera custo unitário e custos da venda', () => {
  const p = produto({ quantidade: 2, preco_compra: 20, custos_adicionais: 4 }); // 12 por unidade
  const v = venda({ preco_venda: 30, portes: 3, comissao: 1 });
  assert.equal(liquidoVenda(v), 26);
  assert.equal(lucroVenda(v, p), 14);
  assert.equal(lucroVenda({ ...v, estado: 'cancelada' }, p), 0);
});

test('estado do produto acompanha as vendas', () => {
  const p = produto({ quantidade: 2 });
  assert.equal(estadoAposVendas(p, [venda({})]), 'anunciado');
  assert.equal(estadoAposVendas(p, [venda({}), venda({ id: 'v2' })]), 'vendido');
  assert.equal(estadoAposVendas({ ...p, estado: 'vendido', data_anuncio: '2026-01-02' }, [venda({ estado: 'cancelada' })]), 'anunciado');
  assert.equal(estadoAposVendas({ ...p, estado: 'vendido' }, [venda({ estado: 'cancelada' })]), 'por_anunciar');
  assert.equal(unidadesDisponiveis(p, [venda({})]), 1);
});

test('venda nova de um produto com várias unidades: as que sobram voltam a por anunciar', () => {
  const p = produto({ quantidade: 3, estado: 'anunciado' });
  assert.equal(estadoAposNovaVenda(p, [venda({})]), 'por_anunciar');
  assert.equal(estadoAposNovaVenda(p, [venda({}), venda({ id: 'v2' }), venda({ id: 'v3' })]), 'vendido');
  assert.equal(estadoAposNovaVenda({ ...p, quantidade: 1 }, [venda({})]), 'vendido');
  assert.equal(estadoAposNovaVenda({ ...p, estado: 'por_anunciar' }, [venda({})]), 'por_anunciar');
});

test('períodos das contas', () => {
  assert.deepEqual(
    (({ inicio, fim }) => ({ inicio, fim }))(periodoConta(conta({}), '2026-12-15')),
    { inicio: '2026-12-01', fim: '2026-12-31' },
  );
  const sem = periodoConta(conta({ periodo: 'semanal' }), '2026-10-28'); // quarta
  assert.equal(sem.inicio, '2026-10-26');
  assert.equal(sem.fim, '2026-11-01');
  assert.equal(periodoConta(conta({ periodo: 'rolante', periodo_dias: 7 }), '2026-10-26').inicio, '2026-10-20');
  assert.deepEqual(intervaloDe('mes_anterior', '2026-03-10'), { inicio: '2026-02-01', fim: '2026-02-28' });
});

test('uso de limites e avisos', () => {
  const c = conta({ limite_anuncios: 5, limite_vendas: 2, limite_valor: 100 });
  const u = usoConta(
    c,
    {
      produtos: [1, 2, 3, 4].map((i) => produto({ id: `p${i}` })),
      vendas: [venda({ data_venda: '2026-10-02', preco_venda: 50 }), venda({ id: 'v2', data_venda: '2026-09-30' })],
    },
    '2026-10-26',
  );
  assert.equal(u.limites[0].usado, 4);
  assert.equal(u.limites[0].nivel, 'aviso'); // 80%
  assert.equal(u.limites[1].usado, 1);
  assert.equal(u.limites[1].restante, 1);
  assert.equal(u.limites[2].usado, 50);
  assert.equal(u.nivel, 'aviso');
});

test('estatísticas básicas', () => {
  const d: Dados = {
    pessoas: [], contas: [conta({})], definicoes: [], acertos: [], anuncios: [],
    compras: [{ id: 'k1', data: '2026-01-01', pessoa_id: null, tipo_pagamento: 'pessoa', metodo_pagamento: null, vendedor: null, valor_artigos: 20, portes: 2, outros_custos: 0, distribuicao: 'igual', notas: null }],
    produtos: [
      produto({ id: 'p1', compra_id: 'k1', preco_compra: 10, custos_adicionais: 1, set_numero: '75192' }),
      produto({ id: 'p2', compra_id: 'k1', preco_compra: 10, custos_adicionais: 1, set_numero: '75192' }),
    ],
    vendas: [venda({ produto_id: 'p1', preco_venda: 30, data_venda: '2026-01-11' })],
  };
  const e = estatisticas(d, { intervalo: { inicio: null, fim: null } }, '2026-02-01');
  assert.equal(e.gasto, 22);
  assert.equal(e.recebido, 30);
  assert.equal(e.lucro, 19);
  assert.equal(e.inventarioCusto, 11);
  assert.equal(e.diasMediosVenda, 10);
  assert.equal(e.porSet[0].compradas, 2);
  assert.equal(e.porSet[0].vendidas, 1);
  assert.equal(chaveComparacao({ set_numero: ' 75192 ', nome: 'x' }), 'set:75192');
});

test('o total de uma compra é a soma dos seus produtos (o preço do produto é o que conta)', async () => {
  const { totalCompra } = await import('../src/lib/calc.ts');
  const compra = { id: 'k1', data: '2026-11-04', pessoa_id: null, tipo_pagamento: 'pessoa' as const, metodo_pagamento: null, vendedor: null, valor_artigos: 45, portes: 0, outros_custos: 0, distribuicao: 'igual' as const, notas: null };
  const vazia = { ...compra, id: 'k2', valor_artigos: 22.5 };
  const d: Dados = {
    pessoas: [], contas: [], definicoes: [], acertos: [], vendas: [], anuncios: [],
    compras: [compra, vazia],
    // Registada a 45 €, o produto foi corrigido para 12 € (+1 € de portes)
    produtos: [produto({ id: 'p1', compra_id: 'k1', preco_compra: 12, custos_adicionais: 1 })],
  };
  assert.equal(totalCompra(compra, d.produtos), 13);
  assert.equal(totalCompra(vazia, d.produtos), 0); // compra sem produtos não conta
  const e = estatisticas(d, { intervalo: { inicio: null, fim: null } }, '2026-11-07');
  assert.equal(e.gasto, 13);
  assert.equal(e.porMes.find((m) => m.mes === '2026-11')!.gasto, 13);
});

import { lotes, idadeStock } from '../src/lib/calc.ts';

test('lotes de compra e idade do stock', () => {
  const ps = [
    produto({ id: 'a', data_compra: '2025-11-10', preco_compra: 10, estado: 'vendido' }),
    produto({ id: 'b', data_compra: '2025-11-20', preco_compra: 20, estado: 'anunciado' }),
    produto({ id: 'c', data_compra: '2026-10-01', preco_compra: 5, estado: 'por_anunciar' }),
    produto({ id: 'd', data_compra: null, preco_compra: 3, estado: 'por_anunciar' }),
  ];
  const vs = [venda({ produto_id: 'a', preco_venda: 25 })];
  const l = lotes({ produtos: ps, vendas: vs });
  const nov = l.find((x) => x.mes === '2025-11')!;
  assert.equal(nov.unidades, 2);
  assert.equal(nov.vendidas, 1);
  assert.equal(nov.gasto, 30);
  assert.equal(nov.lucro, 15);
  assert.equal(nov.porVenderCusto, 20);
  assert.equal(l[l.length - 1].mes, null);
  const i = idadeStock({ produtos: ps, vendas: vs }, '2026-10-27');
  assert.deepEqual(i.faixas.map((f) => [f.nome, f.unidades, f.custo]), [
    ['Menos de 3 meses', 1, 5],
    ['6 a 12 meses', 1, 20],
    ['Sem data de compra', 1, 3],
  ]);
  assert.equal(i.antigos[0].produto.id, 'b');
});

test('vendas fora da app contam para os limites', () => {
  const c = conta({ periodo: 'anual', limite_vendas: 30, limite_valor: 2000 });
  const u = usoConta(
    c,
    {
      produtos: [],
      vendas: [venda({ data_venda: '2026-03-01', preco_venda: 50 })],
      definicoes: [{ chave: 'vendas_externas', valor: [{ conta_id: 'c1', data: '2026-04-01', valor: 130 }, { conta_id: 'c1', data: '2025-10-30', valor: 400 }] as never }],
    },
    '2026-10-27',
  );
  assert.equal(u.vendasPeriodo, 2);
  assert.equal(u.valorPeriodo, 180);
  assert.equal(u.externas, 1);
});

test('vendas marcadas como fora dos limites não contam', () => {
  const c = conta({ periodo: 'anual', limite_vendas: 30 });
  const u = usoConta(
    c,
    { produtos: [], vendas: [venda({ id: 'x', data_venda: '2026-01-16', preco_venda: 100 }), venda({ id: 'y', data_venda: '2026-02-01' })], definicoes: [{ chave: 'vendas_fora_limites', valor: ['x'] }] },
    '2026-10-27',
  );
  assert.equal(u.vendasPeriodo, 1);
  assert.equal(u.valorPeriodo, 30);
});

import { textoAnuncio, MODELO_PADRAO, TEXTO_ALTERNATIVO } from '../src/lib/anuncio.ts';

test('texto do anúncio', () => {
  const a = textoAnuncio({ nome: 'LEGO Millennium Falcon', set_numero: '75192', tema: 'Star Wars', condicao: 'Novo e selado', marca: 'LEGO' }, MODELO_PADRAO);
  assert.equal(a.titulo, 'Lego 75192 Millennium Falcon');
  assert.match(a.descricao, /^New, sealed/);
  assert.match(a.descricao, /New and sealed Lego\n/);
  const b = textoAnuncio({ nome: 'Carro', set_numero: null, tema: null, condicao: 'Usado completo', marca: 'LEGO' }, MODELO_PADRAO);
  assert.equal(b.titulo, 'Lego Carro');
  assert.match(b.descricao, /^Used/);
});

test('texto do anúncio: a marca do produto, não sempre "Lego"', () => {
  const p = { nome: '30th Celebration Poster Collection', set_numero: null, tema: null, condicao: null, marca: 'Pokémon' };
  const t = textoAnuncio(p, MODELO_PADRAO);
  assert.equal(t.titulo, 'Pokémon 30th Celebration Poster Collection');
  assert.match(t.descricao, /I have other Pokémon items on my page/);
  assert.doesNotMatch(t.descricao + t.titulo, /Lego/);
  // Nome que já começa pela marca não a repete
  assert.equal(textoAnuncio({ ...p, nome: 'Pokémon Day 2026' }, MODELO_PADRAO).titulo, 'Pokémon Day 2026');
});

test('texto do anúncio: descrição própria de uma conta', () => {
  const m = { ...MODELO_PADRAO, contas: { rm1: { novo: TEXTO_ALTERNATIVO.novo, usado: '' } } };
  const p = { nome: 'Tumbler', set_numero: '76303', tema: null, condicao: null, marca: 'LEGO' };
  assert.match(textoAnuncio(p, m, 'rm1').descricao, /^Brand new and factory sealed/);
  assert.match(textoAnuncio(p, m, 'rm1').descricao, /More Lego on my profile/);
  assert.match(textoAnuncio(p, m, 'outra').descricao, /^New, sealed/); // sem texto próprio: o geral
  assert.match(textoAnuncio({ ...p, condicao: 'Usado' }, m, 'rm1').descricao, /^Used/); // usado vazio: o geral
});

import { anunciosDosPeriodos, diasAnunciado, ligarAnuncios, ondeAnunciado, planearGravacao, plataformaDaConta, retirarDe } from '../src/lib/anuncios.ts';
import type { Anuncio } from '../src/lib/types.ts';
import { depoisDaVenda } from '../src/lib/vendasAnuncios.ts';

// Contas fictícias: uma da Vinted e uma da Wallapop (a plataforma deduz-se do nome nas antigas)
const contasT = [
  { id: 'v1', nome: 'RM1', plataforma: 'vinted' },
  { id: 'v2', nome: 'Cass1' },
  { id: 'w1', nome: 'RM1 (Wallapop)' },
] as unknown as Conta[];

test('anúncios: plataforma da conta (guardada ou pelo nome)', () => {
  assert.equal(plataformaDaConta({ nome: 'RM1 (Wallapop)' }), 'wallapop');
  assert.equal(plataformaDaConta({ nome: 'RM1 (eBay)' }), 'ebay');
  assert.equal(plataformaDaConta({ nome: 'Cass1' }), 'vinted');
  assert.equal(plataformaDaConta({ nome: 'X', plataforma: 'ebay' }), 'ebay');
  assert.equal(plataformaDaConta(null), 'vinted');
});

test('anúncios: anunciar na Vinted e depois na Wallapop não apaga o da Vinted; o preço muda nos dois', () => {
  const p = produto({ id: 'p', estado: 'por_anunciar' });
  // Anunciar na Vinted
  const g1 = planearGravacao([{ ...p, estado: 'anunciado', conta_id: 'v1', preco_anuncio: 50 }], [p], [], contasT, '2026-11-01T10:00:00Z');
  assert.equal(g1.anuncios.length, 1);
  assert.deepEqual([g1.anuncios[0].plataforma, g1.anuncios[0].conta_id, g1.anuncios[0].preco], ['vinted', 'v1', 50]);
  assert.equal(g1.linhas[0].estado, 'anunciado');
  assert.equal('anuncios' in g1.linhas[0], false, 'a coluna antiga não se grava');
  let an: Anuncio[] = g1.anuncios;
  const p1 = { ...p, ...g1.linhas[0] } as Produto;
  // Anunciar na Wallapop: abre outro, a Vinted continua; o resumo fica com a Vinted (principal)
  const g2 = planearGravacao([{ ...p1, estado: 'anunciado', conta_id: 'w1', preco_anuncio: 50 }], [p1], an, contasT, '2026-11-02T10:00:00Z');
  assert.equal(g2.anuncios.length, 1);
  assert.equal(g2.anuncios[0].plataforma, 'wallapop');
  an = [...an, ...g2.anuncios];
  assert.equal(an.filter((a) => !a.fim).length, 2);
  assert.equal(g2.linhas[0].conta_id, 'v1', 'a conta principal é a da Vinted');
  const p2 = { ...p1, ...g2.linhas[0] } as Produto;
  // Baixar o preço: muda nos dois anúncios abertos
  const g3 = planearGravacao([{ ...p2, preco_anuncio: 45 }], [p2], an, contasT, '2026-11-05T10:00:00Z');
  assert.equal(g3.anuncios.length, 2);
  assert.ok(g3.anuncios.every((a) => a.preco === 45 && a.precos.at(-1)?.preco === 45));
  // Mudar de conta dentro da Vinted: fecha um e abre outro (a Wallapop não mexe)
  const g4 = planearGravacao([{ ...p2, conta_id: 'v2' }], [p2], an, contasT, '2026-11-06T10:00:00Z');
  assert.deepEqual(g4.anuncios.map((a) => [a.plataforma, a.conta_id, a.fim ? 'fechado' : 'aberto']).sort(), [['vinted', 'v1', 'fechado'], ['vinted', 'v2', 'aberto']]);
  // Passar a "por anunciar" (retirar tudo): fecham-se os dois como "retirado"
  const g5 = planearGravacao([{ ...p2, estado: 'por_anunciar' }], [p2], an, contasT, '2026-11-07T10:00:00Z');
  assert.ok(g5.anuncios.length === 2 && g5.anuncios.every((a) => a.fim && a.motivo === 'retirado'));
  // Gravação parcial sem estado: não mexe nos anúncios
  assert.equal(planearGravacao([{ id: 'p', nome: 'x' }], [p2], an, contasT, 'agora').anuncios.length, 0);
});

test('anúncios: retirar só da Wallapop mantém o produto anunciado na Vinted', () => {
  const p = produto({ id: 'p', estado: 'anunciado', conta_id: 'v1', preco_anuncio: 40 });
  const an = [
    { id: 'a', produto_id: 'p', conta_id: 'v1', plataforma: 'vinted', preco: 40, precos: [], inicio: '2026-11-01T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
    { id: 'b', produto_id: 'p', conta_id: 'w1', plataforma: 'wallapop', preco: 40, precos: [], inicio: '2026-11-02T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
  ] as Anuncio[];
  const r = retirarDe(p, ['wallapop'], an, '2026-11-03T10:00:00Z');
  assert.deepEqual(r.anuncios.map((a) => [a.id, a.motivo]), [['b', 'retirado']]);
  assert.equal(r.resumo.estado, 'anunciado');
  assert.equal(r.resumo.conta_id, 'v1');
  // O resumo calculado ao carregar diz o mesmo; e o tempo anunciado não conta dias a dobrar
  const d = ligarAnuncios({ produtos: [p], anuncios: an, contas: contasT } as unknown as Dados);
  assert.equal(d.produtos[0].anuncios!.length, 2);
  assert.equal(diasAnunciado(d.produtos[0], '2026-11-11'), 10);
});

test('anúncios: vender na Vinted com outra unidade do set em stock passa o da Wallapop para ela', () => {
  const p = produto({ id: 'p', set_numero: '10311', estado: 'anunciado', conta_id: 'v1', preco_anuncio: 40, condicao: 'Novo e selado' });
  const q = produto({ id: 'q', set_numero: '10311', estado: 'por_anunciar', condicao: 'Novo e selado' });
  const an = [
    { id: 'a', produto_id: 'p', conta_id: 'v1', plataforma: 'vinted', preco: 40, precos: [], inicio: '2026-11-01T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
    { id: 'b', produto_id: 'p', conta_id: 'w1', plataforma: 'wallapop', preco: 40, precos: [], inicio: '2026-11-02T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
  ] as Anuncio[];
  const v = venda({ id: 'v', produto_id: 'p', conta_id: 'v1', preco_venda: 40 });
  const r = depoisDaVenda({ produtos: [p, q], anuncios: an, contas: contasT }, p, 'v1', [v], '2026-11-05T10:00:00Z');
  assert.deepEqual(r.anuncios.find((a) => a.id === 'a')!.motivo, 'vendido');
  assert.equal(r.anuncios.find((a) => a.id === 'b')!.produto_id, 'q', 'a Wallapop passa para a unidade em stock');
  assert.equal(r.produtos.find((x) => x.id === 'p')!.estado, 'vendido');
  assert.equal(r.produtos.find((x) => x.id === 'q')!.estado, 'anunciado');
  assert.deepEqual(r.retirarDe, [], 'nada a retirar: o set ainda tem stock');
});

test('anúncios: vender a última unidade do set deixa o da Wallapop aberto para retirar (só aviso)', () => {
  const p = produto({ id: 'p', set_numero: '10311', estado: 'anunciado', conta_id: 'v1', preco_anuncio: 40 });
  const an = [
    { id: 'a', produto_id: 'p', conta_id: 'v1', plataforma: 'vinted', preco: 40, precos: [], inicio: '2026-11-01T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
    { id: 'b', produto_id: 'p', conta_id: 'w1', plataforma: 'wallapop', preco: 40, precos: [], inicio: '2026-11-02T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
  ] as Anuncio[];
  const v = venda({ id: 'v', produto_id: 'p', conta_id: 'v1', preco_venda: 40 });
  const r = depoisDaVenda({ produtos: [p], anuncios: an, contas: contasT }, p, 'v1', [v], '2026-11-05T10:00:00Z');
  assert.deepEqual(r.anuncios.map((a) => a.id), ['a'], 'só fecha o da Vinted');
  assert.deepEqual(r.retirarDe, ['wallapop']);
  assert.equal(r.produtos[0].estado, 'vendido');
});

test('anúncios: produto com 2 unidades, vende 1 na Wallapop: continua anunciado na Vinted', () => {
  const p = produto({ id: 'p', quantidade: 2, estado: 'anunciado', conta_id: 'v1', preco_anuncio: 40 });
  const an = [
    { id: 'a', produto_id: 'p', conta_id: 'v1', plataforma: 'vinted', preco: 40, precos: [], inicio: '2026-11-01T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
    { id: 'b', produto_id: 'p', conta_id: 'w1', plataforma: 'wallapop', preco: 40, precos: [], inicio: '2026-11-02T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
  ] as Anuncio[];
  const v = venda({ id: 'v', produto_id: 'p', conta_id: 'w1', preco_venda: 40 });
  const r = depoisDaVenda({ produtos: [p], anuncios: an, contas: contasT }, p, 'w1', [v], '2026-11-05T10:00:00Z');
  assert.deepEqual(r.anuncios.map((a) => [a.id, a.motivo]), [['b', 'vendido']]);
  assert.equal(r.produtos[0].estado, 'anunciado');
  assert.equal(r.produtos[0].conta_id, 'v1');
});

test('anúncios: os períodos antigos (JSON) convertem-se em anúncios por plataforma', () => {
  const p = produto({ id: 'p', anuncios: [{ inicio: '2026-10-01T10:00:00Z', fim: null, conta_id: 'w1', preco: 30, precos: [] }] });
  const a = anunciosDosPeriodos([p], contasT);
  assert.deepEqual([a[0].plataforma, a[0].conta_id, a[0].preco, a[0].fim], ['wallapop', 'w1', 30, null]);
});

import { investimento, infoMercado } from '../src/lib/investimento.ts';

test('investimento: rentabilidade anualizada e stock', () => {
  const ps = [
    produto({ id: 'a', set_numero: '75192', data_compra: '2026-01-01', preco_compra: 100, estado: 'vendido', condicao: 'Novo e selado' }),
    produto({ id: 'b', set_numero: '75192', data_compra: '2026-06-01', preco_compra: 100, estado: 'anunciado', condicao: 'Novo e selado' }),
  ];
  const vs = [venda({ produto_id: 'a', preco_venda: 150, data_venda: '2026-07-01' })]; // 181 dias, +50
  const m = { brickset: { '75192': ['2017-10-01', '2024-12-31', 849.99, 649.99, 'Retired'] as never }, bricklink: { '75192': { n: [700, 12] as [number, number] } } };
  const r = investimento({ produtos: ps, vendas: vs }, m, '2026-10-01');
  assert.equal(r.lucro, 50);
  assert.equal(Math.round(r.rentabAnual! * 1000) / 1000, Math.round((50 / (100 * 181 / 365)) * 1000) / 1000);
  assert.equal(r.stockCusto, 100);
  assert.equal(r.stockDiasMedio, 122);
  assert.equal(r.valorEstimadoStock, 700);
  const l = r.linhas[0];
  assert.equal(l.fonteValor, 'bricklink');
  assert.equal(l.mercado!.retirado, true);
  assert.equal(infoMercado(m, '99999', '2026-10-01'), null);
  // sem BrickLink, o valor vem da nossa venda média
  assert.equal(investimento({ produtos: ps, vendas: vs }, null, '2026-10-01').valorEstimadoStock, 150);
});

import { produtoComFotos, resumoAnuncio, sugerirPlano, tarefas } from '../src/lib/plano.ts';

test('plano: vender já quando o lucro compensa, guardar quando ainda vai valorizar', () => {
  const hojeT = '2026-10-27';
  const merc = {
    brickset: {
      '1': ['2025-01-01', '2026-12-31', 100, null, 'LEGO exclusive'] as never, // exclusivo, sai em breve
      '2': ['2018-01-01', '2020-12-31', 50, null, 'Retired'] as never, // retirado há muito
      '3': ['2025-01-01', '2029-12-31', 100, null, 'Retail'] as never, // ainda vai ser vendido muito tempo
      '4': ['2025-01-01', '2026-12-31', 60, null, 'LEGO exclusive'] as never, // exclusivo pequeno a sair em breve
      '6': ['2025-01-01', '2026-12-31', 100, null, 'Retail'] as never, // à venda nas lojas, sai em breve
    },
    bricklink: { '1': { n: [80, 10] as [number, number] }, '2': { n: [55, 10] as [number, number] }, '3': { n: [80, 10] as [number, number] }, '4': { n: [55, 10] as [number, number] }, '6': { n: [80, 10] as [number, number] } },
  };
  const ctx = (ps: Produto[]) => ({ dados: { produtos: ps, vendas: [], definicoes: [] }, mercado: merc, hoje: hojeT });
  // Comprado a 60, mercado a 80 → +33%, e só sai de produção em 2029: vender já
  const a = produto({ id: 'a', set_numero: '3', preco_compra: 60, estado: 'por_anunciar', condicao: 'Novo e selado' });
  const pa = sugerirPlano(a, ctx([a]));
  assert.equal(pa.acao, 'vender');
  assert.equal(pa.precoSugerido, 86); // 80 × 1,08
  // Exclusivo LEGO comprado a 75, mercado a 80 (+7%) e sai em dez/26 → guardar
  const b = produto({ id: 'b', set_numero: '1', preco_compra: 75, estado: 'por_anunciar', condicao: 'Novo e selado' });
  const pb = sugerirPlano(b, ctx([b]));
  assert.equal(pb.acao, 'guardar');
  assert.ok(pb.ate! > hojeT);
  // Exclusivo pequeno comprado a 40 (+37% já), mas sai em dez/26 → guardar na mesma (o valor não interessa)
  const a2 = produto({ id: 'a2', set_numero: '4', preco_compra: 40, estado: 'por_anunciar', condicao: 'Novo e selado' });
  assert.equal(sugerirPlano(a2, ctx([a2])).acao, 'guardar');
  // O mesmo caso de b (+7%, sai em dez/26) num set à venda nas lojas → não se guarda pela retirada;
  // a valorização esperada (5%/ano depois da retirada) não chega para guardar → vender
  const b6 = produto({ id: 'b6', set_numero: '6', preco_compra: 75, estado: 'por_anunciar', condicao: 'Novo e selado' });
  assert.equal(sugerirPlano(b6, ctx([b6])).acao, 'vender');
  // Comprado a 52, retirado há anos, mercado 55 (+6%), valoriza 7%/ano → vender para libertar o dinheiro
  const c = produto({ id: 'c', set_numero: '2', preco_compra: 52, estado: 'por_anunciar', condicao: 'Novo e selado' });
  assert.equal(sugerirPlano(c, ctx([c])).acao, 'vender');
  // Tarefas: anunciar a; baixar um anunciado há 90 dias
  const d = produto({ id: 'd', set_numero: '2', preco_compra: 30, estado: 'anunciado', condicao: 'Novo e selado', preco_anuncio: 70, data_anuncio: '2026-07-01' });
  const af = { ...a, fotos: ['a/1.jpg'] }; // com fotografias → "Anunciar" (sem elas seria "Fotografar")
  const t = tarefas(ctx([af, b, d]));
  assert.deepEqual(t.map((x) => [x.tipo, x.preco]), [['anunciar', 86], ['baixar', 65]]);
  // Adiada
  const t2 = tarefas({ ...ctx([af]), dados: { produtos: [af], vendas: [], definicoes: [{ chave: 'tarefas_adiadas', valor: { [t[0].id]: '2026-11-10' } as never }] } });
  assert.equal(t2.length, 0);
});

test('plano: Pokémon usa o preço do TCGplayer e valoriza a taxa fixa', () => {
  const p = produto({ id: 'k', nome: '30th Celebration ETB', marca: 'Pokémon', set_numero: null, preco_compra: 50, estado: 'por_anunciar' });
  const merc = { brickset: {}, bricklink: {}, pokemon: { '30th celebration etb': { id: '1', nome: 'x', set: null, usd: 100, eur: 90, auto: true } } };
  const pl = sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' });
  assert.equal(pl.referencia?.fonte, 'tcgplayer');
  assert.equal(pl.acao, 'vender'); // +80%
  const q = { ...p, preco_compra: 85 }; // +6% agora; a 15%/ano chega a +20% em ~10 meses
  const pq = sugerirPlano(q, { dados: { produtos: [q], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' });
  assert.equal(pq.acao, 'guardar');
});

test('tarefas: só se anuncia 1 unidade de cada produto de cada vez', () => {
  const merc = { brickset: {}, bricklink: { '1': { n: [100, 10] as [number, number] } } };
  const a = produto({ id: 'a', set_numero: '1', preco_compra: 50, estado: 'por_anunciar', condicao: 'Novo e selado', fotos: ['a/1.jpg'] });
  const b = produto({ id: 'b', set_numero: '1', preco_compra: 50, estado: 'por_anunciar', condicao: 'Novo e selado' });
  const ctx = (ps: Produto[]) => ({ dados: { produtos: ps, vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' });
  const t = tarefas(ctx([a, b]));
  assert.equal(t.length, 1);
  assert.match(t[0].titulo, /^Anunciar Set na Vinted a/); // sem "2×"
  const c = { ...b, id: 'c', estado: 'anunciado' as const, preco_anuncio: 108, data_anuncio: '2026-10-20' };
  assert.equal(tarefas(ctx([a, c])).filter((x) => x.tipo === 'anunciar').length, 0);
});

test('tarefas: anunciar na Wallapop o que está na Vinted; retirar o que ficou aberto sem stock', () => {
  const merc = { brickset: {}, bricklink: { '1': { n: [100, 10] as [number, number] }, '2': { n: [100, 10] as [number, number] } } };
  const contas = [
    { id: 'v1', nome: 'RM1', ativa: true },
    { id: 'w1', nome: 'RM1 (Wallapop)', ativa: true },
  ] as never;
  const a = produto({ id: 'a', set_numero: '1', preco_compra: 50, estado: 'anunciado', conta_id: 'v1', preco_anuncio: 90, data_anuncio: '2026-10-25', condicao: 'Novo e selado', fotos: ['a/1.jpg'] });
  const vendido = produto({ id: 'b', set_numero: '2', preco_compra: 50, estado: 'vendido', condicao: 'Novo e selado' });
  const an = [
    { id: 'x', produto_id: 'a', conta_id: 'v1', plataforma: 'vinted', preco: 90, precos: [], inicio: '2026-10-25T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
    { id: 'y', produto_id: 'b', conta_id: 'w1', plataforma: 'wallapop', preco: 80, precos: [], inicio: '2026-10-25T10:00:00Z', fim: null, motivo: null, aproximado: false, id_externo: null },
  ] as never;
  const t = tarefas({ dados: { produtos: [a, vendido], vendas: [venda({ produto_id: 'b' })], definicoes: [], contas, anuncios: an }, mercado: merc, hoje: '2026-10-27' });
  assert.deepEqual(t.map((x) => [x.tipo, x.produtos[0].id]), [['retirar', 'b'], ['anunciar_wallapop', 'a']]);
  assert.match(t[0].titulo, /Retirar .* da Wallapop/);
  assert.match(t[1].titulo, /na Wallapop a 90,00/);
  // Sem conta Wallapop ativa, não há "Anunciar na Wallapop"
  const semW = tarefas({ dados: { produtos: [a], vendas: [], definicoes: [], contas: [{ id: 'v1', nome: 'RM1', ativa: true }] as never, anuncios: an }, mercado: merc, hoje: '2026-10-27' });
  assert.equal(semW.some((x) => x.tipo === 'anunciar_wallapop'), false);
});

test('tarefas: primeiro fotografar, depois anunciar; por ordem de prioridade', () => {
  const merc = { brickset: {}, bricklink: { '1': { n: [100, 10] as [number, number] }, '2': { n: [100, 10] as [number, number] }, '3': { n: [100, 10] as [number, number] }, '4': { n: [100, 10] as [number, number] } } };
  const ctx = (ps: Produto[], defs: never[] = []) => ({ dados: { produtos: ps, vendas: [], definicoes: defs }, mercado: merc, hoje: '2026-10-27' });
  const novo = { estado: 'por_anunciar' as const, condicao: 'Novo e selado' };
  // 1: com fotos → anunciar · 2: sem fotos → fotografar · 3: sem fotos, mas um igual vendido tem → anunciar
  // 4: só a miniatura que fica depois da limpeza → fotografar (a miniatura não serve para anunciar)
  const p1 = produto({ id: 'p1', set_numero: '1', preco_compra: 50, ...novo, fotos: ['p1/a.jpg'] });
  const p2 = produto({ id: 'p2', set_numero: '2', preco_compra: 60, ...novo });
  const p3 = produto({ id: 'p3', set_numero: '3', preco_compra: 40, ...novo });
  const v3 = produto({ id: 'v3', set_numero: '3', preco_compra: 40, condicao: 'Novo e selado', estado: 'vendido', fotos: ['v3/a.jpg'] });
  const p4 = produto({ id: 'p4', set_numero: '4', preco_compra: 70, ...novo, fotos: ['p4/a.min.jpg'] });
  const t = tarefas(ctx([p2, p4, p1, p3, v3]));
  // Fotografar primeiro, depois anunciar (pedido do Ricardo, 22/11/2026; mais dinheiro parado primeiro em cada tipo)
  assert.deepEqual(t.map((x) => [x.tipo, x.produtos[0].id]), [['fotografar', 'p4'], ['fotografar', 'p2'], ['anunciar', 'p1'], ['anunciar', 'p3']]);
  assert.match(t[0].titulo, /^Fotografar Set$/);
  assert.match(t[0].detalhe, /^Depois anunciar a /);
  // As fotos são do set: as do igual vendido servem enquanto houver stock
  assert.equal(produtoComFotos(p3, [p3, v3])?.id, 'v3');
  assert.equal(produtoComFotos(p2, [p2]), null);
  // Um igual em stock com fotos: o grupo passa a "Anunciar", a unidade com fotos vem primeiro
  // (é a que abre ao tocar e a que se anuncia) e as fotos vêm dela
  const q3 = produto({ id: 'q3', set_numero: '3', preco_compra: 40, ...novo, fotos: ['q3/a.jpg'], data_compra: '2026-10-20' });
  const t3 = tarefas(ctx([p3, q3])).find((x) => x.produtos.some((y) => y.id === 'p3'))!;
  assert.equal(t3.tipo, 'anunciar');
  assert.equal(t3.produtos[0].id, 'q3');
  // Havendo fotos numa unidade em stock e numa vendida, usam-se as da unidade em stock
  assert.equal(produtoComFotos(p3, [v3, p3, q3])?.id, 'q3');
  // Um igual usado não empresta fotos a um novo (condição diferente)
  const u3 = { ...v3, id: 'u3', condicao: 'Usado' };
  assert.equal(tarefas(ctx([p3, u3])).find((x) => x.produtos[0].id === 'p3')?.tipo, 'fotografar');
  // Um "Anunciar" adiado antes desta mudança continua adiado como "Fotografar"
  const idAntigo = t.find((x) => x.tipo === 'fotografar' && x.produtos[0].id === 'p2')!.id.replace(/^fotografar:/, 'anunciar:');
  assert.equal(tarefas(ctx([p2], [{ chave: 'tarefas_adiadas', valor: { [idAntigo]: '2026-11-10' } } as never])).length, 0);
});

import { precoPokemon } from '../src/lib/investimento.ts';

test('Pokémon: candidatos escolhidos à mão e preços absurdos ignorados', () => {
  const m = {
    brickset: {}, bricklink: {},
    pokemon: {
      etb: { auto: true, candidatos: [{ id: '1', nome: 'Roaring Skies ETB', set: null, usd: 4900, eur: 4400 }, { id: '2', nome: 'Paldea ETB', set: null, usd: 60, eur: 54 }] },
      velha: { id: '9', nome: 'Muito cara', set: null, usd: 5000, eur: 4500, auto: true },
    },
  };
  assert.equal(precoPokemon(m, 'ETB'), null); // sem escolha, sem preço
  assert.equal(precoPokemon(m, 'ETB', { etb: '2' })?.eur, 54); // escolhido entre os candidatos
  assert.equal(precoPokemon(m, 'Velha', {}, 56), null); // 4500 € para um custo de 56 € → ignorado
});

test('eBay: preço pedido com desconto como referência de sets novos', () => {
  const merc = { brickset: {}, bricklink: {}, ebay: { '75192': [700, 12] as [number, number] } };
  const p = produto({ id: 'e', set_numero: '75192', preco_compra: 300, estado: 'por_anunciar', condicao: 'Novo e selado' });
  const pl = sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' });
  assert.equal(pl.referencia?.fonte, 'ebay');
  assert.equal(Math.round(pl.referencia!.preco), 441); // 700 − 37% (reserva: sem vendas nossas para calibrar)
  assert.equal(pl.acao, 'vender'); // +47%
  const usado = { ...p, condicao: 'Usado completo' };
  assert.equal(sugerirPlano(usado, { dados: { produtos: [usado], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' }).referencia, null);
});

test('PVP como referência: com desconto se à venda, inteiro se retirado', () => {
  const merc = { brickset: { '10327': ['2023-06-01', '2026-07-31', 164.99, null, 'Retired'] as never }, bricklink: {} };
  const p = produto({ id: 'r', set_numero: '10327', preco_compra: 90, estado: 'por_anunciar', condicao: null });
  const pl = sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-27' });
  assert.equal(pl.referencia?.fonte, 'pvp');
  assert.equal(Math.round(pl.referencia!.preco), Math.round(164.99 * Math.pow(1.05, 88 / 365))); // 3 meses depois de retirado
  assert.equal(pl.acao, 'vender'); // não é exclusivo LEGO e já dá +84%: vender
  // Se fosse exclusivo LEGO: retirado há 3 meses → guardar até ~12 meses depois da retirada
  const mercEx = { brickset: { '10327': ['2023-06-01', '2026-07-31', 164.99, null, 'LEGO exclusive'] as never }, bricklink: {} };
  const px = sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: mercEx, hoje: '2026-10-27' });
  assert.equal(px.acao, 'guardar');
  assert.equal(px.ate!.slice(0, 7), '2027-07');
});

test('plano: exclusivo LEGO prestes a sair → guardar até ~12 meses depois da retirada, seja qual for o valor', () => {
  const merc = { brickset: { '76300': ['2025-09-01', '2026-12-31', 299.99, null, 'LEGO exclusive'] as never }, bricklink: {} };
  const p = produto({ id: 'k', set_numero: '76300', preco_compra: 189, estado: 'por_anunciar', condicao: null });
  const pl = sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: merc, hoje: '2026-10-28' });
  assert.equal(Math.round(pl.referencia!.preco), 240); // 80% do PVP enquanto está à venda
  assert.equal(pl.acao, 'guardar');
  assert.equal(pl.ate!.slice(0, 7), '2027-12'); // ~12 meses depois da retirada
  assert.match(pl.motivo, /subida da retirada/);
  // Set pequeno (PVP 25 €) à venda nas lojas, a sair na mesma altura → vender (não é exclusivo)
  const merc2 = { brickset: { '1': ['2025-01-01', '2026-12-31', 25, null, 'Retail'] as never }, bricklink: {} };
  const q = produto({ id: 'q', set_numero: '1', preco_compra: 10, estado: 'por_anunciar', condicao: null });
  assert.equal(sugerirPlano(q, { dados: { produtos: [q], vendas: [], definicoes: [] }, mercado: merc2, hoje: '2026-10-28' }).acao, 'vender');
  // Sai só daqui a 14 meses → ainda não é altura de guardar
  const merc3 = { brickset: { '76300': ['2025-09-01', '2027-12-31', 299.99, null, 'LEGO exclusive'] as never }, bricklink: {} };
  assert.equal(sugerirPlano(p, { dados: { produtos: [p], vendas: [], definicoes: [] }, mercado: merc3, hoje: '2026-10-28' }).acao, 'vender');
});

import { sinais } from '../src/lib/plano.ts';

test('sinal (semáforo): verde a correr, amarelo ação, azul guardado, vermelho atenção', () => {
  const hojeT = '2026-10-27';
  const merc = {
    brickset: {
      '1': ['2025-01-01', '2026-12-31', 100, null, 'LEGO exclusive'] as never, // exclusivo, sai em breve → guardar
      '2': ['2018-01-01', '2020-12-31', 50, null, 'Retired'] as never,
      '3': ['2025-01-01', '2029-12-31', 100, null, 'Retail'] as never,
      '5': ['2025-01-01', '2029-12-31', 100, null, 'Retail'] as never,
      '6': ['2025-01-01', '2029-12-31', 100, null, 'Retail'] as never,
    },
    bricklink: { '1': { n: [80, 10] as [number, number] }, '2': { n: [55, 10] as [number, number] }, '3': { n: [80, 10] as [number, number] }, '5': { n: [80, 10] as [number, number] }, '6': { n: [80, 10] as [number, number] } },
  };
  const ctx = (ps: Produto[]) => ({ dados: { produtos: ps, vendas: [], definicoes: [] }, mercado: merc, hoje: hojeT });
  const a = produto({ id: 'a', set_numero: '3', preco_compra: 60, estado: 'por_anunciar', condicao: 'Novo e selado', fotos: ['a/1.jpg'] }); // vender
  const af = produto({ id: 'af', set_numero: '6', preco_compra: 60, estado: 'por_anunciar', condicao: 'Novo e selado' }); // vender, sem fotos
  const b = produto({ id: 'b', set_numero: '1', preco_compra: 75, estado: 'por_anunciar', condicao: 'Novo e selado' }); // guardar
  const d = produto({ id: 'd', set_numero: '2', preco_compra: 30, estado: 'anunciado', condicao: 'Novo e selado', preco_anuncio: 70, data_anuncio: '2026-07-01' }); // 118 dias
  const e = produto({ id: 'e', set_numero: '5', preco_compra: 60, estado: 'anunciado', condicao: 'Novo e selado', preco_anuncio: 86, data_anuncio: '2026-10-20' }); // 7 dias
  const v = produto({ id: 'v', set_numero: '2', preco_compra: 30, estado: 'vendido' });
  const s = sinais(ctx([a, af, b, d, e, v]));
  assert.equal(s.get('a')!.cor, 'amarelo');
  assert.match(s.get('a')!.texto, /^Anunciar a 86/);
  assert.equal(s.get('af')!.cor, 'amarelo');
  assert.equal(s.get('af')!.texto, 'Fotografar');
  assert.equal(s.get('b')!.cor, 'azul');
  assert.match(s.get('b')!.texto, /^Guardar até /);
  assert.equal(s.get('d')!.cor, 'vermelho'); // mais de 60 dias anunciado
  assert.match(s.get('d')!.texto, /^118 dias · baixar para 65/);
  assert.deepEqual([s.get('e')!.cor, s.get('e')!.texto], ['verde', 'Anunciado há 7 dias']);
  assert.deepEqual([s.get('v')!.cor, s.get('v')!.texto], ['cinzento', 'Vendido']);
  // Outra unidade do mesmo set já anunciada: a que está por anunciar espera a vez (verde)
  const a2 = { ...a, id: 'a2', set_numero: '5' };
  assert.deepEqual([sinais(ctx([a2, e])).get('a2')!.cor], ['verde']);
});

import { calibrarEbay, descontoEbayEfetivo, ebayNaData } from '../src/lib/investimento.ts';
import type { LinhaBrickset } from '../src/lib/investimento.ts';

test('eBay: o desconto real mede-se nas nossas vendas (mediana dos rácios por set)', () => {
  const ebay: Record<string, [number, number]> = {};
  const brickset: Record<string, LinhaBrickset> = {};
  const ps: Produto[] = [];
  const vs: Venda[] = [];
  // 12 sets ainda à venda na LEGO (o eBay de hoje é comparável): o eBay pede 100 €, nós vendemos
  // a 60 € (rácio 0,6), menos um a 90 € (não mexe na mediana)
  for (let i = 0; i < 12; i++) {
    const set = String(10000 + i);
    ebay[set] = [100, 50];
    brickset[set] = ['2025-01-01', '2027-12-31', 100, null, null];
    ps.push(produto({ id: `p${i}`, set_numero: set, estado: 'vendido', condicao: 'Novo e selado' }));
    vs.push(venda({ id: `v${i}`, produto_id: `p${i}`, preco_venda: i === 0 ? 90 : 60, data_venda: '2026-09-01' }));
  }
  const m = { brickset, bricklink: {}, ebay };
  const cal = calibrarEbay({ produtos: ps, vendas: vs }, m, '2026-10-28');
  assert.deepEqual(cal, { desconto: 0.4, sets: 12, dias: 365, naData: 0, mesmaFase: 12 });
  // Com poucos sets não se confia: usa-se a regra (reserva)
  const poucos = calibrarEbay({ produtos: ps.slice(0, 5), vendas: vs.slice(0, 5) }, m, '2026-10-28');
  assert.equal(poucos, null);
  assert.equal(descontoEbayEfetivo({ produtos: ps.slice(0, 5), vendas: vs.slice(0, 5), definicoes: [] }, m, '2026-10-28'), 0.37);
});

test('eBay: cada venda compara-se com o eBay da mesma altura', () => {
  const ps: Produto[] = [];
  const vs: Venda[] = [];
  const brickset: Record<string, LinhaBrickset> = {};
  const ebay: Record<string, [number, number]> = {};
  const ebay_hist: Record<string, [string, number, number][]> = {};
  for (let i = 0; i < 12; i++) {
    const set = String(20000 + i);
    // Sets retirados em 2025: hoje o eBay pede 150 €, mas na altura da venda pedia 100 €
    brickset[set] = ['2023-01-01', '2025-06-30', 80, null, null];
    ebay[set] = [150, 40];
    ebay_hist[set] = [['2026-08-20', 100, 30], ['2026-10-28', 150, 40]];
    ps.push(produto({ id: `p${i}`, set_numero: set, estado: 'vendido', condicao: 'Novo e selado' }));
    vs.push(venda({ id: `v${i}`, produto_id: `p${i}`, preco_venda: 70, data_venda: '2026-09-01' }));
  }
  const m = { brickset, bricklink: {}, ebay, ebay_hist };
  // 70 ÷ 100 (eBay de 20/08, a 12 dias da venda) = 0,70 → desconto de 30% (com o eBay de hoje daria 53%)
  assert.deepEqual(calibrarEbay({ produtos: ps, vendas: vs }, m, '2026-10-28'), { desconto: 0.3, sets: 12, dias: 365, naData: 12, mesmaFase: 0 });
  // Sem histórico dessa altura e com o set já retirado, a venda não entra (o eBay de hoje não é comparável)
  const semHist = { brickset, bricklink: {}, ebay };
  assert.equal(calibrarEbay({ produtos: ps, vendas: vs }, semHist, '2026-10-28'), null);
  // O histórico só conta até 30 dias da venda
  assert.deepEqual(ebayNaData(m, '20000', '2026-09-10'), [100, 30]);
  assert.equal(ebayNaData({ ...m, ebay_hist: { '20000': [['2026-06-01', 90, 10]] } }, '20000', '2026-09-10'), null);
});

test('resumo do anúncio: lucro, mínimo a aceitar e quando baixar', () => {
  const merc = { brickset: { '2': ['2018-01-01', '2020-12-31', 50, null, 'Retired'] as never }, bricklink: { '2': { n: [55, 10] as [number, number] } } };
  const ctx = (ps: Produto[], hojeT: string) => ({ dados: { produtos: ps, vendas: [], definicoes: [], contas: [{ id: 'c1', nome: 'RM1' }] as never }, mercado: merc, hoje: hojeT });
  const d = produto({ id: 'd', set_numero: '2', preco_compra: 30, estado: 'anunciado', condicao: 'Novo e selado', preco_anuncio: 70, data_anuncio: '2026-10-01', conta_id: 'c1' });
  const r = resumoAnuncio(d, ctx([d], '2026-10-21'))!;
  assert.equal(r.conta, 'RM1');
  assert.equal(r.dias, 20);
  assert.equal(r.lucro, 40);
  assert.ok(r.chao > 30 && r.lucroChao > 0); // o mínimo dá sempre lucro
  assert.deepEqual(r.baixar, { preco: 65, quando: '2026-11-30', ja: false }); // 60 dias depois de anunciar
  // Passados 60 dias sem mexer no preço: baixar já
  assert.equal(resumoAnuncio(d, ctx([d], '2026-12-05'))!.baixar!.ja, true);
  // Por anunciar: sem resumo
  assert.equal(resumoAnuncio({ ...d, estado: 'por_anunciar' }, ctx([d], '2026-10-21')), null);
});

test('vendas por semana: de segunda a domingo, com as semanas sem vendas, lucro e gastos', async () => {
  const { inicioSemana } = await import('../src/lib/calc.ts');
  assert.equal(inicioSemana('2026-11-05'), '2026-11-02'); // quinta → segunda
  assert.equal(inicioSemana('2026-11-02'), '2026-11-02');
  assert.equal(inicioSemana('2026-11-08'), '2026-11-02'); // domingo → mesma semana
  const d: Dados = {
    pessoas: [], contas: [], compras: [], acertos: [], definicoes: [], anuncios: [],
    produtos: [produto({ id: 'p1', quantidade: 3, data_compra: '2026-10-12', preco_compra: 15, custos_adicionais: 0 })],
    vendas: [
      venda({ id: 'v1', produto_id: 'p1', data_venda: '2026-10-13', preco_venda: 20 }),
      venda({ id: 'v2', produto_id: 'p1', data_venda: '2026-10-14', preco_venda: 30 }),
      venda({ id: 'v3', produto_id: 'p1', data_venda: '2026-10-29', preco_venda: 10 }),
    ],
  };
  const e = estatisticas(d, { intervalo: { inicio: null, fim: null } }, '2026-11-05');
  assert.deepEqual(e.porSemana.map((w) => [w.semana, w.vendas]), [['2026-10-12', 2], ['2026-10-19', 0], ['2026-10-26', 1], ['2026-11-02', 0]]);
  // Gastos na semana da compra e lucro por semana
  assert.equal(e.porSemana[0].gasto, 15); // custo do produto na semana da compra
  assert.ok(e.porSemana[0].lucro > 0 && e.porSemana[0].lucro < e.porSemana[0].receita);
});

test('vendas no tempo: por mês com os meses vazios; por semana desde o início do período', () => {
  const d: Dados = {
    pessoas: [], contas: [], compras: [], acertos: [], definicoes: [], anuncios: [],
    produtos: [produto({ id: 'p1', quantidade: 3, data_compra: '2026-07-20', preco_compra: 15, custos_adicionais: 0 })],
    vendas: [
      venda({ id: 'v1', produto_id: 'p1', data_venda: '2026-07-25', preco_venda: 20 }),
      venda({ id: 'v2', produto_id: 'p1', data_venda: '2026-10-14', preco_venda: 30 }),
    ],
  };
  const e = estatisticas(d, { intervalo: { inicio: null, fim: null } }, '2026-11-05');
  assert.deepEqual(e.porMes.map((m) => [m.mes, m.vendas]), [['2026-07', 1], ['2026-08', 0], ['2026-09', 0], ['2026-10', 1], ['2026-11', 0]]);
  assert.equal(e.porMes[0].gasto, 15);
  // Últimos 90 dias: as semanas começam na semana do início do período, mesmo sem dados
  const n = estatisticas(d, { intervalo: { inicio: '2026-08-08', fim: '2026-11-05' } }, '2026-11-05');
  assert.equal(n.porSemana[0].semana, '2026-08-03');
  assert.equal(n.porSemana.at(-1)!.semana, '2026-11-02');
  assert.equal(n.porSemana.length, 14);
});

test('vezesNaConta: vendidos nessa conta + anunciados lá agora, só dos iguais', async () => {
  const { vezesNaConta } = await import('../src/lib/calc.ts');
  const produtos = [
    produto({ id: 'a', set_numero: '10311', quantidade: 3, estado: 'anunciado', conta_id: 'RM1' }),
    produto({ id: 'b', set_numero: '10311', estado: 'por_anunciar', conta_id: 'RM1' }), // não está anunciado: não conta
    produto({ id: 'c', set_numero: '99999', estado: 'anunciado', conta_id: 'RM1' }), // outro set
  ];
  const vendas = [
    venda({ id: 'v1', produto_id: 'a', conta_id: 'RM1' }),
    venda({ id: 'v2', produto_id: 'a', conta_id: 'CASS' }),
    venda({ id: 'v3', produto_id: 'a', conta_id: 'RM1', estado: 'cancelada' }),
  ];
  assert.equal(vezesNaConta({ produtos, vendas }, { set_numero: '10311', nome: '' }, 'RM1'), 2); // 1 vendida + 1 anunciada
  assert.equal(vezesNaConta({ produtos, vendas }, { set_numero: '10311', nome: '' }, 'CASS'), 1);
  assert.equal(vezesNaConta({ produtos, vendas }, { set_numero: '10311', nome: '' }, ''), 0);
});

test('pesquisa das Análises: categoria/subcategoria e texto sem acentos', async () => {
  const { correspondeFiltro } = await import('../src/lib/calc.ts');
  const sc = produto({ id: 'a', marca: 'LEGO', tema: 'Speed Champions', nome: 'Ferrari SF-24' });
  const pk = produto({ id: 'b', marca: 'Pokémon', tema: 'Booster', nome: '30th Celebration Booster Bundle' });
  assert.equal(correspondeFiltro(sc, { categoria: { marca: 'LEGO' } }), true);
  assert.equal(correspondeFiltro(pk, { categoria: { marca: 'LEGO' } }), false);
  assert.equal(correspondeFiltro(sc, { categoria: { marca: 'lego', tema: 'speed champions' } }), true);
  assert.equal(correspondeFiltro(pk, { texto: 'pokemon' }), true); // sem acentos
  assert.equal(correspondeFiltro(sc, { texto: 'ferrari', categoria: { marca: 'LEGO', tema: 'City' } }), false);
  // Vendas e gastos filtrados pela categoria
  const d: Dados = {
    pessoas: [], contas: [], compras: [], acertos: [], definicoes: [], anuncios: [],
    produtos: [{ ...sc, data_compra: '2026-10-01', preco_compra: 20, custos_adicionais: 0 }, { ...pk, data_compra: '2026-10-01', preco_compra: 35, custos_adicionais: 0 }],
    vendas: [venda({ produto_id: 'a', preco_venda: 30, data_venda: '2026-10-10' })],
  };
  const e = estatisticas(d, { intervalo: { inicio: null, fim: null }, categoria: { marca: 'LEGO' } }, '2026-11-07');
  assert.equal(e.gasto, 20);
  assert.equal(e.recebido, 30);
});

test('pvpDoProduto: PVP escrito à mão para produtos sem PVP na Brickset', async () => {
  const { pvpDoProduto, CHAVE_PVPS } = await import('../src/lib/plano.ts');
  const p = produto({ id: 'pk', nome: '30th Celebration EX Box Greninja', set_numero: null, marca: 'Pokémon' });
  const dados = (pvps: Record<string, number>) =>
    ({ pessoas: [], contas: [], compras: [], acertos: [], produtos: [p], vendas: [], definicoes: [{ chave: CHAVE_PVPS, valor: pvps }] }) as unknown as Dados;
  const ctx = (d: Dados) => ({ dados: d, mercado: null, hoje: '2026-11-07' }) as never;
  assert.equal(pvpDoProduto(p, ctx(dados({}))), null);
  const { chaveComparacao } = await import('../src/lib/calc.ts');
  assert.deepEqual(pvpDoProduto(p, ctx(dados({ [chaveComparacao(p)]: 49.99 }))), { valor: 49.99, manual: true });
});

test('infoMercado: peso e medidas da caixa vêm da Brickset quando existem', () => {
  const m = {
    brickset: {
      '10305': ['2022-01-01', null, 399.99, null, 'Retail', 7250, [58, 48, 18]],
      '60400': ['2024-01-01', null, 9.99, null, 'Retail'],
    },
    bricklink: {},
  } as never;
  const com = infoMercado(m, '10305-1', '2026-11-08')!;
  assert.equal(com.pesoG, 7250);
  assert.deepEqual(com.medidasCm, [58, 48, 18]);
  const sem = infoMercado(m, '60400', '2026-11-08')!;
  assert.equal(sem.pesoG, null);
  assert.equal(sem.medidasCm, null);
});

test('ondeAnunciado: uma linha por plataforma, Vinted primeiro, conta sem "(Wallapop)"', () => {
  const contas = [
    { id: 'c1', nome: 'RM1' },
    { id: 'c2', nome: 'RM1 (Wallapop)' },
  ] as Conta[];
  const base = { produto_id: 'p1', precos: [], fim: null, motivo: null, aproximado: false, id_externo: null };
  const linhas = ondeAnunciado(
    [
      { ...base, id: 'a2', conta_id: 'c2', plataforma: 'wallapop', preco: 51, inicio: '2026-11-30T10:00:00Z' },
      { ...base, id: 'a1', conta_id: 'c1', plataforma: 'vinted', preco: 51, inicio: '2026-11-18T10:00:00Z' },
    ],
    contas,
    '2026-11-30',
  );
  assert.deepEqual(linhas.map((l) => [l.plataforma, l.conta, l.dias]), [['Vinted', 'RM1', 12], ['Wallapop', 'RM1', 0]]);
});
