import { selecionarPecasVenda } from './conjuntos.js';
import { supabase } from './supabase-config.js';
import { escaparHtml } from './utils.js';

const REJEICOES = new Map([
  ['22003', 'Estoque insuficiente. Confira as quantidades atualizadas.'],
  ['P0002', 'Uma das peças foi removida. Confira o estoque atualizado.'],
  ['22023', 'A seleção foi rejeitada. Confira se as peças ainda estão ativas, compatíveis e com as quantidades corretas.']
]);

function descreverRejeicao(erro) {
  if (erro?.code === '22023') {
    const detalhe = erro.message ?? '';
    if (detalhe.includes('arquivado')) return 'Uma das peças foi arquivada. Confira o estoque atualizado.';
    if (detalhe.includes('cadastro mudou')) return 'O cadastro de uma peça mudou. Abra o conjunto atualizado e refaça a seleção.';
    if (detalhe.includes('ja usado')) return 'Esse identificador já corresponde a outra venda. Confira o histórico antes de registrar novamente.';
  }
  return REJEICOES.get(erro?.code);
}

function novoId() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte, indice) => {
    const valor = indice === 6 ? (byte & 15) | 64 : indice === 8 ? (byte & 63) | 128 : byte;
    return ([4, 6, 8, 10].includes(indice) ? '-' : '') + valor.toString(16).padStart(2, '0');
  }).join('');
}

export function configurarVendaConjunto({ atualizar, confirmar, recarregar }) {
  const el = (parte) => document.getElementById(`venda-conjunto-${parte}`);
  const dialog = el('dialog');
  const confirmarBtn = el('confirmar');
  const fechar = el('fechar');
  const quantidade = el('quantidade');
  const pecas = el('pecas');
  const erro = el('erro');
  const retomar = document.getElementById('retomar-venda-conjunto');
  const status = el('status');
  let usuario = null;
  let grupo = null;
  let enviado = null;
  let enviando = false;
  let disponibilidade = 'carregando';

  const prefixo = () => `rpg-venda-conjunto:${usuario}:`;
  function lerPendente() {
    if (!usuario) return null;
    try {
      const chave = Object.keys(localStorage).find((item) => item.startsWith(prefixo()));
      return chave ? { chave, ...JSON.parse(localStorage.getItem(chave)) } : null;
    } catch {
      return null;
    }
  }

  function refletirStatus() {
    const pendente = lerPendente();
    retomar.hidden = !pendente;
    status.textContent = disponibilidade === 'indisponivel'
      ? 'Venda conjunta indisponível. Aplique a migração no Supabase e recarregue a página.'
      : disponibilidade === 'falha' ? 'Não foi possível verificar a venda conjunta. Recarregue para tentar novamente.'
        : pendente ? 'Há uma venda com resultado pendente. Retome a operação para confirmar o resultado.' : '';
    status.hidden = !status.textContent;
    atualizar();
  }

  async function definirUsuario(id) {
    if (usuario === id && disponibilidade !== 'falha') return;
    if (usuario !== id) {
      dialog.close();
      grupo = null;
      enviado = null;
      pecas.replaceChildren();
      el('identificacao').textContent = '';
      el('disponibilidade').textContent = '';
      el('previa').textContent = '';
      mostrarErro('');
    }
    usuario = id;
    disponibilidade = 'carregando';
    refletirStatus();
    if (!id) return;
    let resposta;
    try {
      resposta = await supabase.rpc('verificar_venda_conjunto');
    } catch {
      resposta = { error: {} };
    }
    if (usuario !== id) return;
    disponibilidade = resposta.data === true ? 'pronto'
      : resposta.error?.code === 'PGRST202' ? 'indisponivel' : 'falha';
    refletirStatus();
  }

  function mostrarErro(mensagem) {
    erro.textContent = mensagem;
    erro.hidden = !mensagem;
  }

  function rotulo(peca) {
    return [peca.nome, peca.subcategoria, peca.descricao, peca.cor, peca.tamanho].filter(Boolean).join(' · ');
  }

  function lerSelecao() {
    return selecionarPecasVenda(grupo, quantidade.valueAsNumber, new Map([...pecas.querySelectorAll('[data-peca]')]
      .map((input) => [input.dataset.peca, input.validity.badInput ? NaN : Number(input.value)])));
  }

  function previa() {
    const n = quantidade.valueAsNumber;
    const valido = quantidade.validity.valid && n > 0;
    const selecionadas = valido ? lerSelecao() : null;
    el('previa').textContent = valido
      ? `Camisas: ${grupo.totalCamisas} → ${grupo.totalCamisas - n} · Calções: ${grupo.totalCalcoes} → ${grupo.totalCalcoes - n} · Conjuntos após a venda: ${grupo.quantidade - n}.`
      : 'Informe uma quantidade inteira dentro da disponibilidade.';
    if (valido && !selecionadas) el('previa').textContent += ' Selecione as unidades de cada modelo vendido.';
    pecas.querySelectorAll('[data-automatico]').forEach((item) => {
      item.textContent = valido ? ` (${n} a retirar)` : '';
    });
  }

  function abrir(item) {
    if (!item?.quantidade || disponibilidade !== 'pronto' || enviando) return;
    if (lerPendente()) {
      abrirPendente();
      return;
    }
    grupo = item;
    enviado = null;
    el('identificacao').textContent = [grupo.marca, grupo.cor, grupo.tamanho].join(' · ');
    el('disponibilidade').textContent = `Disponíveis: ${grupo.quantidade}`;
    el('campo').hidden = false;
    quantidade.max = Math.min(grupo.quantidade, 2147483647);
    quantidade.value = '1';
    pecas.innerHTML = ['camisas', 'calcoes'].map((tipo) => {
      const candidatas = grupo[tipo].filter((peca) => peca.quantidade > 0);
      return `<fieldset class="venda-conjunto-pecas"><legend>${tipo === 'camisas' ? 'Camisas' : 'Calções'}</legend>
        ${candidatas.map((peca) => candidatas.length === 1
          ? `<p>${escaparHtml(rotulo(peca))}<span data-automatico></span></p>`
          : `<label>${escaparHtml(rotulo(peca))} (${peca.quantidade} disponíveis)
            <input data-peca="${escaparHtml(peca.id)}" type="number" inputmode="numeric" min="0" max="${peca.quantidade}" step="1" value="0"></label>`).join('')}
      </fieldset>`;
    }).join('');
    mostrarErro('');
    fechar.textContent = 'Cancelar';
    confirmarBtn.textContent = 'Confirmar venda';
    confirmarBtn.disabled = false;
    previa();
    dialog.showModal();
    quantidade.focus();
  }

  function abrirPendente() {
    if (enviando) return;
    enviado = lerPendente();
    if (!enviado) return;
    grupo = null;
    el('identificacao').textContent = enviado.rotulo;
    el('disponibilidade').textContent = `Venda de ${enviado.parametros.p_quantidade} conjunto(s)`;
    el('campo').hidden = true;
    pecas.innerHTML = enviado.linhas.map((linha) => `<p>${escaparHtml(linha)}</p>`).join('');
    el('previa').textContent = 'Retome para consultar ou concluir a mesma operação.';
    fechar.textContent = 'Fechar';
    confirmarBtn.textContent = 'Retomar venda';
    confirmarBtn.disabled = false;
    mostrarErro('');
    if (!dialog.open) dialog.showModal();
  }

  async function enviar(evento) {
    evento.preventDefault();
    if (enviando || (!grupo && !enviado)) return;
    if (!enviado) {
      const pendente = lerPendente();
      if (pendente) {
        abrirPendente();
        return;
      }
      const selecao = lerSelecao();
      if (!selecao) {
        mostrarErro('Selecione exatamente uma camisa e um calção por conjunto, respeitando o saldo de cada peça.');
        return;
      }
      const id = novoId();
      const dados = {
        parametros: { p_operacao_id: id, p_quantidade: quantidade.valueAsNumber,
          p_identidade: grupo.identidade, p_pecas: selecao },
        rotulo: el('identificacao').textContent,
        linhas: selecao.map((item) => `${item.quantidade} × ${rotulo([...grupo.camisas, ...grupo.calcoes].find((p) => p.id === item.id))}`)
      };
      const chave = prefixo() + id;
      try {
        localStorage.setItem(chave, JSON.stringify(dados));
      } catch {
        mostrarErro('O navegador bloqueou o armazenamento da operação. Habilite-o para registrar a venda com segurança.');
        return;
      }
      enviado = { chave, ...dados };
    }

    const operacao = enviado;
    const autor = usuario;
    enviando = true;
    confirmarBtn.disabled = fechar.disabled = true;
    confirmarBtn.textContent = 'Registrando…';
    mostrarErro('');
    let mensagem;
    try {
      const { data, error } = await supabase.rpc('vender_conjunto', operacao.parametros);
      if (error) throw error;
      if (data?.operacao_id !== operacao.parametros.p_operacao_id) throw new Error('Resposta inesperada');
      localStorage.removeItem(operacao.chave);
      if (usuario === autor) {
        enviado = null;
        grupo = null;
        dialog.close();
        await confirmar(data);
      }
    } catch (falha) {
      mensagem = descreverRejeicao(falha);
      if (mensagem) {
        localStorage.removeItem(operacao.chave);
        if (usuario === autor) {
          enviado = null;
          grupo = null;
          el('previa').textContent = 'Feche este formulário e consulte o saldo atualizado antes de registrar outra venda.';
          await recarregar();
        }
      } else if (falha?.code === 'PGRST202') {
        disponibilidade = 'indisponivel';
        mensagem = 'A função de venda está indisponível. Retome a operação quando a atualização do banco estiver ativa.';
      } else if (['42501', 'PGRST301'].includes(falha?.code)) {
        mensagem = 'Sessão expirada. Entre novamente e retome a mesma venda.';
      } else {
        mensagem = 'O resultado não foi confirmado. Retome a mesma venda para evitar uma segunda baixa.';
      }
    } finally {
      enviando = false;
      if (usuario === autor && mensagem && dialog.open) {
        fechar.disabled = false;
        if (enviado) abrirPendente();
        confirmarBtn.disabled = !enviado;
        mostrarErro(mensagem);
      }
      fechar.disabled = false;
      refletirStatus();
    }
  }

  el('form').addEventListener('submit', enviar);
  quantidade.addEventListener('input', () => { if (grupo) previa(); });
  pecas.addEventListener('input', () => { if (grupo) previa(); });
  fechar.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (evento) => { if (enviando) evento.preventDefault(); });
  retomar.addEventListener('click', abrirPendente);
  window.addEventListener('storage', (evento) => {
    if (usuario && (!evento.key || evento.key.startsWith(prefixo()))) refletirStatus();
  });
  return { definirUsuario, abrir, disponivel: () => disponibilidade === 'pronto' && !enviando };
}
