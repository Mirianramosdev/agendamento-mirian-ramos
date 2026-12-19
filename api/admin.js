// api/admin.js — API privada da Mirian (tudo exige token de sessão, menos
// status / criar-senha-no-primeiro-acesso / login).
// POST { action, token?, ... }
// Ações: status, create-password, login, logout, dashboard, bookings,
// blocked-dates, block-date, unblock-date, get-schedule, set-schedule,
// set-schedule-exception, delete-schedule-exception, coupons, coupon-save,
// coupon-delete, packages, package-def-save, package-def-duplicate,
// package-def-delete, package-create,
// package-mark-paid, package-cancel, package-adjust, mark-paid,
// cancel-booking, delete-booking, delete-client, retry-calendar, admin-book,
// clients, report, finance, add-expense, expenses, stock, stock-save, stock-delete,
// services, service-save, get-config, set-config, set-infinitepay,
// remove-infinitepay-key, test-infinitepay, set-mercadopago,
// remove-mercadopago-token, test-mercadopago, upload-photo
// GET ?action=status -> { hasPassword }
const L = require('./_lib');
const { put } = require('@vercel/blob');

async function clients_() {
  const bookings = (await L.listBookings()).filter((b) => !b.cancelado);
  const hoje = L.todayStr();
  const map = {};
  for (const b of bookings) {
    const key = L.normName(b.nome) + '|' + b.nascimento + '|' + L.normPhone(b.whatsapp);
    const c = map[key] || { nome: b.nome, whatsapp: b.whatsapp, nascimento: b.nascimento, total: 0, manutencoes: 0, ultima: '', ultimoServico: '', proxima: '', proximoServico: '', ultimoCupom: '', ultimoCupomData: '' };
    c.total++;
    // Último cupom que ela usou: a Mirian sabe de qual promoção a
    // cliente veio (ex.: o cupom divulgado no Instagram).
    if (b.cupomCodigo && b.data >= c.ultimoCupomData) { c.ultimoCupom = b.cupomCodigo; c.ultimoCupomData = b.data; }
    const svc = await L.getService(b.servicoId);
    if (svc && svc.ehManutencao) c.manutencoes++;
    // "Último" só conta o que já aconteceu; o que ainda vai acontecer é
    // "próximo" — nunca "há -49 dia(s)".
    if (b.data <= hoje) {
      if (!c.ultima || b.data > c.ultima) { c.ultima = b.data; c.ultimoServico = b.servico; }
    } else if (!c.proxima || b.data < c.proxima) {
      c.proxima = b.data; c.proximoServico = b.servico;
    }
    map[key] = c;
  }
  // Pacotes mensais da cliente (ativos com crédito), para ela ver na
  // aba Clientes sem precisar abrir a aba Pacotes.
  for (const pacote of await L.listPackages()) {
    if (pacote.cancelado) continue;
    const c = map[pacote.identidade] || { nome: pacote.clienteNome, whatsapp: pacote.whatsapp, nascimento: pacote.nascimento, total: 0, manutencoes: 0, ultima: '', ultimoServico: '', proxima: '', proximoServico: '', ultimoCupom: '', ultimoCupomData: '' };
    c.pacotes = c.pacotes || [];
    c.pacotes.push({ id: pacote.id, nome: pacote.nome, status: pacote.status, restantesTotal: pacote.restantesTotal, validadeFim: pacote.validadeFim, pago: !!pacote.pago });
    map[pacote.identidade] = c;
  }
  const today = new Date();
  return Object.values(map).map((c) => {
    // diasDesdeUltima é null quando ela só tem agendamento futuro (ou
    // nenhum): nunca negativo. A manutenção em atraso só olha o último
    // procedimento que já aconteceu.
    const dias = c.ultima ? Math.floor((today - L.parseDate(c.ultima)) / 86400000) : null;
    const proximoEmDias = c.proxima ? Math.ceil((L.parseDate(c.proxima) - today) / 86400000) : null;
    const nasc = L.parseDate(c.nascimento);
    return { ...c, diasDesdeUltima: dias, proximoEmDias, aniversarioHoje: nasc.getMonth() === today.getMonth() && nasc.getDate() === today.getDate(),
      manutencaoAtrasada: dias !== null && dias > 20, manutencaoChegando: dias !== null && dias >= 15 && dias <= 20,
      fidelizada: c.total >= 3, manutencoesGratis: Math.floor(c.manutencoes / 8), manutencoesParaGratis: 8 - (c.manutencoes % 8) };
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function finance_(month) {
  const cfg = await L.getConfig();
  const month_ = month || L.monthKey(L.todayStr());
  const bookings = (await L.listBookings()).filter((b) => !b.cancelado && L.monthKey(b.data) === month_);
  const expIds = (await L.kv.smembers('expenses:ids')) || [];
  const exps = [];
  for (const id of expIds) { const e = await L.kv.get('expense:' + id); if (e && L.monthKey(e.data) === month_) exps.push(e); }
  const pool = { material: 0, mimo: 0, utilidades: 0 };
  exps.forEach((e) => { if (pool[e.categoria] !== undefined) pool[e.categoria] += e.valor; });
  const totalDespesas = exps.reduce((s, e) => s + e.valor, 0);
  const n = bookings.length || 1;
  const timePct = Number(cfg.timePercent || 15);
  const porReserva = bookings.map((b) => {
    // Bruto = valor da reserva já com o desconto do cupom (é o que a
    // cliente paga pelo procedimento); o desconto dado aparece à parte.
    const bruto = L.money(b.preco);
    const material = L.money(pool.material / n), mimo = L.money(pool.mimo / n), util = L.money(pool.utilidades / n);
    const tempo = L.money(bruto * timePct / 100);
    const liquido = L.money(bruto - material - mimo - util - tempo);
    return { id: b.id, data: b.data, cliente: b.nome, servico: b.servico, bruto, valorOriginal: L.money(b.valorOriginal || b.preco), descontoCupom: L.money(b.descontoCupom || 0), cupomCodigo: b.cupomCodigo || '', cupomPercentual: b.cupomPercentual || 0, pacoteNome: b.pacoteNome || '', pacoteTipo: b.pacoteTipo || '', descontoPacote: L.money(b.descontoPacote || 0), material, mimo, utilidades: util, tempo, liquido,
      precisaReajuste: liquido <= 0, reajusteReais: liquido <= 0 ? L.money(Math.abs(liquido) + 1) : 0,
      reajustePct: liquido <= 0 && bruto > 0 ? L.money((Math.abs(liquido) + 1) / bruto * 100) : 0 };
  });
  return { ok: true, month: month_, atendimentos: bookings.length, pools: pool, totalDespesas: L.money(totalDespesas),
    totalBruto: L.money(porReserva.reduce((s, r) => s + r.bruto, 0)), totalLiquido: L.money(porReserva.reduce((s, r) => s + r.liquido, 0)),
    totalDescontoCupom: L.money(porReserva.reduce((s, r) => s + r.descontoCupom, 0)),
    totalDescontoPacote: L.money(porReserva.reduce((s, r) => s + r.descontoPacote, 0)),
    timePercent: timePct, porReserva };
}

module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') return L.send(res, 200, { ok: true, hasPassword: await L.adminHasPassword() });
    const body = L.readBody(req);
    const action = body.action;

    if (action === 'create-password') return L.send(res, 200, await L.adminCreatePassword(body.senha));
    if (action === 'login') return L.send(res, 200, await L.adminLogin(body.senha));
    if (action === 'logout') return L.send(res, 200, await L.adminLogout(body.token));

    // --- daqui em diante, tudo exige sessão válida ---
    const token = body.token || L.authFromReq(req);
    if (!(await L.adminAutenticado(token))) return L.send(res, 401, { ok: false, error: 'Sessão expirada. Entre de novo.' });
    const cfg = await L.getConfig();

    // Dashboard: tela inicial da área dela (resumo do dia e do mês,
    // faturamento recebido dos últimos 6 meses e a agenda de hoje).
    if (action === 'dashboard') return L.send(res, 200, await L.dashboardData());
    if (action === 'bookings') {
      let list = await L.listBookings();
      if (body.month) list = list.filter((b) => L.monthKey(b.data) === body.month);
      return L.send(res, 200, { ok: true, bookings: list });
    }
    // Agendamento manual feito pela Mirian (cliente que pediu no WhatsApp
    // ou pessoalmente e não sabe usar o site): cria a reserva exatamente
    // como a pública — mesmas validações, mesmo bloqueio atômico do horário,
    // mesmo cálculo de preço e mesma tentativa de evento no Google Agenda.
    // body: { servicoId, data, hora, nome, whatsapp, nascimento, pagamento, pago? }
    if (action === 'admin-book') {
      const svc = await L.getService(String(body.servicoId || ''));
      if (!svc || !svc.ativo) return L.send(res, 400, { ok: false, error: 'Serviço inválido ou indisponível.' });
      const comprarPacote = !!(body.comprarPacote || body.pacoteDefId);
      const usarPacote = !comprarPacote && !!(body.usarPacote || body.pagamento === 'pacote_credito');
      const defPacote = comprarPacote ? (cfg.packages || []).find((x) => x.id === String(body.pacoteDefId || body.comprarPacote || '') && x.ativo) : null;
      if (comprarPacote && !defPacote) return L.send(res, 400, { ok: false, error: 'Pacote mensal inválido ou indisponível.' });
      if (comprarPacote) {
        const servicosAtivos = new Set((await L.listServices()).filter((x) => x.ativo).map((x) => x.id));
        if (!(defPacote.sessoes || []).every((sessao) => servicosAtivos.has(sessao.servicoId)))
          return L.send(res, 400, { ok: false, error: 'Este pacote está temporariamente indisponível. Escolha outro pacote ou fale com a Mirian no WhatsApp.' });
      }
      if (comprarPacote && defPacote.primeiraSessaoServicoId !== svc.id)
        return L.send(res, 400, { ok: false, error: 'A primeira sessão deste pacote é ' + defPacote.sessoes[0].servicoNome + '.' });
      if (comprarPacote && !['pix_integral', 'cartao_integral'].includes(body.pagamento))
        return L.send(res, 400, { ok: false, error: 'O pacote mensal é pago adiantado, no Pix integral ou no cartão de crédito.' });
      if ((comprarPacote || usarPacote) && L.normalizarCodigoCupom(body.cupomCodigo))
        return L.send(res, 400, { ok: false, error: 'Cupom de desconto não acumula com pacote mensal. Apague o código para continuar.' });
      if (cfg.festiveMode && body.pagamento === 'pagar_no_dia')
        return L.send(res, 400, { ok: false, error: 'No modo festivo, a reserva é com pagamento antecipado (Pix sinal de 50%, Pix integral ou cartão de crédito).' });
      if (!usarPacote && !['pix_sinal', 'pix_integral', 'cartao_integral', 'pagar_no_dia'].includes(body.pagamento))
        return L.send(res, 400, { ok: false, error: 'Forma de pagamento inválida.' });
      const nome = String(body.nome || '').trim();
      const whats = L.normPhone(body.whatsapp);
      const nasc = String(body.nascimento || '');
      if (nome.split(/\s+/).length < 2) return L.send(res, 400, { ok: false, error: 'Informe o nome completo.' });
      if (whats.length < 10 || whats.length > 11) return L.send(res, 400, { ok: false, error: 'WhatsApp inválido.' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc)) return L.send(res, 400, { ok: false, error: 'Informe a data de nascimento.' });
      const data = String(body.data || ''), hora = String(body.hora || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return L.send(res, 400, { ok: false, error: 'Data inválida.' });
      if (data < L.cuiabaTodayStr()) return L.send(res, 400, { ok: false, error: 'Essa data já passou.' });
      if (data < cfg.startDate) return L.send(res, 400, { ok: false, error: 'Os atendimentos começam em ' + cfg.startDate + '.' });
      if (await L.isBlockedDate(data)) return L.send(res, 400, { ok: false, error: 'Esse dia está indisponível — a Mirian não atende nessa data. Escolha outro dia.' });
      // Mesma regra da página da cliente: só horário de atendimento
      // daquele dia (semana padrão ou dia especial dela).
      if (!L.horariosDoDia(cfg, data).includes(hora))
        return L.send(res, 400, { ok: false, error: 'Horário indisponível nesse dia. Se quiser atender nesse horário, adicione ele na aba Dias e horários.' });
      if (data === L.cuiabaTodayStr() && hora <= L.cuiabaNowStr())
        return L.send(res, 400, { ok: false, error: 'Esse horário de hoje já passou. Escolha outro horário.' });

      let sessoesPacote = null;
      if (comprarPacote) {
        const vSessoes = L.validarSessoesPacote(defPacote, body.pacoteSessoes);
        if (!vSessoes.ok) return L.send(res, 400, { ok: false, error: vSessoes.error });
        sessoesPacote = vSessoes.sessoes;
        if (sessoesPacote[0].data !== data || sessoesPacote[0].hora !== hora)
          return L.send(res, 400, { ok: false, error: 'A primeira sessão do pacote precisa ser o dia e horário escolhidos.' });
        for (const sessao of sessoesPacote) {
          if (sessao.data < L.cuiabaTodayStr() || sessao.data < cfg.startDate)
            return L.send(res, 400, { ok: false, error: 'A sessão "' + sessao.rotulo + '" está num dia que já passou ou antes do início dos atendimentos.' });
          if (await L.isBlockedDate(sessao.data))
            return L.send(res, 400, { ok: false, error: 'O dia da sessão "' + sessao.rotulo + '" está bloqueado. Escolha outro dia.' });
          if (!L.horariosDoDia(cfg, sessao.data).includes(sessao.hora))
            return L.send(res, 400, { ok: false, error: 'Horário indisponível no dia da sessão "' + sessao.rotulo + '". Adicione ele na aba Dias e horários se quiser atender nesse horário.' });
          if (sessao.data === L.cuiabaTodayStr() && sessao.hora <= L.cuiabaNowStr())
            return L.send(res, 400, { ok: false, error: 'O horário de hoje da sessão "' + sessao.rotulo + '" já passou.' });
          sessao.slots = L.slotsOcupadosVisita(cfg, sessao.data, sessao.hora, sessao.duracaoMin);
          if (!sessao.slots.length)
            return L.send(res, 400, { ok: false, error: 'A sessão "' + sessao.rotulo + '" dura cerca de 3h30 (mão + pé) e não cabe começando às ' + sessao.hora + ' nesse dia. Escolha um horário mais cedo.' });
        }
      }

      // Cupom de desconto (opcional, se a cliente falou o código para a
      // Mirian): mesma conferência da página pública, no servidor.
      let pacoteCredito = null;
      if (usarPacote) {
        const rPacote = await L.procurarPacoteParaCredito(nome, nasc, whats, svc.id, data, body.pacoteId ? String(body.pacoteId) : '');
        if (!rPacote.ok) return L.send(res, 400, { ok: false, error: rPacote.error });
        pacoteCredito = rPacote.pacote;
      }
      const vCupom = comprarPacote || usarPacote ? { ok: true, cupom: null, descontoPercentual: 0 }
        : await L.validarCupomParaReserva(cfg, body.cupomCodigo, data, svc);
      if (!vCupom.ok) return L.send(res, 400, { ok: false, error: vCupom.error });
      const cupom = vCupom.cupom;
      const valores = comprarPacote
        ? { valorOriginal: defPacote.precoDe, preco: defPacote.preco, descontoCupom: 0, valorAgora: defPacote.preco }
        : usarPacote
          ? { valorOriginal: svc.preco, preco: 0, descontoCupom: 0, valorAgora: 0 }
          : L.calcularValores(svc.preco, cupom ? vCupom.descontoPercentual : 0, body.pagamento);
      const preco = valores.preco;
      const valorAgora = valores.valorAgora;
      const pagamentoFinal = usarPacote ? 'pacote_credito' : body.pagamento;
      const id = L.uid();

      // BLOQUEIO ATÔMICO: só uma reserva consegue gravar a chave do horário.
      const idsReservas = comprarPacote ? sessoesPacote.map((_, i) => (i === 0 ? id : L.uid())) : [id];
      const slotsParaBloquear = comprarPacote ? sessoesPacote.flatMap((x) => (x.slots || [x.hora]).map((h) => x.data + '|' + h)) : [data + '|' + hora];
      const donoDoSlot = comprarPacote ? sessoesPacote.flatMap((x, i) => (x.slots || [x.hora]).map(() => idsReservas[i])) : [id];
      const slotsBloqueados = [];
      for (let i = 0; i < slotsParaBloquear.length; i++) {
        const claimed = await L.kv.set('slot:' + slotsParaBloquear[i], donoDoSlot[i], { nx: true });
        if (!claimed) {
          for (const chave of slotsBloqueados) await L.kv.del('slot:' + chave);
          const rotulo = comprarPacote ? ' da sessão "' + (sessoesPacote[idsReservas.indexOf(donoDoSlot[i])] || {}).rotulo + '"' : '';
          return L.send(res, 409, { ok: false, error: 'O horário' + rotulo + ' já está reservado. Escolha outro horário.' });
        }
        slotsBloqueados.push(slotsParaBloquear[i]);
      }
      const liberarSlots = async () => { for (const chave of slotsBloqueados) await L.kv.del('slot:' + chave); };

      if (cupom) {
        const uso = await L.consumirUsoCupom(cupom);
        if (!uso.ok) {
          await liberarSlots();
          return L.send(res, 400, { ok: false, error: uso.error });
        }
      }

      let pacote = pacoteCredito;
      if (comprarPacote) {
        pacote = await L.criarPacoteVendido(defPacote, { nome, whatsapp: whats, nascimento: nasc, pagamento: pagamentoFinal, pago: !!body.pago, validadeInicio: data, validadeFim: sessoesPacote[sessoesPacote.length - 1].data, compraBookingId: id, origem: 'admin' });
      }
      if (pacote) {
        const paraConsumir = comprarPacote ? sessoesPacote.flatMap((x) => x.servicoIds) : [svc.id];
        for (const servicoIdConsumo of paraConsumir) {
          const consumo = await L.consumirCreditoPacote(pacote, servicoIdConsumo);
          if (!consumo.ok) {
            await liberarSlots();
            if (cupom) await L.devolverUsoCupom({ cupomId: cupom.id });
            if (comprarPacote) { const bruto = await L.getPackageBruto(pacote.id); if (bruto) { bruto.cancelado = true; await L.savePackage(bruto); } }
            return L.send(res, 400, { ok: false, error: consumo.error });
          }
        }
      }
      const servicosPorId = {};
      for (const sv of await L.listServices()) servicosPorId[sv.id] = sv;
      const listaSessoes = comprarPacote ? sessoesPacote : [{ servicoId: svc.id, servicoIds: [svc.id], servicoNome: svc.nome, rotulo: '', data, hora, duracaoMin: L.DURACAO_VISITA_SIMPLES, slots: [hora] }];
      const bookings = listaSessoes.map((sessao, i) => {
        const svcSessao = servicosPorId[sessao.servicoId] || svc;
        const ehCompra = comprarPacote && i === 0;
        const nomesSessao = (sessao.servicoIds || [sessao.servicoId]).map((sid) => (servicosPorId[sid] || {}).nome || sid);
        const duracaoMin = sessao.duracaoMin || L.DURACAO_VISITA_SIMPLES;
        return { id: idsReservas[i], data: sessao.data, hora: sessao.hora, servicoId: svcSessao.id,
          servicoIds: sessao.servicoIds || [sessao.servicoId], servico: nomesSessao.join(' + '),
          duracaoMin, fim: L.horarioDeMinutos(L.minutosDoHorario(sessao.hora) + duracaoMin),
          slotsBloqueados: (sessao.slots || [sessao.hora]).map((h) => sessao.data + '|' + h),
          preco: ehCompra || !comprarPacote ? preco : 0,
          valorOriginal: ehCompra || !comprarPacote ? valores.valorOriginal : svcSessao.preco,
          descontoCupom: i === 0 ? valores.descontoCupom : 0,
          cupomId: i === 0 && cupom ? cupom.id : '', cupomCodigo: i === 0 && cupom ? cupom.codigo : '', cupomPercentual: i === 0 && cupom ? vCupom.descontoPercentual : 0,
          nome, whatsapp: whats, nascimento: nasc,
          pagamento: comprarPacote && i > 0 ? 'pacote_credito' : pagamentoFinal,
          valorAgora: i === 0 ? valorAgora : 0, status: 'confirmado', pago: usarPacote ? true : !!body.pago, eventId: '', cancelado: false, origem: 'admin', criadoEm: new Date().toISOString(),
          pacoteId: pacote ? pacote.id : '', pacoteDefId: pacote ? pacote.pacoteDefId : '', pacoteNome: pacote ? pacote.nome : '',
          pacoteTipo: ehCompra ? 'compra' : pacote ? 'credito' : '', pacoteSessaoRotulo: sessao.rotulo || '',
          pacoteSessaoNumero: pacote ? i + 1 : 0, pacoteTotalVisitas: pacote ? listaSessoes.length : 0, pacoteValorTotal: pacote ? pacote.preco : 0,
          pacoteCreditoConsumido: !!pacote, pacoteCreditoDevolvido: false,
          descontoPacote: ehCompra ? defPacote.economia : 0, pacoteValidadeFim: pacote ? pacote.validadeFim : '' };
      });
      const booking = bookings[0];
      for (const bk of bookings) await L.saveBooking(bk);
      let calendarOk = false;
      for (const bk of bookings) {
        try { const evId = await L.createCalendarEvent(cfg, bk); if (evId) { bk.eventId = evId; await L.saveBooking(bk); if (bk === booking) calendarOk = true; } } catch (e) {}
      }
      // Avisa a Mirian no celular (push). Melhor esforço, com limite de
      // 2,5 s: se falhar ou demorar, a reserva já está salva — o agendamento
      // nunca falha por causa da notificação.
      try { await Promise.race([L.notifyBooking(booking), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
      return L.send(res, 200, { ok: true, bookingId: id, servico: svc.nome, preco, valorOriginal: valores.valorOriginal, descontoCupom: valores.descontoCupom, cupomCodigo: booking.cupomCodigo, cupomPercentual: booking.cupomPercentual, valorAgora, pagamento: pagamentoFinal, pacoteId: booking.pacoteId, pacoteNome: booking.pacoteNome, pacoteTipo: booking.pacoteTipo, pacoteSessoes: bookings.map((bk) => ({ bookingId: bk.id, rotulo: bk.pacoteSessaoRotulo, servico: bk.servico, data: bk.data, hora: bk.hora })), calendarOk });
    }
    // Dias bloqueados: só a Mirian (com senha) vê e muda esta lista.
    // A API pública nunca devolve nada além das datas bloqueadas em si.
    if (action === 'blocked-dates') return L.send(res, 200, { ok: true, blocked: await L.listBlockedDates() });
    if (action === 'block-date') return L.send(res, 200, await L.blockDate(String(body.data || '')));
    if (action === 'unblock-date') return L.send(res, 200, await L.unblockDate(String(body.data || '')));
    // Dias e horários de atendimento (aba "Dias e horários"): só a
    // Mirian, com senha, vê e muda. A página pública só lê o resultado.
    if (action === 'get-schedule') {
      return L.send(res, 200, { ok: true, schedule: cfg.schedule, scheduleExceptions: cfg.scheduleExceptions, blocked: await L.listBlockedDates(), horariosTexto: L.textoHorarios(cfg.schedule) });
    }
    if (action === 'set-schedule') {
      const v = L.validarSchedule(body.schedule);
      if (!v.ok) return L.send(res, 400, { ok: false, error: v.error });
      await L.setConfig('schedule', JSON.stringify(v.schedule));
      return L.send(res, 200, { ok: true, schedule: v.schedule, horariosTexto: L.textoHorarios(v.schedule) });
    }
    // Horário especial de um dia específico (a folga da semana dela,
    // que muda toda semana: abre o dia inteiro só naquela data; ou
    // fecha um dia específico). Dia bloqueado continua ganhando: se o
    // dia estiver bloqueado, avisa que precisa desbloquear também.
    if (action === 'set-schedule-exception') {
      const data = String(body.data || '');
      const v = L.validarExcecao(data, body.fechado, body.horarios);
      if (!v.ok) return L.send(res, 400, { ok: false, error: v.error });
      const excecoes = { ...cfg.scheduleExceptions, [data]: v.excecao };
      await L.setConfig('scheduleExceptions', JSON.stringify(excecoes));
      const bloqueado = await L.isBlockedDate(data);
      return L.send(res, 200, { ok: true, scheduleExceptions: excecoes, bloqueado,
        aviso: bloqueado && !v.excecao.fechado ? 'Atenção: esse dia também está bloqueado na aba Dias bloqueados, e o bloqueio ganha — nenhuma cliente consegue agendar nele. Desbloqueie o dia para os horários especiais valerem.' : '' });
    }
    if (action === 'delete-schedule-exception') {
      const data = String(body.data || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return L.send(res, 400, { ok: false, error: 'Data inválida.' });
      const excecoes = { ...cfg.scheduleExceptions };
      delete excecoes[data];
      await L.setConfig('scheduleExceptions', JSON.stringify(excecoes));
      return L.send(res, 200, { ok: true, scheduleExceptions: excecoes });
    }
    // Cupons de desconto (aba "Cupons"): só a Mirian, com senha, vê e
    // muda a lista. A página pública nunca recebe a lista — só confere
    // o código que a cliente digitou.
    if (action === 'coupons') {
      return L.send(res, 200, { ok: true, coupons: await L.cuponsComUsos(cfg.coupons) });
    }
    if (action === 'coupon-save') {
      const editandoId = body.id ? String(body.id) : '';
      const existentes = cfg.coupons || [];
      if (editandoId && !existentes.find((c) => c.id === editandoId))
        return L.send(res, 404, { ok: false, error: 'Cupom não encontrado.' });
      const v = L.validarCupomInput(body, existentes, editandoId, await L.listServices());
      if (!v.ok) return L.send(res, 400, { ok: false, error: v.error });
      let lista;
      if (editandoId) lista = existentes.map((c) => (c.id === editandoId ? { ...v.cupom, id: editandoId } : c));
      else lista = [...existentes, { ...v.cupom, id: L.uid() }];
      await L.salvarCupons(lista);
      return L.send(res, 200, { ok: true, coupons: await L.cuponsComUsos(lista) });
    }
    if (action === 'coupon-delete') {
      const idCupom = String(body.id || '');
      const lista = (cfg.coupons || []).filter((c) => c.id !== idCupom);
      if (lista.length === (cfg.coupons || []).length)
        return L.send(res, 404, { ok: false, error: 'Cupom não encontrado.' });
      await L.salvarCupons(lista);
      return L.send(res, 200, { ok: true, coupons: await L.cuponsComUsos(lista) });
    }
    // Pacotes mensais (aba "Pacotes mensais"): definições à venda com
    // autonomia total de edição (nome, categoria, descrição,
    // composição das visitas, de/por, validade, espaçamento, ativo;
    // adicionar, duplicar e remover) + pacotes vendidos com sessões
    // e reservas. Os procedimentos vão junto para o editor montar a
    // composição. Quem já comprou mantém o snapshot da compra.
    if (action === 'packages') {
      const vendidos = await L.listPackages();
      const bookings = await L.listBookings();
      const comReservas = vendidos.map((pacote) => ({ ...pacote,
        reservas: bookings.filter((b) => b.pacoteId === pacote.id)
          .map((b) => ({ id: b.id, data: b.data, hora: b.hora, servico: b.servico, rotulo: b.pacoteSessaoRotulo || '', tipo: b.pacoteTipo || '', pago: !!b.pago, cancelado: !!b.cancelado })) }));
      return L.send(res, 200, { ok: true, definitions: cfg.packages, packages: comReservas, services: await L.listServices(), regras: L.REGRAS_PACOTE });
    }
    if (action === 'package-def-save') {
      const defs = cfg.packages || [];
      const editandoId = body.id ? String(body.id) : '';
      const existente = editandoId ? defs.find((d) => d.id === editandoId) : null;
      if (editandoId && !existente) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      // Chamada antiga (só preço/de/ativo) continua valendo: completa
      // com o que já está salvo. O editor novo manda a definição
      // inteira, incluindo a composição das visitas.
      const entrada = existente && !body.nome && !body.composicao
        ? { ...existente, preco: body.preco, precoDe: body.precoDe, ativo: body.ativo }
        : body;
      const v = L.validarDefinicaoPacoteInput(entrada, await L.listServices());
      if (!v.ok) return L.send(res, 400, { ok: false, error: v.error });
      const definicao = { ...v.definicao, id: existente ? existente.id : 'pacote-' + L.uid().slice(3) };
      const lista = existente
        ? defs.map((d) => (d.id === existente.id ? definicao : d))
        : [...defs, definicao];
      await L.salvarDefinicoesPacotes(lista);
      return L.send(res, 200, { ok: true, definition: (await L.getConfig()).packages.find((d) => d.id === definicao.id), definitions: (await L.getConfig()).packages });
    }
    if (action === 'package-def-duplicate') {
      const defs = cfg.packages || [];
      const original = defs.find((d) => d.id === String(body.id || ''));
      if (!original) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      // A cópia nasce desativada: ela edita e ativa quando estiver
      // pronta, sem correr o risco de vender a cópia sem querer.
      const copia = { ...original, id: 'pacote-' + L.uid().slice(3),
        nome: (original.nome + ' (cópia)').slice(0, 80), ativo: false,
        composicao: original.composicao.map((linha) => ({ ...linha, servicoIds: [...linha.servicoIds] })) };
      const lista = [...defs];
      lista.splice(defs.indexOf(original) + 1, 0, copia);
      await L.salvarDefinicoesPacotes(lista);
      const definitions = (await L.getConfig()).packages;
      return L.send(res, 200, { ok: true, definition: definitions.find((d) => d.id === copia.id), definitions });
    }
    if (action === 'package-def-delete') {
      const defs = cfg.packages || [];
      const lista = defs.filter((d) => d.id !== String(body.id || ''));
      if (lista.length === defs.length) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      // Só sai da venda: pacotes já vendidos guardam o snapshot e
      // continuam valendo normalmente para quem comprou.
      await L.salvarDefinicoesPacotes(lista);
      return L.send(res, 200, { ok: true, definitions: (await L.getConfig()).packages });
    }
    // Cadastro manual: cliente comprou o pacote pessoalmente/no WhatsApp.
    // Sem reserva de primeira sessão — os créditos ficam todos livres
    // para ela agendar pelo site (ou a Mirian agenda usando o pacote).
    if (action === 'package-create') {
      const def = (cfg.packages || []).find((d) => d.id === String(body.pacoteDefId || ''));
      if (!def) return L.send(res, 400, { ok: false, error: 'Escolha o pacote mensal.' });
      const nome = String(body.nome || '').trim();
      const whats = L.normPhone(body.whatsapp);
      const nasc = String(body.nascimento || '');
      if (nome.split(/\s+/).length < 2) return L.send(res, 400, { ok: false, error: 'Informe o nome completo da cliente.' });
      if (whats.length < 10 || whats.length > 11) return L.send(res, 400, { ok: false, error: 'WhatsApp inválido.' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc)) return L.send(res, 400, { ok: false, error: 'Informe a data de nascimento.' });
      const inicio = /^\d{4}-\d{2}-\d{2}$/.test(String(body.validadeInicio || '')) ? String(body.validadeInicio) : L.cuiabaTodayStr();
      const pacote = await L.criarPacoteVendido(def, { nome, whatsapp: whats, nascimento: nasc,
        pagamento: ['pix_integral', 'cartao_integral'].includes(body.pagamento) ? body.pagamento : 'pix_integral',
        pago: !!body.pago, validadeInicio: inicio, origem: 'admin' });
      return L.send(res, 200, { ok: true, package: pacote });
    }
    if (action === 'package-mark-paid') {
      const pacote = await L.getPackageBruto(String(body.id || ''));
      if (!pacote) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      pacote.pago = !!body.pago;
      pacote.pagoEm = pacote.pago ? (pacote.pagoEm || new Date().toISOString()) : '';
      await L.savePackage(pacote);
      // A reserva da compra (e as sessões de crédito) acompanham.
      for (const b of await L.listBookings()) {
        if (b.pacoteId === pacote.id && !b.cancelado && b.pago !== !!body.pago) { b.pago = !!body.pago; await L.saveBooking(b); }
      }
      return L.send(res, 200, { ok: true, package: await L.getPackage(pacote.id) });
    }
    if (action === 'package-cancel') {
      const pacote = await L.getPackageBruto(String(body.id || ''));
      if (!pacote) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      pacote.cancelado = true;
      await L.savePackage(pacote);
      return L.send(res, 200, { ok: true, package: await L.getPackage(pacote.id) });
    }
    // Ajuste manual de créditos restantes de um procedimento do pacote
    // (ex.: sessão perdida por falta sem aviso, ou cortesia dela).
    if (action === 'package-adjust') {
      const pacote = await L.getPackage(String(body.id || ''));
      if (!pacote) return L.send(res, 404, { ok: false, error: 'Pacote não encontrado.' });
      const sessao = pacote.sessoes.find((x) => x.servicoId === String(body.servicoId || ''));
      if (!sessao) return L.send(res, 400, { ok: false, error: 'Este pacote não tem sessões desse procedimento.' });
      const restantes = Math.max(0, Math.min(sessao.quantidade, Math.floor(Number(body.restantes))));
      if (Number.isNaN(restantes)) return L.send(res, 400, { ok: false, error: 'Informe quantas sessões restam.' });
      await L.kv.set('package:used:' + pacote.id + ':' + sessao.servicoId, sessao.quantidade - restantes);
      return L.send(res, 200, { ok: true, package: await L.getPackage(pacote.id) });
    }
    // Trocar dia/horário de uma reserva (imprevisto da cliente do
    // pacote ou de qualquer agendamento): bloqueia o horário novo,
    // libera o antigo e mantém pagamento/crédito como estão.
    if (action === 'reschedule-booking') {
      const b = await L.getBooking(body.bookingId);
      if (!b || b.cancelado) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      const data = String(body.data || ''), hora = String(body.hora || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return L.send(res, 400, { ok: false, error: 'Data inválida.' });
      if (data < L.cuiabaTodayStr()) return L.send(res, 400, { ok: false, error: 'Essa data já passou.' });
      if (data < cfg.startDate) return L.send(res, 400, { ok: false, error: 'Os atendimentos começam em ' + cfg.startDate + '.' });
      if (await L.isBlockedDate(data)) return L.send(res, 400, { ok: false, error: 'Esse dia está bloqueado. Escolha outro dia.' });
      if (!L.horariosDoDia(cfg, data).includes(hora))
        return L.send(res, 400, { ok: false, error: 'Horário indisponível nesse dia. Adicione ele na aba Dias e horários se quiser atender nesse horário.' });
      if (data === L.cuiabaTodayStr() && hora <= L.cuiabaNowStr())
        return L.send(res, 400, { ok: false, error: 'Esse horário de hoje já passou.' });
      if (data === b.data && hora === b.hora) return L.send(res, 200, { ok: true, booking: b });
      const novosSlots = L.slotsOcupadosVisita(cfg, data, hora, b.duracaoMin || L.DURACAO_VISITA_SIMPLES);
      if (!novosSlots.length)
        return L.send(res, 400, { ok: false, error: 'Essa visita dura cerca de 3h30 (mão + pé) e não cabe começando às ' + hora + ' nesse dia. Escolha um horário mais cedo.' });
      const bloqueadosAgora = [];
      const novosBloqueios = [];
      for (const h of novosSlots) {
        const chave = data + '|' + h;
        if ((await L.kv.get('slot:' + chave)) === b.id) { bloqueadosAgora.push(chave); continue; }
        const claimed = await L.kv.set('slot:' + chave, b.id, { nx: true });
        if (!claimed) {
          for (const c of novosBloqueios) await L.kv.del('slot:' + c);
          return L.send(res, 409, { ok: false, error: 'Esse horário já está reservado. Escolha outro horário.' });
        }
        bloqueadosAgora.push(chave); novosBloqueios.push(chave);
      }
      // Libera os horários antigos que não fazem parte da nova visita.
      for (const chave of (b.slotsBloqueados || [b.data + '|' + b.hora]))
        if (!bloqueadosAgora.includes(chave)) await L.kv.del('slot:' + chave);
      b.data = data; b.hora = hora;
      b.fim = L.horarioDeMinutos(L.minutosDoHorario(hora) + (b.duracaoMin || L.DURACAO_VISITA_SIMPLES));
      b.slotsBloqueados = bloqueadosAgora;
      // Sessão de pacote remarcada para depois da validade: a validade
      // acompanha a nova data para a cliente não perder a sessão.
      if (b.pacoteId) {
        const pacote = await L.getPackageBruto(b.pacoteId);
        if (pacote && !pacote.cancelado && data > pacote.validadeFim) {
          pacote.validadeFim = data;
          await L.savePackage(pacote);
          b.pacoteValidadeFim = data;
        }
      }
      b.eventId = '';
      await L.saveBooking(b);
      let calendarOk = false;
      try { const evId = await L.createCalendarEvent(cfg, b); if (evId) { b.eventId = evId; await L.saveBooking(b); calendarOk = true; } } catch (e) {}
      return L.send(res, 200, { ok: true, booking: b, calendarOk });
    }

    if (action === 'mark-paid') {
      const b = await L.getBooking(body.bookingId); if (!b) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      b.pago = !!body.pago; await L.saveBooking(b); await L.sincronizarPagamentoPacote(b); return L.send(res, 200, { ok: true });
    }
    if (action === 'cancel-booking') {
      const b = await L.getBooking(body.bookingId); if (!b) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      // Cancelar devolve o uso do cupom: a vaga volta a valer para
      // outra cliente (sem devolver duas vezes se cancelar de novo).
      await L.devolverUsoCupom(b);
      await L.devolverCreditoPacote(b); // crédito volta para remarcar dentro da validade
      b.cancelado = true; b.status = 'cancelado'; await L.saveBooking(b);
      await L.liberarSlotsReserva(b); // libera os horários na hora
      // Compra de pacote ainda não paga cancelada: cancela o pacote e
      // as outras sessões agendadas dele (nada foi pago ainda).
      if (b.pacoteTipo === 'compra' && !b.pago && b.pacoteId) {
        const pacote = await L.getPackageBruto(b.pacoteId);
        if (pacote && !pacote.pago) { pacote.cancelado = true; await L.savePackage(pacote); }
        for (const outra of await L.listBookings()) {
          if (outra.pacoteId === b.pacoteId && outra.id !== b.id && !outra.cancelado) {
            await L.devolverCreditoPacote(outra);
            outra.cancelado = true; outra.status = 'cancelado'; await L.saveBooking(outra);
            await L.liberarSlotsReserva(outra);
          }
        }
      }
      // O evento do Google Agenda, se existir, é apagado na próxima sincronização manual;
      // a exclusão direta exige a credencial do Google e é feita em retry-calendar.
      return L.send(res, 200, { ok: true });
    }
    // LGPD — apagar de verdade: remove a reserva e libera o horário.
    // (Cancelar mantém o registro; apagar remove os dados pessoais.)
    if (action === 'delete-booking') {
      const b = await L.getBooking(body.bookingId); if (!b) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      await L.devolverUsoCupom(b); // apagar também devolve o uso do cupom
      await L.devolverCreditoPacote(b);
      const compraNaoPaga = b.pacoteTipo === 'compra' && !b.pago && b.pacoteId;
      await L.kv.del('booking:' + b.id); await L.kv.srem('bookings:ids', b.id);
      await L.liberarSlotsReserva(b);
      if (compraNaoPaga) {
        const pacote = await L.getPackageBruto(b.pacoteId);
        if (pacote && !pacote.pago) { pacote.cancelado = true; await L.savePackage(pacote); }
        for (const outra of await L.listBookings()) {
          if (outra.pacoteId === b.pacoteId && !outra.cancelado) {
            await L.devolverCreditoPacote(outra);
            outra.cancelado = true; outra.status = 'cancelado'; await L.saveBooking(outra);
            await L.liberarSlotsReserva(outra);
          }
        }
      }
      return L.send(res, 200, { ok: true });
    }
    // LGPD — apagar todos os dados de uma cliente (todas as reservas dela).
    // body: { nome, nascimento, whatsapp } — identidade completa, igual ao cadastro.
    if (action === 'delete-client') {
      const key = L.normName(body.nome) + '|' + String(body.nascimento || '') + '|' + L.normPhone(body.whatsapp);
      const list = await L.listBookings();
      let apagados = 0;
      for (const b of list) {
        if (L.normName(b.nome) + '|' + b.nascimento + '|' + L.normPhone(b.whatsapp) === key) {
          await L.devolverUsoCupom(b);
          await L.devolverCreditoPacote(b);
          await L.kv.del('booking:' + b.id); await L.kv.srem('bookings:ids', b.id);
          await L.liberarSlotsReserva(b); apagados++;
        }
      }
      for (const pacote of await L.listPackages()) {
        if (pacote.identidade === key) {
          for (const sessao of pacote.sessoes) await L.kv.del('package:used:' + pacote.id + ':' + sessao.servicoId);
          await L.kv.del('package:' + pacote.id); await L.kv.srem('packages:ids', pacote.id);
        }
      }
      return L.send(res, 200, { ok: true, apagados });
    }
    if (action === 'retry-calendar') {
      const b = await L.getBooking(body.bookingId); if (!b) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      if (b.eventId) return L.send(res, 200, { ok: true, already: true });
      try { const evId = await L.createCalendarEvent(cfg, b); if (evId) { b.eventId = evId; await L.saveBooking(b); } return L.send(res, 200, { ok: !!evId }); } catch (e) { return L.send(res, 200, { ok: false }); }
    }
    if (action === 'clients') return L.send(res, 200, { ok: true, clients: await clients_() });
    if (action === 'report') {
      const months = { mes: 1, '3m': 3, '6m': 6, '12m': 12 }[body.period] || 1;
      const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - (months - 1)); cutoff.setDate(1);
      const cutStr = cutoff.getFullYear() + '-' + String(cutoff.getMonth() + 1).padStart(2, '0') + '-01';
      const bookings = (await L.listBookings()).filter((b) => !b.cancelado && b.data >= cutStr);
      const porProcedimento = {};
      bookings.forEach((b) => { porProcedimento[b.servico] = (porProcedimento[b.servico] || 0) + 1; });
      return L.send(res, 200, { ok: true, period: body.period, total: bookings.length, porProcedimento });
    }
    if (action === 'finance') return L.send(res, 200, await finance_(body.month));
    if (action === 'add-expense') {
      const cats = ['material', 'mimo', 'utilidades', 'fixa', 'variavel'];
      if (!cats.includes(body.categoria)) return L.send(res, 400, { ok: false, error: 'Categoria inválida.' });
      if (!body.valor || Number(body.valor) <= 0) return L.send(res, 400, { ok: false, error: 'Informe o valor.' });
      const e = { id: L.uid(), data: body.data || L.todayStr(), descricao: String(body.descricao || ''), categoria: body.categoria, valor: L.money(body.valor) };
      await L.kv.set('expense:' + e.id, e); await L.kv.sadd('expenses:ids', e.id);
      return L.send(res, 200, { ok: true });
    }
    if (action === 'expenses') {
      const ids = (await L.kv.smembers('expenses:ids')) || []; const list = [];
      for (const id of ids) { const e = await L.kv.get('expense:' + id); if (e && (!body.month || L.monthKey(e.data) === body.month)) list.push(e); }
      return L.send(res, 200, { ok: true, expenses: list.sort((a, b) => b.data.localeCompare(a.data)) });
    }
    if (action === 'stock') {
      const ids = (await L.kv.smembers('stock:ids')) || []; const list = [];
      for (const id of ids) { const it = await L.kv.get('stock:' + id); if (it) list.push(it); }
      return L.send(res, 200, { ok: true, items: list });
    }
    if (action === 'stock-save') {
      const it = body.item.id ? await L.kv.get('stock:' + body.item.id) : null;
      const item = { id: body.item.id || L.uid(), produto: body.item.produto, descricao: body.item.descricao || '', valor: L.money(body.item.valor), quantidade: Number(body.item.quantidade) || 0 };
      await L.kv.set('stock:' + item.id, item); await L.kv.sadd('stock:ids', item.id);
      return L.send(res, 200, { ok: true });
    }
    if (action === 'stock-delete') { await L.kv.del('stock:' + body.id); await L.kv.srem('stock:ids', body.id); return L.send(res, 200, { ok: true }); }
    if (action === 'services') return L.send(res, 200, { ok: true, services: await L.listServices() });
    if (action === 'service-save') {
      const list = await L.listServices();
      if (body.service.id) {
        const i = list.findIndex((s) => s.id === body.service.id);
        if (i === -1) return L.send(res, 404, { ok: false, error: 'Procedimento não encontrado.' });
        list[i] = { ...list[i], nome: body.service.nome, preco: L.money(body.service.preco), ehManutencao: !!body.service.ehManutencao, ativo: body.service.ativo !== false };
      } else list.push({ id: L.uid(), nome: body.service.nome, preco: L.money(body.service.preco), ehManutencao: !!body.service.ehManutencao, ativo: true });
      await L.kv.set('services', list); return L.send(res, 200, { ok: true });
    }
    if (action === 'get-config') {
      // A chave de API da InfinitePay e o access token do Mercado Pago
      // NUNCA voltam para o navegador, nem para a própria Mirian: a
      // tela só sabe se existe um salvo (••••).
      const { infiniteApiKey, mpAccessToken, coupons, ...configSegura } = cfg;
      return L.send(res, 200, { ok: true, config: { ...configSegura, infiniteApiKeySalva: !!String(infiniteApiKey || '').trim(), infiniteApiKeyMascarada: infiniteApiKey ? '••••••••' : '', mpAccessTokenSalvo: !!String(mpAccessToken || '').trim(), mpAccessTokenMascarado: mpAccessToken ? '••••••••' : '', pixQrAtivo: L.mpConfigurado(cfg) } });
    }
    if (action === 'set-config') {
      // infiniteApiKey e mpAccessToken NÃO entram aqui de propósito:
      // eles só são salvos pelas ações set-infinitepay/set-mercadopago,
      // que tratam o campo vazio como "manter o atual".
      const allowed = ['startDate', 'whatsapp', 'whatsappDisplay', 'address', 'calendarId', 'timePercent', 'festiveMode', 'pixKey', 'infiniteTag', 'mpPayerEmail'];
      if (!allowed.includes(body.key)) return L.send(res, 400, { ok: false, error: 'Configuração não permitida.' });
      if (body.key === 'startDate' && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.value))) return L.send(res, 400, { ok: false, error: 'Data inválida (AAAA-MM-DD).' });
      if (body.key === 'mpPayerEmail' && String(body.value || '').trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.value).trim()))
        return L.send(res, 400, { ok: false, error: 'E-mail do studio inválido.' });
      await L.setConfig(body.key, body.value); return L.send(res, 200, { ok: true });
    }
    // Pagamento automático (InfinitePay): ela cola a InfiniteTag e a chave
    // de API aqui, dentro da área com senha. Campo da chave vazio = manter
    // a chave já salva (para ela poder trocar só a InfiniteTag).
    if (action === 'set-infinitepay') {
      const tag = String(body.infiniteTag || '').trim().replace(/^\$/, '').replace(/\s+/g, '');
      const chave = String(body.infiniteApiKey || '').trim();
      if (chave && !chave.startsWith('inchk_')) return L.send(res, 400, { ok: false, error: 'Essa chave não parece ser da InfinitePay (ela começa com inchk_). Confira e cole de novo.' });
      await L.setConfig('infiniteTag', tag);
      if (chave) await L.setConfig('infiniteApiKey', chave);
      // Tag/chave novas: o erro antigo não vale mais, limpa o diagnóstico.
      await L.setConfig('infiniteUltimoErro', '');
      await L.setConfig('infiniteUltimoErroEm', '');
      const atual = await L.getConfig();
      return L.send(res, 200, { ok: true, infiniteTag: tag, infiniteApiKeySalva: !!String(atual.infiniteApiKey || '').trim(), pagamentoAutomatico: L.infiniteConfigurado(atual), infiniteUltimoErro: '', infiniteUltimoErroEm: '' });
    }
    if (action === 'remove-infinitepay-key') {
      await L.setConfig('infiniteApiKey', '');
      await L.setConfig('infiniteUltimoErro', '');
      await L.setConfig('infiniteUltimoErroEm', '');
      return L.send(res, 200, { ok: true, infiniteApiKeySalva: false, pagamentoAutomatico: false, infiniteUltimoErro: '', infiniteUltimoErroEm: '' });
    }
    // Teste de conexão com a InfinitePay: cria um link real de R$ 1,00
    // (mínimo da InfinitePay) sem criar agendamento. Se falhar, devolve a
    // mensagem da InfinitePay para ela ver na tela (sem a chave, nunca).
    if (action === 'test-infinitepay') {
      if (!L.infiniteConfigurado(cfg))
        return L.send(res, 400, { ok: false, error: 'Preencha a InfiniteTag e a chave de API e salve antes de testar.' });
      const { url, erro } = await L.testarConexaoInfinitePay(cfg, L.originFromReq(req));
      if (url) return L.send(res, 200, { ok: true, sucesso: true, paymentUrl: url, infiniteUltimoErro: '', infiniteUltimoErroEm: '', mensagem: 'Conexão com a InfinitePay funcionando! O link de teste de R$ 1,00 foi criado (não precisa pagar).' });
      const atual = await L.getConfig();
      return L.send(res, 200, { ok: true, sucesso: false, infiniteUltimoErro: atual.infiniteUltimoErro || erro, infiniteUltimoErroEm: atual.infiniteUltimoErroEm || '', mensagem: 'A InfinitePay recusou a criação do link de teste: ' + (erro || 'erro desconhecido') + '. Confira se a InfiniteTag é exatamente a da conta onde a chave foi criada e se o Checkout Integrado está ligado no aplicativo da InfinitePay.' });
    }
    // Pix dentro do site (Mercado Pago): ela cola o access token aqui,
    // dentro da área com senha. Campo do token vazio = manter o já
    // salvo (para ela poder trocar só o e-mail do studio).
    if (action === 'set-mercadopago') {
      const token = String(body.mpAccessToken || '').trim();
      const email = String(body.mpPayerEmail || '').trim();
      if (token && !/^(APP_USR|TEST)-/.test(token))
        return L.send(res, 400, { ok: false, error: 'Esse token não parece ser do Mercado Pago (ele começa com APP_USR-). Confira em Suas integrações → Credenciais de produção e cole de novo.' });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return L.send(res, 400, { ok: false, error: 'E-mail do studio inválido.' });
      if (token) await L.setConfig('mpAccessToken', token);
      await L.setConfig('mpPayerEmail', email);
      // Token novo: o erro antigo não vale mais, limpa o diagnóstico.
      await L.setConfig('mpUltimoErro', '');
      await L.setConfig('mpUltimoErroEm', '');
      const atual = await L.getConfig();
      return L.send(res, 200, { ok: true, mpAccessTokenSalvo: !!String(atual.mpAccessToken || '').trim(), mpPayerEmail: email, pixQrAtivo: L.mpConfigurado(atual), mpUltimoErro: '', mpUltimoErroEm: '' });
    }
    if (action === 'remove-mercadopago-token') {
      await L.setConfig('mpAccessToken', '');
      await L.setConfig('mpUltimoErro', '');
      await L.setConfig('mpUltimoErroEm', '');
      return L.send(res, 200, { ok: true, mpAccessTokenSalvo: false, pixQrAtivo: false, mpUltimoErro: '', mpUltimoErroEm: '' });
    }
    // Teste de conexão com o Mercado Pago: pergunta quem é a dona do
    // token (GET /users/me), sem criar cobrança. Devolve apelido e
    // e-mail mascarado da conta — nunca o token.
    if (action === 'test-mercadopago') {
      if (!L.mpConfigurado(cfg))
        return L.send(res, 400, { ok: false, error: 'Cole o access token do Mercado Pago e salve antes de testar.' });
      const r = await L.testarConexaoMercadoPago(cfg);
      const atual = await L.getConfig();
      if (r.sucesso)
        return L.send(res, 200, { ok: true, sucesso: true, mpUltimoErro: '', mpUltimoErroEm: '', mensagem: 'Conexão com o Mercado Pago funcionando!' + (r.apelido ? ' Conta: ' + r.apelido : '') + (r.emailMascarado ? ' (' + r.emailMascarado + ')' : '') + '. O Pix com QR Code dentro do site está ligado.' });
      return L.send(res, 200, { ok: true, sucesso: false, mpUltimoErro: atual.mpUltimoErro || r.erro, mpUltimoErroEm: atual.mpUltimoErroEm || '', mensagem: 'O Mercado Pago recusou o teste: ' + (r.erro || 'erro desconhecido') + '. Confira se o access token é o de produção (começa com APP_USR-) da sua conta e se as chaves Pix estão cadastradas nela.' });
    }
    if (action === 'upload-photo') {
      // body: { servicoId, fileName, contentType, base64 } — foto do trabalho dela
      if (!process.env.BLOB_READ_WRITE_TOKEN) return L.send(res, 400, { ok: false, error: 'Vercel Blob não configurado. Veja o README.' });
      const svc = await L.getService(body.servicoId); if (!svc) return L.send(res, 400, { ok: false, error: 'Procedimento inválido.' });
      const buf = Buffer.from(String(body.base64).split(',').pop(), 'base64');
      const blob = await put('fotos/' + body.servicoId + '-' + Date.now() + '-' + (body.fileName || 'foto.jpg'), buf, { access: 'public', contentType: body.contentType || 'image/jpeg' });
      await L.kv.hset('photos', { [body.servicoId]: blob.url });
      return L.send(res, 200, { ok: true, url: blob.url });
    }
    return L.send(res, 404, { ok: false, error: 'Ação desconhecida.' });
  } catch (e) {
    return L.send(res, 500, { ok: false, error: 'Erro no servidor. Tente de novo.' });
  }
};
