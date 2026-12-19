// api/_lib.js — biblioteca compartilhada das API routes (Vercel Serverless, Node 20).
// Banco de dados: Vercel KV (Redis gerenciado, persiste entre deploys).
// NADA é guardado só no navegador da cliente e nada some a cada deploy:
// agendamentos, clientes, despesas, estoque e configurações vivem no KV.
// A chave Pix e a senha da admin nunca vão para o código do front-end.
const { kv } = require('@vercel/kv');
const crypto = require('crypto');

// Dias e horários de atendimento editáveis pela Mirian na área dela
// (aba "Dias e horários"). A semana padrão é a de sempre: seg a sex
// 18:30 e 20:00, sábado 14:00, 16:00, 18:00 e 20:00, domingo fechado.
// Fica guardado na config do KV como texto JSON (schedule /
// scheduleExceptions); config antiga sem esses campos usa o padrão,
// sem perder nada do que já está salvo.
const DEFAULT_SCHEDULE = {
  0: { aberto: false, horarios: [] },
  1: { aberto: true, horarios: ['18:30', '20:00'] },
  2: { aberto: true, horarios: ['18:30', '20:00'] },
  3: { aberto: true, horarios: ['18:30', '20:00'] },
  4: { aberto: true, horarios: ['18:30', '20:00'] },
  5: { aberto: true, horarios: ['18:30', '20:00'] },
  6: { aberto: true, horarios: ['14:00', '16:00', '18:00', '20:00'] },
};

const DEFAULT_CONFIG = {
  startDate: '2026-12-08', // início dos atendimentos — a Mirian atende já em dezembro (mudou 2026-12-08)
  whatsapp: '5579998628286',
  whatsappDisplay: '(79) 99862-8286',
  address: 'Rua Santa Fé, 242S, Centro, Lucas do Rio Verde, CEP 78460-019',
  calendarId: 'studiomrnails7@gmail.com',
  timePercent: 15, // % do valor bruto = "o tempo dela" (único número que ela define)
  festiveMode: false,
  pixKey: '', // ela preenche na admin; NUNCA escrever a chave aqui no código
  // Pagamento automático (InfinitePay Checkout Integrado): ela cola a
  // InfiniteTag e a chave de API nas Configurações da área dela. A chave
  // fica só no servidor (KV) e NUNCA é devolvida para navegador nenhum —
  // nem para a página pública, nem para a admin (lá só aparece "salva").
  infiniteTag: '',
  infiniteApiKey: '',
  // Diagnóstico do pagamento automático: último erro ao criar o link de
  // pagamento (status HTTP + mensagem da InfinitePay, SEM a chave), para
  // aparecer nas Configurações da área dela. Limpo quando um link é
  // criado com sucesso ou quando ela salva tag/chave de novo.
  infiniteUltimoErro: '',
  infiniteUltimoErroEm: '',
  // Pix dentro do site (Mercado Pago): ela cola o access token nas
  // Configurações da área dela. O token fica só no servidor (KV) e
  // NUNCA é devolvido para navegador nenhum — nem para a página
  // pública (que só recebe pixQrAtivo sim/não), nem para a admin
  // (lá só aparece "salvo ••••"). mpPayerEmail é o e-mail do studio
  // usado como pagador na cobrança Pix, para a cliente não precisar
  // informar e-mail nem CPF.
  mpAccessToken: '',
  mpPayerEmail: '',
  mpUltimoErro: '',
  mpUltimoErroEm: '',
  // Dias e horários de atendimento (JSON): schedule = semana padrão
  // por dia da semana (0=dom ... 6=sáb); scheduleExceptions = dia
  // específico com horário especial ou fechado (ex.: a folga da semana
  // dela, que muda toda semana, com o dia inteiro aberto).
  schedule: JSON.stringify(DEFAULT_SCHEDULE),
  scheduleExceptions: '{}',
  // Cupons de desconto (JSON): lista que a Mirian cadastra na aba
  // "Cupons" da área dela (ex.: NATAL10 com 10% para agendamentos de
  // 24 e 25/12, divulgado no Instagram). O contador de usos de cada
  // cupom fica numa chave própria do KV (coupon:uses:<id>) para o
  // incremento ser atômico e o limite de usos nunca passar.
  coupons: '[]',
  // Pacotes mensais (JSON): definições completas editáveis na aba
  // Pacotes mensais. Vazio/ausente = os 10 pacotes padrão abaixo.
  packages: '[]',
};

const SERVICES_SEED = [
  { id: 'along-nailart', nome: 'Alongamento + Nail Art', preco: 170, ehManutencao: false, ativo: true },
  { id: 'along-simples', nome: 'Alongamento Simples', preco: 140, ehManutencao: false, ativo: true },
  { id: 'blindagem', nome: 'Blindagem', preco: 90, ehManutencao: false, ativo: true },
  { id: 'esmalte-gel', nome: 'Esmaltação em Gel', preco: 60, ehManutencao: false, ativo: true },
  { id: 'esmalte-gel-pe', nome: 'Esmaltação em Gel — Pé', preco: 60, ehManutencao: false, ativo: true },
  { id: 'manut-nailart', nome: 'Manutenção + Nail Art', preco: 140, ehManutencao: true, ativo: true },
  { id: 'manut-simples', nome: 'Manutenção Simples', preco: 120, ehManutencao: true, ativo: true },
  { id: 'remocao-gel', nome: 'Remoção de esmaltação em gel', preco: 50, ehManutencao: false, ativo: true },
  { id: 'remocao-along', nome: 'Remoção de alongamento', preco: 80, ehManutencao: false, ativo: true },
];

// Horários padrão por dia da semana (0=dom ... 6=sáb), derivados da
// semana padrão acima. Os horários de verdade vêm da config editável
// (horariosDoDia); SLOTS fica só como referência do padrão inicial.
const SLOTS = { 1: ['18:30', '20:00'], 2: ['18:30', '20:00'], 3: ['18:30', '20:00'], 4: ['18:30', '20:00'], 5: ['18:30', '20:00'], 6: ['14:00', '16:00', '18:00', '20:00'] };
const SLOT_HOURS = 2;

const uid = () => 'id-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthKey = (iso) => String(iso).slice(0, 7);
const normName = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const normPhone = (s) => String(s || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const parseDate = (iso) => { const p = String(iso).split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); };
// "Hoje" no fuso da Mirian (America/Cuiaba), não no fuso do servidor da
// Vercel (UTC): à noite em Lucas do Rio Verde já é o dia seguinte em UTC,
// e o dashboard mostraria a agenda do dia errado.
function cuiabaTodayStr(agora) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Cuiaba', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora || new Date());
  const p = {}; parts.forEach((x) => { p[x.type] = x.value; });
  return p.year + '-' + p.month + '-' + p.day;
}
// "Agora" (HH:MM) no fuso da Mirian: horário de hoje que já passou não
// pode ser reservado, mesmo com o servidor da Vercel em UTC.
function cuiabaNowStr(agora) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Cuiaba', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(agora || new Date());
  const p = {}; parts.forEach((x) => { p[x.type] = x.value; });
  return p.hour + ':' + p.minute;
}
function cuiabaDataExtenso(agora) {
  const s = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Cuiaba', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(agora || new Date());
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function send(res, status, obj) { res.status(status).json(obj); }
function readBody(req) { return req.body && typeof req.body === 'object' ? req.body : {}; }

// ---- Dias e horários de atendimento (editáveis pela Mirian) ----
// schedule: { 0..6: { aberto, horarios: ['HH:MM', ...] } } (0=dom).
// scheduleExceptions: { 'AAAA-MM-DD': { fechado, horarios: [...] } } —
// o dia específico manda mais que a semana padrão: fechado = sem
// atendimento naquele dia; aberto = só aqueles horários naquele dia
// (é assim que ela abre o dia inteiro na folga da semana). Dia
// bloqueado (aba Dias bloqueados) manda mais que tudo: sem horários.
const HORARIO_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
// Lista de horários limpa: só HH:MM válido, sem repetir, em ordem.
function normalizarHorarios(lista) {
  if (!Array.isArray(lista)) return [];
  return [...new Set(lista.map((h) => String(h || '').trim()).filter((h) => HORARIO_RE.test(h)))].sort();
}
function parseJsonSeguro(valor, padrao) {
  if (valor && typeof valor === 'object') return valor;
  try { const v = JSON.parse(String(valor || '')); return v && typeof v === 'object' ? v : padrao; } catch (e) { return padrao; }
}
// Semana completa e válida a partir do que estiver salvo: dia que
// falta ou vem torto volta para o padrão daquele dia (config antiga,
// de antes desta aba existir, simplesmente usa a semana de sempre).
function normalizarSchedule(bruto) {
  const salvo = parseJsonSeguro(bruto, {});
  const out = {};
  for (let d = 0; d <= 6; d++) {
    const padrao = DEFAULT_SCHEDULE[d];
    const dia = salvo[d] !== undefined ? salvo[d] : salvo[String(d)];
    if (!dia || typeof dia !== 'object') { out[d] = { aberto: padrao.aberto, horarios: [...padrao.horarios] }; continue; }
    const horarios = normalizarHorarios(dia.horarios);
    out[d] = { aberto: dia.aberto === true || dia.aberto === 'true', horarios };
  }
  return out;
}
function normalizarExcecoes(bruto) {
  const salvo = parseJsonSeguro(bruto, {});
  const out = {};
  for (const [data, exc] of Object.entries(salvo)) {
    if (!DATA_RE.test(data) || !exc || typeof exc !== 'object') continue;
    out[data] = { fechado: exc.fechado === true || exc.fechado === 'true', horarios: normalizarHorarios(exc.horarios) };
  }
  return out;
}
// Validação estrita do que ela salva na aba: horário inválido ou dia
// aberto sem nenhum horário é recusado com explicação, nunca salvo torto.
function validarSchedule(bruto) {
  if (!bruto || typeof bruto !== 'object') return { ok: false, error: 'Dias e horários inválidos.' };
  const nomes = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const schedule = {};
  for (let d = 0; d <= 6; d++) {
    const dia = bruto[d] !== undefined ? bruto[d] : bruto[String(d)];
    if (!dia || typeof dia !== 'object') return { ok: false, error: 'Faltou configurar ' + nomes[d] + '.' };
    const lista = Array.isArray(dia.horarios) ? dia.horarios : [];
    for (const h of lista) {
      if (!HORARIO_RE.test(String(h || '').trim()))
        return { ok: false, error: 'Horário inválido em ' + nomes[d] + ': use o formato HH:MM, por exemplo 18:30.' };
    }
    const horarios = normalizarHorarios(lista);
    const aberto = dia.aberto === true || dia.aberto === 'true';
    if (aberto && !horarios.length)
      return { ok: false, error: 'Você marcou que atende ' + (d === 0 || d === 6 ? 'no ' : 'na ') + nomes[d] + ', mas não colocou nenhum horário. Adicione pelo menos um horário ou marque "Não atende".' };
    schedule[d] = { aberto, horarios };
  }
  return { ok: true, schedule };
}
function validarExcecao(data, fechado, horariosBrutos) {
  if (!DATA_RE.test(String(data || ''))) return { ok: false, error: 'Escolha o dia do horário especial.' };
  if (String(data) < cuiabaTodayStr()) return { ok: false, error: 'Esse dia já passou. Escolha um dia de hoje em diante.' };
  const lista = Array.isArray(horariosBrutos) ? horariosBrutos : [];
  for (const h of lista) {
    if (!HORARIO_RE.test(String(h || '').trim()))
      return { ok: false, error: 'Horário inválido: use o formato HH:MM, por exemplo 08:00.' };
  }
  const horarios = normalizarHorarios(lista);
  const ehFechado = fechado === true || fechado === 'true';
  if (!ehFechado && !horarios.length)
    return { ok: false, error: 'Adicione pelo menos um horário para esse dia, ou escolha "Fechar neste dia".' };
  return { ok: true, excecao: { fechado: ehFechado, horarios: ehFechado ? [] : horarios } };
}
// Horários de atendimento de uma data: exceção do dia manda mais que a
// semana padrão. (Dia bloqueado é conferido à parte e ganha de tudo.)
function horariosDoDia(cfg, iso) {
  const exc = (cfg.scheduleExceptions || {})[iso];
  if (exc) return exc.fechado ? [] : [...exc.horarios];
  const dia = (cfg.schedule || DEFAULT_SCHEDULE)[parseDate(iso).getDay()];
  return dia && dia.aberto ? [...dia.horarios] : [];
}
const fmtHoraTexto = (h) => { const [hh, mm] = String(h).split(':'); return Number(hh) + 'h' + (mm === '00' ? '' : mm); };
const juntarLista = (itens) => itens.length <= 1 ? (itens[0] || '') : itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1];
// Texto dos horários para o topo do site, gerado da semana padrão:
// dias seguidos com os mesmos horários viram um grupo só, ex.:
// "Seg a sex, 18h30 e 20h · Sábado, 14h, 16h, 18h e 20h".
// A página da cliente gera o mesmo texto no navegador (client.js).
function textoHorarios(schedule) {
  const ordem = [1, 2, 3, 4, 5, 6, 0]; // segunda ... domingo
  const curto = { 0: 'Dom', 1: 'Seg', 2: 'Ter', 3: 'Qua', 4: 'Qui', 5: 'Sex', 6: 'Sáb' };
  const longo = { 0: 'Domingo', 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado' };
  const grupos = [];
  for (const d of ordem) {
    const dia = schedule[d];
    if (!dia || !dia.aberto || !dia.horarios.length) continue;
    const chave = dia.horarios.join(',');
    const ultimo = grupos[grupos.length - 1];
    // Só junta se for o dia seguinte na ordem e com os mesmos horários.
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
// Dias da semana fechados, para o texto completo (ex.: "Domingo fechado").
function textoDiasFechados(schedule) {
  const ordem = [1, 2, 3, 4, 5, 6, 0];
  const longo = { 0: 'Domingo', 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado' };
  const fechados = ordem.filter((d) => { const dia = schedule[d]; return !dia || !dia.aberto || !dia.horarios.length; });
  if (!fechados.length) return '';
  return juntarLista(fechados.map((d) => longo[d])) + (fechados.length === 1 ? ' fechado' : ' fechados');
}

// ---- Cupons de desconto (aba "Cupons" da área da Mirian) ----
// Ela cadastra o cupom (ex.: NATAL10, 10%, só para agendamentos de
// 24 e 25/12) e divulga no Instagram; a cliente digita o código no
// agendamento e o desconto entra sozinho. Quem decide é o servidor:
// a página pública só pergunta se o código vale (sem ver a lista de
// cupons) e a reserva recalcula todos os valores aqui.
// Ordem dos descontos (decisão da Mirian, 2026-12-17): com cupom, o
// valor com cupom é o valor FINAL — os 5% do Pix integral NÃO somam
// (ex.: modelo de R$ 90 paga R$ 90 no Pix integral). Sem cupom, o Pix
// integral mantém os 5% de desconto de sempre. Sinal é 50% do valor
// com cupom, cartão e pagar no dia são o valor com cupom. Na reserva, `preco` é o valor FINAL com cupom
// (é ele que Pix/cartão/finanças/dashboard usam) e ficam guardados
// também valorOriginal, descontoCupom, cupomCodigo e cupomPercentual,
// para a Mirian saber que a cliente veio daquela promoção.
function normalizarCodigoCupom(codigo) {
  return String(codigo || '').trim().toUpperCase().replace(/\s+/g, '');
}
const MODOS_CUPOM = ['todos', 'procedimento', 'por_procedimento'];
const pctCupom = (v) => Math.round(Number(v) * 100) / 100;
function normalizarCupons(bruto) {
  const salvo = parseJsonSeguro(bruto, []);
  if (!Array.isArray(salvo)) return [];
  const out = [];
  for (const c of salvo) {
    if (!c || typeof c !== 'object') continue;
    const codigo = normalizarCodigoCupom(c.codigo);
    if (!codigo) continue;
    // Cupom antigo (sem modo) = todos os procedimentos, mesma %.
    const modo = MODOS_CUPOM.includes(c.modo) ? c.modo : 'todos';
    const pct = Number(c.descontoPercentual);
    const percentuais = {};
    if (c.percentuaisPorProcedimento && typeof c.percentuaisPorProcedimento === 'object') {
      for (const [id, v] of Object.entries(c.percentuaisPorProcedimento)) {
        const n = Number(v);
        if (id && n > 0 && n <= 90) percentuais[String(id)] = pctCupom(n);
      }
    }
    if (modo === 'por_procedimento') {
      if (!Object.keys(percentuais).length) continue;
    } else if (!(pct > 0)) continue;
    out.push({
      id: String(c.id || codigo),
      codigo,
      descontoPercentual: pct > 0 ? pctCupom(pct) : 0,
      modo,
      procedimentoId: modo === 'procedimento' ? String(c.procedimentoId || '') : '',
      percentuaisPorProcedimento: modo === 'por_procedimento' ? percentuais : {},
      ativo: c.ativo !== false && c.ativo !== 'false',
      validadeInicio: DATA_RE.test(String(c.validadeInicio || '')) ? String(c.validadeInicio) : '',
      validadeFim: DATA_RE.test(String(c.validadeFim || '')) ? String(c.validadeFim) : '',
      limiteUsos: Number(c.limiteUsos) > 0 ? Math.floor(Number(c.limiteUsos)) : null,
      descricao: String(c.descricao || '').slice(0, 120),
    });
  }
  return out;
}
// % que o cupom dá NESTE procedimento (0 = não se aplica a ele):
// todos = mesma %; procedimento = só no escolhido;
// por_procedimento = a % cadastrada para ele (0/vazio = não vale).
function percentualCupomPara(cupom, servicoId) {
  if (!cupom) return 0;
  if (cupom.modo === 'procedimento')
    return servicoId && cupom.procedimentoId === String(servicoId) ? Number(cupom.descontoPercentual) || 0 : 0;
  if (cupom.modo === 'por_procedimento') {
    const v = servicoId ? Number((cupom.percentuaisPorProcedimento || {})[String(servicoId)]) : 0;
    return v > 0 ? v : 0;
  }
  return Number(cupom.descontoPercentual) || 0;
}
// Validação do que ela salva na aba: código repetido, desconto fora de
// 1–90% ou período torto são recusados com explicação, nunca salvos.
function validarCupomInput(body, existentes, editandoId, servicos) {
  const codigo = normalizarCodigoCupom(body && body.codigo);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(codigo))
    return { ok: false, error: 'Código inválido: use letras e números, sem espaços, por exemplo NATAL10.' };
  const modo = MODOS_CUPOM.includes(body && body.modo) ? body.modo : 'todos';
  const listaServicos = Array.isArray(servicos) ? servicos : [];
  const pctValido = (v) => Number(v) >= 1 && Number(v) <= 90;
  let pct = Number(body && body.descontoPercentual);
  let procedimentoId = '';
  let percentuais = {};
  if (modo === 'por_procedimento') {
    const bruto = (body && body.percentuaisPorProcedimento) || {};
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto))
      return { ok: false, error: 'Coloque a porcentagem de desconto de cada procedimento (0 ou vazio = cupom não vale para ele).' };
    for (const [id, v] of Object.entries(bruto)) {
      if (v === '' || v === null || v === undefined || Number(v) === 0) continue;
      if (listaServicos.length && !listaServicos.find((sv) => sv.id === id))
        return { ok: false, error: 'Procedimento não encontrado na lista de porcentagens do cupom.' };
      if (!pctValido(v))
        return { ok: false, error: 'Porcentagem inválida: cada desconto precisa ser de 1 a 90 (0 ou vazio = cupom não vale para aquele procedimento).' };
      percentuais[String(id)] = pctCupom(v);
    }
    if (!Object.keys(percentuais).length)
      return { ok: false, error: 'Coloque a porcentagem de pelo menos um procedimento.' };
    pct = 0;
  } else {
    if (!pctValido(pct))
      return { ok: false, error: 'Desconto inválido: coloque um número de 1 a 90 (por exemplo, 10 para 10%).' };
    if (modo === 'procedimento') {
      procedimentoId = String((body && body.procedimentoId) || '');
      if (!procedimentoId || (listaServicos.length && !listaServicos.find((sv) => sv.id === procedimentoId)))
        return { ok: false, error: 'Escolha o procedimento em que este cupom vale.' };
    }
  }
  const inicio = String((body && body.validadeInicio) || '').trim();
  const fim = String((body && body.validadeFim) || '').trim();
  if (inicio && !DATA_RE.test(inicio)) return { ok: false, error: 'Data inicial inválida.' };
  if (fim && !DATA_RE.test(fim)) return { ok: false, error: 'Data final inválida.' };
  if (inicio && fim && fim < inicio)
    return { ok: false, error: 'O período está invertido: a data final precisa ser depois da data inicial.' };
  let limite = null;
  const limiteBruto = body && body.limiteUsos;
  if (limiteBruto !== undefined && limiteBruto !== null && String(limiteBruto).trim() !== '' && Number(limiteBruto) !== 0) {
    if (!(Number(limiteBruto) > 0) || Math.floor(Number(limiteBruto)) !== Number(limiteBruto))
      return { ok: false, error: 'Limite de usos inválido: coloque um número inteiro (por exemplo, 20) ou deixe vazio para ilimitado.' };
    limite = Number(limiteBruto);
  }
  const repetido = (existentes || []).find((c) => c.codigo === codigo && c.id !== editandoId);
  if (repetido)
    return { ok: false, error: 'Já existe um cupom com o código ' + codigo + '. Use outro código ou edite o cupom que já existe.' };
  return {
    ok: true,
    cupom: {
      codigo,
      descontoPercentual: pctCupom(pct),
      modo,
      procedimentoId,
      percentuaisPorProcedimento: percentuais,
      ativo: !(body && (body.ativo === false || body.ativo === 'false')),
      validadeInicio: inicio,
      validadeFim: fim,
      limiteUsos: limite,
      descricao: String((body && body.descricao) || '').trim().slice(0, 120),
    },
  };
}
const chaveUsosCupom = (cupom) => 'coupon:uses:' + cupom.id;
async function usosDoCupom(cupom) { return Number(await kv.get(chaveUsosCupom(cupom))) || 0; }
async function cuponsComUsos(cupons) {
  const out = [];
  for (const c of cupons || []) out.push({ ...c, usos: await usosDoCupom(c) });
  return out;
}
async function salvarCupons(cupons) { await setConfig('coupons', JSON.stringify(cupons)); }
const fmtDataBRcupom = (iso) => String(iso || '').split('-').reverse().join('/');
// O cupom vale para um agendamento neste dia? (ativo, dia do
// atendimento dentro do período e limite de usos ainda não atingido).
// As mensagens são para a cliente ler, simples e sem revelar os
// outros cupons que a Mirian cadastrou.
function avaliarCupom(cupom, data, usos, servico) {
  if (!cupom || !cupom.ativo)
    return { ok: false, error: 'Cupom não encontrado ou não está ativo. Confira o código e tente de novo, ou apague o campo para agendar sem cupom.' };
  if (cupom.validadeInicio || cupom.validadeFim) {
    if (!DATA_RE.test(String(data || '')))
      return { ok: false, error: 'Escolha o dia do agendamento primeiro: este cupom vale só para dias específicos.' };
    if (cupom.validadeInicio && String(data) < cupom.validadeInicio)
      return { ok: false, error: 'Este cupom vale para agendamentos a partir de ' + fmtDataBRcupom(cupom.validadeInicio) + '. Escolha um dia desse período ou apague o código.' };
    if (cupom.validadeFim && String(data) > cupom.validadeFim)
      return { ok: false, error: 'Este cupom vale para agendamentos até ' + fmtDataBRcupom(cupom.validadeFim) + ' e não vale para o dia escolhido. Escolha outro dia ou apague o código.' };
  }
  if (cupom.limiteUsos && Number(usos || 0) >= cupom.limiteUsos)
    return { ok: false, error: 'Este cupom já atingiu o limite de usos. Apague o código para agendar sem cupom.' };
  // Procedimento: cupom de um procedimento só (ou % por procedimento)
  // não vale para os outros. Sem procedimento escolhido ainda, pede
  // para escolher primeiro — nunca aplica desconto errado.
  const servicoId = servico && typeof servico === 'object' ? servico.id : servico;
  if (cupom.modo && cupom.modo !== 'todos') {
    if (!servicoId)
      return { ok: false, error: 'Escolha o procedimento primeiro: este cupom vale só para procedimentos específicos.' };
    if (!(percentualCupomPara(cupom, servicoId) > 0)) {
      const nome = servico && servico.nome ? ' para ' + servico.nome : ' para o procedimento escolhido';
      return { ok: false, error: 'Este cupom não vale' + nome + '. Escolha outro procedimento ou apague o código para agendar sem cupom.' };
    }
  }
  return { ok: true, descontoPercentual: percentualCupomPara(cupom, servicoId) };
}
// Procura o cupom pelo código digitado (maiúsculas/minúsculas tanto
// faz) e confere se ele vale para o dia do agendamento.
async function validarCupomParaReserva(cfg, codigoBruto, data, servico) {
  const codigo = normalizarCodigoCupom(codigoBruto);
  if (!codigo) return { ok: true, cupom: null, descontoPercentual: 0 };
  const cupom = (cfg.coupons || []).find((c) => c.codigo === codigo) || null;
  if (!cupom) return { ok: false, error: avaliarCupom(null, data, 0).error };
  const v = avaliarCupom(cupom, data, await usosDoCupom(cupom), servico);
  return v.ok ? { ok: true, cupom, descontoPercentual: v.descontoPercentual } : { ok: false, error: v.error };
}
// Consome um uso do cupom de forma atômica (INCR do Redis): se duas
// clientes usarem a última vaga ao mesmo tempo, só uma passa — a outra
// devolve o incremento e a reserva é recusada com explicação.
async function consumirUsoCupom(cupom) {
  if (!cupom) return { ok: true };
  const usos = Number(await kv.incr(chaveUsosCupom(cupom))) || 0;
  if (cupom.limiteUsos && usos > cupom.limiteUsos) {
    await kv.decr(chaveUsosCupom(cupom));
    return { ok: false, error: 'Este cupom acabou de atingir o limite de usos. Apague o código para agendar sem cupom.' };
  }
  return { ok: true, usos };
}
// Cancelar/apagar a reserva devolve o uso do cupom (a vaga volta a
// valer para outra cliente). O selo cupomUsoDevolvido na reserva
// impede devolver duas vezes se cancelar de novo.
async function devolverUsoCupom(booking) {
  if (!booking || !booking.cupomId || booking.cupomUsoDevolvido) return;
  booking.cupomUsoDevolvido = true;
  const restantes = Number(await kv.decr('coupon:uses:' + booking.cupomId));
  if (restantes < 0) await kv.incr('coupon:uses:' + booking.cupomId); // nunca abaixo de zero
}
// Valores da reserva a partir do preço do procedimento e do cupom.
// preco (final, com cupom) é o que o resto do sistema usa. Pix integral:
// com cupom paga o valor com cupom exato (sem somar os 5%); sem cupom,
// 5% de desconto. Sinal é 50% do valor final.
function calcularValores(precoOriginal, descontoPercentual, pagamento) {
  const original = money(precoOriginal);
  const pct = Number(descontoPercentual) || 0;
  const preco = pct > 0 ? money(original * (1 - pct / 100)) : original;
  const descontoCupom = money(original - preco);
  const valorAgora = pagamento === 'pix_sinal' ? money(preco * 0.5)
    : pagamento === 'pix_integral' ? (pct > 0 ? preco : money(preco * 0.95))
    : pagamento === 'cartao_integral' ? preco : 0;
  return { valorOriginal: original, preco, descontoCupom, valorAgora };
}

// ---- Pacotes mensais ----
// A cliente compra o pacote pagando o valor cheio do pacote adiantado
// (Pix integral ou cartão; sem cupom e sem os 5% do Pix, porque o
// pacote já tem desconto) e agenda a primeira sessão na compra. As
// sessões restantes viram créditos ligados à identidade completa dela
// (nome + nascimento + WhatsApp): ao agendar um procedimento coberto,
// o site oferece "Usar meu pacote" e não cobra nada de novo. Validade
// de 40 dias a partir da primeira sessão, pessoal e intransferível.
// A receita entra uma vez só, na compra (a reserva da primeira sessão
// carrega o valor do pacote); sessões de crédito têm preço 0 para não
// contar duas vezes no dashboard/finanças. As sessões contam para a
// fidelidade como qualquer agendamento finalizado.
// Definições (o que está à venda) ficam na config (packages) e a
// Mirian edita tudo na aba Pacotes mensais; o pacote vendido guarda
// uma cópia (snapshot) do nome, preços, sessões e composição, então
// editar ou remover a definição nunca muda quem já comprou.
// Pacotes mensais padrão (os 10 de sempre). "composicao" são as
// linhas de visita que a Mirian monta no editor: cada linha tem
// rótulo, quantidade de visitas e o(s) procedimento(s) da visita —
// mão+pé são dois procedimentos na mesma visita e dura 3h30
// (210 min), bloqueando todos os horários sobrepostos. As visitas
// expandidas são o que a cliente agenda na compra (todas de uma
// vez); "sessoes" são os créditos por procedimento derivados da
// composição (cancelar uma visita devolve os créditos dela).
const DURACAO_VISITA_SIMPLES = 120; // 1h30–2h (bloco de 2h no calendário)
const DURACAO_VISITA_MAO_PE = 210; // 3h30 (até ~4h; 18:30 + 3h30 = 22:00)
const PACOTES_PADRAO = [
  { id: 'pacote-along-nailart', nome: 'Pacote Alongamento + Nail Art', categoria: 'Alongamento', conteudo: 'Aplicação + 2 manutenções com nail art', precoDe: 450, preco: 399, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Aplicação', quantidade: 1, servicoIds: ['along-nailart'] }, { rotulo: 'Manutenção', quantidade: 2, servicoIds: ['manut-nailart'] }] },
  { id: 'pacote-along-simples', nome: 'Pacote Alongamento Simples', categoria: 'Alongamento', conteudo: 'Aplicação + 2 manutenções simples', precoDe: 380, preco: 339, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Aplicação', quantidade: 1, servicoIds: ['along-simples'] }, { rotulo: 'Manutenção', quantidade: 2, servicoIds: ['manut-simples'] }] },
  { id: 'pacote-blindagem', nome: 'Pacote Blindagem', categoria: 'Mão', conteudo: '2 sessões de blindagem', precoDe: 160, preco: 144, ativo: true, validadeDias: 40, espacamentoMinDias: 7,
    composicao: [{ rotulo: 'Sessão', quantidade: 2, servicoIds: ['blindagem'] }] },
  { id: 'pacote-esmalte-gel', nome: 'Pacote Esmaltação em Gel', categoria: 'Mão', conteudo: '2 sessões de esmaltação em gel', precoDe: 120, preco: 108, ativo: true, validadeDias: 40, espacamentoMinDias: 7,
    composicao: [{ rotulo: 'Sessão', quantidade: 2, servicoIds: ['esmalte-gel'] }] },
  { id: 'pacote-esmalte-mao-pe', nome: 'Pacote Esmaltação em Gel — Mão + Pé', categoria: 'Mão + pé', conteudo: '2 visitas: esmaltação mão + pé', precoDe: 240, preco: 216, ativo: true, validadeDias: 40, espacamentoMinDias: 7,
    composicao: [{ rotulo: 'Visita (mão + pé)', quantidade: 2, servicoIds: ['esmalte-gel', 'esmalte-gel-pe'] }] },
  { id: 'pacote-blindagem-pe', nome: 'Pacote Blindagem + Pé', categoria: 'Mão + pé', conteudo: '2 visitas: blindagem + esmaltação do pé', precoDe: 280, preco: 252, ativo: true, validadeDias: 40, espacamentoMinDias: 7,
    composicao: [{ rotulo: 'Visita (mão + pé)', quantidade: 2, servicoIds: ['blindagem', 'esmalte-gel-pe'] }] },
  { id: 'pacote-along-nailart-pe', nome: 'Pacote Alongamento + Nail Art + Pé', categoria: 'Alongamento + pé', conteudo: 'Aplicação + 2 manutenções com pé', precoDe: 570, preco: 513, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Aplicação', quantidade: 1, servicoIds: ['along-nailart'] }, { rotulo: 'Manutenção + pé', quantidade: 2, servicoIds: ['manut-nailart', 'esmalte-gel-pe'] }] },
  { id: 'pacote-along-simples-pe', nome: 'Pacote Alongamento Simples + Pé', categoria: 'Alongamento + pé', conteudo: 'Aplicação + 2 manutenções com pé', precoDe: 500, preco: 450, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Aplicação', quantidade: 1, servicoIds: ['along-simples'] }, { rotulo: 'Manutenção + pé', quantidade: 2, servicoIds: ['manut-simples', 'esmalte-gel-pe'] }] },
  { id: 'pacote-manut-nailart-pe', nome: 'Pacote Manutenção + Nail Art + Pé', categoria: 'Manutenção + pé', conteudo: '2 manutenções com nail art + pé', precoDe: 400, preco: 360, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Manutenção + pé', quantidade: 2, servicoIds: ['manut-nailart', 'esmalte-gel-pe'] }] },
  { id: 'pacote-manut-simples-pe', nome: 'Pacote Manutenção Simples + Pé', categoria: 'Manutenção + pé', conteudo: '2 manutenções simples + pé', precoDe: 360, preco: 324, ativo: true, validadeDias: 40, espacamentoMinDias: 10,
    composicao: [{ rotulo: 'Manutenção + pé', quantidade: 2, servicoIds: ['manut-simples', 'esmalte-gel-pe'] }] },
];
const REGRAS_PACOTE = 'Você já agenda o dia e o horário de todas as sessões na compra do pacote. Pagamento adiantado no Pix ou cartão. Validade de 40 dias a partir da primeira sessão (cobrindo as sessões agendadas). Pacote pessoal e intransferível. Falta sem aviso conta como sessão usada. Cupom de desconto não acumula com pacote. Se acontecer algum imprevisto, fale com a Mirian no WhatsApp para ver a possibilidade de trocar o dia ou o horário de uma sessão. Visita mão + pé dura cerca de 3h30 a 4h.';
// Definições dos pacotes à venda — autonomia total da Mirian na aba
// Pacotes mensais: nome, categoria, descrição, composição das visitas
// (linhas com quantidade + procedimento(s) de cada visita, incluindo
// mão+pé), valor anterior (de), valor atual, validade, espaçamento
// mínimo entre sessões e ativo. Ela adiciona, duplica, desativa e
// remove pacotes; o site da cliente e o agendamento leem tudo daqui.
//
// Formato salvo na config (packages): { versao: 2, definicoes: [...] }
// com a definição COMPLETA de cada pacote — remover um pacote padrão
// não faz ele voltar, e lista vazia significa nenhum pacote à venda.
// Compatibilidade: o formato antigo era uma lista só com
// { id, preco, precoDe, ativo } por cima dos 10 pacotes padrão (ou
// '[]' = padrão puro); ele continua sendo lido do mesmo jeito até a
// primeira edição completa, que grava o formato novo sem perder nada.
// O pacote VENDIDO guarda snapshot (nome, descrição, preços, sessões
// e composição da época da compra): editar ou remover a definição
// nunca muda o pacote de quem já comprou.
function duracaoVisita(servicoIds) { return (servicoIds || []).length > 1 ? DURACAO_VISITA_MAO_PE : DURACAO_VISITA_SIMPLES; }
const textoPacote = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max || 120);
const inteiroPacote = (v, min, max, padrao) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao;
};
// Nomes conhecidos dos procedimentos padrão, para montar as sessões
// mesmo sem consultar a lista de serviços (a normalização é síncrona).
// Ao salvar pelo editor, o servidor resolve o nome atual de cada
// procedimento e guarda junto; renomear um procedimento depois não
// quebra o pacote (o agendamento usa o nome atual do procedimento).
const NOMES_SERVICOS_PADRAO = {};
for (const sv of SERVICES_SEED) NOMES_SERVICOS_PADRAO[sv.id] = sv.nome;
// Linhas curtas do cartão da cliente, geradas da composição, ex.:
// "2 manutenções + nail art (mão)" / "2 esmaltações em gel (pé)".
// Procedimento novo que ela criar entra pelo nome dele.
const ROTULOS_RESUMO_PACOTE = {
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
function linhasResumoPacote(sessoes) {
  return (sessoes || []).map((s) => {
    const q = Math.max(1, Math.floor(Number(s.quantidade)) || 1);
    const rotulo = ROTULOS_RESUMO_PACOTE[s.servicoId];
    if (rotulo) return q + ' ' + rotulo[q > 1 ? 1 : 0];
    let nome = textoPacote(s.servicoNome || s.servicoId, 80)
      .replace(/\s*[—–-]\s*Pé$/i, ' (pé)')
      .replace(/\s*[—–-]\s*Mão$/i, ' (mão)');
    nome = nome.charAt(0).toLowerCase() + nome.slice(1);
    return q + '× ' + nome;
  });
}
// Composição limpa: linhas { rotulo, quantidade, servicoIds }.
// Aceita também o formato antigo de visitas já expandidas (cada
// visita vira uma linha de quantidade 1).
function normalizarComposicaoPacote(bruto) {
  const linhasBrutas = Array.isArray(bruto && bruto.composicao) ? bruto.composicao
    : Array.isArray(bruto && bruto.visitas) ? bruto.visitas.map((v) => ({ rotulo: v && v.rotulo, quantidade: 1, servicoIds: v && v.servicoIds }))
    : [];
  const linhas = [];
  for (const linha of linhasBrutas.slice(0, 12)) {
    if (!linha || typeof linha !== 'object') continue;
    const servicoIds = [...new Set((Array.isArray(linha.servicoIds) ? linha.servicoIds : [])
      .map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 4);
    if (!servicoIds.length) continue;
    linhas.push({
      rotulo: textoPacote(linha.rotulo, 60) || 'Sessão',
      quantidade: inteiroPacote(linha.quantidade, 1, 12, 1),
      servicoIds,
    });
  }
  return linhas;
}
// Expande a composição nas visitas que a cliente agenda na compra,
// na ordem, com rótulo numerado quando a linha tem quantidade > 1
// ("1ª manutenção", "Visita 1 (mão + pé)", "Sessão 2"...). Visita com
// mais de um procedimento (mão+pé) dura 3h30.
function expandirComposicaoPacote(composicao) {
  const visitas = [];
  for (const linha of composicao || []) {
    for (let i = 1; i <= linha.quantidade; i++) {
      let rotulo = linha.rotulo;
      if (linha.quantidade > 1) {
        if (/^visita\b/i.test(rotulo)) rotulo = rotulo.replace(/^visita\b/i, 'Visita ' + i);
        else if (/manuten/i.test(rotulo)) rotulo = i + 'ª ' + rotulo.charAt(0).toLowerCase() + rotulo.slice(1);
        else rotulo = rotulo + ' ' + i;
      }
      visitas.push({ rotulo, servicoIds: [...linha.servicoIds], duracaoMin: duracaoVisita(linha.servicoIds) });
    }
  }
  return visitas;
}
// Créditos por procedimento a partir da composição (quantidade total
// de cada procedimento no pacote), na ordem em que aparecem.
function sessoesDaComposicao(composicao, nomesPorId) {
  const ordem = [];
  const porId = {};
  for (const linha of composicao || []) {
    for (const servicoId of linha.servicoIds) {
      if (!porId[servicoId]) {
        porId[servicoId] = { servicoId, servicoNome: (nomesPorId && nomesPorId[servicoId]) || NOMES_SERVICOS_PADRAO[servicoId] || servicoId, quantidade: 0 };
        ordem.push(porId[servicoId]);
      }
      porId[servicoId].quantidade += linha.quantidade;
    }
  }
  return ordem;
}
function espacamentoPadraoPacote(composicao, servicosPorId) {
  for (const linha of composicao || []) {
    for (const servicoId of linha.servicoIds) {
      const sv = servicosPorId && servicosPorId[servicoId];
      if ((sv && sv.ehManutencao) || /(^|[-_])(along|manut)/i.test(servicoId)
        || /alongamento|manuten/i.test((sv && sv.nome) || NOMES_SERVICOS_PADRAO[servicoId] || '')) return 10;
    }
  }
  return 7;
}
// Uma definição completa e pronta para uso (site, agendamento, admin):
// campos limpos + visitas expandidas, sessões, linhas do cartão e
// totais derivados da composição. `base` é o pacote padrão de mesmo
// id, para preencher o que faltar numa definição salva antiga.
function normalizarDefinicaoPacote(bruto, base) {
  const d = bruto && typeof bruto === 'object' ? bruto : {};
  const b = base || {};
  const composicao = normalizarComposicaoPacote(d.composicao || d.visitas ? d : b);
  if (!composicao.length) return null;
  const nomesSalvos = {};
  if (Array.isArray(d.sessoes)) for (const s of d.sessoes) if (s && s.servicoId && s.servicoNome) nomesSalvos[String(s.servicoId)] = textoPacote(s.servicoNome, 80);
  const sessoes = sessoesDaComposicao(composicao, nomesSalvos);
  const visitas = expandirComposicaoPacote(composicao);
  const preco = Number(d.preco) > 0 ? money(d.preco) : (Number(b.preco) > 0 ? money(b.preco) : 0);
  const precoDe = Number(d.precoDe) > 0 ? money(d.precoDe) : (Number(b.precoDe) > 0 ? money(b.precoDe) : preco);
  const linhasResumo = linhasResumoPacote(sessoes);
  return {
    id: textoPacote(d.id || b.id, 80),
    nome: textoPacote(d.nome, 80) || textoPacote(b.nome, 80) || 'Pacote mensal',
    categoria: textoPacote(d.categoria, 40) || textoPacote(b.categoria, 40) || 'Pacotes',
    conteudo: textoPacote(d.conteudo, 160) || textoPacote(b.conteudo, 160) || linhasResumo.join(' + '),
    preco, precoDe, economia: money(Math.max(0, precoDe - preco)),
    ativo: d.ativo !== false && d.ativo !== 'false',
    validadeDias: inteiroPacote(d.validadeDias != null ? d.validadeDias : b.validadeDias, 7, 365, 40),
    espacamentoMinDias: d.espacamentoMinDias != null && d.espacamentoMinDias !== ''
      ? inteiroPacote(d.espacamentoMinDias, 0, 60, espacamentoPadraoPacote(composicao))
      : (b.espacamentoMinDias != null ? inteiroPacote(b.espacamentoMinDias, 0, 60, 7) : espacamentoPadraoPacote(composicao)),
    composicao, sessoes, visitas, linhasResumo,
    primeiraSessaoServicoId: visitas[0].servicoIds[0],
    totalSessoes: sessoes.reduce((t, x) => t + x.quantidade, 0),
    totalVisitas: visitas.length,
  };
}
const ehDefinicaoCompletaPacote = (d) => !!(d && typeof d === 'object'
  && (Array.isArray(d.composicao) || Array.isArray(d.visitas) || d.nome || d.categoria || d.conteudo));
function normalizarDefinicoesPacotes(bruto) {
  const salvo = parseJsonSeguro(bruto, []);
  const padraoPorId = {};
  for (const p of PACOTES_PADRAO) padraoPorId[p.id] = p;
  // Formato novo: lista completa e definitiva (pode ser vazia).
  const listaCompleta = salvo && !Array.isArray(salvo) && Array.isArray(salvo.definicoes) ? salvo.definicoes
    : Array.isArray(salvo) && salvo.some(ehDefinicaoCompletaPacote) ? salvo
    : null;
  if (listaCompleta) {
    const vistos = new Set();
    const out = [];
    for (const d of listaCompleta) {
      const def = normalizarDefinicaoPacote(d, d && padraoPorId[String(d.id || '')]);
      if (!def || !def.id || vistos.has(def.id)) continue;
      vistos.add(def.id);
      out.push(def);
    }
    return out;
  }
  // Formato antigo: só preço/de/ativo por cima dos 10 padrão.
  const porId = {};
  if (Array.isArray(salvo)) for (const d of salvo) if (d && d.id) porId[String(d.id)] = d;
  return PACOTES_PADRAO.map((padrao) => normalizarDefinicaoPacote({ ...padrao, ...(porId[padrao.id] || {}), id: padrao.id }, padrao));
}
// Grava a lista completa (formato novo). Só os campos da definição —
// derivados (visitas, sessões, linhas) são recalculados na leitura,
// exceto o nome dos procedimentos, guardado para o cartão e para o
// snapshot de quem comprar.
async function salvarDefinicoesPacotes(defs) {
  const definicoes = (defs || []).map((d) => {
    const def = normalizarDefinicaoPacote(d);
    if (!def) return null;
    return { id: def.id, nome: def.nome, categoria: def.categoria, conteudo: def.conteudo,
      preco: def.preco, precoDe: def.precoDe, ativo: def.ativo,
      validadeDias: def.validadeDias, espacamentoMinDias: def.espacamentoMinDias,
      composicao: def.composicao, sessoes: def.sessoes };
  }).filter(Boolean);
  await setConfig('packages', JSON.stringify({ versao: 2, definicoes }));
  return definicoes;
}
// Validação estrita do que a Mirian salva no editor de pacotes:
// nome, valores e composição precisam fazer sentido, e todo
// procedimento da composição precisa existir. O preço NUNCA vem da
// cliente — quem compra paga o que está salvo aqui, conferido no
// servidor na hora da reserva.
function validarDefinicaoPacoteInput(body, servicos) {
  const b = body && typeof body === 'object' ? body : {};
  const nome = textoPacote(b.nome, 80);
  if (nome.length < 3) return { ok: false, error: 'Dê um nome para o pacote, por exemplo "Pacote Blindagem + Pé".' };
  const categoria = textoPacote(b.categoria, 40) || 'Pacotes';
  const conteudo = textoPacote(b.conteudo, 160);
  const preco = money(b.preco), precoDe = money(b.precoDe);
  if (!(preco > 0) || preco > 100000) return { ok: false, error: 'Informe o valor atual do pacote, maior que zero.' };
  if (!(precoDe > 0) || precoDe > 100000) return { ok: false, error: 'Informe o valor anterior (de) do pacote, maior que zero.' };
  if (precoDe < preco) return { ok: false, error: 'O valor anterior (de) não pode ser menor que o valor atual do pacote.' };
  const linhasBrutas = Array.isArray(b.composicao) ? b.composicao : [];
  if (!linhasBrutas.length) return { ok: false, error: 'Monte a composição do pacote: adicione pelo menos uma visita com o procedimento dela.' };
  if (linhasBrutas.length > 12) return { ok: false, error: 'O pacote tem linhas de visita demais. Junte visitas iguais usando a quantidade.' };
  const servicosPorId = {};
  for (const sv of servicos || []) servicosPorId[sv.id] = sv;
  const composicao = [];
  let totalVisitas = 0;
  for (let i = 0; i < linhasBrutas.length; i++) {
    const linha = linhasBrutas[i] || {};
    const servicoIds = [...new Set((Array.isArray(linha.servicoIds) ? linha.servicoIds : [])
      .map((id) => String(id || '').trim()).filter(Boolean))];
    if (!servicoIds.length)
      return { ok: false, error: 'Na visita ' + (i + 1) + ' da composição, marque pelo menos um procedimento.' };
    if (servicoIds.length > 4)
      return { ok: false, error: 'Na visita ' + (i + 1) + ', marque no máximo 4 procedimentos por visita.' };
    for (const servicoId of servicoIds) {
      if (!servicosPorId[servicoId])
        return { ok: false, error: 'Um procedimento da visita ' + (i + 1) + ' não existe mais. Confira a composição do pacote.' };
    }
    const quantidade = Math.floor(Number(linha.quantidade));
    if (!(quantidade >= 1 && quantidade <= 12))
      return { ok: false, error: 'Na visita ' + (i + 1) + ', a quantidade de visitas precisa ser de 1 a 12.' };
    totalVisitas += quantidade;
    composicao.push({ rotulo: textoPacote(linha.rotulo, 60) || 'Sessão', quantidade, servicoIds });
  }
  if (totalVisitas > 24) return { ok: false, error: 'O pacote ficou com visitas demais (' + totalVisitas + '). O máximo é 24 visitas por pacote.' };
  const validadeDias = b.validadeDias == null || b.validadeDias === '' ? 40 : Math.floor(Number(b.validadeDias));
  if (!(validadeDias >= 7 && validadeDias <= 365))
    return { ok: false, error: 'A validade do pacote precisa ser de 7 a 365 dias.' };
  const espacamentoMinDias = b.espacamentoMinDias == null || b.espacamentoMinDias === ''
    ? espacamentoPadraoPacote(composicao, servicosPorId)
    : Math.floor(Number(b.espacamentoMinDias));
  if (!(espacamentoMinDias >= 0 && espacamentoMinDias <= 60))
    return { ok: false, error: 'Os dias mínimos entre uma sessão e outra precisam ser de 0 a 60.' };
  const nomesPorId = {};
  for (const sv of servicos || []) nomesPorId[sv.id] = sv.nome;
  const sessoes = sessoesDaComposicao(composicao, nomesPorId);
  return { ok: true, definicao: {
    nome, categoria,
    conteudo: conteudo || linhasResumoPacote(sessoes).join(' + '),
    preco, precoDe,
    ativo: b.ativo !== false && b.ativo !== 'false',
    validadeDias, espacamentoMinDias, composicao, sessoes,
  } };
}
const minutosDoHorario = (hora) => { const p = String(hora).split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); };
const horarioDeMinutos = (min) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
// Horários de atendimento que uma visita ocupa: todos os inícios de
// horário dentro do intervalo [início, início+duração). Visita simples
// ocupa só o próprio horário (como sempre foi); mão+pé de 3h30 às
// 18:30 ocupa 18:30 e 20:00. Devolve [] se não cabe no dia: o fim
// precisa ser até o fechamento (último horário + 2h, ex.: 22:00).
function slotsOcupadosVisita(cfg, data, hora, duracaoMin) {
  const horarios = horariosDoDia(cfg, data);
  if (!horarios.includes(hora)) return [];
  const inicio = minutosDoHorario(hora);
  const fim = inicio + (duracaoMin || DURACAO_VISITA_SIMPLES);
  const fechamento = Math.max(...horarios.map(minutosDoHorario)) + DURACAO_VISITA_SIMPLES;
  if (fim > fechamento) return [];
  return horarios.filter((h) => { const m = minutosDoHorario(h); return m >= inicio && m < fim; });
}
function rotulosSessoesPacote(def) { return def.visitas.map((v) => v.rotulo); }
function sessoesEsperadasPacote(def) {
  return def.visitas.map((v) => ({ servicoId: v.servicoIds[0], servicoIds: v.servicoIds, rotulo: v.rotulo, duracaoMin: duracaoVisita(v.servicoIds) }));
}
const diasEntre = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
// Todas as visitas agendadas na compra, em ordem, com espaçamento
// mínimo (alongamento/manutenção: 10 dias entre visitas, ideal 15–20
// na manutenção; blindagem/esmaltação: 7 dias). A validade cobre a
// última visita agendada, mesmo que passe um pouco dos 40 dias.
function validarSessoesPacote(def, entrada) {
  const esperadas = sessoesEsperadasPacote(def);
  if (!Array.isArray(entrada) || entrada.length !== esperadas.length)
    return { ok: false, error: 'Escolha o dia e o horário de todas as ' + esperadas.length + ' sessões do pacote para continuar.' };
  const minimo = def.espacamentoMinDias != null ? def.espacamentoMinDias : (/along|manut/.test(def.id) ? 10 : 7);
  const sessoes = [];
  const slots = new Set();
  for (let i = 0; i < esperadas.length; i++) {
    const e = entrada[i] || {};
    const data = String(e.data || ''), hora = String(e.hora || '');
    const idsEntrada = Array.isArray(e.servicoIds) ? e.servicoIds.map(String) : e.servicoId ? [String(e.servicoId)] : null;
    if (idsEntrada && idsEntrada.join(',') !== esperadas[i].servicoIds.join(','))
      return { ok: false, error: 'As sessões do pacote precisam ser agendadas na ordem: ' + esperadas.map((x) => x.rotulo).join(', ') + '.' };
    if (!DATA_RE.test(data) || !HORARIO_RE.test(hora))
      return { ok: false, error: 'Escolha o dia e o horário da sessão "' + esperadas[i].rotulo + '".' };
    const chave = data + '|' + hora;
    if (slots.has(chave)) return { ok: false, error: 'Duas sessões do pacote não podem ser no mesmo dia e horário.' };
    slots.add(chave);
    if (i > 0) {
      const diff = diasEntre(sessoes[i - 1].data, data);
      if (diff < minimo)
        return { ok: false, error: 'A sessão "' + esperadas[i].rotulo + '" precisa ser pelo menos ' + minimo + ' dias depois da anterior' + (minimo >= 10 ? ' (o ideal da manutenção é de 15 a 20 dias)' : '') + '. Escolha um dia mais para frente.' };
    }
    sessoes.push({ ...esperadas[i], data, hora });
  }
  return { ok: true, sessoes, validadeInicio: sessoes[0].data, validadeFim: sessoes[sessoes.length - 1].data };
}
// Libera todos os horários que a reserva bloqueia (visita mão+pé
// bloqueia dois; reserva comum, um).
async function liberarSlotsReserva(booking) {
  const slots = Array.isArray(booking.slotsBloqueados) && booking.slotsBloqueados.length
    ? booking.slotsBloqueados : [booking.data + '|' + booking.hora];
  for (const chave of slots) await kv.del('slot:' + chave);
}
const identidadeCliente = (nome, nascimento, whatsapp) => normName(nome) + '|' + String(nascimento || '') + '|' + normPhone(whatsapp);
function somarDias(iso, dias) {
  const d = parseDate(iso); d.setDate(d.getDate() + dias);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const chaveUsosPacote = (pacoteId, servicoId) => 'package:used:' + pacoteId + ':' + servicoId;
async function usosPacote(pacoteId, servicoId) { return Number(await kv.get(chaveUsosPacote(pacoteId, servicoId))) || 0; }
// Pacote vendido enriquecido: sessões usadas/restantes pelos contadores
// atômicos do KV e status calculado (cancelado / aguardando pagamento /
// expirado / esgotado / ativo).
async function enriquecerPacote(pacote) {
  if (!pacote) return null;
  const sessoes = [];
  let restantesTotal = 0, usadasTotal = 0;
  for (const s of pacote.sessoes || []) {
    const usadas = Math.min(s.quantidade, await usosPacote(pacote.id, s.servicoId));
    const restantes = Math.max(0, s.quantidade - usadas);
    restantesTotal += restantes; usadasTotal += usadas;
    sessoes.push({ ...s, usadas, restantes });
  }
  const hoje = cuiabaTodayStr();
  const status = pacote.cancelado ? 'cancelado'
    : !pacote.pago ? 'aguardando_pagamento'
    : restantesTotal <= 0 ? 'esgotado'
    : pacote.validadeFim && hoje > pacote.validadeFim ? 'expirado' : 'ativo';
  return { ...pacote, sessoes, restantesTotal, usadasTotal, status };
}
async function getPackage(id) { const p = await kv.get('package:' + id); return p ? enriquecerPacote(p) : null; }
async function getPackageBruto(id) { return kv.get('package:' + id); }
async function savePackage(pacote) {
  const { sessoes, restantesTotal, usadasTotal, status, ...bruto } = pacote;
  bruto.sessoes = (sessoes || []).map(({ servicoId, servicoNome, quantidade }) => ({ servicoId, servicoNome, quantidade }));
  await kv.set('package:' + bruto.id, bruto);
  await kv.sadd('packages:ids', bruto.id);
}
async function listPackages() {
  const ids = (await kv.smembers('packages:ids')) || [];
  const out = [];
  for (const id of ids) { const p = await kv.get('package:' + id); if (p) out.push(await enriquecerPacote(p)); }
  out.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  return out;
}
// Cria o pacote vendido (snapshot da definição). validadeInicio é o dia
// da primeira sessão (na compra pelo site) ou o dia que a Mirian
// escolher no cadastro manual; validade de 40 dias contando esse dia.
async function criarPacoteVendido(def, dados) {
  const inicio = DATA_RE.test(String(dados.validadeInicio || '')) ? String(dados.validadeInicio) : cuiabaTodayStr();
  const pacote = {
    id: uid(), pacoteDefId: def.id, nome: def.nome, categoria: def.categoria || '', conteudo: def.conteudo,
    composicao: (def.composicao || []).map((linha) => ({ ...linha, servicoIds: [...linha.servicoIds] })),
    linhasResumo: [...(def.linhasResumo || [])],
    preco: def.preco, precoDe: def.precoDe, economia: def.economia,
    sessoes: def.sessoes.map((s) => ({ ...s })),
    clienteNome: dados.nome, whatsapp: normPhone(dados.whatsapp), nascimento: dados.nascimento,
    identidade: identidadeCliente(dados.nome, dados.nascimento, dados.whatsapp),
    pagamento: dados.pagamento || '', pago: !!dados.pago, pagoEm: dados.pago ? new Date().toISOString() : '',
    cancelado: false, validadeInicio: inicio, validadeFim: DATA_RE.test(String(dados.validadeFim || '')) && String(dados.validadeFim) > somarDias(inicio, (def.validadeDias || 40) - 1) ? String(dados.validadeFim) : somarDias(inicio, (def.validadeDias || 40) - 1),
    validadeDias: def.validadeDias || 40, compraBookingId: dados.compraBookingId || '',
    origem: dados.origem || 'site', criadoEm: new Date().toISOString(),
  };
  await savePackage(pacote);
  return enriquecerPacote(pacote);
}
// Consome um crédito de forma atômica (INCR): duas reservas ao mesmo
// tempo pelo último crédito — só uma passa, a outra devolve e recusa.
async function consumirCreditoPacote(pacote, servicoId) {
  const sessao = (pacote.sessoes || []).find((s) => s.servicoId === servicoId);
  if (!sessao) return { ok: false, error: 'Este pacote não cobre esse procedimento.' };
  const usos = Number(await kv.incr(chaveUsosPacote(pacote.id, servicoId))) || 0;
  if (usos > sessao.quantidade) {
    await kv.decr(chaveUsosPacote(pacote.id, servicoId));
    return { ok: false, error: 'Os créditos deste pacote para esse procedimento acabaram.' };
  }
  return { ok: true, restantes: sessao.quantidade - usos };
}
// Cancelar/apagar a reserva devolve o crédito (sem devolver duas vezes).
async function devolverCreditoPacote(booking) {
  if (!booking || !booking.pacoteId || !booking.pacoteCreditoConsumido || booking.pacoteCreditoDevolvido) return;
  booking.pacoteCreditoDevolvido = true;
  // Visita mão+pé consumiu dois créditos: devolve os dois.
  const ids = Array.isArray(booking.servicoIds) && booking.servicoIds.length ? booking.servicoIds : [booking.servicoId];
  for (const servicoId of ids) {
    const restantes = Number(await kv.decr(chaveUsosPacote(booking.pacoteId, servicoId)));
    if (restantes < 0) await kv.incr(chaveUsosPacote(booking.pacoteId, servicoId));
  }
}
// Pacote utilizável para este procedimento/dia/identidade, ou o motivo.
// Identidade precisa bater inteira (nome + nascimento + WhatsApp):
// pacote é pessoal e intransferível.
function avaliarPacote(pacote, servicoId, data) {
  if (!pacote || pacote.cancelado) return { ok: false, error: 'Pacote não encontrado ou cancelado.' };
  if (!pacote.pago) return { ok: false, error: 'Este pacote ainda está aguardando a confirmação do pagamento.' };
  if (data && pacote.validadeInicio && data < pacote.validadeInicio)
    return { ok: false, error: 'Este pacote vale a partir de ' + fmtDataBRcupom(pacote.validadeInicio) + '.' };
  if (data && pacote.validadeFim && data > pacote.validadeFim)
    return { ok: false, error: 'Este pacote venceu em ' + fmtDataBRcupom(pacote.validadeFim) + ' e não vale para o dia escolhido.' };
  const sessao = (pacote.sessoes || []).find((s) => s.servicoId === servicoId);
  if (!sessao) return { ok: false, error: 'Este pacote não cobre esse procedimento.' };
  if (!(sessao.restantes > 0)) return { ok: false, error: 'Os créditos deste pacote para esse procedimento acabaram.' };
  return { ok: true, sessao };
}
async function procurarPacoteParaCredito(nome, nascimento, whatsapp, servicoId, data, pacoteId) {
  const identidade = identidadeCliente(nome, nascimento, whatsapp);
  if (pacoteId) {
    const pacote = await getPackage(String(pacoteId));
    if (!pacote || pacote.identidade !== identidade)
      return { ok: false, error: 'Pacote não encontrado para esses dados. Confira nome completo, WhatsApp e data de nascimento — o pacote é pessoal.' };
    const v = avaliarPacote(pacote, servicoId, data);
    return v.ok ? { ok: true, pacote } : { ok: false, error: v.error, pacote };
  }
  const candidatos = (await listPackages())
    .filter((p) => p.identidade === identidade)
    .sort((a, b) => String(a.validadeFim).localeCompare(String(b.validadeFim)));
  for (const pacote of candidatos) {
    if (avaliarPacote(pacote, servicoId, data).ok) return { ok: true, pacote };
  }
  return { ok: false, error: 'Nenhum pacote ativo com crédito para esse procedimento foi encontrado para esses dados.' };
}
// Pagamento da compra confirmado (webhook, tela da cliente ou a Mirian
// marcando pago): o pacote acompanha a reserva da primeira sessão.
async function sincronizarPagamentoPacote(booking) {
  if (!booking || !booking.pacoteId || booking.pacoteTipo !== 'compra') return;
  const pacote = await getPackageBruto(booking.pacoteId);
  if (!pacote || pacote.cancelado) return;
  pacote.pago = !!booking.pago;
  pacote.pagamento = booking.pagamento;
  if (booking.pago && !pacote.pagoEm) pacote.pagoEm = new Date().toISOString();
  if (!booking.pago) pacote.pagoEm = '';
  await savePackage(pacote);
  // Sessões de crédito já agendadas na compra acompanham o pagamento.
  for (const outra of await listBookings()) {
    if (outra.pacoteId === pacote.id && outra.pacoteTipo === 'credito' && !outra.cancelado && outra.pago !== !!booking.pago) {
      outra.pago = !!booking.pago;
      await saveBooking(outra);
    }
  }
}

// ---- Config / serviços (com seed na primeira chamada) ----
async function getConfig() {
  const cfg = await kv.hgetall('config');
  if (!cfg || !Object.keys(cfg).length) {
    await kv.hset('config', DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG, schedule: normalizarSchedule(DEFAULT_CONFIG.schedule), scheduleExceptions: {}, coupons: [], packages: normalizarDefinicoesPacotes('[]') };
  }
  const merged = { ...DEFAULT_CONFIG, ...cfg };
  // Dias e horários: devolve sempre objetos válidos (config antiga sem
  // esses campos = semana padrão de sempre, sem perder nada salvo).
  merged.schedule = normalizarSchedule(merged.schedule);
  merged.scheduleExceptions = normalizarExcecoes(merged.scheduleExceptions);
  merged.coupons = normalizarCupons(merged.coupons);
  merged.packages = normalizarDefinicoesPacotes(merged.packages);
  // Migração única (2026-12-08): a data guardada ainda era o padrão antigo
  // 25/01/2027, que a Mirian nunca confirmou — ela já atende em dezembro.
  // Se a data guardada for exatamente essa, usa a nova data padrão.
  if (String(cfg.startDate) === '2027-01-25') { merged.startDate = DEFAULT_CONFIG.startDate; await kv.hset('config', { startDate: merged.startDate }); }
  return merged;
}
async function setConfig(key, value) { await kv.hset('config', { [key]: value }); }
async function listServices() {
  let list = await kv.get('services');
  if (!list) { await kv.set('services', SERVICES_SEED); return SERVICES_SEED; }
  // Migração (2026-12-17): Esmaltação em Gel — Pé entra na lista já
  // salva, pelo mesmo preço da esmaltação em gel da mão, sem mexer em
  // nenhum preço/edição da Mirian. Se já existir um procedimento com
  // esse nome (mesmo desativado), não duplica nem reativa.
  const chaveNome = (nome) => normName(nome).replace(/[^a-z0-9]/g, '');
  const jaTemPe = list.some((sv) => sv.id === 'esmalte-gel-pe' || chaveNome(sv.nome) === chaveNome('Esmaltação em Gel — Pé'));
  if (!jaTemPe) {
    const mao = list.find((sv) => sv.id === 'esmalte-gel');
    const pe = { id: 'esmalte-gel-pe', nome: 'Esmaltação em Gel — Pé', preco: mao ? money(mao.preco) : 60, ehManutencao: false, ativo: true };
    const i = list.findIndex((sv) => sv.id === 'esmalte-gel');
    if (i >= 0) list.splice(i + 1, 0, pe); else list.push(pe);
    await kv.set('services', list);
  }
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
  // Horário de parede (America/Cuiaba) como texto, sem 'Z': o Google interpreta
  // o dateTime no timeZone informado. NÃO usar toISOString() aqui — ele converte
  // para UTC e o evento saía 4h mais cedo (18:30 virava 14:30 em Cuiabá).
  // Montado só com texto/números, sem depender do fuso do servidor da Vercel.
  const sh = Number(p[0]), sm = Number(p[1] || 0);
  const endTotal = sh * 60 + sm + (Number(booking.duracaoMin) > 0 ? Number(booking.duracaoMin) : SLOT_HOURS * 60); // minutos desde 00:00
  const endDayOffset = Math.floor(endTotal / 1440);
  const eh = Math.floor((endTotal % 1440) / 60), em = endTotal % 60;
  const endDate = parseDate(booking.data); endDate.setDate(endDate.getDate() + endDayOffset);
  const fmt = (d, h, m) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
  const startStr = fmt(parseDate(booking.data), sh, sm);
  const endStr = fmt(endDate, eh, em);
  const pag = booking.pacoteTipo === 'credito' ? 'Pacote mensal (crédito já pago, nada a pagar)'
    : booking.pagamento === 'pix_sinal' ? `Sinal 50% Pix (R$ ${booking.valorAgora.toFixed(2).replace('.', ',')} + R$ ${(booking.preco - booking.valorAgora).toFixed(2).replace('.', ',')} no dia)`
    : booking.pagamento === 'pix_integral' ? `Pix integral (R$ ${booking.valorAgora.toFixed(2).replace('.', ',')})`
    : booking.pagamento === 'cartao_integral' ? `Cartão de crédito (R$ ${booking.valorAgora.toFixed(2).replace('.', ',')})` : 'Pagar no dia';
  const pacoteTxt = booking.pacoteNome ? `\nPacote mensal: ${booking.pacoteNome}${booking.pacoteTipo === 'compra' ? ' (compra do pacote, primeira sessão)' : ' (sessão de crédito)'}` : '';
  const cupomTxt = booking.cupomCodigo ? `\nCupom: ${booking.cupomCodigo} (-${booking.cupomPercentual}%, desconto de R$ ${Number(booking.descontoCupom || 0).toFixed(2).replace('.', ',')} sobre R$ ${Number(booking.valorOriginal || booking.preco).toFixed(2).replace('.', ',')})` : '';
  const ev = await cal.events.insert({
    calendarId: cfg.calendarId || process.env.CALENDAR_ID || 'primary',
    requestBody: {
      summary: `${booking.servico} — ${booking.nome}`,
      description: `Cliente: ${booking.nome}\nWhatsApp: ${booking.whatsapp}\nProcedimento: ${booking.servico}\nValor: R$ ${booking.preco.toFixed(2).replace('.', ',')}${pacoteTxt}${cupomTxt}\nPagamento: ${pag}\nReserva: ${booking.id}`,
      location: cfg.address, start: { dateTime: startStr, timeZone: 'America/Cuiaba' }, end: { dateTime: endStr, timeZone: 'America/Cuiaba' },
    },
  });
  return ev.data.id || '';
}

// ---- Notificações push (Web Push / VAPID) — só para a Mirian ----
// As chaves vivem nas variáveis de ambiente da Vercel (VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY, VAPID_SUBJECT). A privada nunca entra no código.
// A inscrição do celular dela fica no KV ('push:subs'). A notificação
// leva só nome, procedimento, dia, horário e pagamento — nunca telefone
// nem data de nascimento da cliente (LGPD).
function vapidConfigured() { return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY); }
async function listPushSubs() {
  const raw = (await kv.smembers('push:subs')) || [];
  return raw.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter((s) => s && s.endpoint);
}
async function savePushSub(sub) { await kv.sadd('push:subs', JSON.stringify(sub)); }
async function removePushSub(sub) {
  const list = await listPushSubs();
  const all = (await kv.smembers('push:subs')) || [];
  if (sub && sub.endpoint) {
    const i = list.findIndex((s) => s.endpoint === sub.endpoint);
    if (i !== -1) await kv.srem('push:subs', all[i]);
    return;
  }
  for (const s of all) await kv.srem('push:subs', s); // sem inscrição: remove todas
}
async function sendPushToAll(payload) {
  if (!vapidConfigured()) return { configured: false, sent: 0, removed: 0 };
  const subs = await listPushSubs();
  if (!subs.length) return { configured: true, sent: 0, removed: 0 };
  const webpush = require('web-push');
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:studiomrnails7@gmail.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  let sent = 0, removed = 0;
  for (const sub of subs) {
    try { await webpush.sendNotification(sub, JSON.stringify(payload)); sent++; }
    catch (e) {
      // 404/410 = a inscrição expirou ou foi apagada no celular: remove
      // para não tentar de novo a cada agendamento.
      if (e && (e.statusCode === 404 || e.statusCode === 410)) { await removePushSub(sub); removed++; }
    }
  }
  return { configured: true, sent, removed };
}
const PAGAMENTO_LABEL = { pix_sinal: 'Pix — sinal de 50%', pix_integral: 'Pix integral', cartao_integral: 'Cartão de crédito', pagar_no_dia: 'Pagar no dia', pacote_credito: 'Pacote mensal (crédito)' };
async function notifyBooking(booking) {
  const data = String(booking.data || '').split('-').reverse().join('/');
  return sendPushToAll({
    title: 'Novo agendamento — Mirian Ramos',
    body: `${booking.nome} — ${booking.servico} — ${data} às ${booking.hora} — ${booking.pacoteTipo === 'compra' ? 'Compra de pacote mensal — ' : ''}${PAGAMENTO_LABEL[booking.pagamento] || 'Pagamento a combinar'}${booking.cupomCodigo ? ' — Cupom ' + booking.cupomCodigo + ' (-' + booking.cupomPercentual + '%)' : ''}`,
    data: { url: '/admin' },
  });
}

// ---- Dashboard (tela inicial da área da Mirian) ----
// Faturamento = o que já foi RECEBIDO de verdade, pelo estado do
// pagamento guardado na reserva (não é o valor cheio agendado — esse é o
// "bruto" da aba Finanças):
//   sinal pago        -> conta o valor do sinal (valorAgora)
//   integral pago     -> conta o valor com desconto (valorAgora)
//   cartão pago       -> conta o preço cheio (valorAgora = preco, sem desconto)
//   pagar no dia pago -> conta o preço cheio (preco)
//   não pago/cancelado -> conta 0
// O valor entra no dia/mês do ATENDIMENTO (b.data), igual à aba Finanças.
function valorRecebido(b) {
  if (!b || b.cancelado || !b.pago) return 0;
  // Sessão de crédito do pacote: já foi paga na compra, conta 0 aqui
  // para a receita do pacote não entrar duas vezes.
  if (b.pacoteTipo === 'credito') return 0;
  return money(b.pagamento === 'pagar_no_dia' ? b.preco : b.valorAgora);
}
function statusPagamento(b) {
  if (b.pacoteTipo === 'credito') return 'Pacote mensal';
  if (b.pago) return b.pagamento === 'pix_sinal' ? 'Sinal pago' : 'Pago';
  return b.pagamento === 'pagar_no_dia' ? 'Pagar no dia' : 'Pendente';
}
async function dashboardData(agora) {
  const hoje = cuiabaTodayStr(agora);
  const mesAtual = monthKey(hoje);
  const bookings = (await listBookings()).filter((b) => !b.cancelado);
  const clientes = new Set(bookings.map((b) => normName(b.nome) + '|' + b.nascimento + '|' + normPhone(b.whatsapp)));
  for (const pacote of await listPackages()) if (!pacote.cancelado) clientes.add(pacote.identidade);
  const doDia = bookings.filter((b) => b.data === hoje).sort((a, b) => a.hora.localeCompare(b.hora));
  // Últimos 6 meses (incluindo o atual), do mais antigo para o mais novo.
  const meses = [];
  const [ano, mes] = hoje.split('-').map(Number);
  const nomesMes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(ano, mes - 1 - i, 1);
    const chave = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    meses.push({ mes: chave, rotulo: nomesMes[d.getMonth()], valor: 0 });
  }
  let faturamentoHoje = 0, faturamentoMes = 0;
  for (const b of bookings) {
    const recebido = valorRecebido(b);
    if (!recebido) continue;
    if (b.data === hoje) faturamentoHoje += recebido;
    if (monthKey(b.data) === mesAtual) faturamentoMes += recebido;
    const slot = meses.find((m) => m.mes === monthKey(b.data));
    if (slot) slot.valor = money(slot.valor + recebido);
  }
  return {
    ok: true,
    hoje,
    dataExtenso: cuiabaDataExtenso(agora),
    totalClientes: clientes.size,
    agendamentosHoje: doDia.length,
    faturamentoHoje: money(faturamentoHoje),
    faturamentoMes: money(faturamentoMes),
    ultimos6Meses: meses,
    agendaHoje: doDia.map((b) => ({ id: b.id, hora: b.hora, nome: b.nome, servico: b.servico, pagamento: b.pagamento, statusPagamento: statusPagamento(b), pago: !!b.pago, cupomCodigo: b.cupomCodigo || '', cupomPercentual: b.cupomPercentual || 0, pacoteNome: b.pacoteNome || '', pacoteTipo: b.pacoteTipo || '' })),
  };
}

// ---- Pagamento automático: InfinitePay Checkout Integrado ----
// Documentação oficial: https://www.infinitepay.io/checkout-documentacao
// - Criar link: POST https://api.checkout.infinitepay.io/links
//   { handle, items: [{description, price (centavos), quantity}],
//     order_nsu, redirect_url, webhook_url, customer, options }
//   A chave de API vai no header X-Api-Key (só no servidor) e libera as
//   options (single_payment = o link aceita um pagamento só).
// - Confirmar: POST https://api.checkout.infinitepay.io/payment_check
//   { handle, order_nsu, transaction_nsu, slug }
//   -> { success, paid, amount, paid_amount, installments, capture_method }
// - O webhook NÃO tem assinatura: o aviso sozinho não prova nada. Só
//   marcamos pago depois que o payment_check responder paid: true.
// SEGURANÇA DO CARTÃO: número, CVV e validade do cartão NUNCA passam
// pelo site da Mirian — a cliente digita os dados do cartão só na página
// hospedada da InfinitePay. Aqui só chegam os metadados da confirmação
// (pago, valor, parcelas, forma de captura). Não criar campo de cartão
// em nenhuma tela (cliente ou admin).
const INFINITE_API = 'https://api.checkout.infinitepay.io';
function infiniteTagLimpa(cfg) { return String((cfg && cfg.infiniteTag) || '').trim().replace(/^\$/, '').replace(/\s+/g, ''); }
function infiniteConfigurado(cfg) { return !!(infiniteTagLimpa(cfg) && String((cfg && cfg.infiniteApiKey) || '').trim()); }
async function infinitePost(cfg, caminho, payload, usarChave) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    // A chave só vai quando a chamada precisa dela (options do link e
    // payment_check). Nas tentativas de reserva sem chave, o header nem
    // é enviado — assim uma chave errada não derruba a criação do link.
    if (usarChave !== false) headers['X-Api-Key'] = String(cfg.infiniteApiKey || '').trim();
    const r = await fetch(INFINITE_API + caminho, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    // Lê como texto primeiro: se a resposta não for JSON (ex.: a URL do
    // link em texto puro), não perdemos a informação.
    const texto = await r.text().catch(() => '');
    let data = null;
    try { data = JSON.parse(texto); } catch (e) { data = null; }
    return { status: r.status, data, texto };
  } finally { clearTimeout(timer); }
}
// Extrai a URL do link de pagamento da resposta, seja qual for o formato:
// {url}, {link}, {checkout_url}, {link_url}, aninhado em {data:{...}},
// texto puro com a URL, ou qualquer campo com uma URL https da InfinitePay.
function extrairUrlLink(data, texto) {
  const ehUrl = (s) => typeof s === 'string' && /^https:\/\/\S+$/.test(s.trim());
  if (ehUrl(texto)) return texto.trim();
  if (ehUrl(data)) return data.trim();
  if (!data || typeof data !== 'object') return '';
  for (const campo of ['url', 'link', 'checkout_url', 'link_url', 'payment_url', 'paymentUrl', 'checkoutUrl']) {
    if (ehUrl(data[campo])) return data[campo].trim();
  }
  if (data.data && typeof data.data === 'object') {
    const aninhada = extrairUrlLink(data.data, '');
    if (aninhada) return aninhada;
  }
  for (const valor of Object.values(data)) {
    if (ehUrl(valor) && /infinitepay/i.test(valor)) return valor.trim();
  }
  return '';
}
// Mensagem de erro da InfinitePay em texto curto e seguro para guardar e
// mostrar na área da Mirian: status HTTP + código/mensagem da resposta.
// NUNCA inclui a chave de API nem o payload enviado.
function mensagemErroInfinite(status, data, texto) {
  let detalhe = '';
  if (data && typeof data === 'object') {
    const bruto = data.error || data.message || data.code || data.detail || '';
    detalhe = typeof bruto === 'string' ? bruto : JSON.stringify(bruto);
    if (data.code && data.message && data.code !== data.message) detalhe = data.code + ': ' + data.message;
  } else if (texto) detalhe = texto;
  detalhe = String(detalhe || '').replace(/inchk_[A-Za-z0-9_-]+/g, 'inchk_••••').replace(/\s+/g, ' ').trim().slice(0, 300);
  return 'HTTP ' + status + (detalhe ? ' — ' + detalhe : ' — sem mensagem da InfinitePay');
}
async function registrarErroInfinite(mensagem) {
  try {
    await kv.hset('config', { infiniteUltimoErro: String(mensagem || '').slice(0, 400), infiniteUltimoErroEm: new Date().toISOString() });
  } catch (e) {}
}
async function limparErroInfinite() {
  try { await kv.hset('config', { infiniteUltimoErro: '', infiniteUltimoErroEm: '' }); } catch (e) {}
}
// Cria um link de pagamento na InfinitePay com tentativas em cascata.
// Motivo (falha real em 2026-12-13): com tag+chave salvas, a criação do
// link falhou e a cliente caiu no fluxo antigo da chave Pix, sem nenhum
// registro do porquê. Causas prováveis segundo a documentação oficial:
// 403 quando chave e handle são de contas diferentes; erro
// external_checkout_not_enabled quando o checkout não está habilitado na
// conta da handle (ou a handle está errada); recusa de campo opcional
// (customer.phone_number, options). Por isso, se a tentativa completa
// falhar, tentamos de novo simplificando:
//   1. completa: handle + chave + customer + options;
//   2. só a chave (handle é opcional com chave) e sem customer;
//   3. só a handle, sem chave, sem customer e sem options.
// Se qualquer uma criar o link, a cliente paga na InfinitePay do mesmo
// jeito (webhook/payment_check confirmam). Se todas falharem, o erro da
// PRIMEIRA tentativa (a mais completa) fica guardado para diagnóstico.
async function criarLinkInfinitePayGenerico(cfg, { descricao, valorCentavos, orderNsu, origin, customer }) {
  const base = {
    items: [{ description: descricao, price: valorCentavos, quantity: 1 }],
    order_nsu: orderNsu,
    redirect_url: origin + '/?pagamento=retorno&reserva=' + encodeURIComponent(orderNsu),
    webhook_url: origin + '/api/infinitepay-webhook',
  };
  const handle = infiniteTagLimpa(cfg);
  const tentativas = [
    { payload: { handle, ...base, ...(customer ? { customer } : {}), options: { single_payment: true, require_delivery_address: false } }, usarChave: true },
    { payload: { ...base, options: { single_payment: true, require_delivery_address: false } }, usarChave: true },
    { payload: { handle, ...base }, usarChave: false },
  ];
  let primeiroErro = '';
  for (const tentativa of tentativas) {
    try {
      const { status, data, texto } = await infinitePost(cfg, '/links', tentativa.payload, tentativa.usarChave);
      const url = status >= 200 && status < 300 ? extrairUrlLink(data, texto) : '';
      if (url) { await limparErroInfinite(); return { url, erro: '' }; }
      const erro = status >= 200 && status < 300
        ? 'HTTP ' + status + ' — a InfinitePay respondeu sem a URL do link'
        : mensagemErroInfinite(status, data, texto);
      if (!primeiroErro) primeiroErro = erro;
    } catch (e) {
      const erro = 'Sem resposta da InfinitePay (' + (e && e.name === 'AbortError' ? 'tempo esgotado' : 'falha de rede') + ')';
      if (!primeiroErro) primeiroErro = erro;
    }
  }
  await registrarErroInfinite(primeiroErro);
  return { url: '', erro: primeiroErro };
}
// Cria o link de pagamento da reserva. O valor enviado é EXATAMENTE o que
// a cliente deve pagar agora (sinal = 50% do preço cheio, sem desconto;
// integral = valor final já calculado: com cupom, o valor do cupom;
// sem cupom, preço com 5% de desconto) — nenhum desconto extra é
// aplicado na InfinitePay. Devolve a URL, ou '' se algo falhar (aí o
// fluxo volta para a chave Pix + comprovante no WhatsApp, como antes).
async function criarLinkInfinitePay(cfg, booking, origin) {
  const descricao = (booking.pacoteTipo === 'compra' ? booking.pacoteNome : booking.servico) + (booking.pagamento === 'pix_sinal' ? ' — sinal de 50%' : booking.pagamento === 'cartao_integral' ? ' — cartão de crédito' : ' — pagamento integral');
  const { url } = await criarLinkInfinitePayGenerico(cfg, {
    descricao,
    valorCentavos: Math.round(money(booking.valorAgora) * 100),
    orderNsu: booking.id,
    origin,
    customer: { name: booking.nome, phone_number: '55' + normPhone(booking.whatsapp) },
  });
  return url;
}
// Teste de conexão da área da Mirian: cria um link real de R$ 1,00 (valor
// mínimo da InfinitePay) sem criar agendamento nenhum. Serve para ela ver
// na hora se tag/chave estão certas; o link pode simplesmente não ser pago.
async function testarConexaoInfinitePay(cfg, origin) {
  return criarLinkInfinitePayGenerico(cfg, {
    descricao: 'Teste de conexão',
    valorCentavos: 100,
    orderNsu: 'teste-conexao-' + uid(),
    origin,
    customer: null,
  });
}
// Pergunta à InfinitePay se o pagamento foi aprovado de verdade.
// paid_amount pode ser maior que amount (parcelado com taxa repassada),
// por isso NÃO exigimos os dois iguais; conferimos o amount (valor
// original da cobrança, em centavos) contra o valor esperado da reserva.
async function verificarPagamentoInfinitePay(cfg, booking, transactionNsu, slug) {
  const { status, data } = await infinitePost(cfg, '/payment_check', {
    handle: infiniteTagLimpa(cfg),
    order_nsu: booking.id,
    transaction_nsu: String(transactionNsu || ''),
    slug: String(slug || ''),
  });
  if (status < 200 || status >= 300 || !data) return { confirmado: false, erro: true };
  const esperadoCentavos = Math.round(money(booking.valorAgora) * 100);
  const amountOk = data.amount === undefined || data.amount === null || Number(data.amount) === esperadoCentavos;
  return { confirmado: !!(data.success && data.paid && amountOk), erro: false, dados: data };
}
// Marca a reserva como paga (idempotente: webhook repetido não muda nada
// nem avisa a Mirian duas vezes). Devolve true só na primeira confirmação.
async function marcarPagoGenerico(booking, via, info) {
  if (booking.pago) return false;
  booking.pago = true;
  booking.pagoVia = via;
  booking.pagoEm = new Date().toISOString();
  if (info) {
    if (info.capture_method) booking.captureMethod = info.capture_method;
    if (info.transaction_nsu) booking.transactionNsu = String(info.transaction_nsu);
    if (info.invoice_slug || info.slug) booking.invoiceSlug = String(info.invoice_slug || info.slug);
    if (info.mpPaymentId) booking.mpPaymentId = String(info.mpPaymentId);
  }
  await saveBooking(booking);
  try { await sincronizarPagamentoPacote(booking); } catch (e) {}
  try {
    const data = String(booking.data || '').split('-').reverse().join('/');
    await Promise.race([sendPushToAll({
      title: 'Pagamento confirmado — Mirian Ramos',
      body: `${booking.nome} — ${booking.servico} — ${data} às ${booking.hora} — ${booking.pagamento === 'pix_sinal' ? 'sinal pago' : 'pago'}`,
      data: { url: '/admin' },
    }), new Promise((r) => setTimeout(r, 2500))]);
  } catch (e) {}
  return true;
}
async function marcarPagoInfinitePay(booking, info) {
  return marcarPagoGenerico(booking, 'infinitepay', info);
}
// ---- Pix dentro do site: Mercado Pago (QR Code dinâmico) ----
// Decisão da Mirian (2026-12-13): Pix igual aos outros sites — QR Code
// dinâmico + copia e cola DENTRO do site dela, timer contando e
// confirmação automática em tempo real, sem redirecionar para checkout
// e sem a cliente preencher nome/telefone/e-mail de novo. O cartão de
// crédito continua na página hospedada da InfinitePay (acima).
// Documentação oficial: https://www.mercadopago.com.br/developers/pt/docs/checkout-api/integration-configuration/integrate-with-pix
// - Criar cobrança: POST https://api.mercadopago.com/v1/payments
//   { transaction_amount, description, payment_method_id: 'pix',
//     external_reference, notification_url, date_of_expiration,
//     payer: { email, first_name, last_name } }
//   Headers: Authorization: Bearer <access token> (só no servidor) e
//   X-Idempotency-Key (evita cobrança duplicada em reenvio).
//   Resposta pendente com point_of_interaction.transaction_data:
//   qr_code (copia e cola), qr_code_base64 (imagem), ticket_url.
// - Confirmar: GET https://api.mercadopago.com/v1/payments/{id}
//   status 'approved'. O webhook (notification_url) é só um aviso:
//   nunca marcamos pago só pelo aviso — sempre conferimos o pagamento
//   direto na API, com external_reference e valor batendo.
// A cliente NÃO informa e-mail nem CPF: o pagador usa o e-mail do
// studio (Configurações) ou um endereço neutro do domínio do site, e
// o nome que ela já preencheu no agendamento.
const MP_API = 'https://api.mercadopago.com';
const MP_EXPIRACAO_MIN = 30; // validade do QR Code mostrada no timer
function mpConfigurado(cfg) { return !!String((cfg && cfg.mpAccessToken) || '').trim(); }
async function mpFetch(cfg, caminho, opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const headers = { Authorization: 'Bearer ' + String(cfg.mpAccessToken || '').trim(), 'Content-Type': 'application/json', ...((opts && opts.headers) || {}) };
    const r = await fetch(MP_API + caminho, { method: (opts && opts.method) || 'GET', headers, body: opts && opts.body ? JSON.stringify(opts.body) : undefined, signal: ctrl.signal });
    const texto = await r.text().catch(() => '');
    let data = null;
    try { data = JSON.parse(texto); } catch (e) { data = null; }
    return { status: r.status, data, texto };
  } finally { clearTimeout(timer); }
}
// Mensagem de erro do Mercado Pago em texto curto e seguro para guardar
// e mostrar na área da Mirian. NUNCA inclui o access token.
function mensagemErroMP(status, data, texto) {
  let detalhe = '';
  if (data && typeof data === 'object') {
    detalhe = data.message || data.error || '';
    if (Array.isArray(data.cause) && data.cause.length) {
      const causas = data.cause.map((c) => (c && (c.description || c.code)) || '').filter(Boolean).join('; ');
      if (causas) detalhe = (detalhe ? detalhe + ' — ' : '') + causas;
    }
  } else if (texto) detalhe = texto;
  detalhe = String(detalhe || '').replace(/(APP_USR|TEST)-[A-Za-z0-9_-]+/g, '$1-••••').replace(/\s+/g, ' ').trim().slice(0, 300);
  return 'HTTP ' + status + (detalhe ? ' — ' + detalhe : ' — sem mensagem do Mercado Pago');
}
async function registrarErroMP(mensagem) {
  try { await kv.hset('config', { mpUltimoErro: String(mensagem || '').slice(0, 400), mpUltimoErroEm: new Date().toISOString() }); } catch (e) {}
}
async function limparErroMP() {
  try { await kv.hset('config', { mpUltimoErro: '', mpUltimoErroEm: '' }); } catch (e) {}
}
function emailPagadorMP(cfg, origin) {
  const email = String((cfg && cfg.mpPayerEmail) || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
  let host = 'agendamento-mirian-ramos.vercel.app';
  try { host = new URL(origin).host || host; } catch (e) {}
  return 'agendamento@' + host;
}
// Cria a cobrança Pix da reserva e devolve os dados do QR Code, ou null
// se algo falhar (aí o fluxo cai para o link da InfinitePay, se houver,
// ou para a chave Pix + comprovante — a reserva nunca se perde).
// Valor EXATO que a cliente deve pagar agora: sinal = 50% do preço
// cheio, sem desconto; integral = valor final já calculado (com cupom,
// o valor do cupom; sem cupom, preço com 5% de desconto).
async function criarPixMercadoPago(cfg, booking, origin) {
  const partesNome = String(booking.nome || '').trim().split(/\s+/);
  const expiraEm = new Date(Date.now() + MP_EXPIRACAO_MIN * 60 * 1000);
  const payload = {
    transaction_amount: money(booking.valorAgora),
    description: (booking.pacoteTipo === 'compra' ? booking.pacoteNome : booking.servico) + (booking.pagamento === 'pix_sinal' ? ' — sinal de 50%' : ' — pagamento integral') + ' — Mirian Ramos Nail Design',
    payment_method_id: 'pix',
    external_reference: booking.id,
    notification_url: origin + '/api/mercadopago-webhook',
    date_of_expiration: expiraEm.toISOString(),
    payer: {
      email: emailPagadorMP(cfg, origin),
      first_name: partesNome[0] || 'Cliente',
      last_name: partesNome.slice(1).join(' ') || 'Mirian Ramos',
    },
  };
  try {
    const { status, data, texto } = await mpFetch(cfg, '/v1/payments', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': booking.id + '-' + uid() },
      body: payload,
    });
    const td = data && data.point_of_interaction && data.point_of_interaction.transaction_data;
    if (status >= 200 && status < 300 && data && data.id && td && td.qr_code) {
      await limparErroMP();
      return {
        paymentId: String(data.id),
        qrCode: td.qr_code,
        qrCodeBase64: td.qr_code_base64 || '',
        ticketUrl: td.ticket_url || '',
        expiraEm: data.date_of_expiration || expiraEm.toISOString(),
      };
    }
    await registrarErroMP(status >= 200 && status < 300
      ? 'HTTP ' + status + ' — o Mercado Pago respondeu sem o QR Code'
      : mensagemErroMP(status, data, texto));
    return null;
  } catch (e) {
    await registrarErroMP('Sem resposta do Mercado Pago (' + (e && e.name === 'AbortError' ? 'tempo esgotado' : 'falha de rede') + ')');
    return null;
  }
}
// Busca um pagamento no Mercado Pago (usado pelo webhook e pela tela da
// cliente). Devolve { status, data } ou null em falha de rede.
async function buscarPagamentoMP(cfg, paymentId) {
  try {
    const { status, data } = await mpFetch(cfg, '/v1/payments/' + encodeURIComponent(String(paymentId)));
    return { status, data };
  } catch (e) { return null; }
}
// Confere se um pagamento do Mercado Pago aprova ESTA reserva: status
// approved, external_reference igual ao id da reserva e valor igual ao
// esperado (em centavos). Qualquer divergência = não confirma.
function pagamentoMPConfirma(booking, data) {
  if (!data || typeof data !== 'object') return false;
  if (String(data.external_reference || '') !== booking.id) return false;
  const esperadoCentavos = Math.round(money(booking.valorAgora) * 100);
  if (Math.round(Number(data.transaction_amount || 0) * 100) !== esperadoCentavos) return false;
  return data.status === 'approved';
}
async function verificarPagamentoMercadoPago(cfg, booking) {
  if (!booking.mpPaymentId) return { confirmado: false, erro: true };
  const r = await buscarPagamentoMP(cfg, booking.mpPaymentId);
  if (!r || r.status < 200 || r.status >= 300 || !r.data) return { confirmado: false, erro: true };
  return { confirmado: pagamentoMPConfirma(booking, r.data), erro: false, dados: r.data, statusPagamento: r.data.status || '' };
}
async function marcarPagoMercadoPago(booking, paymentId) {
  return marcarPagoGenerico(booking, 'mercadopago', { capture_method: 'pix', mpPaymentId: paymentId || booking.mpPaymentId });
}
// Teste de conexão da área da Mirian: pergunta ao Mercado Pago quem é a
// dona do token (GET /users/me), sem criar cobrança nenhuma. Devolve o
// apelido e o e-mail mascarado da conta — nunca o token.
async function testarConexaoMercadoPago(cfg) {
  try {
    const { status, data, texto } = await mpFetch(cfg, '/users/me');
    if (status >= 200 && status < 300 && data && data.id) {
      await limparErroMP();
      const email = String(data.email || '');
      const emailMascarado = email.includes('@') ? email[0] + '•••@' + email.split('@')[1] : '';
      return { sucesso: true, apelido: String(data.nickname || ''), emailMascarado, erro: '' };
    }
    const erro = mensagemErroMP(status, data, texto);
    await registrarErroMP(erro);
    return { sucesso: false, apelido: '', emailMascarado: '', erro };
  } catch (e) {
    const erro = 'Sem resposta do Mercado Pago (' + (e && e.name === 'AbortError' ? 'tempo esgotado' : 'falha de rede') + ')';
    await registrarErroMP(erro);
    return { sucesso: false, apelido: '', emailMascarado: '', erro };
  }
}
function originFromReq(req) {
  const host = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '';
  const proto = (req.headers && req.headers['x-forwarded-proto']) || 'https';
  return host ? proto + '://' + host : 'https://agendamento-mirian-ramos.vercel.app';
}

module.exports = { kv, DEFAULT_CONFIG, DEFAULT_SCHEDULE, SERVICES_SEED, SLOTS, SLOT_HOURS, uid, money, todayStr, cuiabaTodayStr, cuiabaNowStr, normalizarHorarios, normalizarSchedule, normalizarExcecoes, validarSchedule, validarExcecao, horariosDoDia, textoHorarios, textoDiasFechados, normalizarCodigoCupom, normalizarCupons, validarCupomInput, percentualCupomPara, usosDoCupom, cuponsComUsos, salvarCupons, avaliarCupom, validarCupomParaReserva, consumirUsoCupom, devolverUsoCupom, calcularValores, PACOTES_PADRAO, REGRAS_PACOTE, normalizarDefinicoesPacotes, normalizarDefinicaoPacote, validarDefinicaoPacoteInput, linhasResumoPacote, expandirComposicaoPacote, salvarDefinicoesPacotes, identidadeCliente, somarDias, getPackage, getPackageBruto, savePackage, listPackages, criarPacoteVendido, consumirCreditoPacote, devolverCreditoPacote, avaliarPacote, procurarPacoteParaCredito, rotulosSessoesPacote, sessoesEsperadasPacote, validarSessoesPacote, duracaoVisita, slotsOcupadosVisita, liberarSlotsReserva, minutosDoHorario, horarioDeMinutos, DURACAO_VISITA_SIMPLES, DURACAO_VISITA_MAO_PE, sincronizarPagamentoPacote, cuiabaDataExtenso, monthKey, normName, normPhone, parseDate, send, readBody, getConfig, setConfig, listServices, getService, getBooking, listBookings, saveBooking, listBlockedDates, isBlockedDate, blockDate, unblockDate, adminHasPassword, adminCreatePassword, adminLogin, adminAutenticado, adminLogout, authFromReq, createCalendarEvent, vapidConfigured, listPushSubs, savePushSub, removePushSub, sendPushToAll, notifyBooking, PAGAMENTO_LABEL, valorRecebido, statusPagamento, dashboardData, infiniteTagLimpa, infiniteConfigurado, criarLinkInfinitePay, testarConexaoInfinitePay, verificarPagamentoInfinitePay, marcarPagoInfinitePay, mpConfigurado, criarPixMercadoPago, buscarPagamentoMP, pagamentoMPConfirma, verificarPagamentoMercadoPago, marcarPagoMercadoPago, testarConexaoMercadoPago, originFromReq };
