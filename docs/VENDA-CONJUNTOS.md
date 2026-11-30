# Venda de conjuntos no Supabase

## Migração

O arquivo [2026-11-30-venda-conjuntos.sql](../sql/2026-11-30-venda-conjuntos.sql) cria a tabela `operacoes_venda_conjunto`, os auxiliares de normalização e classificação e as RPCs `verificar_venda_conjunto()` e `vender_conjunto(uuid, numeric, jsonb, jsonb)`. A tabela guarda o pedido e o resultado confirmado por usuário e UUID. O estoque continua na tabela `produtos`. A tabela de movimentações já existente recebe um lançamento `venda` por produto selecionado, com um identificador comum no motivo.

A tabela auxiliar tem RLS habilitada e acesso direto revogado de `public`, `anon` e `authenticated`. Somente `authenticated` pode executar as duas RPCs públicas. A função de venda valida `auth.uid()` e usa um `search_path` restrito. O banco bloqueia produtos por ordem de UUID e revalida categoria, identidade, saldo e estado ativo antes de registrar as baixas. A função existente `movimentar_estoque` executa cada lançamento na mesma transação.

A classificação usa NFD, remoção de marcas diacríticas, espaços normalizados e a collation ICU `und-x-icu` para lowercase independente da configuração regional do banco. A classificação JavaScript e a SQL devem ser ajustadas juntas quando houver novos padrões de cadastro.

## Instalação e verificação

1. Use primeiro um Supabase de testes ou PostgreSQL local. No Supabase, confirme que as migrações `2026-08-15-evolucao-estoque.sql` e `2026-09-30-conferencia-por-categoria.sql` já estão aplicadas.
2. Antes da implantação em produção, obtenha um backup verificável. Use o mecanismo de backup do projeto ou um dump com uma conexão de banco autorizada. Exemplo para um serviço já configurado no cliente PostgreSQL: `pg_dump --dbname=service=rpg_backup --schema=public --format=custom --file=rpg-antes-venda-conjuntos.dump`. Guarde o backup em local restrito e verifique com `pg_restore --list`. Esse arquivo cobre os objetos do schema público. Para recuperação do projeto inteiro, a cópia também deve cobrir os schemas de autenticação e os demais serviços utilizados.
3. No SQL Editor, verifique os pré-requisitos com a primeira consulta abaixo. Os dois resultados devem ser `true`.
4. Abra uma consulta nova, cole o arquivo SQL inteiro e execute uma vez. Depois execute a segunda consulta. Os três resultados devem ser `true`.
5. Em um ambiente de testes com usuário autenticado, abra um conjunto, simule uma venda e confira saldos, as linhas de histórico e o total de peças vendidas. Confira o fluxo de retomada na documentação de testes.

```sql
select
  to_regprocedure('public.movimentar_estoque(uuid,integer,text,text)') is not null as movimentacao_disponivel,
  to_regcollation('pg_catalog."und-x-icu"') is not null as icu_disponivel;
```

```sql
select
  to_regclass('public.operacoes_venda_conjunto') is not null as tabela_criada,
  has_function_privilege('authenticated', 'public.vender_conjunto(uuid,numeric,jsonb,jsonb)', 'EXECUTE') as autenticado_autorizado,
  not has_function_privilege('anon', 'public.vender_conjunto(uuid,numeric,jsonb,jsonb)', 'EXECUTE') as anon_bloqueado;
```

Se a API ainda não reconhecer as funções após a migração, aguarde e recarregue a interface. A identificação dos conjuntos e a reposição funcionam enquanto o botão de venda está indisponível.

## Publicação

Depois da validação em ambiente de teste e aprovação do proprietário, aplique a migração ao Supabase de produção antes de integrar a branch à `main`. Confira a publicação do GitHub Pages e abra **Estoque → Conjuntos Inteligentes** com uma conta autorizada. Use a produção para vendas reais e o ambiente de testes para vendas fictícias.

## Reversão

Para bloquear novas vendas conjuntas com urgência, execute este bloco no SQL Editor. A operação conserva o histórico, os registros de idempotência e os saldos já confirmados.

```sql
begin;
revoke execute on function public.vender_conjunto(uuid, numeric, jsonb, jsonb) from authenticated;
revoke execute on function public.verificar_venda_conjunto() from authenticated;
commit;
```

Reverta a publicação pelo commit da funcionalidade ou pelo commit de merge. Para reabilitar, reaplique a migração e retome eventuais operações pendentes com o mesmo identificador. Uma venda confirmada só deve ser corrigida pelas movimentações apropriadas, após verificar o histórico. Restaurar o dump sobre o estoque corrente pode remover movimentações legítimas posteriores.
