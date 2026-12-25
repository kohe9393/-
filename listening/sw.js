// オフラインでも開けるようにするための Service Worker（リスニング用）。
// ファイルを変更したら CACHE の番号を上げると、次回起動時に新しい版へ入れ替わる。
// 音声と学習記録は IndexedDB にあり、ここでは扱わない。

const CACHE = 'kiku-v3';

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
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // 同じサイトにある「めくる単語帳」のキャッシュは消さない
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kiku-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // キャッシュをすぐ返しつつ、裏で最新版に更新する
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
      const network = fetch(request)
        .then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(async () => cached || (request.mode === 'navigate' && (await cache.match('./index.html'))) || Response.error());
      return cached || network;
    }),
  );
});
