const CACHE_NAME = 'eng-app-pwa-v3';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './js/app.js',
  './js/dataLoader.js',
  './js/recognition.js',
  './js/speech.js',
  './js/srs.js',
  './js/storage.js',
  './js/utils.js',
  './js/views/dataManagerView.js',
  './js/views/flashcardView.js',
  './js/views/gamesView.js',
  './js/views/grammarView.js',
  './js/views/homeView.js',
  './js/views/levelHubView.js',
  './js/views/mistakeView.js',
  './js/views/quizView.js',
  './js/views/savedView.js',
  './js/views/searchView.js',
  './js/views/srsView.js',
  './js/views/wordDetailModal.js',
  './data/levels.json',
  './data/starter.json',
  './data/elementary.json',
  './data/junior.json',
  './data/senior.json',
  './data/college.json',
  './data/travel.json',
  './data/business.json',
  './data/academic.json',
  './data/mastery.json',
  './data/grammar.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => {
        // 首次安裝直接啟用；若已有舊版控制中則進入 waiting，由前台提示使用者一鍵更新
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // 僅攔截同源靜態資源；外部線上發音（Youdao / Google TTS）直接放行
  if (url.origin !== self.location.origin) return;

  // 網頁導覽（HTML）：網路優先，離線時自動回退快取
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 靜態資源與 JSON 題庫：Stale-While-Revalidate（秒開＋背景自動更新，斷網亦可離線使用）
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        return cached;
      }

      const fresh = await networkFetch;
      return fresh || Response.error();
    })
  );
});
