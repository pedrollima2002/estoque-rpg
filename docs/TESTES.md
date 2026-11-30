# Evidências de teste

Este documento separa o que foi realmente verificado do que continua sendo uma recomendação de regressão. Ele não afirma cobertura automatizada do banco que o projeto ainda não possui.

## Verificações executadas

### Aplicação e publicação

- página pública carregando a tela de login;
- login autenticado validado visualmente;
- publicação pelo GitHub Pages confirmada pelo conteúdo público;
- navegação e layout inspecionados em desktop e mobile;
- presença pública do fluxo de conferência por categoria e da ação `Cancelar e sair`;
- sintaxe dos módulos JavaScript verificada com `node --check`.

### Conferência por categoria

- migration executada no Supabase sem erro;
- categorias independentes para conferência;
- apenas produtos ativos e com quantidade maior que zero incluídos;
- retomada de conferência aberta da mesma categoria;
- busca por nome, descrição, categoria, subcategoria, cor e tamanho;
- cancelamento disponível durante a contagem, sem aplicar ajustes;
- correspondência entre seletores do HTML e os módulos JavaScript.

### Documentação do estudo de caso

- demonstração estática sem acesso ao Supabase;
- seis capturas geradas com dados fictícios;
- renderização conferida em 1440 × 900 e 390 × 844;
- caminhos locais do HTML e arquivos essenciais verificados automaticamente.

## Comandos de verificação

```bash
node scripts/validar-projeto.mjs
node --check js/app.js
node --check js/auth.js
node --check js/conferencia.js
node --check js/conjuntos.js
node --check js/reposicao.js
node --check js/venda-conjunto.js
node --check js/historico.js
node --check js/movimentacoes.js
node --check js/produtos.js
node --check js/supabase-config.js
node --check js/utils.js
```

## Conjuntos Inteligentes

O validador executa os testes de regras com Node.js. Para ver o resultado individual de cada cenário:

```bash
node --test scripts/conjuntos.test.mjs
```

| Verificação executada | Resultado |
| --- | --- |
| Quantidade, diferenças de marca, cor e tamanho, exclusões, aliases e marcas novas | Passou nos testes de regras |
| Múltiplos registros, venda, reposição, troca de categoria, arquivamento e restauração | Passou nos testes de regras |
| Estoque vazio, valores inválidos e preservação do total e do valor físico | Passou nos testes de regras |
| Chrome com Supabase simulado: paginação, dashboard, categorias reais, pesquisa e filtros | Passou |
| Chrome com Supabase simulado: detalhes, caracteres especiais, Realtime, falha de leitura e logout/login | Passou |
| Chrome com Supabase simulado: navegação de conferência e histórico | Passou |
| Chrome em 320, 390, 768, 1024 e 1440 px: pastas e cartões sem rolagem horizontal | Passou |

A execução no navegador bloqueou chamadas ao Supabase real. O teste em larguras móveis foi feito em Chrome, sem aparelhos físicos.

### Venda conjunta e reposição

| Execução | Resultados desta entrega |
| --- | --- |
| `node scripts/validar-projeto.mjs` | 38 testes de regras aprovados. O comando mostra o resultado de cada caso. |
| PostgreSQL local | 7 testes de integração. Venda de uma ou várias unidades, histórico, distribuição entre modelos, rejeições sem baixa, concorrência com venda individual, concorrência entre vendas conjuntas, repetição simultânea do mesmo identificador, permissões, paridade JS/SQL e rollback na segunda movimentação. |
| Chrome com Supabase simulado | Venda distribuída, dupla confirmação, resposta perdida com retomada após recarregar, totais do dashboard e Realtime simulado. |
| Chrome com Supabase simulado | Reposição sem migração, complemento com saldo zero ou sem cadastro, seleção filtrada, cópia e limpeza da simulação. |
| Chrome com Supabase simulado | Modal e reposição em 320, 390, 768, 1024 e 1440 px. Navegação das categorias, pesquisa, abertura do cadastro, conferência, histórico, arquivados e logout. |

Para repetir os testes SQL, inicie um PostgreSQL local com usuário `postgres`, acesso de criação de banco, suporte à collation `und-x-icu` e porta 55437. A suíte cria e remove um banco descartável, executa as três migrações e usa produtos fictícios. O GitHub Actions também executa essa suíte com PostgreSQL 17.

```powershell
python -m pip install "psycopg[binary]"
$env:RPG_PG_LOCAL_TEST = '1'
python scripts/testar-venda-postgres.py
```

Para repetir os testes de interface, instale o cliente Playwright para Python e use o Chrome. A suíte sobe um servidor local e intercepta o cliente Supabase. Defina `RPG_QA_SCREENSHOTS` com uma pasta para salvar capturas.

```powershell
python -m pip install playwright
python scripts/testar-conjuntos-browser.py
```

Ainda falta validar o ambiente Supabase autorizado via API real, incluindo o carregamento da migração e eventos Realtime, e testar em aparelhos físicos. Os fluxos completos de escrita antigos, como duplicados, restauração, exclusão e aplicação de conferência, devem ser repetidos em um ambiente de teste. Os comandos desta entrega não modificaram o estoque real.

### Validação manual no celular

Para testar no celular conectado à mesma rede privada, exporte os arquivos versionados da branch e sirva a pasta exportada com `python -m http.server 5517 --bind 0.0.0.0`. Abra `http://IP-DO-COMPUTADOR:5517` no celular e entre com uma conta autorizada para consultar o catálogo ou use um ambiente de teste. Encerre esse servidor ao terminar.

1. Compare os nomes das duas categorias e o padrão do campo **Nome** com o cadastro atual.
2. Em **Estoque → Conjuntos Inteligentes**, escolha uma marca. Use a busca e os filtros e abra **Peças individuais**.
3. Compare o total de um cartão com as quantidades das peças na categoria original. O total deve ser o menor entre camisas e calções.
4. Volte às marcas e depois ao estoque. Confira os cartões das categorias reais e o total do dashboard.
5. Abra **Oportunidades de reposição**, simule uma quantidade complementar, limpe a simulação e teste a cópia da lista filtrada.
6. Em ambiente de teste com a migração aplicada, registre uma venda conjunta e confira o total do estoque e as movimentações. Deixe a pasta aberta em outra sessão para verificar o Realtime. Use esse mesmo ambiente para repetir cadastro, duplicados, edição, movimentações, arquivamento, histórico e aplicação de conferência.

### Reversão

Para abandonar a versão de teste, volte para `main`. Para pausar a venda ou reverter após aplicar a migração, siga [Venda de conjuntos no Supabase](VENDA-CONJUNTOS.md#reversão).

## Regressão manual antes de uma mudança de banco

Estes cenários devem ser repetidos em um ambiente autorizado sempre que as RPCs ou migrations forem alteradas:

1. cadastrar múltiplas cores e tamanhos;
2. tentar cadastrar uma variação duplicada;
3. realizar entrada, venda e perda/avaria;
4. tentar retirar quantidade superior ao estoque;
5. confirmar o registro da movimentação no histórico;
6. arquivar e restaurar um produto;
7. iniciar, interromper, retomar e cancelar uma conferência;
8. concluir uma conferência com divergência e aplicar a correção conscientemente.

Os testes que modificam estoque não devem ser executados automaticamente contra a base real.
