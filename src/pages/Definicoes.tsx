// Ecrã "Definições": sessão, instalar no telemóvel, rever nomes, texto dos anúncios, regras das
// sugestões, pessoas, exportar/cópia de segurança, listas, dados de exemplo e histórico.

import { useEffect, useRef, useState } from 'react';
import { Cartao, useConfirmar } from '../components/ui';
import { descarregar } from '../lib/csv';
import { fmtDataHora, hoje } from '../lib/format';
import { dadosExemplo, eExemplo } from '../lib/sample';
import type { TabelaDados } from '../lib/store';
import type { Historico } from '../lib/types';
import { LISTAS_PADRAO } from '../lib/types';
import { useDados } from '../state';
import { navegar } from '../router';
import { useCasosNomes } from './ReverNomes';
import { CHAVE_MODELO_ANUNCIO, MODELO_PADRAO, TEXTO_ALTERNATIVO, modeloAnuncio } from '../lib/anuncio';
import type { ModeloAnuncio } from '../lib/anuncio';
import { CHAVE_REGRAS, REGRAS_PADRAO, regrasPlano } from '../lib/plano';
import { MIN_SETS_CALIBRACAO, calibrarEbay, useMercado } from '../lib/investimento';
import { CHAVE_TOKEN_PROMOCOES, lojasRecebidas } from '../lib/promocoes';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import { codigoBotaoWallapop } from '../lib/wallapop';
import { plataformaDaConta } from '../lib/anuncios';
import { fmtDataHora as fmtQuando } from '../lib/format';
import type { RegrasPlano } from '../lib/plano';

const NOMES_TABELA: Record<string, string> = {
  pessoas: 'Pessoa', contas: 'Conta', compras: 'Compra', produtos: 'Produto', vendas: 'Venda', definicoes: 'Lista',
};
const NOMES_ACAO = { criar: 'criou', editar: 'editou', apagar: 'apagou' };

export function Definicoes(props: { aoSair(): void }) {
  const { dados, guardar, apagar, store, aviso, lista, recarregar } = useDados();
  const confirmar = useConfirmar();
  const [novaPessoa, setNovaPessoa] = useState('');
  const [aTrabalhar, setATrabalhar] = useState(false);

  async function adicionarPessoa() {
    const nome = novaPessoa.trim();
    if (!nome) return;
    await guardar('pessoas', [{ id: crypto.randomUUID(), nome }]);
    setNovaPessoa('');
  }

  async function renomearPessoa(id: string, nome: string) {
    if (nome.trim()) await guardar('pessoas', [{ id, nome: nome.trim() }]);
  }

  async function apagarPessoa(id: string, nome: string) {
    const usada = dados.compras.some((c) => c.pessoa_id === id) || dados.vendas.some((v) => v.pessoa_id === id) || dados.produtos.some((p) => p.pessoa_id === id);
    const ok = await confirmar({
      titulo: 'Remover pessoa',
      texto: usada ? `${nome} tem compras ou vendas associadas, que vão ficar sem pessoa indicada. Remover mesmo assim?` : `Remover ${nome}?`,
      botao: 'Remover',
      perigo: true,
    });
    if (ok) await apagar('pessoas', id);
  }

  // Acrescenta os dados de exemplo (com ids especiais, para se poderem apagar depois)
  async function carregarExemplo() {
    const ok = await confirmar({
      titulo: 'Carregar dados de exemplo',
      texto: 'Vão ser acrescentadas 2 pessoas, 2 contas, compras, produtos e vendas de exemplo. Os teus dados não são alterados, e podes apagar os exemplos depois, de uma vez.',
      botao: 'Carregar',
    });
    if (!ok) return;
    setATrabalhar(true);
    try {
      const ex = dadosExemplo(hoje());
      const ordem: TabelaDados[] = ['pessoas', 'contas', 'compras', 'produtos', 'vendas'];
      for (const t of ordem) await guardar(t, ex[t]);
      const emFalta = ex.definicoes.filter((d) => !dados.definicoes.some((x) => x.chave === d.chave));
      await guardar('definicoes', emFalta);
      aviso('Dados de exemplo carregados.');
    } catch (e) {
      aviso(`Erro: ${e instanceof Error ? e.message : e}`, 'erro');
    } finally {
      setATrabalhar(false);
    }
  }

  // Apaga só os registos de exemplo (pelos ids), nunca os vossos
  async function apagarExemplo() {
    const ok = await confirmar({
      titulo: 'Apagar dados de exemplo',
      texto: 'Vão ser apagados só os registos de exemplo. Os registos que criaste ficam intactos.',
      botao: 'Apagar exemplos',
      perigo: true,
    });
    if (!ok) return;
    setATrabalhar(true);
    try {
      const ordem: TabelaDados[] = ['vendas', 'produtos', 'compras', 'contas', 'pessoas'];
      for (const t of ordem) for (const r of (dados[t] as { id: string }[]).filter(eExemplo)) await apagar(t, r.id);
      aviso('Dados de exemplo apagados.');
      await recarregar();
    } catch (e) {
      aviso(`Erro: ${e instanceof Error ? e.message : e}`, 'erro');
    } finally {
      setATrabalhar(false);
    }
  }

  const temExemplos = [dados.pessoas, dados.contas, dados.compras, dados.produtos, dados.vendas].some((l) => (l as { id: string }[]).some(eExemplo));

  return (
    <div className="pagina">
      <h1>Definições</h1>

      <Cartao titulo="Sessão">
        <p>
          {store.modo === 'demo' ? (
            <>Estás no <strong>modo de demonstração</strong>: os dados ficam só neste browser e não são partilhados.</>
          ) : (
            <>Sessão iniciada como <strong>{store.utilizador}</strong>. Os dados estão sincronizados no Supabase.</>
          )}
        </p>
        <button className="btn" onClick={props.aoSair}>{store.modo === 'demo' ? 'Sair do modo de demonstração' : 'Terminar sessão'}</button>
      </Cartao>

      <Cartao titulo="Instalar no telemóvel">
        <p><strong>iPhone (Safari):</strong> botão Partilhar → "Adicionar ao ecrã principal".</p>
        <p><strong>Android (Chrome):</strong> menu ⋮ → "Instalar app" ou "Adicionar ao ecrã principal".</p>
      </Cartao>

      <CartaoReverNomes />

      <CartaoTextoAnuncios />

      {dados.contas.some((c) => c.ativa && plataformaDaConta(c) === 'wallapop') && <CartaoBotaoWallapop />}

      <CartaoRegrasPlano />

      {store.modo === 'supabase' && <CartaoReceberPromocoes />}

      <Cartao titulo="Pessoas">
        <p className="nota">Quem paga as compras e quem faz as vendas.</p>
        <ul className="lista-edicao">
          {dados.pessoas.map((p) => (
            <li key={p.id}>
              <input defaultValue={p.nome} onBlur={(e) => e.target.value !== p.nome && renomearPessoa(p.id, e.target.value)} aria-label="Nome" />
              <button className="btn-icone" onClick={() => apagarPessoa(p.id, p.nome)} aria-label={`Remover ${p.nome}`}>✕</button>
            </li>
          ))}
        </ul>
        <div className="linha-adicionar">
          <input value={novaPessoa} onChange={(e) => setNovaPessoa(e.target.value)} placeholder="Nome" onKeyDown={(e) => e.key === 'Enter' && adicionarPessoa()} />
          <button className="btn" onClick={adicionarPessoa}>Adicionar</button>
        </div>
      </Cartao>

      <Cartao titulo="Exportar dados">
        <p className="nota">
          Em Inventário, Compras e Vendas há um botão "Exportar CSV" que exporta a lista com os filtros aplicados (abre no Excel). Aqui podes
          descarregar uma cópia de segurança completa.
        </p>
        <button className="btn" onClick={() => descarregar(`vinteduo-copia-${hoje()}.json`, JSON.stringify(dados, null, 2), 'application/json')}>
          Descarregar cópia de segurança (JSON)
        </button>
      </Cartao>

      <details className="mais-detalhes avancado">
        <summary>Avançado</summary>
      <Cartao titulo="Listas e categorias">
        <p className="nota">Sugestões que aparecem nos formulários. Um valor por linha. Os limites de cada conta definem-se em Contas.</p>
        <div className="grelha-listas">
          {Object.entries(LISTAS_PADRAO).map(([chave, l]) => (
            <EditorLista key={chave} nome={l.nome} valores={lista(chave)} guardar={(valor) => guardar('definicoes', [{ chave, valor }])} />
          ))}
        </div>
      </Cartao>

      <Cartao titulo="Dados de exemplo">
        <p className="nota">Para experimentar a app com compras, vendas e contas fictícias.</p>
        <div className="botoes">
          <button className="btn" onClick={carregarExemplo} disabled={aTrabalhar}>Carregar dados de exemplo</button>
          {temExemplos && (
            <button className="btn btn-perigo-texto" onClick={apagarExemplo} disabled={aTrabalhar}>Apagar dados de exemplo</button>
          )}
        </div>
      </Cartao>

      <HistoricoAlteracoes />
      </details>
    </div>
  );
}

/** Editar uma lista de opções (condições, temas, métodos de pagamento…). */
function EditorLista(props: { nome: string; valores: string[]; guardar(v: string[]): Promise<void> }) {
  const [texto, setTexto] = useState(props.valores.join('\n'));
  useEffect(() => setTexto(props.valores.join('\n')), [props.valores]);
  const alterado = texto !== props.valores.join('\n');
  return (
    <label className="campo">
      <span className="campo-rotulo">{props.nome}</span>
      <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {alterado && (
        <button
          className="btn btn-pequeno btn-primario"
          onClick={(e) => {
            e.preventDefault();
            void props.guardar([...new Set(texto.split('\n').map((s) => s.trim()).filter(Boolean))]);
          }}
        >
          Guardar
        </button>
      )}
    </label>
  );
}

/** Lista das últimas alterações (quem, quando, o quê), lida da tabela historico. */
function HistoricoAlteracoes() {
  const { store, dados, ultimaAtualizacao } = useDados();
  const [itens, setItens] = useState<Historico[] | null>(null);
  const [mostrar, setMostrar] = useState(30);
  useEffect(() => {
    store.historico().then(setItens).catch(() => setItens([]));
  }, [store, ultimaAtualizacao, dados]);

  const descrever = (h: Historico) => {
    const registo = (h.depois ?? h.antes) as Record<string, unknown> | null;
    if (h.tabela === 'vendas') {
      const pid = (registo?.produto_id as string) ?? dados.vendas.find((v) => v.id === h.registo_id)?.produto_id;
      return `de ${dados.produtos.find((p) => p.id === pid)?.nome ?? 'produto'}`;
    }
    if (h.tabela === 'compras') {
      const c = dados.compras.find((x) => x.id === h.registo_id);
      const data = (registo?.data as string) ?? c?.data;
      return data ? `de ${data.split('-').reverse().join('/')}` : '';
    }
    if (h.tabela === 'definicoes') return h.registo_id;
    const nomeAtual =
      (dados.produtos.find((p) => p.id === h.registo_id)?.nome ?? dados.contas.find((c) => c.id === h.registo_id)?.nome ?? dados.pessoas.find((p) => p.id === h.registo_id)?.nome) ||
      (registo && (registo.nome as string)) ||
      '';
    return nomeAtual;
  };

  return (
    <Cartao titulo="Histórico de alterações">
      {itens === null ? (
        <p className="mudo">A carregar…</p>
      ) : itens.length === 0 ? (
        <p className="mudo">Ainda sem alterações registadas.</p>
      ) : (
        <>
          <ul className="historico">
            {itens.slice(0, mostrar).map((h) => (
              <li key={h.id}>
                <details>
                  <summary>
                    <span className="mudo">{fmtDataHora(h.quando)}</span> · <strong>{h.utilizador ?? '—'}</strong> {NOMES_ACAO[h.acao]}{' '}
                    {(NOMES_TABELA[h.tabela] ?? h.tabela).toLowerCase()} {descrever(h)}
                  </summary>
                  <div className="historico-diff">
                    {h.acao === 'editar' &&
                      Object.keys((h.depois as object) ?? {}).map((k) => (
                        <div key={k}>
                          <code>{k}</code>: {formatar((h.antes as Record<string, unknown>)?.[k])} → {formatar((h.depois as Record<string, unknown>)?.[k])}
                        </div>
                      ))}
                    {h.acao !== 'editar' && <pre>{JSON.stringify(h.depois ?? h.antes, null, 1)}</pre>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
          {itens.length > mostrar && (
            <button className="link" onClick={() => setMostrar((m) => m + 50)}>
              Ver mais
            </button>
          )}
        </>
      )}
    </Cartao>
  );
}

const formatar = (v: unknown) => (v === null || v === undefined || v === '' ? '(vazio)' : Array.isArray(v) ? `${v.length} item(s)` : String(v));

/** Atalho para o ecrã "Rever nomes", com o n.º de casos a rever. */
function CartaoReverNomes() {
  const { casos, pronto } = useCasosNomes();
  const alertas = casos.filter((c) => c.tipo === 'diferente' || c.tipo === 'desconhecido').length;
  return (
    <Cartao titulo="Nomes dos sets">
      <p className="nota">
        {!pronto
          ? 'A comparar com o catálogo oficial…'
          : casos.length
            ? `${casos.length} set(s) com nome diferente do oficial${alertas ? `, ${alertas} a confirmar (⚠️)` : ''}.`
            : 'Os nomes coincidem com os oficiais.'}
      </p>
      <button className="btn" onClick={() => navegar('/rever-nomes')} disabled={!pronto}>
        Rever nomes
      </button>
    </Cartao>
  );
}

/** Editar o modelo do texto dos anúncios (título e descrições). */
function CartaoTextoAnuncios() {
  const { dados, guardar, aviso } = useDados();
  const guardado = modeloAnuncio(dados.definicoes);
  const [m, setM] = useState<ModeloAnuncio>(guardado);
  const chaveGuardado = JSON.stringify(guardado);
  useEffect(() => setM(JSON.parse(chaveGuardado) as ModeloAnuncio), [chaveGuardado]);
  const mudou = JSON.stringify(m) !== chaveGuardado;
  async function gravar(novo: ModeloAnuncio) {
    await guardar('definicoes', [{ chave: CHAVE_MODELO_ANUNCIO, valor: novo as never }]);
    aviso('Texto dos anúncios guardado.');
  }
  return (
    <Cartao titulo="Texto dos anúncios">
      <p className="mudo">
        Aparece ao anunciar, pronto a copiar para a Vinted. Podes usar <code>{'{marca}'}</code> (Lego, Pokémon…), <code>{'{numero}'}</code>,{' '}
        <code>{'{nome}'}</code> e <code>{'{tema}'}</code>.
      </p>
      <label className="campo">
        <span className="campo-rotulo">Título</span>
        <input value={m.titulo} onChange={(e) => setM({ ...m, titulo: e.target.value })} />
      </label>
      <label className="campo">
        <span className="campo-rotulo">Descrição para produtos novos</span>
        <textarea rows={6} value={m.novo} onChange={(e) => setM({ ...m, novo: e.target.value })} />
      </label>
      <label className="campo">
        <span className="campo-rotulo">Descrição para produtos usados</span>
        <textarea rows={5} value={m.usado} onChange={(e) => setM({ ...m, usado: e.target.value })} />
      </label>
      <details className="mais-detalhes">
        <summary>Descrição própria de cada conta</summary>
        <p className="mudo">Para as contas não terem anúncios com o texto igual. Em branco, a conta usa a descrição de cima.</p>
        {dados.contas.map((c) => {
          const tc = m.contas?.[c.id] ?? {};
          const mudar = (k: 'novo' | 'usado', v: string) => setM({ ...m, contas: { ...m.contas, [c.id]: { ...tc, [k]: v } } });
          return (
            <div key={c.id} className="texto-conta">
              <strong>{c.nome}</strong>
              <label className="campo">
                <span className="campo-rotulo">Novos</span>
                <textarea rows={5} value={tc.novo ?? ''} placeholder="Usa a descrição geral" onChange={(e) => mudar('novo', e.target.value)} />
              </label>
              <label className="campo">
                <span className="campo-rotulo">Usados</span>
                <textarea rows={4} value={tc.usado ?? ''} placeholder="Usa a descrição geral" onChange={(e) => mudar('usado', e.target.value)} />
              </label>
              {!tc.novo && !tc.usado && (
                <button className="btn btn-pequeno" onClick={() => setM({ ...m, contas: { ...m.contas, [c.id]: { ...TEXTO_ALTERNATIVO } } })}>
                  Usar o texto sugerido
                </button>
              )}
            </div>
          );
        })}
      </details>
      <div className="linha-botoes">
        <button className="btn btn-primario" disabled={!mudou} onClick={() => gravar(m)}>Guardar</button>
        <button className="btn" onClick={() => setM({ ...MODELO_PADRAO, contas: m.contas })}>Repor o texto original</button>
      </div>
    </Cartao>
  );
}

const CAMPOS_REGRAS: { k: keyof RegrasPlano; nome: string; ajuda: string; pct: boolean }[] = [
  { k: 'margemVender', nome: 'Vender já a partir de', ajuda: 'lucro sobre o custo', pct: true },
  { k: 'rentabMinGuardar', nome: 'Guardar só se render pelo menos', ajuda: 'por ano', pct: true },
  { k: 'margemNegociar', nome: 'Anunciar acima do preço de mercado', ajuda: 'margem para negociar', pct: true },
  { k: 'margemChao', nome: 'Nunca vender abaixo do custo +', ajuda: 'preço mínimo', pct: true },
  { k: 'diasBaixar', nome: 'Sugerir baixar o preço ao fim de', ajuda: 'dias anunciado', pct: false },
  { k: 'baixarPct', nome: 'Baixar de cada vez', ajuda: 'do preço', pct: true },
  { k: 'valorizacaoAVenda', nome: 'Valorização enquanto está à venda na LEGO', ajuda: 'por ano', pct: true },
  { k: 'valorizacaoRetirado', nome: 'Valorização nos 2 anos depois de retirado', ajuda: 'por ano', pct: true },
  { k: 'valorizacaoDepois', nome: 'Valorização depois disso', ajuda: 'por ano', pct: true },
  { k: 'descontoEbay', nome: 'Desconto sobre o eBay (reserva)', ajuda: 'só enquanto não há vendas para o calcular', pct: true },
  { k: 'valorizacaoPokemon', nome: 'Valorização dos produtos Pokémon selados', ajuda: 'por ano', pct: true },
  { k: 'mesesAntesRetirada', nome: 'Guardar exclusivos LEGO que saem de produção dentro de', ajuda: 'meses', pct: false },
  { k: 'mesesDepoisRetirada', nome: 'Guardar até depois da retirada', ajuda: 'meses', pct: false },
  { k: 'margemCompraOtima', nome: 'Comprar 2 unidades só com lucro de', ajuda: 'ou mais (Vale a pena?)', pct: true },
  { k: 'margemCompraRara', nome: 'Comprar 3 unidades só com lucro de', ajuda: 'ou mais: oportunidade rara', pct: true },
  { k: 'maxCapitalPorSet', nome: 'Máximo do dinheiro em stock num só set', ajuda: 'para diversificar', pct: true },
];

/** Editar as regras que decidem "vender já" ou "guardar" e os preços sugeridos. */
function CartaoRegrasPlano() {
  const { dados, guardar, aviso } = useDados();
  // Desconto real sobre o eBay, medido nas nossas vendas (ver calibrarEbay em lib/investimento.ts)
  const mercado = useMercado();
  const cal = calibrarEbay(dados, mercado, hoje());
  const guardado = regrasPlano(dados.definicoes);
  const paraTexto = (r: RegrasPlano) =>
    Object.fromEntries(CAMPOS_REGRAS.map((c) => [c.k, String(c.pct ? Math.round(r[c.k] * 1000) / 10 : r[c.k]).replace('.', ',')])) as Record<keyof RegrasPlano, string>;
  const chaveGuardado = JSON.stringify(guardado);
  const [v, setV] = useState(() => paraTexto(guardado));
  useEffect(() => setV(paraTexto(JSON.parse(chaveGuardado) as RegrasPlano)), [chaveGuardado]);
  async function gravar(texto: Record<keyof RegrasPlano, string>) {
    const r = { ...REGRAS_PADRAO };
    for (const c of CAMPOS_REGRAS) {
      const n = Number(texto[c.k].replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return aviso(`Valor inválido em "${c.nome}".`, 'erro');
      r[c.k] = c.pct ? n / 100 : Math.round(n);
    }
    await guardar('definicoes', [{ chave: CHAVE_REGRAS, valor: r as never }]);
    aviso('Regras guardadas.');
  }
  return (
    <Cartao titulo="Regras das sugestões">
      <p className="mudo">
        A app sugere vender logo quando o lucro já compensa (o dinheiro volta mais depressa para reinvestir) e só sugere guardar quando vender agora dá pouco e o set ainda deve valorizar.
      </p>
      <div className="grelha-regras">
        {CAMPOS_REGRAS.map((c) => (
          <label key={c.k} className="campo">
            <span className="campo-rotulo">{c.nome}</span>
            <span className="campo-unidade">
              <input inputMode="decimal" value={v[c.k]} onChange={(e) => setV({ ...v, [c.k]: e.target.value })} />
              <span className="mudo">{c.pct ? '%' : ''} {c.ajuda}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="mudo pequeno">
        {cal
          ? `Desconto sobre o eBay calculado com as vossas vendas: vendem a ~${Math.round((1 - cal.desconto) * 100)}% do preço pedido no eBay (${cal.sets} sets, vendas ${cal.dias === 365 ? 'do último ano' : 'dos últimos 2 anos'}), por isso usa-se ${Math.round(cal.desconto * 100)}%. Cada venda compara-se com o eBay da mesma altura: ${cal.naData} sets pelo histórico do eBay, ${cal.mesmaFase} pelo eBay de hoje (sets ainda à venda na LEGO). Atualiza-se sozinho a cada venda.`
          : `Desconto sobre o eBay: ainda não há ${MIN_SETS_CALIBRACAO} sets vendidos com preço no eBay para o calcular, por isso usa-se o valor de reserva.`}
      </p>
      <div className="linha-botoes">
        <button className="btn btn-primario" disabled={JSON.stringify(v) === JSON.stringify(paraTexto(guardado))} onClick={() => gravar(v)}>Guardar</button>
        <button className="btn" onClick={() => gravar(paraTexto(REGRAS_PADRAO))}>Repor os valores sugeridos</button>
      </div>
    </Cartao>
  );
}

/**
 * Instruções para outra app enviar listas de promoções (Continente, El Corte Inglés…) automaticamente.
 * Mostra o endereço, a chave pública e o código secreto (escondido; só os membros veem esta página),
 * e a última lista recebida de cada loja. A função do lado do Supabase é receber_promocao (schema.sql).
 */
function CartaoReceberPromocoes() {
  const { dados, aviso } = useDados();
  const [ver, setVer] = useState(false);
  const token = String(dados.definicoes.find((d) => d.chave === CHAVE_TOKEN_PROMOCOES)?.valor ?? '');
  const lojas = lojasRecebidas(dados.definicoes);
  const url = `${SUPABASE_URL}/rest/v1/rpc/receber_promocao`;
  async function copiar(texto: string, o: string) {
    try {
      await navigator.clipboard.writeText(texto);
      aviso(`${o} copiado.`);
    } catch {
      aviso('Não foi possível copiar.', 'erro');
    }
  }
  return (
    <Cartao titulo="Receber promoções de outra app">
      <p className="mudo">
        Outra app pode enviar listas de LEGO em promoção (ex.: Continente, El Corte Inglés). Aparecem no Painel com os sets que compensam. Um pedido <strong>POST</strong> por loja para o
        endereço abaixo, com os cabeçalhos <code>apikey</code> e <code>Content-Type: application/json</code>.
      </p>
      <dl className="detalhes">
        <div>
          <dt>Endereço</dt>
          <dd className="quebrar">
            {url} <button className="link" onClick={() => copiar(url, 'Endereço')}>Copiar</button>
          </dd>
        </div>
        <div>
          <dt>apikey (pública)</dt>
          <dd className="quebrar">
            {SUPABASE_KEY} <button className="link" onClick={() => copiar(SUPABASE_KEY, 'apikey')}>Copiar</button>
          </dd>
        </div>
        <div>
          <dt>Código secreto (token)</dt>
          <dd className="quebrar">
            {token ? (ver ? token : '••••••••••••') : 'ainda não criado'}{' '}
            {token && (
              <>
                <button className="link" onClick={() => setVer(!ver)}>{ver ? 'Esconder' : 'Mostrar'}</button>{' '}
                <button className="link" onClick={() => copiar(token, 'Código')}>Copiar</button>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>Últimas recebidas</dt>
          <dd>{lojas.length ? lojas.map((x) => `${x.loja} · ${fmtQuando(x.ultima.recebida)}`).join(' | ') : '—'}</dd>
        </div>
      </dl>
      <pre className="codigo">{`{
  "token": "<código secreto>",
  "loja": "Continente",
  "valida_ate": "2026-11-10",
  "itens": [
    { "set": "75375", "pvp": 84.99, "preco": 63.74, "desconto": 25, "url": "https://…/pagina-do-produto" },
    { "set": "42151", "pvp": 49.99, "desconto": 30 },
    { "set": "10280", "preco": 35.99 },
    { "set": "76303", "desconto": 20 }
  ]
}`}</pre>
      <p className="mudo pequeno">
        Em cada item: <code>set</code> (obrigatório); <code>pvp</code> = preço original na loja (€); <code>preco</code> = preço final, já com desconto (€); <code>desconto</code> = desconto
        em % (ex.: 30). Basta um de <code>preco</code> ou <code>desconto</code>. Sem <code>pvp</code>, usa-se o PVP da Brickset. Se vierem os dois, conta o <code>preco</code>.{' '}
        <code>valida_ate</code> e <code>url</code> (página do produto na loja; o nome do set fica um link) são opcionais. Em vez de <code>itens</code> pode enviar-se <code>texto</code> (a lista como se cola na app). Cada loja num pedido, com o nome sempre igual
        (ex.: <code>"El Corte Inglés"</code>); guardam-se as 7 listas mais recentes de cada loja. Guardar o código só na outra app; nunca o publicar.
      </p>
    </Cartao>
  );
}

/**
 * Botão da barra de favoritos para o piloto Wallapop (ver lib/wallapop.ts). Arrasta-se uma vez
 * para a barra de favoritos do Chrome do computador. O endereço "javascript:" é posto depois de o
 * ecrã aparecer, porque o React não deixa escrever endereços "javascript:" diretamente.
 */
function CartaoBotaoWallapop() {
  const ligacao = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    ligacao.current?.setAttribute('href', codigoBotaoWallapop());
  }, []);
  return (
    <Cartao titulo="Botão Wallapop">
      <p className="nota">Arrasta para a barra de favoritos do Chrome:</p>
      <a ref={ligacao} className="btn" onClick={(e) => e.preventDefault()}>
        VinteDuo → Wallapop
      </a>
    </Cartao>
  );
}
