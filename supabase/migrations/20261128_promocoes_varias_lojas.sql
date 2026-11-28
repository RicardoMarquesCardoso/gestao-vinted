-- Listas de promoções de várias lojas (Continente + El Corte Inglés), pedido do Ricardo a 28/11/2026.
--
-- 1. chave_loja: o nome da loja sem acentos, maiúsculas nem espaços nas pontas, igual ao que a app
--    faz (lib/promocoes.ts, chaveLoja). "El Corte Inglés" e "el corte ingles " são a mesma loja.
-- 2. receber_promocao: guarda as 7 listas mais recentes DE CADA LOJA (antes: as 50 mais recentes,
--    todas juntas) e bloqueia a linha enquanto lê e grava (for update), para duas listas enviadas
--    ao mesmo tempo não se apagarem uma à outra.
-- 3. sets_rotacao_ebay: procura no eBay os sets da última lista de CADA LOJA (antes: só do
--    Continente). Mesmas regras: sem os nossos sets, 7 dias entre procuras, 200 por dia.
--
-- Reverter: supabase/migrations/20261128_promocoes_varias_lojas_reverter.sql

create or replace function public.chave_loja(loja text)
returns text
language sql immutable set search_path to 'public' as $$
  select lower(trim(translate(coalesce(loja, ''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')));
$$;
revoke all on function public.chave_loja(text) from public, anon, authenticated;

create or replace function public.receber_promocao(
  token text,
  loja text,
  texto text default null,       -- a lista em texto livre (como se colava na app)
  desconto numeric default null, -- % de desconto sobre o PVP (ex.: 25), se for igual para todos
  itens jsonb default null,      -- ou uma lista [{"set":"75375","preco":63.74}, ...]
  valida_ate date default null   -- até quando dura a promoção (opcional)
) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  nova jsonb;
  lista jsonb;
begin
  if token is null or not exists (select 1 from definicoes d where d.chave = 'token_promocoes' and d.valor #>> '{}' = token) then
    raise exception 'Código inválido' using errcode = '28000';
  end if;
  if coalesce(trim(loja), '') = '' then raise exception 'Falta a loja'; end if;
  if texto is null and itens is null then raise exception 'Falta a lista (texto ou itens)'; end if;
  if length(coalesce(texto, '')) > 200000 then raise exception 'Texto demasiado grande'; end if;
  if itens is not null and (jsonb_typeof(itens) <> 'array' or jsonb_array_length(itens) > 2000) then
    raise exception 'itens tem de ser uma lista (no máximo 2000)';
  end if;
  if desconto is not null and (desconto < 0 or desconto > 90) then raise exception 'Desconto fora de 0–90'; end if;

  nova := jsonb_strip_nulls(jsonb_build_object(
    'id', gen_random_uuid(),
    'recebida', now(),
    'loja', left(trim(loja), 60),
    'texto', texto,
    'desconto', desconto,
    'itens', itens,
    'valida_ate', valida_ate
  ));
  -- for update: outra lista que chegue ao mesmo tempo espera por esta e junta-se depois
  select valor into lista from definicoes where chave = 'promocoes' for update;
  lista := jsonb_build_array(nova) || (case when jsonb_typeof(lista) = 'array' then lista else '[]'::jsonb end);
  -- Guardar só as 7 mais recentes de cada loja (a lista vai da mais recente para a mais antiga)
  select coalesce(jsonb_agg(x order by i), '[]'::jsonb) into lista
    from (
      select x, i, row_number() over (partition by public.chave_loja(x ->> 'loja') order by i) as n
      from jsonb_array_elements(lista) with ordinality as t(x, i)
    ) q
    where n <= 7;
  insert into definicoes (chave, valor) values ('promocoes', lista)
    on conflict (chave) do update set valor = excluded.valor;
  insert into historico (utilizador, tabela, registo_id, acao, antes, depois)
    values ('App de promoções', 'definicoes', 'promocoes', 'criar', null, nova - 'texto');
  return json_build_object('ok', true, 'id', nova ->> 'id');
end;
$$;
revoke all on function public.receber_promocao(text, text, text, numeric, jsonb, date) from public;
grant execute on function public.receber_promocao(text, text, text, numeric, jsonb, date) to anon, authenticated;

create or replace function public.sets_rotacao_ebay(token text, limite int default 1)
returns setof text
language sql stable security definer set search_path to 'public' as $$
  with hoje as (select (now() at time zone 'Europe/Lisbon')::date as d),
  pesq as (
    select e.k, e.v from definicoes, jsonb_each(case when jsonb_typeof(valor) = 'object' then valor else '{}'::jsonb end) as e(k, v)
    where chave = 'ebay_pesquisas'
  ),
  feitos_hoje as (
    select count(*) as n from pesq, hoje where pesq.v ->> 'data' = to_char(hoje.d, 'YYYY-MM-DD') and (pesq.v ->> 'auto') = 'true'
  ),
  -- A última lista de cada loja
  ultimas as (
    select distinct on (public.chave_loja(x ->> 'loja')) x
    from definicoes d, jsonb_array_elements(case when jsonb_typeof(d.valor) = 'array' then d.valor else '[]'::jsonb end) as x
    where d.chave = 'promocoes'
    order by public.chave_loja(x ->> 'loja'), x ->> 'recebida' desc
  ),
  -- Os sets dessas listas, sem repetidos; "com desconto" se tiver desconto em alguma loja
  itens as (
    select regexp_replace(trim(i ->> 'set'), '-\d+$', '') as s,
           bool_or(i ->> 'desconto' is not null
                   or (i ->> 'preco' ~ '^\d+(\.\d+)?$' and i ->> 'pvp' ~ '^\d+(\.\d+)?$' and (i ->> 'preco')::numeric < (i ->> 'pvp')::numeric)) as com_desconto
    from ultimas, jsonb_array_elements(case when jsonb_typeof(ultimas.x -> 'itens') = 'array' then ultimas.x -> 'itens' else '[]'::jsonb end) as i
    where trim(i ->> 'set') ~ '^\d{3,7}(-\d+)?$'
    group by 1
  )
  select itens.s from itens cross join hoje left join pesq on pesq.k = itens.s
  where exists (select 1 from definicoes d where d.chave = 'token_rotacao_ebay' and d.valor #>> '{}' = token)
    and not exists (select 1 from produtos p where regexp_replace(trim(coalesce(p.set_numero, '')), '-\d+$', '') = itens.s)
    and (pesq.v is null or (pesq.v ->> 'data')::date <= hoje.d - 7)
  order by (pesq.v is not null), (not itens.com_desconto), (pesq.v ->> 'data') nulls first, itens.s
  limit greatest(0, least(coalesce(limite, 1), 200 - (select n from feitos_hoje)));
$$;
revoke all on function public.sets_rotacao_ebay(text, int) from public;
grant execute on function public.sets_rotacao_ebay(text, int) to anon, authenticated;
