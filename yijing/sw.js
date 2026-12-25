// 周易六十四卦的离线存储（版本 2714a43219）。
// 先用设备上存的文件（没网也能开）；页面和卦文同时在后台取新版，下次打开生效；字体和图标的文件名带指纹，存一次就不再取。
const FILES = ["./","data.enc","manifest.webmanifest","fonts/song.1552d7f342.woff2","fonts/kai.932dd72762.woff2","icon-180.png","icon-192.png","icon-512.png"];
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

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const fixed = FIXED.test(new URL(request.url).pathname);
  const fresh = fixed ? null : refresh(request);
  if (fresh) event.waitUntil(fresh.catch(() => undefined));
  event.respondWith(
    load(request.url).catch(() => undefined)
      .then((hit) => hit || fresh || refresh(request))
      .catch(() => new Response('没有网络，设备上也没有存好的文件。连上网后再打开一次。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))
  );
});
