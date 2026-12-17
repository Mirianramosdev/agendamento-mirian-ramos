// api/public.js — API pública (o que a página da cliente chama).
// GET  ?action=config         -> serviços ativos, data de início, modo festivo,
//                               chave Pix (a Mirian cadastra na admin; a chave
//                               aparece na página pública, como na agenda anterior)
// GET  ?action=availability&month=2027-01 -> dias do mês com os horários livres
//        (dias bloqueados pela Mirian voltam sem horários e na lista `blocked`)
// GET  ?action=photos         -> foto de cada procedimento (só as que a Mirian enviou)
// GET  ?action=payment-status&bookingId=..&transaction_nsu=..&slug=..
//        -> a cliente voltou da página de pagamento da InfinitePay e a
//           página pergunta se o pagamento já confirmou (sem dados
//           pessoais na resposta; se ainda não confirmou e vierem os
//           códigos da InfinitePay, confere direto com ela)
// POST ?action=book           -> cria a reserva COM BLOQUEIO ATÔMICO DO HORÁRIO
// POST ?action=validate-coupon -> confere um cupom de desconto digitado
//        pela cliente (código exato, sem revelar os outros cupons);
//        devolve o % e os valores, ou a explicação de por que não vale.
//        A reserva (book) confere de novo e recalcula tudo no servidor.
// POST ?action=pix-novo-codigo -> QR Code Pix expirou: gera outro p/ a mesma reserva
// Pix dentro do site (Mercado Pago): com o access token cadastrado na
// admin, a resposta do book traz pixQr (QR Code + copia e cola) e a
// cliente paga sem sair do site, com confirmação automática (webhook
// /api/mercadopago-webhook + payment-status conferindo no Mercado Pago).
// O token NUNCA aparece aqui — a página pública só recebe pixQrAtivo.
// A chave Pix também é devolvida na resposta do book, depois da reserva criada.
// Pagamento automático (InfinitePay): se a Mirian cadastrou InfiniteTag +
// chave de API na área dela, a resposta do book traz paymentUrl e a cliente
// paga na página segura da InfinitePay (Pix ou cartão), com confirmação
// automática. A InfiniteTag e a chave NUNCA aparecem aqui — a página
// pública só recebe o sim/não de "pagamentoAutomatico". Sem configuração
// (ou se a criação do link falhar), vale o fluxo de sempre: chave Pix +
// comprovante no WhatsApp.
const L = require('./_lib');

module.exports = async (req, res) => {
  try {
    const action = req.query.action || (req.method === 'POST' ? 'book' : 'config');
    const cfg = await L.getConfig();

    if (req.method === 'GET' && action === 'config') {
      const services = (await L.listServices()).filter((s) => s.ativo);
      // Dias e horários editáveis vão junto (sem segredo nenhum): a
      // página monta o texto do topo e o calendário a partir deles.
      return L.send(res, 200, { ok: true, startDate: cfg.startDate, whatsapp: cfg.whatsapp, whatsappDisplay: cfg.whatsappDisplay, address: cfg.address, festiveMode: !!cfg.festiveMode, pixKey: cfg.pixKey || '', pagamentoAutomatico: L.infiniteConfigurado(cfg), pixQrAtivo: L.mpConfigurado(cfg), schedule: cfg.schedule, scheduleExceptions: cfg.scheduleExceptions, horariosTexto: L.textoHorarios(cfg.schedule), services });
    }

    if (req.method === 'GET' && action === 'photos') {
      const photos = (await L.kv.hgetall('photos')) || {};
      return L.send(res, 200, { ok: true, photos });
    }

    if (req.method === 'GET' && action === 'availability') {
      const month = String(req.query.month || L.monthKey(L.todayStr()));
      const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const blocked = await L.listBlockedDates();
      const hoje = L.cuiabaTodayStr();
      const agora = L.cuiabaNowStr();
      const days = {};
      const fechados = []; // dias sem atendimento (semana padrão ou dia especial fechado)
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        // Horários daquele dia: semana padrão editável, com o dia
        // especial (exceção) mandando mais — inclusive abrir um dia
        // normalmente fechado, como a folga da semana dela.
        const slots = L.horariosDoDia(cfg, iso);
        if (!slots.length) fechados.push(iso);
        // Dia bloqueado pela Mirian: nenhum horário, como se estivesse
        // esgotado — o bloqueio ganha até do horário especial do dia.
        if (blocked.includes(iso) || iso < hoje || iso < cfg.startDate || !slots.length) { days[iso] = []; continue; }
        const free = [];
        for (const h of slots) {
          if (iso === hoje && h <= agora) continue; // horário de hoje que já passou
          if (!(await L.kv.get('slot:' + iso + '|' + h))) free.push(h);
        }
        days[iso] = free; // vazio = dia Esgotado
      }
      return L.send(res, 200, { ok: true, month, startDate: cfg.startDate, days, blocked, fechados });
    }

    if (req.method === 'GET' && action === 'payment-status') {
      const booking = await L.getBooking(String(req.query.bookingId || ''));
      if (!booking || booking.cancelado) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      // Se o webhook ainda não chegou, mas a cliente voltou da InfinitePay
      // com os códigos da transação, confere direto com a InfinitePay.
      if (!booking.pago && req.query.transaction_nsu && req.query.slug && L.infiniteConfigurado(cfg)) {
        try {
          const check = await L.verificarPagamentoInfinitePay(cfg, booking, req.query.transaction_nsu, req.query.slug);
          if (check.confirmado) await L.marcarPagoInfinitePay(booking, { ...check.dados, transaction_nsu: req.query.transaction_nsu, invoice_slug: req.query.slug });
        } catch (e) {}
      }
      // Pix dentro do site (Mercado Pago): a tela do QR Code pergunta de
      // 2 em 2 segundos; se o webhook ainda não chegou, confere o
      // pagamento direto no Mercado Pago e confirma na hora.
      if (!booking.pago && booking.mpPaymentId && L.mpConfigurado(cfg)) {
        try {
          const check = await L.verificarPagamentoMercadoPago(cfg, booking);
          if (check.confirmado) await L.marcarPagoMercadoPago(booking, booking.mpPaymentId);
        } catch (e) {}
      }
      // Resposta enxuta, sem nome/telefone/nascimento da cliente.
      return L.send(res, 200, { ok: true, pago: !!booking.pago, pagamento: booking.pagamento, servico: booking.servico, data: booking.data, hora: booking.hora, preco: booking.preco, valorOriginal: booking.valorOriginal || booking.preco, descontoCupom: booking.descontoCupom || 0, cupomCodigo: booking.cupomCodigo || '', cupomPercentual: booking.cupomPercentual || 0, valorAgora: booking.valorAgora, whatsapp: cfg.whatsapp });
    }

    // Cupom de desconto: a cliente digita o código que a Mirian divulgou
    // (ex.: no Instagram) e toca em Aplicar. Aqui só conferimos ESTE
    // código — a lista de cupons nunca sai do servidor. Se valer,
    // devolve o % e, com o procedimento escolhido, os valores já com o
    // desconto para a tela mostrar. Nada é consumido nesta conferência:
    // o uso só conta quando a reserva é criada de verdade (book).
    if (req.method === 'POST' && action === 'validate-coupon') {
      const b = L.readBody(req);
      const codigo = L.normalizarCodigoCupom(b.codigo);
      if (!codigo) return L.send(res, 200, { ok: true, valido: false, error: 'Digite o código do cupom.' });
      const svc = b.servicoId ? await L.getService(String(b.servicoId)) : null;
      const v = await L.validarCupomParaReserva(cfg, codigo, String(b.data || ''), svc && svc.ativo ? svc : null);
      if (!v.ok) return L.send(res, 200, { ok: true, valido: false, codigo, error: v.error });
      const resposta = { ok: true, valido: true, codigo: v.cupom.codigo, descontoPercentual: v.descontoPercentual, descricao: v.cupom.descricao || '' };
      if (svc && svc.ativo) {
        const valores = L.calcularValores(svc.preco, v.descontoPercentual, 'pagar_no_dia');
        resposta.valorOriginal = valores.valorOriginal;
        resposta.descontoCupom = valores.descontoCupom;
        resposta.valorComCupom = valores.preco;
      }
      return L.send(res, 200, resposta);
    }

    if (req.method === 'POST' && action === 'book') {
      const b = L.readBody(req);
      const svc = await L.getService(String(b.servicoId || ''));
      if (!svc || !svc.ativo) return L.send(res, 400, { ok: false, error: 'Serviço inválido ou indisponível.' });
      if (cfg.festiveMode && b.pagamento === 'pagar_no_dia')
        return L.send(res, 400, { ok: false, error: 'No modo festivo, a reserva é com pagamento antecipado (Pix sinal de 50%, Pix integral ou cartão de crédito).' });
      if (!['pix_sinal', 'pix_integral', 'cartao_integral', 'pagar_no_dia'].includes(b.pagamento))
        return L.send(res, 400, { ok: false, error: 'Forma de pagamento inválida.' });
      // Cartão de crédito só existe com o pagamento automático ligado:
      // sem InfinitePay configurada não há como cobrar, então recusa aqui
      // no servidor também (a página nem mostra a opção nesse caso).
      if (b.pagamento === 'cartao_integral' && !L.infiniteConfigurado(cfg))
        return L.send(res, 400, { ok: false, error: 'Pagamento com cartão indisponível no momento. Escolha Pix ou pagar no dia.' });
      const nome = String(b.nome || '').trim();
      const whats = L.normPhone(b.whatsapp);
      const nasc = String(b.nascimento || '');
      if (nome.split(/\s+/).length < 2) return L.send(res, 400, { ok: false, error: 'Informe o nome completo.' });
      if (whats.length < 10 || whats.length > 11) return L.send(res, 400, { ok: false, error: 'WhatsApp inválido.' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc)) return L.send(res, 400, { ok: false, error: 'Informe a data de nascimento.' });
      const data = String(b.data || ''), hora = String(b.hora || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return L.send(res, 400, { ok: false, error: 'Data inválida.' });
      if (data < L.cuiabaTodayStr()) return L.send(res, 400, { ok: false, error: 'Essa data já passou.' });
      if (data < cfg.startDate) return L.send(res, 400, { ok: false, error: 'Os atendimentos começam em ' + cfg.startDate + '.' });
      // Dia bloqueado pela Mirian: rejeitado no servidor, mesmo que alguém
      // tente reservar direto pela API sem passar pelo calendário. O
      // bloqueio ganha até do horário especial daquele dia.
      if (await L.isBlockedDate(data)) return L.send(res, 400, { ok: false, error: 'Esse dia está indisponível — a Mirian não atende nessa data. Escolha outro dia.' });
      // Horário precisa ser um dos horários de atendimento daquele dia
      // (semana padrão editável ou dia especial), conferido no servidor.
      if (!L.horariosDoDia(cfg, data).includes(hora))
        return L.send(res, 400, { ok: false, error: 'Horário indisponível nesse dia. Escolha um dos horários de atendimento.' });
      if (data === L.cuiabaTodayStr() && hora <= L.cuiabaNowStr())
        return L.send(res, 400, { ok: false, error: 'Esse horário de hoje já passou. Escolha outro horário.' });

      // Cupom de desconto (opcional): conferido de novo aqui, no
      // servidor — código ativo, dia do agendamento dentro do período
      // e limite de usos. Cupom inválido recusa a reserva com
      // explicação: nunca cobra o valor cheio de quem digitou um
      // código esperando o desconto.
      const vCupom = await L.validarCupomParaReserva(cfg, b.cupomCodigo, data, svc);
      if (!vCupom.ok) return L.send(res, 400, { ok: false, error: vCupom.error });
      const cupom = vCupom.cupom;

      // Preço SEMPRE do servidor — nunca do que veio do navegador.
      // Primeiro o cupom sobre o preço do procedimento; depois as
      // regras de sempre sobre o valor com cupom: sinal 50%, Pix
      // integral é o valor com cupom exato (os 5% do Pix não somam com
      // cupom), cartão e pagar no dia são o valor com cupom.
      const valores = L.calcularValores(svc.preco, cupom ? vCupom.descontoPercentual : 0, b.pagamento);
      const preco = valores.preco;
      const valorAgora = valores.valorAgora;
      const id = L.uid();

      // BLOQUEIO ATÔMICO: só uma reserva consegue gravar a chave do horário.
      // SET NX do Redis: se a chave já existe, devolve null e a reserva é recusada.
      const claimed = await L.kv.set('slot:' + data + '|' + hora, id, { nx: true });
      if (!claimed) return L.send(res, 409, { ok: false, error: 'Esse horário acabou de ser reservado por outra cliente. Escolha outro horário.' });

      // Consome um uso do cupom (atômico): se o limite acabou de ser
      // atingido por outra cliente, libera o horário e recusa.
      if (cupom) {
        const uso = await L.consumirUsoCupom(cupom);
        if (!uso.ok) {
          await L.kv.del('slot:' + data + '|' + hora);
          return L.send(res, 400, { ok: false, error: uso.error });
        }
      }

      const booking = { id, data, hora, servicoId: svc.id, servico: svc.nome, preco, valorOriginal: valores.valorOriginal, descontoCupom: valores.descontoCupom, cupomId: cupom ? cupom.id : '', cupomCodigo: cupom ? cupom.codigo : '', cupomPercentual: cupom ? vCupom.descontoPercentual : 0, nome, whatsapp: whats, nascimento: nasc, pagamento: b.pagamento, valorAgora, status: 'confirmado', pago: false, eventId: '', cancelado: false, criadoEm: new Date().toISOString() };
      await L.saveBooking(booking);
      let calendarOk = false;
      try { const evId = await L.createCalendarEvent(cfg, booking); if (evId) { booking.eventId = evId; await L.saveBooking(booking); calendarOk = true; } } catch (e) { calendarOk = false; }
      // Avisa a Mirian no celular (push). Melhor esforço, com limite de
      // 2,5 s: se falhar ou demorar, a reserva já está salva e a resposta
      // não espera — o agendamento nunca falha por causa da notificação.
      try { await Promise.race([L.notifyBooking(booking), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
      // Pix dentro do site (Mercado Pago): com o access token cadastrado,
      // o Pix (sinal ou integral, inclusive no modo festivo) gera o QR
      // Code dinâmico aqui mesmo — a cliente paga sem sair do site e a
      // confirmação chega sozinha (webhook + conferência na tela do QR).
      // Se a criação do QR falhar, cai para o link da InfinitePay (se
      // configurado) e, por último, para a chave Pix + comprovante.
      // Cartão de crédito continua sempre no checkout da InfinitePay.
      let paymentUrl = '';
      let pixQr = null;
      const ehPix = b.pagamento === 'pix_sinal' || b.pagamento === 'pix_integral';
      if (ehPix && L.mpConfigurado(cfg)) {
        try {
          pixQr = await L.criarPixMercadoPago(cfg, booking, L.originFromReq(req));
          if (pixQr) {
            booking.mpPaymentId = pixQr.paymentId;
            booking.mpExpiraEm = pixQr.expiraEm;
            await L.saveBooking(booking);
          }
        } catch (e) { pixQr = null; }
      }
      if (!pixQr && (ehPix || b.pagamento === 'cartao_integral') && L.infiniteConfigurado(cfg)) {
        try {
          paymentUrl = await L.criarLinkInfinitePay(cfg, booking, L.originFromReq(req));
          if (paymentUrl) { booking.paymentLink = paymentUrl; await L.saveBooking(booking); }
        } catch (e) { paymentUrl = ''; }
      }
      return L.send(res, 200, { ok: true, bookingId: id, servico: svc.nome, preco, valorOriginal: valores.valorOriginal, descontoCupom: valores.descontoCupom, cupomCodigo: booking.cupomCodigo, cupomPercentual: booking.cupomPercentual, valorAgora, pagamento: b.pagamento, pixKey: cfg.pixKey || '', paymentUrl, pixQr, calendarOk, whatsapp: cfg.whatsapp });
    }

    // QR Code expirou sem pagamento: gera um código novo para a MESMA
    // reserva (mesmo valor, calculado no servidor). O id da reserva é
    // aleatório e só a cliente que reservou o conhece.
    if (req.method === 'POST' && action === 'pix-novo-codigo') {
      const b = L.readBody(req);
      const booking = await L.getBooking(String(b.bookingId || ''));
      if (!booking || booking.cancelado) return L.send(res, 404, { ok: false, error: 'Reserva não encontrada.' });
      if (booking.pago) return L.send(res, 200, { ok: true, pago: true });
      if (booking.pagamento !== 'pix_sinal' && booking.pagamento !== 'pix_integral')
        return L.send(res, 400, { ok: false, error: 'Esta reserva não é de Pix.' });
      if (!L.mpConfigurado(cfg)) return L.send(res, 400, { ok: false, error: 'Pix dentro do site indisponível no momento.' });
      const pixQr = await L.criarPixMercadoPago(cfg, booking, L.originFromReq(req));
      if (!pixQr) return L.send(res, 502, { ok: false, error: 'Não foi possível gerar um novo código agora. Tente de novo em instantes.' });
      booking.mpPaymentId = pixQr.paymentId;
      booking.mpExpiraEm = pixQr.expiraEm;
      await L.saveBooking(booking);
      return L.send(res, 200, { ok: true, pago: false, pixQr, valorAgora: booking.valorAgora });
    }

    return L.send(res, 404, { ok: false, error: 'Ação desconhecida.' });
  } catch (e) {
    return L.send(res, 500, { ok: false, error: 'Erro no servidor. Tente de novo.' });
  }
};
