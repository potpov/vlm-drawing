const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, html = '') => Object.assign(document.createElement(tag), attrs, html ? { innerHTML: html } : {});
const IMG = 'static/img';
const NS = 'http://www.w3.org/2000/svg';
const INK = { out: '#1f4fc4', target: '#239b3a', ref: '#c2c2c2', black: '#1d1d1d' };

/* ---------- header links ---------- */
for (const [k, url] of Object.entries(LINKS)) {
  const b = $(`#btn-${k}`);
  if (url) { b.href = url; b.target = '_blank'; b.rel = 'noopener'; b.classList.remove('disabled'); b.removeAttribute('data-tip'); }
  else b.addEventListener('click', e => e.preventDefault());
}
// Opened from a folder (file://), there is no web server to find a page from a short link ("space", "folder/"):
// point such links at the page's file.
if (location.protocol === 'file:') document.querySelectorAll('a[href]:not([href*=":"]):not([href^="#"])').forEach(a => {
  const h = a.getAttribute('href');
  if (h.endsWith('/')) a.href = h + 'index.html'; else if (!/\.\w+$/.test(h)) a.href = h + '.html';
});

/* ---------- drawing ---------- */
const parseCmd = s => {
  const strokes = []; let cur = null;
  const t = (s || '').match(/[ML]|-?\d*\.?\d+/g) || [];
  for (let i = 0; i < t.length;) {
    const c = t[i++];
    if (c !== 'M' && c !== 'L') continue;
    const p = [+t[i++], +t[i++]];
    if (c === 'M' || !cur) strokes.push(cur = [p]); else cur.push(p);
  }
  return strokes;
};
const bboxOf = strokes => {
  const pts = strokes.flat(); if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const node = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
// own frame for drawings without a canvas (centred on their bounding box, as the scorer does)
function ownView(strokes, square = true) {
  const b = bboxOf(strokes); if (!b) return [0, 0, 100, 100];
  let w = b[2] - b[0], h = b[3] - b[1]; const m = Math.max(w, h) * 0.1 + 2;
  if (square) w = h = Math.max(w, h);
  return [(b[0] + b[2] - w) / 2 - m, (b[1] + b[3] - h) / 2 - m, w + 2 * m, h + 2 * m];
}
/** Builds an SVG panel. layers: [{cmd, color, animate}]; returns {svg, paths (to animate), size} */
function panel({ canvas, view, input, layers = [], refInput = false }) {
  const parsed = layers.map(l => ({ ...l, strokes: parseCmd(l.cmd) }));
  let vb = view ? [view[0], view[1], view[2], view[2]] : null;
  if (!vb) vb = ownView(parsed.flatMap(l => l.strokes));
  const svg = node('svg', { viewBox: vb.join(' '), preserveAspectRatio: 'xMidYMid meet' });
  const w = Math.max(vb[2], vb[3]) * 0.011, anim = [];
  if (input?.png) svg.appendChild(node('image', { href: `${IMG}/samples/${input.png}`, x: 0, y: 0, width: 504, height: 504, opacity: refInput ? 0.3 : 1 }));
  if (input?.strokes) input.strokes.forEach(([cmd, color]) => draw(svg, parseCmd(cmd), refInput ? INK.ref : (color === '#000000' ? INK.black : color), w));
  parsed.forEach(l => { const ps = draw(svg, l.strokes, l.color, w * (l.thick || 1)); if (l.animate) anim.push(...ps); });
  return { svg, paths: anim, size: Math.max(vb[2], vb[3]) };
}
function draw(svg, strokes, color, w) {
  return strokes.map(pts => {
    if (pts.length === 1) pts = [pts[0], pts[0]];
    const p = node('path', { d: 'M' + pts.map(q => q.join(' ')).join(' L'), fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    svg.appendChild(p); return p;
  });
}
function hide(paths) { paths.forEach(p => { const L = p.getTotalLength() + 1; p.style.strokeDasharray = L; p.style.strokeDashoffset = L; }); }
async function play(paths, size, alive, maxMs = 2600) {
  if (!paths.length) return;
  hide(paths);
  const lens = paths.map(p => p.getTotalLength() + 1), total = lens.reduce((a, b) => a + b, 0);
  const T = Math.min(maxMs, Math.max(500, total / size * 420));
  for (let i = 0; i < paths.length; i++) {
    if (!alive()) return;
    await paths[i].animate([{ strokeDashoffset: lens[i] }, { strokeDashoffset: 0 }],
      { duration: Math.max(25, T * lens[i] / total), fill: 'forwards', easing: 'linear' }).finished;
  }
}
const canvasBox = (content, cls = '') => { const c = el('div', { className: 'canvas ' + cls }); if (content) c.appendChild(content); return c; };

/* ---------- benchmark viewer ---------- */
const BENCH_MODELS = ['gemma3-27b', 'qwen3-32b', 'qwen35-27b', 'claude-opus-5'];
const art = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
const shapes = x => x.replace(/ in (increasing|decreasing) size order from (\w+) to (\w+)/, (_, d, a, b) => `, ${d === 'increasing' ? 'growing' : 'shrinking'} ${a} to ${b}`)
  .replace(' inside of ', ' inside ').replace(/ of the image$/, '');
const WHAT = {
  'complex-figure': () => 'Copy the input figure.',
  'shape-completion': () => 'Draw the missing edge of the polygon.',
  'shape-arrangement': s => { const [shape, side, , ref] = s.short.split(' '); return `Draw ${art(shape)} ${side} of the ${ref}.`; },
  'sketch-completion': s => `Complete the sketch of ${art(s.short)}.`,
  'sketch-completion-points': s => `Complete the sketch of ${art(s.short)}, given the coordinates of the partial sketch in the prompt.`,
  'draw-objects': s => `Draw ${art(s.short)}.`,
  'text-shapes': s => `Draw ${art(shapes(s.short))}.`,
  'functions': s => `Plot ${s.short}.`,
};
const bm = { t: 0, s: 0, token: 0 };
const START_DELAY = 1200; // let the viewer read the input before the drawing starts
BENCH.forEach((t, i) => $('#bm-tasks').appendChild(el('button', { className: 'bm-task', onclick: () => renderBench(i, 0) }, t.name.replace(' w/ ', ' w/\u00a0'))).dataset.i = i);   // “w/ Points” stays together
function renderBench(ti, si) {
  const t = BENCH[ti], list = SAMPLES.bench[t.id]; si = (si + list.length) % list.length;
  Object.assign(bm, { t: ti, s: si }); const s = list[si], token = ++bm.token, alive = () => token === bm.token;
  document.querySelectorAll('.bm-task').forEach(b => b.classList.toggle('on', +b.dataset.i === ti));
  $('#bm-what').textContent = WHAT[t.id](s);
  const grid = $('#bm-models'); grid.innerHTML = '';
  BENCH_MODELS.forEach(m => {
    const o = s.out[m], card = el('div', { className: 'bm-card' });
    let c;
    if (o?.parsed) {
      const p = panel({ canvas: s.canvas, view: s.view, input: s.input, refInput: t.id === 'complex-figure', layers: [{ cmd: o.cmd, color: INK.out, animate: true }] });
      c = canvasBox(p.svg); hide(p.paths); setTimeout(() => alive() && play(p.paths, p.size, alive), START_DELAY);
    } else c = canvasBox(el('div', { className: 'empty-draw' }, 'no valid drawing'));
    card.append(c, el('div', { className: 'name' }, MODELS[m].name)); grid.appendChild(card);
  });
  const d = $('#bm-dots'); d.innerHTML = '';   // one dot per sample of the task
  list.forEach((_, k) => d.appendChild(el('button', { className: k === si ? 'on' : '', title: `Example ${k + 1}`, onclick: () => renderBench(ti, k) })));
}
$('#bm-prev').onclick = () => renderBench(bm.t, bm.s - 1);
$('#bm-next').onclick = () => renderBench(bm.t, bm.s + 1);
renderBench(0, 0);
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { renderBench(bm.t, bm.s); o.disconnect(); } }, { threshold: .25 }).observe($('#bm-models'));

/* ---------- our tasks in a small task space: the benchmark's here, the training set's below ---------- */
// Each task pulses at its place in the task space, with a line from it to its name; hovering a task shows an example.
// Tasks at the same place sit side by side, each with its own lane up to its name. A column's names are stacked so that
// no two of its lines cross, on the side asked for if there is room, and the stack moves up until it keeps clear of the
// names, lines and marks already placed (the most crowded column is placed first).
// the small task space's frame: the three named levels of each axis, in the viewer's coordinates
function spaceFrame(fig, label) {
  const W = 560, H = 420, L = 78, R = 14, T = 12, B = 46, PW = W - L - R, PH = H - T - B;
  const X = x => L + (x - 8 / 15) / 5 * PW, Y = y => T + (5.5 - y) / 5 * PH;   // the viewer's frame
  const add = (parent, tag, attrs = {}, text) => { const e = node(tag, attrs); if (text != null) e.textContent = text; parent.appendChild(e); return e; };
  const svg = add(fig, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label }), defs = add(svg, 'defs');
  // the frame: the three named levels of each axis
  [[1, 'Memory'], [3, 'Perceptually-guided'], [5, 'Perception']].forEach(([v, n]) => {
    add(svg, 'line', { x1: X(v), x2: X(v), y1: T, y2: T + PH, class: 'grid' });
    add(svg, 'text', { x: X(v), y: T + PH + 16, 'text-anchor': 'middle', class: 'ax' }, n); });
  [[1, 'Preserve'], [3, 'Reframe'], [5, 'Invent']].forEach(([v, n]) => {
    add(svg, 'line', { x1: L, x2: L + PW, y1: Y(v), y2: Y(v), class: 'grid' });
    add(svg, 'text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'ax' }, n); });
  add(svg, 'path', { d: `M${L} ${T}V${T + PH}H${L + PW}`, class: 'axis' });
  add(svg, 'text', { x: L + PW / 2, y: H - 6, 'text-anchor': 'middle', class: 'ax-title' }, 'Source of content');
  add(svg, 'text', { x: 13, y: T + PH / 2, 'text-anchor': 'middle', class: 'ax-title', transform: `rotate(-90 13 ${T + PH / 2})` }, 'Transformation');
  return { svg, defs, add, X, Y, W, L, T, PW };
}
function miniSpace(fig, items, { label, color, mark, side = 'right', nudge = {}, lane = {}, example }) {
  const { svg, defs, add, X, Y, W, L, T } = spaceFrame(fig, label), r = 7, STEP = 22;
  // the marks, and their names (measured, to place them)
  const pts = items.map((t, i) => ({ t, i, x: X(t.pos[0]) + (nudge[t.id] || 0), y: Y(t.pos[1]) }));
  pts.forEach(p => {
    p.lane = p.x + (lane[p.t.id] || 0);
    p.el = add(svg, 'g', { class: 'bm-call', tabindex: 0, role: 'button', 'aria-label': p.t.name, style: `--c:${color}` });
    p.line = add(p.el, 'path', { class: 'lead-line' }); p.hit = add(p.el, 'rect', { class: 'hit' });
    p.name = add(p.el, 'text', { class: 'name' }, p.t.name); p.w = p.name.getComputedTextLength();
    add(p.el, 'circle', { cx: p.x, cy: p.y, r, class: 'ring', style: `animation-delay:${(p.i * .33).toFixed(2)}s` });
    mark(p.el, p.x, p.y, r, defs);
  });
  // place the names; again once the page's font has loaded, since their widths change
  const cols = []; pts.forEach(p => { let c = cols.find(c => c.x === p.t.pos[0]); if (!c) cols.push(c = { x: p.t.pos[0], ps: [] }); c.ps.push(p); });
  cols.sort((a, b) => b.ps.length - a.ps.length);
  const layout = () => {
    pts.forEach(p => p.w = p.name.getComputedTextLength());
    const names = [], lines = [], marks = pts.map(p => [p.x - r, p.y - r, p.x + r, p.y + r]);
    const hits = (b, list, pad) => list.some(q => b[0] - pad < q[2] && b[2] + pad > q[0] && b[1] - pad < q[3] && b[3] + pad > q[1]);
    const clash = rows => rows.some(q => hits(q.box, names, 6) || hits(q.box, lines, 6) || hits(q.box, marks, 4) || hits(q.lane, names, 4));
    cols.forEach(({ ps }) => {
      ps.sort((a, b) => a.lane - b.lane);
      const lo = ps[0].lane, hi = ps[ps.length - 1].lane, wide = Math.max(...ps.map(p => p.w));
      let s = side; if (s === 'right' && hi + 12 + wide > W - 4) s = 'left'; else if (s === 'left' && lo - 12 - wide < L + 4) s = 'right';
      const order = s === 'right' ? ps : [...ps].reverse(), lx = s === 'right' ? hi + 12 : lo - 12;   // the top name: the far lane
      const at = base => order.map((p, k) => { const y = base - (order.length - 1 - k) * STEP;
        return { p, y, x: lx, anchor: s === 'right' ? 'start' : 'end', box: s === 'right' ? [lx, y - 10, lx + p.w, y + 3] : [lx - p.w, y - 10, lx, y + 3],
          lane: [p.lane - 1, y - 4, p.lane + 1, p.y] }; });
      let base = Math.min(...ps.map(p => p.y)) - 32, rows = at(base);
      if (clash(rows) && ps.length === 1) {   // a lone name with no room beside its lane sits on top of the lane instead
        const p = ps[0], x = Math.min(W - 4, p.lane + 20), y = base, top = [{ p, y, x, anchor: 'end', on: true, box: [x - p.w, y - 10, x, y + 3], lane: [p.lane - 1, y + 4, p.lane + 1, p.y] }];
        if (!clash(top)) rows = top;
      }
      while (base > T + 40 && clash(rows)) rows = at(base -= STEP);
      rows.forEach(({ p, y, x, anchor, on, box, lane }) => {
        p.name.setAttribute('x', x); p.name.setAttribute('y', y); p.name.setAttribute('text-anchor', anchor);
        const end = anchor === 'start' ? x - 4 : x + 4;
        p.line.setAttribute('d', on ? `M${p.x} ${p.y - r - 2}V${y + 4}` : p.lane === p.x ? `M${p.x} ${p.y - r - 2}V${y - 4}H${end}`
          : `M${p.x + Math.sign(p.lane - p.x) * (r + 2)} ${p.y}H${p.lane}V${y - 4}H${end}`);
        names.push(box); lines.push(lane);
      });
    });
    pts.forEach(p => { const b = p.name.getBBox();   // each name's hover area, a little larger than the name
      Object.entries({ x: b.x - 6, y: b.y - 4, width: b.width + 12, height: b.height + 8 }).forEach(([k, v]) => p.hit.setAttribute(k, v)); });
  };
  layout(); if (document.fonts) document.fonts.ready.then(layout);
  // the example, in the empty top of the map
  const pop = el('div', { className: 'bm-pop' }); pop.setAttribute('aria-hidden', 'true'); fig.appendChild(pop);
  let on = null;
  const show = p => {
    on = p; fig.classList.add('hovering'); pts.forEach(q => q.el.classList.toggle('on', q === p));
    pop.replaceChildren(example(p.t), el('div', { className: 'pop-txt' }, `<b>${p.t.name}</b><span>${p.t.desc}</span>`));
    const k = fig.clientWidth / W;
    pop.style.left = Math.max(0, Math.min(fig.clientWidth - pop.offsetWidth, p.x * k - pop.offsetWidth / 2)) + 'px';
    pop.classList.add('show');
  };
  const hide = p => { if (on !== p) return; on = null; fig.classList.remove('hovering'); pts.forEach(q => q.el.classList.remove('on')); pop.classList.remove('show'); };
  pts.forEach(p => {
    p.el.addEventListener('pointerenter', e => e.pointerType !== 'touch' && show(p));
    p.el.addEventListener('pointerleave', e => e.pointerType !== 'touch' && hide(p));
    p.el.addEventListener('click', () => { if (miniInput.touch) on === p ? hide(p) : show(p); });
    p.el.addEventListener('focus', () => miniInput.keys && show(p)); p.el.addEventListener('blur', () => hide(p));
  });
}
// how the last interaction came: a tap shows or hides an example, Tab shows it
const miniInput = { touch: false, keys: false };
addEventListener('pointerdown', e => { miniInput.touch = e.pointerType === 'touch'; miniInput.keys = false; }, true);
addEventListener('keydown', () => miniInput.keys = true, true);

miniSpace($('#bm-map'), BENCH, {
  label: 'Our benchmark tasks in the task space', color: '#215bc5', side: 'right',
  nudge: { 'draw-objects': -12, 'functions': 12, 'sketch-completion': -12, 'sketch-completion-points': 12 },
  lane: { 'shape-completion': 24 },   // beside the tasks above it
  mark: (g, x, y, r) => { g.appendChild(node('circle', { cx: x, cy: y, r, fill: '#215bc5', stroke: '#215bc5', 'stroke-width': 1.6 }));
    g.appendChild(node('circle', { cx: x, cy: y, r: r * .66, fill: 'none', stroke: '#fff', 'stroke-width': 1.2 })); },
  example: t => { const s = SAMPLES.bench[t.id][0];   // what the model is given
    return canvasBox(s.input ? panel({ canvas: s.canvas, view: s.view, input: s.input }).svg : el('div', { className: 'empty-draw' }, 'no input image')); },
});

/* ---------- the drawing format: a pen moves to the first point (M), then draws a line to each next one (L) ---------- */
function penDemo(fig) {
  const S = [40, 40], P = [[110, 380], [400, 140], [380, 420]], N = 504;   // canvas coordinates, as in the benchmark
  const X0 = 52, Y0 = 46, K = 232 / N, at = ([x, y]) => [X0 + x * K, Y0 + y * K];
  const add = (p, tag, attrs = {}, text) => { const e = node(tag, attrs); if (text != null) e.textContent = text; p.appendChild(e); return e; };
  const d = P.map((q, i) => `${i ? 'L' : 'M'} ${q.join(' ')}`);
  const svg = add(fig, 'svg', { viewBox: '0 0 336 290', role: 'img', 'aria-label': `A pen moves to (${P[0]}) without drawing, then draws straight lines through the next points: <path d="${d.join(' ')}"/>` });
  const code = add(svg, 'text', { x: 168, y: 20, 'text-anchor': 'middle', class: 'pd-code' });
  add(code, 'tspan', {}, '<path d="');
  const parts = d.map((c, i) => { if (i) add(code, 'tspan', {}, ' '); return add(code, 'tspan', { class: i ? 'l' : 'm' }, c); });
  add(code, 'tspan', {}, '"/>');
  add(svg, 'rect', { x: X0, y: Y0, width: N * K, height: N * K, rx: 6, class: 'pd-canvas' });
  const s = at(S), q = P.map(at);
  const move = add(svg, 'line', { x1: s[0], y1: s[1], x2: s[0], y2: s[1], class: 'pd-move' });
  const segs = q.slice(1).map((b, i) => { const a = q[i], e = add(svg, 'line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'pd-line' });
    return { a, b, e, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; });
  const LBL = [[-8, 'end'], [8, 'start'], [8, 'start']];
  const pts = q.map((p, i) => { const g = add(svg, 'g', { class: 'pd-pt' });
    add(g, 'circle', { cx: p[0], cy: p[1], r: 3.2 }); add(g, 'text', { x: p[0] + LBL[i][0], y: p[1] + 4, 'text-anchor': LBL[i][1] }, `(${P[i].join(', ')})`); return g; });
  const pen = add(svg, 'g', { class: 'pd-pen' });   // a pencil, its tip at the origin
  add(pen, 'path', { d: 'M0 0L3.9-8.9L21.5-26.5L26.5-21.5L8.9-3.9Z', class: 'body' }); add(pen, 'path', { d: 'M0 0L1.7-3.9L3.9-1.7Z', class: 'tip' });
  const T = [[500, 1100], [1900, 1200], [3400, 1200]], END = 4600, FADE = 6000, LOOP = 6700;   // [start, duration] of M and of each L
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const state = t => {   // t in ms within one loop
    const u = ([t0, dur]) => Math.max(0, Math.min(1, (t - t0) / dur)), ease = x => x < .5 ? 2 * x * x : 1 - (1 - x) ** 2 * 2;
    const k = T.map(x => ease(u(x))), fade = 1 - u([FADE, 500]);
    const cur = k.findLastIndex(x => x > 0), i = Math.max(0, cur);
    const p = i === 0 ? mix(s, q[0], k[0]) : mix(segs[i - 1].a, segs[i - 1].b, k[i]);
    pen.setAttribute('transform', `translate(${p[0]} ${p[1]})`); pen.style.opacity = fade;
    const m = mix(s, q[0], k[0]); move.setAttribute('x2', m[0]); move.setAttribute('y2', m[1]); move.style.opacity = k[0] > 0 ? .9 * fade : 0;
    segs.forEach((g, j) => { g.e.style.strokeDasharray = g.len; g.e.style.strokeDashoffset = g.len * (1 - k[j + 1]); g.e.style.opacity = k[j + 1] > 0 ? fade : 0; });
    pts.forEach((g, j) => g.style.opacity = (k[j] >= 1 ? 1 : 0) * fade);
    parts.forEach((e, j) => e.classList.toggle('on', cur === j && t < END));
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { state(END + 500); return; }
  let t0 = null, run = false;
  const frame = now => { if (!run) { t0 = null; return; } if (t0 == null) t0 = now; state((now - t0) % LOOP); requestAnimationFrame(frame); };
  state(0);
  new IntersectionObserver(([e]) => { const was = run; run = e.isIntersecting; if (run && !was) requestAnimationFrame(frame); }, { threshold: .3 }).observe(fig);
}
penDemo($('#pen-demo'));

/* ---------- training explorer ---------- */
const LEAD = { colorcopy: 'colored_curves_copy:26' };  // the example a task opens with
const lead = (list, id) => [...list.filter(x => x.id === id), ...list.filter(x => x.id !== id)];
const nav = $('#train-nav'), stage = $('#train-stage');
const flatTasks = TRAIN.flatMap(f => f.tasks.map(t => ({ ...t, family: f.family, color: f.color,
  items: [...lead(SAMPLES.train[t.id] || [], LEAD[t.id]).map(x => ({ kind: 'svg', ...x })), ...t.ex.map(e => ({ kind: 'img', ...e }))] })));
const tr = { i: 0, ex: 0, token: 0 };
TRAIN.forEach(f => {
  nav.appendChild(el('h4', {}, f.family));
  f.tasks.forEach(t => {
    const i = flatTasks.findIndex(x => x.id === t.id);
    nav.appendChild(el('button', { onclick: () => renderTrain(i, 0) }, t.name)).dataset.i = i;
  });
});
function renderTrain(i, ex) {
  const t = flatTasks[i], e = t.items[ex], token = ++tr.token; Object.assign(tr, { i, ex });
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.i === i));
  const body = $('#train-body'); body.innerHTML = '';
  const pair = el('div', { className: 'pair2' });
  const fig = (content, cap) => { const f = el('figure'); f.append(content, el('figcaption', {}, cap)); return f; };
  if (e.kind === 'svg') {
    const a = panel({ canvas: e.canvas, view: e.view, input: e.input });
    const b = panel({ canvas: e.canvas, view: e.view, input: e.input, layers: [{ cmd: e.target, color: INK.target, animate: true }] });
    pair.append(fig(canvasBox(a.svg, 'train-canvas'), 'Input'), el('span', { className: 'arrow' }, '&rarr;'),
      fig(canvasBox(b.svg, 'train-canvas'), 'Target (<span style="color:var(--green)">green</span>)'));
    hide(b.paths); requestAnimationFrame(() => play(b.paths, b.size, () => token === tr.token, 2200));
  } else {
    pair.append(fig(el('img', { src: `${IMG}/training/${e.img}-input.png`, alt: 'input' }), 'Input'), el('span', { className: 'arrow' }, '&rarr;'),
      fig(el('img', { src: `${IMG}/training/${e.img}-target.png`, alt: 'target' }), 'Target (<span style="color:var(--green)">green</span>)'));
  }
  body.append(pair, el('div', { className: 'instr' }, e.instr ? `<q>${e.instr}</q>` : '&nbsp;'));
  const d = $('#train-dots'); d.innerHTML = '';
  t.items.forEach((_, k) => d.appendChild(el('button', { className: k === ex ? 'on' : '', title: `Example ${k + 1}`, onclick: () => renderTrain(i, k) })));
  $('#train-count').textContent = `${ex + 1} / ${t.items.length}`;
}
function stepTrain(dir) {
  let { i, ex } = tr; ex += dir;
  if (ex >= flatTasks[i].items.length) { i = (i + 1) % flatTasks.length; ex = 0; }
  else if (ex < 0) { i = (i - 1 + flatTasks.length) % flatTasks.length; ex = flatTasks[i].items.length - 1; }
  renderTrain(i, ex);
}
$('#train-prev').onclick = () => stepTrain(-1);
$('#train-next').onclick = () => stepTrain(1);
renderTrain(0, 0);

miniSpace($('#tr-map'), TRAIN.flatMap(f => f.tasks), {
  label: 'Our training tasks in the task space', color: '#ce5c25', side: 'left',
  nudge: { trail: -30, continue: -15, reverse: 15, expression: 30, copy: -12, colorcopy: 12 },
  mark: (g, x, y, r, defs) => {
    if (!defs.querySelector('#tr-hatch')) {   // the hatching of our training tasks in the task space
      const h = node('pattern', { id: 'tr-hatch', patternUnits: 'userSpaceOnUse', width: 4.5, height: 4.5, patternTransform: 'rotate(35)' });
      h.append(node('rect', { width: 4.5, height: 4.5, fill: '#ce5c25' }), node('line', { x1: 0, y1: 0, x2: 0, y2: 4.5, stroke: '#ffe9db', 'stroke-width': 1.2 }));
      defs.appendChild(h); }
    g.appendChild(node('circle', { cx: x, cy: y, r, fill: 'url(#tr-hatch)', stroke: '#ce5c25', 'stroke-width': 1.6 })); },
  example: t => { const e = flatTasks.find(x => x.id === t.id).items[0];   // the input, with the target in green
    return canvasBox(panel({ canvas: e.canvas, view: e.view, input: e.input, layers: [{ cmd: e.target, color: INK.target }] }).svg); },
});

/* ---------- transfer: arrows from the training tasks to the unseen benchmark tasks ---------- */
// Tasks at the same place sit side by side. Every benchmark task is reached by an arrow from a nearby training task, all at once; as they land, the training tasks fade and the benchmark tasks come forward. Then it starts again.
function transferSpace(fig) {
  const { svg, defs, add, X, Y, W, L, T } = spaceFrame(fig, 'Arrows from our training tasks to the unseen benchmark tasks in the task space');
  const r = 7, GAP = 16, SPLIT = 46, OR = '#ce5c25', BL = '#215bc5';
  const h = node('pattern', { id: 'tf-hatch', patternUnits: 'userSpaceOnUse', width: 4.5, height: 4.5, patternTransform: 'rotate(35)' });
  h.append(node('rect', { width: 4.5, height: 4.5, fill: OR }), node('line', { x1: 0, y1: 0, x2: 0, y2: 4.5, stroke: '#ffe9db', 'stroke-width': 1.2 }));
  defs.appendChild(h);
  const dot = (g, x, y, kind) => kind === 'train'
    ? add(g, 'circle', { cx: x, cy: y, r, fill: 'url(#tf-hatch)', stroke: OR, 'stroke-width': 1.6 })
    : (add(g, 'circle', { cx: x, cy: y, r, fill: BL, stroke: BL, 'stroke-width': 1.6 }), add(g, 'circle', { cx: x, cy: y, r: r * .66, fill: 'none', stroke: '#fff', 'stroke-width': 1.2 }));
  // the key, in the empty top of the map
  const key = add(svg, 'g', { class: 'tf-key' }), kx = W - 196, ky = T + 14;
  add(key, 'rect', { x: kx - 12, y: ky - 13, width: 202, height: 50, rx: 6, fill: '#fff', stroke: '#ececec' });
  dot(key, kx, ky, 'train'); add(key, 'text', { x: kx + 14, y: ky + 4, class: 'ax' }, 'Training task');
  dot(key, kx, ky + 24, 'bench'); add(key, 'text', { x: kx + 14, y: ky + 28, class: 'ax' }, 'Benchmark task (unseen)');
  // the marks, grouped by place
  const places = new Map();
  const put = (t, kind) => { const k = t.pos.join(); if (!places.has(k)) places.set(k, { train: [], bench: [] }); places.get(k)[kind].push({ t, kind }); };
  TRAIN.flatMap(f => f.tasks).forEach(t => put(t, 'train')); BENCH.forEach(t => put(t, 'bench'));
  const arrowLayer = add(svg, 'g'), markLayer = add(svg, 'g');
  const label = add(svg, 'text', { x: X(3), y: Y(2.55), 'text-anchor': 'middle', class: 'tf-label' }, 'Transfer to unseen tasks');   // shown with the arrows
  places.forEach(pl => {
    const all = [...pl.train, ...pl.bench];   // training tasks on the left, a wider gap, then the benchmark tasks
    const dx = all.map((m, k) => k * GAP + (pl.train.length && k >= pl.train.length ? SPLIT - GAP : 0)), mid = (dx[0] + dx[dx.length - 1]) / 2;
    all.forEach((m, k) => {
      m.x = X(m.t.pos[0]) + dx[k] - mid; m.y = Y(m.t.pos[1]);
      const g = m.g = add(markLayer, 'g', { class: `tf-mark ${m.kind}` }); add(g, 'title', {}, m.t.name);
      dot(g, m.x, m.y, m.kind);
    });
  });
  // one arrow to each place of benchmark tasks (to the middle of them when there are two), from a training task at the
  // same place if there is one, otherwise from the nearest training task; all bow upwards
  const marks = [...places.values()].flatMap(p => [...p.train, ...p.bench]), train = marks.filter(m => m.kind === 'train'), bench = marks.filter(m => m.kind === 'bench');
  const unit = (ax, ay, bx, by) => { const d = Math.hypot(bx - ax, by - ay); return [(bx - ax) / d, (by - ay) / d]; };
  const nearest = (list, x, y) => list.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a);
  const arrows = [...places.values()].filter(p => p.bench.length).map(pl => {
    const e = { x: pl.bench.reduce((t, m) => t + m.x, 0) / pl.bench.length, y: pl.bench[0].y }, s = nearest(pl.train.length ? pl.train : train, e.x, e.y);
    const len = Math.hypot(e.x - s.x, e.y - s.y); let [nx, ny] = [-(e.y - s.y) / len, (e.x - s.x) / len];
    if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
    const off = Math.max(16, Math.min(.35 * len, 90)), cx = (s.x + e.x) / 2 + nx * off, cy = (s.y + e.y) / 2 + ny * off;
    const [ux, uy] = unit(s.x, s.y, cx, cy), [vx, vy] = unit(e.x, e.y, cx, cy);
    const g = add(arrowLayer, 'g', { class: 'tf-arrow' });
    const path = add(g, 'path', { d: `M${s.x + ux * (r + 3)} ${s.y + uy * (r + 3)}Q${cx} ${cy} ${e.x + vx * (r + 5)} ${e.y + vy * (r + 5)}` });
    return { g, path, head: add(g, 'path', { d: 'M0 0L-8 -4.2L-6.2 0L-8 4.2Z' }) };
  });
  const at = (a, e) => { const L = a.path.getTotalLength(), p = a.path.getPointAtLength(L * e), q = a.path.getPointAtLength(Math.max(0, L * e - 2));
    a.path.style.strokeDasharray = L; a.path.style.strokeDashoffset = L * (1 - e); a.head.style.opacity = e > .03 ? 1 : 0;
    a.head.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${Math.atan2(p.y - q.y, p.x - q.x) * 180 / Math.PI})`); };
  const fade = (list, o) => list.forEach(m => m.g.style.opacity = o);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { arrows.forEach(a => { at(a, 1); a.g.style.opacity = 1; }); fade(train, .4); label.style.opacity = 1; return; }
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const grow = ms => new Promise(res => { const t0 = performance.now(); arrows.forEach(a => { a.g.style.opacity = 1; at(a, 0); });
    const f = now => { const u = Math.min(1, (now - t0) / ms), e = u < .5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2; arrows.forEach(a => at(a, e)); u < 1 ? requestAnimationFrame(f) : res(); };
    requestAnimationFrame(f); });
  async function cycle() {   // training tasks bright, benchmark faint; the arrows grow together; then the other way round
    fade(train, 1); fade(bench, .3); await wait(1400);
    const swap = setTimeout(() => { fade(train, .3); fade(bench, 1); }, 900), say = setTimeout(() => label.style.opacity = 1, 400);
    await grow(1600); clearTimeout(swap); clearTimeout(say); fade(train, .3); fade(bench, 1); label.style.opacity = 1;
    await wait(2600); arrows.forEach(a => a.g.style.opacity = 0); label.style.opacity = 0; await wait(700);
  }
  fade(bench, .3);
  let seen = false, wake = null;   // play only while the map is on screen
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && wake) { wake(); wake = null; } }, { threshold: .3 }).observe(fig);
  (async () => { for (;;) { if (!seen) await new Promise(res => wake = res); await cycle(); } })();
}
transferSpace($('#tf-map'));

/* ---------- results ---------- */
const rs = { m: 0, t: 0, token: 0, seen: false };
const caption = (task, s) => (task === 'text-shapes' ? shapes(s.short) : s.short) || (task === 'complex-figure' ? (s.id.startsWith('bender') ? 'Bender-Gestalt figure' : 'Rey–Osterrieth figure') : 'Close the polygon');
RESULTS.forEach((m, k) => $('#model-dots').appendChild(el('button', { className: 'chip', onclick: () => renderResults(k, rs.t) }, m.name)));
function renderResults(mi, ti) {  // one column per sample: original model on top, ours below, each under its label
  ti = (ti + BENCH.length) % BENCH.length; Object.assign(rs, { m: mi, t: ti });
  const m = RESULTS[mi], t = BENCH[ti], token = ++rs.token;
  document.querySelectorAll('#model-dots .chip').forEach((c, j) => c.classList.toggle('on', j === mi));
  $('#rs-task').textContent = t.name;
  const body = $('#rs-body'); body.innerHTML = '';
  const cols = (SAMPLES.results[m.id][t.id] || []).slice(0, 3).map(x => ({ x, cells: [], p: {} }));
  body.style.setProperty('--n', cols.length);
  const gap = () => el('div', { className: 'rs-gap' });
  // one faint arrow between the rows: it appears once the original models have drawn and fades while ours draw
  const arrow = el('div', { className: 'rs-arrow' }, '<svg viewBox="0 0 40 20" aria-hidden="true"><path d="M5.5 3h29a1.5 1.5 0 0 1 1.2 2.4L21.2 17.1a1.5 1.5 0 0 1-2.4 0L4.3 5.4A1.5 1.5 0 0 1 5.5 3z"/></svg>');
  // each column's caption goes under its drawings, as a label
  const caps = () => [gap(), ...cols.map(({ x }) => el('div', { className: 'rs-cap below', title: x.instr }, caption(t.id, x))), gap()];
  [['base', 'Original model'], null, ['ours', 'Ours']].forEach(row => {
    if (!row) { arrow.style.gridColumn = `span ${cols.length}`; body.append(gap(), arrow, gap()); return; }
    const [key, label] = row;
    const lbl = el('div', { className: 'rs-lbl' + (key === 'ours' ? ' ours' : '') }, label); lbl.style.gridColumn = `span ${cols.length}`;
    body.append(gap(), lbl, gap(), gap());   // the label above its row of drawings
    cols.forEach(col => {
      const o = col.x[key], c = canvasBox(null);
      if (o.parsed) { const p = panel({ canvas: col.x.canvas, view: col.x.view, input: col.x.input, refInput: t.id === 'complex-figure', layers: [{ cmd: o.cmd, color: INK.out, animate: true }] }); c.appendChild(p.svg); col.p[key] = p; }
      else c.appendChild(el('div', { className: 'empty-draw' }, 'no valid drawing'));
      col.cells.push(c); body.append(c);
    });
    body.append(gap());
  });
  body.append(...caps());
  // the original models draw first; once they are all done, ours draw (clicking a column replays it the same way)
  const reset = p => { p.paths.forEach(x => x.getAnimations().forEach(a => a.cancel())); hide(p.paths); };
  const draw = (cs, key, alive) => Promise.all(cs.map(c => c.p[key] && play(c.p[key].paths, c.p[key].size, () => alive(c))));
  const both = async (cs, alive) => {
    cs.forEach(c => Object.values(c.p).forEach(reset));
    arrow.getAnimations().forEach(a => a.cancel());
    await draw(cs, 'base', alive);
    if (!cs.some(alive)) return;
    arrow.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: .3, transform: 'none' }], { duration: 500, easing: 'ease-out', fill: 'forwards' });
    await new Promise(r => setTimeout(r, 550));
    arrow.animate([{ opacity: .3 }, { opacity: 0 }], { duration: 1100, delay: 250, easing: 'ease-in', fill: 'forwards', composite: 'replace' });
    await draw(cs.filter(alive), 'ours', alive);
  };
  cols.forEach(col => col.cells.forEach(c => c.onclick = () => { const tok = Symbol(); col.tok = tok; both([col], k => k.tok === tok && token === rs.token); }));
  cols.forEach(c => Object.values(c.p).forEach(p => hide(p.paths)));
  if (rs.seen) setTimeout(() => token === rs.token && both(cols, k => !k.tok && token === rs.token), START_DELAY);
}
$('#rs-prev').onclick = () => renderResults(rs.m, rs.t - 1);
$('#rs-next').onclick = () => renderResults(rs.m, rs.t + 1);
renderResults(0, 0);
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { rs.seen = true; renderResults(rs.m, rs.t); o.disconnect(); } }, { threshold: .15 }).observe($('#rs-body'));

/* ---------- bibtex ---------- */
$('#copy-bib').onclick = async e => {
  await navigator.clipboard.writeText($('#bibtex').textContent.trim());
  e.target.textContent = 'Copied'; setTimeout(() => e.target.textContent = 'Copy', 1500);
};

/* ---------- introduction: drawings fade in from left to right ---------- */
// Each caption takes two lines: the date goes on its own line, or stays on the title's second line when the title wraps.
function fitCaptions() {
  document.querySelectorAll('#gallery figcaption').forEach(c => {
    const d = c.querySelector('span'); if (!d) return;
    d.classList.remove('inline');
    if (c.getBoundingClientRect().height > parseFloat(getComputedStyle(c).lineHeight) * 2.5) d.classList.add('inline');
  });
}
fitCaptions(); addEventListener('resize', fitCaptions); if (document.fonts) document.fonts.ready.then(fitCaptions);
// The opening line stays on one line; on a screen too narrow for it, its type gets smaller (phones let it wrap).
function fitTagline() {
  const t = $('.tagline'); t.style.fontSize = '';
  if (getComputedStyle(t).whiteSpace !== 'nowrap') return;
  const k = t.clientWidth / t.scrollWidth; if (k < 1) t.style.fontSize = parseFloat(getComputedStyle(t).fontSize) * k * .98 + 'px';
}
fitTagline(); addEventListener('resize', fitTagline); if (document.fonts) document.fonts.ready.then(fitTagline);
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { $('#gallery').classList.add('in'); o.disconnect(); } }, { threshold: .2 }).observe($('#gallery'));

/* ---------- task space: its introduction starts as soon as the top of the map scrolls into view ---------- */
{
  const box = $('.ts-embed'), frame = box.querySelector('iframe'); let started = false;   // asked again until the map says it has started, since it may load before or after this script
  const tell = m => frame.contentWindow && frame.contentWindow.postMessage(m, '*');
  const check = () => { const r = box.getBoundingClientRect();
    if (!started && r.top <= innerHeight * .85 && r.bottom >= innerHeight * .2) tell('ts:go'); };
  addEventListener('message', e => { if (e.source !== frame.contentWindow) return; if (e.data === 'ts:ready') { tell('ts:hello'); check(); } if (e.data === 'ts:start') started = true; });
  frame.addEventListener('load', () => { tell('ts:hello'); check(); });
  addEventListener('scroll', () => requestAnimationFrame(check), { passive: true });
  addEventListener('resize', check);
  // "How to read this map" in the text above the map opens the guide and goes to it
  $('#task-space a.to-guide').addEventListener('click', e => {
    e.preventDefault();
    const b = $('.drop-btn[aria-controls="ts-guide"]');
    if (b.getAttribute('aria-expanded') !== 'true') b.click();
    b.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ---------- task space: guide and bibliography drop-downs ---------- */
// One open at a time; the bibliography filters work as in the viewer (one category or group, plus text).
const bib = { cat: null, label: '', built: false };
function bibRender() {
  const list = $('#bib-list');
  if (!bib.built) { list.innerHTML = TS_BIB.rows.map(r => `<li class="bib-row">${r.html}</li>`).join(''); $('#bib-filters').innerHTML = TS_BIB.filters; bib.built = true; }
  const q = $('#bib-search').value.trim().toLowerCase();
  let n = 0;
  [...list.children].forEach((li, i) => {
    const r = TS_BIB.rows[i], ok = (!bib.cat || r.c.split(' ').includes(bib.cat)) && (!q || r.h.includes(q));
    li.hidden = !ok; n += ok;
  });
  $('#bib-count').textContent = `${n} of ${TS_BIB.rows.length} references` + (bib.cat ? ` · ${bib.label}` : '');
}
const dropBtns = [...document.querySelectorAll('.drop-btn')];
dropBtns.forEach(b => b.addEventListener('click', () => {
  const open = b.getAttribute('aria-expanded') !== 'true';
  dropBtns.forEach(o => {
    const on = o === b && open, d = document.getElementById(o.getAttribute('aria-controls'));
    o.setAttribute('aria-expanded', on); d.classList.toggle('open', on); d.inert = !on;
  });
  if (open && b.getAttribute('aria-controls') === 'ts-bib') bibRender();
}));
$('#bib-filters').addEventListener('click', e => {
  const c = e.target.closest('.bib-chip'); if (!c) return;
  bib.cat = bib.cat === c.dataset.cat ? null : c.dataset.cat;
  bib.label = [...c.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
  $('#bib-filters').querySelectorAll('.bib-chip').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.cat === bib.cat)));
  bibRender();
});
$('#bib-search').addEventListener('input', bibRender);

/* ---------- method: step 1 then step 2, one at a time in the middle of the figure ---------- */
const BLUE = INK.out, FRAME = '#d9d9d9', MUTED = '#6b6b6b', LORA = '#e8743b';
const put = (parent, tag, attrs = {}, text) => { const e = node(tag, attrs); if (text != null) e.textContent = text; parent.appendChild(e); return e; };
const SLOW = 1.3;  // stretches every step of the animation
const wait = ms => new Promise(r => setTimeout(r, ms * SLOW));
const STOP = Symbol('stop');
const go = (e, kf, ms, opt = {}) => e.animate(kf, { duration: ms * SLOW, easing: 'ease', fill: 'forwards', ...opt }).finished;
// Moves are drawn with the SVG transform attribute, frame by frame: Safari misplaces CSS transforms on SVG elements
// (when the page is zoomed, for one), which threw the travelling dot off its arrows.
const bezier = (x1, y1, x2, y2) => u => { if (u <= 0 || u >= 1) return u <= 0 ? 0 : 1; let a = 0, b = 1, t = u;
  for (let i = 0; i < 18; i++) { t = (a + b) / 2; if (3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3 < u) a = t; else b = t; }
  return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3; };
const EASE = { ease: bezier(.25, .1, .25, 1), 'ease-in-out': bezier(.42, 0, .58, 1) };
const place = (e, x, y) => e.setAttribute('transform', `translate(${x} ${y})`);
const tween = (ms, ease, frame, alive = () => true) => new Promise(done => {  // frame(eased progress) on every frame
  const t0 = performance.now(), d = ms * SLOW;
  const tick = now => { if (!alive()) return done(); const u = d ? Math.min(1, (now - t0) / d) : 1;
    frame(EASE[ease](u)); if (u < 1) requestAnimationFrame(tick); else done(); };
  requestAnimationFrame(tick);
});
const fadeIn = (e, ms = 500, dx = 0) => { if (dx) tween(ms, 'ease', u => place(e, dx * (1 - u), 0)); return go(e, [{ opacity: 0 }, { opacity: 1 }], ms); };
const pop = (e, ms = 450) => { e.style.transformBox = 'fill-box'; e.style.transformOrigin = 'center';
  return go(e, [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'scale(1)' }], ms, { easing: 'cubic-bezier(.2,.9,.3,1.25)' }); };
const fadeOut = (e, ms = 600) => go(e, [{ opacity: getComputedStyle(e).opacity }, { opacity: 0 }], ms);
const drawIn = (e, ms) => go(e, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], ms, { easing: 'linear' });
const pulse = (e, color, w = 3.4) => go(e, [{ stroke: e.getAttribute('stroke'), strokeWidth: 1.8 }, { stroke: color, strokeWidth: w }, { stroke: e.getAttribute('stroke'), strokeWidth: 1.8 }], 800, { fill: 'none' });
const hidden = (e, how = 'fade') => { if (how === 'fade') e.style.opacity = 0; else { e.setAttribute('pathLength', 1); e.style.strokeDasharray = 1; e.style.strokeDashoffset = 1; } return e; };
const text = (g, x, y, str, attrs = {}) => put(g, 'text', { x, y, 'text-anchor': 'middle', 'font-size': 16, fill: INK.black, ...attrs }, str);
function head(g, [ax, ay], [bx, by], color) {
  const a = Math.atan2(by - ay, bx - ax), h = 8;
  return put(g, 'path', { d: `M${bx - h * Math.cos(a - .45)} ${by - h * Math.sin(a - .45)} L${bx} ${by} L${bx - h * Math.cos(a + .45)} ${by - h * Math.sin(a + .45)}`, fill: 'none', stroke: color, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
}
function arrow(g, pts, color = '#c4c4c4') {  // polyline with a head at its end
  const line = put(g, 'path', { d: 'M' + pts.map(p => p.join(' ')).join(' L'), fill: 'none', stroke: color, 'stroke-width': 1.8 });
  return { line, head: head(g, pts[pts.length - 2], pts[pts.length - 1], color), pts };
}
function curve(g, [p0, c1, c2, p1], color = '#c4c4c4') {  // cubic with a head; pts sampled for the travelling dot
  const line = put(g, 'path', { d: `M${p0} C${c1} ${c2} ${p1}`, fill: 'none', stroke: color, 'stroke-width': 1.8 });
  const at = t => [0, 1].map(k => (1 - t) ** 3 * p0[k] + 3 * (1 - t) ** 2 * t * c1[k] + 3 * (1 - t) * t * t * c2[k] + t ** 3 * p1[k]);
  return { line, head: head(g, c2, p1, color), pts: Array.from({ length: 13 }, (_, k) => at(k / 12)) };
}
const snow = (g, x, y, c = '#4a9fd8') => put(g, 'path', { d: `M${x} ${y - 8}V${y + 8}M${x - 7} ${y - 4}L${x + 7} ${y + 4}M${x - 7} ${y + 4}L${x + 7} ${y - 4}M${x - 2.5} ${y - 6.5}L${x} ${y - 4.5}L${x + 2.5} ${y - 6.5}M${x - 2.5} ${y + 6.5}L${x} ${y + 4.5}L${x + 2.5} ${y + 6.5}`, stroke: c, 'stroke-width': 1.7, fill: 'none', 'stroke-linecap': 'round' });
const flame = (g, x, y) => put(g, 'path', { d: `M${x} ${y - 9}C${x + 4} ${y - 5} ${x + 6} ${y - 2} ${x + 6} ${y + 1.5}A6 6 0 0 1 ${x - 6} ${y + 1.5}C${x - 6} ${y - 1.5} ${x - 3} ${y - 3} ${x - 1.5} ${y - 6}C${x - 1} ${y - 3.5} ${x} ${y - 2} ${x + 1} ${y - 1.5}C${x + 1.5} ${y - 4} ${x + 1} ${y - 6.5} ${x}  ${y - 9}Z`, fill: LORA });
function model(parent, x, y, lora, w = 184) {  // the VLM (frozen weights), with its LoRA adapters (trained) inside it, or without them
  const g = put(parent, 'g');
  const vlm = put(g, 'rect', { x, y, width: w, height: 104, rx: 14, fill: '#f4f4f4', stroke: '#555', 'stroke-width': 1.8 });
  text(g, x + (lora ? 60 : w / 2), y + 61, 'VLM', { 'font-size': 26, 'font-weight': 500 });
  snow(g, x + 19, y + 19);  // frozen weights (the legend says so)
  let ad = null;
  if (lora) {
    ad = put(g, 'rect', { x: x + 118, y: y + 14, width: 54, height: 76, rx: 9, fill: '#fff3ea', stroke: LORA, 'stroke-width': 1.8 });
    text(g, x + 145, y + 47, 'LoRA', { 'font-size': 15, 'font-weight': 600, fill: '#b4531f' });
    flame(g, x + 145, y + 70);
  }
  return { g, vlm, lora: ad };
}
const TRAIL = SAMPLES.train.trail.find(x => x.id === 'connect_the_dots:11') || SAMPLES.train.trail[0];  // natural order 1 → 6
const ORDER = (TRAIL.instr.match(/order: ([\d, ]+)/) || [, ''])[1].trim().split(/,\s*/);
const MARK = (TRAIL.instr.match(/numbered (\w+)/) || [, 'circles'])[1];  // circles or squares, as in the input image
const LEGS = parseCmd(TRAIL.target);                       // one stroke per connection, centre to centre
const LEN = LEGS.map(l => l.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - l[i][0], q[1] - l[i][1]), 0));
const CENTRES = [...LEGS.map(l => l[0]), LEGS[LEGS.length - 1].slice(-1)[0]];
const CMDS = (TRAIL.target.match(/[ML]\s*-?[\d.]+\s+-?[\d.]+/g) || []).slice(0, 6).map(c => c.replace(/-?[\d.]+/g, m => Math.round(+m)));
function trail(parent, x, y, size) {  // the trail-making input, redrawn as vectors so it stays sharp
  const xs = CENTRES.map(c => c[0]), ys = CENTRES.map(c => c[1]);  // frame the circles, so they read larger
  const vs = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 72;
  const vx = (Math.min(...xs) + Math.max(...xs) - vs) / 2, vy = (Math.min(...ys) + Math.max(...ys) - vs) / 2;
  const s = put(parent, 'svg', { x, y, width: size, height: size, viewBox: `${vx} ${vy} ${vs} ${vs}` });
  CENTRES.forEach(([cx, cy], k) => {
    if (MARK === 'squares') put(s, 'rect', { x: cx - 22, y: cy - 22, width: 44, height: 44, fill: '#fff', stroke: '#1d1d2b', 'stroke-width': 2.4 });
    else put(s, 'circle', { cx, cy, r: 19.5, fill: '#fff', stroke: '#1d1d2b', 'stroke-width': 2.4 });
    put(s, 'text', { x: cx, y: cy + 7, 'text-anchor': 'middle', 'font-size': 20, 'font-weight': 700, fill: '#1d1d2b' }, ORDER[k] || '');
  });
  return s;
}
// The figure plays while it is on screen: it starts once it is mid-way up the screen, pauses when it leaves the screen,
// and plays again from the start. It is drawn for the screen it is on (see build), and drawn again if that changes.
function animated(svg, modeNow, build, run, finalState) {
  let parts = null, mode = null, token = 0, on = false;
  const draw = () => { mode = modeNow(); svg.replaceChildren(); parts = build(svg, mode); if (mode === 'static') finalState(parts); };
  draw();
  if (mode === 'static') return;
  const loop = async my => {
    const alive = () => my === token;
    while (alive()) {
      svg.getAnimations({ subtree: true }).forEach(a => a.cancel());
      try { await run(parts, alive); } catch (e) { if (e !== STOP) throw e; }
    }
  };
  const check = () => { const r = svg.getBoundingClientRect(), c = r.top + r.height / 2;
    const want = on ? r.bottom > 0 && r.top < innerHeight : c <= innerHeight * .65 && c >= innerHeight * .1;
    if (want !== on) { on = want; if (on) loop(++token); else token++; } };
  addEventListener('scroll', () => requestAnimationFrame(check), { passive: true });
  addEventListener('resize', () => { if (modeNow() !== mode) { token++; draw(); if (on) loop(++token); } check(); });
  check();
}
async function travel(dot, pts, ms, alive) {  // a dot running along an arrow, the same time on each of its segments
  place(dot, ...pts[0]); dot.style.opacity = 1;
  await tween(ms, 'ease-in-out', u => { const s = u * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(s)), f = s - k;
    place(dot, pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f); }, alive);
  dot.style.opacity = 0; if (!alive()) throw STOP;
}

// Both steps are drawn in their own frame, with the coordinates of a side-by-side figure (step 1 over x 0-824, step 2
// over x 890-1400), and each frame is moved to the middle of the canvas. Step 1 plays; then all of it fades out but the
// trained model, which moves over a little to become the student of step 2, which plays next. Step 1 sits a little lower,
// in the middle of the space that step 2 fills.
// Modes: 'wide', the whole canvas; 'narrow' (phones), a window on the canvas that follows the action, so the text stays
// readable; 'static' (reduced motion), the two steps finished, side by side.
const PIPE = { w: 860, n: 440, ox1: 18, oy1: 36, ox2: -715, legend: 698 };   // the canvas, a phone's window on it, each step's frame, the legend's middle
animated($('#pipe'), () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'static' : $('#pipe').parentNode.clientWidth < 700 ? 'narrow' : 'wide', (svg, mode) => {
  const seq = mode !== 'static', W = mode === 'narrow' ? PIPE.n : PIPE.w, ox1 = seq ? PIPE.ox1 : 0, oy1 = seq ? PIPE.oy1 : 0, ox2 = seq ? PIPE.ox2 : 0;
  svg.setAttribute('viewBox', seq ? `0 14 ${W} 610` : '0 0 1400 630'); svg.style.overflow = seq ? 'hidden' : '';
  const scene = put(svg, 'g'), f1 = put(scene, 'g', { transform: `translate(${ox1} ${oy1})` }), f2 = put(scene, 'g', { transform: `translate(${ox2} 0)` });
  const s1 = put(f1, 'g'), s2 = put(f2, 'g'); s2.style.opacity = 0;
  const label = (g, x, y, str) => text(g, x, y, str, { fill: MUTED, 'font-size': 15 });
  const card = (g, x, y, w, h, fill = '#fff') => put(g, 'rect', { x, y, width: w, height: h, rx: 10, fill, stroke: FRAME });
  // the titles: in the middle, for the step being played (side by side: above each step)
  const t1 = put(seq ? svg : s1, 'g'), t2 = put(seq ? svg : s2, 'g'); if (seq) t2.style.opacity = 0;
  [[t1, seq ? W / 2 : 412, 'Step 1 · Learning to draw', '(SFT)'], [t2, seq ? W / 2 : 1145, 'Step 2 · Restoring reasoning', '(Distillation)']].forEach(([g, x, a, b]) => {
    text(g, x, 40, a, { 'font-size': 26, 'font-weight': 500 }); text(g, x, 74, b, { 'font-size': 22 }); });
  // ---- step 1: learning to draw (one row, centred on y = 290)
  label(s1, 98, 180, 'Training task'); card(s1, 0, 192, 196, 196);
  const inp = put(s1, 'g'); trail(inp, 6, 198, 184);
  text(inp, 98, 418, `Connect the ${MARK} in order:`, { 'font-size': 15, fill: '#4a4a4a' }); text(inp, 98, 440, ORDER.join(', '), { 'font-size': 15, fill: '#4a4a4a' });
  const a1 = arrow(s1, [[202, 290], [230, 290]]);
  label(s1, 328, 224, 'VLM with LoRA adapters'); const m1 = model(s1, 236, 238, true);
  const a2g = put(s1, 'g'), a2 = arrow(a2g, [[426, 290], [452, 290]]);  // appears with the output boxes
  // the output box and the rendered box pop up once the input has gone through the model
  const outBox = put(s1, 'g'); label(outBox, 556, 228, 'Output: drawing commands'); card(outBox, 458, 240, 196, 100, '#fafafa');
  const cmd = [0, 1, 2].map(k => text(outBox, 470, 276 + k * 24, '', { 'text-anchor': 'start', 'font-size': 14, fill: '#2a2a2a', 'font-family': 'ui-monospace, Menlo, Consolas, monospace' }));
  // the CE loss, under the predicted commands and as wide as them; it appears once they are written
  const ceG = put(s1, 'g'); arrow(ceG, [[556, 344], [556, 360]]);
  const ceBox = put(ceG, 'rect', { x: 458, y: 364, width: 196, height: 36, rx: 18, fill: '#eef3fd', stroke: BLUE, 'stroke-width': 1.6 });
  text(ceG, 556, 387.5, 'CE loss', { 'font-size': 16, 'font-weight': 600, fill: BLUE });
  // the drawing the commands render to, next to them
  const renBox = put(s1, 'g'); label(renBox, 746, 200, 'Rendered'); card(renBox, 668, 212, 156, 156);
  const oc = trail(renBox, 674, 218, 144);
  const legs = LEGS.map(l => hidden(put(oc, 'path', { d: 'M' + l.map(q => q.join(' ')).join(' L'), fill: 'none', stroke: BLUE, 'stroke-width': 5.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }), 'draw'));
  // ---- step 2: restoring reasoning
  label(s2, 960, 168, 'General prompt'); card(s2, 890, 180, 140, 220);
  const prompt = put(s2, 'g'); ['Give three tips', 'for staying', 'healthy.'].forEach((l, k) => text(prompt, 960, 266 + k * 26, l, { 'font-size': 17 }));
  const a4 = arrow(s2, [[1036, 290], [1058, 290]]);
  put(s2, 'rect', { x: 1064, y: 238, width: 184, height: 104, rx: 14, fill: 'none', stroke: '#cfcfcf', 'stroke-dasharray': '6 5' });
  const sl = text(s2, 1156, 224, 'Student · the model from step 1', { 'font-size': 15, fill: MUTED });
  const a5 = arrow(s2, [[1252, 290], [1266, 290]]);
  label(s2, 1335, 168, "Student's answer"); card(s2, 1270, 180, 130, 220);
  const ans = put(s2, 'g');
  text(ans, 1282, 212, 'thinking', { 'text-anchor': 'start', 'font-size': 13, fill: MUTED, 'font-style': 'italic' });
  text(ans, 1282, 310, 'answer', { 'text-anchor': 'start', 'font-size': 13, fill: MUTED, 'font-style': 'italic' });
  const ys = [232, 252, 272, 330, 350];
  const bars = [96, 80, 89, 93, 63].map((w, k) => hidden(put(s2, 'path', { d: `M1284 ${ys[k]} H${1284 + w}`, stroke: k < 3 ? '#d6dbe6' : '#aab4c8', 'stroke-width': 8, 'stroke-linecap': 'round' }), 'draw'));
  const teacher = model(s2, 1064, 432, false); label(s2, 1156, 558, 'Teacher · the original VLM');
  const a6 = arrow(s2, [[1335, 408], [1335, 484], [1254, 484]]);
  const fbl = put(s2, 'g'); text(fbl, 1197, 378, 'grades', { 'text-anchor': 'end', 'font-size': 15, fill: BLUE }); text(fbl, 1197, 398, 'each token', { 'text-anchor': 'end', 'font-size': 15, fill: BLUE });
  // the trained model, which moves over from step 1 to become the student
  const student = model(f2, 1064, 238, true); student.g.style.opacity = 0;
  // the teacher's feedback reaches into the student's LoRA adapters, so it is drawn over the student
  const fb = arrow(put(f2, 'g'), [[1209, 426], [1209, 332]], BLUE); hidden(fb.line, 'draw'); hidden(fb.head);
  // legend
  const lg = put(svg, 'g', seq ? { transform: `translate(${W / 2 - PIPE.legend} 0)` } : {});
  snow(lg, 590, 606); text(lg, 604, 611, 'frozen weights', { 'text-anchor': 'start', 'font-size': 15, fill: MUTED });
  flame(lg, 750, 606); text(lg, 764, 611, 'trained', { 'text-anchor': 'start', 'font-size': 15, fill: MUTED });
  const dot = put(scene, 'circle', { r: 6, cx: 0, cy: 0, fill: BLUE }); dot.style.opacity = 0;
  [inp, a2g, outBox, renBox, ceG, prompt, ans, fbl, sl].forEach(e => hidden(e));
  return { mode, W, ox1, oy1, ox2, scene, s1, s2, t1, t2, inp, outBox, renBox, legs, cmd, m1, a1, a2, a2g, ceG, ceBox, prompt, a4, a5, a6, sl, ans, bars, teacher, fb, fbl, student, dot, camX: 0 };
}, async (p, alive) => {
  const step = async pr => { await pr; if (!alive()) throw STOP; };
  const at = (pts, ox, oy = 0) => pts.map(([x, y]) => [x + ox, y + oy]);   // a step's points, on the canvas
  // phones: the window moves to keep the action in view (the middle of: the input and the model; the output; the model;
  // the prompt and the student; the student and the answer)
  const C = { input: p.ox1 + 202, output: p.ox1 + 627, model: p.ox1 + 328, prompt: p.ox2 + 1069, answer: p.ox2 + 1232 };
  const cam = (x, ms = 800) => { if (p.mode !== 'narrow') return Promise.resolve();
    const from = p.W / 2 - p.camX, to = p.W / 2 - x; p.camX = x;
    return tween(ms, 'ease-in-out', u => place(p.scene, from + (to - from) * u, 0), alive); };
  const dx = p.ox1 + 236 - (p.ox2 + 1064), dy = p.oy1;   // where the model is in step 1, seen from where the student is in step 2
  p.cmd.forEach(t => t.textContent = '');
  await cam(C.input, 0);
  await step(wait(500));
  // step 1
  await step(fadeIn(p.inp, 700, -24));
  await travel(p.dot, at(p.a1.pts, p.ox1, p.oy1), 500, alive);
  await step(Promise.all([pulse(p.m1.vlm, BLUE), pulse(p.m1.lora, LORA)]));
  await step(Promise.all([fadeIn(p.a2g, 450), pop(p.outBox), pop(p.renBox), cam(C.output, 900)]));
  await travel(p.dot, at(p.a2.pts, p.ox1, p.oy1), 600, alive);
  const lines = [CMDS.slice(0, 2), CMDS.slice(2, 4), CMDS.slice(4, 6)].map((l, k) => l.join(' ') + (k === 2 ? ' …' : ''));
  // the commands are written while the drawing they describe is rendered next to them
  const T = 30 * lines.join('').length, total = LEN.reduce((a, b) => a + b, 0);
  await Promise.all([
    (async () => { for (const [k, l] of lines.entries()) for (let i = 1; i <= l.length; i++) { p.cmd[k].textContent = l.slice(0, i); await step(wait(30)); } })(),
    (async () => { for (const [k, g] of p.legs.entries()) await step(drawIn(g, T * LEN[k] / total)); })(),
  ]);
  // then the CE loss on the written commands
  await step(fadeIn(p.ceG, 450));
  await step(pulse(p.ceBox, BLUE));
  await step(wait(1100));
  // hand-off: all of step 1 fades out but the model, which moves over a little to become the student of step 2
  place(p.student.g, dx, dy); go(p.student.g, [{ opacity: 1 }, { opacity: 1 }], 0);
  go(p.m1.g, [{ opacity: 0 }, { opacity: 0 }], 0);
  await step(Promise.all([go(p.s1, [{ opacity: 1 }, { opacity: 0 }], 700), go(p.t1, [{ opacity: 1 }, { opacity: 0 }], 700), cam(C.model, 700)]));
  await step(Promise.all([tween(1100, 'ease-in-out', u => place(p.student.g, dx * (1 - u), dy * (1 - u)), alive), cam(C.prompt, 1100)]));
  await step(Promise.all([go(p.s2, [{ opacity: 0 }, { opacity: 1 }], 800), go(p.t2, [{ opacity: 0 }, { opacity: 1 }], 800)]));
  await step(fadeIn(p.sl, 400));
  // step 2
  await step(fadeIn(p.prompt, 700, -24));
  await travel(p.dot, at(p.a4.pts, p.ox2), 500, alive);
  await step(Promise.all([pulse(p.student.vlm, BLUE), pulse(p.student.lora, LORA)]));
  await step(cam(C.answer, 700));
  await travel(p.dot, at(p.a5.pts, p.ox2), 300, alive);
  await step(fadeIn(p.ans, 300));
  for (const b of p.bars) await step(drawIn(b, 280));
  await travel(p.dot, at(p.a6.pts, p.ox2), 800, alive);
  await step(pulse(p.teacher.vlm, '#222'));
  await step(Promise.all([drawIn(p.fb.line, 600), fadeIn(p.fbl, 600)]));
  await step(fadeIn(p.fb.head, 150));
  await step(pulse(p.student.lora, LORA, 5));
  await step(wait(2800));
  // back to the start: step 2 fades out, and step 1 comes back with its model
  const gone = [p.inp, p.a2g, p.outBox, p.renBox, p.ceG, p.prompt, p.ans, p.fbl, p.sl, p.fb.line, p.fb.head, ...p.cmd, ...p.bars];
  const fade = (e, a, b) => go(e, [{ opacity: a }, { opacity: b }], 600);
  await step(Promise.all([...gone.map(e => fadeOut(e)), fade(p.s2, 1, 0), fade(p.t2, 1, 0), fade(p.student.g, 1, 0), fade(p.m1.g, 0, 1), fade(p.s1, 0, 1), fade(p.t1, 0, 1), cam(C.input, 800)]));
}, p => {   // reduced motion: the two steps, finished, side by side
  p.s2.style.opacity = 1; p.student.g.style.opacity = 1;
  [p.inp, p.a2g, p.outBox, p.renBox, p.ceG, p.prompt, p.ans, p.fbl, p.sl, p.fb.head].forEach(e => e.style.opacity = 1);
  [...p.legs, p.fb.line, ...p.bars].forEach(e => e.style.strokeDashoffset = 0);
  [CMDS.slice(0, 2), CMDS.slice(2, 4), CMDS.slice(4, 6)].forEach((l, k) => p.cmd[k].textContent = l.join(' ') + (k === 2 ? ' …' : ''));
});
