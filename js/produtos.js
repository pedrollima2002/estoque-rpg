import { supabase } from './supabase-config.js';
import { normalizarTexto } from './utils.js';

const CAMPOS_COMPLETOS = [
  'id',
  'nome',
  'descricao',
  'subcategoria',
  'categoria',
  'cor',
  'tamanho',
  'quantidade',
  'valor_venda',
  'estoque_minimo',
  'ativo',
  'arquivado_em',
  'created_at',
  'updated_at'
].join(',');

const CAMPOS_ANTIGOS = [
  'id',
  'nome',
  'descricao',
  'subcategoria',
  'categoria',
  'cor',
  'tamanho',
  'quantidade',
  'valor_venda',
  'created_at',
  'updated_at'
].join(',');

function normalizarProduto(produto) {
  return {
    ...produto,
    descricao: produto.descricao ?? '',
    subcategoria: produto.subcategoria ?? '',
    tamanho: produto.tamanho ?? '',
    valor_venda: produto.valor_venda ?? null,
    estoque_minimo: Number(produto.estoque_minimo ?? 3),
    ativo: produto.ativo ?? true,
    arquivado_em: produto.arquivado_em ?? null,
    quantidade: Number(produto.quantidade ?? 0)
  };
}

function prepararVariacao(produto) {
  const valor = produto.valorVenda ?? produto.valor_venda;

  return {
    nome: normalizarTexto(produto.nome),
    descricao: normalizarTexto(produto.descricao),
    subcategoria: normalizarTexto(produto.subcategoria),
    categoria: normalizarTexto(produto.categoria),
    cor: normalizarTexto(produto.cor),
    tamanho: normalizarTexto(produto.tamanho),
    quantidade: Number(produto.quantidade),
    valor_venda: valor === '' || valor === null || valor === undefined ? null : Number(valor),
    estoque_minimo: Number(produto.estoqueMinimo ?? produto.estoque_minimo ?? 3)
  };
}

async function listarPaginas(campos) {
  const produtos = new Map();
  let inicio = 0;

  while (true) {
    const { data, error } = await supabase.from('produtos').select(campos)
      .order('nome', { ascending: true })
      .order('id', { ascending: true })
      .range(inicio, inicio + 499);
    if (error) throw error;
    if (!data?.length) return [...produtos.values()];
    data.forEach((produto) => produtos.set(produto.id, normalizarProduto(produto)));
    // O servidor pode devolver menos linhas que o intervalo solicitado.
    inicio += data.length;
  }
}

export async function listarProdutos() {
  try {
    return await listarPaginas(CAMPOS_COMPLETOS);
  } catch (erro) {
    if (!/estoque_minimo|ativo|arquivado_em/.test(erro.message ?? '')) throw erro;
    return listarPaginas(CAMPOS_ANTIGOS);
  }
}

export async function cadastrarVariacoes(variacoes, somarDuplicados = false) {
  const { data, error } = await supabase.rpc('cadastrar_variacoes', {
    p_variacoes: variacoes.map(prepararVariacao),
    p_somar_duplicados: somarDuplicados
  });

  if (error) throw error;
  return data ?? { status: 'sucesso', criados: 0, atualizados: 0, duplicados: [] };
}

export async function criarProdutos(produtos, somarDuplicados = false) {
  return cadastrarVariacoes(produtos, somarDuplicados);
}

export async function editarProduto(produtoId, produto) {
  const produtoLimpo = prepararVariacao({
    ...produto,
    quantidade: 0
  });

  delete produtoLimpo.quantidade;

  const { data, error } = await supabase.rpc('editar_produto', {
    p_produto_id: produtoId,
    p_dados: produtoLimpo
  });

  if (error) throw error;
  return normalizarProduto(data);
}

export async function definirProdutoArquivado(produtoId, arquivar) {
  const { data, error } = await supabase.rpc('definir_produto_arquivado', {
    p_produto_id: produtoId,
    p_arquivar: arquivar
  });

  if (error) throw error;
  return normalizarProduto(data);
}

export async function excluirProdutoPermanentemente(produtoId) {
  const { error } = await supabase.rpc('excluir_produto_permanentemente', {
    p_produto_id: produtoId
  });

  if (error) throw error;
}

export function observarProdutos(callback) {
  const canal = supabase
    .channel('produtos-rpg')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'produtos' }, callback)
    .subscribe();

  return () => supabase.removeChannel(canal);
}
