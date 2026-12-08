/* 경찰시험 통합 학습관리표 · Service Worker */
const CACHE_PREFIX = "police-study-";
const CACHE_NAME = "police-study-v11";

const APP_URL = new URL("./", self.registration.scope).href;
const INDEX_URL = new URL("./index.html", self.registration.scope).href;

/* 현재 index.html이 참조하는 앱 리소스.
   선택 리소스가 아직 저장소에 없더라도 서비스 워커 설치가 실패하지 않도록 개별 캐시합니다. */
const OPTIONAL_FILES = [
  "./police-app-v7.webmanifest",
  "./police-icon-v7-180.png",
  "./police-icon-v7-192.png"
];

async function cacheOptionalFiles(cache) {
  await Promise.all(
    OPTIONAL_FILES.map(async (path) => {
      const url = new URL(path, self.registration.scope).href;
      try {
        const response = await fetch(url, { cache: "reload" });
        if (response.ok) {
          await cache.put(url, response.clone());
        }
      } catch (_) {
        // 선택 리소스 누락/네트워크 오류는 앱 설치를 중단하지 않습니다.
      }
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // 앱 본체는 필수 캐시입니다. 이 요청이 실패하면 새 서비스 워커 설치도 실패시킵니다.
    const response = await fetch(INDEX_URL, { cache: "reload" });
    if (!response.ok) {
      throw new Error("index.html을 캐시에 저장하지 못했습니다.");
    }

    await cache.put(INDEX_URL, response.clone());
    await cache.put(APP_URL, response.clone());

    // 매니페스트와 아이콘은 존재하는 파일만 캐시합니다.
    await cacheOptionalFiles(cache);

    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();

    // 이 앱의 이전 캐시만 삭제합니다. 같은 도메인의 다른 앱 캐시는 건드리지 않습니다.
    await Promise.all(
      cacheNames
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map((name) => caches.delete(name))
    );

    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 페이지 이동은 네트워크 우선: 새 버전이 있으면 즉시 반영하고,
  // 오프라인이면 저장된 index.html을 엽니다.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);

      try {
        const response = await fetch(request);
        if (response && response.ok) {
          await cache.put(request, response.clone());
          await cache.put(INDEX_URL, response.clone());
          return response;
        }
        throw new Error("페이지 요청 실패");
      } catch (_) {
        return (
          await cache.match(request) ||
          await cache.match(APP_URL) ||
          await cache.match(INDEX_URL) ||
          Response.error()
        );
      }
    })());
    return;
  }

  // 이미지·아이콘·매니페스트 등 정적 파일은 캐시 우선으로 표시하고,
  // 백그라운드에서 최신 파일을 받아 다음 요청에 반영합니다.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);

    const networkUpdate = fetch(request)
      .then(async (response) => {
        if (response && response.ok && response.type === "basic") {
          await cache.put(request, response.clone());
        }
        return response;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(networkUpdate);
      return cached;
    }

    const response = await networkUpdate;
    return response || Response.error();
  })());
});
