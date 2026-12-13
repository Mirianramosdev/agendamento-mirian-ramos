// api/infinitepay-webhook.js — aviso automático da InfinitePay quando um
// pagamento do Checkout Integrado é aprovado.
// ATENÇÃO: o webhook da InfinitePay NÃO tem assinatura, ou seja, qualquer
// pessoa que descobrir este endereço pode mandar um aviso falso. Por isso
// o aviso sozinho NUNCA marca a reserva como paga: primeiro perguntamos à
// InfinitePay (payment_check) e só marcamos pago se ela responder
// paid: true para esta reserva, com o valor esperado.
// Resposta rápida: 200 quando está tudo certo (inclusive aviso repetido
// de uma reserva já paga); 400 quando algo não confere, para a
// InfinitePay reenviar o aviso depois.
const L = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return L.send(res, 405, { ok: false, error: 'Método não permitido.' });
    const b = L.readBody(req);
    const orderNsu = String(b.order_nsu || '');
    const transactionNsu = String(b.transaction_nsu || '');
    const slug = String(b.invoice_slug || b.slug || '');
    if (!orderNsu) return L.send(res, 400, { ok: false, error: 'Aviso sem order_nsu.' });

    const booking = await L.getBooking(orderNsu);
    if (!booking || booking.cancelado) return L.send(res, 400, { ok: false, error: 'Reserva não encontrada.' });
    // Aviso repetido de reserva já confirmada: responde 200 e não muda nada.
    if (booking.pago && booking.pagoVia === 'infinitepay') return L.send(res, 200, { ok: true, jaEstavaPago: true });

    const cfg = await L.getConfig();
    if (!L.infiniteConfigurado(cfg)) return L.send(res, 400, { ok: false, error: 'Pagamento automático não configurado.' });

    const check = await L.verificarPagamentoInfinitePay(cfg, booking, transactionNsu, slug);
    if (!check.confirmado) return L.send(res, 400, { ok: false, error: 'Pagamento não confirmado pela InfinitePay.' });

    await L.marcarPagoInfinitePay(booking, { ...check.dados, transaction_nsu: transactionNsu, invoice_slug: slug });
    return L.send(res, 200, { ok: true });
  } catch (e) {
    return L.send(res, 400, { ok: false, error: 'Erro ao processar o aviso.' });
  }
};
