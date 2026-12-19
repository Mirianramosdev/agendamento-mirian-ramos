// public/admin.js — área privada da Mirian.
// O token fica em sessionStorage (não em localStorage): ao sair da aba,
// a sessão expira e ela precisa da senha de novo.
const $ = (id) => document.getElementById(id);
const BRL = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const TOKEN_KEY = 'mirian-admin-token';
// Dias e horários de atendimento editáveis pela Mirian (aba "Dias e
// horários"): a semana padrão + dias especiais vêm do servidor
// (get-schedule). Até carregar, vale o padrão de sempre: seg a sex
// 18:30 e 20:00, sábado 14:00, 16:00, 18:00 e 20:00, domingo fechado.
const AGENDA_PADRAO = {
  0: { aberto: false, horarios: [] },
  1: { aberto: true, horarios: ['18:30', '20:00'] }, 2: { aberto: true, horarios: ['18:30', '20:00'] },
  3: { aberto: true, horarios: ['18:30', '20:00'] }, 4: { aberto: true, horarios: ['18:30', '20:00'] },
  5: { aberto: true, horarios: ['18:30', '20:00'] }, 6: { aberto: true, horarios: ['14:00', '16:00', '18:00', '20:00'] },
};
let AGENDA_SEMANA = JSON.parse(JSON.stringify(AGENDA_PADRAO));
let AGENDA_EXCECOES = {};
let AGENDA_CARREGADA = false;
let EXC_HORARIOS = []; // horários do dia especial sendo montado na tela
const DIAS_SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0]; // segunda ... domingo
// Horários de atendimento de uma data (semana padrão ou dia especial).
function horariosAdmin(iso) {
  const exc = AGENDA_EXCECOES[iso];
  if (exc) return exc.fechado ? [] : [...exc.horarios];
  const [y, m, d] = iso.split('-').map(Number);
  const dia = AGENDA_SEMANA[new Date(y, m - 1, d).getDay()];
  return dia && dia.aberto ? [...dia.horarios] : [];
}
let TOKEN = sessionStorage.getItem(TOKEN_KEY) || '';
// Edição de procedimento: quando a Mirian toca em "Editar", guarda aqui o
// serviço inteiro; null = o formulário está criando um procedimento novo.
let editandoServico = null;
function limparEdicaoServico() {
  editandoServico = null;
  $('svc-nome').value = ''; $('svc-preco').value = ''; $('svc-manut').checked = false;
  $('add-servico').textContent = 'Adicionar procedimento';
  $('cancelar-edicao').classList.add('hidden');
}
// Calendário de "Dias bloqueados": mês que está sendo exibido, dias
// selecionados pela Mirian (um conjunto — ela pode marcar vários dias de
// uma vez) e a lista de dias bloqueados devolvida pelo servidor.
// A seleção fica guardada mesmo ao trocar de mês, para ela marcar dias
// de meses diferentes antes de bloquear tudo junto.
let bloqCursor = new Date();
let bloqSelecionados = new Set();
let bloqLista = [];
const bloqIso = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const bloqHoje = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// Desenha o calendário do mês: dia bloqueado fica vermelho com um ✕ por
// cima da data; os dias tocados ficam selecionados (verde-oliva). Tocar
// num dia que já está selecionado tira ele da seleção. Um dia bloqueado
// selecionado mostra os dois: o ✕ vermelho e o destaque de selecionado.
function renderBloqCal() {
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  $('bloq-mes').textContent = meses[bloqCursor.getMonth()] + ' de ' + bloqCursor.getFullYear();
  const cal = $('bloq-cal'); cal.innerHTML = '';
  ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach((d) => { const s = document.createElement('div'); s.className = 'dow'; s.textContent = d; cal.appendChild(s); });
  const first = new Date(bloqCursor.getFullYear(), bloqCursor.getMonth(), 1).getDay();
  for (let i = 0; i < first; i++) { const blank = document.createElement('div'); blank.className = 'cal-blank'; cal.appendChild(blank); }
  const daysInMonth = new Date(bloqCursor.getFullYear(), bloqCursor.getMonth() + 1, 0).getDate();
  const hoje = bloqHoje();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = bloqIso(bloqCursor.getFullYear(), bloqCursor.getMonth(), d);
    const bloqueado = bloqLista.includes(iso);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dia' + (bloqSelecionados.has(iso) ? ' sel' : '') + (bloqueado ? ' bloqueado' : '');
    btn.textContent = d;
    btn.disabled = iso < hoje; // dia passado não pode ser bloqueado
    btn.title = bloqueado ? 'Dia bloqueado — toque para selecionar e desbloquear' : 'Toque para selecionar este dia';
    btn.onclick = () => {
      if (bloqSelecionados.has(iso)) bloqSelecionados.delete(iso);
      else bloqSelecionados.add(iso);
      $('bloq-msg').textContent = ''; renderBloqCal(); atualizarBloqBotoes();
    };
    cal.appendChild(btn);
  }
  atualizarBloqBotoes();
}
// Mostra quantos dias estão selecionados e quais, e só os botões que
// fazem sentido: vermelho "Bloquear" quando há dia livre selecionado,
// verde "Desbloquear" quando há dia bloqueado selecionado. Se a seleção
// é mista (alguns livres, alguns bloqueados), os dois aparecem e cada um
// age só sobre os dias que lhe cabem. Sem dia selecionado, nenhum aparece.
function atualizarBloqBotoes() {
  const sel = $('bloq-selecionado');
  const bloq = $('bloquear-dia'), desb = $('desbloquear-dia');
  if (!bloqSelecionados.size) {
    sel.textContent = 'Toque nos dias do calendário para selecionar.';
    bloq.classList.add('hidden'); desb.classList.add('hidden');
    return;
  }
  const datas = [...bloqSelecionados].sort().map((iso) => iso.split('-').reverse().join('/'));
  const nLivres = [...bloqSelecionados].filter((iso) => !bloqLista.includes(iso)).length;
  const nBloq = bloqSelecionados.size - nLivres;
  const n = bloqSelecionados.size;
  sel.textContent = (n === 1 ? '1 dia selecionado: ' : n + ' dias selecionados: ') + datas.join(', ')
    + (nBloq ? ' — ' + nBloq + (nBloq === 1 ? ' já está bloqueado (✕).' : ' já estão bloqueados (✕).') : '.');
  bloq.classList.toggle('hidden', nLivres === 0);
  desb.classList.toggle('hidden', nBloq === 0);
}

// ---------- Aba "Dias e horários" ----------
// A Mirian edita a semana normal (Atende/Não atende + horários de cada
// dia) e os dias especiais (ex.: a folga da semana, que muda toda
// semana, com o dia inteiro aberto só naquela data). Quem valida de
// verdade é o servidor; aqui é só a tela, simples e nas cores dela.
async function loadHorarios() {
  const r = await admin('get-schedule', {});
  if (!r.ok) return;
  AGENDA_SEMANA = r.schedule;
  AGENDA_EXCECOES = r.scheduleExceptions || {};
  if (Array.isArray(r.blocked)) bloqLista = r.blocked;
  AGENDA_CARREGADA = true;
  renderHorariosSemana();
  renderExcecoes();
  renderExcChips();
  if ($('ag-cal')) renderAgendaCal();
}
function chipsHorarios(horarios, aoRemover) {
  const box = document.createElement('div');
  box.className = 'hora-chips';
  if (!horarios.length) {
    const vazio = document.createElement('span');
    vazio.className = 'hora-vazio';
    vazio.textContent = 'Nenhum horário ainda.';
    box.appendChild(vazio);
    return box;
  }
  horarios.forEach((h) => {
    const chip = document.createElement('span');
    chip.className = 'hora-chip';
    chip.appendChild(document.createTextNode(h));
    const x = document.createElement('button');
    x.type = 'button'; x.textContent = '✕'; x.title = 'Tirar o horário ' + h;
    x.setAttribute('aria-label', 'Tirar o horário ' + h);
    x.onclick = () => aoRemover(h);
    chip.appendChild(x);
    box.appendChild(chip);
  });
  return box;
}
function renderHorariosSemana() {
  const box = $('horarios-semana');
  if (!box) return;
  box.innerHTML = '';
  ORDEM_SEMANA.forEach((d) => {
    const dia = AGENDA_SEMANA[d];
    const card = document.createElement('div');
    card.className = 'dia-semana-card' + (dia.aberto ? '' : ' fechado');
    const head = document.createElement('div');
    head.className = 'dia-semana-head';
    const nome = document.createElement('span');
    nome.className = 'dia-semana-nome';
    nome.textContent = DIAS_SEMANA[d];
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', 'Atende ' + DIAS_SEMANA[d] + '?');
    const opSim = document.createElement('option'); opSim.value = 'sim'; opSim.textContent = 'Atende';
    const opNao = document.createElement('option'); opNao.value = 'nao'; opNao.textContent = 'Não atende';
    sel.append(opSim, opNao);
    sel.value = dia.aberto ? 'sim' : 'nao';
    sel.onchange = () => { dia.aberto = sel.value === 'sim'; $('horarios-msg').textContent = ''; renderHorariosSemana(); };
    head.append(nome, sel);
    card.appendChild(head);
    card.appendChild(chipsHorarios(dia.horarios, (h) => {
      dia.horarios = dia.horarios.filter((x) => x !== h);
      $('horarios-msg').textContent = '';
      renderHorariosSemana();
    }));
    const add = document.createElement('div');
    add.className = 'hora-add';
    const input = document.createElement('input');
    input.type = 'time';
    input.setAttribute('aria-label', 'Novo horário de ' + DIAS_SEMANA[d]);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'sec'; btn.textContent = 'Adicionar';
    btn.onclick = () => {
      const h = input.value;
      if (!h) return ($('horarios-msg').textContent = 'Escolha a hora primeiro, depois toque em Adicionar.');
      if (dia.horarios.includes(h)) return ($('horarios-msg').textContent = 'Esse horário já está em ' + DIAS_SEMANA[d] + '.');
      dia.horarios = [...dia.horarios, h].sort();
      dia.aberto = true; // adicionou horário = atende nesse dia
      $('horarios-msg').textContent = '';
      renderHorariosSemana();
    };
    add.append(input, btn);
    card.appendChild(add);
    box.appendChild(card);
  });
  atualizarResumoHorarios();
}
const fmtHoraTextoAdmin = (h) => { const [hh, mm] = String(h).split(':'); return Number(hh) + 'h' + (mm === '00' ? '' : mm); };
function atualizarResumoHorarios() {
  const el = $('horarios-resumo');
  if (!el) return;
  const partes = ORDEM_SEMANA.filter((d) => AGENDA_SEMANA[d].aberto && AGENDA_SEMANA[d].horarios.length)
    .map((d) => DIAS_SEMANA[d].replace('-feira', '') + ': ' + AGENDA_SEMANA[d].horarios.map(fmtHoraTextoAdmin).join(', '));
  el.textContent = partes.length ? 'Como está agora: ' + partes.join(' · ') + '.' : 'Como está agora: nenhum dia aberto.';
}
function renderExcChips() {
  const box = $('exc-chips');
  if (!box) return;
  box.innerHTML = '';
  box.appendChild(chipsHorarios(EXC_HORARIOS, (h) => {
    EXC_HORARIOS = EXC_HORARIOS.filter((x) => x !== h);
    renderExcChips();
  }));
  // O editor de horários some quando ela escolhe fechar o dia.
  const fechar = $('exc-tipo') && $('exc-tipo').value === 'fechar';
  $('exc-horarios-box').classList.toggle('hidden', !!fechar);
}
function renderExcecoes() {
  const box = $('lista-excecoes');
  if (!box) return;
  box.innerHTML = '';
  const datas = Object.keys(AGENDA_EXCECOES).sort();
  if (!datas.length) { box.innerHTML = '<p class="step-sub">Nenhum dia especial salvo ainda.</p>'; return; }
  datas.forEach((iso) => {
    const exc = AGENDA_EXCECOES[iso];
    const [y, m, d] = iso.split('-').map(Number);
    const card = document.createElement('div');
    card.className = 'excecao-card';
    const info = document.createElement('span');
    info.className = 'exc-info';
    info.textContent = fmtDataBR(iso) + ' (' + DIAS_SEMANA[new Date(y, m - 1, d).getDay()] + ') ';
    const horas = document.createElement('span');
    horas.className = 'exc-horas';
    horas.textContent = exc.fechado ? '— fechado neste dia' : '— ' + exc.horarios.join(', ');
    info.appendChild(horas);
    if (bloqLista.includes(iso) && !exc.fechado) {
      const aviso = document.createElement('span');
      aviso.className = 'badge verm';
      aviso.textContent = 'Também bloqueado — o bloqueio ganha';
      info.appendChild(document.createTextNode(' '));
      info.appendChild(aviso);
    }
    const apagar = document.createElement('button');
    apagar.type = 'button'; apagar.className = 'sec'; apagar.textContent = 'Apagar';
    apagar.onclick = async () => {
      if (!confirm('Apagar o dia especial de ' + fmtDataBR(iso) + '? Esse dia volta para a semana normal.')) return;
      const r = await admin('delete-schedule-exception', { data: iso });
      if (!r.ok) return ($('exc-msg').textContent = r.error || 'Não foi possível apagar.');
      AGENDA_EXCECOES = r.scheduleExceptions || {};
      $('exc-msg').textContent = 'Dia especial de ' + fmtDataBR(iso) + ' apagado. Esse dia voltou para a semana normal.';
      renderExcecoes();
    };
    card.append(info, apagar);
    box.appendChild(card);
  });
}
function wireHorarios() {
  $('salvar-horarios').onclick = async () => {
    const btn = $('salvar-horarios');
    btn.disabled = true;
    try {
      const r = await admin('set-schedule', { schedule: AGENDA_SEMANA });
      if (!r.ok) return ($('horarios-msg').textContent = r.error || 'Não foi possível salvar.');
      AGENDA_SEMANA = r.schedule;
      renderHorariosSemana();
      $('horarios-msg').textContent = 'Pronto! Dias e horários salvos. O site das clientes já mostra: ' + r.horariosTexto + '.';
    } finally { btn.disabled = false; }
  };
  $('exc-tipo').onchange = renderExcChips;
  $('exc-add-hora').onclick = () => {
    const h = $('exc-nova-hora').value;
    if (!h) return ($('exc-msg').textContent = 'Escolha a hora primeiro, depois toque em Adicionar horário.');
    if (EXC_HORARIOS.includes(h)) return ($('exc-msg').textContent = 'Esse horário já está na lista desse dia.');
    EXC_HORARIOS = [...EXC_HORARIOS, h].sort();
    $('exc-msg').textContent = '';
    renderExcChips();
  };
  $('salvar-excecao').onclick = async () => {
    const data = $('exc-data').value;
    const fechar = $('exc-tipo').value === 'fechar';
    if (!data) return ($('exc-msg').textContent = 'Escolha o dia do horário especial.');
    if (!fechar && !EXC_HORARIOS.length) return ($('exc-msg').textContent = 'Adicione pelo menos um horário para esse dia, ou escolha "Fechar (não atender nesse dia)".');
    const btn = $('salvar-excecao');
    btn.disabled = true;
    try {
      const r = await admin('set-schedule-exception', { data, fechado: fechar, horarios: EXC_HORARIOS });
      if (!r.ok) return ($('exc-msg').textContent = r.error || 'Não foi possível salvar.');
      AGENDA_EXCECOES = r.scheduleExceptions || {};
      renderExcecoes();
      $('exc-msg').textContent = (fechar
        ? 'Pronto! Dia ' + fmtDataBR(data) + ' fechado: nenhuma cliente consegue agendar nele.'
        : 'Pronto! Dia ' + fmtDataBR(data) + ' aberto com os horários ' + EXC_HORARIOS.join(', ') + '. As clientes já podem agendar nesse dia.')
        + (r.aviso ? ' ' + r.aviso : '');
      EXC_HORARIOS = [];
      $('exc-nova-hora').value = '';
      renderExcChips();
    } finally { btn.disabled = false; }
  };
}

// ---------- Aba "Cupons" ----------
// A Mirian cadastra o cupom que divulga (ex.: NATAL10 no Instagram) e
// a cliente digita o código no agendamento: o desconto entra sozinho.
// Aqui ela cria, edita, desativa e apaga cupons e vê quantas vezes
// cada um já foi usado. Quem valida de verdade é o servidor.
let editandoCupom = null;

let SERVICOS_CUPOM = [];
const nomeServicoCupom = (id) => { const sv = SERVICOS_CUPOM.find((x) => x.id === id); return sv ? sv.nome : id; };
function resumoCupom(c) {
  if (c.modo === 'procedimento') return c.descontoPercentual + '% só em ' + nomeServicoCupom(c.procedimentoId);
  if (c.modo === 'por_procedimento') {
    const partes = Object.entries(c.percentuaisPorProcedimento || {}).map(([id, v]) => nomeServicoCupom(id) + ' ' + v + '%');
    return '% por procedimento: ' + partes.join(' · ');
  }
  return c.descontoPercentual + '% em todos os procedimentos';
}
function montarCamposCupom(valores) {
  const sel = $('cupom-procedimento');
  if (sel) {
    const atual = sel.value;
    sel.innerHTML = '';
    SERVICOS_CUPOM.filter((sv) => sv.ativo).forEach((sv) => {
      const o = document.createElement('option'); o.value = sv.id; o.textContent = sv.nome + ' — ' + BRL(sv.preco); sel.appendChild(o);
    });
    if (atual) sel.value = atual;
  }
  const box = $('cupom-percentuais');
  if (box) {
    box.innerHTML = '';
    SERVICOS_CUPOM.filter((sv) => sv.ativo).forEach((sv) => {
      const linha = document.createElement('div'); linha.className = 'cupom-pct-linha';
      const rotulo = document.createElement('label');
      rotulo.textContent = sv.nome + ' (' + BRL(sv.preco) + ') — desconto %';
      rotulo.htmlFor = 'cupom-pct-' + sv.id;
      const input = document.createElement('input');
      input.id = 'cupom-pct-' + sv.id; input.type = 'number'; input.min = '0'; input.max = '90'; input.step = '0.01';
      input.placeholder = '0 = não vale';
      input.dataset.servicoId = sv.id;
      if (valores && valores[sv.id]) input.value = valores[sv.id];
      linha.append(rotulo, input); box.appendChild(linha);
    });
  }
}
function atualizarModoCupom() {
  const modo = $('cupom-modo') ? $('cupom-modo').value : 'todos';
  if ($('cupom-campo-percentual')) $('cupom-campo-percentual').classList.toggle('hidden', modo === 'por_procedimento');
  if ($('cupom-campo-procedimento')) $('cupom-campo-procedimento').classList.toggle('hidden', modo !== 'procedimento');
  if ($('cupom-campo-por-procedimento')) $('cupom-campo-por-procedimento').classList.toggle('hidden', modo !== 'por_procedimento');
}
function limparFormCupom() {
  editandoCupom = null;
  $('cupom-codigo').value = ''; $('cupom-percentual').value = '';
  if ($('cupom-modo')) $('cupom-modo').value = 'todos';
  montarCamposCupom({}); atualizarModoCupom();
  $('cupom-inicio').value = ''; $('cupom-fim').value = '';
  $('cupom-limite').value = ''; $('cupom-descricao').value = '';
  $('cupom-ativo').value = 'true';
  $('cupom-form-titulo').textContent = 'Novo cupom';
  $('salvar-cupom').textContent = 'Salvar cupom';
  $('cancelar-cupom').classList.add('hidden');
}
async function loadCupons() {
  const rs = await admin('services', {});
  if (rs.ok) { SERVICOS_CUPOM = rs.services || []; montarCamposCupom(editandoCupom ? editandoCupom.percentuaisPorProcedimento : {}); atualizarModoCupom(); }
  const r = await admin('coupons', {});
  if (!r.ok) return;
  renderCupons(r.coupons || []);
}
function renderCupons(cupons) {
  const box = $('lista-cupons');
  if (!box) return;
  box.innerHTML = '';
  if (!cupons.length) { box.innerHTML = '<p class="step-sub">Nenhum cupom cadastrado ainda. Crie o primeiro aqui em cima, por exemplo NATAL10 com 10% para os dias 24 e 25 de dezembro.</p>'; return; }
  cupons.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'cupom-card' + (c.ativo ? '' : ' inativo');
    const info = document.createElement('div');
    info.className = 'cupom-info';
    const titulo = document.createElement('span');
    titulo.className = 'cupom-codigo';
    titulo.textContent = c.codigo + ' — ' + resumoCupom(c);
    info.appendChild(titulo);
    const selos = document.createElement('span');
    selos.className = 'svc-card-badges';
    const seloAtivo = document.createElement('span');
    seloAtivo.className = 'badge ' + (c.ativo ? 'verde' : 'verm');
    seloAtivo.textContent = c.ativo ? 'Ativo' : 'Desativado';
    selos.appendChild(seloAtivo);
    info.appendChild(selos);
    const periodo = c.validadeInicio || c.validadeFim
      ? 'Agendamentos de ' + (c.validadeInicio ? fmtDataBR(c.validadeInicio) : 'qualquer dia') + ' até ' + (c.validadeFim ? fmtDataBR(c.validadeFim) : 'sem data final')
      : 'Vale em qualquer dia';
    const usosTxt = 'Usado ' + c.usos + (c.limiteUsos ? ' de ' + c.limiteUsos + ' vez(es)' : ' vez(es) — sem limite');
    const detalhe = document.createElement('span');
    detalhe.className = 'cupom-detalhe';
    detalhe.textContent = periodo + ' · ' + usosTxt + (c.descricao ? ' · ' + c.descricao : '');
    info.appendChild(detalhe);
    const acoes = document.createElement('div');
    acoes.className = 'svc-card-actions';
    const editar = document.createElement('button'); editar.type = 'button'; editar.className = 'sec'; editar.textContent = 'Editar';
    editar.onclick = () => {
      editandoCupom = c;
      $('cupom-codigo').value = c.codigo;
      $('cupom-percentual').value = c.descontoPercentual || '';
      if ($('cupom-modo')) $('cupom-modo').value = c.modo || 'todos';
      montarCamposCupom(c.percentuaisPorProcedimento || {});
      if ($('cupom-procedimento') && c.procedimentoId) $('cupom-procedimento').value = c.procedimentoId;
      atualizarModoCupom();
      $('cupom-inicio').value = c.validadeInicio || '';
      $('cupom-fim').value = c.validadeFim || '';
      $('cupom-limite').value = c.limiteUsos || '';
      $('cupom-descricao').value = c.descricao || '';
      $('cupom-ativo').value = String(!!c.ativo);
      $('cupom-form-titulo').textContent = 'Editar cupom ' + c.codigo;
      $('salvar-cupom').textContent = 'Salvar alteração';
      $('cancelar-cupom').classList.remove('hidden');
      $('cupom-msg').textContent = '';
      $('cupom-codigo').focus();
    };
    const alternar = document.createElement('button'); alternar.type = 'button'; alternar.className = 'sec';
    alternar.textContent = c.ativo ? 'Desativar' : 'Ativar';
    alternar.onclick = async () => {
      const r = await admin('coupon-save', { id: c.id, codigo: c.codigo, descontoPercentual: c.descontoPercentual, modo: c.modo || 'todos', procedimentoId: c.procedimentoId || '', percentuaisPorProcedimento: c.percentuaisPorProcedimento || {}, validadeInicio: c.validadeInicio, validadeFim: c.validadeFim, limiteUsos: c.limiteUsos, descricao: c.descricao, ativo: !c.ativo });
      if (!r.ok) return ($('cupom-msg').textContent = r.error || 'Não foi possível salvar.');
      $('cupom-msg').textContent = c.ativo ? 'Cupom ' + c.codigo + ' desativado: ninguém mais consegue usar.' : 'Cupom ' + c.codigo + ' ativado de novo.';
      renderCupons(r.coupons || []);
    };
    const apagar = document.createElement('button'); apagar.type = 'button'; apagar.className = 'sec'; apagar.textContent = 'Apagar';
    apagar.onclick = async () => {
      if (!confirm('Apagar o cupom ' + c.codigo + '? As clientes não vão mais conseguir usar esse código. Os agendamentos já feitos com ele continuam valendo.')) return;
      const r = await admin('coupon-delete', { id: c.id });
      if (!r.ok) return ($('cupom-msg').textContent = r.error || 'Não foi possível apagar.');
      if (editandoCupom && editandoCupom.id === c.id) limparFormCupom();
      $('cupom-msg').textContent = 'Cupom ' + c.codigo + ' apagado.';
      renderCupons(r.coupons || []);
    };
    acoes.append(editar, alternar, apagar);
    card.append(info, acoes);
    box.appendChild(card);
  });
}
function wireCupons() {
  if (!$('salvar-cupom')) return;
  if ($('cupom-modo')) $('cupom-modo').onchange = atualizarModoCupom;
  $('cancelar-cupom').onclick = () => { limparFormCupom(); $('cupom-msg').textContent = ''; };
  $('salvar-cupom').onclick = async () => {
    const codigo = $('cupom-codigo').value.trim().toUpperCase();
    const modo = $('cupom-modo') ? $('cupom-modo').value : 'todos';
    const pct = Number($('cupom-percentual').value);
    if (!codigo) return ($('cupom-msg').textContent = 'Digite o código do cupom, por exemplo NATAL10.');
    let percentuais = {};
    if (modo === 'por_procedimento') {
      document.querySelectorAll('#cupom-percentuais input').forEach((input) => {
        const v = Number(input.value);
        if (v > 0) percentuais[input.dataset.servicoId] = v;
      });
      if (!Object.keys(percentuais).length)
        return ($('cupom-msg').textContent = 'Coloque a % de pelo menos um procedimento (0 ou vazio = cupom não vale para ele).');
      if (Object.values(percentuais).some((v) => !(v >= 1 && v <= 90)))
        return ($('cupom-msg').textContent = 'Cada % precisa ser de 1 a 90.');
    } else {
      if (!(pct >= 1 && pct <= 90)) return ($('cupom-msg').textContent = 'Coloque o desconto em %: um número de 1 a 90, por exemplo 10.');
      if (modo === 'procedimento' && !($('cupom-procedimento') && $('cupom-procedimento').value))
        return ($('cupom-msg').textContent = 'Escolha o procedimento em que este cupom vale.');
    }
    const btn = $('salvar-cupom');
    btn.disabled = true;
    try {
      const r = await admin('coupon-save', {
        id: editandoCupom ? editandoCupom.id : '',
        codigo,
        descontoPercentual: modo === 'por_procedimento' ? 0 : pct,
        modo,
        procedimentoId: modo === 'procedimento' ? $('cupom-procedimento').value : '',
        percentuaisPorProcedimento: percentuais,
        validadeInicio: $('cupom-inicio').value,
        validadeFim: $('cupom-fim').value,
        limiteUsos: $('cupom-limite').value,
        descricao: $('cupom-descricao').value.trim(),
        ativo: $('cupom-ativo').value === 'true',
      });
      if (!r.ok) return ($('cupom-msg').textContent = r.error || 'Não foi possível salvar o cupom.');
      const eraEdicao = !!editandoCupom;
      limparFormCupom();
      $('cupom-msg').textContent = eraEdicao
        ? 'Pronto! Cupom ' + codigo + ' atualizado.'
        : 'Pronto! Cupom ' + codigo + ' criado. Agora é só divulgar o código para as clientes digitarem no agendamento.';
      renderCupons(r.coupons || []);
    } finally { btn.disabled = false; }
  };
}

async function admin(action, body) {
  const r = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, token: TOKEN, ...(body || {}) }) });
  return r.json();
}
function waLink(phone, msg) { return 'https://wa.me/55' + String(phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg); }

async function init() {
  const st = await fetch('/api/admin').then((r) => r.json());
  if (!st.hasPassword) { $('criar-senha').classList.remove('hidden'); $('btn-login').textContent = 'Criar senha e entrar'; }
  if (TOKEN) { const chk = await admin('bookings', {}); if (chk.ok) return enterApp(); sessionStorage.removeItem(TOKEN_KEY); TOKEN = ''; }
  $('btn-login').onclick = async () => {
    const senha = $('senha').value;
    const r = st.hasPassword ? await admin('login', { senha }) : await admin('create-password', { senha });
    if (!r.ok) return ($('login-msg').innerHTML = '<div class="erro">' + r.error + '</div>');
    TOKEN = r.token; sessionStorage.setItem(TOKEN_KEY, TOKEN); enterApp();
  };
}
function enterApp() { $('login-card').classList.add('hidden'); $('app').classList.remove('hidden'); loadDashboard(); loadAgenda(); loadAgendaCal(); loadBloqueados(); loadClientes(); loadRelatorio('mes'); loadFinancas(); loadEstoque(); loadServicos(); loadConfig(); loadHorarios(); loadCupons(); loadPacotes(); setupNovoAgendamento(); setupNotificacoes(); wire(); wireHorarios(); wireCupons(); wirePacotes(); iniciarAtualizacaoAutomatica(); }
// O status "Pago" de quem pagou pelo checkout chega sozinho: o servidor
// marca a reserva como paga quando a InfinitePay confirma (webhook), e
// aqui a tela só busca os dados novos de tempos em tempos — a Mirian
// nunca precisa marcar pago na mão para pagamento do checkout.
// Não atualiza com a aba escondida nem enquanto ela digita num campo,
// para não atrapalhar o que ela está fazendo.
let atualizacaoAutomaticaIniciada = false;
function iniciarAtualizacaoAutomatica() {
  if (atualizacaoAutomaticaIniciada) return;
  atualizacaoAutomaticaIniciada = true;
  const atualizar = () => {
    if (document.hidden || $('app').classList.contains('hidden')) return;
    const foco = document.activeElement;
    if (foco && ['INPUT', 'TEXTAREA', 'SELECT'].includes(foco.tagName)) return;
    loadDashboard(); loadAgenda(); loadAgendaCal();
  };
  setInterval(atualizar, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizar(); });
}
// Notificações push no celular da Mirian: quando uma cliente agenda,
// o celular dela toca e mostra o pop-up, mesmo com o site fechado.
// No iPhone, o push só funciona no site instalado na tela inicial pelo
// Safari (iOS 16.4+): se não estiver instalado, o navegador nem oferece
// o PushManager — e a mensagem explica isso para ela.
function urlBase64ParaUint8(chave) {
  const pad = '='.repeat((4 - (chave.length % 4)) % 4);
  const b64 = (chave + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
async function pushPost(action, body) {
  const r = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, token: TOKEN, ...(body || {}) }) });
  return r.json();
}
async function atualizarStatusNotif() {
  const st = $('notif-status'); if (!st) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    st.textContent = 'Notificações ainda não disponíveis neste navegador. No iPhone: abra o site no Safari, toque em Compartilhar e em "Adicionar à Tela de Início", depois abra o site pelo ícone novo na tela inicial e volte aqui.';
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const perm = Notification.permission;
    st.textContent = sub
      ? 'Notificações ativadas neste celular. Quando uma cliente agendar, o aviso chega com som.'
      : perm === 'denied'
        ? 'Você negou as notificações neste celular. Para voltar a receber, ative nas Ajustes do iPhone > Safari (ou no app instalado) > Notificações.'
        : 'Notificações desativadas neste celular. Toque em "Ativar notificações no celular" e permita quando o iPhone perguntar.';
  } catch (e) { st.textContent = 'Não foi possível verificar as notificações neste celular.'; }
}
function setupNotificacoes() {
  atualizarStatusNotif();
  $('ativar-notif').onclick = async () => {
    const msg = $('notif-msg');
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      msg.textContent = 'Este navegador não permite notificações. No iPhone, instale o site na tela inicial pelo Safari (Compartilhar > Adicionar à Tela de Início) e abra pelo ícone novo.';
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const vk = await fetch('/api/push?action=vapid-public-key').then((r) => r.json());
      if (!vk.ok) { msg.textContent = vk.error || 'Notificações ainda não configuradas no servidor. Faltam as chaves VAPID nas variáveis de ambiente da Vercel.'; return; }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { msg.textContent = 'Você não permitiu as notificações. Toque de novo em Ativar e escolha Permitir quando o iPhone perguntar.'; atualizarStatusNotif(); return; }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ParaUint8(vk.publicKey) });
      const r = await pushPost('subscribe', { subscription: sub.toJSON() });
      msg.textContent = r.ok ? 'Notificações ativadas! Toque em "Enviar notificação de teste" para conferir.' : (r.error || 'Não foi possível ativar.');
      atualizarStatusNotif();
    } catch (e) { msg.textContent = 'Não foi possível ativar as notificações neste celular. Confira se o site está instalado na tela inicial pelo Safari.'; }
  };
  $('testar-notif').onclick = async () => {
    const r = await pushPost('test', {});
    $('notif-msg').textContent = r.ok ? 'Notificação de teste enviada! Olhe a tela do celular.' : (r.error || 'Não foi possível enviar o teste.');
  };
  $('desativar-notif').onclick = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await pushPost('unsubscribe', { subscription: sub.toJSON() }); await sub.unsubscribe(); }
    } catch (e) {}
    $('notif-msg').textContent = 'Notificações desativadas neste celular.';
    atualizarStatusNotif();
  };
}
// Agendamento manual: a Mirian agenda pela cliente que pediu no WhatsApp
// ou pessoalmente e não sabe usar o site. Preenche o formulário com os
// dados que a cliente mandou e o horário fica bloqueado como no site.
// Mostra/esconde o formulário de agendar para alguém, atrás do botão "+".
// A lista de agendamentos é o que ela vê primeiro na aba Agenda; o
// formulário só aparece quando ela toca em "+ Novo agendamento".
function mostrarFormNovo(mostrar) {
  $('form-novo-agendamento').classList.toggle('hidden', !mostrar);
  $('novo-toggle').textContent = mostrar ? '− Fechar' : '+ Novo agendamento';
  if (mostrar) $('novo-sucesso').classList.add('hidden');
}
async function setupNovoAgendamento() {
  const rs = await admin('services', {});
  if (rs.ok) {
    const sel = $('novo-svc');
    sel.innerHTML = '';
    const ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Escolha o procedimento'; sel.appendChild(ph);
    rs.services.filter((s) => s.ativo).forEach((s) => {
      const o = document.createElement('option'); o.value = s.id; o.textContent = s.nome + ' — ' + BRL(s.preco); sel.appendChild(o);
    });
  }
  // No modo festivo, pagar no dia não existe: tira a opção do select.
  const rc = await admin('get-config', {});
  if (rc.ok && rc.config.festiveMode) {
    const opt = $('novo-pag').querySelector('option[value="pagar_no_dia"]');
    if (opt) opt.remove();
  }
  // Cartão de crédito no agendamento manual só com o pagamento
  // automático ligado (mesma regra da página da cliente).
  if (rc.ok && !(rc.config.infiniteTag && rc.config.infiniteApiKeySalva)) {
    const opt = $('novo-pag').querySelector('option[value="cartao_integral"]');
    if (opt) opt.remove();
  }
  // Horários conforme o dia da semana escolhido.
  $('novo-data').onchange = () => {
    const v = $('novo-data').value;
    const sel = $('novo-hora');
    sel.innerHTML = '';
    if (!v) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Escolha a data primeiro'; sel.appendChild(o); return; }
    const slots = horariosAdmin(v);
    if (!slots.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Fechado neste dia — sem atendimento'; sel.appendChild(o); return; }
    const ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Escolha o horário'; sel.appendChild(ph);
    slots.forEach((h) => { const o = document.createElement('option'); o.value = h; o.textContent = h; sel.appendChild(o); });
  };
  $('novo-agendar').onclick = async () => {
    const msg = $('novo-msg');
    const nome = $('novo-nome').value.trim();
    const whats = $('novo-whats').value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const faltando = [];
    if (!$('novo-svc').value) faltando.push('procedimento');
    if (!$('novo-data').value) faltando.push('data');
    if (!$('novo-hora').value) faltando.push('horário');
    if (nome.split(/\s+/).length < 2) faltando.push('nome completo');
    if (whats.length < 10 || whats.length > 11) faltando.push('WhatsApp válido com DDD');
    if (!$('novo-nasc').value) faltando.push('data de nascimento');
    if (!$('novo-pag').value) faltando.push('pagamento');
    if (faltando.length) {
      const err = document.createElement('div'); err.className = 'erro';
      err.textContent = 'Para agendar, ainda falta: ' + faltando.join(', ') + '.';
      msg.innerHTML = ''; msg.appendChild(err); return;
    }
    const data = $('novo-data').value, hora = $('novo-hora').value, mes = data.slice(0, 7);
    const r = await admin('admin-book', { servicoId: $('novo-svc').value, data, hora, nome, whatsapp: whats, nascimento: $('novo-nasc').value, pagamento: $('novo-usar-pacote') && $('novo-usar-pacote').checked ? 'pacote_credito' : $('novo-pag').value, usarPacote: !!($('novo-usar-pacote') && $('novo-usar-pacote').checked), pago: $('novo-pago').checked, cupomCodigo: $('novo-usar-pacote') && $('novo-usar-pacote').checked ? '' : ($('novo-cupom') ? $('novo-cupom').value.trim() : '') });
    if (!r.ok) {
      const err = document.createElement('div'); err.className = 'erro';
      err.textContent = r.error || 'Não foi possível agendar.';
      msg.innerHTML = ''; msg.appendChild(err); return;
    }
    const textoOk = 'Agendamento criado: ' + r.servico + ' — ' + data.split('-').reverse().join('/') + ' às ' + hora + ' — ' + nome + (r.cupomCodigo ? ' — Cupom ' + r.cupomCodigo + ' (-' + r.cupomPercentual + '%): ' + BRL(r.preco) : '') + '.';
    msg.innerHTML = '';
    // Mostra a confirmação fora do formulário e fecha o formulário:
    // a lista da Agenda, com a reserva nova, é o que ela vê.
    const suc = $('novo-sucesso'); suc.textContent = textoOk; suc.classList.remove('hidden');
    mostrarFormNovo(false);
    $('novo-data').value = ''; $('novo-hora').innerHTML = '';
    const ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Escolha a data primeiro'; $('novo-hora').appendChild(ph);
    $('novo-nome').value = ''; $('novo-whats').value = ''; $('novo-nasc').value = ''; $('novo-pago').checked = false; if ($('novo-cupom')) $('novo-cupom').value = ''; if ($('novo-usar-pacote')) $('novo-usar-pacote').checked = false;
    // Mostra o mês do agendamento criado, para ela ver a reserva na lista.
    $('mes-agenda').value = mes;
    loadAgenda(); loadAgendaCal(); loadClientes();
  };
}
function abrirMenu() {
  $('menu-drawer').classList.add('aberto');
  $('menu-drawer').setAttribute('aria-hidden', 'false');
  $('menu-overlay').classList.remove('hidden');
  $('menu-btn').setAttribute('aria-expanded', 'true');
  document.body.classList.add('menu-aberto');
  const ativo = document.querySelector('#menu-drawer [data-tab].active');
  if (ativo) ativo.focus();
}
function fecharMenu() {
  const drawer = $('menu-drawer');
  if (!drawer || !drawer.classList.contains('aberto')) return;
  drawer.classList.remove('aberto');
  drawer.setAttribute('aria-hidden', 'true');
  $('menu-overlay').classList.add('hidden');
  $('menu-btn').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('menu-aberto');
}
function wire() {
  $('menu-btn').onclick = abrirMenu;
  $('menu-fechar').onclick = () => { fecharMenu(); $('menu-btn').focus(); };
  $('menu-overlay').onclick = () => { fecharMenu(); $('menu-btn').focus(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecharMenu(); $('menu-btn').focus(); } });
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    document.querySelectorAll('[id^="tab-"]').forEach((s) => s.classList.add('hidden'));
    $('tab-' + b.dataset.tab).classList.remove('hidden');
    // Cada aba recarrega os dados dela ao abrir, para ela ver sempre
    // a versão atual, sem precisar recarregar a página.
    if (b.dataset.tab === 'dashboard') loadDashboard();
    if (b.dataset.tab === 'agenda') loadAgendaCal();
    if (b.dataset.tab === 'agendamentos') loadAgenda();
    if (b.dataset.tab === 'clientes') loadClientes();
    if (b.dataset.tab === 'bloqueados') loadBloqueados();
    if (b.dataset.tab === 'horarios' && !AGENDA_CARREGADA) loadHorarios();
    if (b.dataset.tab === 'pacotes') loadPacotes();
    if (b.dataset.tab === 'cupons') loadCupons();
    $('aba-atual').textContent = b.textContent.trim();
    fecharMenu();
  });
  document.querySelectorAll('[data-per]').forEach((b) => b.onclick = () => {
    document.querySelectorAll('[data-per]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); loadRelatorio(b.dataset.per);
  });
  $('sair').onclick = async () => { await admin('logout', {}); sessionStorage.removeItem(TOKEN_KEY); location.reload(); };
  $('novo-toggle').onclick = () => mostrarFormNovo($('form-novo-agendamento').classList.contains('hidden'));
  $('novo-cancelar').onclick = () => { mostrarFormNovo(false); $('novo-msg').innerHTML = ''; };
  $('mes-agenda').onchange = loadAgenda;
  $('mes-ant').onclick = () => mudarMesAgenda(-1);
  $('mes-prox').onclick = () => mudarMesAgenda(1);
  $('ag-cal-ant').onclick = () => { agCalCursor.setMonth(agCalCursor.getMonth() - 1); loadAgendaCal(); };
  $('ag-cal-prox').onclick = () => { agCalCursor.setMonth(agCalCursor.getMonth() + 1); loadAgendaCal(); };
  $('mes-fin').onchange = loadFinancas;
  $('bloq-ant').onclick = () => { bloqCursor.setMonth(bloqCursor.getMonth() - 1); renderBloqCal(); };
  $('bloq-prox').onclick = () => { bloqCursor.setMonth(bloqCursor.getMonth() + 1); renderBloqCal(); };
  // Bloquear / desbloquear os dias selecionados: uma chamada à API por
  // dia, em sequência; depois atualiza o calendário e a lista de uma vez
  // e limpa a seleção, com mensagem de confirmação.
  $('bloquear-dia').onclick = async () => {
    const dias = [...bloqSelecionados].filter((iso) => !bloqLista.includes(iso));
    if (!dias.length) return ($('bloq-msg').textContent = 'Toque nos dias do calendário para selecionar.');
    let ok = 0, erro = '';
    for (const data of dias) { const r = await admin('block-date', { data }); if (r.ok) ok++; else erro = r.error || 'Erro ao bloquear.'; }
    bloqSelecionados.clear();
    $('bloq-msg').textContent = ok ? ok + (ok === 1 ? ' dia bloqueado: nenhuma cliente consegue agendar nele.' : ' dias bloqueados: nenhuma cliente consegue agendar neles.') : erro;
    loadBloqueados();
  };
  $('desbloquear-dia').onclick = async () => {
    const dias = [...bloqSelecionados].filter((iso) => bloqLista.includes(iso));
    if (!dias.length) return ($('bloq-msg').textContent = 'Toque nos dias do calendário para selecionar.');
    let ok = 0, erro = '';
    for (const data of dias) { const r = await admin('unblock-date', { data }); if (r.ok) ok++; else erro = r.error || 'Erro ao desbloquear.'; }
    bloqSelecionados.clear();
    $('bloq-msg').textContent = ok ? ok + (ok === 1 ? ' dia liberado: as clientes já podem agendar nele.' : ' dias liberados: as clientes já podem agendar neles.') : erro;
    loadBloqueados();
  };
  // Bloquear / desbloquear um período inteiro de uma vez (ex.: do dia 1
  // ao dia 14): uma chamada à API por dia, em sequência, pulando os
  // dias sem atendimento (semana padrão ou dia especial fechado) —
  // eles já estão fechados. Período máximo de 31 dias.
  const diasDoPeriodo = () => {
    const msg = $('bloq-periodo-msg');
    const de = $('bloq-de').value, ate = $('bloq-ate').value;
    if (!de || !ate) { msg.textContent = 'Escolha o primeiro dia (De) e o último dia (Até) do período.'; return null; }
    if (ate < de) { msg.textContent = 'A data final (Até) precisa ser igual ou depois da data inicial (De).'; return null; }
    const hoje = bloqHoje();
    if (de < hoje) { msg.textContent = 'O período não pode começar num dia que já passou.'; return null; }
    const [y1, m1, d1] = de.split('-').map(Number);
    const [y2, m2, d2] = ate.split('-').map(Number);
    const inicio = new Date(y1, m1 - 1, d1), fim = new Date(y2, m2 - 1, d2);
    const totalDias = Math.round((fim - inicio) / 86400000) + 1;
    if (totalDias > 31) { msg.textContent = 'Escolha um período de até 31 dias.'; return null; }
    const dias = [];
    for (let d = new Date(inicio); d <= fim; d.setDate(d.getDate() + 1)) {
      const isoDia = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (!horariosAdmin(isoDia).length) continue; // sem atendimento: já está fechado
      dias.push(isoDia);
    }
    return { dias, de, ate };
  };
  const fmtBR = (iso) => iso.split('-').reverse().join('/');
  $('bloquear-periodo').onclick = async () => {
    const p = diasDoPeriodo(); if (!p) return;
    const msg = $('bloq-periodo-msg');
    const dias = p.dias.filter((iso) => !bloqLista.includes(iso));
    if (!dias.length) { msg.textContent = 'Todos os dias desse período já estão bloqueados.'; return; }
    let ok = 0, erro = '';
    for (const data of dias) { const r = await admin('block-date', { data }); if (r.ok) ok++; else erro = r.error || 'Erro ao bloquear.'; }
    msg.textContent = ok ? ok + (ok === 1 ? ' dia bloqueado: ' : ' dias bloqueados: ') + 'de ' + fmtBR(p.de) + ' a ' + fmtBR(p.ate) + ', exceto os dias sem atendimento.' : erro;
    $('bloq-de').value = ''; $('bloq-ate').value = '';
    loadBloqueados();
  };
  $('desbloquear-periodo').onclick = async () => {
    const p = diasDoPeriodo(); if (!p) return;
    const msg = $('bloq-periodo-msg');
    const dias = p.dias.filter((iso) => bloqLista.includes(iso));
    if (!dias.length) { msg.textContent = 'Nenhum dia desse período está bloqueado.'; return; }
    let ok = 0, erro = '';
    for (const data of dias) { const r = await admin('unblock-date', { data }); if (r.ok) ok++; else erro = r.error || 'Erro ao desbloquear.'; }
    msg.textContent = ok ? ok + (ok === 1 ? ' dia liberado: ' : ' dias liberados: ') + 'de ' + fmtBR(p.de) + ' a ' + fmtBR(p.ate) + '.' : erro;
    $('bloq-de').value = ''; $('bloq-ate').value = '';
    loadBloqueados();
  };
  $('add-despesa').onclick = async () => {
    const r = await admin('add-expense', { descricao: $('desp-desc').value, categoria: $('desp-cat').value, valor: $('desp-valor').value, data: $('desp-data').value });
    if (r.ok) { $('desp-desc').value = ''; $('desp-valor').value = ''; loadFinancas(); } else alert(r.error);
  };
  $('add-estoque').onclick = async () => {
    const r = await admin('stock-save', { item: { produto: $('est-produto').value, descricao: $('est-desc').value, valor: $('est-valor').value, quantidade: $('est-qtd').value } });
    if (r.ok) loadEstoque(); else alert(r.error);
  };
  $('add-servico').onclick = async () => {
    // Editando: envia o id, e a API atualiza o procedimento existente
    // (nome, preço, manutenção e ativo) em vez de criar um duplicado.
    const service = { nome: $('svc-nome').value, preco: $('svc-preco').value, ehManutencao: $('svc-manut').checked };
    if (editandoServico) { service.id = editandoServico.id; service.ativo = editandoServico.ativo; }
    const r = await admin('service-save', { service });
    if (r.ok) { limparEdicaoServico(); loadServicos(); } else alert(r.error);
  };
  $('cancelar-edicao').onclick = () => limparEdicaoServico();
  $('enviar-foto').onclick = async () => {
    const f = $('foto-arquivo').files[0]; if (!f) return alert('Escolha uma foto.');
    const b64 = await new Promise((res) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.readAsDataURL(f); });
    const r = await admin('upload-photo', { servicoId: $('foto-svc').value, fileName: f.name, contentType: f.type, base64: b64 });
    $('foto-msg').textContent = r.ok ? 'Foto enviada!' : (r.error || 'Erro ao enviar.');
  };
  $('salvar-config').onclick = async () => {
    // WhatsApp de atendimento: normaliza para o formato usado nos links
    // wa.me (só dígitos, com código do país 55 na frente).
    const normWhats = (v) => {
      let d = String(v || '').replace(/\D/g, '');
      if (d.length === 10 || d.length === 11) d = '55' + d;
      return d;
    };
    const formatWhats = (d) => {
      const x = String(d || '').replace(/\D/g, '').replace(/^55/, '');
      if (x.length === 11) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 7) + '-' + x.slice(7);
      if (x.length === 10) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 6) + '-' + x.slice(6);
      return String(d || '');
    };
    const whats = normWhats($('cfg-whats').value);
    if (whats.length < 12) {
      $('cfg-msg').textContent = 'Informe um WhatsApp válido com DDD, por exemplo (79) 99862-8286.';
      return alert('Informe um WhatsApp válido com DDD, por exemplo (79) 99862-8286.');
    }
    const whatsDisplay = $('cfg-whats-display').value.trim() || formatWhats(whats);
    const sets = [['startDate', $('cfg-start').value], ['whatsapp', whats], ['whatsappDisplay', whatsDisplay], ['pixKey', $('cfg-pix').value], ['timePercent', $('cfg-tempo').value], ['calendarId', $('cfg-cal').value], ['festiveMode', $('cfg-festivo').value]];
    for (const [key, value] of sets) { const r = await admin('set-config', { key, value }); if (!r.ok) return alert(r.error); }
    $('cfg-whats').value = formatWhats(whats); $('cfg-whats-display').value = whatsDisplay;
    $('cfg-msg').textContent = 'Configurações salvas.';
  };
  // Pagamento automático (InfinitePay): salva InfiniteTag + chave de API.
  // O campo da chave começa sempre vazio (a chave nunca volta para a
  // tela); salvar com ele vazio mantém a chave já guardada.
  $('salvar-infinite').onclick = async () => {
    const r = await admin('set-infinitepay', { infiniteTag: $('cfg-infinite-tag').value, infiniteApiKey: $('cfg-infinite-key').value });
    if (!r.ok) return ($('infinite-msg').textContent = r.error || 'Não foi possível salvar.');
    $('cfg-infinite-tag').value = r.infiniteTag || '';
    $('cfg-infinite-key').value = '';
    atualizarStatusInfinite(r);
    $('infinite-msg').textContent = r.pagamentoAutomatico
      ? 'Pronto! Pagamento automático ligado: a cliente paga na InfinitePay e a confirmação chega sozinha.'
      : 'Salvo. Para ligar o pagamento automático, preencha a InfiniteTag e a chave de API.';
  };
  $('remover-infinite').onclick = async () => {
    if (!confirm('Remover a chave de API salva? O pagamento automático desliga e volta a chave Pix + comprovante no WhatsApp.')) return;
    const r = await admin('remove-infinitepay-key', {});
    if (!r.ok) return ($('infinite-msg').textContent = r.error || 'Não foi possível remover.');
    $('cfg-infinite-key').value = '';
    atualizarStatusInfinite(r);
    $('infinite-msg').textContent = 'Chave removida. Pagamento automático desligado.';
  };
  // Testar conexão: cria um link real de R$ 1,00 na InfinitePay (sem
  // agendamento e sem precisar pagar) e mostra o resultado na tela,
  // incluindo a mensagem da InfinitePay se ela recusar.
  $('testar-infinite').onclick = async () => {
    const btn = $('testar-infinite');
    btn.disabled = true;
    $('infinite-msg').textContent = 'Testando a conexão com a InfinitePay…';
    try {
      const r = await admin('test-infinitepay', {});
      if (!r.ok) { $('infinite-msg').textContent = r.error || 'Não foi possível testar.'; return; }
      $('infinite-msg').textContent = r.mensagem || (r.sucesso ? 'Conexão funcionando!' : 'A InfinitePay recusou o teste.');
      atualizarStatusInfinite({ infiniteTag: $('cfg-infinite-tag').value, infiniteApiKeySalva: true, infiniteUltimoErro: r.infiniteUltimoErro, infiniteUltimoErroEm: r.infiniteUltimoErroEm });
    } finally { btn.disabled = false; }
  };
  // Pix dentro do site (Mercado Pago): salva o access token + e-mail do
  // studio. O campo do token começa sempre vazio (ele nunca volta para
  // a tela); salvar com ele vazio mantém o token já guardado.
  $('salvar-mp').onclick = async () => {
    const r = await admin('set-mercadopago', { mpAccessToken: $('cfg-mp-token').value, mpPayerEmail: $('cfg-mp-email').value });
    if (!r.ok) return ($('mp-msg').textContent = r.error || 'Não foi possível salvar.');
    $('cfg-mp-token').value = '';
    atualizarStatusMP(r);
    $('mp-msg').textContent = r.pixQrAtivo
      ? 'Pronto! Pix dentro do site ligado: QR Code e copia e cola no seu site, confirmação automática.'
      : 'Salvo. Para ligar o Pix dentro do site, cole o access token do Mercado Pago.';
  };
  $('remover-mp').onclick = async () => {
    if (!confirm('Remover o access token salvo? O Pix dentro do site desliga e volta para o checkout da InfinitePay (ou chave Pix + comprovante).')) return;
    const r = await admin('remove-mercadopago-token', {});
    if (!r.ok) return ($('mp-msg').textContent = r.error || 'Não foi possível remover.');
    $('cfg-mp-token').value = '';
    atualizarStatusMP(r);
    $('mp-msg').textContent = 'Token removido. Pix dentro do site desligado.';
  };
  // Testar conexão: pergunta ao Mercado Pago quem é a dona do token,
  // sem criar cobrança, e mostra o resultado na tela.
  $('testar-mp').onclick = async () => {
    const btn = $('testar-mp');
    btn.disabled = true;
    $('mp-msg').textContent = 'Testando a conexão com o Mercado Pago…';
    try {
      const r = await admin('test-mercadopago', {});
      if (!r.ok) { $('mp-msg').textContent = r.error || 'Não foi possível testar.'; return; }
      $('mp-msg').textContent = r.mensagem || (r.sucesso ? 'Conexão funcionando!' : 'O Mercado Pago recusou o teste.');
      atualizarStatusMP({ mpAccessTokenSalvo: true, mpUltimoErro: r.mpUltimoErro, mpUltimoErroEm: r.mpUltimoErroEm });
    } finally { btn.disabled = false; }
  };
  // Auto-logout ao sair da aba (ela gosta dessa proteção).
  window.addEventListener('pagehide', () => { if (TOKEN) navigator.sendBeacon('/api/admin', JSON.stringify({ action: 'logout', token: TOKEN })); sessionStorage.removeItem(TOKEN_KEY); });
}
const monthNow = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fmtDataBR = (iso) => String(iso || '').split('-').reverse().join('/');
const fmtWhatsBR = (w) => {
  const x = String(w || '').replace(/\D/g, '').replace(/^55/, '');
  if (x.length === 11) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 7) + '-' + x.slice(7);
  if (x.length === 10) return '(' + x.slice(0, 2) + ') ' + x.slice(2, 6) + '-' + x.slice(6);
  return String(w || '');
};
const PAG_LABEL = { pix_sinal: 'Sinal 50%', pix_integral: 'Pix integral', cartao_integral: 'Cartão de crédito', pagar_no_dia: 'Pagar no dia', pacote_credito: 'Pacote mensal — já pago' };
// Muda o mês da agenda (‹ ›) e recarrega a lista daquele mês.
function mudarMesAgenda(delta) {
  const v = $('mes-agenda').value || monthNow();
  const [y, m] = v.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  $('mes-agenda').value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  loadAgenda();
}

// ---------- Dashboard: tela inicial da área da Mirian ----------
// Resumo do studio num relance: clientes, agendamentos de hoje,
// faturamento recebido hoje e no mês, gráfico dos últimos 6 meses e a
// agenda de hoje com o selo de pagamento de cada cliente.

// Selo bem visível de pacote mensal: ela bate o olho e sabe que NÃO
// cobra essa sessão de novo. Mostra pacote, sessão x de y e duração.
function seloPacote(b) {
  if (!b.pacoteId && !b.pacoteNome) return null;
  const selo = document.createElement('span');
  selo.className = 'badge ' + (b.pago ? 'verde' : 'verm') + ' badge-pacote';
  const sessao = b.pacoteSessaoNumero ? ' · sessão ' + b.pacoteSessaoNumero + ' de ' + b.pacoteTotalVisitas : '';
  selo.textContent = '💛 Pacote mensal — ' + (b.pago ? 'já pago' : 'aguardando pagamento') + sessao;
  return selo;
}
function linhaPacote(b) {
  if (!b.pacoteId && !b.pacoteNome) return '';
  const duracao = b.duracaoMin > 120 ? ' · mão + pé, cerca de 3h30 a 4h' + (b.fim ? ' (até ' + b.fim + ')' : '') : '';
  const total = b.pacoteValorTotal ? ' · valor total do pacote: ' + BRL(b.pacoteValorTotal) + ' (não cobrar nesta sessão)' : '';
  return (b.pacoteNome || 'Pacote mensal') + (b.pacoteSessaoRotulo ? ' — ' + b.pacoteSessaoRotulo : '') + duracao + total;
}
let PACOTES_DEFS = [];
async function loadPacotes() {
  const r = await admin('packages', {});
  if (!r.ok) return;
  PACOTES_DEFS = r.definitions || [];
  PACOTES_SERVICOS = r.services || PACOTES_SERVICOS;
  renderPacotesVendidos(r.packages || []);
  renderPacotesDefs();
  const categorias = $('pacote-def-categorias');
  if (categorias) {
    categorias.innerHTML = '';
    [...new Set(PACOTES_DEFS.map((d) => d.categoria).filter(Boolean))].forEach((categoria) => {
      const o = document.createElement('option'); o.value = categoria; categorias.appendChild(o);
    });
  }
  // Formulário do editor: monta a primeira visita só na primeira vez,
  // para não apagar o que ela estiver editando ao recarregar a aba.
  if ($('pacote-def-composicao') && !$('pacote-def-composicao').children.length) limparFormPacoteDef();
  if (editandoPacoteDef && !PACOTES_DEFS.some((d) => d.id === editandoPacoteDef.id)) limparFormPacoteDef();
  const sel = $('pacote-manual-def');
  if (sel) {
    const atual = sel.value;
    sel.innerHTML = '';
    PACOTES_DEFS.forEach((def) => {
      const o = document.createElement('option');
      o.value = def.id; o.textContent = def.nome + ' — ' + BRL(def.preco) + (def.ativo ? '' : ' (desativado)');
      sel.appendChild(o);
    });
    if (atual) sel.value = atual;
  }
}
function renderPacotesVendidos(pacotes) {
  const box = $('lista-pacotes-vendidos'); if (!box) return;
  box.innerHTML = '';
  if (!pacotes.length) { box.innerHTML = '<p>Nenhum pacote vendido ainda.</p>'; return; }
  const hoje = bloqHoje();
  const statusTxt = { ativo: 'Ativo', aguardando_pagamento: 'Aguardando pagamento', esgotado: 'Sessões acabaram', expirado: 'Validade venceu', cancelado: 'Cancelado' };
  pacotes.forEach((pacote) => {
    const card = document.createElement('div');
    card.className = 'agenda-card';
    const head = document.createElement('div'); head.className = 'agenda-card-head';
    const nome = document.createElement('span'); nome.className = 'agenda-card-name';
    nome.textContent = pacote.nomeCliente;
    const selos = document.createElement('span'); selos.className = 'agenda-card-badges';
    const selo = document.createElement('span');
    selo.className = 'badge ' + (pacote.pago && !pacote.cancelado ? 'verde' : 'verm') + ' badge-pacote';
    selo.textContent = '💛 Pacote mensal — ' + (pacote.cancelado ? 'cancelado' : pacote.pago ? 'já pago' : 'aguardando pagamento');
    selos.appendChild(selo);
    head.append(nome, selos); card.appendChild(head);
    const reservas = (pacote.reservas || []).slice().sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
    const proxima = reservas.find((x) => !x.cancelado && x.data >= hoje);
    const linhas = document.createElement('div'); linhas.className = 'agenda-card-rows';
    const addLinha = (rotulo, valor) => {
      const row = document.createElement('div'); row.className = 'agenda-row';
      const rot = document.createElement('span'); rot.className = 'agenda-row-label'; rot.textContent = rotulo;
      const val = document.createElement('span'); val.className = 'agenda-row-value'; val.textContent = valor;
      row.append(rot, val); linhas.appendChild(row);
    };
    addLinha('Pacote', pacote.nome + ' — ' + BRL(pacote.preco) + ' (de ' + BRL(pacote.precoDe) + ')');
    if ((pacote.linhasResumo && pacote.linhasResumo.length) || pacote.conteudo)
      addLinha('Conteúdo', (pacote.linhasResumo && pacote.linhasResumo.length) ? pacote.linhasResumo.join(' · ') : pacote.conteudo);
    addLinha('Situação', (statusTxt[pacote.status] || pacote.status) + ' · validade até ' + fmtDataBR(pacote.validadeFim));
    addLinha('Próxima sessão', proxima ? (proxima.rotulo ? proxima.rotulo + ' — ' : '') + fmtDataBR(proxima.data) + ' às ' + proxima.hora + ' — ' + proxima.servico : 'Nenhuma sessão futura agendada');
    addLinha('Sessões restantes', pacote.sessoes.map((x) => x.servicoNome + ': ' + x.restantes + ' de ' + x.quantidade).join(' · '));
    card.appendChild(linhas);
    if (reservas.length) {
      const lista = document.createElement('div');
      lista.innerHTML = '<b>Sessões agendadas:</b>';
      reservas.forEach((x) => {
        const div = document.createElement('div');
        div.textContent = (x.cancelado ? '✕ cancelada — ' : x.data < hoje ? '✓ ' : '• ')
          + (x.rotulo ? x.rotulo + ' — ' : '') + fmtDataBR(x.data) + ' às ' + x.hora + ' — ' + x.servico
          + (x.tipo === 'compra' ? ' (compra do pacote)' : '');
        lista.appendChild(div);
      });
      card.appendChild(lista);
    }
    const acoes = document.createElement('div'); acoes.className = 'agenda-card-actions';
    const pagoBtn = document.createElement('button'); pagoBtn.className = 'sec';
    pagoBtn.textContent = pacote.pago ? 'Marcar como não pago' : 'Marcar como pago';
    pagoBtn.onclick = async () => { await admin('package-mark-paid', { id: pacote.id, pago: !pacote.pago }); loadPacotes(); loadAgenda(); loadDashboard(); };
    acoes.appendChild(pagoBtn);
    pacote.sessoes.forEach((sessao) => {
      const ajustar = document.createElement('button'); ajustar.className = 'sec';
      ajustar.textContent = 'Ajustar restantes: ' + sessao.servicoNome;
      ajustar.onclick = async () => {
        const resposta = prompt('Quantas sessões de "' + sessao.servicoNome + '" restam para ' + pacote.nomeCliente + '? (de 0 a ' + sessao.quantidade + ')', sessao.restantes);
        if (resposta === null) return;
        const r = await admin('package-adjust', { id: pacote.id, servicoId: sessao.servicoId, restantes: Number(resposta) });
        if (!r.ok) alert(r.error || 'Não foi possível ajustar.');
        loadPacotes();
      };
      acoes.appendChild(ajustar);
    });
    if (!pacote.cancelado) {
      const cancelar = document.createElement('button'); cancelar.className = 'sec'; cancelar.textContent = 'Cancelar pacote';
      cancelar.onclick = async () => {
        if (!confirm('Cancelar o pacote de ' + pacote.nomeCliente + '? As sessões já agendadas continuam na agenda (cancele uma a uma se precisar), mas os créditos restantes param de valer.')) return;
        await admin('package-cancel', { id: pacote.id }); loadPacotes();
      };
      acoes.appendChild(cancelar);
    }
    card.appendChild(acoes);
    box.appendChild(card);
  });
}
let PACOTES_SERVICOS = [];
let editandoPacoteDef = null;
const nomeServicoPacote = (id) => { const sv = PACOTES_SERVICOS.find((x) => x.id === id); return sv ? sv.nome : id; };
// Mesmo resumo curto do cartão da cliente, gerado da composição:
// "2 manutenções + nail art (mão)", "2 esmaltações em gel (pé)"...
const ROTULOS_RESUMO_ADMIN = {
  'along-nailart': ['aplicação de alongamento + nail art (mão)', 'aplicações de alongamento + nail art (mão)'],
  'along-simples': ['aplicação de alongamento simples (mão)', 'aplicações de alongamento simples (mão)'],
  'blindagem': ['sessão de blindagem (mão)', 'sessões de blindagem (mão)'],
  'esmalte-gel': ['esmaltação em gel (mão)', 'esmaltações em gel (mão)'],
  'esmalte-gel-pe': ['esmaltação em gel (pé)', 'esmaltações em gel (pé)'],
  'manut-nailart': ['manutenção + nail art (mão)', 'manutenções + nail art (mão)'],
  'manut-simples': ['manutenção simples (mão)', 'manutenções simples (mão)'],
  'remocao-gel': ['remoção de esmaltação em gel (mão)', 'remoções de esmaltação em gel (mão)'],
  'remocao-along': ['remoção de alongamento (mão)', 'remoções de alongamento (mão)'],
};
function linhasResumoComposicao(composicao) {
  const ordem = [], porId = {};
  (composicao || []).forEach((linha) => (linha.servicoIds || []).forEach((id) => {
    if (!porId[id]) { porId[id] = 0; ordem.push(id); }
    porId[id] += Math.max(1, Math.floor(Number(linha.quantidade)) || 1);
  }));
  return ordem.map((id) => {
    const q = porId[id];
    const rotulo = ROTULOS_RESUMO_ADMIN[id];
    if (rotulo) return q + ' ' + rotulo[q > 1 ? 1 : 0];
    let nome = nomeServicoPacote(id).replace(/\s*[—–-]\s*Pé$/i, ' (pé)').replace(/\s*[—–-]\s*Mão$/i, ' (mão)');
    nome = nome.charAt(0).toLowerCase() + nome.slice(1);
    return q + '× ' + nome;
  });
}
function lerComposicaoPacote() {
  return [...document.querySelectorAll('#pacote-def-composicao .pacote-visita-linha')].map((linha) => ({
    rotulo: linha.querySelector('.pacote-visita-rotulo').value.trim(),
    quantidade: Number(linha.querySelector('.pacote-visita-qtd').value),
    servicoIds: [...linha.querySelectorAll('input[type="checkbox"]:checked')].map((c) => c.value),
  }));
}
function somaAvulsosPacote(composicao) {
  return (composicao || []).reduce((total, linha) => total
    + (linha.servicoIds || []).reduce((t, id) => {
      const sv = PACOTES_SERVICOS.find((x) => x.id === id);
      return t + (sv ? sv.preco : 0) * Math.max(1, Math.floor(Number(linha.quantidade)) || 1);
    }, 0), 0);
}
function atualizarResumoPacoteDef() {
  const el = $('pacote-def-resumo'); if (!el) return;
  const composicao = lerComposicaoPacote();
  const totalVisitas = composicao.reduce((t, l) => t + (Math.max(1, Math.floor(Number(l.quantidade)) || 1)), 0);
  const linhas = linhasResumoComposicao(composicao);
  const soma = somaAvulsosPacote(composicao);
  el.textContent = linhas.length
    ? 'No cartão da cliente aparece: ' + linhas.join(' · ') + ' — ' + totalVisitas + ' visita(s) para agendar. Soma das sessões avulsas: ' + BRL(soma) + '.'
    : 'Marque o(s) procedimento(s) de cada visita para ver como o cartão da cliente fica.';
}
function montarLinhaVisitaPacote(linha) {
  const box = $('pacote-def-composicao'); if (!box) return;
  const dados = linha || { rotulo: 'Sessão', quantidade: 1, servicoIds: [] };
  const div = document.createElement('div');
  div.className = 'pacote-visita-linha';
  const topo = document.createElement('div');
  topo.className = 'pacote-visita-topo';
  const rotulo = document.createElement('input');
  rotulo.className = 'pacote-visita-rotulo'; rotulo.placeholder = 'Nome da visita (ex.: Manutenção + pé)';
  rotulo.value = dados.rotulo || '';
  const qtd = document.createElement('input');
  qtd.className = 'pacote-visita-qtd'; qtd.type = 'number'; qtd.min = '1'; qtd.max = '12'; qtd.step = '1';
  qtd.value = dados.quantidade || 1; qtd.title = 'Quantidade de visitas iguais a esta';
  const qtdLabel = document.createElement('label');
  qtdLabel.className = 'pacote-visita-qtd-label'; qtdLabel.textContent = 'Quantidade de visitas';
  const subir = document.createElement('button'); subir.type = 'button'; subir.className = 'sec'; subir.textContent = '↑';
  subir.title = 'Mover esta visita para cima (a ordem é a ordem de agendamento)';
  subir.onclick = () => { if (div.previousElementSibling) box.insertBefore(div, div.previousElementSibling); };
  const descer = document.createElement('button'); descer.type = 'button'; descer.className = 'sec'; descer.textContent = '↓';
  descer.title = 'Mover esta visita para baixo';
  descer.onclick = () => { if (div.nextElementSibling) box.insertBefore(div.nextElementSibling, div); };
  const remover = document.createElement('button'); remover.type = 'button'; remover.className = 'sec'; remover.textContent = 'Remover visita';
  remover.onclick = () => { div.remove(); atualizarResumoPacoteDef(); };
  topo.append(rotulo, qtdLabel, qtd, subir, descer, remover);
  div.appendChild(topo);
  const procedimentos = document.createElement('div');
  procedimentos.className = 'pacote-visita-procedimentos';
  const titulo = document.createElement('span');
  titulo.className = 'pacote-visita-proc-titulo';
  titulo.textContent = 'Procedimento(s) desta visita (marque mão + pé para visita de 3h30):';
  procedimentos.appendChild(titulo);
  PACOTES_SERVICOS.forEach((sv) => {
    const label = document.createElement('label');
    label.className = 'pacote-visita-proc';
    const check = document.createElement('input');
    check.type = 'checkbox'; check.value = sv.id; check.style.width = 'auto';
    check.checked = (dados.servicoIds || []).includes(sv.id);
    check.onchange = atualizarResumoPacoteDef;
    label.append(check, document.createTextNode(' ' + sv.nome + ' — ' + BRL(sv.preco) + (sv.ativo ? '' : ' (desativado)')));
    procedimentos.appendChild(label);
  });
  div.appendChild(procedimentos);
  rotulo.oninput = atualizarResumoPacoteDef;
  qtd.oninput = atualizarResumoPacoteDef;
  box.appendChild(div);
  atualizarResumoPacoteDef();
}
function limparFormPacoteDef() {
  editandoPacoteDef = null;
  $('pacote-def-nome').value = ''; $('pacote-def-categoria').value = ''; $('pacote-def-conteudo').value = '';
  $('pacote-def-preco-de').value = ''; $('pacote-def-preco').value = '';
  $('pacote-def-validade').value = '40'; $('pacote-def-espacamento').value = '';
  $('pacote-def-ativo').value = 'true';
  $('pacote-def-composicao').innerHTML = '';
  montarLinhaVisitaPacote({ rotulo: 'Sessão', quantidade: 2, servicoIds: [] });
  $('pacote-def-form-titulo').textContent = 'Novo pacote mensal';
  $('pacote-def-salvar').textContent = 'Salvar pacote';
  $('pacote-def-cancelar').classList.add('hidden');
}
function preencherFormPacoteDef(def) {
  editandoPacoteDef = def;
  $('pacote-def-nome').value = def.nome || '';
  $('pacote-def-categoria').value = def.categoria || '';
  $('pacote-def-conteudo').value = def.conteudo || '';
  $('pacote-def-preco-de').value = def.precoDe;
  $('pacote-def-preco').value = def.preco;
  $('pacote-def-validade').value = def.validadeDias || 40;
  $('pacote-def-espacamento').value = def.espacamentoMinDias != null ? def.espacamentoMinDias : '';
  $('pacote-def-ativo').value = String(!!def.ativo);
  $('pacote-def-composicao').innerHTML = '';
  (def.composicao && def.composicao.length ? def.composicao : [{ rotulo: 'Sessão', quantidade: 1, servicoIds: [] }])
    .forEach((linha) => montarLinhaVisitaPacote(linha));
  $('pacote-def-form-titulo').textContent = 'Editar pacote: ' + def.nome;
  $('pacote-def-salvar').textContent = 'Salvar alteração';
  $('pacote-def-cancelar').classList.remove('hidden');
  $('pacote-def-msg').textContent = '';
  $('pacote-def-form-titulo').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('pacote-def-nome').focus();
}
function renderPacotesDefs() {
  const box = $('lista-pacotes-defs'); if (!box) return;
  box.innerHTML = '';
  const novo = document.createElement('button');
  novo.type = 'button'; novo.textContent = '+ Novo pacote mensal';
  novo.onclick = () => { limparFormPacoteDef(); $('pacote-def-msg').textContent = ''; $('pacote-def-form-titulo').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('pacote-def-nome').focus(); };
  box.appendChild(novo);
  if (!PACOTES_DEFS.length) {
    const vazio = document.createElement('p');
    vazio.className = 'step-sub';
    vazio.textContent = 'Nenhum pacote à venda no momento. Crie um no formulário abaixo.';
    box.appendChild(vazio);
  }
  PACOTES_DEFS.forEach((def) => {
    const card = document.createElement('div'); card.className = 'agenda-card pacote-def-card' + (def.ativo ? '' : ' inativo');
    const head = document.createElement('div'); head.className = 'agenda-card-head';
    const titulo = document.createElement('span'); titulo.className = 'agenda-card-name'; titulo.textContent = def.nome;
    const selos = document.createElement('span'); selos.className = 'agenda-card-badges';
    const seloCategoria = document.createElement('span'); seloCategoria.className = 'badge oliva'; seloCategoria.textContent = def.categoria;
    const seloAtivo = document.createElement('span');
    seloAtivo.className = 'badge ' + (def.ativo ? 'verde' : 'verm');
    seloAtivo.textContent = def.ativo ? 'Ativo — à venda' : 'Desativado';
    selos.append(seloCategoria, seloAtivo);
    head.append(titulo, selos); card.appendChild(head);
    if (def.conteudo) {
      const conteudo = document.createElement('div'); conteudo.className = 'pacote-def-conteudo'; conteudo.textContent = def.conteudo;
      card.appendChild(conteudo);
    }
    const linhas = document.createElement('ul'); linhas.className = 'pacote-linhas-resumo';
    (def.linhasResumo && def.linhasResumo.length ? def.linhasResumo : linhasResumoComposicao(def.composicao)).forEach((linha) => {
      const li = document.createElement('li'); li.textContent = linha; linhas.appendChild(li);
    });
    card.appendChild(linhas);
    const visitas = document.createElement('div'); visitas.className = 'pacote-def-visitas';
    visitas.textContent = def.totalVisitas + ' visita(s) para agendar: '
      + (def.visitas || []).map((v) => v.rotulo + (v.duracaoMin > 120 ? ' (3h30)' : '')).join(' · ')
      + ' · validade de ' + def.validadeDias + ' dias · sessões a partir de ' + def.espacamentoMinDias + ' dias uma da outra';
    card.appendChild(visitas);
    const precos = document.createElement('div'); precos.className = 'pacote-def-precos';
    const de = document.createElement('span'); de.className = 'pacote-preco-de'; de.textContent = 'De ' + BRL(def.precoDe);
    const por = document.createElement('span'); por.className = 'pacote-preco-atual'; por.textContent = 'por ' + BRL(def.preco);
    precos.append(de, document.createTextNode(' '), por);
    if (def.economia > 0) {
      const economia = document.createElement('span'); economia.className = 'pacote-economia';
      economia.innerHTML = 'Horário garantido &middot; economiza <strong>' + BRL(def.economia) + '</strong>';
      precos.appendChild(economia);
    }
    card.appendChild(precos);
    const inativos = (def.sessoes || []).filter((s) => {
      const sv = PACOTES_SERVICOS.find((x) => x.id === s.servicoId);
      return sv && !sv.ativo;
    });
    if (inativos.length) {
      const aviso = document.createElement('p'); aviso.className = 'pacote-def-aviso';
      aviso.textContent = '⚠️ Este pacote usa procedimento desativado (' + inativos.map((s) => s.servicoNome).join(', ') + '), então ele não aparece para as clientes até você ajustar a composição ou reativar o procedimento.';
      card.appendChild(aviso);
    }
    const acoes = document.createElement('div'); acoes.className = 'agenda-card-actions';
    const editar = document.createElement('button'); editar.type = 'button'; editar.className = 'sec'; editar.textContent = 'Editar';
    editar.onclick = () => preencherFormPacoteDef(def);
    const duplicar = document.createElement('button'); duplicar.type = 'button'; duplicar.className = 'sec'; duplicar.textContent = 'Duplicar';
    duplicar.onclick = async () => {
      const r = await admin('package-def-duplicate', { id: def.id });
      $('pacote-def-msg').textContent = r.ok
        ? ' Pacote duplicado como "' + (r.definition ? r.definition.nome : def.nome + ' (cópia)') + '", desativado. Edite e ative quando estiver pronto. 💛'
        : ' ' + (r.error || 'Não foi possível duplicar.');
      if (r.ok) loadPacotes();
    };
    const alternar = document.createElement('button'); alternar.type = 'button'; alternar.className = 'sec';
    alternar.textContent = def.ativo ? 'Desativar' : 'Ativar';
    alternar.onclick = async () => {
      const r = await admin('package-def-save', { id: def.id, nome: def.nome, categoria: def.categoria, conteudo: def.conteudo,
        precoDe: def.precoDe, preco: def.preco, validadeDias: def.validadeDias, espacamentoMinDias: def.espacamentoMinDias,
        composicao: def.composicao, ativo: !def.ativo });
      $('pacote-def-msg').textContent = r.ok
        ? (def.ativo ? ' Pacote "' + def.nome + '" desativado: saiu do site das clientes.' : ' Pacote "' + def.nome + '" ativo de novo no site. 💛')
        : ' ' + (r.error || 'Não foi possível salvar.');
      if (r.ok) loadPacotes();
    };
    const remover = document.createElement('button'); remover.type = 'button'; remover.className = 'sec'; remover.textContent = 'Remover';
    remover.onclick = async () => {
      if (!confirm('Remover o pacote "' + def.nome + '" da venda? Ele some do site das clientes. Quem já comprou continua com o pacote dela normalmente, sem perder nenhuma sessão.')) return;
      const r = await admin('package-def-delete', { id: def.id });
      $('pacote-def-msg').textContent = r.ok ? ' Pacote "' + def.nome + '" removido da venda.' : ' ' + (r.error || 'Não foi possível remover.');
      if (r.ok) { if (editandoPacoteDef && editandoPacoteDef.id === def.id) limparFormPacoteDef(); loadPacotes(); }
    };
    acoes.append(editar, duplicar, alternar, remover);
    card.appendChild(acoes);
    box.appendChild(card);
  });
}
function wirePacotes() {
  const btn = $('pacote-manual-salvar');
  if (btn) btn.onclick = async () => {
    const msg = $('pacote-manual-msg');
    const r = await admin('package-create', {
      pacoteDefId: $('pacote-manual-def').value, nome: $('pacote-manual-nome').value,
      whatsapp: $('pacote-manual-whats').value, nascimento: $('pacote-manual-nasc').value,
      validadeInicio: $('pacote-manual-inicio').value, pagamento: $('pacote-manual-pag').value,
      pago: $('pacote-manual-pago').checked,
    });
    if (!r.ok) { msg.textContent = ' ' + (r.error || 'Não foi possível cadastrar.'); return; }
    msg.textContent = ' Pacote cadastrado! 💛 Os créditos já valem para ela agendar.';
    $('pacote-manual-nome').value = ''; $('pacote-manual-whats').value = ''; $('pacote-manual-nasc').value = '';
    loadPacotes(); loadClientes();
  };
  if ($('pacote-def-add-visita')) $('pacote-def-add-visita').onclick = () => montarLinhaVisitaPacote({ rotulo: 'Sessão', quantidade: 1, servicoIds: [] });
  if ($('pacote-def-usar-soma')) $('pacote-def-usar-soma').onclick = () => {
    const soma = somaAvulsosPacote(lerComposicaoPacote());
    if (soma > 0) { $('pacote-def-preco-de').value = soma; $('pacote-def-msg').textContent = ' Valor anterior preenchido com a soma das sessões avulsas: ' + BRL(soma) + '.'; }
    else $('pacote-def-msg').textContent = ' Marque os procedimentos da composição primeiro.';
  };
  if ($('pacote-def-cancelar')) $('pacote-def-cancelar').onclick = () => { limparFormPacoteDef(); $('pacote-def-msg').textContent = ''; };
  if ($('pacote-def-salvar')) $('pacote-def-salvar').onclick = async () => {
    const msg = $('pacote-def-msg');
    const nome = $('pacote-def-nome').value.trim();
    const composicao = lerComposicaoPacote();
    if (nome.length < 3) return (msg.textContent = ' Dê um nome para o pacote, por exemplo "Pacote Blindagem + Pé".');
    if (!composicao.length || composicao.some((l) => !l.servicoIds.length))
      return (msg.textContent = ' Monte a composição: cada visita precisa de pelo menos um procedimento marcado.');
    if (composicao.some((l) => !(l.quantidade >= 1 && l.quantidade <= 12)))
      return (msg.textContent = ' A quantidade de visitas de cada linha precisa ser de 1 a 12.');
    const precoDe = Number($('pacote-def-preco-de').value), preco = Number($('pacote-def-preco').value);
    if (!(precoDe > 0) || !(preco > 0)) return (msg.textContent = ' Informe o valor anterior (de) e o valor atual do pacote.');
    if (precoDe < preco) return (msg.textContent = ' O valor anterior (de) não pode ser menor que o valor atual.');
    const salvar = $('pacote-def-salvar');
    salvar.disabled = true;
    try {
      const r = await admin('package-def-save', {
        id: editandoPacoteDef ? editandoPacoteDef.id : '',
        nome,
        categoria: $('pacote-def-categoria').value.trim(),
        conteudo: $('pacote-def-conteudo').value.trim(),
        precoDe, preco,
        validadeDias: Number($('pacote-def-validade').value) || 40,
        espacamentoMinDias: $('pacote-def-espacamento').value === '' ? '' : Number($('pacote-def-espacamento').value),
        ativo: $('pacote-def-ativo').value === 'true',
        composicao,
      });
      if (!r.ok) { msg.textContent = ' ' + (r.error || 'Não foi possível salvar o pacote.'); return; }
      msg.textContent = ' Pacote "' + nome + '" salvo! 💛 Já está valendo no site das clientes (quem já comprou mantém o pacote da época da compra).';
      limparFormPacoteDef();
      loadPacotes();
    } finally { salvar.disabled = false; }
  };
}
async function loadDashboard() {
  const r = await admin('dashboard', {});
  if (!r.ok) return;
  $('dash-saudacao').textContent = 'Olá, Mirian';
  $('dash-data').textContent = r.dataExtenso + ' — resumo do seu studio.';
  $('dash-clientes').textContent = r.totalClientes;
  $('dash-hoje').textContent = r.agendamentosHoje;
  $('dash-fat-hoje').textContent = BRL(r.faturamentoHoje);
  $('dash-fat-mes').textContent = BRL(r.faturamentoMes);
  // Gráfico de barras só com HTML/CSS, nas cores do studio.
  const grafico = $('dash-grafico');
  grafico.innerHTML = '';
  const maximo = Math.max(...r.ultimos6Meses.map((m) => m.valor), 1);
  r.ultimos6Meses.forEach((m, i) => {
    const coluna = document.createElement('div');
    coluna.className = 'dash-bar-col';
    const valor = document.createElement('span');
    valor.className = 'dash-bar-value';
    valor.textContent = BRL(m.valor);
    const barra = document.createElement('div');
    barra.className = 'dash-bar' + (i === r.ultimos6Meses.length - 1 ? ' atual' : '');
    barra.style.height = Math.max(4, Math.round(m.valor / maximo * 100)) + '%';
    barra.title = m.rotulo + ': ' + BRL(m.valor);
    const rotulo = document.createElement('span');
    rotulo.className = 'dash-bar-label';
    rotulo.textContent = m.rotulo;
    coluna.appendChild(valor); coluna.appendChild(barra); coluna.appendChild(rotulo);
    grafico.appendChild(coluna);
  });
  // Agenda de hoje: horário, cliente, procedimento e selo de pagamento.
  const lista = $('dash-agenda-hoje');
  lista.innerHTML = '';
  if (!r.agendaHoje.length) { lista.innerHTML = '<p class="step-sub">Nenhum agendamento hoje. Aproveite o dia! 💛</p>'; return; }
  const seloClasse = { Pago: 'verde', 'Sinal pago': 'dourado', 'Pagar no dia': 'oliva', Pendente: 'verm', 'Pacote mensal': 'verde' };
  r.agendaHoje.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'ag-dia-card';
    const head = document.createElement('div');
    head.className = 'ag-dia-head';
    const nm = document.createElement('b'); nm.textContent = b.nome;
    const hora = document.createElement('span'); hora.className = 'ag-dia-hora'; hora.textContent = b.hora;
    head.appendChild(nm); head.appendChild(hora);
    card.appendChild(head);
    const info = document.createElement('div');
    info.className = 'ag-dia-info';
    info.textContent = b.servico + (b.duracaoMin > 120 ? ' · mão + pé, 3h30 a 4h (até ' + (b.fim || '') + ')' : '') + ' ';
    const seloDoPacote = seloPacote(b);
    if (seloDoPacote) { info.appendChild(seloDoPacote); info.appendChild(document.createTextNode(' ')); }
    const selo = document.createElement('span');
    selo.className = 'badge ' + (seloClasse[b.statusPagamento] || 'oliva');
    selo.textContent = b.statusPagamento;
    info.appendChild(selo);
    if (b.cupomCodigo) {
      const seloCupom = document.createElement('span');
      seloCupom.className = 'badge dourado';
      seloCupom.textContent = 'Cupom ' + b.cupomCodigo + ' (-' + b.cupomPercentual + '%)';
      info.appendChild(document.createTextNode(' '));
      info.appendChild(seloCupom);
    }
    card.appendChild(info);
    lista.appendChild(card);
  });
}

async function loadAgenda() {
  const month = $('mes-agenda').value || monthNow(); $('mes-agenda').value = month;
  // Nome do mês, ex.: "dezembro de 2026".
  const [ano, mes] = month.split('-').map(Number);
  $('mes-agenda-nome').textContent = MESES_PT[mes - 1] + ' de ' + ano;
  const r = await admin('bookings', { month });
  if (!r.ok) return;
  const lista = $('lista-agenda');
  lista.innerHTML = '';
  const n = r.bookings.length;
  $('agenda-resumo').textContent = n === 0 ? '' : n + (n === 1 ? ' agendamento em ' : ' agendamentos em ') + MESES_PT[mes - 1] + ' de ' + ano + '.';
  if (!n) { lista.innerHTML = '<p>Nenhum agendamento neste mês.</p>'; return; }
  // Cada agendamento no seu próprio cartão, organizado, com todos os
  // dados da cliente — em vez de uma linha solta de texto.
  r.bookings.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'agenda-card';
    // Cabeçalho: nome da cliente + selos.
    const head = document.createElement('div');
    head.className = 'agenda-card-head';
    const nome = document.createElement('span');
    nome.className = 'agenda-card-name';
    nome.textContent = b.nome;
    head.appendChild(nome);
    const selos = document.createElement('span');
    selos.className = 'agenda-card-badges';
    // Sem selo de aniversário aqui: aniversário só aparece no dia do
    // aniversário de verdade, na aba Clientes.
    const seloPago = document.createElement('span');
    seloPago.className = 'badge ' + (b.pago ? 'verde' : 'verm');
    seloPago.textContent = b.pago ? 'Pago' : 'Não pago';
    const seloDoPacote = seloPacote(b);
    if (seloDoPacote) selos.appendChild(seloDoPacote);
    selos.appendChild(seloPago);
    if (b.cupomCodigo) {
      const seloCupom = document.createElement('span');
      seloCupom.className = 'badge dourado';
      seloCupom.textContent = 'Cupom ' + b.cupomCodigo + ' (-' + b.cupomPercentual + '%)';
      selos.appendChild(seloCupom);
    }
    if (!b.eventId) {
      const semEv = document.createElement('span');
      semEv.className = 'badge verm';
      semEv.textContent = 'Sem evento na agenda';
      selos.appendChild(semEv);
    }
    head.appendChild(selos);
    card.appendChild(head);
    // Linhas com rótulo: procedimento, dia, horário, pagamento, valor,
    // WhatsApp e data de nascimento.
    const linhas = document.createElement('div');
    linhas.className = 'agenda-card-rows';
    const addLinha = (rotulo, valor) => {
      const row = document.createElement('div');
      row.className = 'agenda-row';
      const rot = document.createElement('span');
      rot.className = 'agenda-row-label';
      rot.textContent = rotulo;
      const val = document.createElement('span');
      val.className = 'agenda-row-value';
      val.textContent = valor;
      row.appendChild(rot); row.appendChild(val);
      linhas.appendChild(row);
    };
    addLinha('Procedimento', b.servico);
    if (b.pacoteId || b.pacoteNome) addLinha('Pacote mensal', linhaPacote(b));
    addLinha('Dia', fmtDataBR(b.data));
    addLinha('Horário', b.hora + (b.duracaoMin > 120 ? ' às ' + (b.fim || '') + ' (mão + pé, cerca de 3h30 a 4h)' : ''));
    const pagTxt = PAG_LABEL[b.pagamento] || 'Pagamento a combinar';
    addLinha('Pagamento', b.pagamento === 'pacote_credito' ? 'Pacote mensal — já pago (nada a cobrar nesta sessão)'
      : b.pacoteTipo === 'compra' ? pagTxt + ' — ' + BRL(b.valorAgora) + ' pelo pacote inteiro (todas as sessões)'
      : b.pagamento === 'pagar_no_dia' ? pagTxt + ' — ' + BRL(b.preco) : pagTxt + ' — ' + BRL(b.valorAgora) + ' agora (total ' + BRL(b.preco) + ')');
    if (b.cupomCodigo) addLinha('Cupom', b.cupomCodigo + ' (-' + b.cupomPercentual + '%): de ' + BRL(b.valorOriginal || b.preco) + ' por ' + BRL(b.preco) + ' (desconto de ' + BRL(b.descontoCupom || 0) + ')');
    addLinha('WhatsApp', fmtWhatsBR(b.whatsapp));
    if (b.nascimento) addLinha('Data de nascimento', fmtDataBR(b.nascimento));
    card.appendChild(linhas);
    // Botão verde de WhatsApp para falar com a cliente.
    const wa = document.createElement('a');
    wa.href = waLink(b.whatsapp, `Olá, ${String(b.nome).split(' ')[0]}! Aqui é a Mirian Ramos Nail Design. Seu agendamento de ${b.servico} está marcado para ${fmtDataBR(b.data)} às ${b.hora}.`);
    wa.target = '_blank';
    wa.innerHTML = '<button class="btn-verde">WhatsApp da cliente</button>';
    card.appendChild(wa);
    // Ações de sempre, agora dentro do cartão.
    const acoes = document.createElement('div');
    acoes.className = 'agenda-card-actions';
    const pago = document.createElement('button'); pago.className = 'sec'; pago.textContent = b.pago ? 'Marcar como não pago' : 'Marcar como pago';
    pago.onclick = async () => { await admin('mark-paid', { bookingId: b.id, pago: !b.pago }); loadAgenda(); loadAgendaCal(); };
    const cal = document.createElement('button'); cal.className = 'sec'; cal.textContent = 'Criar evento na agenda';
    cal.onclick = async () => { const x = await admin('retry-calendar', { bookingId: b.id }); alert(x.ok ? 'Evento criado.' : 'Não foi possível criar o evento. Confira a configuração do Google Agenda.'); loadAgenda(); loadAgendaCal(); };
    const remarcar = document.createElement('button'); remarcar.className = 'sec'; remarcar.textContent = 'Trocar dia/hora';
    remarcar.onclick = async () => {
      const novaData = prompt('Novo dia (AAAA-MM-DD):', b.data);
      if (!novaData) return;
      const novaHora = prompt('Novo horário (HH:MM):', b.hora);
      if (!novaHora) return;
      const r = await admin('reschedule-booking', { bookingId: b.id, data: novaData.trim(), hora: novaHora.trim() });
      if (!r.ok) alert(r.error || 'Não foi possível trocar.');
      loadAgenda(); loadAgendaCal(); loadPacotes();
    };
    const canc = document.createElement('button'); canc.className = 'sec'; canc.textContent = 'Cancelar';
    canc.onclick = async () => { if (confirm(b.pacoteId ? 'Cancelar esta sessão e liberar o horário? O crédito volta para a cliente remarcar dentro da validade do pacote.' : 'Cancelar esta reserva e liberar o horário?')) { await admin('cancel-booking', { bookingId: b.id }); loadAgenda(); loadAgendaCal(); loadPacotes(); } };
    const apagar = document.createElement('button'); apagar.className = 'sec'; apagar.textContent = 'Apagar dados';
    apagar.onclick = async () => { if (confirm('Apagar esta reserva de verdade? Os dados da cliente somem do sistema e o horário é liberado.')) { await admin('delete-booking', { bookingId: b.id }); loadAgenda(); loadAgendaCal(); } };
    acoes.append(pago, remarcar, cal, canc, apagar);
    card.appendChild(acoes);
    lista.appendChild(card);
  });
}
// ---------- Aba "Agenda": o calendário do mês ----------
// O mês num relance: cada dia mostra quantos agendamentos tem; dia
// bloqueado fica vermelho com ✕, dia sem atendimento cinza, e um pontinho rosa marca
// o dia do aniversário de alguma cliente. Tocar num dia mostra abaixo os
// agendamentos daquele dia, em cartões compactos. A lista completa fica
// na aba Agendamentos.
let agCalCursor = new Date();
let agCalDia = bloqHoje();
let agCalBookings = [];
let CLIENTES_CACHE = [];
async function loadAgendaCal() {
  const month = agCalCursor.getFullYear() + '-' + String(agCalCursor.getMonth() + 1).padStart(2, '0');
  const r = await admin('bookings', { month });
  agCalBookings = r.ok ? r.bookings : [];
  renderAgendaCal();
}
function renderAgendaCal() {
  const cal = $('ag-cal'); if (!cal) return;
  $('ag-cal-mes').textContent = MESES_PT[agCalCursor.getMonth()] + ' de ' + agCalCursor.getFullYear();
  cal.innerHTML = '';
  ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach((d) => { const s = document.createElement('div'); s.className = 'dow'; s.textContent = d; cal.appendChild(s); });
  const first = new Date(agCalCursor.getFullYear(), agCalCursor.getMonth(), 1).getDay();
  for (let i = 0; i < first; i++) { const blank = document.createElement('div'); blank.className = 'cal-blank'; cal.appendChild(blank); }
  const daysInMonth = new Date(agCalCursor.getFullYear(), agCalCursor.getMonth() + 1, 0).getDate();
  const porDia = {};
  agCalBookings.forEach((b) => { (porDia[b.data] = porDia[b.data] || []).push(b); });
  const anivPorDia = {};
  CLIENTES_CACHE.forEach((c) => { if (!c.nascimento) return; const parts = c.nascimento.split('-'); anivPorDia[parts[1] + '-' + parts[2]] = true; });
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = bloqIso(agCalCursor.getFullYear(), agCalCursor.getMonth(), d);
    const n = (porDia[iso] || []).length;
    const bloqueado = bloqLista.includes(iso);
    const domingo = horariosAdmin(iso).length === 0; // sem atendimento naquele dia
    const aniv = !!anivPorDia[String(agCalCursor.getMonth() + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dia' + (agCalDia === iso ? ' sel' : '') + (bloqueado ? ' bloqueado' : '') + (domingo ? ' ag-dom' : '') + (n ? ' ag-tem' : '');
    btn.textContent = d;
    if (n) { const ct = document.createElement('span'); ct.className = 'ag-count'; ct.textContent = n; btn.appendChild(ct); }
    if (aniv) { const dot = document.createElement('span'); dot.className = 'ag-aniv'; dot.title = 'Aniversário de cliente'; btn.appendChild(dot); }
    btn.title = bloqueado ? 'Dia bloqueado' : domingo ? 'Fechado — sem atendimento neste dia' : n ? n + (n === 1 ? ' agendamento' : ' agendamentos') : 'Sem agendamentos';
    btn.onclick = () => { agCalDia = iso; renderAgendaCal(); };
    cal.appendChild(btn);
  }
  // Agendamentos do dia selecionado, em cartões compactos.
  const titulo = $('ag-dia-titulo');
  const lista = $('ag-dia-lista');
  const doDia = (porDia[agCalDia] || []).slice().sort((a, b) => a.hora.localeCompare(b.hora));
  titulo.textContent = fmtDataBR(agCalDia) + (doDia.length ? ' — ' + doDia.length + (doDia.length === 1 ? ' agendamento' : ' agendamentos') : ' — sem agendamentos');
  lista.innerHTML = '';
  if (!doDia.length) { lista.innerHTML = '<p class="step-sub">Nenhum agendamento neste dia.</p>'; return; }
  doDia.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'ag-dia-card';
    const head = document.createElement('div');
    head.className = 'ag-dia-head';
    const nm = document.createElement('b'); nm.textContent = b.nome;
    const hora = document.createElement('span'); hora.className = 'ag-dia-hora'; hora.textContent = b.hora;
    head.appendChild(nm); head.appendChild(hora);
    card.appendChild(head);
    const info = document.createElement('div');
    info.className = 'ag-dia-info';
    info.textContent = b.servico + (b.duracaoMin > 120 ? ' · mão + pé, 3h30 a 4h (até ' + (b.fim || '') + ')' : '') + ' — ' + (PAG_LABEL[b.pagamento] || 'Pagamento a combinar') + ' — ' + (b.pago ? 'Pago' : 'Não pago') + (b.cupomCodigo ? ' — Cupom ' + b.cupomCodigo + ' (-' + b.cupomPercentual + '%)' : '') + ' ';
    const seloDoPacote = seloPacote(b);
    if (seloDoPacote) info.appendChild(seloDoPacote);
    card.appendChild(info);
    lista.appendChild(card);
  });
}
async function loadBloqueados() {
  const r = await admin('blocked-dates', {}); if (!r.ok) return;
  bloqLista = r.blocked || [];
  renderBloqCal();
  if ($('ag-cal')) renderAgendaCal();
  $('lista-bloqueados').innerHTML = '';
  if (!bloqLista.length) { $('lista-bloqueados').innerHTML = '<p>Nenhum dia bloqueado.</p>'; return; }
  bloqLista.forEach((iso) => {
    const div = document.createElement('div');
    div.textContent = iso.split('-').reverse().join('/') + ' ';
    const b = document.createElement('button'); b.className = 'sec'; b.textContent = 'Desbloquear';
    b.onclick = async () => { await admin('unblock-date', { data: iso }); bloqSelecionados.delete(iso); loadBloqueados(); };
    div.appendChild(b); $('lista-bloqueados').appendChild(div);
  });
}
async function loadClientes() {
  const r = await admin('clients', {}); if (!r.ok) return;
  CLIENTES_CACHE = r.clients;
  $('lista-clientes').innerHTML = r.clients.length ? '' : '<p>Nenhuma cliente ainda.</p>';
  // Uma cliente por cartão, só com os dados dela — nunca a lista de
  // agendamentos (os agendamentos ficam na aba Agendamentos). As clientes
  // de teste que aparecem aqui (ex.: "Teste Xodó Silva") vêm dos
  // agendamentos de teste e são dados esperados, não um erro.
  r.clients.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'agenda-card';
    const head = document.createElement('div');
    head.className = 'agenda-card-head';
    const nome = document.createElement('span');
    nome.className = 'agenda-card-name';
    nome.textContent = c.nome;
    head.appendChild(nome);
    const selos = document.createElement('span');
    selos.className = 'agenda-card-badges';
    const addSelo = (classe, texto) => { const s = document.createElement('span'); s.className = 'badge ' + classe; s.textContent = texto; selos.appendChild(s); };
    if (c.aniversarioHoje) addSelo('rosa', '🎂 Aniversário');
    if (c.manutencaoAtrasada) addSelo('verm', 'Manutenção em atraso');
    else if (c.manutencaoChegando) addSelo('oliva', 'Manutenção chegando');
    if (c.fidelizada) addSelo('verde', 'Fidelizada');
    head.appendChild(selos);
    div.appendChild(head);
    const linhas = document.createElement('div');
    linhas.className = 'agenda-card-rows';
    const addLinha = (rotulo, valor) => {
      const row = document.createElement('div');
      row.className = 'agenda-row';
      const rot = document.createElement('span'); rot.className = 'agenda-row-label'; rot.textContent = rotulo;
      const val = document.createElement('span'); val.className = 'agenda-row-value'; val.textContent = valor;
      row.appendChild(rot); row.appendChild(val);
      linhas.appendChild(row);
    };
    addLinha('WhatsApp', fmtWhatsBR(c.whatsapp));
    if (c.nascimento) addLinha('Data de nascimento', fmtDataBR(c.nascimento));
    // "Último" só conta o que já aconteceu; se ela só tem agendamento
    // futuro, mostra o próximo — nunca "há -49 dia(s)".
    const ultimoTxt = c.ultimoServico ? c.ultimoServico + ' — há ' + c.diasDesdeUltima + ' dia(s)'
      : c.proximoServico ? 'Próximo: ' + c.proximoServico + ' em ' + c.proximoEmDias + ' dia(s)' : '—';
    addLinha('Último procedimento', ultimoTxt);
    if (c.ultimoCupom) addLinha('Veio pelo cupom', c.ultimoCupom);
    (c.pacotes || []).forEach((pacote) => addLinha('💛 Pacote mensal', pacote.nome + ' — ' + (pacote.pago ? 'já pago' : 'aguardando pagamento') + ' · restam ' + pacote.restantes + ' sessão(ões) · validade até ' + fmtDataBR(pacote.validadeFim)));
    addLinha('Fidelidade', c.manutencoes === 0 ? 'Ainda sem manutenções'
      : c.manutencoes + ' de 8 manutenções — faltam ' + c.manutencoesParaGratis + ' para ganhar 1 grátis' + (c.manutencoesGratis ? ' (' + c.manutencoesGratis + ' grátis já ganha(s))' : ''));
    div.appendChild(linhas);
    // Mensagens e opções ficam escondidas atrás de um botão só, para o
    // cartão não ficar cheio de botões. Começa fechado.
    const toggle = document.createElement('button');
    toggle.className = 'sec'; toggle.type = 'button';
    toggle.textContent = 'Mensagens e opções ▸';
    const acoes = document.createElement('div');
    acoes.className = 'agenda-card-actions cliente-opcoes hidden';
    const mk = (txt, msg) => { const a = document.createElement('a'); a.href = waLink(c.whatsapp, msg); a.target = '_blank'; a.innerHTML = `<button class="sec">${txt}</button>`; return a; };
    const msgManut = c.diasDesdeUltima !== null
      ? `Olá, ${c.nome.split(' ')[0]}! Já faz ${c.diasDesdeUltima} dias do seu último procedimento. Que tal agendar sua manutenção? Mirian Ramos Nail Design`
      : `Olá, ${c.nome.split(' ')[0]}! Que tal agendar sua manutenção? Mirian Ramos Nail Design`;
    acoes.append(
      mk('Parabéns', `Parabéns pelo seu aniversário, ${c.nome.split(' ')[0]}! Que seu dia seja lindo! Beijos, Mirian Ramos Nail Design`),
      mk('Manutenção', msgManut),
      mk('Boas-vindas', `Olá, ${c.nome.split(' ')[0]}! Seja bem-vinda ao studio da Mirian Ramos Nail Design!`)
    );
    const apagarCliente = document.createElement('button'); apagarCliente.className = 'sec'; apagarCliente.textContent = 'Apagar dados da cliente (LGPD)';
    apagarCliente.onclick = async () => { if (confirm('Apagar TODOS os dados desta cliente (todas as reservas dela)? Isso não pode ser desfeito.')) { const r = await admin('delete-client', { nome: c.nome, nascimento: c.nascimento, whatsapp: c.whatsapp }); alert(r.ok ? `Apagadas ${r.apagados} reserva(s).` : 'Erro ao apagar.'); loadClientes(); loadAgenda(); loadAgendaCal(); } };
    acoes.appendChild(apagarCliente);
    toggle.onclick = () => { const escondido = acoes.classList.toggle('hidden'); toggle.textContent = escondido ? 'Mensagens e opções ▸' : 'Mensagens e opções ▾'; };
    div.appendChild(toggle);
    div.appendChild(acoes);
    $('lista-clientes').appendChild(div);
  });
  if ($('ag-cal')) renderAgendaCal();
}
async function loadRelatorio(per) {
  const r = await admin('report', { period: per }); if (!r.ok) return;
  $('relatorio').innerHTML = `<p><b>${r.total} agendamento(s)</b> no período.</p>` + Object.entries(r.porProcedimento).map(([k, v]) => `${k}: <b>${v}</b>`).join('<br>');
}
async function loadFinancas() {
  const month = $('mes-fin').value || monthNow(); $('mes-fin').value = month;
  const r = await admin('finance', { month }); if (!r.ok) return;
  $('financas').innerHTML = `<p>Atendimentos: <b>${r.atendimentos}</b> &bull; Bruto: <b>${BRL(r.totalBruto)}</b> &bull; Líquido: <b>${BRL(r.totalLiquido)}</b> &bull; Despesas do mês: <b>${BRL(r.totalDespesas)}</b>${r.totalDescontoCupom ? ' &bull; Desconto de cupons: <b>' + BRL(r.totalDescontoCupom) + '</b>' : ''}${r.totalDescontoPacote ? ' &bull; Economia dos pacotes: <b>' + BRL(r.totalDescontoPacote) + '</b>' : ''}</p>
  <p>Pools do mês — material ${BRL(r.pools.material)}, mimos ${BRL(r.pools.mimo)}, água/energia/internet ${BRL(r.pools.utilidades)} — divididos por ${r.atendimentos || 1} atendimento(s). Tempo dela: ${r.timePercent}%.</p>` +
    r.porReserva.map((x) => `${x.data} — ${x.cliente} — ${x.servico}${x.pacoteNome ? ' <span class="badge verde badge-pacote">💛 ' + x.pacoteNome + (x.pacoteTipo === 'credito' ? ' — sessão já paga no pacote' : ' — compra do pacote') + '</span>' : ''}${x.cupomCodigo ? ' (cupom ' + x.cupomCodigo + ' -' + x.cupomPercentual + '%, desconto de ' + BRL(x.descontoCupom) + ')' : ''}: bruto ${BRL(x.bruto)}, material ${BRL(x.material)}, mimo ${BRL(x.mimo)}, água/energia/internet ${BRL(x.utilidades)}, tempo ${BRL(x.tempo)}, <b>líquido ${BRL(x.liquido)}</b>${x.precisaReajuste ? ` <span class="badge verm">Precisa reajustar +${BRL(x.reajusteReais)} (+${x.reajustePct}%)</span>` : ''}`).join('<br>');
}
async function loadEstoque() {
  const r = await admin('stock', {}); if (!r.ok) return;
  $('lista-estoque').innerHTML = r.items.map((i) => `${i.produto} — ${BRL(i.valor)} — qtd: ${i.quantidade}${i.quantidade <= 2 ? ' <span class="badge verm">Repor material</span>' : ''}`).join('<br>') || '<p>Nenhum produto.</p>';
}
async function loadServicos() {
  const r = await admin('services', {}); if (!r.ok) return;
  $('lista-servicos').innerHTML = '';
  $('foto-svc').innerHTML = '';
  r.services.forEach((s) => {
    // Cada procedimento tem o seu próprio cartão: nome, preço, selos e
    // botões, em vez de uma linha solta numa lista.
    const div = document.createElement('div');
    div.className = 'svc-card';
    const info = document.createElement('div');
    info.className = 'svc-card-info';
    const nome = document.createElement('span');
    nome.className = 'svc-card-name';
    nome.textContent = s.nome;
    const preco = document.createElement('span');
    preco.className = 'svc-card-price';
    preco.textContent = BRL(s.preco);
    const selos = document.createElement('span');
    selos.className = 'svc-card-badges';
    const seloTipo = document.createElement('span');
    seloTipo.className = 'badge oliva';
    seloTipo.textContent = s.ehManutencao ? 'Manutenção' : 'Procedimento';
    const seloAtivo = document.createElement('span');
    seloAtivo.className = 'badge ' + (s.ativo ? 'verde' : 'verm');
    seloAtivo.textContent = s.ativo ? 'Ativo' : 'Inativo';
    selos.appendChild(seloTipo); selos.appendChild(seloAtivo);
    info.appendChild(nome); info.appendChild(preco); info.appendChild(selos);
    const acoes = document.createElement('div');
    acoes.className = 'svc-card-actions';
    const e = document.createElement('button'); e.className = 'sec'; e.textContent = 'Editar';
    e.onclick = () => {
      // Preenche o formulário com os valores atuais para a Mirian alterar
      // só o que quiser (por exemplo, só o preço) e salvar por cima.
      editandoServico = s;
      $('svc-nome').value = s.nome; $('svc-preco').value = s.preco; $('svc-manut').checked = !!s.ehManutencao;
      $('add-servico').textContent = 'Salvar alteração';
      $('cancelar-edicao').classList.remove('hidden');
      $('svc-preco').focus();
    };
    acoes.appendChild(e);
    const b = document.createElement('button'); b.className = 'sec'; b.textContent = s.ativo ? 'Desativar' : 'Reativar';
    b.onclick = async () => { await admin('service-save', { service: { ...s, ativo: !s.ativo } }); loadServicos(); };
    acoes.appendChild(b);
    div.appendChild(info); div.appendChild(acoes);
    $('lista-servicos').appendChild(div);
    const o = document.createElement('option'); o.value = s.id; o.textContent = s.nome; $('foto-svc').appendChild(o);
  });
}
// Mostra se o pagamento automático está ligado, sem nunca mostrar a chave.
function atualizarStatusInfinite(cfg) {
  const el = $('infinite-status'); if (!el) return;
  const tag = String(cfg.infiniteTag || '').trim();
  const temChave = !!cfg.infiniteApiKeySalva;
  el.textContent = tag && temChave
    ? 'Pagamento automático ligado para $' + tag + ' (chave salva ••••).'
    : temChave
      ? 'Chave salva (••••). Falta preencher a InfiniteTag para ligar.'
      : tag
        ? 'InfiniteTag salva ($' + tag + '). Falta colar a chave de API para ligar.'
        : 'Pagamento automático desligado. Preencha a InfiniteTag e a chave de API para ligar.';
  $('cfg-infinite-key').placeholder = temChave ? 'Chave já salva (••••) — cole outra só para trocar' : 'Cole a chave aqui';
  $('remover-infinite').classList.toggle('hidden', !temChave);
  // Último erro ao criar link de pagamento (diagnóstico, sem a chave):
  // ajuda a Mirian a ver o que a InfinitePay respondeu quando algo falha.
  const erroEl = $('infinite-erro');
  if (erroEl) {
    const erro = String(cfg.infiniteUltimoErro || '').trim();
    if (erro) {
      let quando = '';
      if (cfg.infiniteUltimoErroEm) {
        const d = new Date(cfg.infiniteUltimoErroEm);
        if (!isNaN(d)) quando = ' (' + d.toLocaleString('pt-BR', { timeZone: 'America/Cuiaba', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')';
      }
      erroEl.textContent = 'Último erro ao criar link de pagamento' + quando + ': ' + erro;
      erroEl.classList.remove('hidden');
    } else {
      erroEl.textContent = '';
      erroEl.classList.add('hidden');
    }
  }
}
// Mostra se o Pix dentro do site (Mercado Pago) está ligado, sem nunca
// mostrar o access token.
function atualizarStatusMP(cfg) {
  const el = $('mp-status'); if (!el) return;
  const temToken = !!cfg.mpAccessTokenSalvo;
  el.textContent = temToken
    ? 'Pix dentro do site ligado (token salvo ••••): QR Code e copia e cola no seu site, confirmação automática.'
    : 'Pix dentro do site desligado. Cole o access token do Mercado Pago para ligar.';
  $('cfg-mp-token').placeholder = temToken ? 'Token já salvo (••••) — cole outro só para trocar' : 'Cole o access token aqui';
  $('remover-mp').classList.toggle('hidden', !temToken);
  const erroEl = $('mp-erro');
  if (erroEl) {
    const erro = String(cfg.mpUltimoErro || '').trim();
    if (erro) {
      let quando = '';
      if (cfg.mpUltimoErroEm) {
        const d = new Date(cfg.mpUltimoErroEm);
        if (!isNaN(d)) quando = ' (' + d.toLocaleString('pt-BR', { timeZone: 'America/Cuiaba', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')';
      }
      erroEl.textContent = 'Último erro ao gerar o QR Code Pix' + quando + ': ' + erro;
      erroEl.classList.remove('hidden');
    } else {
      erroEl.textContent = '';
      erroEl.classList.add('hidden');
    }
  }
}
async function loadConfig() {
  const r = await admin('get-config', {}); if (!r.ok) return;
  $('cfg-start').value = r.config.startDate || ''; $('cfg-pix').value = r.config.pixKey || '';
  // Pagamento automático: a InfiniteTag aparece; a chave de API nunca
  // volta para a tela — só o aviso de que existe uma salva.
  $('cfg-infinite-tag').value = r.config.infiniteTag || '';
  $('cfg-infinite-key').value = '';
  atualizarStatusInfinite(r.config);
  // Pix dentro do site: o e-mail do studio aparece; o access token
  // nunca volta para a tela — só o aviso de que existe um salvo.
  $('cfg-mp-token').value = '';
  $('cfg-mp-email').value = r.config.mpPayerEmail || '';
  atualizarStatusMP(r.config);
  // WhatsApp de atendimento: o campo mostra o número formatado (com DDD),
  // e o campo de exibição mostra como ele aparece no site para as clientes.
  const _w = String(r.config.whatsapp || '').replace(/\D/g, '').replace(/^55/, '');
  $('cfg-whats').value = _w.length === 11 ? '(' + _w.slice(0, 2) + ') ' + _w.slice(2, 7) + '-' + _w.slice(7) : _w.length === 10 ? '(' + _w.slice(0, 2) + ') ' + _w.slice(2, 6) + '-' + _w.slice(6) : (r.config.whatsapp || '');
  $('cfg-whats-display').value = r.config.whatsappDisplay || '';
  $('cfg-tempo').value = r.config.timePercent ?? 15; $('cfg-cal').value = r.config.calendarId || '';
  $('cfg-festivo').value = String(!!r.config.festiveMode);
}
init();
