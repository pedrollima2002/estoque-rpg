import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analisarConjuntos, calcularConjuntos, montarListaReposicao, oportunidadesReposicao,
  resumirGrupos, selecionarPecasVenda, simularReposicao } from '../js/conjuntos.js';

const camisa = { id: '1', ativo: true, categoria: 'CAMISA DRYFIT', nome: 'NIKE',
  cor: 'BRANCO', tamanho: 'M', quantidade: 5, valor_venda: 45 };
const calcao = { ...camisa, id: '2', categoria: 'SHORT DRYFIT', quantidade: 3, valor_venda: 30 };

const cenarios = [
  ['cinco camisas e três calções', {}, {}, 3],
  ['duas camisas e cinco calções', { quantidade: 2 }, { quantidade: 5 }, 2],
  ['uma unidade de cada', { quantidade: 1 }, { quantidade: 1 }, 1],
  ['marcas diferentes', {}, { nome: 'ADIDAS' }, 0],
  ['marcas semelhantes', {}, { nome: 'NIKE AIR' }, 0],
  ['cores diferentes', {}, { cor: 'PRETO' }, 0],
  ['gênero da cor e espaços', { cor: ' Branca ' }, {}, 3],
  ['preto e preta', { cor: 'PRETA' }, { cor: 'PRETO' }, 3],
  ['marca composta e tamanho acentuado', { nome: ' Under  Armour ', tamanho: 'MÉDIO' },
    { nome: 'UNDER ARMOUR', tamanho: 'medio' }, 3],
  ['tamanhos diferentes', {}, { tamanho: 'G' }, 0],
  ['caixa do tamanho', {}, { tamanho: ' m ' }, 3],
  ['sem tamanho', { tamanho: '' }, { tamanho: '' }, 0],
  ['sem marca', { nome: '' }, { nome: '' }, 0],
  ['marca desconhecida', { nome: 'SEM MARCA' }, { nome: 'sem marca' }, 0],
  ['nome descritivo não verificado', { nome: 'Camisa Nike' }, {}, 0],
  ['arquivado', { ativo: false }, {}, 0],
  ['zerado', { quantidade: 0 }, {}, 0],
  ['camisa casual', { categoria: 'CASUAL' }, {}, 0],
  ['regata na categoria de camisa', { subcategoria: 'REGATA' }, {}, 0],
  ['duas camisas', {}, { categoria: camisa.categoria }, 0],
  ['dois calções', { categoria: calcao.categoria }, {}, 0],
  ['tons diferentes de azul', { cor: 'AZUL CLARO' }, { cor: 'AZUL MARINHO' }, 0],
  ['branco e off white', {}, { cor: 'OFF WHITE' }, 0],
  ['acentos e espaços na cor', { cor: ' Salmão ' }, { cor: 'salmao' }, 3],
  ['marca nova', { nome: 'MARCA NOVA' }, { nome: 'marca nova' }, 3],
  ['grafia Dry-Fit', { categoria: 'Camisa Dry-Fit' }, { categoria: 'Short Dry Fit' }, 3],
  ['categoria virtual não elegível', { categoria: 'CONJUNTOS INTELIGENTES' }, {}, 0],
  ['quantidade fracionária', { quantidade: 2.5 }, {}, 0],
  ['quantidade negativa', { quantidade: -2 }, {}, 0],
  ['quantidade infinita', { quantidade: Infinity }, {}, 0],
  ['quantidade NaN', { quantidade: NaN }, {}, 0]
];

for (const [nome, alteracaoCamisa, alteracaoCalcao, esperado] of cenarios) {
  test(nome, () => {
    const grupos = calcularConjuntos([{ ...camisa, ...alteracaoCamisa }, { ...calcao, ...alteracaoCalcao }]);
    assert.equal(grupos.length, esperado ? 1 : 0);
    assert.equal(grupos[0]?.quantidade ?? 0, esperado);
  });
}

test('múltiplas variações somam uma vez por ID e preservam excedentes e referências', () => {
  const modeloA = { ...camisa, quantidade: 2 };
  const modeloB = { ...camisa, id: '3', quantidade: 3 };
  const [grupo] = calcularConjuntos([modeloA, modeloB, modeloB, { ...calcao, quantidade: 4 }]);
  assert.equal(grupo.quantidade, 4);
  assert.equal(grupo.camisasExcedentes, 1);
  assert.equal(grupo.calcoesExcedentes, 0);
  assert.deepEqual(grupo.camisas.map(({ id }) => id), ['1', '3']);
  assert.deepEqual(grupo.calcoes.map(({ id }) => id), ['2']);
});

test('venda, reposição, troca de categoria, arquivamento e restauração', () => {
  const short = { ...calcao };
  const total = () => calcularConjuntos([camisa, short])[0]?.quantidade ?? 0;
  for (const [mudanca, esperado] of [
    [{ quantidade: 2 }, 2], [{ quantidade: 7 }, 5],
    [{ categoria: 'SHORT TACTEL' }, 0], [{ categoria: calcao.categoria }, 5],
    [{ ativo: false }, 0], [{ ativo: true }, 5]
  ]) {
    Object.assign(short, mudanca);
    assert.equal(total(), esperado);
  }
});

test('estoque vazio e estoque físico imutável', () => {
  assert.deepEqual(calcularConjuntos([]), []);
  const produtos = Object.freeze([Object.freeze({ ...camisa }), Object.freeze({ ...calcao })]);
  calcularConjuntos(produtos);
  assert.equal(produtos.length, 2);
  assert.equal(produtos.reduce((total, p) => total + p.quantidade, 0), 8);
  assert.equal(produtos.reduce((total, p) => total + p.quantidade * p.valor_venda, 0), 315);
});

test('aliases exatos podem ser configurados após confirmação', () => {
  const aliasesMarca = new Map([['camisa nike', 'NIKE'], ['short nike', 'NIKE']]);
  const grupos = calcularConjuntos([{ ...camisa, nome: 'Camisa Nike' }, { ...calcao, nome: 'Short Nike' }], { aliasesMarca });
  assert.equal(grupos[0].quantidade, 3);
});

test('venda distribui modelos com a soma exata de cada tipo', () => {
  const [grupo] = calcularConjuntos([camisa, { ...camisa, id: '3', quantidade: 2 }, calcao]);
  assert.deepEqual(selecionarPecasVenda(grupo, 2, new Map([['1', 1], ['3', 1]])), [
    { id: '1', quantidade: 1 }, { id: '3', quantidade: 1 }, { id: '2', quantidade: 2 }
  ]);
  for (const quantidade of [0, -1, 1.5, NaN, 4]) {
    assert.equal(selecionarPecasVenda(grupo, quantidade, new Map()), null);
  }
  assert.equal(selecionarPecasVenda(grupo, 2, new Map([['1', 1]])), null);
  assert.equal(selecionarPecasVenda(grupo, 3, new Map([['3', 3]])), null);
  const [simples] = calcularConjuntos([camisa, calcao]);
  assert.equal(selecionarPecasVenda(simples, 1, new Map()).length, 2);
});

test('reposição distingue complemento zerado, ausente, arquivado e saldo equilibrado', () => {
  const { grupos, revisao } = analisarConjuntos([
    camisa, { ...calcao, quantidade: 0 }, { ...calcao, id: '3', cor: 'PRETO', quantidade: 4 },
    { ...camisa, id: '4', cor: 'PRETO', ativo: false },
    { ...camisa, id: '5', cor: 'AZUL', quantidade: 2 }, { ...calcao, id: '6', cor: 'AZUL', quantidade: 2 },
    { ...camisa, id: '7', tamanho: '' }, { ...camisa, id: '8', categoria: 'Dry Fit' },
    { ...camisa, id: '9', quantidade: -1 }
  ]);
  const oportunidades = oportunidadesReposicao(grupos);
  assert.deepEqual(oportunidades.map(({ quantidade, tipo, nivel, cadastrado }) => [quantidade, tipo, nivel, cadastrado]), [
    [5, 'calcoes', 'Alta', true], [4, 'camisas', 'Média', false]
  ]);
  assert.deepEqual(revisao.map(({ motivo }) => motivo), ['Tamanho não informado', 'Categoria ambígua', 'Quantidade inválida']);
  assert.deepEqual(resumirGrupos(grupos), {
    camisas: 7, calcoes: 6, conjuntos: 2, camisasSemPar: 5, calcoesSemPar: 4, semPar: 9,
    aproveitamento: 400 / 13
  });
  assert.equal(resumirGrupos([]).aproveitamento, null);
});

test('simulação inferior, igual e superior à recomendação não modifica os produtos', () => {
  const { grupos } = analisarConjuntos([Object.freeze(camisa), Object.freeze(calcao)]);
  const [item] = oportunidadesReposicao(grupos);
  assert.equal(item.nivel, 'Baixa');
  assert.deepEqual([1, 2, 4].map((n) => {
    const resultado = simularReposicao(item, n);
    return [resultado.novos, resultado.camisasSemPar, resultado.calcoesSemPar];
  }), [[1, 1, 0], [2, 0, 0], [2, 0, 2]]);
  assert.equal(simularReposicao(item, 1.5), null);
  assert.equal(calcao.quantidade, 3);
  assert.match(montarListaReposicao([item]), /NIKE\n- 2 calções dry fit · BRANCO · M/);
  assert.match(montarListaReposicao([item]), /Potencial de novos conjuntos: 2/);
});
