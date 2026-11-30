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

export function calcularConjuntos(produtos, { categorias = CATEGORIAS, aliasesMarca = new Map() } = {}) {
  const grupos = new Map();
  const ids = new Set();

  for (const produto of produtos) {
    const categoria = normalizarBusca(produto.categoria).replace(/dry[ -]fit$/, 'dryfit');
    const tipo = categorias.get(categoria);
    const quantidade = produto.quantidade;
    if (!tipo || produto.ativo !== true || produto.arquivado_em || !produto.id
      || ids.has(produto.id) || !Number.isSafeInteger(quantidade) || quantidade <= 0) continue;
    if (tipo === 'camisas' && /^regata(?:s)?\b/.test(normalizarBusca(produto.subcategoria))) continue;

    const nome = normalizarBusca(produto.nome);
    if (!nome || SEM_MARCA.has(nome)) continue;
    const alias = aliasesMarca.get(nome);
    // Nomes descritivos exigem um alias exato confirmado no cadastro.
    if (!alias && /^(camisa|regata|short|shorts|calcao|calcoes|modelo)\b/.test(nome)) continue;
    const marca = normalizarTexto(alias ?? produto.nome).normalize('NFC');
    const cor = normalizarBusca(produto.cor);
    const corComparacao = CORES.get(cor) ?? cor;
    const tamanho = normalizarTexto(produto.tamanho);
    if (!marca || SEM_MARCA.has(normalizarBusca(marca)) || !cor || !tamanho) continue;

    ids.add(produto.id);
    const chave = JSON.stringify([marca, corComparacao, tamanho]);
    const grupo = grupos.get(chave) ?? {
      marca,
      cor: normalizarTexto(CORES_CANONICAS.has(corComparacao) ? corComparacao : produto.cor),
      tamanho,
      camisas: [],
      calcoes: [],
      totalCamisas: 0,
      totalCalcoes: 0
    };
    grupo[tipo].push(produto);
    if (tipo === 'camisas') grupo.totalCamisas += quantidade;
    else grupo.totalCalcoes += quantidade;
    grupos.set(chave, grupo);
  }

  return [...grupos.values()]
    .filter((grupo) => grupo.totalCamisas && grupo.totalCalcoes)
    .map((grupo) => {
      const quantidade = Math.min(grupo.totalCamisas, grupo.totalCalcoes);
      return { ...grupo, quantidade,
        camisasExcedentes: grupo.totalCamisas - quantidade,
        calcoesExcedentes: grupo.totalCalcoes - quantidade };
    })
    .sort((a, b) => a.marca.localeCompare(b.marca, 'pt-BR')
      || a.cor.localeCompare(b.cor, 'pt-BR')
      || a.tamanho.localeCompare(b.tamanho, 'pt-BR', { numeric: true }));
}
