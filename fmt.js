// 文字标记：{名字:文字}。例：{黄底:重点}、{红字:易错}、{加粗:..}、{下划线:..}、{删除线:..}
// 颜色只在这里定义一处：编辑工具栏、电脑站和手机版显示都读这张表。
(function (root) {
  'use strict';
  // [名字, class 后缀, 颜色]
  const HL = [
    ['黄底', 'yellow', '#ffee58'],
    ['奶黄底', 'cream', '#fff3bf'],
    ['蜜桃底', 'peach', '#ffdcc4'],
    ['珊瑚底', 'coral', '#ffc9c2'],
    ['樱粉底', 'pink', '#ffd6e4'],
    ['丁香底', 'lilac', '#f0d4f7'],
    ['香芋底', 'taro', '#e0d7ff'],
    ['天蓝底', 'sky', '#cfe6ff'],
    ['海盐底', 'salt', '#c8f0f0'],
    ['薄荷底', 'mint', '#c9f2dc'],
    ['抹茶底', 'matcha', '#dcecbd'],
  ];
  const TC = [
    ['红字', 'red', '#e02424'],
    ['玫粉字', 'rose', '#e2558f'],
    ['珊瑚字', 'coral', '#ee6a58'],
    ['蜜橘字', 'orange', '#e98225'],
    ['焦糖字', 'caramel', '#bf8526'],
    ['抹茶字', 'matcha', '#76a038'],
    ['薄荷字', 'mint', '#27a87b'],
    ['湖蓝字', 'teal', '#1f9fb2'],
    ['天蓝字', 'sky', '#3f88e0'],
    ['香芋字', 'taro', '#8367d6'],
    ['丁香字', 'lilac', '#b25bc6'],
    ['豆沙字', 'bean', '#c0687a'],
  ];
  const STYLES = { '加粗': 'strong', '下划线': 'u', '删除线': 'del' };
  const MAP = {};
  HL.forEach(c => { MAP[c[0]] = { kind: 'hl', open: `<mark class="hl hl-${c[1]}">`, close: '</mark>' }; });
  TC.forEach(c => { MAP[c[0]] = { kind: 'tc', open: `<span class="tc tc-${c[1]}">`, close: '</span>' }; });
  Object.keys(STYLES).forEach(n => { MAP[n] = { kind: n, open: `<${STYLES[n]}>`, close: `</${STYLES[n]}>` }; });

  // 最内层的一个标记（里面不再有花括号，也不跨行）
  const RE = /\{([\u4e00-\u9fff]{1,5})[:：]([^{}\n]*)\}/g;
  const kindOf = name => (MAP[name] ? MAP[name].kind : null);

  function replaceAll(src, fn) {
    for (let i = 0; i < 8; i++) {
      const next = src.replace(RE, (m, name, inner) => (MAP[name] ? fn(name, inner) : m));
      if (next === src) break;
      src = next;
    }
    return src;
  }
  // 显示用：标记 -> HTML
  const toHtml = src => (src.indexOf('{') < 0 ? src : replaceAll(src, (name, inner) => MAP[name].open + inner + MAP[name].close));
  // 摘要/搜索用：去掉标记只留文字
  const strip = src => (!src || src.indexOf('{') < 0 ? (src || '') : replaceAll(src, (name, inner) => inner));

  function css() {
    return HL.map(c => `.hl-${c[1]}{background:${c[2]}}`).join('') + TC.map(c => `.tc-${c[1]}{color:${c[2]}}`).join('');
  }

  // ---------- 编辑：都是纯函数，返回 {start,end,text} 表示把 [start,end) 换成 text ----------
  function balanced(s) {
    let d = 0;
    for (const ch of s) { if (ch === '{') d++; else if (ch === '}') { d--; if (d < 0) return false; } }
    return d === 0;
  }
  // s 整段正好是一个标记 {名:里面} 时返回 {name, inner}
  function whole(s) {
    const m = /^\{([\u4e00-\u9fff]{1,5})[:：]/.exec(s);
    if (!m || !MAP[m[1]] || s[s.length - 1] !== '}') return null;
    const inner = s.slice(m[0].length, -1);
    return balanced(inner) ? { name: m[1], inner } : null;
  }
  // 给一段文字加上 name；同类标记已存在时：同名则取消，不同名则换掉
  function setMark(core, name) {
    const w = whole(core);
    if (!w) return `{${name}:${core}}`;
    if (kindOf(w.name) === kindOf(name)) return w.name === name ? w.inner : `{${name}:${w.inner}}`;
    const inner = setMark(w.inner, name);
    return `{${w.name}:${inner}}`;
  }
  // 行首的列表符号、引用、标题记号不包进标记里
  function lineParts(line, atLineStart) {
    const m = (atLineStart ? /^(\s*(?:(?:[-*+]|\d+\.)\s+|>\s*|#{1,6}\s+)?)([\s\S]*?)(\s*)$/ : /^(\s*)([\s\S]*?)(\s*)$/).exec(line);
    return [m[1], m[2], m[3]];
  }
  function trimRange(v, a, z) {
    while (a < z && /\s/.test(v[a])) a++;
    while (z > a && /\s/.test(v[z - 1])) z--;
    return [a, z];
  }
  // 选的是标记里面的文字时，把外面一圈圈标记也算进来
  function expand(v, a, z) {
    for (;;) {
      const m = /\{([\u4e00-\u9fff]{1,5})[:：]$/.exec(v.slice(Math.max(0, a - 8), a));
      if (!m || !MAP[m[1]] || v[z] !== '}') break;
      a -= m[0].length; z += 1;
    }
    return [a, z];
  }
  const HALF = '选中的范围切到了已有标记的一半，请重新选';
  // 引用 [[..]] 和课件页码 [P12] 只选了一半时，自动扩到整个
  function snap(v, a, z) {
    const from = v.lastIndexOf('\n', a - 1) + 1; let to = v.indexOf('\n', z); if (to < 0) to = v.length;
    const re = /\[\[[^\]\n]*\]\]|\[P\d+(?:[–\-]\d+)?\]/g; let m;
    const seg = v.slice(from, to);
    while ((m = re.exec(seg))) {
      const s = from + m.index, e = s + m[0].length;
      if (s < a && a < e) a = s;
      if (s < z && z < e) z = e;
    }
    return [a, z];
  }
  // 选区的一端落在 "{黄底:" 这种标记头的中间
  function cutsHeader(v, a, z) {
    const re = /\{([\u4e00-\u9fff]{1,5})[:：]/g; let m;
    while ((m = re.exec(v))) {
      if (!MAP[m[1]]) continue;
      const s = m.index, e = s + m[0].length;
      if ((s < a && a < e) || (s < z && z < e)) return true;
      if (s > z) break;
    }
    return false;
  }
  function prepare(v, a, z, emptyMsg) {
    [a, z] = trimRange(v, a, z);
    if (a >= z) return { error: emptyMsg };
    [a, z] = snap(v, a, z);
    if (cutsHeader(v, a, z) || !balanced(v.slice(a, z))) return { error: HALF };
    if (v.slice(a, z).indexOf('\n') < 0) [a, z] = expand(v, a, z);
    return { a, z };
  }
  // 代码块围栏、表格行、分隔线不加标记
  const SKIP = /^\s*(?:```|~~~|\||(?:-{3,}|\*{3,}|_{3,})\s*$)/;
  function apply(v, a, z, name) {
    if (!MAP[name]) return { error: '没有这个格式' };
    const p = prepare(v, a, z, '先用鼠标选中要标记的文字'); if (p.error) return p;
    a = p.a; z = p.z;
    // 选区前面这一行只有空格时，算从行首开始（缩进的列表行）
    const first = /^[ \t]*$/.test(v.slice(v.lastIndexOf('\n', a - 1) + 1, a));
    const lines = v.slice(a, z).split('\n');
    const out = lines.map((ln, i) => {
      const lineStart = i > 0 || first;
      if (lineStart && SKIP.test(ln)) return ln;
      const [pre, core, suf] = lineParts(ln, lineStart);
      if (!core || !balanced(core)) return ln;
      return pre + setMark(core, name) + suf;
    });
    const text = out.join('\n');
    if (text === v.slice(a, z)) return { error: '这几行不能加标记（代码块、表格或分隔线）' };
    return { start: a, end: z, text };
  }
  function clear(v, a, z) {
    const p = prepare(v, a, z, '先用鼠标选中要清除格式的文字'); if (p.error) return p;
    a = p.a; z = p.z;
    const text = strip(v.slice(a, z)).replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/~~([^~\n]+)~~/g, '$1');
    if (text === v.slice(a, z)) return { error: '这段文字本身没有标记。要去掉颜色，请把带颜色的那一整段选上' };
    return { start: a, end: z, text };
  }

  root.IELTS_FMT = { HL, TC, STYLES, toHtml, strip, css, apply, clear, kindOf, names: Object.keys(MAP) };
  if (typeof document !== 'undefined') {
    const st = document.createElement('style'); st.textContent = css(); document.head.appendChild(st);
  }
})(typeof window !== 'undefined' ? window : globalThis);
