import { normalizarBusca, normalizarTexto } from './utils.js';

const CATEGORIAS = new Map([
  ['camisa dryfit', 'camisas'],
  ['short dryfit', 'calcoes']
]);
const CORES = new Map([
  ['branca', 'branco'], ['preta', 'preto'], ['vermelha', 'vermelho'],
  ['amarela', 'amarelo'], ['roxa', 'roxo']
]);
const CORES_CANONICAS = new Set(CORES.values());
const SEM_MARCA = new Set(['sem marca', 'semmarca', 'sem grife', 'generico',
  'desconhecida', 'desconhecido', 'nao informada', 'nao informado', 'n/a', '-']);

export function classificarPeca(produto, { categorias = CATEGORIAS, aliasesMarca = new Map() } = {}) {
  const categoria = normalizarBusca(produto.categoria).replace(/dry[ -]fit$/, 'dryfit');
  const tipo = categorias.get(categoria);
  if (!tipo) {
    return /^(?:dryfit|dry fit|dry-fit)$/.test(categoria) ? { erro: 'Categoria ambígua' } : {};
  }
  if (tipo === 'camisas' && /^regatas?(?![a-z0-9_])/.test(normalizarBusca(produto.subcategoria))) return {};

  const nome = normalizarBusca(produto.nome);
  const alias = aliasesMarca.get(nome);
  if (!nome || SEM_MARCA.has(nome) || (!alias
    && /^(camisa|regata|short|shorts|calcao|calcoes|modelo)(?![a-z0-9_])/.test(nome))) {
    return { erro: 'Marca não identificada' };
  }
  const marca = normalizarBusca(alias ?? produto.nome);
  if (!marca || SEM_MARCA.has(marca)) return { erro: 'Marca não identificada' };
  const cor = normalizarBusca(produto.cor);
  if (!cor) return { erro: 'Cor não informada' };
  const tamanho = normalizarBusca(produto.tamanho);
  if (!tamanho) return { erro: 'Tamanho não informado' };
  const quantidade = produto.quantidade;
  if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > 2147483647) {
    return { erro: 'Quantidade inválida' };
  }
  const corChave = CORES.get(cor) ?? cor;
  return { tipo, marca, cor: corChave, tamanho,
    marcaExibida: normalizarTexto(marca),
    corExibida: normalizarTexto(CORES_CANONICAS.has(corChave) ? corChave : produto.cor),
    tamanhoExibido: normalizarTexto(tamanho) };
}

export function analisarConjuntos(produtos, opcoes) {
  const grupos = new Map();
  const ids = new Set();
  const revisao = [];

  for (const produto of produtos) {
    if (produto.ativo !== true || produto.arquivado_em || !produto.id || ids.has(produto.id)) continue;
    ids.add(produto.id);
    const peca = classificarPeca(produto, opcoes);
    if (peca.erro) revisao.push({ produto, motivo: peca.erro });
    if (!peca.tipo) continue;
    const identidade = [peca.marca, peca.cor, peca.tamanho];
    const chave = JSON.stringify(identidade);
    const grupo = grupos.get(chave) ?? {
      chave, identidade,
      marca: peca.marcaExibida,
      cor: peca.corExibida,
      tamanho: peca.tamanhoExibido,
      camisas: [],
      calcoes: [],
      totalCamisas: 0,
      totalCalcoes: 0
    };
    grupo[peca.tipo].push(produto);
    if (peca.tipo === 'camisas') grupo.totalCamisas += produto.quantidade;
    else grupo.totalCalcoes += produto.quantidade;
    grupos.set(chave, grupo);
  }

  const agrupados = [...grupos.values()]
    .map((grupo) => {
      const quantidade = Math.min(grupo.totalCamisas, grupo.totalCalcoes);
      return { ...grupo, quantidade,
        camisasExcedentes: grupo.totalCamisas - quantidade,
        calcoesExcedentes: grupo.totalCalcoes - quantidade };
    })
    .sort((a, b) => a.marca.localeCompare(b.marca, 'pt-BR')
      || a.cor.localeCompare(b.cor, 'pt-BR')
      || a.tamanho.localeCompare(b.tamanho, 'pt-BR', { numeric: true }));
  return { grupos: agrupados, revisao };
}

export function calcularConjuntos(produtos, opcoes) {
  return analisarConjuntos(produtos, opcoes).grupos
    .filter((grupo) => grupo.quantidade > 0)
    .map((grupo) => ({ ...grupo,
      camisas: grupo.camisas.filter((peca) => peca.quantidade > 0),
      calcoes: grupo.calcoes.filter((peca) => peca.quantidade > 0) }));
}

export function resumirGrupos(grupos) {
  const resumo = { camisas: 0, calcoes: 0, conjuntos: 0, camisasSemPar: 0, calcoesSemPar: 0 };
  for (const grupo of grupos) {
    resumo.camisas += grupo.totalCamisas;
    resumo.calcoes += grupo.totalCalcoes;
    resumo.conjuntos += grupo.quantidade;
    resumo.camisasSemPar += grupo.camisasExcedentes;
    resumo.calcoesSemPar += grupo.calcoesExcedentes;
  }
  const pecas = resumo.camisas + resumo.calcoes;
  const semPar = resumo.camisasSemPar + resumo.calcoesSemPar;
  return { ...resumo, semPar, aproveitamento: pecas ? 200 * resumo.conjuntos / pecas : null };
}

const LIMITE_ALTA = 5;
const LIMITE_MEDIA = 3;

export function oportunidadesReposicao(grupos) {
  return grupos.flatMap((grupo) => {
    const quantidade = grupo.camisasExcedentes || grupo.calcoesExcedentes;
    if (!quantidade) return [];
    const tipo = grupo.camisasExcedentes ? 'calcoes' : 'camisas';
    const nivel = quantidade >= LIMITE_ALTA ? 'Alta' : quantidade >= LIMITE_MEDIA ? 'Média' : 'Baixa';
    return [{ grupo, quantidade, tipo, nivel, cadastrado: grupo[tipo].length > 0 }];
  }).sort((a, b) => b.quantidade - a.quantidade);
}

export function simularReposicao({ grupo, tipo }, quantidade) {
  if (!Number.isSafeInteger(quantidade) || quantidade < 0) return null;
  const camisas = grupo.totalCamisas + (tipo === 'camisas' ? quantidade : 0);
  const calcoes = grupo.totalCalcoes + (tipo === 'calcoes' ? quantidade : 0);
  if (!Number.isSafeInteger(camisas) || !Number.isSafeInteger(calcoes)) return null;
  const conjuntos = Math.min(camisas, calcoes);
  return { camisas, calcoes, conjuntos, novos: conjuntos - grupo.quantidade,
    camisasSemPar: camisas - conjuntos, calcoesSemPar: calcoes - conjuntos };
}

export function montarListaReposicao(oportunidades) {
  const marcas = new Map();
  let total = 0;
  for (const { grupo, tipo, quantidade } of oportunidades) {
    if (!marcas.has(grupo.marca)) marcas.set(grupo.marca, []);
    const peca = tipo === 'camisas'
      ? (quantidade === 1 ? 'camisa' : 'camisas')
      : (quantidade === 1 ? 'calção' : 'calções');
    marcas.get(grupo.marca).push(`- ${quantidade} ${peca} dry fit · ${grupo.cor} · ${grupo.tamanho}`);
    total += quantidade;
  }
  return ['LISTA DE REPOSIÇÃO — RPG MULTIMARCAS',
    ...[...marcas].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).map(([marca, linhas]) => [marca, ...linhas].join('\n')),
    `Total de peças sugeridas: ${total}.\nPotencial de novos conjuntos: ${total}.`].join('\n\n');
}

export function selecionarPecasVenda(grupo, quantidade, quantidadesPorId) {
  if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > grupo.quantidade
    || quantidade > 2147483647) return null;
  const selecionadas = [];
  for (const tipo of ['camisas', 'calcoes']) {
    const candidatas = grupo[tipo].filter((peca) => peca.quantidade > 0);
    let total = 0;
    for (const peca of candidatas) {
      const unidades = candidatas.length === 1 ? quantidade : (quantidadesPorId.get(peca.id) ?? 0);
      if (!Number.isSafeInteger(unidades) || unidades < 0 || unidades > peca.quantidade) return null;
      if (unidades) selecionadas.push({ id: peca.id, quantidade: unidades });
      total += unidades;
    }
    if (total !== quantidade) return null;
  }
  return selecionadas;
}
