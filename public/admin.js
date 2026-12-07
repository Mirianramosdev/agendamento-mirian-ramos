// public/admin.js — área privada da Mirian.
// O token fica em sessionStorage (não em localStorage): ao sair da aba,
// a sessão expira e ela precisa da senha de novo.
const $ = (id) => document.getElementById(id);
const BRL = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const TOKEN_KEY = 'mirian-admin-token';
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
function enterApp() { $('login-card').classList.add('hidden'); $('app').classList.remove('hidden'); loadAgenda(); loadBloqueados(); loadClientes(); loadRelatorio('mes'); loadFinancas(); loadEstoque(); loadServicos(); loadConfig(); wire(); }
function wire() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    document.querySelectorAll('[id^="tab-"]').forEach((s) => s.classList.add('hidden'));
    $('tab-' + b.dataset.tab).classList.remove('hidden');
  });
  document.querySelectorAll('[data-per]').forEach((b) => b.onclick = () => {
    document.querySelectorAll('[data-per]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); loadRelatorio(b.dataset.per);
  });
  $('sair').onclick = async () => { await admin('logout', {}); sessionStorage.removeItem(TOKEN_KEY); location.reload(); };
  $('mes-agenda').onchange = loadAgenda;
  $('mes-fin').onchange = loadFinancas;
  $('bloquear-dia').onclick = async () => {
    const data = $('bloq-data').value;
    if (!data) return ($('bloq-msg').textContent = 'Escolha um dia para bloquear.');
    const r = await admin('block-date', { data });
    $('bloq-msg').textContent = r.ok ? 'Dia bloqueado: nenhuma cliente consegue agendar nele.' : (r.error || 'Erro ao bloquear.');
    if (r.ok) { $('bloq-data').value = ''; loadBloqueados(); }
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
  // Auto-logout ao sair da aba (ela gosta dessa proteção).
  window.addEventListener('pagehide', () => { if (TOKEN) navigator.sendBeacon('/api/admin', JSON.stringify({ action: 'logout', token: TOKEN })); sessionStorage.removeItem(TOKEN_KEY); });
}
const monthNow = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

async function loadAgenda() {
  const month = $('mes-agenda').value || monthNow(); $('mes-agenda').value = month;
  const r = await admin('bookings', { month });
  if (!r.ok) return;
  $('lista-agenda').innerHTML = r.bookings.length ? '' : '<p>Nenhum agendamento neste mês.</p>';
  r.bookings.forEach((b) => {
    const div = document.createElement('div');
    div.innerHTML = `<b>${b.data.split('-').reverse().join('/')} ${b.hora}</b> — ${b.servico} — ${b.nome} (${b.whatsapp}) — ${BRL(b.preco)} — ${b.pagamento === 'pix_sinal' ? 'Sinal 50%' : b.pagamento === 'pix_integral' ? 'Pix integral' : 'Pagar no dia'} — ${b.pago ? 'Pago' : 'Não pago'} ${b.eventId ? '' : ' <span class="badge verm">Sem evento na agenda</span>'}`;
    const pago = document.createElement('button'); pago.className = 'sec'; pago.textContent = b.pago ? 'Marcar como não pago' : 'Marcar como pago';
    pago.onclick = async () => { await admin('mark-paid', { bookingId: b.id, pago: !b.pago }); loadAgenda(); };
    const cal = document.createElement('button'); cal.className = 'sec'; cal.textContent = 'Criar evento na agenda';
    cal.onclick = async () => { const x = await admin('retry-calendar', { bookingId: b.id }); alert(x.ok ? 'Evento criado.' : 'Não foi possível criar o evento. Confira a configuração do Google Agenda.'); loadAgenda(); };
    const canc = document.createElement('button'); canc.className = 'sec'; canc.textContent = 'Cancelar';
    canc.onclick = async () => { if (confirm('Cancelar esta reserva e liberar o horário?')) { await admin('cancel-booking', { bookingId: b.id }); loadAgenda(); } };
    const apagar = document.createElement('button'); apagar.className = 'sec'; apagar.textContent = 'Apagar dados';
    apagar.onclick = async () => { if (confirm('Apagar esta reserva de verdade? Os dados da cliente somem do sistema e o horário é liberado.')) { await admin('delete-booking', { bookingId: b.id }); loadAgenda(); } };
    div.append(pago, cal, canc, apagar); $('lista-agenda').appendChild(div);
  });
}
async function loadBloqueados() {
  const r = await admin('blocked-dates', {}); if (!r.ok) return;
  $('lista-bloqueados').innerHTML = '';
  if (!r.blocked.length) { $('lista-bloqueados').innerHTML = '<p>Nenhum dia bloqueado.</p>'; return; }
  r.blocked.forEach((iso) => {
    const div = document.createElement('div');
    div.textContent = iso.split('-').reverse().join('/') + ' ';
    const b = document.createElement('button'); b.className = 'sec'; b.textContent = 'Desbloquear';
    b.onclick = async () => { await admin('unblock-date', { data: iso }); loadBloqueados(); };
    div.appendChild(b); $('lista-bloqueados').appendChild(div);
  });
}
async function loadClientes() {
  const r = await admin('clients', {}); if (!r.ok) return;
  $('lista-clientes').innerHTML = r.clients.length ? '' : '<p>Nenhuma cliente ainda.</p>';
  r.clients.forEach((c) => {
    const div = document.createElement('div');
    div.innerHTML = `<b>${c.nome}</b> ${c.aniversarioHoje ? '<span class="badge rosa">Aniversário</span>' : ''} ${c.manutencaoAtrasada ? '<span class="badge verm">Manutenção em atraso</span>' : ''} ${c.fidelizada ? '<span class="badge verde">Fidelizada</span>' : ''}<br>Último procedimento há ${c.diasDesdeUltima} dia(s) (${c.ultimoServico}) &bull; ${c.total} serviço(s), ${c.manutencoes} manutenção(ões) &bull; Faltam ${c.manutencoesParaGratis} manutenção(ões) para ganhar 1 grátis`;
    const mk = (txt, msg) => { const a = document.createElement('a'); a.href = waLink(c.whatsapp, msg); a.target = '_blank'; a.innerHTML = `<button class="sec">${txt}</button>`; return a; };
    div.append(
      mk('Parabéns', `Parabéns pelo seu aniversário, ${c.nome.split(' ')[0]}! Que seu dia seja lindo! Beijos, Mirian Ramos Nail Design`),
      mk('Manutenção', `Olá, ${c.nome.split(' ')[0]}! Já faz ${c.diasDesdeUltima} dias do seu último procedimento. Que tal agendar sua manutenção? Mirian Ramos Nail Design`),
      mk('Boas-vindas', `Olá, ${c.nome.split(' ')[0]}! Seja bem-vinda ao studio da Mirian Ramos Nail Design!`)
    );
    const apagarCliente = document.createElement('button'); apagarCliente.className = 'sec'; apagarCliente.textContent = 'Apagar dados da cliente (LGPD)';
    apagarCliente.onclick = async () => { if (confirm('Apagar TODOS os dados desta cliente (todas as reservas dela)? Isso não pode ser desfeito.')) { const r = await admin('delete-client', { nome: c.nome, nascimento: c.nascimento, whatsapp: c.whatsapp }); alert(r.ok ? `Apagadas ${r.apagados} reserva(s).` : 'Erro ao apagar.'); loadClientes(); loadAgenda(); } };
    div.appendChild(apagarCliente);
    $('lista-clientes').appendChild(div);
  });
}
async function loadRelatorio(per) {
  const r = await admin('report', { period: per }); if (!r.ok) return;
  $('relatorio').innerHTML = `<p><b>${r.total} agendamento(s)</b> no período.</p>` + Object.entries(r.porProcedimento).map(([k, v]) => `${k}: <b>${v}</b>`).join('<br>');
}
async function loadFinancas() {
  const month = $('mes-fin').value || monthNow(); $('mes-fin').value = month;
  const r = await admin('finance', { month }); if (!r.ok) return;
  $('financas').innerHTML = `<p>Atendimentos: <b>${r.atendimentos}</b> &bull; Bruto: <b>${BRL(r.totalBruto)}</b> &bull; Líquido: <b>${BRL(r.totalLiquido)}</b> &bull; Despesas do mês: <b>${BRL(r.totalDespesas)}</b></p>
  <p>Pools do mês — material ${BRL(r.pools.material)}, mimos ${BRL(r.pools.mimo)}, água/energia/internet ${BRL(r.pools.utilidades)} — divididos por ${r.atendimentos || 1} atendimento(s). Tempo dela: ${r.timePercent}%.</p>` +
    r.porReserva.map((x) => `${x.data} — ${x.cliente} — ${x.servico}: bruto ${BRL(x.bruto)}, material ${BRL(x.material)}, mimo ${BRL(x.mimo)}, água/energia/internet ${BRL(x.utilidades)}, tempo ${BRL(x.tempo)}, <b>líquido ${BRL(x.liquido)}</b>${x.precisaReajuste ? ` <span class="badge verm">Precisa reajustar +${BRL(x.reajusteReais)} (+${x.reajustePct}%)</span>` : ''}`).join('<br>');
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
async function loadConfig() {
  const r = await admin('get-config', {}); if (!r.ok) return;
  $('cfg-start').value = r.config.startDate || ''; $('cfg-pix').value = r.config.pixKey || '';
  // WhatsApp de atendimento: o campo mostra o número formatado (com DDD),
  // e o campo de exibição mostra como ele aparece no site para as clientes.
  const _w = String(r.config.whatsapp || '').replace(/\D/g, '').replace(/^55/, '');
  $('cfg-whats').value = _w.length === 11 ? '(' + _w.slice(0, 2) + ') ' + _w.slice(2, 7) + '-' + _w.slice(7) : _w.length === 10 ? '(' + _w.slice(0, 2) + ') ' + _w.slice(2, 6) + '-' + _w.slice(6) : (r.config.whatsapp || '');
  $('cfg-whats-display').value = r.config.whatsappDisplay || '';
  $('cfg-tempo').value = r.config.timePercent ?? 15; $('cfg-cal').value = r.config.calendarId || '';
  $('cfg-festivo').value = String(!!r.config.festiveMode);
}
init();
