// Todos os cálculos de custos, lucro, limites e estatísticas.
// Funções puras, sem acesso à interface, para poderem ser testadas.
//
// CONCEITO "função pura": recebe dados e devolve um resultado, sem ler nem alterar mais nada
// (nem ecrã, nem base de dados). Por isso é fácil de testar (tests/calc.test.ts) e de confiar.
//
// FÓRMULAS PRINCIPAIS
//   custo unitário  = (preço de compra + custos adicionais) ÷ quantidade
//   líquido         = preço de venda − comissão − portes − outros custos
//   lucro da venda  = líquido − custo unitário × unidades vendidas
//   Só contam vendas "concluídas" (as canceladas/devolvidas valem 0).

import { produtoNovo } from './anuncio';
import { naCategoria, normalizar } from './categorias';
import type { FiltroCategoria } from './categorias';
import { dataLocal } from './format';
import type { Compra, Conta, Dados, EstadoProduto, Produto, Venda } from './types';

/** Arredondar a cêntimos (o EPSILON evita erros como 1.005 → 1.00). */
export const arred = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const soma = (xs: number[]) => arred(xs.reduce((a, b) => a + b, 0));

// ---------- Produtos e vendas ----------

/** Quanto custou o produto, com portes e outros custos (todas as unidades). */
export const custoTotalProduto = (p: Produto) => arred((p.preco_compra || 0) + (p.custos_adicionais || 0));
/** Custo de uma unidade. */
export const custoUnitario = (p: Produto) => custoTotalProduto(p) / Math.max(p.quantidade || 1, 1);

/** Uma venda conta para o lucro se estiver concluída (uma venda passa logo a concluída). */
export const vendaValida = (v: Venda) => v.estado === 'concluida';

/** O que fica da venda depois dos custos da própria venda. */
export const liquidoVenda = (v: Venda) =>
  arred((v.preco_venda || 0) - (v.comissao || 0) - (v.portes || 0) - (v.outros_custos || 0));

/** Custo das unidades vendidas nesta venda. */
export const custoVenda = (v: Venda, p: Produto | undefined) =>
  p ? arred(custoUnitario(p) * (v.quantidade || 1)) : 0;

/** Lucro de uma venda (0 se cancelada ou devolvida). */
export const lucroVenda = (v: Venda, p: Produto | undefined) =>
  vendaValida(v) ? arred(liquidoVenda(v) - custoVenda(v, p)) : 0;

// Índice "produto → vendas", feito uma vez por lista de vendas. Muitos ecrãs perguntam as unidades
// vendidas de cada produto; percorrer todas as vendas para cada produto ficava lento com milhares
// de vendas (produtos × vendas). As listas de dados nunca se alteram no sítio (a app cria listas
// novas, ver lib/memo.ts), por isso o índice de uma lista serve enquanto ela existir.
const indiceVendas = new WeakMap<Venda[], Map<string, Venda[]>>();

/** As vendas de um produto (todas, de qualquer estado), pelo índice. */
export function vendasDoProduto(produtoId: string, vendas: Venda[]): Venda[] {
  let idx = indiceVendas.get(vendas);
  if (!idx) {
    idx = new Map();
    for (const v of vendas) {
      const l = idx.get(v.produto_id);
      if (l) l.push(v);
      else idx.set(v.produto_id, [v]);
    }
    indiceVendas.set(vendas, idx);
  }
  return idx.get(produtoId) ?? [];
}

/** Quantas unidades de um produto já foram vendidas (opcionalmente sem contar uma venda, ao editá-la). */
export function unidadesVendidas(produtoId: string, vendas: Venda[], ignorarVendaId?: string) {
  return vendasDoProduto(produtoId, vendas)
    .filter((v) => vendaValida(v) && v.id !== ignorarVendaId)
    .reduce((a, v) => a + (v.quantidade || 1), 0);
}

/** Quantas unidades ainda há para vender. */
export function unidadesDisponiveis(p: Produto, vendas: Venda[]) {
  if (p.estado === 'devolvido' || p.estado === 'cancelado') return 0;
  return Math.max((p.quantidade || 1) - unidadesVendidas(p.id, vendas), 0);
}

/** Estado que o produto deve ter depois de as vendas mudarem. */
export function estadoAposVendas(p: Produto, vendas: Venda[]): EstadoProduto {
  if (p.estado === 'devolvido' || p.estado === 'cancelado') return p.estado;
  const vendidas = unidadesVendidas(p.id, vendas);
  if (vendidas >= (p.quantidade || 1)) return 'vendido';
  if (p.estado === 'vendido') return p.data_anuncio ? 'anunciado' : 'por_anunciar';
  return p.estado;
}

/** Está em stock (por anunciar ou anunciado). */
export const emInventario = (p: Produto) => p.estado === 'por_anunciar' || p.estado === 'anunciado';

/**
 * Quantas unidades deste produto (e dos iguais, mesmo set ou nome) já passaram por esta conta da
 * Vinted: as vendidas nela mais as que estão lá anunciadas agora. A Vinted reclama quando uma conta
 * vende muitos artigos iguais, por isso a janela Anunciar avisa a partir de 2 (pedido do Ricardo).
 * Os anúncios retirados sem venda não contam.
 */
export function vezesNaConta(d: Pick<Dados, 'produtos' | 'vendas'> & Partial<Pick<Dados, 'anuncios'>>, p: Pick<Produto, 'set_numero' | 'nome'>, contaId: string): number {
  if (!contaId) return 0;
  const chave = chaveComparacao(p);
  let n = 0;
  for (const x of d.produtos) {
    if (chaveComparacao(x) !== chave) continue;
    // Anunciado agora nesta conta (com anúncios por plataforma, pela tabela; senão pelo resumo)
    const aqui = d.anuncios ? d.anuncios.some((a) => !a.fim && a.produto_id === x.id && a.conta_id === contaId) : x.estado === 'anunciado' && x.conta_id === contaId;
    if (aqui) n += 1;
    for (const v of vendasDoProduto(x.id, d.vendas)) if (vendaValida(v) && v.conta_id === contaId) n += v.quantidade || 1;
  }
  return n;
}

/** Chave para comparar produtos iguais: número do set ou, se não houver, o nome. */
export function chaveComparacao(p: Pick<Produto, 'set_numero' | 'nome'>) {
  const set = (p.set_numero || '').trim();
  if (set) return `set:${set.toLowerCase()}`;
  return `nome:${p.nome.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/**
 * Chave do set para planos e fotografias: o set (ou nome) e se é novo ou usado. As fotografias são
 * do set (servem a todas as unidades iguais) e os planos decidem-se por set + condição.
 */
export const chavePlano = (p: Produto) => `${chaveComparacao(p)}|${produtoNovo(p) ? 'novo' : 'usado'}`;

// ---------- Compras ----------

/** Mediana de uma lista de números (null se vazia). Usada nas Análises, nas avaliações e na calibração do eBay. */
export function mediana(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Total pago numa compra. */
/**
 * Total de uma compra = a soma do custo dos seus produtos (pedido do Ricardo, nov/2026). O preço de
 * cada produto é o que conta: ao corrigir um produto (ou apagá-lo), a compra acompanha. Os valores
 * guardados na própria compra (valor dos artigos, portes) só servem para repartir o custo ao registar.
 *   ex.: compra registada a 45 €, produto corrigido para 12 € → a compra passa a valer 12 €.
 */
export const totalCompra = (c: Pick<Compra, 'id'>, produtos: Produto[]) =>
  arred(soma(produtos.filter((p) => p.compra_id === c.id).map(custoTotalProduto)));

export interface ItemCompra {
  quantidade: number;
  preco: number; // usado no modo "individual"
}

/**
 * Distribui o valor de uma compra pelos produtos.
 * - "igual": o valor dos artigos é dividido pelas unidades;
 * - "individual": cada produto tem o seu preço.
 * Os portes e outros custos são sempre distribuídos em proporção ao preço de cada produto
 * (ou às unidades, se os preços forem todos zero). Os cêntimos que sobram vão para o último.
 */
export function distribuirCompra(
  c: Pick<Compra, 'valor_artigos' | 'portes' | 'outros_custos' | 'distribuicao'>,
  itens: ItemCompra[],
): { preco_compra: number; custos_adicionais: number }[] {
  if (!itens.length) return [];
  const qtds = itens.map((i) => Math.max(i.quantidade || 1, 1));
  const totalQtd = qtds.reduce((a, b) => a + b, 0);

  const precos =
    c.distribuicao === 'igual'
      ? repartir(c.valor_artigos || 0, qtds.map((q) => q / totalQtd))
      : itens.map((i) => arred(i.preco || 0));

  const base = precos.reduce((a, b) => a + b, 0);
  const pesos = base > 0 ? precos.map((p) => p / base) : qtds.map((q) => q / totalQtd);
  const extras = repartir((c.portes || 0) + (c.outros_custos || 0), pesos);

  return precos.map((p, i) => ({ preco_compra: p, custos_adicionais: extras[i] }));
}

/** Reparte um valor por pesos, garantindo que a soma dá exatamente o total. */
export function repartir(total: number, pesos: number[]): number[] {
  const partes = pesos.map((w) => arred(total * w));
  const diferenca = arred(total - partes.reduce((a, b) => a + b, 0));
  if (partes.length) partes[partes.length - 1] = arred(partes[partes.length - 1] + diferenca);
  return partes;
}

// ---------- Datas ----------

export function diasEntre(de: string, ate: string) {
  const a = Date.UTC(+de.slice(0, 4), +de.slice(5, 7) - 1, +de.slice(8, 10));
  const b = Date.UTC(+ate.slice(0, 4), +ate.slice(5, 7) - 1, +ate.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

/** Data AAAA-MM-DD mais n dias. */
export function somarDias(d: string, n: number) {
  const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  x.setDate(x.getDate() + n);
  return dataLocal(x);
}

/** Segunda-feira da semana de uma data AAAA-MM-DD. */
export function inicioSemana(d: string) {
  const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return somarDias(d.slice(0, 10), -((x.getDay() + 6) % 7));
}

/** Intervalo de datas; null = sem limite desse lado. */
export interface Intervalo {
  inicio: string | null; // inclusivo
  fim: string | null; // inclusivo
}

/** A data está dentro do intervalo? (Um intervalo vazio aceita tudo, até datas em falta.) */
export const dentro = (d: string | null | undefined, i: Intervalo) =>
  (!i.inicio && !i.fim) || (!!d && (!i.inicio || d.slice(0, 10) >= i.inicio) && (!i.fim || d.slice(0, 10) <= i.fim));

/** Períodos rápidos dos filtros ("Este mês", "Este ano", …). */
export type Predefinicao = 'mes' | 'mes_anterior' | '30d' | '90d' | 'ano' | 'tudo';

export const PREDEFINICOES: { valor: Predefinicao; nome: string }[] = [
  { valor: 'mes', nome: 'Este mês' },
  { valor: 'mes_anterior', nome: 'Mês passado' },
  { valor: '30d', nome: 'Últimos 30 dias' },
  { valor: '90d', nome: 'Últimos 90 dias' },
  { valor: 'ano', nome: 'Este ano' },
  { valor: 'tudo', nome: 'Sempre' },
];

/** Converte um período rápido em datas concretas, a partir de hoje. */
export function intervaloDe(p: Predefinicao, hoje: string): Intervalo {
  const a = hoje.slice(0, 4);
  const m = hoje.slice(5, 7);
  switch (p) {
    case 'mes':
      return { inicio: `${a}-${m}-01`, fim: hoje };
    case 'mes_anterior': {
      const fim = somarDias(`${a}-${m}-01`, -1);
      return { inicio: `${fim.slice(0, 7)}-01`, fim };
    }
    case '30d':
      return { inicio: somarDias(hoje, -29), fim: hoje };
    case '90d':
      return { inicio: somarDias(hoje, -89), fim: hoje };
    case 'ano':
      return { inicio: `${a}-01-01`, fim: hoje };
    default:
      return { inicio: null, fim: null };
  }
}

// ---------- Limites das contas ----------

export function periodoConta(c: Conta, hoje: string): Intervalo & { descricao: string } {
  const a = hoje.slice(0, 4);
  const m = hoje.slice(5, 7);
  switch (c.periodo) {
    case 'semanal': {
      const d = new Date(+a, +m - 1, +hoje.slice(8, 10));
      const desdeSegunda = (d.getDay() + 6) % 7;
      const inicio = somarDias(hoje, -desdeSegunda);
      return { inicio, fim: somarDias(inicio, 6), descricao: 'esta semana' };
    }
    case 'anual':
      return { inicio: `${a}-01-01`, fim: `${a}-12-31`, descricao: 'este ano' };
    case 'rolante': {
      const n = Math.max(c.periodo_dias || 30, 1);
      return { inicio: somarDias(hoje, -(n - 1)), fim: hoje, descricao: `últimos ${n} dias` };
    }
    case 'personalizado':
      return { inicio: c.periodo_inicio, fim: c.periodo_fim, descricao: 'período definido' };
    default: {
      const fim = somarDias(`${m === '12' ? +a + 1 : a}-${m === '12' ? '01' : String(+m + 1).padStart(2, '0')}-01`, -1);
      return { inicio: `${a}-${m}-01`, fim, descricao: 'este mês' };
    }
  }
}

export type Nivel = 'ok' | 'aviso' | 'excedido' | 'sem_limite';

export interface UsoLimite {
  nome: string;
  usado: number;
  limite: number | null;
  restante: number | null;
  pct: number;
  nivel: Nivel;
  dinheiro: boolean;
}

/** Calcula quanto de um limite já foi usado e o nível (ok / aviso / excedido). */
function uso(nome: string, usado: number, limite: number | null, alertaPct: number, dinheiro = false): UsoLimite {
  if (limite === null || limite === undefined || limite <= 0) {
    return { nome, usado, limite: null, restante: null, pct: 0, nivel: 'sem_limite', dinheiro };
  }
  const pct = (usado / limite) * 100;
  const nivel: Nivel = pct >= 100 ? 'excedido' : pct >= alertaPct ? 'aviso' : 'ok';
  return { nome, usado, limite, restante: arred(Math.max(limite - usado, 0)), pct, nivel, dinheiro };
}

/** Resumo do uso dos limites de uma conta. */
export interface UsoConta {
  conta: Conta;
  periodo: Intervalo & { descricao: string };
  limites: UsoLimite[];
  nivel: Nivel;
  anunciosAtivos: number;
  vendasPeriodo: number;
  valorPeriodo: number;
  externas: number; // vendas fora da app incluídas
  externasValor: number;
}

/** Vendas feitas na conta mas fora do negócio: só contam para os limites (guardadas em Definições). */
export interface VendaExterna {
  conta_id: string;
  data: string;
  valor: number;
  descricao?: string;
}

export const CHAVE_EXTERNAS = 'vendas_externas';
/** Vendas da app que a Vinted não conta (ex.: canceladas lá mas pagas por fora). */
export const CHAVE_FORA_LIMITES = 'vendas_fora_limites';

export function vendasForaLimites(d: Pick<Dados, 'definicoes'>): Set<string> {
  const v = d.definicoes?.find((x) => x.chave === CHAVE_FORA_LIMITES)?.valor as unknown;
  return new Set(Array.isArray(v) ? (v as string[]) : []);
}

export function vendasExternas(d: Pick<Dados, 'definicoes'>): VendaExterna[] {
  const v = d.definicoes?.find((x) => x.chave === CHAVE_EXTERNAS)?.valor as unknown;
  return Array.isArray(v) ? (v as VendaExterna[]) : [];
}

/**
 * Uso dos limites de uma conta no período atual: anúncios ativos, n.º de vendas e valor vendido.
 * Conta as vendas da app nessa conta + as vendas fora da app (vendas_externas),
 * e ignora as que a Vinted não conta (vendas_fora_limites).
 */
export function usoConta(c: Conta, d: Pick<Dados, 'produtos' | 'vendas'> & Partial<Pick<Dados, 'definicoes' | 'anuncios'>>, hoje: string): UsoConta {
  const periodo = periodoConta(c, hoje);
  // Anúncios abertos nesta conta (tabela anuncios, nov/2026); sem a tabela, pelo resumo do produto
  const anunciosAtivos = d.anuncios
    ? d.anuncios.filter((a) => !a.fim && a.conta_id === c.id).length
    : d.produtos.filter((p) => p.conta_id === c.id && p.estado === 'anunciado').length;
  const fora = vendasForaLimites({ definicoes: d.definicoes ?? [] });
  const vendas = d.vendas.filter((v) => v.conta_id === c.id && vendaValida(v) && dentro(v.data_venda, periodo) && !fora.has(v.id));
  const externas = vendasExternas({ definicoes: d.definicoes ?? [] }).filter((x) => x.conta_id === c.id && dentro(x.data, periodo));
  const externasValor = soma(externas.map((x) => x.valor));
  const vendasPeriodo = vendas.length + externas.length;
  const valorPeriodo = arred(soma(vendas.map((v) => v.preco_venda)) + externasValor);
  const alerta = c.alerta_pct || 80;
  const limites = [
    uso('Anúncios ativos', anunciosAtivos, c.limite_anuncios, alerta),
    uso(`Vendas (${periodo.descricao})`, vendasPeriodo, c.limite_vendas, alerta),
    uso(`Valor vendido (${periodo.descricao})`, valorPeriodo, c.limite_valor, alerta, true),
  ];
  const ordem: Nivel[] = ['sem_limite', 'ok', 'aviso', 'excedido'];
  const nivel = limites.reduce<Nivel>((n, l) => (ordem.indexOf(l.nivel) > ordem.indexOf(n) ? l.nivel : n), 'sem_limite');
  return { conta: c, periodo, limites, nivel, anunciosAtivos, vendasPeriodo, valorPeriodo, externas: externas.length, externasValor };
}

// ---------- Estatísticas ----------

export interface Filtro {
  intervalo: Intervalo;
  pessoaId?: string;
  contaId?: string;
  texto?: string;
  /** Categoria/subcategoria escolhida na pesquisa (como nos Produtos). */
  categoria?: FiltroCategoria | null;
}

export interface LinhaGrupo {
  chave: string;
  nome: string;
  vendas: number;
  unidades: number;
  receita: number; // valor líquido
  lucro: number;
}

export interface LinhaSet {
  chave: string;
  nome: string;
  setNumero: string | null;
  compradas: number;
  vendidas: number;
  custoMedioCompra: number | null; // por unidade
  precoMedioVenda: number | null; // por unidade, preço de venda
  lucroMedio: number | null; // por unidade
  diasMedios: number | null;
}

export interface LinhaCategoria {
  nome: string;
  vendas: number;
  custo: number;
  lucro: number;
  roi: number | null; // lucro / custo
}

/** Tudo o que o Painel e as Análises mostram. */
export interface Estatisticas {
  gasto: number;
  recebido: number;
  lucro: number;
  vendasConcluidas: number;
  inventarioUnidades: number;
  inventarioCusto: number;
  inventarioProdutos: number;
  diasMediosVenda: number | null;
  margem: number | null; // lucro / custo das vendas
  /** Por mês: vendas, recebido, lucro e gastos, com os meses vazios, do início do período (ou dos dados) até ao fim. */
  porMes: { mes: string; vendas: number; lucro: number; receita: number; gasto: number }[];
  /** Por semana (de segunda a domingo): vendas, recebido, lucro e gastos em compras, sem saltar semanas vazias; do início ao fim do período (sem início, as últimas 26). */
  porSemana: { semana: string; vendas: number; receita: number; lucro: number; gasto: number }[];
  porConta: LinhaGrupo[];
  porPessoa: LinhaGrupo[];
  porCategoria: LinhaCategoria[];
  porSubcategoria: LinhaCategoria[];
  porSet: LinhaSet[];
  tempos: { produto: Produto; dias: number; venda: Venda }[];
  parados: { produto: Produto; dias: number; desde: string }[];
}

/** O produto corresponde ao texto de pesquisa? (nome, set, tema, marca, descrição; sem ligar a maiúsculas nem acentos) */
export function correspondeTexto(p: Produto | undefined, texto?: string) {
  const t = normalizar(texto);
  if (!t) return true;
  if (!p) return false;
  return [p.nome, p.set_numero, p.tema, p.marca, p.descricao].some((x) => normalizar(x).includes(t));
}

/** O produto passa o filtro de pesquisa: o texto e a categoria/subcategoria escolhida. */
export function correspondeFiltro(p: Produto | undefined, f: Pick<Filtro, 'texto' | 'categoria'>) {
  if (!correspondeTexto(p, f.texto)) return false;
  if (!f.categoria) return true;
  return !!p && naCategoria(p, f.categoria);
}

/**
 * Calcula todas as estatísticas para um período e filtros.
 * Lucro e recebido contam as vendas concluídas.
 * O inventário é sempre o estado atual (não depende do período).
 */
export function estatisticas(d: Dados, f: Filtro, hoje: string): Estatisticas {
  const produtoPorId = new Map(d.produtos.map((p) => [p.id, p]));
  const compraPorId = new Map(d.compras.map((c) => [c.id, c]));

  // Gastos: o custo de cada produto (pedido do Ricardo: o preço do produto é o que conta), na data
  // da compra a que pertence (ou na sua data de compra, se foi registado sem compra). Com filtro de
  // texto ou conta, só os produtos correspondentes.
  const comprasFiltradas = d.compras.filter((c) => dentro(c.data, f.intervalo) && (!f.pessoaId || c.pessoa_id === f.pessoaId));
  const compraFiltrada = new Set(comprasFiltradas.map((c) => c.id));
  const produtosGasto = d.produtos.filter(
    (p) =>
      (p.compra_id
        ? compraFiltrada.has(p.compra_id)
        : dentro(p.data_compra, f.intervalo) && (!f.pessoaId || p.pessoa_id === f.pessoaId)) &&
      (!f.contaId || p.conta_id === f.contaId) &&
      correspondeFiltro(p, f),
  );
  // A data do gasto de cada produto: a da compra (ou a data de compra do produto, sem compra).
  const dataGasto = (p: Produto) => (p.compra_id ? compraPorId.get(p.compra_id)?.data ?? null : p.data_compra);
  const gasto = arred(soma(produtosGasto.map(custoTotalProduto)));

  // Vendas
  const vendasFiltradas = d.vendas.filter(
    (v) =>
      vendaValida(v) &&
      dentro(v.data_venda, f.intervalo) &&
      (!f.pessoaId || v.pessoa_id === f.pessoaId) &&
      (!f.contaId || v.conta_id === f.contaId) &&
      correspondeFiltro(produtoPorId.get(v.produto_id), f),
  );
  const concluidas = vendasFiltradas.filter((v) => v.estado === 'concluida');
  const recebido = soma(concluidas.map(liquidoVenda));
  const lucro = soma(concluidas.map((v) => lucroVenda(v, produtoPorId.get(v.produto_id))));
  const custoVendido = soma(concluidas.map((v) => custoVenda(v, produtoPorId.get(v.produto_id))));

  // Inventário (estado atual, não depende do período)
  const inventario = d.produtos.filter(
    (p) =>
      emInventario(p) &&
      (!f.pessoaId || p.pessoa_id === f.pessoaId) &&
      (!f.contaId || p.conta_id === f.contaId) &&
      correspondeFiltro(p, f),
  );
  let inventarioUnidades = 0;
  let inventarioCusto = 0;
  for (const p of inventario) {
    const u = unidadesDisponiveis(p, d.vendas);
    inventarioUnidades += u;
    inventarioCusto += custoUnitario(p) * u;
  }

  // Tempo entre compra e venda (vendas concluídas)
  const tempos = concluidas
    .map((v) => {
      const p = produtoPorId.get(v.produto_id);
      const dataCompra = p?.data_compra || (p?.compra_id ? compraPorId.get(p.compra_id)?.data : null);
      if (v.notas?.includes('data de venda desconhecida')) return null; // importadas sem data: distorciam a média
      return p && dataCompra ? { produto: p, venda: v, dias: Math.max(diasEntre(dataCompra, v.data_venda), 0) } : null;
    })
    .filter((x): x is { produto: Produto; venda: Venda; dias: number } => !!x)
    .sort((a, b) => b.dias - a.dias);
  const diasMediosVenda = tempos.length ? tempos.reduce((a, t) => a + t.dias, 0) / tempos.length : null;

  // Vendas e gastos agrupados no tempo (por mês e por semana). Cada grupo tem o n.º de vendas, o
  // recebido, o lucro e os gastos em compras (o custo de cada produto na data da compra).
  const agruparNoTempo = (chaveDe: (data: string) => string) => {
    const grupos = new Map<string, { vendas: number; receita: number; lucro: number; gasto: number }>();
    const grupo = (data: string) => {
      const k = chaveDe(data);
      let x = grupos.get(k);
      if (!x) grupos.set(k, (x = { vendas: 0, receita: 0, lucro: 0, gasto: 0 }));
      return x;
    };
    for (const v of concluidas) {
      const x = grupo(v.data_venda);
      x.vendas += 1;
      x.receita += liquidoVenda(v);
      x.lucro += lucroVenda(v, produtoPorId.get(v.produto_id));
    }
    for (const p of produtosGasto) {
      const data = dataGasto(p);
      if (data) grupo(data).gasto += custoTotalProduto(p);
    }
    return grupos;
  };
  // O fim dos eixos: o fim do período, ou hoje se o período ainda não acabou.
  const fimEixo = f.intervalo.fim && f.intervalo.fim < hoje ? f.intervalo.fim : hoje;

  // Por mês: do início do período (ou do 1.º mês com dados) até ao fim, com os meses vazios.
  const meses = agruparNoTempo((data) => data.slice(0, 7));
  const porMes: Estatisticas['porMes'] = [];
  if (meses.size) {
    const ultimo = fimEixo.slice(0, 7);
    let k = f.intervalo.inicio ? f.intervalo.inicio.slice(0, 7) : [...meses.keys()].sort()[0];
    for (; k <= ultimo; k = somarDias(`${k}-28`, 7).slice(0, 7)) {
      const m = meses.get(k);
      porMes.push({ mes: k, vendas: m?.vendas ?? 0, lucro: arred(m?.lucro ?? 0), receita: arred(m?.receita ?? 0), gasto: arred(m?.gasto ?? 0) });
    }
  }

  // Por semana (pedido do Ricardo): de segunda a domingo, incluindo as semanas vazias (para se ver
  // a quebra). Com um período, vai da semana do início à do fim; sem início, as últimas 26 semanas.
  const semanas = agruparNoTempo(inicioSemana);
  const porSemana: Estatisticas['porSemana'] = [];
  if (semanas.size) {
    const fimSemanas = inicioSemana(fimEixo);
    let k: string;
    if (f.intervalo.inicio) k = inicioSemana(f.intervalo.inicio);
    else {
      const primeira = [...semanas.keys()].sort()[0];
      k = somarDias(fimSemanas, -7 * 25);
      if (k < primeira) k = primeira;
    }
    for (; k <= fimSemanas; k = somarDias(k, 7)) {
      const w = semanas.get(k);
      porSemana.push({ semana: k, vendas: w?.vendas ?? 0, receita: arred(w?.receita ?? 0), lucro: arred(w?.lucro ?? 0), gasto: arred(w?.gasto ?? 0) });
    }
  }

  // Agrupamentos
  const agrupar = (chaveDe: (v: Venda) => string | null, nomeDe: (k: string) => string): LinhaGrupo[] => {
    const g = new Map<string, LinhaGrupo>();
    for (const v of concluidas) {
      const k = chaveDe(v) ?? '—';
      let l = g.get(k);
      if (!l) g.set(k, (l = { chave: k, nome: k === '—' ? 'Sem indicação' : nomeDe(k), vendas: 0, unidades: 0, receita: 0, lucro: 0 }));
      l.vendas += 1;
      l.unidades += v.quantidade || 1;
      l.receita = arred(l.receita + liquidoVenda(v));
      l.lucro = arred(l.lucro + lucroVenda(v, produtoPorId.get(v.produto_id)));
    }
    return [...g.values()].sort((a, b) => b.lucro - a.lucro);
  };
  const nomeConta = (id: string) => d.contas.find((c) => c.id === id)?.nome ?? 'Conta apagada';
  const nomePessoa = (id: string) => d.pessoas.find((p) => p.id === id)?.nome ?? 'Pessoa apagada';
  const porConta = agrupar((v) => v.conta_id, nomeConta);
  const porPessoa = agrupar((v) => v.pessoa_id, nomePessoa);

  // Por categoria (marca) e subcategoria (tema), com ROI
  const porCat = (chave: (p: Produto) => string) => {
    const g = new Map<string, LinhaCategoria>();
    for (const v of concluidas) {
      const p = produtoPorId.get(v.produto_id);
      if (!p) continue;
      const k = chave(p);
      let l = g.get(k);
      if (!l) g.set(k, (l = { nome: k, vendas: 0, custo: 0, lucro: 0, roi: null }));
      l.vendas += v.quantidade || 1;
      l.custo = arred(l.custo + custoVenda(v, p));
      l.lucro = arred(l.lucro + lucroVenda(v, p));
    }
    return [...g.values()].map((l) => ({ ...l, roi: l.custo > 0 ? l.lucro / l.custo : null })).sort((a, b) => b.lucro - a.lucro);
  };
  const porCategoria = porCat((p) => p.marca?.trim() || 'Sem categoria');
  const porSubcategoria = porCat((p) => [p.marca?.trim() || 'Sem categoria', p.tema?.trim()].filter(Boolean).join(' › '));

  // Comparação de produtos iguais (todos os produtos que correspondem aos filtros)
  const sets = new Map<
    string,
    { nome: string; setNumero: string | null; compradas: number; custo: number; vendidas: number; precoVenda: number; lucro: number; dias: number[] }
  >();
  for (const p of d.produtos) {
    if (!correspondeFiltro(p, f)) continue;
    if (f.pessoaId && p.pessoa_id !== f.pessoaId) continue;
    if (p.estado === 'cancelado') continue;
    const k = chaveComparacao(p);
    let s = sets.get(k);
    if (!s) sets.set(k, (s = { nome: p.nome, setNumero: p.set_numero?.trim() || null, compradas: 0, custo: 0, vendidas: 0, precoVenda: 0, lucro: 0, dias: [] }));
    s.compradas += p.quantidade || 1;
    s.custo += custoTotalProduto(p);
  }
  for (const v of concluidas) {
    const p = produtoPorId.get(v.produto_id);
    if (!p) continue;
    const s = sets.get(chaveComparacao(p));
    if (!s) continue;
    s.vendidas += v.quantidade || 1;
    s.precoVenda += v.preco_venda;
    s.lucro += lucroVenda(v, p);
  }
  for (const t of tempos) sets.get(chaveComparacao(t.produto))?.dias.push(t.dias);
  const porSet: LinhaSet[] = [...sets.entries()]
    .map(([chave, s]) => ({
      chave,
      nome: s.nome,
      setNumero: s.setNumero,
      compradas: s.compradas,
      vendidas: s.vendidas,
      custoMedioCompra: s.compradas ? arred(s.custo / s.compradas) : null,
      precoMedioVenda: s.vendidas ? arred(s.precoVenda / s.vendidas) : null,
      lucroMedio: s.vendidas ? arred(s.lucro / s.vendidas) : null,
      diasMedios: s.dias.length ? Math.round(s.dias.reduce((a, b) => a + b, 0) / s.dias.length) : null,
    }))
    .sort((a, b) => b.vendidas - a.vendidas || b.compradas - a.compradas || a.nome.localeCompare(b.nome));

  // Produtos anunciados sem venda, há quanto tempo
  const parados = d.produtos
    .filter(
      (p) =>
        p.estado === 'anunciado' &&
        (!f.pessoaId || p.pessoa_id === f.pessoaId) &&
        (!f.contaId || p.conta_id === f.contaId) &&
        correspondeFiltro(p, f),
    )
    .map((p) => {
      const desde = p.data_anuncio || p.data_compra || (p.criado_em || hoje).slice(0, 10);
      return { produto: p, desde, dias: Math.max(diasEntre(desde, hoje), 0) };
    })
    .sort((a, b) => b.dias - a.dias);

  return {
    gasto,
    recebido,
    lucro,
    vendasConcluidas: concluidas.length,
    inventarioUnidades,
    inventarioCusto: arred(inventarioCusto),
    inventarioProdutos: inventario.length,
    diasMediosVenda,
    margem: custoVendido > 0 ? lucro / custoVendido : null,
    porMes,
    porSemana,
    porConta,
    porPessoa,
    porCategoria,
    porSubcategoria,
    porSet,
    tempos,
    parados,
  };
}

// ---------- Lotes de compra (por mês de compra) ----------

export interface Lote {
  mes: string | null; // AAAA-MM, ou null sem data
  unidades: number;
  vendidas: number;
  gasto: number;
  recebido: number; // líquido das vendas concluídas
  lucro: number; // lucro realizado
  porVenderCusto: number;
}

/** Agrupa os produtos pelo mês de compra: gasto, vendido, lucro e o que ainda está por vender. */
export function lotes(d: Pick<Dados, 'produtos' | 'vendas'>): Lote[] {
  const m = new Map<string, Lote>();
  const vendasDe = new Map<string, Venda[]>();
  for (const v of d.vendas) if (v.estado === 'concluida') vendasDe.set(v.produto_id, [...(vendasDe.get(v.produto_id) ?? []), v]);
  for (const p of d.produtos) {
    if (p.estado === 'cancelado') continue;
    const k = p.data_compra ? p.data_compra.slice(0, 7) : '';
    let l = m.get(k);
    if (!l) m.set(k, (l = { mes: k || null, unidades: 0, vendidas: 0, gasto: 0, recebido: 0, lucro: 0, porVenderCusto: 0 }));
    l.unidades += p.quantidade || 1;
    l.gasto = arred(l.gasto + custoTotalProduto(p));
    for (const v of vendasDe.get(p.id) ?? []) {
      l.vendidas += v.quantidade || 1;
      l.recebido = arred(l.recebido + liquidoVenda(v));
      l.lucro = arred(l.lucro + lucroVenda(v, p));
    }
    if (emInventario(p)) l.porVenderCusto = arred(l.porVenderCusto + custoUnitario(p) * unidadesDisponiveis(p, d.vendas));
  }
  return [...m.values()].sort((a, b) => (b.mes ?? '').localeCompare(a.mes ?? ''));
}

// ---------- Idade do stock ----------

export interface FaixaIdade {
  nome: string;
  unidades: number;
  custo: number;
}

/** Há quanto tempo o stock está parado, por faixas. */
export interface IdadeStock {
  faixas: FaixaIdade[];
  antigos: { produto: Produto; dias: number | null; unidades: number }[];
}

/** Distribui o stock atual por faixas de idade (desde a compra) e lista os mais antigos. */
export function idadeStock(d: Pick<Dados, 'produtos' | 'vendas'>, hoje: string): IdadeStock {
  const faixas: FaixaIdade[] = [
    { nome: 'Menos de 3 meses', unidades: 0, custo: 0 },
    { nome: '3 a 6 meses', unidades: 0, custo: 0 },
    { nome: '6 a 12 meses', unidades: 0, custo: 0 },
    { nome: 'Mais de 1 ano', unidades: 0, custo: 0 },
    { nome: 'Sem data de compra', unidades: 0, custo: 0 },
  ];
  const antigos: IdadeStock['antigos'] = [];
  for (const p of d.produtos) {
    if (!emInventario(p)) continue;
    const u = unidadesDisponiveis(p, d.vendas);
    if (!u) continue;
    const dias = p.data_compra ? Math.max(diasEntre(p.data_compra, hoje), 0) : null;
    const f = dias === null ? 4 : dias < 91 ? 0 : dias < 183 ? 1 : dias < 366 ? 2 : 3;
    faixas[f].unidades += u;
    faixas[f].custo = arred(faixas[f].custo + custoUnitario(p) * u);
    antigos.push({ produto: p, dias, unidades: u });
  }
  antigos.sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1));
  return { faixas: faixas.filter((f) => f.unidades > 0), antigos };
}
