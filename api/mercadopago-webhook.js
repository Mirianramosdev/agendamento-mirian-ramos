// api/mercadopago-webhook.js — aviso automático do Mercado Pago quando
// um pagamento Pix muda de estado (notification_url da cobrança).
// O aviso sozinho NUNCA marca a reserva como paga: buscamos o pagamento
// direto na API do Mercado Pago (com o access token guardado no
// servidor) e só marcamos pago se status for 'approved', o
// external_reference for o id desta reserva e o valor bater com o
// esperado. Aviso falso ou de outra cobrança não confirma nada.
// Respostas: 200 quando o aviso foi processado (inclusive pagamento
// ainda pendente ou aviso repetido de reserva já paga); 400 quando
// algo não confere, para o Mercado Pago reenviar o aviso depois.
const L = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return L.send(res, 405, { ok: false, error: 'Método não permitido.' });
    const b = L.readBody(req);
    // Formatos do aviso: { type: 'payment', data: { id } } ou
    // ?topic=payment&id=... na URL. Aceitamos os dois.
    const paymentId = String((b.data && b.data.id) || b.id || req.query['data.id'] || req.query.id || '');
    if (!paymentId) return L.send(res, 400, { ok: false, error: 'Aviso sem id do pagamento.' });

    const cfg = await L.getConfig();
    if (!L.mpConfigurado(cfg)) return L.send(res, 400, { ok: false, error: 'Pix do Mercado Pago não configurado.' });

    const r = await L.buscarPagamentoMP(cfg, paymentId);
    if (!r || r.status < 200 || r.status >= 300 || !r.data)
      return L.send(res, 400, { ok: false, error: 'Pagamento não encontrado no Mercado Pago.' });

    const booking = await L.getBooking(String(r.data.external_reference || ''));
    if (!booking || booking.cancelado) return L.send(res, 400, { ok: false, error: 'Reserva não encontrada.' });
    // Aviso repetido de reserva já confirmada: responde 200 e não muda nada.
    if (booking.pago) return L.send(res, 200, { ok: true, jaEstavaPago: true });
    // Pagamento ainda pendente (QR gerado, cliente não pagou): o aviso
    // foi processado, nada a confirmar ainda.
    if (r.data.status !== 'approved') return L.send(res, 200, { ok: true, confirmado: false, status: r.data.status || '' });
    // Aprovado, mas valor ou referência não batem com esta reserva:
    // não confirma (proteção contra aviso forjado ou cobrança trocada).
    if (!L.pagamentoMPConfirma(booking, r.data))
      return L.send(res, 400, { ok: false, error: 'Pagamento não confere com a reserva.' });

    await L.marcarPagoMercadoPago(booking, paymentId);
    return L.send(res, 200, { ok: true, confirmado: true });
  } catch (e) {
    return L.send(res, 400, { ok: false, error: 'Erro ao processar o aviso.' });
  }
};
