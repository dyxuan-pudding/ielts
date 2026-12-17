/* 雅思口语学习站 · 前端（无构建，原生 JS） */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const app = $('#app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TYPE_ROUTE = { question: 'q', corpus: 'c', story: 's', lesson: 'l', me: 'me', writing: 'w' };
  const TYPE_NAME = { question: '题目', corpus: '语料', story: '串题故事', lesson: '课程', me: '我的底稿', writing: '写作' };
  // 课件图分三套：口语 [P158]、小作文 [小作文P44]、大作文 [大作文P255]
  const DECK = { '': ['slides', '课件'], '小作文': ['slides-t1', '小作文课件'], '大作文': ['slides-t2', '大作文课件'] };
  const PG_RE = /^(小作文|大作文)?P(\d+)(?:[–\-](\d+))?$/;
  let CFG = null, TITLES = null, AUTH = null;

  // ---------- API ----------
  async function api(path, opts) {
    const r = window.IELTS_STATIC ? await window.IELTS_STATIC.fetch(path, opts) : await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
    if (r.status === 401 && !/^\/api\/(login|setup)$/.test(path)) { AUTH = { authed: false, setup: true }; renderLogin(); throw new Error('unauthorized'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }
  const get = p => api(p);
  const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b || {}) });
  async function titles(force) { if (!TITLES || force) TITLES = await get('/api/titles'); return TITLES; }
  async function config(force) { if (!CFG || force) CFG = await get('/api/config'); return CFG; }

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 1800); }
  function modal(html) { const m = $('#modal'); m.innerHTML = '<div class="box">' + html + '</div>'; m.hidden = false; m.onclick = e => { if (e.target === m) closeModal(); }; return m; }
  function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }
  const link = (type, id) => '#/' + TYPE_ROUTE[type] + '/' + encodeURIComponent(id);

  // ---------- Markdown ----------
  marked.setOptions({ breaks: true, gfm: true });
  const FMT = window.IELTS_FMT;
  function renderMd(src, idx) {
    idx = idx || {};
    src = src.replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (m, id, label) => {
      const t = idx[id];
      const text = label || (t ? t.title : id);
      return t ? `<a class="ilink" href="${link(t.type, id)}">${esc(text)}</a>` : `<span class="ilink" title="未找到">${esc(text)}</span>`;
    });
    let html = marked.parse(FMT.toHtml(src));
    html = html.replace(/(^|[\s>（(])#(笔记|回答|[\u4e00-\u9fff\w]{1,8})(?=[\s<）)]|$)/g, (m, pre, tag) => `${pre}<span class="tag">#${tag}</span>`);
    html = html.replace(/\[(小作文|大作文)?P(\d+)(?:[–\-](\d+))?\]/g, (m, deck, a, b) => `<button type="button" class="pg" data-deck="${deck || ''}" data-a="${a}" data-b="${b || a}">${deck || ''}P${a}${b ? '–' + b : ''}</button>`);
    return html;
  }
  function slideBox(deck, a, z) {
    const d = DECK[deck] || DECK['']; const box = document.createElement('div'); box.className = 'slides';
    for (let p = a; p <= z; p++) box.innerHTML += `<div><img loading="lazy" data-p="${p}" alt="P${p}" onerror="this.parentElement.remove()"><div class="cap">${d[1]} P${p}</div></div>`;
    box.querySelectorAll('img[data-p]').forEach(img => { const p = img.dataset.p; if (window.IELTS_STATIC) window.IELTS_STATIC.slideUrl(p, d[0]).then(u => img.src = u).catch(() => img.parentElement.remove()); else img.src = `/assets/${d[0]}/P${String(p).padStart(3, '0')}.jpg`; });
    return box;
  }
  function postProcess(el) {
    el.querySelectorAll('li').forEach(li => {
      const t = li.firstChild && li.firstChild.textContent || '';
      if (/#笔记/.test(li.innerHTML.split('<ul')[0])) li.classList.add('note');
      if (/#回答/.test(li.innerHTML.split('<ul')[0])) li.classList.add('mine');
    });
    el.querySelectorAll('button.pg').forEach(b => b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const host = b.closest('li,p,h1,h2,h3,h4,h5,h6,blockquote,td') || b.parentElement;
      const next = host.querySelector(':scope > .slides');
      if (next) { next.remove(); b.classList.remove('on'); return; }
      const a = +b.dataset.a, z = Math.min(+b.dataset.b, a + 40);
      host.appendChild(slideBox(b.dataset.deck || '', a, z)); b.classList.add('on');
    }));
    el.querySelectorAll('.md a:not(.ilink)').forEach(a => { if (/^https?:/.test(a.href)) a.target = '_blank'; });
  }
  function mdEl(src, idx, cls) {
    const d = document.createElement('div'); d.className = 'md ' + (cls || ''); d.innerHTML = renderMd(src, idx); postProcess(d); return d;
  }
  // 把正文按 "## " 切成段
  function splitSections(body) {
    const lines = body.split('\n'); const secs = []; let cur = { title: '', lines: [] };
    for (const l of lines) { const m = /^## (.+)$/.exec(l); if (m) { secs.push(cur); cur = { title: m[1].trim(), lines: [] }; } else cur.lines.push(l); }
    secs.push(cur); return secs.map(s => ({ title: s.title, text: s.lines.join('\n').trim() }));
  }

  // ---------- Router ----------
  const routes = [];
  const route = (re, fn) => routes.push([re, fn]);
  async function go() {
    if (!AUTH) { AUTH = await get('/api/auth'); }
    if (!AUTH.setup) return renderSetup();
    if (!AUTH.authed) return renderLogin();
    const hash = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = hash.split('?');
    const params = Object.fromEntries(new URLSearchParams(qs || ''));
    const ns = navState(path, params); markNav(ns.sec, ns.sub);
    for (const [re, fn] of routes) {
      let dp; try { dp = decodeURIComponent(path); } catch (e) { dp = path; }
      const m = re.exec(dp);
      if (m) { app.innerHTML = '<div class="loading muted">加载中…</div>'; try { await fn(m, params); } catch (e) { if (e.message !== 'unauthorized') app.innerHTML = `<div class="card">出错了：${esc(e.message)}</div>`; } window.scrollTo(0, 0); return; }
    }
    app.innerHTML = '<div class="empty">页面不存在</div>';
  }
  window.addEventListener('hashchange', go);

  // ---------- 导航分级：一级 首页 / 口语 / 写作，二级随板块切换 ----------
  const SUB_OF_TYPE = { question: 'questions', corpus: 'corpus', story: 'stories', lesson: 'lessons', me: 'lessons' };
  const SPEAKING_SUBS = [[/^\/(questions$|q\/)/, 'questions'], [/^\/(corpus$|c\/)/, 'corpus'], [/^\/(stories$|s\/)/, 'stories'], [/^\/(lessons$|l\/|me\/)/, 'lessons']];
  function navState(path, params) {
    if (path === '/') return { sec: 'home', sub: '' };
    const m = /^\/(?:edit|new|history)\/(\w+)/.exec(path);
    if (m) return m[1] === 'writing' ? { sec: 'writing', sub: params.task || '' } : SUB_OF_TYPE[m[1]] ? { sec: 'speaking', sub: SUB_OF_TYPE[m[1]] } : { sec: '', sub: '' };
    if (path === '/writing') return { sec: 'writing', sub: params.task || '*first' };
    if (/^\/w\//.test(path)) return { sec: 'writing', sub: '' };
    for (const [re, sub] of SPEAKING_SUBS) if (re.test(path)) return { sec: 'speaking', sub };
    return { sec: '', sub: '' };
  }
  function markNav(sec, sub) {
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === sec));
    const box = document.getElementById('subnav'); if (!box) return;
    let shown = false;
    box.querySelectorAll('.sub').forEach(g => {
      const on = g.dataset.sec === sec; g.hidden = !on; shown = shown || on;
      g.querySelectorAll('a').forEach((a, i) => a.classList.toggle('active', on && (a.dataset.s === sub || (sub === '*first' && i === 0))));
    });
    box.hidden = !shown;
  }

  // ---------- 登录 / 初始化 ----------
  function renderSetup() {
    markNav('', '');
    app.innerHTML = `<div class="login card"><h1>第一次使用</h1><p class="muted">设置一个访问密码。手机、电脑都用这个密码登录，同一网络里的其他人没有密码进不来。</p>
      <input id="pw1" type="password" placeholder="密码（至少 8 位）"><input id="pw2" type="password" placeholder="再输一次">
      <button class="btn primary" id="go">设置并进入</button><p id="err" class="muted"></p></div>`;
    $('#go').onclick = async () => { const a = $('#pw1').value, b = $('#pw2').value; if (a !== b) return $('#err').textContent = '两次输入不一致'; try { await post('/api/setup', { password: a }); AUTH = null; go(); } catch (e) { $('#err').textContent = e.message; } };
  }
  function renderLogin() {
    markNav('', '');
    app.innerHTML = `<div class="login card"><h1>Pudding's 雅思小站</h1><input id="pw" type="password" placeholder="密码" autofocus><button class="btn primary" id="go">进入</button><p id="err" class="muted"></p></div>`;
    const submit = async () => { $('#err').textContent = window.IELTS_STATIC ? '解密中…' : ''; try { await post('/api/login', { password: $('#pw').value }); AUTH = null; go(); } catch (e) { $('#err').textContent = e.message; } };
    $('#go').onclick = submit; $('#pw').onkeydown = e => { if (e.key === 'Enter') submit(); };
  }

  // ---------- 首页 ----------
  route(/^\/$/, async () => {
    const [st, cfg] = await Promise.all([get('/api/stats'), config()]);
    const parts = ['1', '2', '3'].map(p => {
      const s = st.questions[p]; const tot = s.total || 1; const order = cfg.status_options;
      return `<a class="stat" href="#/questions?part=${p}"><div class="muted">Part ${p}</div><div class="n">${s.total}</div>
        <div class="bar">${order.map((o, i) => `<span class="b${i}" style="width:${(s.status[o] || 0) / tot * 100}%"></span>`).join('')}</div>
        <div class="muted" style="font-size:12px">${order.map((o, i) => `${o} ${s.status[o] || 0}`).join(' · ')}</div></a>`;
    }).join('');
    const wr = st.writing || {};
    const wcards = Object.keys(wr).map(t => {
      const s = wr[t]; const ks = s.kinds || {}; const learn = (ks['方法'] || 0) + (ks['语料'] || 0); const tot = learn || 1; const order = cfg.writing_status_options || [];
      return `<a class="stat" href="#/writing?task=${encodeURIComponent(t)}"><div class="muted">${esc(t)}</div><div class="n">${s.total}</div>
        <div class="bar">${order.map((o, i) => `<span class="b${i}" style="width:${(s.status[o] || 0) / tot * 100}%"></span>`).join('')}</div>
        <div class="muted" style="font-size:12px">方法 ${ks['方法'] || 0} · 语料 ${ks['语料'] || 0} · 题目 ${ks['题目'] || 0}</div>
        <div class="muted" style="font-size:12px">${order.map(o => `${o} ${s.status[o] || 0}`).join(' · ')}</div></a>`;
    }).join('');
    app.innerHTML = `<div class="sechead"><span>口语</span><a href="#/questions">进入题库 ›</a></div><div class="stats">${parts}</div>
      <div class="card"><div class="row"><button class="btn" data-rnd="">随机抽一题</button><button class="btn" data-rnd="1">抽 Part 1</button><button class="btn" data-rnd="2">抽 Part 2</button><button class="btn" data-rnd="3">抽 Part 3</button></div></div>
      <div class="card"><h2>语料库</h2><div class="row"><a href="#/corpus">共 ${st.corpus.total} 条</a><a class="badge" href="#/stories">串题故事 ${st.stories}</a><a class="badge" href="#/lessons">课程 ${st.lessons} 节</a></div></div>
      ${wcards ? `<div class="sechead"><span>写作</span><a href="#/writing">进入写作 ›</a></div><div class="stats two">${wcards}</div>` : ''}
      <div class="sechead"><span>最近编辑</span></div><div class="card"><div class="list">${st.recent.map(r => `<a class="item" href="${link(r.type, r.id)}"><div class="t">${esc(r.title)}</div><div class="s">${TYPE_NAME[r.type]} · ${esc(r.updated || '')}</div></a>`).join('') || '<div class="empty">还没有内容</div>'}</div></div>`;
    app.querySelectorAll('[data-rnd]').forEach(b => b.onclick = async () => { try { const r = await get('/api/random' + (b.dataset.rnd ? '?part=' + b.dataset.rnd : '')); location.hash = link('question', r.id); } catch (e) { toast('没有题目'); } });
  });

  // ---------- 题库列表 ----------
  function selectHtml(name, label, opts, cur) { return `<select name="${name}"><option value="">${label}</option>${opts.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; }
  route(/^\/questions$/, async (m, p) => {
    const cfg = await config();
    const q = new URLSearchParams(); Object.entries(p).forEach(([k, v]) => v && q.set(k, v));
    const rows = await get('/api/items?type=question&' + q.toString());
    const topics = [...new Set([].concat(cfg.topics_p1, cfg.topics_p2, cfg.topics_p3, rows.map(r => r.meta.topic)).filter(Boolean))];
    const sorted = rows.sort((a, b) => (a.meta.part - b.meta.part) || String(a.meta.topic).localeCompare(String(b.meta.topic)) || String(a.meta.title).localeCompare(String(b.meta.title)));
    app.innerHTML = `<div class="filters">${selectHtml('part', '全部 Part', ['1', '2', '3'], p.part)}${selectHtml('topic', '全部话题', topics, p.topic)}${selectHtml('status', '全部状态', cfg.status_options, p.status)}${selectHtml('season', '全部题库季', cfg.seasons, p.season)}${selectHtml('source_kind', '全部来源', ['课件', '题库', '自建'], p.source_kind)}</div>
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="muted">${rows.length} 道题</span><a class="btn small primary" href="#/new/question">＋ 新题目</a></div>
      <div class="card list">${sorted.map(r => `<a class="item" href="${link('question', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div><div class="row" style="margin-top:4px"><span class="badge part">P${r.meta.part}</span><span class="badge">${esc(r.meta.topic || '')}</span><span class="badge st-${esc(r.meta.status)}">${esc(r.meta.status || '')}</span>${(r.meta.season || []).map(s => `<span class="badge">${esc(s)}</span>`).join('')}</div></a>`).join('') || '<div class="empty">没有符合条件的题</div>'}</div>`;
    app.querySelectorAll('.filters select').forEach(s => s.onchange = () => { const np = Object.assign({}, p); np[s.name] = s.value; if (!s.value) delete np[s.name]; location.hash = '/questions?' + new URLSearchParams(np).toString(); });
  });

  // ---------- 题目详情 ----------
  route(/^\/q\/(.+)$/, async m => {
    const id = m[1]; const [it, idx, cfg] = await Promise.all([get('/api/items/question/' + encodeURIComponent(id)), titles(), config()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t])); const me = it.meta;
    const secs = splitSections(it.body);
    const head = secs[0].text.replace(/^# .+\n?/, '');
    const refs = (k, label) => { const v = me[k]; const arr = Array.isArray(v) ? v : (v ? [v] : []); return arr.length ? `<div class="row" style="margin-top:6px"><span class="muted">${label}</span>${arr.map(i => T[i] ? `<a class="chip" href="${link(T[i].type, i)}">${esc(T[i].title)}</a>` : `<span class="chip">${esc(i)}</span>`).join('')}</div>` : ''; };
    app.innerHTML = `<div class="card"><div class="row" style="margin-bottom:6px"><span class="badge part">Part ${me.part}</span><span class="badge">${esc(me.topic || '')}</span>
        <select class="inline-status" id="st">${cfg.status_options.map(o => `<option ${o === me.status ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${(me.season || []).map(s => `<span class="badge">${esc(s)}</span>`).join('')}${me.bank_status ? `<span class="badge">${esc(me.bank_status)}</span>` : ''}</div>
      <h1>${esc(me.title)}</h1>
      <div class="muted">${esc(me.source || '')}${me.lesson && T[me.lesson] ? ` · <a href="${link('lesson', me.lesson)}">${esc(T[me.lesson].title)}</a>` : ''}</div>
      <div id="head"></div>${refs('story', '串题故事')}${refs('corpus', '用到的语料')}${refs('related', '相关题')}
      <div class="row" style="margin-top:10px"><a class="btn small" href="#/edit/question/${encodeURIComponent(id)}">编辑</a><a class="btn small" href="#/history/question/${encodeURIComponent(id)}">历史 (${it.history_count})</a><button class="btn small" id="rnd">再抽一题</button></div></div>
      <div id="secs"></div>
      ${it.backlinks.length ? `<div class="card"><h2>被引用</h2><div class="chips">${it.backlinks.map(b => `<a class="chip" href="${link(b.type, b.id)}">${esc(b.title)}</a>`).join('')}</div></div>` : ''}`;
    if (head.trim()) { const h = mdEl(head, T, 'cue'); $('#head').appendChild(h); }
    const box = $('#secs');
    secs.slice(1).forEach(s => {
      const d = document.createElement('details'); d.className = 'sec';
      const isTeacher = /老师|参考|示范/.test(s.title);
      d.open = !isTeacher || !s.text;
      d.innerHTML = `<summary>${esc(s.title)}${isTeacher && s.text ? '<span class="muted" style="font-weight:400;font-size:12px;margin-left:auto;margin-right:8px">先自己说一遍再看</span>' : ''}</summary>`;
      d.appendChild(mdEl(s.text || '_（空）_', T)); box.appendChild(d);
    });
    $('#st').onchange = async e => { me.status = e.target.value; await post('/api/items/question/' + encodeURIComponent(id), { meta: me }); toast('状态已更新'); };
    $('#rnd').onclick = async () => { const r = await get('/api/random?part=' + me.part); location.hash = link('question', r.id); };
  });

  // ---------- 语料库 ----------
  function corpusSnippet(r) {
    const cn = (r.meta.cn || '').trim();
    const lines = FMT.strip(r.body || '').split('\n').map(l => l.trim()).filter(l => l && !/^#/.test(l) && l !== cn && !/^出自[:：]/.test(l));
    const txt = lines.join(' ').replace(/\[\[[^\]]*\]\]/g, '').replace(/[*_>`]/g, '').replace(/\s+/g, ' ').trim();
    return (cn ? cn + ' · ' : '') + txt.slice(0, 110);
  }
  route(/^\/corpus$/, async (m, p) => {
    const cfg = await config();
    const q = new URLSearchParams(); Object.entries(p).forEach(([k, v]) => v && k !== 'topic' && k !== 'func' && q.set(k, v));
    let rows = await get('/api/items?type=corpus&body=1&' + q.toString());
    if (p.topic) rows = rows.filter(r => (r.meta.topics || []).includes(p.topic));
    if (p.func) rows = rows.filter(r => (r.meta.functions || []).includes(p.func));
    const topics = [...new Set(rows.flatMap(r => r.meta.topics || []))].sort();
    const funcs = [...new Set([].concat(cfg.functions, rows.flatMap(r => r.meta.functions || [])))];
    app.innerHTML = `<div class="filters">${selectHtml('ctype', '全部类型', cfg.corpus_types, p.ctype)}${selectHtml('topic', '全部话题', topics, p.topic)}${selectHtml('func', '全部用途', funcs, p.func)}</div>
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="muted">${rows.length} 条</span><a class="btn small primary" href="#/new/corpus">＋ 新语料</a></div>
      <div class="card list">${rows.map(r => `<a class="item" href="${link('corpus', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div><div class="s">${esc(corpusSnippet(r))}</div><div class="row" style="margin-top:4px"><span class="badge">${esc(r.meta.ctype || '')}</span>${(r.meta.topics || []).map(t => `<span class="badge">${esc(t)}</span>`).join('')}</div></a>`).join('') || '<div class="empty">还没有语料</div>'}</div>`;
    app.querySelectorAll('.filters select').forEach(s => s.onchange = () => { const np = Object.assign({}, p); np[s.name] = s.value; if (!s.value) delete np[s.name]; location.hash = '/corpus?' + new URLSearchParams(np).toString(); });
  });
  route(/^\/c\/(.+)$/, async m => {
    const id = m[1]; const [it, idx, cfg] = await Promise.all([get('/api/items/corpus/' + encodeURIComponent(id)), titles(), config()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t])); const me = it.meta;
    app.innerHTML = `<div class="card"><div class="row" style="margin-bottom:6px"><span class="badge">${esc(me.ctype || '')}</span>${(me.topics || []).map(t => `<span class="badge">${esc(t)}</span>`).join('')}${(me.functions || []).map(t => `<span class="badge" style="background:#f3f4f6;color:#374151">${esc(t)}</span>`).join('')}</div>
      <h1>${esc(me.title)}</h1>${me.cn ? `<div>${esc(me.cn)}</div>` : ''}<div class="muted">${esc(me.source || '')}${me.question && T[me.question] ? ` · 出自 <a href="${link('question', me.question)}">${esc(T[me.question].title)}</a>` : ''}</div>
      <div id="body"></div>
      <div class="row" style="margin-top:10px"><a class="btn small" href="#/edit/corpus/${encodeURIComponent(id)}">编辑</a><a class="btn small" href="#/history/corpus/${encodeURIComponent(id)}">历史 (${it.history_count})</a><button class="btn small danger" id="del">删除</button></div></div>
      <div class="card"><h2>用到它的题</h2><div class="chips">${it.backlinks.filter(b => b.type === 'question').map(b => `<a class="chip" href="${link(b.type, b.id)}">${esc(b.title)}</a>`).join('') || '<span class="muted">还没有题目引用这条语料。在题目的编辑页把它加进“用到的语料”即可。</span>'}</div></div>`;
    $('#body').appendChild(mdEl(it.body.replace(/^# .+\n?/, ''), T));
    $('#del').onclick = async () => { if (!confirm('删除这条语料？（历史里仍可找回）')) return; await post('/api/items/corpus/' + encodeURIComponent(id) + '/delete'); TITLES = null; location.hash = '/corpus'; };
  });

  // ---------- 写作：大小作文共用 方法 / 语料 / 题目 ----------
  const wStatusOpts = (cfg, kind) => kind === '题目' ? cfg.writing_task_status_options : cfg.writing_status_options;
  const wOrder = (a, b) => (Number(a.meta.order) || 999) - (Number(b.meta.order) || 999) || String(a.meta.title).localeCompare(String(b.meta.title));
  route(/^\/writing$/, async (m, p) => {
    const cfg = await config(); const task = p.task || cfg.writing_tasks[0];
    let rows = await get('/api/items?type=writing&task=' + encodeURIComponent(task));
    const genres = [...new Set([].concat(task === cfg.writing_tasks[0] ? cfg.writing_genres_t1 : cfg.writing_genres_t2, rows.map(r => r.meta.genre)).filter(Boolean))];
    const all = rows.length;
    if (p.kind) rows = rows.filter(r => r.meta.kind === p.kind);
    if (p.genre) rows = rows.filter(r => r.meta.genre === p.genre);
    if (p.status) rows = rows.filter(r => r.meta.status === p.status);
    if (p.func) rows = rows.filter(r => (r.meta.functions || []).includes(p.func));
    const funcs = task === cfg.writing_tasks[0] ? cfg.writing_functions_t1 : cfg.writing_functions_t2;
    const statuses = [...new Set([].concat(cfg.writing_status_options, cfg.writing_task_status_options))];
    const hrefWith = o => '#/writing?' + new URLSearchParams(Object.assign({}, p, o)).toString();
    const item = r => `<a class="item" href="${link('writing', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div>${r.meta.cn ? `<div class="s">${esc(r.meta.cn)}</div>` : ''}<div class="row" style="margin-top:4px">${(r.meta.functions || []).map(t => `<span class="badge" style="background:#f3f4f6;color:#374151">${esc(t)}</span>`).join('')}<span class="badge st-${esc(r.meta.status)}">${esc(r.meta.status || '')}</span><span class="muted">${esc(r.meta.source || '')}</span></div></a>`;
    const groups = genres.map(g => {
      const gr = rows.filter(r => r.meta.genre === g); if (!gr.length) return '';
      const subs = cfg.writing_kinds.map(k => { const kr = gr.filter(r => r.meta.kind === k).sort(wOrder); return kr.length ? `<div class="wsub">${esc(k)} <span class="muted">${kr.length}</span></div><div class="list">${kr.map(item).join('')}</div>` : ''; }).join('');
      return `<div class="card wgroup"><div class="row" style="justify-content:space-between"><h2>${esc(g)}</h2><a class="btn small" href="#/new/writing?task=${encodeURIComponent(task)}&genre=${encodeURIComponent(g)}">＋ 新建</a></div>${subs}</div>`;
    }).join('');
    app.innerHTML = `<div class="filters">${selectHtml('kind', '全部类型', cfg.writing_kinds, p.kind)}${selectHtml('genre', task === cfg.writing_tasks[0] ? '全部图型' : '全部题型', genres, p.genre)}${selectHtml('func', '全部功能', funcs, p.func)}${selectHtml('status', '全部状态', statuses, p.status)}</div>
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="muted">${rows.length} 条${rows.length !== all ? `（${esc(task)}共 ${all} 条）` : ''} · 每个图型/题型按 方法 → 语料 → 题目 排</span><a class="btn small primary" href="#/new/writing?task=${encodeURIComponent(task)}">＋ 新条目</a></div>
      ${groups || '<div class="empty">这里还没有内容</div>'}`;
    app.querySelectorAll('.filters select').forEach(s => s.onchange = () => { const np = Object.assign({ task }, p); np[s.name] = s.value; if (!s.value) delete np[s.name]; location.hash = '/writing?' + new URLSearchParams(np).toString(); });
  });
  route(/^\/w\/(.+)$/, async m => {
    const id = m[1]; const [it, idx, cfg] = await Promise.all([get('/api/items/writing/' + encodeURIComponent(id)), titles(), config()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t])); const me = it.meta; const isTask = me.kind === '题目';
    markNav('writing', me.task || '');
    const secs = splitSections(it.body); const head = secs[0].text.replace(/^# .+\n?/, '');
    const refs = (k, label) => { const v = me[k]; const arr = Array.isArray(v) ? v : (v ? [v] : []); return arr.length ? `<div class="row" style="margin-top:6px"><span class="muted">${label}</span>${arr.map(i => T[i] ? `<a class="chip" href="${link(T[i].type, i)}">${esc(T[i].title)}</a>` : `<span class="chip">${esc(i)}</span>`).join('')}</div>` : ''; };
    const opts = wStatusOpts(cfg, me.kind); const stOpts = opts.includes(me.status) || !me.status ? opts : opts.concat([me.status]);
    app.innerHTML = `<div class="card"><div class="row" style="margin-bottom:6px"><a class="badge part" href="#/writing?task=${encodeURIComponent(me.task || '')}">${esc(me.task || '写作')}</a><span class="badge">${esc(me.kind || '')}</span>${me.genre ? `<a class="badge" href="#/writing?task=${encodeURIComponent(me.task || '')}&genre=${encodeURIComponent(me.genre)}">${esc(me.genre)}</a>` : ''}${(me.functions || []).map(t => `<span class="badge" style="background:#f3f4f6;color:#374151">${esc(t)}</span>`).join('')}
        <select class="inline-status" id="st">${stOpts.map(o => `<option ${o === me.status ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
      <h1>${esc(me.title)}</h1>${me.cn ? `<div>${esc(me.cn)}</div>` : ''}
      <div class="muted">${esc([me.source_kind, me.source].filter(Boolean).join(' · '))}</div>
      <div id="fig"></div><div id="head"></div>${refs('corpus', isTask ? '范文用到的语料' : '相关语料')}${refs('related', '相关条目')}
      <div class="row" style="margin-top:10px"><a class="btn small" href="#/edit/writing/${encodeURIComponent(id)}">编辑</a><a class="btn small" href="#/history/writing/${encodeURIComponent(id)}">历史 (${it.history_count})</a><button class="btn small danger" id="del">删除</button></div></div>
      <div id="secs"></div>
      ${it.backlinks.length ? `<div class="card"><h2>${me.kind === '语料' ? '哪些范文 / 方法用到它' : '被引用'}</h2><div class="chips">${it.backlinks.map(b => `<a class="chip" href="${link(b.type, b.id)}">${esc(b.title)}</a>`).join('')}</div></div>` : ''}`;
    const fg = PG_RE.exec(String(me.figure || '').trim());
    if (fg) $('#fig').appendChild(slideBox(fg[1] || '', +fg[2], Math.min(+(fg[3] || fg[2]), +fg[2] + 10)));
    if (head.trim()) $('#head').appendChild(mdEl(head, T, isTask ? 'cue' : ''));
    const box = $('#secs');
    secs.slice(1).forEach(s => {
      const d = document.createElement('details'); d.className = 'sec';
      const hide = isTask && /范文|拆解|老师|参考|思路/.test(s.title) && !/我的/.test(s.title);
      d.open = !hide || !s.text;
      d.innerHTML = `<summary>${esc(s.title)}${hide && s.text ? '<span class="muted" style="font-weight:400;font-size:12px;margin-left:auto;margin-right:8px">先自己列提纲再看</span>' : ''}</summary>`;
      d.appendChild(mdEl(s.text || '_（空）_', T)); box.appendChild(d);
    });
    $('#st').onchange = async e => { me.status = e.target.value; await post('/api/items/writing/' + encodeURIComponent(id), { meta: me }); toast('状态已更新'); };
    $('#del').onclick = async () => { if (!confirm('删除这个条目？（历史里仍可找回）')) return; await post('/api/items/writing/' + encodeURIComponent(id) + '/delete'); TITLES = null; location.hash = '/writing?task=' + encodeURIComponent(me.task || ''); };
  });

  // ---------- 串题故事 ----------
  route(/^\/stories$/, async () => {
    const [rows, idx] = await Promise.all([get('/api/items?type=story'), titles()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t]));
    app.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="muted">${rows.length} 个故事 · 一个故事覆盖多道 Part 2 题</span><a class="btn small primary" href="#/new/story">＋ 新故事</a></div>
      <div class="card list">${rows.map(r => `<a class="item" href="${link('story', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div><div class="s">覆盖 ${(r.meta.covers || []).length} 题：${(r.meta.covers || []).map(c => esc(T[c] ? T[c].title : c)).join('；')}</div></a>`).join('') || '<div class="empty">还没有串题故事。先写一个自己的真实经历，再把它能回答的题挂上去。</div>'}</div>`;
  });
  route(/^\/s\/(.+)$/, async m => {
    const id = m[1]; const [it, idx] = await Promise.all([get('/api/items/story/' + encodeURIComponent(id)), titles()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t])); const me = it.meta;
    app.innerHTML = `<div class="card"><h1>${esc(me.title)}</h1><div class="muted">${esc(me.summary || '')}</div>
      <div class="row" style="margin-top:6px"><span class="muted">覆盖的题</span>${(me.covers || []).map(c => T[c] ? `<a class="chip" href="${link('question', c)}">${esc(T[c].title)}</a>` : '').join('')}</div>
      <div id="body"></div><div class="row" style="margin-top:10px"><a class="btn small" href="#/edit/story/${encodeURIComponent(id)}">编辑</a><a class="btn small" href="#/history/story/${encodeURIComponent(id)}">历史 (${it.history_count})</a><button class="btn small danger" id="del">删除</button></div></div>`;
    $('#body').appendChild(mdEl(it.body.replace(/^# .+\n?/, ''), T));
    $('#del').onclick = async () => { if (!confirm('删除这个故事？')) return; await post('/api/items/story/' + encodeURIComponent(id) + '/delete'); TITLES = null; location.hash = '/stories'; };
  });

  // ---------- 课程 ----------
  route(/^\/lessons$/, async () => {
    const [rows, mes] = await Promise.all([get('/api/items?type=lesson'), get('/api/items?type=me')]);
    rows.sort((a, b) => (a.meta.order || 0) - (b.meta.order || 0));
    app.innerHTML = `<div class="card list">${rows.map(r => `<a class="item" href="${link('lesson', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div><div class="s">课件 ${esc(r.meta.pages || '')} 页 · 更新 ${esc(r.meta.updated || '')}</div></a>`).join('')}</div>
      <div class="card"><h2>我的底稿</h2><div class="list">${mes.map(r => `<a class="item" href="${link('me', r.meta.id)}"><div class="t">${esc(r.meta.title)}</div></a>`).join('')}</div></div>
      <div class="muted">课件页码按钮（如 P158）点开可看原版课件图；带 #笔记 的行是留给你边听课边写的位置。</div>`;
  });
  async function renderOutline(type, m) {
    const id = m[1]; const [it, idx] = await Promise.all([get('/api/items/' + type + '/' + encodeURIComponent(id)), titles()]);
    const T = Object.fromEntries(idx.map(t => [t.id, t]));
    app.innerHTML = `<div class="card"><h1>${esc(it.meta.title)}</h1><div class="row"><a class="btn small" href="#/edit/${type}/${encodeURIComponent(id)}">编辑</a><a class="btn small" href="#/history/${type}/${encodeURIComponent(id)}">历史 (${it.history_count})</a><button class="btn small" id="fold">全部折叠</button><button class="btn small" id="unfold">全部展开</button></div></div><div class="outline" id="ol"></div>`;
    const el = mdEl(it.body.replace(/^# .+\n?/, ''), T); $('#ol').appendChild(el);
    // 一级节点可折叠
    el.querySelectorAll(':scope > ul > li').forEach(li => {
      const sub = li.querySelector(':scope > ul'); if (!sub) return;
      const d = document.createElement('details'); d.open = true; const s = document.createElement('summary');
      while (li.firstChild && li.firstChild !== sub) s.appendChild(li.firstChild);
      d.appendChild(s); d.appendChild(sub); li.appendChild(d);
    });
    $('#fold').onclick = () => el.querySelectorAll('details').forEach(d => d.open = false);
    $('#unfold').onclick = () => el.querySelectorAll('details').forEach(d => d.open = true);
  }
  route(/^\/l\/(.+)$/, m => renderOutline('lesson', m));
  route(/^\/me\/(.+)$/, m => renderOutline('me', m));

  // ---------- 搜索 ----------
  route(/^\/search$/, async (m, p) => {
    const rows = await get('/api/search?q=' + encodeURIComponent(p.q || ''));
    $('#q').value = p.q || '';
    app.innerHTML = `<div class="muted" style="margin-bottom:8px">“${esc(p.q)}” 找到 ${rows.length} 条</div><div class="card list">${rows.map(r => `<a class="item" href="${link(r.type, r.id)}"><div class="t">${esc(r.title)} <span class="badge">${TYPE_NAME[r.type]}${r.part ? ' P' + r.part : ''}</span></div><div class="s">${esc(r.snippet)}</div></a>`).join('') || '<div class="empty">没找到</div>'}</div>`;
  });
  $('#searchform').onsubmit = e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) location.hash = '/search?q=' + encodeURIComponent(v); };

  // ---------- 通用链接选择器 ----------
  function pick(filterType, onPick) {
    titles().then(idx => {
      const m = modal(`<input type="search" id="pk" placeholder="搜标题…" autofocus><div class="list" id="pkl" style="margin-top:8px"></div>`);
      const list = $('#pkl', m); const inp = $('#pk', m);
      const draw = () => { const v = inp.value.trim().toLowerCase(); const rows = idx.filter(t => (!filterType || t.type === filterType) && (!v || String(t.title).toLowerCase().includes(v))).slice(0, 40); list.innerHTML = rows.map(t => `<a class="item" href="javascript:void 0" data-id="${esc(t.id)}"><div class="t">${esc(t.title)}</div><div class="s">${TYPE_NAME[t.type]}${t.part ? ' · P' + t.part : ''}${t.kind ? ' · ' + esc((t.task || '') + t.kind) : ''}</div></a>`).join('') || '<div class="empty">没找到</div>'; list.querySelectorAll('a').forEach(a => a.onclick = () => { onPick(idx.find(t => t.id === a.dataset.id)); closeModal(); }); };
      inp.oninput = draw; draw(); setTimeout(() => inp.focus(), 50);
    });
  }

  // ---------- 编辑 / 新建 ----------
  const FIELDS = {
    question: cfg => [
      { k: 'title', label: '题目', type: 'text' }, { k: 'part', label: 'Part', type: 'select', opts: ['1', '2', '3'] },
      { k: 'topic', label: '话题', type: 'combo', opts: [...new Set([].concat(cfg.topics_p1, cfg.topics_p2, cfg.topics_p3))] },
      { k: 'status', label: '状态', type: 'select', opts: cfg.status_options }, { k: 'season', label: '题库季', type: 'multi', opts: cfg.seasons },
      { k: 'bank_status', label: '题库状态', type: 'select', opts: [''].concat(cfg.bank_status_options) }, { k: 'source_kind', label: '来源', type: 'select', opts: ['课件', '题库', '自建'] },
      { k: 'source', label: '来源说明', type: 'text' }, { k: 'story', label: '串题故事', type: 'ref', ref: 'story' }, { k: 'corpus', label: '用到的语料', type: 'refs', ref: 'corpus' }, { k: 'related', label: '相关题（如 Part 3 延伸）', type: 'refs', ref: 'question' }],
    corpus: cfg => [
      { k: 'title', label: '表达 / 词条', type: 'text' }, { k: 'cn', label: '中文意思', type: 'text' }, { k: 'ctype', label: '类型', type: 'select', opts: cfg.corpus_types },
      { k: 'topics', label: '话题', type: 'multi', opts: [...new Set([].concat(cfg.topics_p1, cfg.topics_p2, cfg.topics_p3))], free: true },
      { k: 'functions', label: '用途', type: 'multi', opts: cfg.functions, free: true }, { k: 'source', label: '出处', type: 'text' }, { k: 'question', label: '出自哪道题', type: 'ref', ref: 'question' }],
    story: () => [{ k: 'title', label: '故事名', type: 'text' }, { k: 'summary', label: '一句话概括', type: 'text' }, { k: 'covers', label: '能回答的题', type: 'refs', ref: 'question' }],
    lesson: () => [{ k: 'title', label: '标题', type: 'text' }, { k: 'pages', label: '课件页码范围', type: 'text' }],
    me: () => [{ k: 'title', label: '标题', type: 'text' }],
    writing: cfg => [
      { k: 'title', label: '标题（语料写句型骨架，题目写题干，方法写一句话结论）', type: 'text' }, { k: 'cn', label: '中文说明', type: 'text' },
      { k: 'task', label: '小作文 / 大作文', type: 'select', opts: cfg.writing_tasks }, { k: 'kind', label: '条目类型', type: 'select', opts: cfg.writing_kinds },
      { k: 'genre', label: '图型 / 题型', type: 'combo', opts: [...new Set([].concat(cfg.writing_genres_t1, cfg.writing_genres_t2))] },
      { k: 'functions', label: '功能', type: 'multi', opts: [...new Set([].concat(cfg.writing_functions_t1, cfg.writing_functions_t2))], free: true },
      { k: 'status', label: '掌握状态（方法和语料用前四个，题目用后四个）', type: 'select', opts: [...new Set([].concat(cfg.writing_status_options, cfg.writing_task_status_options))] },
      { k: 'source_kind', label: '来源', type: 'select', opts: cfg.writing_sources }, { k: 'source', label: '来源说明（如 小作文课件 P48）', type: 'text' },
      { k: 'figure', label: '题目配图（课件页码，如 小作文P44；没有就留空）', type: 'text' }, { k: 'order', label: '排序号（小的在前）', type: 'text' },
      { k: 'corpus', label: '用到的语料', type: 'refs', ref: 'writing' }, { k: 'related', label: '相关条目', type: 'refs', ref: 'writing' }],
  };
  const TEMPLATE = {
    question: t => `# ${t}\n\nYou should say:\n- \n\n## 老师参考答案\n\n## 我的答案\n\n### v1 · ${new Date().toISOString().slice(0, 10)}\n\n## 笔记 / 反馈\n`,
    corpus: t => `# ${t}\n\n例句：\n\n用法 / 搭配：\n`,
    story: t => `# ${t}\n\n## 故事全文\n\n## 可替换的细节\n\n## 开头、结尾怎么接不同的题\n`,
    lesson: t => `# ${t}\n\n- `, me: t => `# ${t}\n\n`,
    writing: (t, kind) => kind === '题目' ? `# ${t}\n\n（题目原文）\n\n## 老师范文\n\n## 范文拆解\n\n## 我的提纲\n\n## 我的作文\n\n### v1 · ${new Date().toISOString().slice(0, 10)}\n\n## 笔记 / 反馈\n`
      : kind === '方法' ? `# ${t}\n\n## 要点\n\n## 我的笔记\n`
        : `# ${t}\n\n**骨架**：\n\n**老师原句**：\n\n**怎么用**：\n\n## 我的仿写\n\n## 批改\n`,
  };
  async function renderEditor(type, id, params) {
    const cfg = await config(); const idx = await titles(); const T = Object.fromEntries(idx.map(t => [t.id, t]));
    const it = id ? await get('/api/items/' + type + '/' + encodeURIComponent(id)) : { meta: { title: '', part: type === 'question' ? '2' : undefined, status: type === 'question' ? '未准备' : undefined, source_kind: type === 'question' ? '自建' : undefined, season: type === 'question' ? [cfg.current_season] : undefined }, body: '' };
    if (!id && type === 'writing') { const pr = params || {}; const kind = pr.kind || '语料'; it.meta = { title: '', task: pr.task || cfg.writing_tasks[0], kind, genre: pr.genre || '', functions: [], status: wStatusOpts(cfg, kind)[0], source_kind: '自建', corpus: [], related: [] }; }
    const meta = Object.assign({}, it.meta); const fields = FIELDS[type](cfg);
    if (type === 'writing') markNav('writing', meta.task || '');
    const fieldHtml = f => {
      const v = meta[f.k];
      if (f.type === 'text') return `<input type="text" name="${f.k}" value="${esc(v || '')}">`;
      if (f.type === 'select') return `<select name="${f.k}">${f.opts.map(o => `<option value="${esc(o)}" ${String(v ?? '') === String(o) ? 'selected' : ''}>${esc(o) || '（无）'}</option>`).join('')}</select>`;
      if (f.type === 'combo') return `<input type="text" name="${f.k}" value="${esc(v || '')}" list="dl-${f.k}"><datalist id="dl-${f.k}">${f.opts.map(o => `<option value="${esc(o)}">`).join('')}</datalist>`;
      if (f.type === 'multi') { const arr = Array.isArray(v) ? v : (v ? [v] : []); const all = [...new Set([].concat(f.opts, arr))]; return `<div class="chips" data-multi="${f.k}">${all.map(o => `<button type="button" class="chip ${arr.includes(o) ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}${f.free ? `<button type="button" class="chip" data-add="1">＋ 自定义</button>` : ''}</div>`; }
      if (f.type === 'ref' || f.type === 'refs') { const arr = Array.isArray(v) ? v : (v ? [v] : []); return `<div class="chips" data-ref="${f.k}" data-single="${f.type === 'ref'}" data-rt="${f.ref}">${arr.map(i => `<button type="button" class="chip on" data-v="${esc(i)}">${esc(T[i] ? T[i].title : i)} ✕</button>`).join('')}<button type="button" class="chip" data-pick="1">＋ 选择</button></div>`; }
      return '';
    };
    app.innerHTML = `<form class="edit card"><h2>${id ? '编辑' : '新建'}${TYPE_NAME[type]}</h2>
      ${fields.map(f => `<label>${f.label}</label>${fieldHtml(f)}`).join('')}
      <label>正文（先用鼠标选中文字，再点下面的按钮做标记；同一个按钮再点一次就是取消）</label>
      <div class="fmtbar">
        <div class="fmtrow"><span class="fmtlab">样式</span><button type="button" class="fb" data-fmt="加粗" title="加粗（⌘B）"><b>B</b></button><button type="button" class="fb" data-fmt="下划线" title="下划线（⌘U）"><u>U</u></button><button type="button" class="fb" data-fmt="删除线" title="删除线"><del>S</del></button><button type="button" class="fb wide" data-clear="1" title="去掉选中文字上的所有标记">清除格式</button></div>
        <div class="fmtrow"><span class="fmtlab">高亮</span>${FMT.HL.map(c => `<button type="button" class="sw" data-fmt="${c[0]}" title="${c[0].slice(0, -1)}" style="background:${c[2]}">A</button>`).join('')}</div>
        <div class="fmtrow"><span class="fmtlab">字色</span>${FMT.TC.map(c => `<button type="button" class="sw tc" data-fmt="${c[0]}" title="${c[0].slice(0, -1)}" style="color:${c[2]}">A</button>`).join('')}</div>
      </div>
      <div class="toolbar"><button type="button" class="btn small" id="ins-link">插入引用</button><button type="button" class="btn small" id="ins-ver">加一版答案</button><button type="button" class="btn small" id="ins-note">插入 #笔记</button></div>
      <textarea name="body">${esc(it.body || '')}</textarea>
      <label>预览（保存后显示的样子）</label>
      <div class="preview" id="preview"></div>
      <div class="sticky-actions"><button type="button" class="btn" id="cancel">取消</button>${id ? '<button type="button" class="btn danger" id="del">删除</button>' : ''}<button type="submit" class="btn primary">保存</button></div></form>`;
    const form = $('form.edit'); const ta = form.body;
    if (!id) ta.addEventListener('focus', () => { if (!ta.value.trim()) ta.value = TEMPLATE[type](form.title.value || '标题', form.kind ? form.kind.value : ''); }, { once: true });
    form.querySelectorAll('[data-multi]').forEach(box => box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.add) { const v = prompt('输入自定义标签'); if (v) { const nb = document.createElement('button'); nb.type = 'button'; nb.className = 'chip on'; nb.dataset.v = v; nb.textContent = v; box.insertBefore(nb, b); } return; }
      b.classList.toggle('on');
    }));
    form.querySelectorAll('[data-ref]').forEach(box => box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pick) { pick(box.dataset.rt, t => { if (box.dataset.single === 'true') box.querySelectorAll('.on').forEach(x => x.remove()); if ([...box.querySelectorAll('.on')].some(x => x.dataset.v === t.id)) return; const nb = document.createElement('button'); nb.type = 'button'; nb.className = 'chip on'; nb.dataset.v = t.id; nb.textContent = t.title + ' ✕'; box.insertBefore(nb, b); }); return; }
      b.remove();
    }));
    const pv = $('#preview');
    const preview = () => { pv.innerHTML = ''; const src = ta.value.replace(/^# .+\n?/, ''); if (src.trim()) pv.appendChild(mdEl(src, T)); else pv.innerHTML = '<div class="muted">（还没有内容）</div>'; };
    let pvTimer; ta.addEventListener('input', () => { clearTimeout(pvTimer); pvTimer = setTimeout(preview, 120); });
    preview();
    // 用 insertText 改文字，这样 ⌘Z 可以撤销
    const replaceRange = (start, end, text) => {
      ta.focus(); ta.setSelectionRange(start, end);
      let ok = false; try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
      if (!ok || ta.value.slice(start, start + text.length) !== text) ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      ta.setSelectionRange(start, start + text.length); preview();
    };
    const doFmt = name => { const r = name ? FMT.apply(ta.value, ta.selectionStart, ta.selectionEnd, name) : FMT.clear(ta.value, ta.selectionStart, ta.selectionEnd); if (r.error) return toast(r.error); replaceRange(r.start, r.end, r.text); };
    const bar = form.querySelector('.fmtbar');
    bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
    bar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; doFmt(b.dataset.clear ? null : b.dataset.fmt); });
    ta.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return; const k = e.key.toLowerCase(); if (k === 'b') { e.preventDefault(); doFmt('加粗'); } else if (k === 'u') { e.preventDefault(); doFmt('下划线'); } });
    const insert = s => { const a = ta.selectionStart, z = ta.selectionEnd; ta.value = ta.value.slice(0, a) + s + ta.value.slice(z); ta.selectionStart = ta.selectionEnd = a + s.length; ta.focus(); preview(); };
    $('#ins-link').onclick = () => pick(null, t => insert(`[[${t.id}]]`));
    $('#ins-ver').onclick = () => { const n = (ta.value.match(/^### v(\d+)/gm) || []).length + 1; const pos = ta.value.indexOf('\n## 笔记'); const s = `\n### v${n} · ${new Date().toISOString().slice(0, 10)}\n\n\n`; if (pos > 0) { ta.value = ta.value.slice(0, pos) + s + ta.value.slice(pos); ta.selectionStart = ta.selectionEnd = pos + s.length - 2; ta.focus(); preview(); } else insert(s); };
    $('#ins-note').onclick = () => insert('\n- 📝 我的笔记 #笔记：');
    $('#cancel').onclick = () => history.back();
    if (id) $('#del').onclick = async () => { if (!confirm('删除？（历史里仍可找回）')) return; await post(`/api/items/${type}/${encodeURIComponent(id)}/delete`); TITLES = null; toast('已删除'); location.hash = '/' + { question: 'questions', corpus: 'corpus', story: 'stories', lesson: 'lessons', me: 'lessons', writing: 'writing' }[type]; };
    form.onsubmit = async e => {
      e.preventDefault();
      for (const f of fields) {
        if (f.type === 'text' || f.type === 'select' || f.type === 'combo') { let v = form[f.k].value; if (f.k === 'part' || (f.k === 'order' && v !== '' && !isNaN(+v))) v = +v; meta[f.k] = v; }
        if (f.type === 'multi' || f.type === 'refs') meta[f.k] = [...form.querySelector(`[data-multi="${f.k}"],[data-ref="${f.k}"]`).querySelectorAll('.chip.on')].map(b => b.dataset.v);
        if (f.type === 'ref') { const b = form.querySelector(`[data-ref="${f.k}"] .chip.on`); meta[f.k] = b ? b.dataset.v : ''; }
      }
      if (!meta.title) return toast('标题不能为空');
      let body = ta.value; if (!body.trim()) body = TEMPLATE[type](meta.title, meta.kind);
      try {
        let saved;
        if (id) saved = await post(`/api/items/${type}/${encodeURIComponent(id)}`, { meta, body });
        else saved = await post('/api/items', { type, meta, body });
        TITLES = null; toast('已保存'); location.hash = link(type, saved.meta.id);
      } catch (err) { toast('保存失败：' + err.message); }
    };
  }
  route(/^\/edit\/(\w+)\/(.+)$/, m => renderEditor(m[1], m[2]));
  route(/^\/new\/(\w+)$/, (m, p) => renderEditor(m[1], null, p));

  // ---------- 历史 ----------
  route(/^\/history\/(\w+)\/(.+)$/, async m => {
    const [type, id] = [m[1], m[2]]; const rows = await get(`/api/history/${type}/${encodeURIComponent(id)}`);
    app.innerHTML = `<div class="card hist"><h2>历史版本 <a class="muted" href="${link(type, id)}">返回</a></h2>${rows.map((r, i) => `<div class="v"><div><div>${esc(r.date)}</div><div class="muted">${esc(r.message)}</div></div><div class="row"><button class="btn small" data-view="${r.sha}">查看</button>${i > 0 ? `<button class="btn small" data-restore="${r.sha}">恢复</button>` : '<span class="badge">当前</span>'}</div></div>`).join('') || '<div class="empty">没有历史</div>'}</div><div id="view"></div>`;
    app.querySelectorAll('[data-view]').forEach(b => b.onclick = async () => { const v = await get(`/api/history/${type}/${encodeURIComponent(id)}?sha=${b.dataset.view}`); $('#view').innerHTML = `<div class="card"><h2>${esc(v.meta.title || '')} <span class="muted">@ ${b.dataset.view.slice(0, 7)}</span></h2><pre class="wrap">${esc(v.body)}</pre></div>`; $('#view').scrollIntoView({ behavior: 'smooth' }); });
    app.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => { if (!confirm('恢复到这个版本？当前内容会作为一条新历史保留。')) return; await post(`/api/history/${type}/${encodeURIComponent(id)}/restore`, { sha: b.dataset.restore }); toast('已恢复'); location.hash = link(type, id); });
  });

  // ---------- 设置 ----------
  route(/^\/settings$/, async () => {
    const [info, cfg] = await Promise.all([get('/api/info'), config()]);
    if (window.IELTS_STATIC) {
      app.innerHTML = `<div class="card"><h2>手机版（只读）</h2><p class="muted">这是加密发布的只读版本，内容更新于 ${esc(info.built || '')}。编辑在电脑上的本地站完成后，双击“发布雅思口语”即可同步到这里。</p><p class="muted">当前题库季：<b>${esc(cfg.current_season)}</b></p><div style="margin-top:12px"><button class="btn" id="logout">退出并清除本机密钥</button></div></div>`;
      $('#logout').onclick = async () => { await post('/api/logout'); AUTH = null; go(); };
      return;
    }
    app.innerHTML = `<div class="card"><h2>手机访问</h2><p class="muted">手机连到和这台电脑同一个 Wi‑Fi，扫码或输入地址。打开后用 Safari 的“添加到主屏幕”，就像一个 App。</p>
        ${info.urls.map(u => `<div><a href="${u}">${u}</a></div>`).join('')}<div class="qr" id="qr"></div></div>
      <div class="card"><h2>题库季</h2><p class="muted">当前：<b>${esc(cfg.current_season)}</b>。换季时在这里新建一季，再去“导入题库”。</p>
        <div class="row"><input type="text" id="season" placeholder="如 2027-01~04" style="flex:1;border:1px solid var(--line);border-radius:8px;padding:8px"><button class="btn" id="add-season">新建并设为当前</button></div>
        <div class="chips" style="margin-top:8px">${cfg.seasons.map(s => `<span class="chip ${s === cfg.current_season ? 'on' : ''}">${esc(s)}</span>`).join('')}</div></div>
      <div class="card"><h2>导入题库</h2><p class="muted">把机构公众号或网页上的题库文字整段复制进来（Part 1 话题 + 问句、Part 2 Describe 题 + You should say）。已有的同题会标成“保留题”并加上本季，新题自动建档。</p>
        <select id="imp-season" class="inline-status">${cfg.seasons.map(s => `<option ${s === cfg.current_season ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <textarea id="imp" style="width:100%;min-height:160px;margin-top:8px;border:1px solid var(--line);border-radius:8px;padding:8px" placeholder="Part 1\nWork or study\nDo you work or are you a student?\n...\nPart 2\nDescribe a person who ...\nYou should say: ...\n"></textarea>
        <div class="row" style="margin-top:8px"><button class="btn" id="imp-prev">预览</button><button class="btn primary" id="imp-go" disabled>导入</button></div><div id="imp-out"></div></div>
      <div class="card"><h2>备份</h2><p class="muted">所有内容都是文本文件，保存在 <code>ielts-site/content/</code>，每次保存自动留历史。这里可以把全部内容打包下载一份。</p><a class="btn" href="/api/export">下载备份 zip</a></div>
      <div class="card"><h2>密码</h2><div class="row"><input type="password" id="pw-old" placeholder="原密码" style="border:1px solid var(--line);border-radius:8px;padding:8px"><input type="password" id="pw-new" placeholder="新密码" style="border:1px solid var(--line);border-radius:8px;padding:8px"><button class="btn" id="pw-go">修改</button></div>
        <div style="margin-top:12px"><button class="btn" id="logout">退出登录</button></div></div>`;
    if (info.urls[0] && window.qrcode) { try { const q = qrcode(0, 'M'); q.addData(info.urls[info.urls.length - 1]); q.make(); $('#qr').innerHTML = q.createImgTag(5, 8); } catch (e) { } }
    $('#add-season').onclick = async () => { const s = $('#season').value.trim(); if (!s) return; const seasons = cfg.seasons.includes(s) ? cfg.seasons : cfg.seasons.concat([s]); await post('/api/config', { seasons, current_season: s }); CFG = null; toast('已更新'); go(); };
    let preview = null;
    $('#imp-prev').onclick = async () => { const r = await post('/api/import/bank', { text: $('#imp').value, preview: true }); preview = r.items; $('#imp-out').innerHTML = `<p class="muted">识别到 ${r.items.length} 道题（P1 ${r.items.filter(i => i.part === 1).length} / P2 ${r.items.filter(i => i.part === 2).length} / P3 ${r.items.filter(i => i.part === 3).length}）</p><pre class="wrap">${esc(r.items.map(i => `P${i.part} [${i.topic}] ${i.title}${i.cue.length ? '\n   ' + i.cue.join(' | ') : ''}`).join('\n'))}</pre>`; $('#imp-go').disabled = !r.items.length; };
    $('#imp-go').onclick = async () => { const r = await post('/api/import/bank', { text: $('#imp').value, season: $('#imp-season').value }); TITLES = null; $('#imp-out').innerHTML = `<p>新建 ${r.created.length} 道，标为保留题 ${r.kept.length} 道。</p>`; toast('导入完成'); };
    $('#pw-go').onclick = async () => { try { await post('/api/password', { old: $('#pw-old').value, new: $('#pw-new').value }); toast('密码已修改'); } catch (e) { toast(e.message); } };
    $('#logout').onclick = async () => { await post('/api/logout'); AUTH = null; go(); };
  });

  // 通用 #/item/<id>：按索引解析类型
  route(/^\/item\/(.+)$/, async m => { const idx = await titles(); const t = idx.find(x => x.id === m[1]); if (t) location.replace(link(t.type, t.id)); else app.innerHTML = '<div class="empty">找不到这个条目</div>'; });

  go();
})();
