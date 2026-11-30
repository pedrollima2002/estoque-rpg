import { montarListaReposicao, oportunidadesReposicao, resumirGrupos, simularReposicao } from './conjuntos.js';
import { escaparHtml } from './utils.js';

const nomePeca = { camisas: 'camisas', calcoes: 'calções' };
const chave = ({ grupo, tipo }) => JSON.stringify([grupo.chave, tipo]);
const percentual = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function configurarReposicao({ renderizar, avisar }) {
  const el = (parte) => document.getElementById(`reposicao-${parte}`);
  const selecionados = new Set();
  const simulacoes = new Map();
  const lista = el('lista');
  const selecionar = el('selecionar');
  const copiar = el('copiar');
  const texto = el('texto');
  let oportunidades = [];
  let filtradas = [];

  function atualizarSelecao() {
    const quantidade = filtradas.filter((item) => selecionados.has(chave(item))).length;
    selecionar.disabled = filtradas.length === 0;
    selecionar.checked = quantidade > 0 && quantidade === filtradas.length;
    selecionar.indeterminate = quantidade > 0 && quantidade < filtradas.length;
    copiar.disabled = selecionados.size === 0;
    copiar.textContent = selecionados.size
      ? `Copiar lista de reposição (${selecionados.size})` : 'Copiar lista de reposição';
    texto.hidden = true;
    texto.value = '';
  }

  function render(grupos, gruposFiltrados, revisao) {
    oportunidades = oportunidadesReposicao(grupos);
    const chaves = new Set(oportunidades.map(chave));
    for (const id of selecionados) if (!chaves.has(id)) selecionados.delete(id);
    for (const id of simulacoes.keys()) if (!chaves.has(id)) simulacoes.delete(id);
    const visiveis = new Set(gruposFiltrados.map((grupo) => grupo.chave));
    filtradas = oportunidades.filter((item) => visiveis.has(item.grupo.chave)
      && (!el('tipo').value || item.tipo === el('tipo').value)
      && (!el('nivel').value || item.nivel === el('nivel').value));
    el('resumo').innerHTML = montarResumo(resumirGrupos(grupos), 'Estoque dry fit');
    const marcas = new Map();
    for (const grupo of grupos) {
      if (!grupo.totalCamisas && !grupo.totalCalcoes) continue;
      if (!marcas.has(grupo.marca)) marcas.set(grupo.marca, []);
      marcas.get(grupo.marca).push(grupo);
    }
    el('marcas').hidden = marcas.size === 0;
    el('marcas').querySelector('div').innerHTML = [...marcas]
      .map(([marca, itens]) => montarResumo(resumirGrupos(itens), marca)).join('');
    el('revisao').hidden = revisao.length === 0;
    el('revisao').querySelector('summary').textContent = `Cadastros para revisar (${revisao.length})`;
    el('revisao').querySelector('ul').innerHTML = revisao.map(({ produto, motivo }) => `
      <li>${escaparHtml([produto.nome, produto.categoria, produto.cor, produto.tamanho, motivo].filter(Boolean).join(' · '))}</li>
    `).join('');
    lista.innerHTML = filtradas.map((item, indice) => {
      const { grupo, tipo, quantidade, nivel, cadastrado } = item;
      const id = chave(item);
      const simulado = simulacoes.get(id) ?? '';
      return `<article class="panel conjuntos-cartao" data-oportunidade="${indice}">
        <h3>${escaparHtml(grupo.marca)} · ${escaparHtml(grupo.cor)} · ${escaparHtml(grupo.tamanho)}</h3>
        <p>${nivel} oportunidade</p>
        <p>Camisas: ${grupo.totalCamisas} · Calções: ${grupo.totalCalcoes}</p>
        <p>Conjuntos atuais: ${grupo.quantidade}</p>
        <strong>Repor ${quantidade} ${quantidade === 1 ? (tipo === 'camisas' ? 'camisa' : 'calção') : nomePeca[tipo]}</strong>
        <p>Potencial: +${quantidade} conjunto(s)</p>
        <p>${!cadastrado ? 'Peça complementar ainda sem cadastro.' : grupo[tipo].every((p) => p.quantidade === 0)
          ? 'Peça complementar cadastrada com estoque zero.' : 'Peça complementar já cadastrada.'}</p>
        <label class="reposicao-selecao"><input type="checkbox" data-selecionar ${selecionados.has(id) ? 'checked' : ''}> Incluir na lista</label>
        <label>Simular reposição de ${nomePeca[tipo]}
          <input type="number" min="0" step="1" inputmode="numeric" data-simular value="${simulado}">
        </label>
        <p data-resultado role="status">${resultadoSimulacao(item, simulado)}</p>
        <button type="button" class="button text-button" data-limpar ${simulado === '' ? 'hidden' : ''}>Limpar simulação</button>
      </article>`;
    }).join('');
    el('vazio').hidden = filtradas.length > 0;
    atualizarSelecao();
  }

  function simular(input) {
    const cartao = input.closest('[data-oportunidade]');
    const item = filtradas[Number(cartao.dataset.oportunidade)];
    const valor = input.validity.badInput ? NaN : input.value === '' ? '' : input.valueAsNumber;
    if (valor === '' || !Number.isSafeInteger(valor) || valor < 0) simulacoes.delete(chave(item));
    else simulacoes.set(chave(item), valor);
    cartao.querySelector('[data-resultado]').textContent = resultadoSimulacao(item, valor);
    cartao.querySelector('[data-limpar]').hidden = valor === '';
  }

  lista.addEventListener('input', (evento) => {
    if (evento.target.matches('[data-simular]')) simular(evento.target);
  });
  lista.addEventListener('change', (evento) => {
    if (!evento.target.matches('[data-selecionar]')) return;
    const indice = Number(evento.target.closest('[data-oportunidade]').dataset.oportunidade);
    const id = chave(filtradas[indice]);
    if (evento.target.checked) selecionados.add(id);
    else selecionados.delete(id);
    atualizarSelecao();
  });
  lista.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-limpar]');
    if (!botao) return;
    const input = botao.closest('[data-oportunidade]').querySelector('[data-simular]');
    input.value = '';
    simular(input);
    input.focus();
  });
  selecionar.addEventListener('change', () => {
    for (const item of filtradas) {
      if (selecionar.checked) selecionados.add(chave(item));
      else selecionados.delete(chave(item));
    }
    lista.querySelectorAll('[data-selecionar]').forEach((input) => { input.checked = selecionar.checked; });
    atualizarSelecao();
  });
  copiar.addEventListener('click', async () => {
    const conteudo = montarListaReposicao(oportunidades.filter((item) => selecionados.has(chave(item))));
    try {
      await navigator.clipboard.writeText(conteudo);
      avisar('Lista de reposição copiada.', 'success');
    } catch {
      texto.hidden = false;
      texto.value = conteudo;
      texto.focus();
      texto.select();
      avisar('A lista está selecionada. Use a opção de copiar do navegador.', 'info');
    }
  });
  el('tipo').addEventListener('change', renderizar);
  el('nivel').addEventListener('change', renderizar);
  return { render, limpar() {
    selecionados.clear();
    simulacoes.clear();
    oportunidades = [];
    filtradas = [];
    lista.replaceChildren();
    for (const parte of ['resumo', 'marcas', 'revisao']) {
      const area = el(parte);
      (area.querySelector('div, ul') ?? area).replaceChildren();
      const resumo = area.querySelector('summary');
      if (parte === 'revisao' && resumo) resumo.textContent = '';
    }
    el('tipo').value = el('nivel').value = '';
    atualizarSelecao();
  } };
}

function resultadoSimulacao(item, valor) {
  if (valor === '') return '';
  const resultado = simularReposicao(item, valor);
  if (!resultado) return 'Informe uma quantidade inteira de zero ou mais.';
  return `Simulação: ${resultado.camisas} camisas e ${resultado.calcoes} calções · ${resultado.conjuntos} conjuntos (+${resultado.novos}) · Sem par: ${resultado.camisasSemPar} camisas, ${resultado.calcoesSemPar} calções.`;
}

function montarResumo(resumo, titulo) {
  return `<article class="panel conjuntos-cartao">
    <h3>${escaparHtml(titulo)}</h3>
    <p>Camisas: ${resumo.camisas} · Calções: ${resumo.calcoes}</p>
    <strong>Conjuntos disponíveis: ${resumo.conjuntos}</strong>
    <p>Peças sem par: ${resumo.semPar} (${resumo.camisasSemPar} camisas e ${resumo.calcoesSemPar} calções)</p>
    <p>Potencial de novos conjuntos: ${resumo.semPar}</p>
    ${resumo.aproveitamento === null ? '<p>Sem peças elegíveis em estoque.</p>' : `
      <label>Aproveitamento: ${percentual.format(resumo.aproveitamento)}%
        <progress max="100" value="${resumo.aproveitamento}"></progress>
      </label>`}
  </article>`;
}
