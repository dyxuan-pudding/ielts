/* 静态发布版的数据层：在浏览器里解密 data.enc，并在内存中模拟只读 API。
   加密格式：PBKDF2-SHA256(password, salt, iter) -> 32 字节 AES-256-CBC 密钥；每个文件 = 16 字节 IV + 密文(PKCS7)。 */
(function () {
  'use strict';
  const KEY_STORE = 'ielts_static_key';
  const LINK_KEYS = ['corpus', 'story', 'related', 'covers', 'questions', 'question', 'lesson'];
  const LINK_RE = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
  let META = null, KEY = null, DATA = null, ITEMS = null, BYID = null;
  const slideCache = {};

  const hex = b => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
  const unhex = s => new Uint8Array(s.match(/../g).map(h => parseInt(h, 16)));

  async function meta() { if (!META) META = await (await fetch('./meta.json', { cache: 'no-store' })).json(); return META; }

  async function deriveKey(password) {
    const m = await meta();
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(m.salt), iterations: m.iter }, base, 256);
    return bits;
  }
  async function importKey(bits) { return crypto.subtle.importKey('raw', bits, { name: 'AES-CBC' }, false, ['decrypt']); }

  async function decryptFile(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = await r.arrayBuffer();
    const iv = buf.slice(0, 16), ct = buf.slice(16);
    return crypto.subtle.decrypt({ name: 'AES-CBC', iv }, KEY, ct);
  }

  async function loadData() {
    const m = await meta();
    const plain = await decryptFile('./data.enc?v=' + encodeURIComponent(m.built));
    const text = new TextDecoder().decode(plain);
    if (!text.startsWith('{"magic":"ielts-v1"')) throw new Error('密码不对');
    DATA = JSON.parse(text);
    ITEMS = DATA.items;
    BYID = Object.fromEntries(ITEMS.map(i => [i.meta.id, i]));
  }

  async function unlock(password) {
    const bits = await deriveKey(password);
    KEY = await importKey(bits);
    try { await loadData(); } catch (e) { KEY = null; throw new Error('密码不对'); }
    localStorage.setItem(KEY_STORE, hex(bits));
  }
  async function tryStored() {
    const h = localStorage.getItem(KEY_STORE);
    if (!h) return false;
    try { KEY = await importKey(unhex(h)); await loadData(); return true; } catch (e) { KEY = null; localStorage.removeItem(KEY_STORE); return false; }
  }

  function refsOf(it) {
    const refs = new Set();
    let m; LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(it.body || ''))) refs.add(m[1]);
    for (const k of LINK_KEYS) { const v = it.meta[k]; if (Array.isArray(v)) v.forEach(x => refs.add(x)); else if (typeof v === 'string' && v) refs.add(v); }
    return refs;
  }
  const slim = it => ({ meta: it.meta });
  const matches = (it, k, v) => { const x = it.meta[k]; return Array.isArray(x) ? x.includes(v) : String(x == null ? '' : x) === v; };

  function stats() {
    const cfg = DATA.config; const qs = ITEMS.filter(i => i.meta.type === 'question');
    const questions = {};
    for (const p of ['1', '2', '3']) { const rows = qs.filter(q => String(q.meta.part) === p); questions[p] = { total: rows.length, status: Object.fromEntries(cfg.status_options.map(s => [s, rows.filter(q => q.meta.status === s).length])) }; }
    const corpus = ITEMS.filter(i => i.meta.type === 'corpus');
    const recent = ITEMS.slice().sort((a, b) => (b.meta._mtime || 0) - (a.meta._mtime || 0)).slice(0, 12);
    const wr = ITEMS.filter(i => i.meta.type === 'writing'); const writing = {};
    for (const t of (cfg.writing_tasks || [])) {
      const rows = wr.filter(w => w.meta.task === t); const learn = rows.filter(w => w.meta.kind !== '题目'); const tasks = rows.filter(w => w.meta.kind === '题目');
      writing[t] = { total: rows.length, kinds: Object.fromEntries((cfg.writing_kinds || []).map(k => [k, rows.filter(w => w.meta.kind === k).length])), status: Object.fromEntries((cfg.writing_status_options || []).map(s => [s, learn.filter(w => w.meta.status === s).length])), task_status: Object.fromEntries((cfg.writing_task_status_options || []).map(s => [s, tasks.filter(w => w.meta.status === s).length])) };
    }
    return { writing, questions, corpus: { total: corpus.length, pending: corpus.filter(c => c.meta.status === '待确认').length }, stories: ITEMS.filter(i => i.meta.type === 'story').length, lessons: ITEMS.filter(i => i.meta.type === 'lesson').length, recent: recent.map(i => ({ id: i.meta.id, type: i.meta.type, title: i.meta.title, updated: i.meta.updated })) };
  }
  function search(q) {
    q = (q || '').trim().toLowerCase(); if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean); const hits = [];
    for (const it of ITEMS) {
      const body = window.IELTS_FMT ? window.IELTS_FMT.strip(it.body || '') : (it.body || '');
      const hay = (JSON.stringify(it.meta) + '\n' + body).toLowerCase();
      if (!terms.every(t => hay.includes(t))) continue;
      const pos = body.toLowerCase().indexOf(terms[0]);
      const snippet = (pos >= 0 ? body.slice(Math.max(0, pos - 60), pos + 90) : body.slice(0, 120)).replace(/\n/g, ' ');
      const title = String(it.meta.title || '').toLowerCase();
      const score = terms.reduce((n, t) => n + hay.split(t).length - 1, 0) + (terms.every(t => title.includes(t)) ? 50 : 0);
      hits.push({ id: it.meta.id, type: it.meta.type, title: it.meta.title, part: it.meta.part, snippet, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 80);
  }

  // 模拟 fetch：返回 {status, ok, json()}
  async function handle(path, opts) {
    const u = new URL(path, location.origin); const p = u.pathname; const g = k => u.searchParams.get(k);
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    const method = (opts && opts.method) || 'GET';
    const res = (obj, status) => ({ status: status || 200, ok: (status || 200) < 400, json: async () => obj });
    if (p === '/api/auth') { const ok = !!DATA || await tryStored(); return res({ setup: true, authed: ok, info: {} }); }
    if (p === '/api/login') { try { await unlock(body.password || ''); return res({ ok: true }); } catch (e) { return res({ error: e.message }, 401); } }
    if (p === '/api/logout') { KEY = null; DATA = null; ITEMS = null; localStorage.removeItem(KEY_STORE); return res({ ok: true }); }
    if (!DATA) return res({ error: 'unauthorized' }, 401);
    if (method !== 'GET') return res({ error: '这是只读的手机版，编辑请在电脑上进行' }, 403);
    if (p === '/api/config') return res(DATA.config);
    if (p === '/api/stats') return res(stats());
    if (p === '/api/info') return res({ urls: [], built: (await meta()).built });
    if (p === '/api/titles') return res(ITEMS.map(i => ({ id: i.meta.id, type: i.meta.type, title: i.meta.title, part: i.meta.part, task: i.meta.task, kind: i.meta.kind })));
    if (p === '/api/search') return res(search(g('q')));
    if (p === '/api/random') {
      let rows = ITEMS.filter(i => i.meta.type === 'question');
      if (g('part')) rows = rows.filter(r => String(r.meta.part) === g('part'));
      if (g('status')) rows = rows.filter(r => r.meta.status === g('status'));
      if (!rows.length) return res({ error: 'empty' }, 404);
      const r = rows[Math.floor(Math.random() * rows.length)]; return res({ id: r.meta.id, title: r.meta.title });
    }
    if (p === '/api/items') {
      let rows = ITEMS.filter(i => i.meta.type === g('type'));
      for (const k of ['part', 'topic', 'status', 'season', 'source_kind', 'ctype', 'bank_status', 'task', 'kind', 'genre']) { const v = g(k); if (v) rows = rows.filter(r => matches(r, k, v)); }
      return res(g('body') === '1' ? rows : rows.map(slim));
    }
    let m = p.match(/^\/api\/items\/([^/]+)\/([^/]+)$/);
    if (m) {
      const it = BYID[decodeURIComponent(m[2])];
      if (!it || it.meta.type !== m[1]) return res({ error: 'not found' }, 404);
      const out = { meta: it.meta, body: it.body, history_count: 0, backlinks: [], ref_titles: {} };
      for (const o of ITEMS) if (o !== it && refsOf(o).has(it.meta.id)) out.backlinks.push({ id: o.meta.id, type: o.meta.type, title: o.meta.title });
      for (const r of refsOf(it)) { const o = BYID[r]; if (o) out.ref_titles[r] = { type: o.meta.type, title: o.meta.title }; }
      return res(out);
    }
    if (p.startsWith('/api/history/')) return res([]);
    return res({ error: 'not found' }, 404);
  }

  async function slideUrl(p, dir) {
    dir = /^slides(-t[12])?$/.test(dir || '') ? dir : 'slides';
    const name = dir + '/P' + String(p).padStart(3, '0');
    if (!slideCache[name]) slideCache[name] = decryptFile('./' + name + '.enc').then(buf => URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })));
    return slideCache[name];
  }

  window.IELTS_STATIC = { fetch: handle, slideUrl, meta };
})();
