// api/push.js — notificações push (Web Push / VAPID) da Mirian.
// POST { action, token?, subscription? }
//   vapid-public-key -> chave pública VAPID (sem login; só a pública)
//   subscribe        -> só admin: guarda a inscrição push dela no KV
//   unsubscribe      -> só admin: remove a inscrição
//   test             -> só admin: manda uma notificação de teste para ela
// GET ?action=vapid-public-key -> igual ao POST, sem login.
// As chaves VAPID vivem SÓ nas variáveis de ambiente da Vercel:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
// (a privada nunca vai para o código nem para o GitHub).
// Sem essas variáveis, a API avisa que as notificações não estão
// configuradas — e nenhum agendamento falha por causa disso.
const L = require('./_lib');

module.exports = async (req, res) => {
  try {
    const body = req.method === 'POST' ? L.readBody(req) : {};
    const action = body.action || req.query.action || '';

    if (action === 'vapid-public-key') {
      const pub = process.env.VAPID_PUBLIC_KEY || '';
      if (!pub) return L.send(res, 200, { ok: false, error: 'Notificações ainda não configuradas. Faltam as chaves VAPID nas variáveis de ambiente da Vercel.' });
      return L.send(res, 200, { ok: true, publicKey: pub });
    }

    // Daqui em diante, só a Mirian (com a senha da área privada).
    const token = body.token || L.authFromReq(req);
    if (!(await L.adminAutenticado(token))) return L.send(res, 401, { ok: false, error: 'Sessão expirada. Entre de novo.' });

    if (action === 'subscribe') {
      const sub = body.subscription;
      if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth)
        return L.send(res, 400, { ok: false, error: 'Inscrição de notificação inválida.' });
      await L.savePushSub(sub);
      return L.send(res, 200, { ok: true });
    }
    if (action === 'unsubscribe') {
      await L.removePushSub(body.subscription || null);
      return L.send(res, 200, { ok: true });
    }
    if (action === 'test') {
      const r = await L.sendPushToAll({
        title: 'Notificação de teste — Mirian Ramos',
        body: 'Está funcionando! Quando uma cliente agendar, o aviso chega aqui com o nome dela, o procedimento, o dia e o horário.',
      });
      if (!r.configured) return L.send(res, 200, { ok: false, error: 'Notificações ainda não configuradas. Faltam as chaves VAPID nas variáveis de ambiente da Vercel.' });
      if (!r.sent) return L.send(res, 200, { ok: false, error: 'Nenhum celular inscrito. Ative as notificações neste celular primeiro.' });
      return L.send(res, 200, { ok: true, sent: r.sent });
    }
    return L.send(res, 404, { ok: false, error: 'Ação desconhecida.' });
  } catch (e) {
    return L.send(res, 500, { ok: false, error: 'Erro no servidor. Tente de novo.' });
  }
};
