# RPG Multimarcas — controle de estoque

[![Validação](https://github.com/pedrollima2002/estoque-rpg/actions/workflows/validacao.yml/badge.svg)](https://github.com/pedrollima2002/estoque-rpg/actions/workflows/validacao.yml)

[Aplicação publicada](https://pedrollima2002.github.io/estoque-rpg/) · [Demonstração estática com dados fictícios](https://pedrollima2002.github.io/estoque-rpg/docs/demo.html) · [Testes realizados](docs/TESTES.md)

Sistema web compartilhado para controlar o estoque de uma loja de roupas. O projeto resolve um problema operacional concreto: registrar variações de cor e tamanho, impedir saídas inválidas, preservar o histórico e realizar conferências físicas sem perder rastreabilidade.

> A aplicação publicada exige login porque trabalha com dados privados da loja. Não há credenciais públicas. A demonstração estática permite avaliar a interface com dados totalmente fictícios e não grava nenhuma informação.

![Fluxo demonstrativo do sistema](docs/demo-fluxo.gif)

## Estudo de caso em 60 segundos

### Problema

Planilhas e alterações manuais de quantidade não protegem contra estoque negativo, edições concorrentes ou perda do histórico. Produtos de moda ainda acrescentam uma dificuldade: o mesmo modelo possui várias combinações de cor e tamanho.

### Solução

- cadastro em matriz, gerando somente as variações que possuem quantidade;
- movimentação transacional no PostgreSQL, em vez de cálculo inseguro apenas no navegador;
- histórico auditável com quantidade anterior, nova quantidade, diferença, motivo e usuário;
- arquivamento sem destruição do histórico;
- conferência física por categoria, com progresso salvo e aplicação das divergências somente após confirmação;
- interface responsiva para uso no balcão pelo celular e no computador.

### Minha contribuição

Desenvolvi a interface responsiva em HTML, CSS e JavaScript, modelei as evoluções do banco, implementei as funções RPC e políticas de acesso no Supabase, organizei os fluxos de produtos, movimentações, histórico e conferência e publiquei o frontend no GitHub Pages.

### Resultado técnico

O sistema reúne cadastro, consulta, movimentação, auditoria e conferência em um único fluxo autenticado. As operações críticas de quantidade ficam no banco e são registradas no histórico. Não atribuo aumento de vendas ou economia financeira ao projeto porque esses resultados não foram medidos.

## Evidências visuais

Todas as telas abaixo usam dados fictícios e estão identificadas como demonstração.

| Visão geral | Estoque |
|---|---|
| ![Dashboard com indicadores fictícios](docs/screenshots/01-dashboard.png) | ![Lista de produtos fictícios](docs/screenshots/02-estoque.png) |

| Cadastro por variações | Conferência física |
|---|---|
| ![Cadastro demonstrativo por cores e tamanhos](docs/screenshots/03-cadastro.png) | ![Conferência demonstrativa por categoria](docs/screenshots/04-conferencia.png) |

| Histórico auditável | Layout mobile |
|---|---|
| ![Histórico com movimentações fictícias](docs/screenshots/05-historico.png) | ![Dashboard demonstrativo em tela móvel](docs/screenshots/06-mobile-dashboard.png) |

## Decisões técnicas importantes

| Decisão | Motivo |
|---|---|
| JavaScript nativo | Manter carregamento simples e reduzir dependências para uma aplicação pequena. |
| Supabase Auth + RLS | Restringir dados e operações a usuários autenticados. |
| RPC transacional | Evitar que dois usuários calculem quantidades concorrentes apenas no navegador. |
| Arquivamento lógico | Preservar histórico e permitir restauração. |
| Fotografia da conferência | Comparar a contagem física com a quantidade existente no momento de início. |
| GitHub Pages | Hospedagem adequada ao frontend estático; o banco permanece no Supabase. |

## Fluxo da arquitetura

```text
Usuário autenticado
        |
        v
HTML/CSS/JavaScript no GitHub Pages
        |
        +--> leituras protegidas por RLS
        |
        +--> funções RPC transacionais
                    |
                    +--> produtos
                    +--> movimentações auditáveis
                    +--> conferências e itens contados
```

## Tecnologias

- HTML5 e CSS3 responsivo.
- JavaScript com módulos nativos, sem framework pesado.
- Supabase Auth para login por e-mail e senha.
- PostgreSQL/Supabase Database para produtos, movimentações e conferências.
- Supabase RPC para operações transacionais de estoque.
- Row Level Security para restringir o acesso a usuários autenticados.
- Supabase Realtime para sincronização entre os usuários.
- GitHub Pages para hospedagem do frontend.

## Funcionalidades

- Login restrito a usuários cadastrados no Supabase.
- Dashboard com total de peças, variações, estoque baixo, zerados, valor do estoque, entradas e saídas do mês.
- Produtos organizados automaticamente por categorias.
- Conjuntos Inteligentes para camisas e calções dry fit, com pastas por marca.
- Pesquisa e filtros gerais em todas as categorias.
- Filtros dentro de cada categoria.
- Visualização individual ou agrupada por modelo.
- Cadastro por matriz de cores e tamanhos.
- Cadastro por linhas mantido como alternativa, com cópia da linha anterior.
- Sugestões baseadas nos dados já existentes para categoria, subcategoria, cor e tamanho.
- Detecção de variações duplicadas, ignorando diferenças de caixa e espaços extras.
- Opção de somar a quantidade ao registro existente.
- Botões rápidos `+1` e `-1`.
- Modal para entrada, venda, devolução, troca, perda/avaria e ajuste manual.
- Bloqueio de estoque negativo.
- Histórico paginado com filtros por período, produto, categoria, usuário e tipo.
- Arquivamento e restauração de produtos sem apagar o histórico.
- Exclusão permanente somente para produtos arquivados e com confirmação forte.
- Conferência física com progresso salvo, busca, navegação, resumo de divergências e aplicação confirmada.
- Realtime para atualização entre os sócios.
- Navegação lateral no desktop e barra inferior no celular.

## Conjuntos Inteligentes

Em **Estoque → Conjuntos Inteligentes**, escolha uma marca e filtre por cor e tamanho ou use a pesquisa. Cada cartão mostra a disponibilidade, as peças sem par e os modelos individuais. A compatibilidade vem do cadastro. Estampas e cortes devem ser comparados na loja.

A disponibilidade é a menor soma entre camisas e calções ativos da mesma marca, cor e tamanho. Os conjuntos são calculados sobre a lista paginada do estoque e atualizados junto com ela.

A contagem preparada para a loja e o padrão adotado na versão anterior usam `CAMISA DRYFIT` e `SHORT DRYFIT`, com a marca no campo `nome` e subcategorias como `FEMININA` e `REGATA`. O pareamento aceita essas duas categorias, também com grafias `DRY FIT` e `DRY-FIT`, e exclui regatas identificadas pela subcategoria. Cadastre a marca isolada no campo `nome` e use descrição ou subcategoria para distinguir modelos. Qualquer alteração futura no padrão de categorias ou marcas deve ser feita no JavaScript e no PostgreSQL, com teste de paridade.

Equivalências de cor como `BRANCA` e `BRANCO` são explícitas. Tons como `AZUL CLARO` e `AZUL MARINHO` são tratados separadamente. Tamanhos exigem correspondência textual e marcas são comparadas por inteiro.

Use **Registrar venda de conjunto** para baixar uma camisa e um calção por conjunto. Quando houver vários modelos, distribua a quantidade de cada tipo no formulário. Em caso de perda de conexão, use **Retomar venda pendente** no mesmo navegador e na mesma conta. O banco identifica a operação original mesmo após recarregar a página. A venda fica disponível após aplicar a [migração de venda conjunta](docs/VENDA-CONJUNTOS.md).

Em **Oportunidades de reposição**, veja as peças sem par, a quantidade de complementos necessária para formar novos conjuntos e o aproveitamento por marca. Você pode simular quantidades e copiar uma lista com as sugestões escolhidas. As sugestões medem equilíbrio do estoque, sem previsão de demanda.

Consulte [os testes e a validação no celular](docs/TESTES.md#conjuntos-inteligentes).

## Cadastro Por Variações

1. Preencha uma vez nome, categoria, subcategoria, descrição, valor e estoque mínimo.
2. Adicione todas as cores disponíveis.
3. Adicione todos os tamanhos disponíveis.
4. Informe as quantidades na matriz gerada automaticamente.
5. Confirme o cadastro.

Combinações com quantidade zero não são cadastradas. Isso evita criar registros sem necessidade. Se uma combinação já existir, o sistema mostra o estoque atual e a quantidade nova, oferecendo a opção de somar ao registro existente.

A chave lógica de uma variação é:

```text
nome + categoria + subcategoria + cor + tamanho
```

Esses textos são normalizados em letras maiúsculas e com espaços internos padronizados.

## Movimentação De Estoque

Toda alteração de quantidade passa pela função PostgreSQL `movimentar_estoque`.

A função:

1. valida o usuário autenticado;
2. bloqueia a linha do produto durante a operação;
3. calcula a nova quantidade no banco;
4. impede estoque negativo;
5. atualiza o produto;
6. grava o histórico com valor anterior, valor novo, diferença, tipo, motivo e usuário;
7. confirma tudo em uma única transação.

Os botões `+1` e `-1`, o modal de movimentação, a soma de duplicados e os ajustes de conferência usam essa arquitetura.

## Conferência

Ao iniciar uma conferência, o banco cria uma fotografia das quantidades dos produtos ativos. Cada contagem física é salva individualmente, portanto é possível sair e continuar depois.

Quando todos os itens forem contados, o sistema mostra:

- total conferido;
- produtos sem diferença;
- produtos com diferença;
- quantidade atual, encontrada e diferença de cada divergência.

O estoque não é alterado automaticamente. A correção só ocorre após a confirmação em **Aplicar correções**. Todos os ajustes são transacionais e registrados como `ajuste_conferencia`.

## Arquitetura

```text
estoque-rpg/
|-- assets/
|   `-- README.md
|-- css/
|   `-- style.css
|-- js/
|   |-- app.js
|   |-- auth.js
|   |-- conferencia.js
|   |-- historico.js
|   |-- movimentacoes.js
|   |-- produtos.js
|   |-- supabase-config.js
|   `-- utils.js
|-- sql/
|   |-- 2026-08-15-evolucao-estoque.sql
|   |-- 2026-09-30-conferencia-por-categoria.sql
|   |-- adicionar-subcategoria-valor.sql
|   `-- padronizar-produtos-maiusculas.sql
|-- index.html
`-- README.md
```

Responsabilidades principais:

- `app.js`: estado da interface, navegação e coordenação dos fluxos.
- `produtos.js`: leitura, cadastro, edição e arquivamento de produtos.
- `movimentacoes.js`: chamada única à RPC de movimentação.
- `historico.js`: filtros, paginação e leitura das movimentações.
- `conferencia.js`: criação, salvamento e aplicação da conferência.
- `auth.js`: sessão, login e logout.
- `utils.js`: normalização, formatação e segurança de HTML.

## Banco De Dados

### Atualização obrigatória do banco existente

Antes de publicar esta versão, execute no **Supabase > SQL Editor** o arquivo completo:

```text
sql/2026-08-15-evolucao-estoque.sql
```

A migration usa `ALTER TABLE`, `CREATE TABLE`, `CREATE INDEX` e `CREATE OR REPLACE FUNCTION`. Ela não apaga produtos, movimentações ou usuários existentes.

Para habilitar a conferência separada por categoria, execute depois:

```text
sql/2026-09-30-conferencia-por-categoria.sql
```

Essa migration preserva o histórico, adiciona a categoria às conferências e passa a incluir somente produtos ativos com quantidade maior que zero.

Novas colunas em `produtos`:

- `ativo`
- `arquivado_em`
- `estoque_minimo`

Novas colunas em `movimentacoes`:

- `diferenca`
- `motivo`
- `usuario_nome`
- `produto_categoria`
- `produto_subcategoria`
- `produto_cor`
- `produto_tamanho`

Novas tabelas:

- `conferencias`
- `conferencia_itens`

Novas funções RPC:

- `movimentar_estoque`
- `cadastrar_variacoes`
- `editar_produto`
- `definir_produto_arquivado`
- `excluir_produto_permanentemente`
- `iniciar_conferencia`
- `cancelar_conferencia`
- `aplicar_ajustes_conferencia`

Principais medidas de segurança:

- leitura permitida apenas para o papel `authenticated`;
- inserção e exclusão direta de produtos removidas do navegador;
- alteração direta da coluna `quantidade` removida do navegador;
- funções RPC liberadas apenas para usuários autenticados;
- trigger de normalização e prevenção de novas variações duplicadas;
- movimentação com bloqueio de linha e transação atômica;
- histórico e conferências protegidos por RLS.

### Conferência depois da migration

O final do arquivo SQL contém consultas opcionais para verificar produtos ativos e tipos do histórico. Também é recomendável abrir o sistema e confirmar:

1. os produtos antigos continuam visíveis;
2. o histórico antigo continua disponível;
3. `+1` e `-1` atualizam a quantidade;
4. a movimentação aparece no histórico com usuário e diferença.

## Identidade Visual

Coloque os arquivos oficiais na pasta `assets`:

```text
assets/logo-rpg.png
assets/favicon.png
assets/app-icon.png
```

Nenhuma logo provisória foi inventada. Sem `logo-rpg.png`, a aplicação mostra o nome textual **RPG Multimarcas**.

## Execução Local

Como o projeto usa módulos JavaScript, execute-o por um servidor local.

Com Python:

```bash
python -m http.server 5500
```

Depois acesse:

```text
http://127.0.0.1:5500/
```

Também é possível usar a extensão Live Server do Visual Studio Code.

## Configuração Do Supabase

O frontend usa apenas a chave pública `anon` em `js/supabase-config.js`. Nunca coloque a chave `service_role` no navegador ou no GitHub.

No Supabase Auth, mantenha o cadastro público desativado e crie manualmente apenas os usuários autorizados.

Em **Authentication > URL Configuration**, mantenha as URLs autorizadas:

```text
https://pedrollima2002.github.io/estoque-rpg/
http://localhost:5500
http://127.0.0.1:5500
```

## Publicação

O projeto está configurado para GitHub Pages pela branch `main`, pasta `/root`:

[https://pedrollima2002.github.io/estoque-rpg/](https://pedrollima2002.github.io/estoque-rpg/)

Execute a migration antes de enviar esta versão ao GitHub Pages. O frontend novo depende das RPCs para cadastrar e movimentar estoque.

## Testes Recomendados Após A Migration

- Cadastro com várias cores e tamanhos.
- Combinações com quantidade zero.
- Duplicado com caixa ou espaços diferentes.
- Soma de duplicado ao estoque existente.
- Entrada `+5`, venda `-3` e perda `-2` em um produto com 10 unidades.
- Tentativa de retirar quantidade maior que o estoque.
- Duas saídas simultâneas de uma unidade em um produto com 10 unidades; resultado esperado: 8.
- Histórico com quantidade anterior, nova, diferença, tipo, usuário e motivo.
- Arquivar, localizar nos arquivados e restaurar.
- Conferência com divergência e aplicação confirmada.
- Uso em 360 px, 390 px, 412 px, 768 px e desktop.

## Autor

Desenvolvido por **Pedro Henrique Lima**.

- GitHub: [pedrollima2002](https://github.com/pedrollima2002)
- Repositório: [estoque-rpg](https://github.com/pedrollima2002/estoque-rpg)
