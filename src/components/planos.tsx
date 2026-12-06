// Interface dos planos e tarefas (a lógica está em lib/plano.ts):
//   - CartaoTarefas: lista "O que fazer" no Painel (anunciar, baixar preço, rever).
//   - SinalProduto: bolinha tipo semáforo + próxima ação nos cartões de produto (lógica em sinais()).
//   - LinhaPlano: no detalhe do produto. Se está anunciado: o anúncio (preço, conta, há quantos
//     dias), o lucro, até onde aceitar ofertas e quando baixar; senão o plano, o preço e o porquê.
//   - FormPlano: mudar o plano à mão (vender / guardar até / seguir a sugestão).
//   - LinhaPokemon: preço de mercado de produtos Pokémon e associação ao produto certo.

import { useMemo, useState } from 'react';
import { fmtData, fmtEuro, hoje, lerNumero, plural } from '../lib/format';
import { chavePokemon, entradaPokemon, idsPokemon, precoPokemon, urlImagemTcg, useMercado } from '../lib/investimento';
import type { ProdutoTcg } from '../lib/investimento';
import { chaveComparacao, chavePlano, custoUnitario, somarDias } from '../lib/calc';

import { CHAVE_ADIADAS, CHAVE_PLANOS, CHAVE_POKEMON_IDS, CHAVE_PVPS, pvpDoProduto, mesAno, planosManuais, resumoAnuncio, sinais, sugerirPlano, tarefas, tarefasAdiadas } from '../lib/plano';
import type { Contexto, Plano, PlanoManual, Sinal, Tarefa } from '../lib/plano';
import type { Produto } from '../lib/types';
import { abertosDoProduto, fecharAnuncio, ondeAnunciado } from '../lib/anuncios';
import { useDados } from '../state';
import { useAbrir } from './acoes';
import { useCatalogoSets } from './catalogo';
import { Cartao, ImagemReferencia, Janela } from './ui';

/** Contexto para sugerir planos: dados, mercado e catálogo. */
export function useContextoPlano(): Contexto {
  const { dados } = useDados();
  const mercado = useMercado();
  const catalogo = useCatalogoSets();
  const h = hoje();
  return useMemo(
    () => ({ dados, mercado, hoje: h, anoSet: (n: string) => catalogo(n)?.ano ?? null }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, mercado, h, catalogo.carregado],
  );
}

export function textoPlano(pl: Plano) {
  return pl.acao === 'guardar' ? (pl.ate ? `guardar até ${mesAno(pl.ate)}` : 'guardar') : 'vender';
}

/** Sinal (cor + próxima ação) de todos os produtos, calculado uma vez por cada mudança nos dados. */
export function useSinais(ctx: Contexto): Map<string, Sinal> {
  return useMemo(() => sinais(ctx), [ctx]);
}

/**
 * Bolinha de cor com a próxima ação, ex.: "● Anunciar a 89 €".
 * A cor dá a leitura rápida; o texto tira a dúvida (e serve a quem não distingue bem as cores).
 */
export function SinalProduto({ sinal }: { sinal: Sinal | undefined }) {
  if (!sinal) return null;
  return (
    <span className={`sinal sinal-${sinal.cor}`} title={sinal.porque}>
      <span className="sinal-bola" aria-hidden="true" />
      <span className="truncar">{sinal.texto}</span>
    </span>
  );
}

/** Lucro com sinal e cor: "+14 €" (verde) ou "−3 €" (vermelho). */
const Lucro = ({ v }: { v: number }) => <strong className={v >= 0 ? 'positivo' : 'negativo'}>{v >= 0 ? '+' : '−'}{fmtEuro(Math.abs(v))}</strong>;

/**
 * Caixa no detalhe do produto, curta (pedido do Ricardo: só números, sem textos a explicar).
 * Anunciado: preço, conta, há quantos dias e o lucro a esse preço. Senão: o plano e o preço
 * sugerido; o porquê aparece ao tocar no "?" do canto (pedido do Ricardo: no telemóvel não há tooltip).
 */
export function LinhaPlano({ p }: { p: Produto }) {
  const ctx = useContextoPlano();
  const abrir = useAbrir();
  const pl = sugerirPlano(p, ctx);
  const a = resumoAnuncio(p, ctx);
  // Onde está anunciado (anúncios por plataforma, nov/2026): uma linha por plataforma
  const onde = ondeAnunciado(abertosDoProduto(ctx.dados.anuncios, p.id), ctx.dados.contas, ctx.hoje);
  const mudar = <button className="link" onClick={() => abrir({ tipo: 'plano', ids: [p.id] })}>Mudar plano</button>;
  // "?" no canto: mostra como foi calculado o plano e o preço (no telemóvel não há tooltip)
  const [verPorque, setVerPorque] = useState(false);
  if (a) {
    return (
      <div className="linha-plano linha-anuncio">
        <div>
          <strong>Anunciado a {fmtEuro(a.preco)}</strong>
          {onde.length > 1 && <span className="mudo"> · em {onde.length} sítios</span>}
          {!onde.length && a.conta && <span> na {a.conta}</span>}
          {!onde.length && <span className="mudo"> · há {plural(a.dias, 'dia', 'dias')}</span>}
        </div>
        {onde.length > 0 && (
          <ul className="onde-anunciado">
            {onde.map((o) => (
              <li key={o.id}>
                <strong>{o.plataforma}</strong>
                {o.conta && <span> · {o.conta}</span>}
                {o.preco !== null && o.preco !== a.preco && <span> · {fmtEuro(o.preco)}</span>}
                <span className="mudo"> · há {plural(o.dias, 'dia', 'dias')}</span>
              </li>
            ))}
          </ul>
        )}
        <div>
          Lucro <Lucro v={a.lucro} />
          {a.margem !== null && <span className="mudo"> ({Math.round(a.margem * 100)}%)</span>}
          {pl.acao === 'guardar' && <span className="mudo"> · {textoPlano(pl)}</span>}
        </div>
        <LinhaPvp p={p} ctx={ctx} />
        {mudar}
      </div>
    );
  }
  return (
    <div className="linha-plano com-ajuda">
      {pl.motivo && (
        <button className="ajuda" aria-label="Como foi calculado" aria-expanded={verPorque} onClick={() => setVerPorque((x) => !x)}>
          ?
        </button>
      )}
      <div>
        <strong>Plano: {textoPlano(pl)}</strong>
        {pl.precoSugerido !== null && <span> · {pl.acao === 'guardar' ? 'preço alvo' : 'anunciar a'} {fmtEuro(pl.precoSugerido)}</span>}
        {pl.manual && <span className="chip">decidido por vocês</span>}
      </div>
      <LinhaPvp p={p} ctx={ctx} />
      {verPorque && pl.motivo && <p className="mudo linha-plano-porque">{pl.motivo}</p>}
      {mudar}
    </div>
  );
}

/**
 * Preço normal (PVP) debaixo do plano (pedido do Ricardo). Vem da Brickset; nos produtos sem PVP
 * conhecido (ex.: Pokémon) pode escrever-se à mão: fica em definicoes.pvps para todos os iguais.
 */
function LinhaPvp({ p, ctx }: { p: Produto; ctx: Contexto }) {
  const { guardar, aviso } = useDados();
  const [editar, setEditar] = useState(false);
  const [texto, setTexto] = useState('');
  const pvp = pvpDoProduto(p, ctx);
  async function gravar() {
    const v = lerNumero(texto);
    const atuais = (ctx.dados.definicoes.find((d) => d.chave === CHAVE_PVPS)?.valor ?? {}) as Record<string, number>;
    const novo = { ...atuais };
    if (v > 0) novo[chaveComparacao(p)] = v;
    else delete novo[chaveComparacao(p)];
    await guardar('definicoes', [{ chave: CHAVE_PVPS, valor: novo as never }]);
    setEditar(false);
    aviso(v > 0 ? `PVP: ${fmtEuro(v)}` : 'PVP apagado.');
  }
  if (editar)
    return (
      <form className="linha-pvp" onSubmit={(ev) => (ev.preventDefault(), void gravar())}>
        <span className="mudo">PVP</span>
        <input inputMode="decimal" autoFocus aria-label="PVP em euros" value={texto} onChange={(ev) => setTexto(ev.target.value)} placeholder="€" />
        <button className="link" type="submit">Guardar</button>
      </form>
    );
  if (!pvp)
    return (
      <div className="linha-pvp">
        <span className="mudo">PVP</span>{' '}
        <button className="link" onClick={() => (setTexto(''), setEditar(true))}>indicar</button>
      </div>
    );
  return (
    <div className="linha-pvp">
      <span className="mudo">PVP</span> {fmtEuro(pvp.valor)}
      {pvp.manual && (
        <button className="link" onClick={() => (setTexto(String(pvp.valor).replace('.', ',')), setEditar(true))}>
          {' '}alterar
        </button>
      )}
    </div>
  );
}

/** Onde se lembra, neste dispositivo, se a lista de tarefas está minimizada. */
const CHAVE_MINIMIZADO = 'gv.tarefasMinimizadas';

/** Lista "O que fazer" do Painel. Toca no título para minimizar ou maximizar. */
export function CartaoTarefas() {
  const { dados, guardar, aviso } = useDados();
  const abrir = useAbrir();
  const ctx = useContextoPlano();
  const lista = useMemo(() => tarefas(ctx), [ctx]);
  const [todas, setTodas] = useState(false);
  // Minimizar/maximizar: a escolha fica guardada neste dispositivo (localStorage)
  const [minimizado, setMinimizado] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_MINIMIZADO) === '1';
    } catch {
      return false;
    }
  });
  const alternar = () =>
    setMinimizado((m) => {
      try {
        localStorage.setItem(CHAVE_MINIMIZADO, m ? '0' : '1');
      } catch {
        /* sem armazenamento: fica só até fechar a app */
      }
      return !m;
    });
  if (!lista.length) return null;
  const visiveis = todas ? lista : lista.slice(0, 5);

  async function adiar(t: Tarefa) {
    const h = hoje();
    const atuais = Object.fromEntries(Object.entries(tarefasAdiadas(dados.definicoes)).filter(([, ate]) => ate > h));
    const ate = somarDias(h, 14); // data local (a de UTC podia dar um dia a menos perto da meia-noite)
    await guardar('definicoes', [{ chave: CHAVE_ADIADAS, valor: { ...atuais, [t.id]: ate } as never }]);
    aviso(`Adiado até ${fmtData(ate)}.`);
  }
  async function baixei(t: Tarefa) {
    // O preço muda em todos os anúncios abertos do produto (lib/anuncios.ts, planearGravacao)
    await guardar('produtos', t.produtos.map((p) => ({ ...p, preco_anuncio: t.preco })));
    aviso('Preço atualizado.');
  }
  // "Retirei": fecha o anúncio nessa plataforma (a app nunca o faz sozinha; regra do Ricardo)
  async function retirei(t: Tarefa) {
    if (!t.anuncio) return;
    await guardar('anuncios', [fecharAnuncio(t.anuncio, new Date().toISOString(), 'retirado')]);
    aviso('Anúncio retirado.');
  }

  return (
    <Cartao
      className={minimizado ? 'cartao-minimizado' : ''}
      titulo={
        <button className="cartao-alternar" onClick={alternar} aria-expanded={!minimizado}>
          O que fazer
        </button>
      }
      acao={
        <button className="cartao-alternar mudo" onClick={alternar} aria-label={minimizado ? 'Mostrar tarefas' : 'Minimizar tarefas'}>
          {plural(lista.length, 'tarefa', 'tarefas')} <span aria-hidden="true">{minimizado ? '▾' : '▴'}</span>
        </button>
      }
    >
      {!minimizado && (
      <>
      <ul className="lista-tarefas">
        {visiveis.map((t) => (
          <li key={t.id} className={`tarefa tarefa-${t.tipo}`}>
            <button className="tarefa-texto" onClick={() => abrir({ tipo: 'detalhe', id: t.produtos[0].id })}>
              <strong>{t.titulo}</strong>
              <small className="mudo">{t.detalhe}</small>
            </button>
            <div className="tarefa-botoes">
              {t.tipo === 'retirar' && (
                <button className="btn btn-pequeno btn-primario" onClick={() => retirei(t)}>
                  Retirei
                </button>
              )}
              {(t.tipo === 'anunciar' || t.tipo === 'anunciar_wallapop') && (
                <button
                  className="btn btn-pequeno btn-primario"
                  onClick={() => abrir({ tipo: 'anunciar', ids: t.produtos.map((p) => p.id), preco: t.preco, unidades: 1, plataforma: t.tipo === 'anunciar' ? 'vinted' : 'wallapop' })}
                >
                  Anunciar
                </button>
              )}
              {t.tipo === 'fotografar' && (
                <button className="btn btn-pequeno btn-primario" onClick={() => abrir({ tipo: 'detalhe', id: t.produtos[0].id })}>
                  Fotos
                </button>
              )}
              {t.tipo === 'baixar' && (
                <button className="btn btn-pequeno btn-primario" onClick={() => baixei(t)}>
                  Já baixei
                </button>
              )}
              {t.tipo === 'rever' && (
                <button className="btn btn-pequeno btn-primario" onClick={() => abrir({ tipo: 'plano', ids: t.produtos.map((p) => p.id) })}>
                  Decidir
                </button>
              )}
              <button className="btn btn-pequeno" onClick={() => adiar(t)} title="Esconder durante 14 dias">
                Adiar
              </button>
            </div>
          </li>
        ))}
      </ul>
      {lista.length > 5 && (
        <button className="link" onClick={() => setTodas((x) => !x)}>
          {todas ? 'Mostrar menos' : `Mostrar todas (${lista.length})`}
        </button>
      )}
      </>
      )}
    </Cartao>
  );
}

/** Mudar o plano de um produto (vale para todas as unidades iguais: mesmo set e condição). */
export function FormPlano({ ids, aoFechar }: { ids: string[]; aoFechar(): void }) {
  const { dados, guardar, aviso } = useDados();
  const ctx = useContextoPlano();
  const p = dados.produtos.find((x) => x.id === ids[0]);
  const chave = p ? chavePlano(p) : '';
  const atual = planosManuais(dados.definicoes)[chave];
  const sugestao = p ? sugerirPlano(p, { ...ctx, dados: { ...dados, definicoes: dados.definicoes.map((d) => (d.chave === CHAVE_PLANOS ? { ...d, valor: {} as never } : d)) } }) : null;
  const [escolha, setEscolha] = useState<'auto' | 'vender' | 'guardar'>(atual?.acao ?? 'auto');
  const [ate, setAte] = useState((atual?.ate ?? sugestao?.ate ?? '').slice(0, 7));

  if (!p || !sugestao) return null;

  async function gravar() {
    const planos = { ...planosManuais(dados.definicoes) };
    if (escolha === 'auto') delete planos[chave];
    else {
      if (escolha === 'guardar' && !ate) return aviso('Indica até quando guardar.', 'erro');
      const novo: PlanoManual = { acao: escolha, ate: escolha === 'guardar' ? `${ate}-01` : null, quando: hoje() };
      planos[chave] = novo;
    }
    await guardar('definicoes', [{ chave: CHAVE_PLANOS, valor: planos as never }]);
    aviso('Plano guardado.');
    aoFechar();
  }

  return (
    <Janela
      titulo={`Plano: ${p.nome}`}
      aoFechar={aoFechar}
      rodape={
        <>
          <span className="espaco" />
          <button className="btn" onClick={aoFechar}>Cancelar</button>
          <button className="btn btn-primario" onClick={gravar}>Guardar</button>
        </>
      }
    >
      <div className="opcoes-plano">
        <label className="opcao">
          <input type="radio" checked={escolha === 'auto'} onChange={() => setEscolha('auto')} />
          <span>
            <strong>Seguir a sugestão: {textoPlano(sugestao)}</strong>
            <small className="mudo">{sugestao.motivo}</small>
          </span>
        </label>
        <label className="opcao">
          <input type="radio" checked={escolha === 'vender'} onChange={() => setEscolha('vender')} />
          <span>
            <strong>Vender</strong>
            <small className="mudo">Sugere anunciar a {sugestao.precoSugerido !== null ? fmtEuro(sugestao.precoSugerido) : '—'} (mínimo {fmtEuro(sugestao.chao)}).</small>
          </span>
        </label>
        <label className="opcao">
          <input type="radio" checked={escolha === 'guardar'} onChange={() => setEscolha('guardar')} />
          <span>
            <strong>Guardar até</strong>
            <input type="month" value={ate} min={hoje().slice(0, 7)} onChange={(e) => { setAte(e.target.value); setEscolha('guardar'); }} />
          </span>
        </label>
      </div>
      <p className="nota">Vale para {plural(dados.produtos.filter((x) => chavePlano(x) === chave).length, 'produto igual', 'produtos iguais')} (mesmo set e condição).</p>
    </Janela>
  );
}

/**
 * Preço de mercado de um produto Pokémon (PokemonPriceTracker) e a associação ao produto certo.
 *
 * A tarefa diária procura cada produto pelo nome. Como os nossos nomes são curtos ("ETB"),
 * a pesquisa pode escolher o produto errado — por isso mostramos o nome encontrado e deixamos
 * indicar o n.º do TCGplayer certo (está no endereço da página do produto em tcgplayer.com).
 * A escolha fica em definicoes.pokemon_ids e é usada na próxima atualização.
 */
/**
 * Banner de associação de um produto Pokémon ao TCGplayer (detalhe do produto). Só aparece
 * enquanto a associação NÃO está confirmada (pedido do Ricardo): mostra o que a pesquisa encontrou
 * (com "Está certo" para confirmar), os candidatos ("Qual destes é?") ou um campo para indicar o
 * produto. Depois de confirmada, desaparece; mudá-la faz-se no Editar (AssociacaoTcg).
 */
export function LinhaPokemon({ p }: { p: Produto }) {
  const { dados } = useDados();
  const mercado = useMercado();
  const [editar, setEditar] = useState(false);
  const chave = chavePokemon(p.nome);
  const ids = idsPokemon(dados.definicoes);
  const gravar = useGravarAssociacao(p.nome);
  const entrada = entradaPokemon(mercado, p.nome); // o que a pesquisa encontrou (com ou sem preço)
  const pk = precoPokemon(mercado, p.nome, ids, custoUnitario(p)); // o preço que a app usa
  if (ids[chave]) return null; // já confirmada: muda-se no Editar
  // Candidatos por escolher: a pesquisa não teve a certeza, ou encontrou um preço absurdo
  const candidatos = entrada?.candidatos ?? (entrada?.id && !pk ? [entrada as ProdutoTcg] : []);

  return (
    <div className="linha-plano">
      <div>
        <strong>Mercado (TCGplayer, EUA):</strong>{' '}
        {pk?.eur ? (
          <>
            {fmtEuro(pk.eur)} <span className="mudo">({pk.usd} $)</span>
          </>
        ) : (
          <span className="mudo">ainda sem preço</span>
        )}
      </div>
      {pk?.nome && (
        <p className="mudo pequeno">
          Encontrado pela pesquisa: {pk.nome}
          {pk.set ? ` · ${pk.set}` : ''}
        </p>
      )}
      {candidatos.length > 0 && (
        <div className="candidatos-tcg">
          <p className="pequeno">Qual destes é?</p>
          {candidatos.map((c) => (
            <button key={c.id} className="btn btn-pequeno candidato-tcg" onClick={() => gravar(c.id)}>
              {/* Miniatura do TCGplayer, para ser mais fácil reconhecer o produto certo */}
              <ImagemReferencia url={urlImagemTcg(c.id)} className="procurar-img" />
              <span>
                {c.nome}
                {c.eur ? ` · ${fmtEuro(c.eur)}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {editar ? (
        <AssociacaoTcg nome={p.nome} aoGravar={() => setEditar(false)} />
      ) : (
        <div className="linha-botoes">
          {pk?.id && !candidatos.length && (
            <button className="btn btn-pequeno btn-primario" onClick={() => gravar(pk.id)}>
              Está certo
            </button>
          )}
          <button className="link" onClick={() => setEditar(true)}>
            {candidatos.length ? 'Não é nenhum destes' : pk ? 'Não é este produto?' : 'Indicar o produto'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Guarda (ou remove, com '') a associação manual de um produto Pokémon ao TCGplayer. */
function useGravarAssociacao(nome: string) {
  const { dados, guardar, aviso } = useDados();
  return async (novo: string) => {
    const limpo = novo.trim().match(/\d+/)?.[0] ?? ''; // aceita o n.º ou o endereço completo
    const valor = { ...idsPokemon(dados.definicoes) };
    if (limpo) valor[chavePokemon(nome)] = limpo;
    else delete valor[chavePokemon(nome)];
    await guardar('definicoes', [{ chave: CHAVE_POKEMON_IDS, valor: valor as never }]);
    aviso(limpo ? 'Associado.' : 'Associação removida.');
  };
}

/**
 * Associação ao TCGplayer como definição (no Editar do produto, ou no banner quando se escolhe
 * "Não é este produto?"): mostra o produto associado e deixa mudar (n.º ou endereço) ou remover.
 */
export function AssociacaoTcg({ nome, aoGravar }: { nome: string; aoGravar?(): void }) {
  const { dados } = useDados();
  const mercado = useMercado();
  const ids = idsPokemon(dados.definicoes);
  const atual = ids[chavePokemon(nome)] ?? '';
  const [id, setId] = useState(atual);
  const gravar = useGravarAssociacao(nome);
  const e = entradaPokemon(mercado, nome);
  const nomeAtual = atual ? (e?.id === atual ? e.nome : e?.candidatos?.find((c) => c.id === atual)?.nome) : null;
  return (
    <div className="associacao-tcg">
      {atual && (
        <p className="mudo pequeno">
          Associado: {nomeAtual ?? `produto ${atual}`}{' '}
          <a href={`https://www.tcgplayer.com/product/${atual}`} target="_blank" rel="noreferrer">ver</a>
        </p>
      )}
      <div className="linha-botoes">
        <input placeholder="N.º ou endereço do TCGplayer" value={id} onChange={(ev) => setId(ev.target.value)} />
        <button
          type="button"
          className="btn btn-pequeno btn-primario"
          disabled={!id.trim() || id.trim() === atual}
          onClick={async () => {
            await gravar(id);
            aoGravar?.();
          }}
        >
          Guardar
        </button>
        {atual && (
          <button
            type="button"
            className="btn btn-pequeno"
            onClick={async () => {
              await gravar('');
              setId('');
              aoGravar?.();
            }}
          >
            Remover
          </button>
        )}
      </div>
    </div>
  );
}
