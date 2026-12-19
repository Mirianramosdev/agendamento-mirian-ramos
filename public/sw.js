// public/sw.js — service worker do app da Mirian.
// - Deixa o site instalável na tela inicial (PWA) e guarda o básico
//   (páginas, CSS, JS, logomarca) para abrir mesmo com internet fraca.
// - Recebe as notificações push de novo agendamento e mostra o pop-up
//   com som (o som é o padrão do celular), mesmo com o site fechado.
// - Ao tocar na notificação, abre a área da Mirian (/admin).
// - Páginas, CSS e JS são "rede primeiro": com internet, a cliente e a
//   Mirian sempre veem a versão mais nova do site (foi o cache antigo
//   que mostrou a chave Pix velha mesmo com o pagamento automático já
//   ligado). Sem internet, cai para a cópia guardada.
// - Imagens/ícones/logomarca são "cache primeiro" (quase nunca mudam).
// - Ao publicar uma mudança grande, troque o número do CACHE abaixo
//   para apagar as cópias antigas dos celulares.
const CACHE = 'mirian-ramos-v13'; // v13: editor completo de pacotes + cartão com linhas da composição, de vermelho e valor verde
const SHELL = ['/', '/admin', '/index.html', '/admin.html', '/style.css', '/client.js', '/admin.js', '/logo.png', '/manifest.json', '/icons/icon-192.png?v=2', '/icons/icon-512.png?v=2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // API nunca vai para o cache: agendamento, horários e dados da admin
  // têm que ser sempre os dados frescos do servidor.
  if (url.pathname.startsWith('/api/')) return;
  // Páginas, CSS e JS: rede primeiro, para nunca mostrar tela velha
  // (ex.: chave Pix antiga depois de ligar o pagamento automático).
  // A cópia guardada só entra se a rede falhar.
  const fresco = e.request.mode === 'navigate'
    || /\.(?:html|css|js|json)$/.test(url.pathname)
    || url.pathname === '/' || url.pathname === '/admin';
  if (fresco) {
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  // Imagens, ícones e logomarca: cache primeiro, atualiza por trás.
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const net = fetch(e.request).then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) { data = { body: e.data ? e.data.text() : '' }; }
  const title = data.title || 'Novo agendamento — Mirian Ramos';
  const options = {
    body: data.body || 'Uma cliente acabou de agendar um horário.',
    icon: '/icons/icon-192.png?v=2',
    badge: '/icons/icon-192.png?v=2',
    vibrate: [200, 100, 200],
    tag: 'novo-agendamento',
    renotify: true,
    data: { url: (data.data && data.data.url) || '/admin' },
  };
  e.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/admin';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const c of clients) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
      return self.clients.openWindow(url);
    })
  );
});
