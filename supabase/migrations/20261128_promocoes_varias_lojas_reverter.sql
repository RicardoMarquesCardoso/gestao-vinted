-- Reverter 20261128_promocoes_varias_lojas.sql: repõe receber_promocao e sets_rotacao_ebay exatamente
-- como estavam na produção a 28/11/2026 (pg_get_functiondef) e apaga chave_loja.
-- As listas guardadas não se perdem (a função antiga volta a guardar as 50 mais recentes, todas juntas).

CREATE OR REPLACE FUNCTION public.receber_promocao(token text, loja text, texto text DEFAULT NULL::text, desconto numeric DEFAULT NULL::numeric, itens jsonb DEFAULT NULL::jsonb, valida_ate date DEFAULT NULL::date)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  select coalesce(valor, '[]'::jsonb) into lista from definicoes where chave = 'promocoes';
  lista := jsonb_build_array(nova) || coalesce(lista, '[]'::jsonb);
  -- Guardar só as 50 mais recentes
  select coalesce(jsonb_agg(x order by i), '[]'::jsonb) into lista
    from jsonb_array_elements(lista) with ordinality as t(x, i) where i <= 50;
  insert into definicoes (chave, valor) values ('promocoes', lista)
    on conflict (chave) do update set valor = excluded.valor;
  insert into historico (utilizador, tabela, registo_id, acao, antes, depois)
    values ('App de promoções', 'definicoes', 'promocoes', 'criar', null, nova - 'texto');
  return json_build_object('ok', true, 'id', nova ->> 'id');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sets_rotacao_ebay(token text, limite integer DEFAULT 1)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with hoje as (select (now() at time zone 'Europe/Lisbon')::date as d),
  pesq as (
    select e.k, e.v from definicoes, jsonb_each(case when jsonb_typeof(valor) = 'object' then valor else '{}'::jsonb end) as e(k, v)
    where chave = 'ebay_pesquisas'
  ),
  feitos_hoje as (
    select count(*) as n from pesq, hoje where pesq.v ->> 'data' = to_char(hoje.d, 'YYYY-MM-DD') and (pesq.v ->> 'auto') = 'true'
  ),
  ultima as (
    select x from definicoes d, jsonb_array_elements(case when jsonb_typeof(d.valor) = 'array' then d.valor else '[]'::jsonb end) as x
    where d.chave = 'promocoes' and x ->> 'loja' = 'Continente'
    order by x ->> 'recebida' desc limit 1
  ),
  itens as (
    select regexp_replace(trim(i ->> 'set'), '-\d+$', '') as s,
           bool_or(i ->> 'desconto' is not null
                   or (i ->> 'preco' ~ '^\d+(\.\d+)?$' and i ->> 'pvp' ~ '^\d+(\.\d+)?$' and (i ->> 'preco')::numeric < (i ->> 'pvp')::numeric)) as com_desconto
    from ultima, jsonb_array_elements(case when jsonb_typeof(ultima.x -> 'itens') = 'array' then ultima.x -> 'itens' else '[]'::jsonb end) as i
    where trim(i ->> 'set') ~ '^\d{3,7}(-\d+)?$'
    group by 1
  )
  select itens.s from itens cross join hoje left join pesq on pesq.k = itens.s
  where exists (select 1 from definicoes d where d.chave = 'token_rotacao_ebay' and d.valor #>> '{}' = token)
    and not exists (select 1 from produtos p where regexp_replace(trim(coalesce(p.set_numero, '')), '-\d+$', '') = itens.s)
    and (pesq.v is null or (pesq.v ->> 'data')::date <= hoje.d - 7)
  order by (pesq.v is not null), (not itens.com_desconto), (pesq.v ->> 'data') nulls first, itens.s
  limit greatest(0, least(coalesce(limite, 1), 200 - (select n from feitos_hoje)));
$function$
;

drop function if exists public.chave_loja(text);
