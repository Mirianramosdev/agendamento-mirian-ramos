// public/client.js — página pública da cliente.
// O navegador NUNCA decide se o horário está livre: ele só mostra o que o
// servidor (/api/public) devolve. A confirmação final é sempre no servidor,
// com bloqueio atômico — por isso duas clientes não pegam o mesmo horário.
const $ = (id) => document.getElementById(id);
const BRL = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const escHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// WhatsApp formatado, ex.: (65) 99999-9999.
const fmtWhatsBR = (w) => {
  const x = String(w || '').replace(/\D/g, '').replace(/^55/, '');
  if (x.length === 11) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 7) + '-' + x.slice(7);
  if (x.length === 10) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 6) + '-' + x.slice(6);
  return String(w || '');
};
// Texto legível do pagamento, com valores — nunca o código cru
// (pix_sinal, pix_integral, cartao_integral, pagar_no_dia) na mensagem.
const pagTexto = (pagamento, valorAgora, preco, cupomCodigo, cupomPercentual) => {
  const cupomTxt = cupomCodigo ? ' — Cupom ' + cupomCodigo + ' (-' + cupomPercentual + '%)' : '';
  if (pagamento === 'pix_sinal') return 'Pix — sinal de 50% — ' + BRL(valorAgora) + ' agora (restante ' + BRL(Number(preco) - Number(valorAgora)) + ' no dia)' + cupomTxt;
  if (pagamento === 'pix_integral') return 'Pix integral — ' + BRL(valorAgora) + ' (total ' + BRL(preco) + ')' + cupomTxt;
  if (pagamento === 'cartao_integral') return 'Cartão de crédito — ' + BRL(valorAgora) + (cupomCodigo ? cupomTxt : ' (valor cheio, sem desconto)');
  if (pagamento === 'pagar_no_dia') return 'Pagar no dia — ' + BRL(preco) + cupomTxt;
  if (pagamento === 'pacote_credito') return 'Pacote mensal (crédito já pago, nada a pagar)';
  return 'Pagamento a combinar';
};
// Cupom de desconto: a cliente digita o código que a Mirian divulgou
// (ex.: no Instagram) e toca em Aplicar. Quem confere é o servidor
// (validate-coupon) e quem recalcula os valores na reserva também é
// o servidor — aqui é só mostrar o desconto aplicado. Ordem: primeiro
// o cupom sobre o preço e esse é o valor FINAL: com cupom, o Pix
// integral não ganha os 5% extras (decisão da Mirian, 2026-12-17);
// sem cupom, Pix integral mantém 5% de desconto. Sinal é 50% do valor
// com cupom, cartão e pagar no dia são o valor com cupom.
const money2 = (n) => Math.round(Number(n || 0) * 100) / 100;
let cupomAplicado = null; // { codigo, descontoPercentual } conferido pelo servidor
let cupomErro = '';
const codigoCupomDigitado = () => ($('cupom') ? $('cupom').value.trim().toUpperCase().replace(/\s+/g, '') : '');
const cupomPendente = () => { const c = codigoCupomDigitado(); return !!c && !(cupomAplicado && cupomAplicado.codigo === c); };
const precoComCupom = (p) => (p === null || p === undefined ? null : cupomAplicado ? money2(p * (1 - cupomAplicado.descontoPercentual / 100)) : money2(p));
// Texto dos dias e horários de atendimento, gerado da semana que a
// Mirian configurou na área dela (aba "Dias e horários"): dias seguidos
// com os mesmos horários viram um grupo só, ex.:
// "Seg a sex, 18h30 e 20h · Sábado, 14h, 16h, 18h e 20h".
// Mesmo texto que o servidor gera (textoHorarios em api/_lib.js).
const fmtHoraTexto = (h) => { const [hh, mm] = String(h).split(':'); return Number(hh) + 'h' + (mm === '00' ? '' : mm); };
const juntarLista = (itens) => itens.length <= 1 ? (itens[0] || '') : itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1];
function textoHorarios(schedule) {
  if (!schedule) return '';
  const ordem = [1, 2, 3, 4, 5, 6, 0]; // segunda ... domingo
  const curto = { 0: 'Dom', 1: 'Seg', 2: 'Ter', 3: 'Qua', 4: 'Qui', 5: 'Sex', 6: 'Sáb' };
  const longo = { 0: 'Domingo', 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado' };
  const grupos = [];
  for (const d of ordem) {
    const dia = schedule[d];
    if (!dia || !dia.aberto || !dia.horarios || !dia.horarios.length) continue;
    const chave = dia.horarios.join(',');
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave && ordem.indexOf(d) === ordem.indexOf(ultimo.dias[ultimo.dias.length - 1]) + 1) ultimo.dias.push(d);
    else grupos.push({ chave, dias: [d], horarios: dia.horarios });
  }
  if (!grupos.length) return 'Atendimento com horário a combinar';
  return grupos.map((g) => {
    const rotulo = g.dias.length === 1 ? longo[g.dias[0]]
      : g.dias.length === 2 ? curto[g.dias[0]] + ' e ' + curto[g.dias[1]].toLowerCase()
      : curto[g.dias[0]] + ' a ' + curto[g.dias[g.dias.length - 1]].toLowerCase();
    return rotulo + ', ' + juntarLista(g.horarios.map(fmtHoraTexto));
  }).join(' · ');
}
function textoDiasFechados(schedule) {
  if (!schedule) return '';
  const ordem = [1, 2, 3, 4, 5, 6, 0];
  const longo = { 0: 'Domingo', 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado' };
  const fechados = ordem.filter((d) => { const dia = schedule[d]; return !dia || !dia.aberto || !dia.horarios || !dia.horarios.length; });
  if (!fechados.length) return '';
  return juntarLista(fechados.map((d) => longo[d])) + (fechados.length === 1 ? ' fechado' : ' fechados');
}
// Mensagem de confirmação organizada, um item por linha — é o que a
// Mirian recebe no WhatsApp quando uma cliente agenda. As quebras de
// linha (\n) são preservadas pelo WhatsApp.
const msgConfirmacao = (saudacao, nome, servico, dataBR, hora, pagTxt, whats) =>
  saudacao + ' Novo agendamento 💅\n'
  + '👤 Cliente: ' + (nome || '—') + '\n'
  + '💅 Procedimento: ' + (servico || '—') + '\n'
  + '📅 Dia: ' + (dataBR || '—') + '\n'
  + '⏰ Horário: ' + (hora || '—') + '\n'
  + '💰 Pagamento: ' + pagTxt + '\n'
  + '📱 WhatsApp da cliente: ' + fmtWhatsBR(whats);
let CFG = null, PHOTOS = {};
let AV = null; // última disponibilidade devolvida pelo servidor (inclui dias bloqueados)
let state = { servico: null, data: '', hora: '', pagamento: '', pixChoice: '',
  modo: 'avulso', pacote: null, pacoteSessoes: [], pacoteConfirmadas: [], sessaoAtual: 0,
  usarPacote: false, pacoteCredito: null };

// Pacotes mensais: compra com TODAS as visitas agendadas de uma vez;
// visita mão+pé (2 procedimentos) dura 3h30 e só começa onde cabe
// inteira nos horários do dia, bloqueando os horários sobrepostos.
const minutosHora = (h) => { const [hh, mm] = String(h).split(':').map(Number); return hh * 60 + (mm || 0); };
const horaDeMinutos = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function horariosDoDiaCliente(iso) {
  const excecao = CFG && CFG.scheduleExceptions ? CFG.scheduleExceptions[iso] : null;
  if (excecao) return excecao.aberto ? (excecao.horarios || []) : [];
  const dia = CFG && CFG.schedule ? CFG.schedule[new Date(iso + 'T12:00:00').getDay()] : null;
  return dia && dia.aberto ? (dia.horarios || []) : [];
}
function slotsVisita(iso, hora, duracaoMin) {
  const horarios = horariosDoDiaCliente(iso);
  if (!horarios.includes(hora)) return [];
  const inicio = minutosHora(hora), fim = inicio + duracaoMin;
  const fechamento = Math.max(...horarios.map(minutosHora)) + 120;
  if (fim > fechamento) return [];
  return horarios.filter((h) => minutosHora(h) >= inicio && minutosHora(h) < fim);
}
const visitaAtual = () => (state.modo === 'pacote' && state.pacote ? state.pacote.visitas[state.sessaoAtual] : null);
const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
function nomeServico(id) { const sv = (CFG.services || []).find((x) => x.id === id); return sv ? sv.nome : id; }
function sessoesCompletas() {
  // Todas as visitas escolhidas E confirmadas uma a uma (botão
  // "Confirmar visita X de N") — só então libera dados/pagamento.
  return state.modo === 'pacote' && state.pacote && state.pacoteSessoes.length === state.pacote.visitas.length
    && state.pacoteSessoes.every((x, i) => x && x.data && x.hora && state.pacoteConfirmadas[i]);
}
const visitasConfirmadas = () => (state.pacoteConfirmadas || []).filter(Boolean).length;
let monthCursor = new Date();
let confirmando = false; // trava o botão enquanto cria a reserva/link (sem toque duplo)
// Pré-pago automático: Pix com QR Code dentro do site (Mercado Pago)
// ou checkout seguro da InfinitePay (cartão, ou Pix sem Mercado Pago).
// Nos dois casos o botão final é "Confirmar e pagar", sem tela
// intermediária e sem a cliente preencher nada de novo.
const pixQrAtivo = () => !!(CFG && CFG.pixQrAtivo);
const prePagoAutomatico = () => !state.usarPacote && !!(CFG && (
  (['pix_sinal', 'pix_integral'].includes(state.pagamento) && (CFG.pixQrAtivo || CFG.pagamentoAutomatico))
  || (state.pagamento === 'cartao_integral' && CFG.pagamentoAutomatico)
));
const PROGRESS_KEY = 'mirian-progresso-v1';

async function api(action, opts) {
  const r = await fetch('/api/public?action=' + action, opts);
  return r.json();
}
function saveProgress() {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({ ...state, nome: $('nome').value, whats: $('whats').value, nasc: $('nasc').value, cupom: codigoCupomDigitado() }));
}
function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
    if (!p || (!p.servico && !p.pacote)) return;
    state = { servico: p.servico, data: p.data || '', hora: p.hora || '', pagamento: p.pagamento || '', pixChoice: p.pixChoice || '',
      modo: p.modo === 'pacote' ? 'pacote' : 'avulso', pacote: p.pacote || null,
      pacoteSessoes: Array.isArray(p.pacoteSessoes) ? p.pacoteSessoes : [],
      pacoteConfirmadas: Array.isArray(p.pacoteConfirmadas) ? p.pacoteConfirmadas : null, sessaoAtual: p.sessaoAtual || 0,
      usarPacote: false, pacoteCredito: null };
    // Progresso salvo com cartão, mas pagamento automático desligado
    // agora: limpa a escolha para ela não confirmar um método que o
    // servidor recusaria.
    if (state.pagamento === 'cartao_integral' && !(CFG && CFG.pagamentoAutomatico)) state.pagamento = '';
    // Pacote do progresso salvo pode ter sido editado, desativado ou
    // removido pela Mirian: usa sempre a definição atual do servidor
    // (nome, composição e valores de agora), mantendo os dias já
    // escolhidos. Se o pacote saiu da venda, limpa a escolha.
    if (state.pacote) {
      const atual = ((CFG && CFG.packages) || []).find((d) => d.id === state.pacote.id);
      if (!atual) { state.pacote = null; state.pacoteSessoes = []; state.pacoteConfirmadas = []; state.sessaoAtual = 0; if (state.modo === 'pacote') state.modo = 'avulso'; }
      else {
        state.pacote = atual;
        state.pacoteSessoes = atual.visitas.map((_, i) => state.pacoteSessoes[i] || { data: '', hora: '' });
        // Progresso antigo sem confirmações: visita já escolhida conta
        // como confirmada; progresso novo mantém o que ela confirmou.
        state.pacoteConfirmadas = atual.visitas.map((_, i) => state.pacoteConfirmadas
          ? !!state.pacoteConfirmadas[i]
          : !!(state.pacoteSessoes[i].data && state.pacoteSessoes[i].hora));
        state.sessaoAtual = Math.min(state.sessaoAtual || 0, atual.visitas.length - 1);
        state.servico = (CFG.services || []).find((x) => x.id === atual.primeiraSessaoServicoId) || state.servico;
      }
    }
    $('nome').value = p.nome || ''; $('whats').value = p.whats || ''; $('nasc').value = p.nasc || '';
    if ($('cupom')) $('cupom').value = p.cupom || '';
    $('aviso-progresso').classList.remove('hidden');
  } catch (e) {}
}
function showError(msg) { const el = $('erro'); el.textContent = msg; el.classList.remove('hidden'); window.scrollTo({ top: el.offsetTop - 20, behavior: 'smooth' }); }
function hideError() { $('erro').classList.add('hidden'); }

// Cupom: aplicar confere o código no servidor (com o dia escolhido,
// porque o cupom pode valer só para dias específicos, ex.: 24 e 25/12).
// Código digitado mas não aplicado (ou inválido) trava a confirmação:
// a cliente corrige ou apaga o campo — nunca paga o valor cheio
// achando que o desconto entrou.
function pintarMsgCupom() {
  const el = $('cupom-msg');
  if (!el) return;
  if (cupomAplicado) {
    el.className = 'hint cupom-ok';
    el.textContent = '✓ Cupom ' + cupomAplicado.codigo + ' aplicado: ' + cupomAplicado.descontoPercentual + '% de desconto já entrou nos valores abaixo.';
  } else if (cupomErro) {
    el.className = 'hint cupom-erro';
    el.textContent = cupomErro;
  } else {
    el.className = 'hint';
    el.textContent = 'Viu um cupom no Instagram da Mirian? Digite o código e toque em Aplicar: o desconto entra sozinho nos valores.';
  }
}
async function aplicarCupom() {
  const codigo = codigoCupomDigitado();
  if (!codigo) { cupomAplicado = null; cupomErro = ''; pintarMsgCupom(); renderPayment(); renderResumo(); return; }
  const btn = $('aplicar-cupom');
  if (btn) { btn.disabled = true; btn.textContent = 'Conferindo…'; }
  try {
    const r = await api('validate-coupon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo, data: state.data || '', servicoId: state.servico ? state.servico.id : '' }) });
    if (r.ok && r.valido) {
      cupomAplicado = { codigo: r.codigo, descontoPercentual: r.descontoPercentual };
      cupomErro = '';
      if ($('cupom')) $('cupom').value = r.codigo;
    } else {
      cupomAplicado = null;
      cupomErro = (r && r.error) || 'Cupom não encontrado. Confira o código ou apague o campo para agendar sem cupom.';
    }
  } catch (e) {
    cupomAplicado = null;
    cupomErro = 'Não foi possível conferir o cupom agora. Confira sua internet e toque em Aplicar de novo, ou apague o código.';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Aplicar'; }
  }
  pintarMsgCupom(); saveProgress(); renderPayment(); renderResumo();
}

async function init() {
  CFG = await api('config');
  if (!CFG.ok) return showError('Não foi possível carregar os serviços. Recarregue a página.');
  // Topo, passo 2 e rodapé mostram os dias e horários que a Mirian
  // configurou — se ela mudar na área dela, o texto muda sozinho aqui.
  const horariosTxt = textoHorarios(CFG.schedule) || CFG.horariosTexto || '';
  const fechadosTxt = textoDiasFechados(CFG.schedule);
  if (horariosTxt) {
    $('horarios-topo').textContent = horariosTxt;
    $('horarios-passo').textContent = horariosTxt + (fechadosTxt ? ' · ' + fechadosTxt + '.' : '.');
    $('horarios-rodape').textContent = horariosTxt + (fechadosTxt ? ' · ' + fechadosTxt : '');
  }
  $('endereco').textContent = CFG.address;
  $('rodape-end').textContent = CFG.address;
  if ($('rodape-whats')) $('rodape-whats').textContent = CFG.whatsappDisplay || '';
  // Aviso de início só aparece se os atendimentos começarem no futuro.
  // Como a Mirian já atende em dezembro, o aviso fica escondido.
  if (CFG.startDate && CFG.startDate > new Date().toISOString().slice(0, 10)) $('aviso-inicio').textContent = 'Os atendimentos começam em ' + CFG.startDate.split('-').reverse().join('/') + '.';
  else $('aviso-inicio').classList.add('hidden');
  PHOTOS = (await api('photos')).photos || {};
  renderServices();
  loadProgress();
  renderPacotes();
  aplicarModo(state.modo, true);
  await renderCalendar();
  renderPayment();
  renderResumo();
  ['nome', 'whats', 'nasc', 'lgpd'].forEach((id) => $(id).addEventListener('input', () => { saveProgress(); renderPayment(); renderResumo(); agendarChecagemPacote(); }));
  $('modo-avulso').onclick = () => aplicarModo('avulso');
  $('modo-pacote').onclick = () => aplicarModo('pacote');
  // Cupom: digitar/apagar limpa o desconto aplicado até conferir de
  // novo; Aplicar, sair do campo ou Enter conferem no servidor.
  if ($('cupom')) {
    $('cupom').addEventListener('input', () => {
      if (cupomPendente()) { cupomAplicado = null; }
      if (!codigoCupomDigitado()) cupomErro = '';
      pintarMsgCupom(); saveProgress(); renderPayment(); renderResumo();
    });
    $('cupom').addEventListener('blur', () => { if (cupomPendente()) aplicarCupom(); });
    $('cupom').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarCupom(); } });
    $('aplicar-cupom').onclick = aplicarCupom;
    if (codigoCupomDigitado()) aplicarCupom(); // progresso restaurado: confere de novo
  }
  $('recomecar').onclick = () => { localStorage.removeItem(PROGRESS_KEY); location.reload(); };
  $('mes-ant').onclick = () => { monthCursor.setMonth(monthCursor.getMonth() - 1); renderCalendar(); };
  $('mes-prox').onclick = () => { monthCursor.setMonth(monthCursor.getMonth() + 1); renderCalendar(); };
  $('confirmar').onclick = confirmar;
  $('baixar-lembrete').onclick = baixarLembrete;
  $('baixar-confirmacao').onclick = baixarConfirmacao;
  $('fechar-pix').onclick = () => $('modal-pix').classList.add('hidden');
  $('copiar-chave').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(window.__pixKey || ''); $('copiar-chave').textContent = 'Chave copiada!'; };
  $('fechar-festivo').onclick = () => $('modal-festivo').classList.add('hidden');
  $('entendi-festivo').onclick = () => $('modal-festivo').classList.add('hidden');
  tratarRetornoPagamento();
}

// O que aparece na tela final depende do fluxo:
// - 'espera'/'timeout': só o timer (e, no timeout, pagar de novo +
//   contato opcional). Nada de alerta vermelho, fidelidade ou download.
// - 'automatico'/'pagar_no_dia': a confirmação é do próprio sistema —
//   sem "mande um Oi para confirmar" e sem botão "Confirmar no
//   WhatsApp". Fica um único botão discreto e opcional de contato.
// - 'manual': fluxo reserva (chave Pix + comprovante), onde mandar o
//   comprovante no WhatsApp é realmente necessário — mantém o alerta.
function configurarFim(modo) {
  const espera = modo === 'espera' || modo === 'timeout';
  const manual = modo === 'manual';
  const pixqr = modo === 'pixqr';
  $('pag-espera').classList.toggle('hidden', !espera);
  $('pix-qr').classList.toggle('hidden', !pixqr);
  $('fim-extras').classList.toggle('hidden', espera || pixqr);
  $('alerta-whats-fim').classList.toggle('hidden', !manual);
  $('btn-whats-oi').classList.toggle('hidden', !manual);
  $('btn-whats').classList.toggle('hidden', !manual);
  $('btn-whats-opcional').classList.toggle('hidden', modo === 'espera' || manual || pixqr);
}
// Timer da tela de espera: conta o tempo aguardando a confirmação,
// como nos outros sites (mm:ss), enquanto o servidor confere o
// pagamento sozinho (webhook/payment_check).
let timerEspera = null;
function iniciarTimerEspera() {
  pararTimerEspera();
  const inicio = Date.now();
  const pintar = () => {
    const s = Math.floor((Date.now() - inicio) / 1000);
    $('pag-timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  };
  pintar();
  timerEspera = setInterval(pintar, 1000);
}
function pararTimerEspera() { if (timerEspera) { clearInterval(timerEspera); timerEspera = null; } }

// ---- Pix dentro do site (Mercado Pago): QR Code + copia e cola ----
// A cliente paga sem sair do site e sem preencher nada de novo. A tela
// mostra o valor, o QR Code, o código para copiar e o timer de
// validade contando; a cada 2 segundos pergunta ao servidor se já
// confirmou (webhook do Mercado Pago ou conferência direta) e vira
// "Pagamento confirmado! 🎉" sozinha. Sem orientação de WhatsApp para
// confirmar — a confirmação é do próprio sistema; depois de pago fica
// só o botão discreto e opcional de contato.
let pixQrGeracao = 0; // invalida timers/polling de um QR substituído
let pixQrTimer = null;
function pararPixQr() {
  pixQrGeracao++;
  if (pixQrTimer) { clearInterval(pixQrTimer); pixQrTimer = null; }
}
function mostrarPixQr(info, pixQr) {
  // info: { bookingId, nome, servico, data, hora, pagamento, preco, valorAgora, whatsappCliente }
  const geracao = ++pixQrGeracao;
  if (pixQrTimer) { clearInterval(pixQrTimer); pixQrTimer = null; }
  const fim = $('fim');
  fim.classList.remove('hidden');
  $('fim-titulo').textContent = 'Pague com Pix';
  $('fim-texto').innerHTML = `<b>${escHtml(info.servico)}</b> — ${info.data.split('-').reverse().join('/')} às ${info.hora}`;
  $('pag-status').innerHTML = '';
  configurarFim('pixqr');
  $('pix-qr-valor').textContent = BRL(info.valorAgora);
  const img = $('pix-qr-img');
  if (pixQr.qrCodeBase64) { img.src = 'data:image/png;base64,' + pixQr.qrCodeBase64; img.classList.remove('hidden'); }
  else img.classList.add('hidden');
  $('pix-qr-codigo').textContent = pixQr.qrCode || '';
  const btnCopiar = $('copiar-codigo-pix');
  btnCopiar.textContent = 'Copiar código Pix';
  btnCopiar.onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(pixQr.qrCode || ''); btnCopiar.textContent = 'Código copiado!'; };
  $('gerar-novo-codigo').classList.add('hidden');
  // Guarda para a tela voltar igual se o navegador recarregar enquanto
  // a cliente está no aplicativo do banco pagando.
  try { sessionStorage.setItem('mirian-pix-pendente', JSON.stringify({ info, pixQr })); } catch (e) {}
  const dataBR = info.data.split('-').reverse().join('/');
  $('btn-whats-opcional').href = 'https://wa.me/' + CFG.whatsapp + '?text=' + encodeURIComponent('Olá, Mirian! Sou ' + info.nome + ', acabei de agendar ' + info.servico + ' para ' + dataBR + ' às ' + info.hora + '.');
  window.scrollTo({ top: fim.offsetTop - 20, behavior: 'smooth' });

  const expiraEm = pixQr.expiraEm ? new Date(pixQr.expiraEm).getTime() : Date.now() + 30 * 60 * 1000;
  const pintarTimer = () => {
    const resta = Math.max(0, Math.floor((expiraEm - Date.now()) / 1000));
    $('pix-qr-timer').textContent = resta > 0
      ? '⏳ Código válido por ' + String(Math.floor(resta / 60)).padStart(2, '0') + ':' + String(resta % 60).padStart(2, '0')
      : 'Este código expirou.';
    return resta;
  };
  pintarTimer();
  pixQrTimer = setInterval(() => { if (geracao === pixQrGeracao) pintarTimer(); }, 1000);

  $('gerar-novo-codigo').onclick = async () => {
    const btn = $('gerar-novo-codigo');
    btn.disabled = true; btn.textContent = 'Gerando novo código…';
    try {
      const r = await api('pix-novo-codigo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: info.bookingId }) });
      if (r.ok && r.pago) return aplicarPixPago(info);
      if (r.ok && r.pixQr) return mostrarPixQr(info, r.pixQr);
      btn.textContent = 'Gerar novo código';
      showError(r.error || 'Não foi possível gerar um novo código agora. Tente de novo.');
    } catch (e) {
      btn.textContent = 'Gerar novo código';
      showError('Não foi possível gerar um novo código agora. Confira sua internet e tente de novo.');
    } finally { btn.disabled = false; }
  };

  // Conferência automática: pergunta ao servidor a cada 2 segundos até
  // confirmar ou o código expirar. Quem marca pago é sempre o servidor.
  (async () => {
    while (geracao === pixQrGeracao) {
      try {
        const r = await api('payment-status&bookingId=' + encodeURIComponent(info.bookingId));
        if (geracao !== pixQrGeracao) return;
        if (r.ok && r.pago) return aplicarPixPago(info);
      } catch (e) {}
      if (Date.now() >= expiraEm) {
        if (geracao !== pixQrGeracao) return;
        pintarTimer();
        $('pag-status').innerHTML = '<p>Seu horário continua reservado. Gere um novo código para pagar.</p>';
        $('gerar-novo-codigo').classList.remove('hidden');
        return;
      }
      await new Promise((res) => setTimeout(res, 2000));
    }
  })();
}
function aplicarPixPago(info) {
  pararPixQr();
  configurarFim('automatico');
  $('fim-titulo').textContent = 'Pagamento confirmado! 🎉';
  $('pag-status').innerHTML = '<p><b>Seu horário está garantido.</b> Te espero no studio! 💛</p>';
  $('btn-pagar').classList.add('hidden');
  window.__booking = { servico: info.servico, preco: info.preco, valorOriginal: info.valorOriginal, descontoCupom: info.descontoCupom, cupomCodigo: info.cupomCodigo, cupomPercentual: info.cupomPercentual, pagamento: info.pagamento, valorAgora: info.valorAgora };
  state.data = info.data; state.hora = info.hora;
  $('nome').value = info.nome || ''; $('whats').value = info.whatsappCliente || '';
  try { sessionStorage.removeItem('mirian-pix-pendente'); } catch (e) {}
}

// A cliente voltou da página de pagamento da InfinitePay
// (/?pagamento=retorno&reserva=ID, com receipt_url, order_nsu, slug,
// capture_method e transaction_nsu que a InfinitePay acrescenta).
// Mostra a tela de espera e pergunta ao servidor, de 2 em 2 segundos,
// se o pagamento já confirmou — a confirmação de verdade é sempre do
// servidor (webhook + payment_check), nunca só da volta da cliente.
async function tratarRetornoPagamento() {
  const params = new URLSearchParams(location.search);
  if (params.get('pagamento') !== 'retorno') {
    // Pix dentro do site: se a página recarregou enquanto a cliente
    // pagava no aplicativo do banco, a tela do QR Code volta igual e
    // a conferência automática continua.
    try {
      const salvo = JSON.parse(sessionStorage.getItem('mirian-pix-pendente') || 'null');
      if (salvo && salvo.info && salvo.pixQr) mostrarPixQr(salvo.info, salvo.pixQr);
    } catch (e) {}
    return;
  }
  const bookingId = params.get('reserva') || params.get('order_nsu') || '';
  if (!bookingId) return;
  let pendente = null;
  try { pendente = JSON.parse(sessionStorage.getItem('mirian-pagamento-pendente') || 'null'); } catch (e) {}
  const fim = $('fim');
  fim.classList.remove('hidden');
  // Tela de espera limpa e focada: título, timer contando e uma frase.
  // Sem alerta de WhatsApp, sem fidelidade, sem download — isso só
  // aparece depois do "Pagamento confirmado!".
  $('fim-titulo').textContent = 'Aguardando confirmação do pagamento';
  $('pag-status').innerHTML = '';
  configurarFim('espera');
  iniciarTimerEspera();
  $('btn-whats-opcional').href = 'https://wa.me/' + CFG.whatsapp;
  if (pendente && pendente.bookingId === bookingId) {
    $('fim-texto').innerHTML = `<b>${escHtml(pendente.servico)}</b> — ${pendente.data.split('-').reverse().join('/')} às ${pendente.hora} &bull; ${BRL(pendente.valorAgora)}`;
    const dataBR = pendente.data.split('-').reverse().join('/');
    // Contato opcional apenas: a confirmação é do sistema, a cliente
    // não precisa mandar mensagem nenhuma para confirmar a reserva.
    $('btn-whats-opcional').href = 'https://wa.me/' + CFG.whatsapp + '?text=' + encodeURIComponent('Olá, Mirian! Sou ' + pendente.nome + ', acabei de agendar ' + pendente.servico + ' para ' + dataBR + ' às ' + pendente.hora + '.');
    if (pendente.paymentUrl) { $('btn-pagar').href = pendente.paymentUrl; }
  }
  window.scrollTo({ top: fim.offsetTop - 20, behavior: 'smooth' });
  const qs = 'payment-status&bookingId=' + encodeURIComponent(bookingId)
    + (params.get('transaction_nsu') ? '&transaction_nsu=' + encodeURIComponent(params.get('transaction_nsu')) : '')
    + (params.get('slug') ? '&slug=' + encodeURIComponent(params.get('slug')) : '');
  // Pergunta ao servidor até confirmar: rápido no começo (2s) e, se o
  // banco demorar, continua conferindo devagar (10s) por alguns minutos
  // — a tela vira "Pagamento confirmado!" sozinha, sem a cliente nem a
  // Mirian precisarem fazer nada. Quem marca pago é o servidor
  // (webhook da InfinitePay ou esta conferência via payment_check).
  const aplicarPago = (r) => {
    pararTimerEspera();
    configurarFim('automatico');
    $('fim-titulo').textContent = 'Pagamento confirmado! 🎉';
    $('pag-status').innerHTML = '<p><b>Seu horário está garantido.</b> Te espero no studio! 💛</p>';
    if (!pendente) $('fim-texto').innerHTML = `<b>${escHtml(r.servico)}</b> — ${r.data.split('-').reverse().join('/')} às ${r.hora}`;
    if (pendente && pendente.bookingId === bookingId) {
      // Para o botão de baixar a confirmação funcionar também nesta tela.
      window.__booking = { servico: pendente.servico, preco: pendente.preco, valorOriginal: pendente.valorOriginal, descontoCupom: pendente.descontoCupom, cupomCodigo: pendente.cupomCodigo, cupomPercentual: pendente.cupomPercentual, pagamento: pendente.pagamento, valorAgora: pendente.valorAgora };
      state.data = pendente.data; state.hora = pendente.hora;
      $('nome').value = pendente.nome || ''; $('whats').value = pendente.whatsappCliente || '';
    }
    $('btn-pagar').classList.add('hidden');
    try { sessionStorage.removeItem('mirian-pagamento-pendente'); } catch (e) {}
    history.replaceState(null, '', location.pathname);
  };
  for (let tentativa = 0; tentativa < 60; tentativa++) {
    try {
      const r = await api(qs);
      if (r.ok && r.pago) return aplicarPago(r);
    } catch (e) {}
    if (tentativa === 14) {
      // ~30s sem confirmar: pode ser só demora do banco. Não assusta a
      // cliente — o horário continua reservado, ela pode pagar pelo
      // mesmo link se ainda não pagou, e a conferência continua.
      $('fim-titulo').textContent = 'Horário reservado!';
      $('pag-status').innerHTML = '<p>Se você já pagou, aguarde mais um pouco: esta tela atualiza sozinha. Se ainda não pagou, toque abaixo para pagar.</p>';
      configurarFim('timeout');
      if (pendente && pendente.paymentUrl) $('btn-pagar').classList.remove('hidden');
      history.replaceState(null, '', location.pathname);
    }
    await new Promise((res) => setTimeout(res, tentativa < 15 ? 2000 : 10000));
  }
  pararTimerEspera();
}

function renderServices() {
  $('servicos').innerHTML = '';
  CFG.services.forEach((s) => {
    const b = document.createElement('button');
    b.className = 'servico' + (state.servico && state.servico.id === s.id ? ' sel' : '');
    // Foto do trabalho dela: grande, largura total do cartão, acima
    // do nome e do valor (como está no site hoje).
    b.innerHTML = (PHOTOS[s.id] ? `<img class="servico-foto" src="${PHOTOS[s.id]}" alt="${escHtml(s.nome)}">` : '')
      + `<b>${escHtml(s.nome)}</b><span>${BRL(s.preco)} &bull; 1h30 a 2h</span>`;
    b.onclick = () => { state.servico = s; state.usarPacote = false; saveProgress(); renderServices(); renderPayment(); renderResumo(); agendarChecagemPacote(); if (codigoCupomDigitado()) aplicarCupom(); }; // trocou o procedimento: cupom pode valer outra % (ou não valer) — confere de novo
    $('servicos').appendChild(b);
  });
}


function aplicarModo(modo, restaurando) {
  state.modo = modo;
  $('modo-avulso').classList.toggle('sel', modo === 'avulso');
  $('modo-pacote').classList.toggle('sel', modo === 'pacote');
  $('bloco-avulso').classList.toggle('hidden', modo !== 'avulso');
  $('bloco-pacotes').classList.toggle('hidden', modo !== 'pacote');
  if (modo === 'pacote') {
    // Cupom não acumula com pacote: limpa para não confundir valores.
    cupomAplicado = null; cupomErro = '';
    if ($('cupom')) $('cupom').value = '';
    pintarMsgCupom();
    if (state.pagamento && !['pix_integral', 'cartao_integral'].includes(state.pagamento)) state.pagamento = '';
  }
  if ($('campo-cupom')) $('campo-cupom').classList.toggle('hidden', modo === 'pacote' || state.usarPacote);
  renderPacotes(); renderSessoesPacote();
  if (!restaurando) { saveProgress(); renderCalendar(); }
  renderPayment(); renderResumo();
}
function renderPacotes() {
  const box = $('pacotes'); if (!box) return;
  box.innerHTML = '';
  if ($('pacote-regras')) $('pacote-regras').textContent = ''; // regras essenciais só no resumo/confirmação, sem textão nos cartões
  const categorias = [];
  (CFG.packages || []).forEach((def) => { if (!categorias.includes(def.categoria)) categorias.push(def.categoria); });
  if (!categorias.length) box.innerHTML = '<p class="pay-hint">Nenhum pacote mensal à venda no momento. Você pode agendar avulso aqui em cima. 💛</p>';
  categorias.forEach((categoria) => {
    const titulo = document.createElement('h3');
    titulo.className = 'pacote-categoria'; titulo.textContent = categoria;
    box.appendChild(titulo);
    const grid = document.createElement('div'); grid.className = 'pacotes-grid';
    (CFG.packages || []).filter((d) => d.categoria === categoria).forEach((def) => {
      const b = document.createElement('button');
      b.className = 'pacote-card' + (state.pacote && state.pacote.id === def.id ? ' sel' : '');
      // Cartão organizado: nome, descrição curta, uma linha por
      // procedimento da composição (gerada automaticamente, ex.:
      // "2 manutenções + nail art (mão)" / "2 esmaltações em gel
      // (pé)"), de vermelho riscado, valor atual verde em destaque
      // e a faixa verde de economia dentro do cartão.
      const linhas = (def.linhasResumo && def.linhasResumo.length ? def.linhasResumo
        : (def.sessoes || []).map((x) => x.quantidade + '× ' + (x.servicoNome || nomeServico(x.servicoId))));
      b.innerHTML = `<b>${escHtml(def.nome)}</b>`
        + (def.conteudo ? `<span class="pacote-conteudo">${escHtml(def.conteudo)}</span>` : '')
        + (linhas.length ? '<span class="pacote-linhas">' + linhas.map((linha) => `<span class="pacote-linha">${escHtml(linha)}</span>`).join('') + '</span>' : '')
        + (def.economia > 0
          ? `<span class="pacote-preco"><span class="pacote-preco-de">De <s>${BRL(def.precoDe)}</s></span> por <strong class="pacote-preco-atual">${BRL(def.preco)}</strong></span>`
            + `<span class="pacote-economia">Horário garantido &middot; economiza <strong>${BRL(def.economia)}</strong></span>`
          : `<span class="pacote-preco"><strong class="pacote-preco-atual">${BRL(def.preco)}</strong></span>`
            + '<span class="pacote-economia">Horário garantido todo mês</span>');
      b.onclick = () => {
        state.pacote = def;
        state.servico = (CFG.services || []).find((x) => x.id === def.primeiraSessaoServicoId) || state.servico;
        state.pacoteSessoes = def.visitas.map(() => ({ data: '', hora: '' }));
        state.pacoteConfirmadas = def.visitas.map(() => false);
        state.sessaoAtual = 0; state.data = ''; state.hora = '';
        saveProgress(); renderPacotes(); renderSessoesPacote(); renderCalendar(); renderPayment(); renderResumo();
      };
      grid.appendChild(b);
    });
    box.appendChild(grid);
  });
}
function renderSessoesPacote() {
  const box = $('pacote-sessoes'); if (!box) return;
  const mostrar = state.modo === 'pacote' && state.pacote;
  box.classList.toggle('hidden', !mostrar);
  if (!mostrar) { box.innerHTML = ''; if ($('h-dia')) $('h-dia').textContent = 'Escolha o dia e o horário'; renderConfirmarVisita(); return; }
  const totalVisitas = state.pacote.visitas.length;
  const escolhidas = visitasConfirmadas();
  if ($('h-dia')) $('h-dia').textContent = 'Escolha os ' + totalVisitas + ' dias das visitas do pacote';
  box.innerHTML = '<p class="chosen-note"><b>Este pacote tem ' + totalVisitas + ' visita(s) — você escolhe ' + totalVisitas + ' dia(s) e horário(s), um de cada vez, na ordem.</b> '
    + (escolhidas >= totalVisitas
      ? '✓ Todas as ' + totalVisitas + ' visitas confirmadas! Agora é só preencher seus dados e pagar aqui embaixo. Para trocar um dia antes de pagar, toque na visita ou em Voltar.'
      : 'Você está na <b>visita ' + (state.sessaoAtual + 1) + ' de ' + totalVisitas + '</b>: escolha o dia no calendário, o horário logo abaixo e toque em <b>Confirmar visita ' + (state.sessaoAtual + 1) + ' de ' + totalVisitas + '</b>. Aí o site passa para a próxima visita. Dá para voltar e trocar uma visita anterior antes de pagar.')
    + (state.pacote.espacamentoMinDias >= 10 ? ' Manutenção ideal de 15 a 20 dias depois da anterior.' : '')
    + ' Se acontecer algum imprevisto, fale com a Mirian no WhatsApp para ver a possibilidade de trocar o dia ou o horário.</p>';
  const lista = document.createElement('div'); lista.className = 'pacote-sessoes-lista';
  state.pacote.visitas.forEach((visita, i) => {
    const escolha = state.pacoteSessoes[i] || {};
    const b = document.createElement('button');
    b.className = 'pacote-sessao-btn' + (i === state.sessaoAtual ? ' atual' : '') + (state.pacoteConfirmadas[i] ? ' pronta' : '');
    const duracao = visita.duracaoMin > 120 ? ' · cerca de 3h30 a 4h (mão + pé)' : ' · 1h30 a 2h';
    b.innerHTML = `<b>Visita ${i + 1} de ${totalVisitas} — ${escHtml(visita.rotulo)}</b> — ${visita.servicoIds.map(nomeServico).map(escHtml).join(' + ')}${duracao}<br>`
      + (state.pacoteConfirmadas[i] && escolha.data && escolha.hora ? `✓ Confirmada: ${dataBR(escolha.data)} às ${escolha.hora} — toque para trocar`
        : escolha.data && escolha.hora ? `${dataBR(escolha.data)} às ${escolha.hora} — toque em Confirmar visita ${i + 1} de ${totalVisitas} aqui embaixo 👇`
        : i === state.sessaoAtual ? 'Escolha o dia no calendário abaixo 👇' : 'Aguardando escolha');
    b.onclick = () => {
      state.sessaoAtual = i;
      state.data = escolha.data || ''; state.hora = escolha.hora || '';
      if (state.data) monthCursor = new Date(state.data + 'T12:00:00');
      saveProgress(); renderSessoesPacote(); renderCalendar(); renderResumo();
    };
    lista.appendChild(b);
  });
  box.appendChild(lista);
  renderConfirmarVisita();
}
// Barra de confirmação visita a visita, logo abaixo dos horários:
// progresso (visita X de N), Voltar para a anterior e o botão
// "Confirmar visita X de N". Só depois de confirmar todas é que a
// compra segue para dados e pagamento.
function irParaVisita(i) {
  state.sessaoAtual = i;
  const escolha = state.pacoteSessoes[i] || {};
  state.data = escolha.data || ''; state.hora = escolha.hora || '';
  if (state.data) monthCursor = new Date(state.data + 'T12:00:00');
  saveProgress(); renderSessoesPacote(); renderCalendar(); renderResumo();
}
function renderConfirmarVisita() {
  const box = $('pacote-confirmar'); if (!box) return;
  const mostrar = state.modo === 'pacote' && state.pacote;
  box.classList.toggle('hidden', !mostrar);
  if (!mostrar) { box.innerHTML = ''; return; }
  const total = state.pacote.visitas.length;
  const confirmadas = visitasConfirmadas();
  const atual = state.sessaoAtual;
  const escolha = state.pacoteSessoes[atual] || {};
  const prontaParaConfirmar = !!(escolha.data && escolha.hora);
  box.innerHTML = '';
  const barra = document.createElement('div'); barra.className = 'pacote-confirmar-bar';
  const progresso = document.createElement('div'); progresso.className = 'pacote-progresso';
  progresso.innerHTML = '<span>Visita <b>' + (atual + 1) + ' de ' + total + '</b> — ' + confirmadas + ' de ' + total + ' confirmada(s)</span>'
    + '<span class="pacote-progresso-trilha"><span class="pacote-progresso-preenchido" style="width:' + Math.round(confirmadas / total * 100) + '%"></span></span>';
  barra.appendChild(progresso);
  const acoes = document.createElement('div'); acoes.className = 'pacote-confirmar-acoes';
  if (atual > 0) {
    const voltar = document.createElement('button');
    voltar.type = 'button'; voltar.className = 'sec';
    voltar.textContent = '← Voltar para a visita ' + atual + ' de ' + total;
    voltar.onclick = () => irParaVisita(atual - 1);
    acoes.appendChild(voltar);
  }
  if (confirmadas >= total) {
    const continuar = document.createElement('button');
    continuar.type = 'button';
    continuar.textContent = '✓ ' + total + ' visita(s) confirmada(s) — continuar para dados e pagamento';
    continuar.onclick = () => { const alvo = $('h-dados'); if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    acoes.appendChild(continuar);
  } else {
    const confirmar = document.createElement('button');
    confirmar.type = 'button';
    confirmar.textContent = 'Confirmar visita ' + (atual + 1) + ' de ' + total
      + (prontaParaConfirmar ? ' — ' + dataBR(escolha.data) + ' às ' + escolha.hora : '');
    confirmar.disabled = !prontaParaConfirmar;
    confirmar.onclick = () => {
      state.pacoteConfirmadas[atual] = true;
      const proxima = state.pacote.visitas.findIndex((_, i) => !state.pacoteConfirmadas[i]);
      saveProgress();
      if (proxima >= 0) {
        irParaVisita(proxima);
        const alvo = $('h-dia'); if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        renderSessoesPacote(); renderResumo();
        const alvo = $('h-dados'); if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    acoes.appendChild(confirmar);
    if (!prontaParaConfirmar) {
      const dica = document.createElement('span');
      dica.className = 'hint';
      dica.textContent = 'Escolha o dia e o horário da visita ' + (atual + 1) + ' para confirmar.';
      acoes.appendChild(dica);
    }
  }
  barra.appendChild(acoes);
  box.appendChild(barra);
}
// Crédito de pacote já pago: com nome + WhatsApp + nascimento
// completos, o servidor confere se ela tem crédito para o procedimento
// escolhido e o site oferece "Usar meu pacote" (nada a pagar).
let timerChecagemPacote = null;
function agendarChecagemPacote() {
  clearTimeout(timerChecagemPacote);
  timerChecagemPacote = setTimeout(checarPacoteCredito, 600);
}
async function checarPacoteCredito() {
  const box = $('pacote-credito'); if (!box) return;
  if (state.modo !== 'avulso' || !state.servico || !state.data
    || $('nome').value.trim().split(/\s+/).length < 2
    || $('whats').value.replace(/\D/g, '').length < 10 || !$('nasc').value) {
    state.pacoteCredito = null;
    if (!state.usarPacote) { box.classList.add('hidden'); box.innerHTML = ''; }
    return;
  }
  try {
    const r = await api('check-package', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: $('nome').value, whatsapp: $('whats').value, nascimento: $('nasc').value, servicoId: state.servico.id, data: state.data }) });
    state.pacoteCredito = r.ok && r.temCredito ? r : null;
  } catch (e) { state.pacoteCredito = null; }
  if (!state.pacoteCredito && state.usarPacote) state.usarPacote = false;
  renderCreditoPacote(); renderPayment(); renderResumo();
}
function renderCreditoPacote() {
  const box = $('pacote-credito'); if (!box) return;
  const mostrar = state.modo === 'avulso' && state.pacoteCredito;
  box.classList.toggle('hidden', !mostrar);
  if ($('campo-cupom')) $('campo-cupom').classList.toggle('hidden', state.modo === 'pacote' || state.usarPacote);
  if (!mostrar) { box.innerHTML = ''; return; }
  const c = state.pacoteCredito;
  box.className = 'pacote-credito-box';
  box.innerHTML = `<b>💛 Você tem pacote mensal ativo!</b><br>${escHtml(c.pacoteNome)} — restam ${c.restantes} sessão(ões) de ${escHtml(state.servico.nome)} (válido até ${dataBR(c.validadeFim)}).`
    + (state.usarPacote
      ? '<br><b>✓ Usando seu pacote: nada a pagar neste agendamento.</b><br><button type="button" class="sec" id="nao-usar-pacote">Prefiro pagar avulso</button>'
      : '<br><button type="button" id="usar-pacote">Usar meu pacote (nada a pagar)</button>');
  const usar = $('usar-pacote');
  if (usar) usar.onclick = () => { state.usarPacote = true; cupomAplicado = null; if ($('cupom')) $('cupom').value = ''; pintarMsgCupom(); renderCreditoPacote(); renderPayment(); renderResumo(); };
  const naoUsar = $('nao-usar-pacote');
  if (naoUsar) naoUsar.onclick = () => { state.usarPacote = false; renderCreditoPacote(); renderPayment(); renderResumo(); };
}

// Inícios que cabem para a visita atual naquele dia: visita mão+pé
// precisa de todos os horários sobrepostos livres (e sem bater com
// outra sessão já escolhida do mesmo pacote).
function iniciosValidos(iso, livres) {
  const visita = visitaAtual();
  if (!visita) return livres;
  return livres.filter((h) => {
    const slots = slotsVisita(iso, h, visita.duracaoMin);
    if (!slots.length || !slots.every((x) => livres.includes(x))) return false;
    return state.pacoteSessoes.every((escolha, i) => {
      if (i === state.sessaoAtual || !escolha.data || !escolha.hora || escolha.data !== iso) return true;
      const outra = state.pacote.visitas[i];
      const slotsOutra = slotsVisita(iso, escolha.hora, outra.duracaoMin);
      return !slots.some((x) => slotsOutra.includes(x));
    });
  });
}
function espacamentoOk(iso) {
  if (state.modo !== 'pacote' || !state.pacote) return true;
  const minimo = state.pacote.espacamentoMinDias != null ? state.pacote.espacamentoMinDias : (/along|manut/.test(state.pacote.id) ? 10 : 7);
  const diff = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  const anterior = state.pacoteSessoes[state.sessaoAtual - 1];
  const proxima = state.pacoteSessoes[state.sessaoAtual + 1];
  if (anterior && anterior.data && diff(anterior.data, iso) < minimo) return false;
  if (proxima && proxima.data && diff(iso, proxima.data) < minimo) return false;
  return true;
}
async function renderCalendar() {
  const month = monthCursor.getFullYear() + '-' + String(monthCursor.getMonth() + 1).padStart(2, '0');
  const av = await api('availability&month=' + month);
  AV = av;
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  $('mes-titulo').textContent = meses[monthCursor.getMonth()] + ' de ' + monthCursor.getFullYear();
  const cal = $('cal'); cal.innerHTML = '';
  ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach((d) => { const s = document.createElement('div'); s.className = 'dow'; s.textContent = d; cal.appendChild(s); });
  const first = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), 1).getDay();
  for (let i = 0; i < first; i++) { const blank = document.createElement('div'); blank.className = 'cal-blank'; cal.appendChild(blank); }
  const daysInMonth = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = month + '-' + String(d).padStart(2, '0');
    const livres = (av.days && av.days[iso]) || [];
    const bloqueado = (av.blocked || []).includes(iso);
    // Fechado = sem atendimento naquele dia (semana padrão ou dia
    // especial fechado). Dia especial aberto (ex.: folga dela com o
    // dia inteiro) vem com horários livres e fica clicável normalmente.
    const fechado = (av.fechados || []).includes(iso);
    const btn = document.createElement('button');
    const inicios = iniciosValidos(iso, livres);
    const semEspaco = !espacamentoOk(iso);
    btn.className = 'dia' + (state.data === iso ? ' sel' : '') + (bloqueado ? ' bloqueado' : '') + ((inicios.length === 0 || semEspaco) ? ' esgotado' : '');
    btn.textContent = d;
    btn.disabled = inicios.length === 0 || semEspaco;
    btn.title = bloqueado ? 'Indisponível — a Mirian não atende neste dia' : fechado ? 'Fechado — a Mirian não atende neste dia' : semEspaco ? 'Muito perto da sessão anterior do pacote' : inicios.length === 0 ? 'Esgotado para esta sessão' : inicios.length + ' horário(s) livre(s)';
    btn.onclick = () => {
      state.data = iso; state.hora = '';
      if (state.modo === 'pacote' && state.pacote) {
        state.pacoteSessoes[state.sessaoAtual] = { data: iso, hora: '' };
        state.pacoteConfirmadas[state.sessaoAtual] = false;
        renderSessoesPacote();
      }
      saveProgress(); renderCalendar(); renderHoras(livres); renderPayment(); renderResumo(); agendarChecagemPacote();
      if (codigoCupomDigitado()) aplicarCupom();
    };
    cal.appendChild(btn);
  }
  if (state.data) renderHoras((av.days && av.days[state.data]) || []);
}

function renderHoras(livres) {
  const box = $('horas'); box.innerHTML = '';
  renderConfirmarVisita();
  if (!state.data) return;
  const bloqueado = AV && (AV.blocked || []).includes(state.data);
  const fechado = AV && (AV.fechados || []).includes(state.data);
  // Se o horário escolhido não existe mais (a Mirian mudou os horários
  // ou outra cliente reservou), limpa a escolha em vez de confirmar errado.
  const inicios = iniciosValidos(state.data, livres);
  if (state.hora && !inicios.includes(state.hora)) state.hora = '';
  const visita = visitaAtual();
  $('dia-info').textContent = bloqueado ? 'Dia indisponível — a Mirian não atende neste dia.' : fechado ? 'Dia fechado — a Mirian não atende neste dia. Escolha outro dia.'
    : inicios.length ? (visita ? 'Visita ' + (state.sessaoAtual + 1) + ' de ' + state.pacote.visitas.length + ' (' + visita.rotulo + ') — horários livres em ' + dataBR(state.data) + (visita.duracaoMin > 120 ? ' (visita mão + pé, cerca de 3h30 a 4h — só aparecem inícios onde ela cabe inteira):' : ':') : 'Horários livres em ' + dataBR(state.data) + ':')
    : visita && visita.duracaoMin > 120 ? 'Nenhum início livre onde a visita mão + pé (3h30 a 4h) caiba inteira nesse dia. Escolha outro dia.'
    : 'Dia esgotado — todos os horários já foram reservados.';
  inicios.forEach((h) => {
    const b = document.createElement('button');
    b.className = 'hora' + (state.hora === h ? ' sel' : '');
    b.textContent = visita && visita.duracaoMin > 120 ? h + ' às ' + horaDeMinutos(minutosHora(h) + visita.duracaoMin) : h;
    b.onclick = () => {
      state.hora = h;
      if (state.modo === 'pacote' && state.pacote) {
        // Não avança sozinho: ela confere e toca em "Confirmar visita
        // X de N" logo abaixo dos horários. Trocar o horário de uma
        // visita já confirmada pede a confirmação de novo.
        state.pacoteSessoes[state.sessaoAtual] = { data: state.data, hora: h };
        state.pacoteConfirmadas[state.sessaoAtual] = false;
        renderSessoesPacote();
      }
      saveProgress(); renderHoras(livres); renderPayment(); renderResumo();
    };
    box.appendChild(b);
  });
}

function renderPayment() {
  const box = $('pag-opcoes'); box.innerHTML = '';
  const detalhePacote = $('pag-detalhe');
  const blocoPacote = (linhas, nota) => '<div class="pay-detail">'
    + linhas.map(([rotulo, valor, forte]) => `<div class="pay-row${forte ? ' forte' : ''}"><span>${rotulo}</span><b>${valor}</b></div>`).join('')
    + (nota ? `<p class="pay-note">${nota}</p>` : '') + '</div>';
  if (state.usarPacote && state.pacoteCredito) {
    state.pagamento = 'pacote_credito';
    box.innerHTML = '<div class="pacote-credito-box"><b>💛 Pacote mensal — já pago.</b> Nada a pagar neste agendamento.</div>';
    detalhePacote.innerHTML = blocoPacote([['Você paga agora', 'Nada agora', true]], 'Sessão do seu pacote mensal: é só confirmar o horário.');
    return;
  }
  if (state.modo === 'pacote') {
    const def = state.pacote;
    if (!def) { detalhePacote.innerHTML = '<p class="pay-hint">Escolha o pacote mensal acima para ver o valor e pagar.</p>'; return; }
    // Pacote: SÓ Pix integral (valor final, sem 5% extra) ou cartão
    // de crédito. Sem sinal, sem pagar no dia, sem cupom.
    const opcoesPacote = [
      { id: 'pix_integral', label: `Pix integral: ${BRL(def.preco)} (valor final do pacote)` },
    ];
    if (CFG.pagamentoAutomatico) opcoesPacote.push({ id: 'cartao_integral', label: `Cartão de crédito: ${BRL(def.preco)} (à vista ou parcelado)` });
    if (!opcoesPacote.some((o) => o.id === state.pagamento)) state.pagamento = '';
    opcoesPacote.forEach((o) => {
      const b = document.createElement('button');
      b.className = 'pay' + (state.pagamento === o.id ? ' sel' : ''); b.textContent = o.label;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(state.pagamento === o.id));
      b.onclick = () => { state.pagamento = o.id; saveProgress(); renderPayment(); renderResumo(); };
      box.appendChild(b);
    });
    const linhas = [
      ['Valor das sessões avulsas', BRL(def.precoDe)],
      ['Economia do pacote', '- ' + BRL(def.economia)],
      ['Valor do pacote (todas as sessões)', BRL(def.preco)],
      ['Você paga agora', BRL(def.preco), true],
    ];
    detalhePacote.innerHTML = blocoPacote(linhas,
      state.pagamento === 'cartao_integral'
        ? '🔒 Pagamento seguro pelo InfinitePay — dados do cartão só lá, confirmação automática. Todas as sessões já ficam agendadas.'
        : pixQrAtivo() ? '🔒 Pix seguro dentro do site: QR Code e copia e cola aqui mesmo, confirmação automática. Todas as sessões já ficam agendadas.'
        : CFG.pagamentoAutomatico ? '🔒 Pagamento seguro pelo InfinitePay, confirmação automática. Todas as sessões já ficam agendadas.'
        : 'Pagamento adiantado do pacote inteiro. Todas as sessões já ficam agendadas.');
    return;
  }
  const pOriginal = state.servico ? state.servico.preco : null;
  const p = precoComCupom(pOriginal); // valor com cupom (ou o preço cheio, sem cupom)
  const opcoes = [
    { id: 'pix_sinal', label: p ? `Pix — sinal de 50%: ${BRL(money2(p * 0.5))} agora, resto no dia` : 'Pix — sinal de 50% para reservar (resto no dia)' },
    { id: 'pix_integral', label: cupomAplicado ? (p ? `Pix integral: ${BRL(p)} (valor final com cupom)` : 'Pix integral (valor final com cupom)') : p ? `Pix integral: ${BRL(p)} → ${BRL(money2(p * 0.95))} (5% de desconto)` : 'Pix integral com 5% de desconto' },
  ];
  // Cartão de crédito só aparece com o pagamento automático ligado:
  // é ele que cobra na página segura da InfinitePay (à vista ou
  // parcelado, valor cheio sem o desconto do Pix). Sem integração,
  // a opção nem aparece para a cliente não escolher o que não dá
  // para pagar. No modo festivo ela continua, porque é antecipado.
  if (CFG.pagamentoAutomatico) opcoes.push({ id: 'cartao_integral', label: p ? `Cartão de crédito: ${BRL(p)} (à vista ou parcelado)` : 'Cartão de crédito (à vista ou parcelado)' });
  if (!CFG.festiveMode) opcoes.push({ id: 'pagar_no_dia', label: 'Pagar no dia do procedimento (nada agora)' });
  opcoes.forEach((o) => {
    const b = document.createElement('button');
    b.className = 'pay' + (state.pagamento === o.id ? ' sel' : '') + (p ? '' : ' off'); b.textContent = o.label; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(state.pagamento === o.id));
    // As opções ficam sempre visíveis; sem procedimento escolhido, ficam
    // acinzentadas e sem valor, em vez de sumirem e a seção parecer vazia.
    b.disabled = !p;
    b.onclick = () => {
      state.pagamento = o.id; saveProgress(); renderPayment(); renderResumo();
      if (CFG.festiveMode && o.id.startsWith('pix')) $('modal-festivo').classList.remove('hidden');
    };
    box.appendChild(b);
  });
  const detalhe = $('pag-detalhe');
  if (!p) { detalhe.innerHTML = '<p class="pay-hint">Escolha o procedimento acima para ativar o pagamento e ver os valores.</p>'; return; }
  // Detalhe limpo e organizado: linhas alinhadas de valores e, quando
  // o pagamento é pelo checkout, uma única frase curta de segurança.
  // Nada de repetir o mesmo valor em três frases.
  const bloco = (linhas, nota) => '<div class="pay-detail">'
    + linhas.map(([rotulo, valor, forte]) => `<div class="pay-row${forte ? ' forte' : ''}"><span>${rotulo}</span><b>${valor}</b></div>`).join('')
    + (nota ? `<p class="pay-note">${nota}</p>` : '') + '</div>';
  const notaCheckout = '🔒 Pagamento seguro pelo InfinitePay, confirmação automática.';
  // Linhas do cupom, quando aplicado: valor original, desconto do
  // cupom e valor com cupom — a cliente vê exatamente quanto ganhou.
  const linhasCupom = cupomAplicado ? [
    ['Valor do procedimento', BRL(pOriginal)],
    ['Cupom ' + cupomAplicado.codigo + ' <small>(-' + cupomAplicado.descontoPercentual + '%)</small>', '- ' + BRL(money2(pOriginal - p))],
    ['Valor com cupom', BRL(p)],
  ] : [['Valor do procedimento', BRL(p)]];
  if (state.pagamento === 'cartao_integral') {
    // Sem campo de cartão aqui, nunca: a cliente digita os dados só na
    // página segura da InfinitePay, depois de confirmar.
    detalhe.innerHTML = bloco([
      ...linhasCupom,
      ['Você paga agora', BRL(p), true],
    ], '🔒 Pagamento seguro pelo InfinitePay — dados do cartão só lá, confirmação automática.');
    return;
  }
  if (state.pagamento === 'pix_integral' || state.pagamento === 'pix_sinal') {
    const valorAgora = state.pagamento === 'pix_sinal' ? money2(p * 0.5) : cupomAplicado ? p : money2(p * 0.95);
    const linhas = state.pagamento === 'pix_integral'
      ? cupomAplicado
        ? [...linhasCupom, ['Você paga agora <small>(valor final com cupom)</small>', BRL(valorAgora), true]]
        : [...linhasCupom, ['Desconto Pix integral <small>(5%)</small>', '- ' + BRL(money2(p - valorAgora))], ['Você paga agora', BRL(valorAgora), true]]
      : [...linhasCupom, ['Você paga agora <small>(sinal de 50%)</small>', BRL(valorAgora), true], ['Restante no dia', BRL(money2(p - valorAgora))]];
    // Pix dentro do site (Mercado Pago): QR Code aqui mesmo, sem sair
    // do site e sem preencher nada de novo. Sem Mercado Pago, mas com
    // InfinitePay: página segura dela. Nos dois casos a confirmação
    // chega sozinha — nada de chave Pix nem comprovante no WhatsApp.
    if (pixQrAtivo()) { detalhe.innerHTML = bloco(linhas, '🔒 Pix seguro dentro do site: QR Code e copia e cola aqui mesmo, confirmação automática.'); return; }
    if (CFG.pagamentoAutomatico) { detalhe.innerHTML = bloco(linhas, notaCheckout); return; }
    const quando = state.data ? state.data.split('-').reverse().join('/') + (state.hora ? ' às ' + state.hora : '') : '';
    const nomeCli = $('nome').value.trim();
    if (!CFG.pixKey) {
      const msgSemChave = 'Olá, Mirian!' + (nomeCli ? '\nSou ' + nomeCli + '.' : '')
        + '\nQuero agendar ' + state.servico.nome + (quando ? ' para o dia ' + quando : '') + ' e pagar via Pix.'
        + '\nQual é a sua chave Pix?';
      detalhe.innerHTML = bloco(linhas)
        + '<div class="aviso"><b>A chave Pix ainda não foi cadastrada.</b> Escolha “Pagar no dia do procedimento” ou fale com a Mirian no WhatsApp para combinar o pagamento.</div>'
        + '<a href="https://wa.me/' + CFG.whatsapp + '?text=' + encodeURIComponent(msgSemChave) + '" target="_blank" rel="noopener"><button type="button">Falar com a Mirian no WhatsApp</button></a>';
      return;
    }
    // Fluxo reserva (sem pagamento automático): chave Pix + comprovante
    // no WhatsApp, que aqui é realmente necessário.
    const pagTxtPix = pagTexto(state.pagamento, valorAgora, p, cupomAplicado ? cupomAplicado.codigo : '', cupomAplicado ? cupomAplicado.descontoPercentual : 0);
    const msgPix = msgConfirmacao('Olá, Mirian!', nomeCli, state.servico.nome, state.data ? state.data.split('-').reverse().join('/') : '', state.hora, pagTxtPix, $('whats').value.trim()) + '\nSegue o comprovante do Pix:';
    detalhe.innerHTML = bloco(linhas)
      + '<div class="pay-detail pix-manual">'
      + `<div class="pay-row"><span>Chave Pix</span><b class="pix-chave">${escHtml(CFG.pixKey)}</b></div>`
      + '<p><button type="button" class="sec" id="copiar-chave-pag">Copiar chave Pix</button></p>'
      + '<p class="pay-note"><b>Envie o comprovante no WhatsApp da Mirian para confirmar a sua reserva.</b></p>'
      + '<p><a href="https://wa.me/' + CFG.whatsapp + '?text=' + encodeURIComponent(msgPix) + '" target="_blank" rel="noopener"><button type="button">Enviar comprovante no WhatsApp</button></a></p></div>';
    const btnCopiar = $('copiar-chave-pag');
    if (btnCopiar) btnCopiar.onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(CFG.pixKey); btnCopiar.textContent = 'Chave copiada!'; };
    return;
  }
  detalhe.innerHTML = state.pagamento === 'pagar_no_dia'
    ? bloco([...linhasCupom, ['Você paga agora', 'Nada agora', true], ['Pagamento', 'No dia do procedimento']])
    : '';
}

function missingItems() {
  const faltam = [];
  if (state.modo === 'pacote') {
    if (!state.pacote) faltam.push('pacote mensal');
    else if (!sessoesCompletas()) {
      const total = state.pacote.visitas.length;
      const confirmadas = visitasConfirmadas();
      faltam.push('confirmar as visitas do pacote (' + confirmadas + ' de ' + total + ' confirmadas — escolha dia e horário e toque em Confirmar em cada visita)');
    }
  } else {
    if (!state.servico) faltam.push('procedimento');
    if (!state.data) faltam.push('dia');
    if (!state.hora) faltam.push('horário');
  }
  if (!$('nome').value.trim()) faltam.push('nome completo');
  if (!$('whats').value.trim()) faltam.push('WhatsApp');
  if (!$('nasc').value) faltam.push('data de nascimento');
  if (!state.pagamento) faltam.push('forma de pagamento');
  if (state.modo === 'avulso' && !state.usarPacote && cupomPendente()) faltam.push('cupom válido (toque em Aplicar ou apague o código)');
  if (!$('lgpd').checked) faltam.push('autorização de uso dos dados (LGPD)');
  return faltam;
}

function renderResumo() {
  const faltam = missingItems();
  const item = (ok, label, valor) => `<li class="${ok ? 'done' : 'missing'}">${ok ? '✓' : '○'} ${label}${valor ? ': <b>' + valor + '</b>' : ''}</li>`;
  let cabecalho = '';
  let itens = '';
  if (state.modo === 'pacote' && state.pacote) {
    const def = state.pacote;
    const listaSessoes = def.visitas.map((visita, i) => {
      const escolha = state.pacoteSessoes[i] || {};
      return `<br>Visita ${i + 1} de ${def.visitas.length} — ${escHtml(visita.rotulo)}: ${escolha.data && escolha.hora ? dataBR(escolha.data) + ' às ' + escolha.hora + (state.pacoteConfirmadas[i] ? ' ✓ confirmada' : ' (falta tocar em Confirmar)') : 'a escolher'}${visita.duracaoMin > 120 ? ' (mão + pé, 3h30 a 4h)' : ''}`;
    }).join('');
    cabecalho = `<b>${escHtml(def.nome)}</b> — ` + (def.economia > 0
      ? `<span class="pacote-preco-de">de <s>${BRL(def.precoDe)}</s></span> por <b class="pacote-preco-atual">${BRL(def.preco)}</b> (economia de ${BRL(def.economia)})`
      : `<b class="pacote-preco-atual">${BRL(def.preco)}</b>`)
      + listaSessoes
      + `<br>Pagamento: ${state.pagamento === 'pix_integral' ? 'Pix integral (valor final do pacote)' : state.pagamento === 'cartao_integral' ? 'Cartão de crédito (à vista ou parcelado)' : '—'}`
      + `<br>Validade de ${def.validadeDias} dias &middot; pacote pessoal e intransferível &middot; imprevisto? Fale com a Mirian para trocar o dia ou o horário.`;
    itens = item(true, 'Pacote mensal', def.nome)
      + item(sessoesCompletas(), 'Todas as visitas agendadas', sessoesCompletas() ? def.totalVisitas + ' visita(s), ' + def.totalVisitas + ' dia(s)' : '');
  } else if (state.servico) {
    const precoFinal = state.usarPacote ? 0 : precoComCupom(state.servico.preco);
    const cupomResumo = cupomAplicado && !state.usarPacote
      ? `<br>Cupom ${escHtml(cupomAplicado.codigo)} (-${cupomAplicado.descontoPercentual}%): de ${BRL(state.servico.preco)} por <b>${BRL(precoFinal)}</b>` : '';
    cabecalho = `<b>${state.servico.nome}</b> — ${state.usarPacote ? 'incluído no seu pacote mensal (nada a pagar)' : BRL(precoFinal)}${cupomResumo}<br>Dia: ${dataBR(state.data)} às ${state.hora || '—'}<br>Pagamento: ${state.usarPacote ? 'Pacote mensal — já pago' : state.pagamento === 'pix_sinal' ? 'Pix — sinal de 50%' : state.pagamento === 'pix_integral' ? (cupomAplicado ? 'Pix integral (valor final com cupom)' : 'Pix integral (5% de desconto)') : state.pagamento === 'cartao_integral' ? 'Cartão de crédito (à vista ou parcelado)' : state.pagamento === 'pagar_no_dia' ? 'Pagar no dia' : '—'}`;
    itens = item(true, 'Procedimento', state.servico.nome)
      + item(!!state.data, 'Dia', state.data ? dataBR(state.data) : '')
      + item(!!state.hora, 'Horário', state.hora);
  } else {
    cabecalho = 'Escolha o procedimento ou o pacote mensal, o dia e o horário.';
    itens = item(false, 'Procedimento ou pacote mensal');
  }
  $('resumo').innerHTML = cabecalho
    + `<ul class="check">${itens}${item(!!$('nome').value.trim(), 'Nome completo')}${item(!!$('whats').value.trim(), 'WhatsApp')}${item(!!$('nasc').value, 'Data de nascimento')}${state.modo === 'avulso' && !state.usarPacote && codigoCupomDigitado() ? item(!!cupomAplicado, 'Cupom de desconto', cupomAplicado ? cupomAplicado.codigo + ' (-' + cupomAplicado.descontoPercentual + '%)' : '') : ''}${item(!!state.pagamento || state.usarPacote, 'Pagamento', state.usarPacote ? 'Pacote mensal — já pago' : '')}${item($('lgpd').checked, 'Autorização de uso dos dados')}</ul>`
    + (faltam.length ? `<p class="check-falta">Ainda falta: ${faltam.join(', ')}.</p>` : `<p class="check-ok">Tudo pronto — toque em ${prePagoAutomatico() ? 'Confirmar e pagar' : 'Confirmar agendamento'}.</p>`);
  if (!confirmando) {
    $('confirmar').disabled = false;
    $('confirmar').textContent = prePagoAutomatico() ? 'Confirmar e pagar' : 'Confirmar agendamento';
  }
  $('baixar-lembrete').disabled = !(state.servico && state.data && state.hora) && !sessoesCompletas();
}

async function confirmar() {
  if (confirmando) return; // toque duplo não cria duas reservas
  hideError();
  const faltam = missingItems();
  if (faltam.length) return showError('Para confirmar, ainda falta: ' + faltam.join(', ') + '.');
  if (!$('lgpd').checked) return showError('Marque a autorização de uso dos seus dados para confirmar o agendamento.');
  confirmando = true;
  const btn = $('confirmar');
  btn.disabled = true;
  btn.textContent = pixQrAtivo() && state.pagamento.startsWith('pix')
    ? 'Gerando seu código Pix…'
    : prePagoAutomatico() ? 'Redirecionando para o pagamento seguro…' : 'Confirmando…';
  let r;
  try {
    r = await api('book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.modo === 'pacote'
      ? { servicoId: state.pacote.primeiraSessaoServicoId, data: state.pacoteSessoes[0].data, hora: state.pacoteSessoes[0].hora,
          nome: $('nome').value, whatsapp: $('whats').value, nascimento: $('nasc').value, pagamento: state.pagamento,
          comprarPacote: true, pacoteDefId: state.pacote.id,
          pacoteSessoes: state.pacote.visitas.map((visita, i) => ({ servicoIds: visita.servicoIds, data: state.pacoteSessoes[i].data, hora: state.pacoteSessoes[i].hora })) }
      : { servicoId: state.servico.id, data: state.data, hora: state.hora, nome: $('nome').value, whatsapp: $('whats').value, nascimento: $('nasc').value,
          pagamento: state.usarPacote ? 'pacote_credito' : state.pagamento, usarPacote: !!state.usarPacote,
          pacoteId: state.usarPacote && state.pacoteCredito ? state.pacoteCredito.pacoteId : '',
          cupomCodigo: !state.usarPacote && cupomAplicado ? cupomAplicado.codigo : '' }) });
  } catch (e) {
    confirmando = false; renderResumo();
    return showError('Não foi possível confirmar agora. Confira sua internet e tente de novo.');
  }
  if (!r.ok) {
    confirmando = false; renderResumo();
    // Horário pode ter acabado de ser reservado por outra cliente: recarrega a disponibilidade.
    await renderCalendar();
    return showError(r.error || 'Não foi possível confirmar. Tente outro horário.');
  }
  // Pix dentro do site (Mercado Pago): QR Code + copia e cola aqui
  // mesmo, timer contando e confirmação automática — sem sair do site.
  if (r.pixQr && r.pixQr.qrCode) {
    confirmando = false; renderResumo();
    localStorage.removeItem(PROGRESS_KEY);
    mostrarPixQr({
      bookingId: r.bookingId, nome: $('nome').value.trim(), servico: r.servico, data: state.data, hora: state.hora,
      pagamento: r.pagamento, preco: r.preco, valorOriginal: r.valorOriginal, descontoCupom: r.descontoCupom, cupomCodigo: r.cupomCodigo, cupomPercentual: r.cupomPercentual, valorAgora: r.valorAgora, whatsappCliente: $('whats').value.trim(),
    }, r.pixQr);
    return;
  }
  // Pré-pago com link criado: DIRETO para o checkout seguro da
  // InfinitePay, sem espera e sem tela intermediária. Os dados da
  // reserva ficam guardados só para a tela de retorno mostrar o resumo
  // enquanto o servidor confirma o pagamento (webhook/payment_check).
  if (r.paymentUrl && /^https:\/\//.test(r.paymentUrl)) {
    try {
      sessionStorage.setItem('mirian-pagamento-pendente', JSON.stringify({
        bookingId: r.bookingId, nome: $('nome').value.trim(), servico: r.servico, data: state.data, hora: state.hora,
        pagamento: r.pagamento, preco: r.preco, valorOriginal: r.valorOriginal, descontoCupom: r.descontoCupom, cupomCodigo: r.cupomCodigo, cupomPercentual: r.cupomPercentual, valorAgora: r.valorAgora, whatsappCliente: $('whats').value.trim(), paymentUrl: r.paymentUrl,
      }));
    } catch (e) {}
    localStorage.removeItem(PROGRESS_KEY);
    location.href = r.paymentUrl;
    return;
  }
  confirmando = false; renderResumo();
  window.__pixKey = r.pixKey;
  window.__booking = r;
  localStorage.removeItem(PROGRESS_KEY);
  $('fim').classList.remove('hidden');
  const sessoesFim = r.pacoteSessoes && r.pacoteSessoes.length > 1
    ? '<br><b>Sessões do seu pacote (todas agendadas):</b>' + r.pacoteSessoes.map((x, i) => `<br>${i + 1}. ${escHtml(x.rotulo)} — ${dataBR(x.data)} às ${x.hora}`).join('')
      + '<br>Validade de 40 dias · pacote pessoal e intransferível. Imprevisto? Fale com a Mirian no WhatsApp para trocar o dia ou o horário de uma sessão.'
    : '';
  $('fim-texto').innerHTML = `<b>${r.pacoteNome ? escHtml(r.pacoteNome) : r.servico}</b> — ${dataBR(state.data || (r.pacoteSessoes && r.pacoteSessoes[0] ? r.pacoteSessoes[0].data : ''))} às ${state.hora || (r.pacoteSessoes && r.pacoteSessoes[0] ? r.pacoteSessoes[0].hora : '')}<br>Valor: ${r.pagamento === 'pacote_credito' ? 'incluído no pacote mensal (nada a pagar)' : BRL(r.preco)}${r.cupomCodigo ? ' (cupom ' + escHtml(r.cupomCodigo) + ' -' + r.cupomPercentual + '%, de ' + BRL(r.valorOriginal) + ')' : ''} &bull; Pagamento: ${r.pagamento === 'pacote_credito' ? 'Pacote mensal — já pago' : r.pagamento === 'pix_sinal' ? 'Sinal 50% Pix ' + BRL(r.valorAgora) : r.pagamento === 'pix_integral' ? 'Pix integral ' + BRL(r.valorAgora) : r.pagamento === 'cartao_integral' ? 'Cartão de crédito ' + BRL(r.valorAgora) : 'Pagar no dia'}${sessoesFim}`;
  const nomeCli = $('nome').value.trim();
  const dataBR = state.data.split('-').reverse().join('/');
  const pagTxt = pagTexto(r.pagamento, r.valorAgora, r.preco, r.cupomCodigo, r.cupomPercentual);
  const msg = encodeURIComponent(msgConfirmacao('Olá, Mirian!', nomeCli, r.servico, dataBR, state.hora, pagTxt, $('whats').value.trim()));
  $('btn-whats').href = 'https://wa.me/' + r.whatsapp + '?text=' + msg;
  // Botão "Mandar Oi": só no fluxo manual (chave Pix + comprovante),
  // onde a mensagem é realmente necessária para confirmar a reserva.
  const msgOi = encodeURIComponent(msgConfirmacao('Oi, Mirian!', nomeCli, r.servico, dataBR, state.hora, pagTxt, $('whats').value.trim()));
  $('btn-whats-oi').href = 'https://wa.me/' + r.whatsapp + '?text=' + msgOi;
  // Contato opcional (pagar no dia / cartão sem link): a confirmação é
  // do sistema; o botão é só para quem quiser falar com a Mirian.
  $('btn-whats-opcional').href = 'https://wa.me/' + r.whatsapp + '?text=' + encodeURIComponent('Olá, Mirian! Sou ' + nomeCli + ', acabei de agendar ' + r.servico + ' para ' + dataBR + ' às ' + state.hora + '.');
  // Sem paymentUrl aqui = link não foi criado (ou pagamento automático
  // desligado): cai no fluxo seguro de reserva abaixo — chave Pix para
  // Pix, orientação no WhatsApp para cartão. A reserva nunca se perde.
  $('fim-titulo').textContent = 'Agendamento confirmado!';
  $('pag-status').innerHTML = '';
  configurarFim(r.pagamento === 'pacote_credito' ? 'pagar_no_dia' : r.pagamento && r.pagamento.startsWith('pix') ? 'manual' : r.pagamento === 'pagar_no_dia' ? 'pagar_no_dia' : 'automatico');
  if (r.pagamento === 'cartao_integral' && !r.paymentUrl) {
    // Link de pagamento falhou na hora: o horário está reservado, mas o
    // cartão não foi cobrado. A cliente combina com a Mirian no WhatsApp
    // (nunca digita cartão aqui).
    $('pag-status').innerHTML = '<p>Seu horário está reservado, mas não conseguimos abrir a página de pagamento agora. <b>Chame a Mirian no WhatsApp</b> para combinar o pagamento no cartão. 💛</p>';
  }
  if (r.pagamento && r.pagamento.startsWith('pix')) {
    $('pix-texto').innerHTML = `Valor a pagar agora: <b>${BRL(r.valorAgora)}</b><br>Chave Pix: <b>${r.pixKey || 'a confirmar com a Mirian'}</b>`;
    const msgPix = encodeURIComponent(msgConfirmacao('Oi, Mirian!', nomeCli, r.servico, dataBR, state.hora, pagTxt, $('whats').value.trim()) + '\nSegue o comprovante do Pix:');
    $('btn-whats-pix').href = 'https://wa.me/' + r.whatsapp + '?text=' + msgPix;
    $('modal-pix').classList.remove('hidden');
  }
  // (Sem texto de confirmação manual: o evento é criado automaticamente.)
  window.scrollTo({ top: $('fim').offsetTop - 20, behavior: 'smooth' });
}

function baixarConfirmacao() {
  // Comprovante de agendamento que a cliente baixa e guarda (também serve
  // para mostrar na chegada). Não é comprovante de pagamento — o do Pix
  // ela envia no WhatsApp, como sempre.
  const r = window.__booking; if (!r) return;
  const pag = r.pagamento === 'pix_sinal' ? 'Sinal 50% Pix — ' + BRL(r.valorAgora) + ' pago agora, resto no dia'
    : r.pagamento === 'pix_integral' ? 'Pix integral — ' + BRL(r.valorAgora) + (r.cupomCodigo ? ' (valor final com cupom)' : ' (5% de desconto no Pix)')
    : r.pagamento === 'cartao_integral' ? 'Cartão de crédito — ' + BRL(r.valorAgora) + (r.cupomCodigo ? '' : ' (valor cheio, sem desconto)') : 'Pagar no dia do procedimento';
  const texto = ['CONFIRMAÇÃO DE AGENDAMENTO — MIRIAN RAMOS NAIL DESIGN', '',
    'Cliente: ' + $('nome').value.trim(), 'WhatsApp: ' + $('whats').value.trim(),
    'Procedimento: ' + r.servico, 'Data: ' + state.data.split('-').reverse().join('/') + ' às ' + state.hora,
    ...(r.cupomCodigo ? ['Valor do procedimento: ' + BRL(r.valorOriginal), 'Cupom ' + r.cupomCodigo + ' (-' + r.cupomPercentual + '%): - ' + BRL(r.descontoCupom), 'Valor com cupom: ' + BRL(r.preco)] : ['Valor do procedimento: ' + BRL(r.preco)]),
    'Pagamento: ' + pag,
    'Endereço: ' + CFG.address, 'WhatsApp do studio: ' + CFG.whatsappDisplay,
    '', 'Apresente esta confirmação no dia do atendimento.'].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
  a.download = 'confirmacao-agendamento-mirian-ramos.txt'; a.click();
}

function baixarLembrete() {
  if (!state.servico || !state.data || !state.hora) return;
  const [y, m, d] = state.data.split('-').map(Number);
  const [hh, mm] = state.hora.split(':').map(Number);
  const fmt = (dt) => dt.getFullYear() + String(dt.getMonth() + 1).padStart(2, '0') + String(dt.getDate()).padStart(2, '0') + 'T' + String(dt.getHours()).padStart(2, '0') + String(dt.getMinutes()).padStart(2, '0') + '00';
  const start = new Date(y, m - 1, d, hh, mm), end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mirian Ramos//Agendamento//PT-BR', 'BEGIN:VEVENT',
    'UID:' + Date.now() + '@mirianramos', 'DTSTAMP:' + fmt(new Date()), 'DTSTART:' + fmt(start), 'DTEND:' + fmt(end),
    'SUMMARY:' + state.servico.nome + ' — Mirian Ramos', 'LOCATION:' + CFG.address.replace(/,/g, '\\,'),
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete 1 dia antes', 'END:VALARM',
    'BEGIN:VALARM', 'TRIGGER:-PT3H', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete 3 horas antes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'lembrete-mirian-ramos.ics'; a.click();
}
init();
