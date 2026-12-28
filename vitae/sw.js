// Anno Vitae 的离线存储（版本 0b8ed892dc52）。
// 先用设备上存的（没网也能开、有网也不必等）；有新版时在后台整套存好，下次打开生效。
const FILES = ["./","assets/index-D3nDABPj.js","assets/NotoSerifSC-subset-DGQYVlKe.woff2","assets/PinyonScript-Regular-HCoaxbyT.woff2","assets/index-3J0XyGdr.css","icon-180.png","icon-192.png","icon-512.png","icon.svg","manifest.webmanifest"];
const keyOf = (url) => new URL(url, self.registration.scope).pathname.replace(/index\.html$/, '');
const KEEP = new Set(FILES.map(keyOf));

function store(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('anno-vitae-offline', 1);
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
const pack = async (response) => ({ body: await response.arrayBuffer(), type: response.headers.get('Content-Type') || '' });

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const got = await Promise.all(FILES.map(async (file) => {
      const response = await fetch(new Request(file, { cache: 'no-cache' }));
      if (!response.ok) throw new Error(file);
      return [keyOf(file), await pack(response)];
    }));
    // 全部取到了才一次写入：不会出现一半新一半旧
    await store('readwrite', (db) => { for (const [key, value] of got) db.put(value, key); });
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    store('readwrite', (db) => {
      db.openKeyCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        if (!KEEP.has(cursor.key)) db.delete(cursor.key);
        cursor.continue();
      };
    }).catch(() => undefined).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? keyOf('./') : keyOf(request.url);
  event.respondWith((async () => {
    const hit = await store('readonly', (db) => db.get(key)).catch(() => undefined);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': hit.type } });
    const response = await fetch(request);
    // 存着的那份丢了（比如系统清过空间）：顺手补上
    if (response.ok && KEEP.has(key)) {
      event.waitUntil(pack(response.clone()).then((value) => store('readwrite', (db) => db.put(value, key))).catch(() => undefined));
    }
    return response;
  })());
});
