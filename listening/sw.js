// オフラインでも開けるようにするための Service Worker（リスニング用）。
// ファイルを変更したら CACHE の番号を上げると、次に開いたときに新しい版へ入れ替わる。
// 音声と学習記録は IndexedDB にあり、ここでは扱わない。

const CACHE = 'kiku-v4';
const NO_RELOAD = ['kiku-v1', 'kiku-v2', 'kiku-v3']; // 新しい版が来ても、自分では読み直さない画面の版

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/listening.css',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/calendar.js',
  './js/dictation.js',
  './js/exam.js',
  './js/marks.js',
  './js/pack.js',
  './js/player.js',
  './js/review.js',
  './js/script.js',
  './js/store.js',
  './js/sync.js',
  './js/views/common.js',
  './js/views/dictation.js',
  './js/views/exam.js',
  './js/views/home.js',
  './js/views/import.js',
  './js/views/items.js',
  './js/views/listen.js',
  './js/views/mark.js',
  './js/views/popup.js',
  './js/views/questions.js',
  './js/views/solve.js',
  './js/views/sync.js',
  './js/views/sources.js',
  './js/views/weak.js',
  // めくる単語帳と共通の部品
  '../css/style.css',
  '../js/icons.js',
  '../js/ui.js',
  '../js/util.js',
];

self.addEventListener('install', (event) => {
  // GitHub Pages のファイルはブラウザが10分間覚えている。それを写すと古い版のままになるので、必ず取り直す
  const fresh = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // 同じサイトにある「めくる単語帳」のキャッシュは消さない
      const old = (await caches.keys()).filter((k) => k.startsWith('kiku-') && k !== CACHE);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
      if (!old.some((k) => NO_RELOAD.includes(k))) return;
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url).catch(() => {});
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // キャッシュをすぐ返しつつ、裏で最新版に更新する
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
      const network = fetch(request.url, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(async () => cached || (request.mode === 'navigate' && (await cache.match('./index.html'))) || Response.error());
      return cached || network;
    }),
  );
});
