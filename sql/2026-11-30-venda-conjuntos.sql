begin;

create table if not exists public.operacoes_venda_conjunto (
  usuario_id uuid not null,
  operacao_id uuid not null,
  pedido jsonb not null,
  resultado jsonb,
  criado_em timestamptz not null default now(),
  primary key (usuario_id, operacao_id)
);

alter table public.operacoes_venda_conjunto enable row level security;
revoke all on public.operacoes_venda_conjunto from public, anon, authenticated;

create or replace function public.normalizar_peca_conjunto(p_texto text)
returns text
language sql immutable
set search_path = pg_catalog, pg_temp
as $$
  select lower(btrim(regexp_replace(
    regexp_replace(normalize(coalesce(p_texto, ''), NFD), U&'[\0300-\036F]', '', 'g'),
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'
  )) collate pg_catalog."und-x-icu");
$$;

create or replace function public.classificar_peca_conjunto(
  p_nome text, p_categoria text, p_subcategoria text, p_cor text, p_tamanho text
)
returns jsonb
language plpgsql immutable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_marca text := public.normalizar_peca_conjunto(p_nome);
  v_categoria text := regexp_replace(public.normalizar_peca_conjunto(p_categoria), 'dry[ -]fit$', 'dryfit');
  v_cor text := public.normalizar_peca_conjunto(p_cor);
  v_tamanho text := public.normalizar_peca_conjunto(p_tamanho);
  v_tipo text;
begin
  v_tipo := case v_categoria when 'camisa dryfit' then 'camisas' when 'short dryfit' then 'calcoes' end;
  if v_tipo is null or (v_tipo = 'camisas'
    and public.normalizar_peca_conjunto(p_subcategoria) ~ '^regatas?([^a-z0-9_]|$)') then
    return null;
  end if;
  if v_marca in ('', 'sem marca', 'semmarca', 'sem grife', 'generico', 'desconhecida',
    'desconhecido', 'nao informada', 'nao informado', 'n/a', '-')
    or v_marca ~ '^(camisa|regata|short|shorts|calcao|calcoes|modelo)([^a-z0-9_]|$)'
    or v_cor = '' or v_tamanho = '' then
    return null;
  end if;
  v_cor := case v_cor when 'branca' then 'branco' when 'preta' then 'preto'
    when 'vermelha' then 'vermelho' when 'amarela' then 'amarelo' when 'roxa' then 'roxo' else v_cor end;
  return jsonb_build_object('tipo', v_tipo, 'identidade', jsonb_build_array(v_marca, v_cor, v_tamanho));
end;
$$;

create or replace function public.verificar_venda_conjunto()
returns boolean
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select auth.uid() is not null;
$$;

create or replace function public.vender_conjunto(
  p_operacao_id uuid, p_quantidade numeric, p_identidade jsonb, p_pecas jsonb
)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_usuario uuid := auth.uid();
  v_elemento jsonb;
  v_itens jsonb;
  v_pedido jsonb;
  v_anterior public.operacoes_venda_conjunto%rowtype;
  v_produto public.produtos%rowtype;
  v_id uuid;
  v_quantidade integer;
  v_classificacao jsonb;
  v_camisas bigint := 0;
  v_calcoes bigint := 0;
  v_motivo text;
  v_resultado jsonb;
begin
  if v_usuario is null then
    raise exception 'Sessao expirada. Entre novamente.' using errcode = '42501';
  end if;
  if p_operacao_id is null or p_quantidade is null
    or p_quantidade < 1 or p_quantidade > 2147483647 or p_quantidade <> trunc(p_quantidade)
    or jsonb_typeof(p_identidade) is distinct from 'array'
    or jsonb_typeof(p_pecas) is distinct from 'array' then
    raise exception 'Dados da venda invalidos.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_identidade) <> 3 or jsonb_array_length(p_pecas) < 2 then
    raise exception 'Selecione as camisas e os calcoes da venda.' using errcode = '22023';
  end if;
  for v_elemento in select value from jsonb_array_elements(p_pecas) loop
    if jsonb_typeof(v_elemento -> 'id') is distinct from 'string'
      or coalesce(v_elemento ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(v_elemento -> 'quantidade') is distinct from 'number'
      or coalesce(v_elemento ->> 'quantidade', '') !~ '^[1-9][0-9]{0,9}$' then
      raise exception 'Identificador ou quantidade de peca invalida.' using errcode = '22023';
    end if;
    if (v_elemento ->> 'quantidade')::bigint > p_quantidade then
      raise exception 'Quantidade de peca acima da quantidade de conjuntos.' using errcode = '22023';
    end if;
  end loop;

  if (select count(distinct (value ->> 'id')::uuid) from jsonb_array_elements(p_pecas))
    <> jsonb_array_length(p_pecas) then
    raise exception 'A mesma peca foi selecionada mais de uma vez.' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('id', (value ->> 'id')::uuid,
    'quantidade', (value ->> 'quantidade')::integer) order by (value ->> 'id')::uuid)
  into v_itens from jsonb_array_elements(p_pecas);
  v_pedido := jsonb_build_object('pecas', v_itens, 'quantidade', p_quantidade::integer, 'identidade', p_identidade);

  insert into public.operacoes_venda_conjunto (usuario_id, operacao_id, pedido)
  values (v_usuario, p_operacao_id, v_pedido)
  on conflict (usuario_id, operacao_id) do nothing;
  select * into strict v_anterior from public.operacoes_venda_conjunto
  where usuario_id = v_usuario and operacao_id = p_operacao_id
  for update;
  if v_anterior.pedido is distinct from v_pedido then
    raise exception 'Identificador de operacao ja usado com outros dados.' using errcode = '22023';
  end if;
  if v_anterior.resultado is not null then
    return v_anterior.resultado;
  end if;

  -- Acquire every product lock in UUID order before executing any movement.
  for v_elemento in select value from jsonb_array_elements(v_itens) order by (value ->> 'id')::uuid loop
    v_id := (v_elemento ->> 'id')::uuid;
    v_quantidade := (v_elemento ->> 'quantidade')::integer;
    select * into v_produto from public.produtos where id = v_id for update;
    if not found then
      raise exception 'Um produto selecionado foi removido.' using errcode = 'P0002';
    end if;
    if v_produto.ativo is distinct from true or v_produto.arquivado_em is not null then
      raise exception 'Um produto selecionado foi arquivado.' using errcode = '22023';
    end if;
    v_classificacao := public.classificar_peca_conjunto(v_produto.nome, v_produto.categoria,
      v_produto.subcategoria, v_produto.cor, v_produto.tamanho);
    if v_classificacao -> 'identidade' is distinct from p_identidade then
      raise exception 'O cadastro mudou ou a peca nao pertence ao conjunto.' using errcode = '22023';
    end if;
    if v_produto.quantidade is null or v_produto.quantidade < v_quantidade then
      raise exception 'Estoque insuficiente para uma das pecas selecionadas.' using errcode = '22003';
    end if;
    if v_classificacao ->> 'tipo' = 'camisas' then
      v_camisas := v_camisas + v_quantidade;
    else
      v_calcoes := v_calcoes + v_quantidade;
    end if;
  end loop;
  if v_camisas <> p_quantidade or v_calcoes <> p_quantidade then
    raise exception 'A venda exige uma camisa e um calcao por conjunto.' using errcode = '22023';
  end if;

  v_motivo := format('Venda de conjunto | %s | %s conjuntos | Operacao %s',
    upper(concat_ws(' ', p_identidade ->> 0, p_identidade ->> 1, p_identidade ->> 2)),
    p_quantidade::integer, p_operacao_id);
  for v_elemento in select value from jsonb_array_elements(v_itens) loop
    perform public.movimentar_estoque((v_elemento ->> 'id')::uuid,
      -(v_elemento ->> 'quantidade')::integer, 'venda', v_motivo);
  end loop;
  v_resultado := jsonb_build_object('operacao_id', p_operacao_id,
    'conjuntos', p_quantidade::integer, 'pecas', 2 * p_quantidade::bigint);
  update public.operacoes_venda_conjunto set resultado = v_resultado
  where usuario_id = v_usuario and operacao_id = p_operacao_id;
  return v_resultado;
end;
$$;

revoke all on function public.normalizar_peca_conjunto(text) from public, anon, authenticated;
revoke all on function public.classificar_peca_conjunto(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.verificar_venda_conjunto() from public, anon, authenticated;
revoke all on function public.vender_conjunto(uuid, numeric, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.verificar_venda_conjunto() to authenticated;
grant execute on function public.vender_conjunto(uuid, numeric, jsonb, jsonb) to authenticated;

commit;
