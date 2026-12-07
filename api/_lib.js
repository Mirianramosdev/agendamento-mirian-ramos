// api/_lib.js — biblioteca compartilhada das API routes (Vercel Serverless, Node 20).
// Banco de dados: Vercel KV (Redis gerenciado, persiste entre deploys).
// NADA é guardado só no navegador da cliente e nada some a cada deploy:
// agendamentos, clientes, despesas, estoque e configurações vivem no KV.
// A chave Pix e a senha da admin nunca vão para o código do front-end.
const { kv } = require('@vercel/kv');
const crypto = require('crypto');

const DEFAULT_CONFIG = {
  startDate: '2027-01-25', // início dos atendimentos — a Mirian muda na admin
  whatsapp: '5579998628286',
  whatsappDisplay: '(79) 99862-8286',
  address: 'Rua Santa Fé, 242S, Centro, Lucas do Rio Verde, CEP 78460-019',
  calendarId: 'studiomrnails7@gmail.com',
  timePercent: 15, // % do valor bruto = "o tempo dela" (único número que ela define)
  festiveMode: false,
  pixKey: '', // ela preenche na admin; NUNCA escrever a chave aqui no código
};

const SERVICES_SEED = [
  { id: 'along-nailart', nome: 'Alongamento + Nail Art', preco: 170, ehManutencao: false, ativo: true },
  { id: 'along-simples', nome: 'Alongamento Simples', preco: 140, ehManutencao: false, ativo: true },
  { id: 'blindagem', nome: 'Blindagem', preco: 90, ehManutencao: false, ativo: true },
  { id: 'esmalte-gel', nome: 'Esmaltação em Gel', preco: 60, ehManutencao: false, ativo: true },
  { id: 'manut-nailart', nome: 'Manutenção + Nail Art', preco: 140, ehManutencao: true, ativo: true },
  { id: 'manut-simples', nome: 'Manutenção Simples', preco: 120, ehManutencao: true, ativo: true },
  { id: 'remocao-gel', nome: 'Remoção de esmaltação em gel', preco: 50, ehManutencao: false, ativo: true },
  { id: 'remocao-along', nome: 'Remoção de alongamento', preco: 80, ehManutencao: false, ativo: true },
];

// Horários por dia da semana (0=dom ... 6=sáb). Domingo: fechado.
const SLOTS = { 1: ['18:30', '20:00'], 2: ['18:30', '20:00'], 3: ['18:30', '20:00'], 4: ['18:30', '20:00'], 5: ['18:30', '20:00'], 6: ['14:00', '16:00', '18:00', '20:00'] };
const SLOT_HOURS = 2;

const uid = () => 'id-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthKey = (iso) => String(iso).slice(0, 7);
const normName = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const normPhone = (s) => String(s || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const parseDate = (iso) => { const p = String(iso).split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); };
function send(res, status, obj) { res.status(status).json(obj); }
function readBody(req) { return req.body && typeof req.body === 'object' ? req.body : {}; }

// ---- Config / serviços (com seed na primeira chamada) ----
async function getConfig() {
  const cfg = await kv.hgetall('config');
  if (!cfg || !Object.keys(cfg).length) { await kv.hset('config', DEFAULT_CONFIG); return { ...DEFAULT_CONFIG }; }
  return { ...DEFAULT_CONFIG, ...cfg };
}
async function setConfig(key, value) { await kv.hset('config', { [key]: value }); }
async function listServices() {
  let list = await kv.get('services');
  if (!list) { await kv.set('services', SERVICES_SEED); return SERVICES_SEED; }
  return list;
}
async function getService(id) { return (await listServices()).find((s) => s.id === id) || null; }

// ---- Agendamentos ----
async function getBooking(id) { return kv.get('booking:' + id); }
async function listBookings() {
  const ids = (await kv.smembers('bookings:ids')) || [];
  const out = [];
  for (const id of ids) { const b = await kv.get('booking:' + id); if (b) out.push(b); }
  out.sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
  return out;
}
async function saveBooking(b) { await kv.set('booking:' + b.id, b); await kv.sadd('bookings:ids', b.id); }

// ---- Dias bloqueados pela Mirian (não atende nesse dia) ----
// Guardados num conjunto no KV ('blocked:dates'): a API pública só lê,
// só a admin (com senha) pode bloquear/desbloquear. Bloquear um dia não
// cancela reservas que já existem nele — só impede novas reservas.
async function listBlockedDates() {
  const list = (await kv.smembers('blocked:dates')) || [];
  return list.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))).sort();
}
async function isBlockedDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return false;
  return (await listBlockedDates()).includes(String(iso));
}
async function blockDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return { ok: false, error: 'Data inválida.' };
  if (String(iso) < todayStr()) return { ok: false, error: 'Essa data já passou.' };
  await kv.sadd('blocked:dates', String(iso));
  return { ok: true };
}
async function unblockDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return { ok: false, error: 'Data inválida.' };
  await kv.srem('blocked:dates', String(iso));
  return { ok: true };
}

// ---- Admin: senha com hash (scrypt + salt), sessão com expiração ----
function hashSenha(senha, salt) { return crypto.scryptSync(String(senha), salt, 64).toString('hex'); }
async function adminHasPassword() { return !!(await kv.get('admin:hash')); }
async function adminCreatePassword(senha) {
  if (await adminHasPassword()) return { ok: false, error: 'A senha já foi criada. Use o login.' };
  if (!senha || String(senha).length < 6) return { ok: false, error: 'A senha precisa ter pelo menos 6 caracteres.' };
  const salt = crypto.randomBytes(16).toString('hex');
  await kv.set('admin:salt', salt);
  await kv.set('admin:hash', hashSenha(senha, salt));
  return adminLogin(senha);
}
async function adminLogin(senha) {
  const hash = await kv.get('admin:hash'); const salt = await kv.get('admin:salt');
  if (!hash) return { ok: false, error: 'Nenhuma senha criada ainda.' };
  if (hashSenha(senha, salt) !== hash) return { ok: false, error: 'Senha incorreta.' };
  const token = uid() + uid();
  await kv.set('session:' + token, Date.now() + 30 * 60 * 1000, { ex: 30 * 60 }); // 30 min
  return { ok: true, token };
}
async function adminAutenticado(token) {
  if (!token) return false;
  const exp = await kv.get('session:' + token);
  return !!(exp && Number(exp) > Date.now());
}
async function adminLogout(token) { if (token) await kv.del('session:' + token); return { ok: true }; }
function authFromReq(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : (readBody(req).token || req.query.token || '');
}

// ---- Google Agenda (opcional; sem credencial, a reserva continua válida) ----
function calendarClient() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const creds = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    const { google } = require('googleapis');
    const auth = new google.auth.JWT({ email: creds.client_email, key: creds.private_key, scopes: ['https://www.googleapis.com/auth/calendar'] });
    return google.calendar({ version: 'v3', auth });
  } catch (e) { return null; }
}
async function createCalendarEvent(cfg, booking) {
  const cal = calendarClient();
  if (!cal) return '';
  const p = String(booking.hora).split(':');
  const start = parseDate(booking.data); start.setHours(Number(p[0]), Number(p[1]), 0, 0);
  const end = new Date(start.getTime() + SLOT_HOURS * 60 * 60 * 1000);
  const pag = booking.pagamento === 'pix_sinal' ? `Sinal 50% Pix (R$ ${booking.valorAgora.toFixed(2).replace('.', ',')} + R$ ${(booking.preco - booking.valorAgora).toFixed(2).replace('.', ',')} no dia)`
    : booking.pagamento === 'pix_integral' ? `Pix integral (R$ ${booking.valorAgora.toFixed(2).replace('.', ',')})` : 'Pagar no dia';
  const ev = await cal.events.insert({
    calendarId: cfg.calendarId || process.env.CALENDAR_ID || 'primary',
    requestBody: {
      summary: `${booking.servico} — ${booking.nome}`,
      description: `Cliente: ${booking.nome}\nWhatsApp: ${booking.whatsapp}\nProcedimento: ${booking.servico}\nValor: R$ ${booking.preco.toFixed(2).replace('.', ',')}\nPagamento: ${pag}\nReserva: ${booking.id}`,
      location: cfg.address, start: { dateTime: start.toISOString(), timeZone: 'America/Cuiaba' }, end: { dateTime: end.toISOString(), timeZone: 'America/Cuiaba' },
    },
  });
  return ev.data.id || '';
}

module.exports = { kv, DEFAULT_CONFIG, SERVICES_SEED, SLOTS, SLOT_HOURS, uid, money, todayStr, monthKey, normName, normPhone, parseDate, send, readBody, getConfig, setConfig, listServices, getService, getBooking, listBookings, saveBooking, listBlockedDates, isBlockedDate, blockDate, unblockDate, adminHasPassword, adminCreatePassword, adminLogin, adminAutenticado, adminLogout, authFromReq, createCalendarEvent };
