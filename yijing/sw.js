// 周易六十四卦的离线存储（版本 d40d033bfc）。
// 页面和卦文：有网先取新的（最多等 3 秒），没网或太慢就用设备上存的那份，所以更新在联网后第一次打开就生效。
// 字体和图标的文件名带指纹，存一次就不再取。
const FILES = ["./","data.enc","manifest.webmanifest","fonts/song.88260610f8.woff2","fonts/kai.45bc676a66.woff2","icon-180.c87c10606c.png","icon-192.2124617a50.png","icon-512.752e4557e7.png"];
const FIXED = /\.(woff2|png)$/;
const keyOf = (url) => new URL(url, self.registration.scope).pathname.replace(/index\.html$/, '');

function store(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('yijing-offline', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('files', mode);
      const request = work(tx.objectStore('files'));
      tx.oncomplete = () => { db.close(); resolve(request && request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
const load = (url) => store('readonly', (files) => files.get(keyOf(url)))
  .then((hit) => hit && new Response(hit.body, { headers: { 'Content-Type': hit.type } }));
const save = (url, response) => response.arrayBuffer()
  .then((body) => store('readwrite', (files) => files.put({ body, type: response.headers.get('Content-Type') || '' }, keyOf(url))));
// 取一份新的并存下来；存不下来也照常把取到的内容交给页面
const refresh = (request) => fetch(request).then((response) =>
  (response.ok ? save(request.url || request, response.clone()).then(() => response, () => response) : response));

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all(FILES.map((file) => refresh(new Request(file, { cache: FIXED.test(file) ? 'default' : 'no-cache' }))
      .then((response) => { if (!response.ok) throw new Error(file); })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set(FILES.map(keyOf));
  event.waitUntil(
    store('readwrite', (files) => {
      files.openKeyCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        if (!keep.has(cursor.key)) files.delete(cursor.key);
        cursor.continue();
      };
    }).catch(() => undefined).then(() => self.clients.claim())
  );
});

let slowUntil = 0;   // 刚等满 3 秒还没等到：接下来半分钟不再等，直接用设备上存的（页面和卦文不必各等一次）
const offline = () => new Response('没有网络，设备上也没有存好的文件。连上网后再打开一次。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const stored = () => load(request.url).catch(() => undefined);
  if (FIXED.test(new URL(request.url).pathname)) {
    event.respondWith(stored().then((hit) => hit || refresh(request)).catch(offline));
    return;
  }
  const fresh = refresh(request);
  event.waitUntil(fresh.catch(() => undefined));          // 等得太久时先给旧的，新的仍在后台存好
  const patient = Date.now() >= slowUntil;
  const waited = new Promise((resolve) => setTimeout(() => resolve('slow'), patient ? 3000 : 0));
  event.respondWith(
    Promise.race([fresh.then((response) => (response.ok ? response : undefined), () => undefined), waited])
      .then((response) => {
        if (response !== 'slow') return response || stored().then((hit) => hit || fresh);
        if (patient) slowUntil = Date.now() + 30000;
        return stored().then((hit) => hit || fresh);
      })
      .catch(offline)
  );
});
