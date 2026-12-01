// 메인홀 — 실사 컷 3장(NEW CARD → 벽 → 테이블)을 가로 트랙으로 잇고, 드래그로 "걸어가며" 둘러본다. 클릭은 카드 정보 보기에만 쓴다.
// 사용: openHall(rootEl,{base:'.'}) / closeHall()   (?debug=1 이면 실측 영역을 외곽선으로 표시)
const URLS = { css: new URL('./hall.css', import.meta.url).href, fonts: new URL('./fonts.css', import.meta.url).href };
const P = {
  CUT_PAR: 6,                   // 마우스 패럴랙스(px)
  ZW: 0.35,                     // 컷 경계 크로스페이드 구간 = 화면폭 x 0.35
  SHIFT: 0.10,                  // 크로스페이드 중 컷이 밀리는 양(화면폭 비율)
  WALL_FRAC: 0.45,              // 벽 컷에서 보드 한 장이 차지하는 화면폭 비율
  SK: 0.14, SD: 0.42,           // 트랙 스프링(약간 탄력)
  RAD: 0.0385, BAR: 88, THICK: 0.00556, PERS: 2400, WALL_N: 8
};
const IW = 2720, IH = 1536, AR = 604 / 956;
// ---- 실측(원본 px, 2720x1536) ----
const BOARDS = [[346, 702, 856, 1077], [1112, 701, 1598, 1076], [1864, 700, 2371, 1076]];   // hall_2_wall.jpg 흰 보드 3장
const BOARD_CATS = [['프리미엄', '프리미엄'], ['범용', '범용'], ['제휴', '제휴']];            // [표시명, cards.json group]
const TABLE = [142, 190, 2569, 1254];                                                       // hall_3_table.jpg 상판(윗면)
const GLASS_FRONT = [1023, 358, 1695, 1080];                                                // hall_4_new.jpg 유리 상자 앞 개구부
const GLASS_BACK = [1087, 430, 1631, 1055];                                                 // 유리 상자 뒷면 안쪽(카드가 떠 있는 공간)
const PEDESTAL = [993, 1140, 1726, 1536];                                                   // hall_4_new.jpg 흰 좌대 정면(전시 캡션 자리)
const WALLC = BOARDS.map(b => (b[0] + b[2]) / 2), WALL_CY = 889, TABLE_CY = (TABLE[1] + TABLE[3]) / 2;
const NEWC = {
  code: 'TGE4', name: 'the Green Edition4', sub: 'My First Luxury', detail: 'https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=TGE4',
  benefits: ['국내외 가맹점 1.5% M포인트 적립(전월 50만원 이상)', '여행·해외·다이닝 5% M포인트 적립(전월 100만원 이상)', '매년 15만원권 바우처'], fee: '200,000원',
  designs: [['기본', 'greencard_front.png', 'greencard_back.png'], ['파우더', 'greencard_powder_front.png', 'greencard_powder_back.png'], ['옴브레', 'greencard_ombre_front.png', 'greencard_ombre_back.png']]
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const sm = t => t * t * (3 - 2 * t);
// 감쇠 스프링 계단 응답(오버슛 약 8%, 0.8초 안착)
const ZT = 0.62, WN = 8.2, WD = WN * Math.sqrt(1 - ZT * ZT);
const spring = t => t <= 0 ? 0 : 1 - Math.exp(-ZT * WN * t) * (Math.cos(WD * t) + ZT / Math.sqrt(1 - ZT * ZT) * Math.sin(WD * t));

let S = null;
export function closeHall() {
  if (!S) return;
  const s = S; S = null;
  cancelAnimationFrame(s.raf);
  window.removeEventListener('keydown', s.onKey, true);
  window.removeEventListener('resize', s.onResize);
  window.removeEventListener('pointermove', s.onMove);
  window.removeEventListener('pointerup', s.onUp);
  s.el.remove();
}

export function openHall(rootEl, opts = {}) {
  closeHall();
  const base = (opts.base ?? '.').replace(/\/$/, '');
  const root = rootEl || document.body;
  const abs = p => new URL(base + '/' + p, document.baseURI).href;
  for (const [id, href] of [['hc-fonts-css', URLS.fonts], ['hl-css', URLS.css]]) {
    if (document.getElementById(id)) continue;
    const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
  }
  try { document.fonts.load('700 20px YouandiNewKrTitle'); document.fonts.load('500 20px YouandiNewKrText'); } catch (e) {}
  const dbg = /[?&]debug=1/.test(location.search);

  const el = document.createElement('div'); el.className = 'hl';
  el.innerHTML = `<div class="hl-v hl-v0"><div class="hl-par"><div class="hl-plate"></div></div></div>
<div class="hl-v hl-v1"><div class="hl-par"><div class="hl-plate"></div></div></div>
<div class="hl-v hl-v2"><div class="hl-par"><div class="hl-plate"></div></div></div>
<div class="hl-hint">드래그해서 둘러보기</div>
<div class="hl-ind"><span>NEW CARD</span><span>WALL</span><span>TABLE</span></div>
<div class="hl-cap"><b></b><span></span></div>
<div class="hl-scrim"></div><div class="hl-sl"></div><div class="hl-info"></div>`;
  root.appendChild(el);
  const $ = q => el.querySelector(q);
  const views = [0, 1, 2].map(i => $('.hl-v' + i));
  const plates = views.map(v => v.querySelector('.hl-plate'));
  const pars = views.map(v => v.querySelector('.hl-par'));
  const cap = $('.hl-cap'), info = $('.hl-info'), hint = $('.hl-hint'), sl = $('.hl-sl'), inds = [...el.querySelectorAll('.hl-ind span')];

  const st = S = {
    el, raf: 0, data: [], map: { back: {}, plain: {}, edge: {} }, ready: false,
    par: { tx: 0, ty: 0, x: 0, y: 0, vx: 0, vy: 0 }, s: 0, sv: 0, sT: 0, built: [false, false, false], dom: -1,
    cards: [], newCard: null, newDesign: 0, autoA: 20, sel: null, last: 0, drag: null, L: {}, hintOn: true, wheelT: 0,
    onKey: null, onResize: null, onMove: null, onUp: null
  };
  el.__hall = st;
  const L = st.L;

  // ---------- 레이아웃 / 트랙 ----------
  function tableGeom() {
    const n = (st.cards.length || 48), px = (TABLE[2] - TABLE[0]) * 0.05, py = (TABLE[3] - TABLE[1]) * 0.07, W = TABLE[2] - TABLE[0] - 2 * px, H = TABLE[3] - TABLE[1] - 2 * py;
    let best = null;
    for (let cols = 6; cols <= 16; cols++) {
      const rows = Math.ceil(n / cols); if (cols * rows !== n) continue;       // 빈칸 없는 격자만
      const h = Math.min(H / (rows + (rows - 1) * 0.22), W / (cols * AR + (cols - 1) * 0.22));
      if (!best || h > best.h) best = { cols, rows, h };
    }
    if (!best) best = { cols: 12, rows: Math.ceil(n / 12), h: 190 };
    const ch = Math.floor(best.h), cw = ch * AR, g = ch * 0.22, cols = best.cols, rows = best.rows;
    const gx = Math.min((W - cols * cw) / Math.max(1, cols - 1), g * 1.5), gw = cols * cw + (cols - 1) * gx, gh = rows * ch + (rows - 1) * g;
    const x0 = (TABLE[0] + TABLE[2]) / 2 - gw / 2, y0 = (TABLE[1] + TABLE[3]) / 2 - gh / 2;
    return { cols, rows, ch, cw, gx, g, box: [x0, y0, x0 + gw, y0 + gh] };
  }
  function layout() {
    const vw = el.clientWidth || innerWidth, vh = el.clientHeight || innerHeight;
    L.vw = vw; L.vh = vh; L.narrow = vw < 760 || vw / vh < 0.85;
    const cover = Math.max(vw / IW, vh / IH) * 1.02, tg = st.tableGrid = tableGeom();
    const Kn = cover, Kw = Math.max(cover, P.WALL_FRAC * vw / 510), Kt = Math.max(cover, (vh - P.BAR - 60) / (tg.box[3] - tg.box[1]));
    L.K = [Kn, Kw, Kt];
    plates.forEach((p, i) => p.style.setProperty('--u', (1 / L.K[i]).toFixed(4) + 'px'));
    const Z = L.Z = P.ZW * vw, wspan = (WALLC[2] - WALLC[0]) * Kw;
    L.a1 = Z; L.b1 = Z + wspan; L.a2 = L.b1 + Z;
    const m = 40, half = (vw / 2 - m) / Kt, gw = tg.box[2] - tg.box[0], tcx = (TABLE[0] + TABLE[2]) / 2;
    L.tc0 = L.tc1 = tcx; if (gw * Kt > vw - 2 * m) { L.tc0 = tg.box[0] + half; L.tc1 = tg.box[2] - half; }
    L.Tspan = (L.tc1 - L.tc0) * Kt; L.b2 = L.a2 + L.Tspan; L.S = L.b2; L.wspan = wspan;
    L.snaps = [0, ...WALLC.map(c => Z + (c - WALLC[0]) * Kw), L.a2];
    st.s = clamp(st.s, 0, L.S); st.sT = clamp(st.sT, 0, L.S);
    const availH = vh - P.BAR;
    if (L.narrow) { L.Hsel = Math.min(vh * 0.36, (vw - 48) * 0.8 / AR, 760); L.selX = vw / 2; L.selY = 76 + L.Hsel / 2 + 8; }
    else { L.Hsel = Math.min(availH * 0.74, 820); L.selX = vw * 0.33; L.selY = availH / 2 + 4; }
    L.Wsel = L.Hsel * AR;
    positionInfo();
  }
  st.onResize = layout; window.addEventListener('resize', layout);

  function positionInfo() {
    if (!L.vw) return;
    const w = L.narrow ? Math.min(L.vw - 48, 560) : Math.min(400, Math.max(320, L.vw * 0.3));
    info.style.width = w + 'px';
    let left, top;
    if (L.narrow) { left = (L.vw - w) / 2; top = L.selY + L.Hsel / 2 + 22; }
    else { left = L.selX + L.Wsel / 2 + Math.max(48, L.vw * 0.04); top = 0; }
    const maxH = L.vh - P.BAR - 12 - (L.narrow ? top : 76);
    info.style.maxHeight = Math.max(200, maxH) + 'px';
    const h = Math.min(info.offsetHeight || 0, Math.max(200, maxH));
    if (!L.narrow) top = clamp((L.vh - P.BAR) / 2 - h / 2, 76, Math.max(76, L.vh - P.BAR - 12 - h));
    info.style.left = left + 'px'; info.style.top = top + 'px';
    info.style.borderRadius = (Math.min(w, h || w) * P.RAD).toFixed(2) + 'px';
    info.style.setProperty('--br', (44 * P.RAD).toFixed(2) + 'px'); info.style.setProperty('--br2', (32 * P.RAD).toFixed(2) + 'px');
  }

  // ---------- 데이터 ----------
  const clean = a => (a || []).filter(t => t && !/^\s*·/.test(t) && (t.match(/\(/g) || []).length === (t.match(/\)/g) || []).length);
  const backOf = c => c.kind === 'new' ? { src: abs('assets/cards/' + NEWC.designs[st.newDesign][2]) }
    : st.map.back[c.data.code] ? { src: abs('assets/cards/history/back/' + st.map.back[c.data.code]) } : { plain: st.map.plain[c.data.code] || '#cfcfcf', mask: c.frontSrc };
  const frontOf = c => c.kind === 'new' ? abs('assets/cards/' + NEWC.designs[st.newDesign][1]) : c.frontSrc;
  const edgeOf = c => c.kind === 'new' ? (st.map.edge['TGE4_' + st.newDesign] || '#bbb') : (st.map.edge[c.data.code] || '#bbb');
  (async () => {
    try { st.data = await fetch(abs('assets/cards/history/cards.json')).then(r => r.json()); } catch (e) { console.warn('cards.json 로드 실패', e); }
    try { st.map = await fetch(abs('assets/cards/history/back/_map.json')).then(r => r.json()); } catch (e) { console.warn('뒷면 맵 로드 실패', e); }
    if (S !== st) return;
    st.cards = st.data.map(d => ({ kind: 'std', data: d, name: d.name_ko, group: d.group, frontSrc: abs('assets/cards/history/' + d.file) }));
    st.newCard = { kind: 'new', data: NEWC, name: NEWC.name, group: 'NEW CARD' };
    st.ready = true; layout(); ensureBuilt(0);
    setTimeout(() => { ensureBuilt(1); }, 900); setTimeout(() => { ensureBuilt(2); }, 1800); schedulePreload();
  })();
  requestAnimationFrame(() => el.classList.add('on'));

  // ---------- 프리로드(NEW 먼저 → 나머지 컷 → 카드) ----------
  let preQ = null;
  function schedulePreload() {
    if (preQ) return;
    preQ = [abs('assets/main_real/hall_2_wall.jpg'), abs('assets/main_real/hall_3_table.jpg')];
    st.cards.forEach(c => preQ.push(c.frontSrc));
    NEWC.designs.forEach(d => { preQ.push(abs('assets/cards/' + d[1])); preQ.push(abs('assets/cards/' + d[2])); });
    st.cards.forEach(c => { const b = backOf(c); if (b.src) preQ.push(b.src); });
    const idle = window.requestIdleCallback || (f => setTimeout(f, 40));
    const step = () => { if (S !== st || !preQ.length) return; new Image().src = preQ.shift(); idle(step, { timeout: 400 }); };
    setTimeout(() => idle(step, { timeout: 400 }), 600);
  }

  // ---------- 3D 카드(앞/뒤/두께) ----------
  function build3D(W, H, c) {
    const r = document.createElement('div'); r.className = 'hl-3d';
    r.style.width = W + 'px'; r.style.height = H + 'px';
    r.style.setProperty('--tw', (W * P.THICK) + 'px'); r.style.setProperty('--t2', (W * P.THICK / 2) + 'px'); r.style.setProperty('--ec', edgeOf(c));
    r.innerHTML = '<i class="sl"></i><i class="sr"></i><div class="bk"></div><img class="f" alt="">';
    set3D(r, c); return r;
  }
  function set3D(r, c) {
    const f = r.querySelector('.f'), bk = r.querySelector('.bk'), b = backOf(c);
    f.src = frontOf(c); r.style.setProperty('--ec', edgeOf(c));
    bk.style.cssText = '';
    if (b.src) bk.style.backgroundImage = `url("${b.src}")`;
    else { bk.style.backgroundColor = b.plain; bk.style.webkitMask = bk.style.mask = `url("${b.mask}") center/100% 100% no-repeat`; }   // 뒷면 원본 없음 → 앞면 알파 모양의 단색 판
  }
  function showCap(c) { cap.querySelector('b').textContent = c.name; cap.querySelector('span').textContent = c.group; cap.classList.add('on'); }
  function bindCard(c, holder) {
    holder._c = c; c.holder = holder;
    holder.addEventListener('pointerenter', () => { if (st.sel) return; showCap(c); const b = backOf(c); if (b.src) new Image().src = b.src; });
    holder.addEventListener('pointerleave', () => cap.classList.remove('on'));
  }

  // ---------- 컷 구성(1회) ----------
  const dbgRect = (plate, r, txt, cls) => { const d = document.createElement('div'); d.className = 'hl-dbg' + (cls ? ' ' + cls : ''); d.style.cssText = `left:${r[0]}px;top:${r[1]}px;width:${r[2] - r[0]}px;height:${r[3] - r[1]}px`; d.textContent = txt || ''; plate.appendChild(d); };
  const addBg = (plate, file) => { const im = document.createElement('img'); im.className = 'bgp'; im.alt = ''; im.src = abs('assets/main_real/' + file); plate.appendChild(im); };
  const mkCardEl = (c, x, y, w, h) => {
    const d = document.createElement('div'); d.className = 'hl-c'; d.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px`;
    const im = document.createElement('img'); im.alt = ''; im.src = c.frontSrc; im.decoding = 'async'; d.appendChild(im); bindCard(c, d); return d;
  };
  // 보드 위 격자: 4열 x 2행(보드당 대표 8장), 전 보드 동일 크기·간격, 보드 안 중앙. 전체 48장은 테이블 컷에서.
  const PAD = 28;
  function wallGrid() {
    const w = Math.min(...BOARDS.map(b => b[2] - b[0])) - 2 * PAD, h = Math.min(...BOARDS.map(b => b[3] - b[1])) - 2 * PAD;
    const ch = Math.floor(Math.min(h / (2 + 0.21), w / (4 * AR + 3 * 0.21))); return { ch, cw: ch * AR, g: ch * 0.21 };
  }
  function buildNew() {
    const plate = plates[0]; addBg(plate, 'hall_4_new.jpg');
    const gb = GLASS_BACK, Hn = Math.round((gb[3] - gb[1]) * 0.76), Wn = Hn * AR, cx = (gb[0] + gb[2]) / 2, cy = (gb[1] + gb[3]) / 2 - 8;
    const hold = document.createElement('div'); hold.className = 'hl-n'; hold.style.cssText = `left:${(cx - Wn / 2).toFixed(1)}px;top:${(cy - Hn / 2).toFixed(1)}px;width:${Wn}px;height:${Hn}px`;
    const c = st.newCard; bindCard(c, hold);
    c.root3 = build3D(Wn, Hn, c); hold.appendChild(c.root3); plate.appendChild(hold); st.newBox = [cx - Wn / 2, cy - Hn / 2, cx + Wn / 2, cy + Hn / 2];
    const gl = document.createElement('div'); gl.className = 'hl-glare'; gl.style.cssText = `left:${GLASS_FRONT[0]}px;top:${GLASS_FRONT[1]}px;width:${GLASS_FRONT[2] - GLASS_FRONT[0]}px;height:${GLASS_FRONT[3] - GLASS_FRONT[1]}px`; gl.innerHTML = '<i></i>'; plate.appendChild(gl);
    // 좌대 정면의 전시 캡션(실사 위에 붙은 것처럼 판과 함께 움직임)
    const pc = document.createElement('div'); pc.className = 'hl-pcap';
    pc.style.cssText = `left:${PEDESTAL[0]}px;width:${PEDESTAL[2] - PEDESTAL[0]}px;top:${PEDESTAL[1] + 42}px`;
    pc.innerHTML = `<b>NEW CARD</b><span>${esc(NEWC.name)}</span>`; plate.appendChild(pc);
    if (dbg) { dbgRect(plate, GLASS_FRONT, 'glass front'); dbgRect(plate, GLASS_BACK, 'glass inner'); dbgRect(plate, st.newBox, 'card', 'g'); dbgRect(plate, PEDESTAL, 'pedestal'); }
  }
  function buildWall() {
    const plate = plates[1]; addBg(plate, 'hall_2_wall.jpg'); const G = st.wallG = wallGrid();
    BOARDS.forEach((bd, b) => {
      const lab = document.createElement('div'); lab.className = 'hl-lab'; lab.textContent = BOARD_CATS[b][0];
      lab.style.left = bd[0] + 'px'; lab.style.top = `calc(${bd[1]}px - 34*var(--u))`; plate.appendChild(lab);
      const items = st.cards.filter(c => c.group === BOARD_CATS[b][1]).slice(0, P.WALL_N);
      const gw = 4 * G.cw + 3 * G.g, gh = 2 * G.ch + G.g, x0 = (bd[0] + bd[2]) / 2 - gw / 2, y0 = (bd[1] + bd[3]) / 2 - gh / 2;
      items.forEach((c, i) => plate.appendChild(mkCardEl(c, x0 + (i % 4) * (G.cw + G.g), y0 + Math.floor(i / 4) * (G.ch + G.g), G.cw, G.ch)));
      if (dbg) { dbgRect(plate, bd, 'board ' + b); dbgRect(plate, [x0, y0, x0 + gw, y0 + gh], 'cards', 'g'); }
    });
  }
  function buildTable() {
    const plate = plates[2]; addBg(plate, 'hall_3_table.jpg'); const tg = st.tableGrid = tableGeom();
    st.cards.forEach((c, i) => plate.appendChild(mkCardEl(c, tg.box[0] + (i % tg.cols) * (tg.cw + tg.gx), tg.box[1] + Math.floor(i / tg.cols) * (tg.ch + tg.g), tg.cw, tg.ch)));
    if (dbg) { dbgRect(plate, TABLE, 'table top'); dbgRect(plate, tg.box, 'cards', 'g'); }
  }
  function ensureBuilt(k) {
    if (st.built[k] || !st.ready) return;
    st.built[k] = true; [buildNew, buildWall, buildTable][k](); layout();
  }

  // ---------- 카드 선택(앞뒤가 보이게 한 바퀴 돌며 등장) ----------
  const sec = (h, t) => t ? `<section><h3>${h}</h3><p>${esc(t)}</p></section>` : '';
  function buildInfo(c) {
    const d = c.data; let head, s1, s2, fee;
    if (c.kind === 'new') {
      head = `<div class="g">NEW CARD</div><h2>${esc(d.name)}</h2><div class="sb">${esc(d.sub)}</div>`;
      s1 = sec('핵심 혜택', d.benefits[0]); s2 = sec('상세', d.benefits.slice(1).join('\n'));
      fee = `<section><h3>연회비 · 유의사항</h3><p>연회비 ${esc(d.fee)}</p><p class="src">출처 hyundaicard.com (2026-12-01 기준)</p></section>`;
    } else {
      const ben = clean(d.key_benefits), af = d.annual_fee || {};
      head = `<div class="g">${esc(d.group)}</div><h2>${esc(d.name_ko)}</h2>`;
      s1 = sec('핵심 혜택', ben[0]); s2 = sec('상세', ben.slice(1).join('\n'));
      const fl = [af.domestic, af.overseas && af.overseas !== af.domestic ? af.overseas : ''].filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('');
      fee = `<section><h3>연회비 · 유의사항</h3>${fl}<p class="src">출처 hyundaicard.com</p></section>`;
    }
    const ds = c.kind === 'new' ? `<div class="ds">${NEWC.designs.map((x, i) => `<button data-d="${i}" class="${i === st.newDesign ? 'on' : ''}">${x[0]}</button>`).join('')}</div>` : '';
    const tip = '<div class="tip">카드를 클릭하거나 드래그하면 앞뒤가 바뀝니다</div>';
    const url = c.kind === 'new' ? d.detail : d.detail_url;
    info.innerHTML = `<button class="ix" aria-label="close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 5l14 14M19 5L5 19"/></svg></button>${head}${ds}${tip}${s1}${s2}${fee}<a class="go" href="${esc(url)}" target="_blank" rel="noopener" data-url="${esc(url)}">카드 자세히 보기</a>`;
    info.scrollTop = 0; positionInfo();
  }
  const rectOf = c => { const r = c.holder.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width }; };
  function select(c) {
    if (st.sel || !c) return;
    const r = rectOf(c); cap.classList.remove('on');
    const root3 = build3D(L.Wsel, L.Hsel, c);
    const wrap = document.createElement('div'); wrap.className = 'hl-sc'; wrap.style.width = L.Wsel + 'px'; wrap.style.height = L.Hsel + 'px'; wrap._c = c;
    const inner = document.createElement('div'); inner.style.cssText = `position:absolute;left:${-L.Wsel / 2}px;top:${-L.Hsel / 2}px;width:${L.Wsel}px;height:${L.Hsel}px;transform-style:preserve-3d`;
    inner.appendChild(root3); wrap.appendChild(inner); sl.appendChild(wrap);
    const ry0 = c.kind === 'new' ? st.autoA : 0;
    let rend = Math.ceil(ry0 / 360) * 360; if (rend - ry0 < 200) rend += 360; if (c.kind !== 'new') rend = 360;
    st.sel = { c, wrap, inner, root3, t0: performance.now(), dir: 1, from: r, ry0, rend, fl: 0, flT: 0, flipDrag: false, ang: ry0 };
    c.holder.style.visibility = 'hidden';
    buildInfo(c); setTimeout(() => { if (st.sel && st.sel.c === c && st.sel.dir === 1) info.classList.add('on'); }, 500);
    el.classList.add('sel');
  }
  function deselect() {
    const s = st.sel; if (!s || s.dir < 0) return;
    info.classList.remove('on'); el.classList.remove('sel');
    s.from = rectOf(s.c); s.dir = -1; s.t0 = performance.now(); s.a0 = s.ang;
    const base = s.c.kind === 'new' ? (st.autoA + 4) % 360 : 0, k = Math.ceil((s.a0 + 120 - base) / 360);
    s.a1 = base + 360 * k;                                            // 앞면(또는 자동회전 위상)으로 복귀, 최소 120도 이상 돌며 귀환
  }
  function frameSel(now) {
    const s = st.sel; if (!s) return;
    const t = (now - s.t0) / 1000;
    s.fl += (s.flT - s.fl) * (s.flipDrag && st.drag ? 0.5 : 0.14);
    let X, Y, sc, ang;
    if (s.dir > 0) {
      const e = spring(t);
      X = lerp(s.from.cx, L.selX, e); Y = lerp(s.from.cy, L.selY, e); sc = lerp(s.from.w / L.Wsel, 1, e); ang = lerp(s.ry0, s.rend, e) + s.fl;
    } else {
      const p = clamp(t / 0.5, 0, 1), e = ease(p);
      X = lerp(L.selX, s.from.cx, e); Y = lerp(L.selY, s.from.cy, e); sc = lerp(1, s.from.w / L.Wsel, e);
      ang = lerp(s.a0, s.a1, e);
      if (p >= 1) { s.c.holder.style.visibility = ''; s.wrap.remove(); st.sel = null; return; }
    }
    s.ang = ang;
    s.wrap.style.transform = `translate(${X.toFixed(2)}px,${Y.toFixed(2)}px) scale(${sc.toFixed(5)})`;
    s.inner.style.transform = `perspective(${P.PERS}px) rotateY(${ang.toFixed(2)}deg)`;
  }
  info.addEventListener('click', e => {
    if (e.target.closest('.ix')) { deselect(); return; }
    const a = e.target.closest('a.go');
    if (a) { e.preventDefault(); window.open(a.dataset.url, '_blank', 'noopener'); return; }
    const b = e.target.closest('button[data-d]');
    if (b && st.sel && st.sel.c.kind === 'new') {
      st.newDesign = +b.dataset.d; set3D(st.sel.root3, st.sel.c); set3D(st.newCard.root3, st.newCard);
      info.querySelectorAll('.ds button').forEach((q, k) => q.classList.toggle('on', k === st.newDesign));
    }
  });

  // ---------- 트랙: 드래그/휠/키로 s 를 민다 ----------
  function settle(proj) {                   // 놓은 뒤 가장 가까운 컷(보드)로 붙음. 테이블 안쪽은 자유 정지.
    proj = clamp(proj, 0, L.S);
    if (proj >= L.a2) { st.sT = proj; return; }
    let best = L.snaps[0]; for (const p of L.snaps) if (Math.abs(p - proj) < Math.abs(best - proj)) best = p;
    st.sT = best;
  }
  const hideHint = () => { if (st.hintOn) { st.hintOn = false; hint.classList.add('off'); } };
  el.addEventListener('wheel', e => {
    e.preventDefault(); e.stopPropagation();
    if (e.target.closest('.hl-info')) { info.scrollTop += e.deltaY; return; }
    if (st.sel) return;
    let dx = e.deltaX, dy = e.deltaY; if (e.deltaMode === 1) { dx *= 16; dy *= 16; }
    st.sT = clamp(st.sT + (Math.abs(dx) > Math.abs(dy) ? dx : dy), 0, L.S); hideHint();
    clearTimeout(st.wheelT); st.wheelT = setTimeout(() => settle(st.sT), 140);
  }, { passive: false });
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button,a,.hl-info')) return;
    st.drag = { x: e.clientX, y: e.clientY, lx: e.clientX, moved: false, hist: [] };
    el.classList.add('drag');
  });
  st.onMove = e => {
    st.par.tx = clamp(e.clientX / (el.clientWidth || innerWidth) * 2 - 1, -1, 1); st.par.ty = clamp(e.clientY / (el.clientHeight || innerHeight) * 2 - 1, -1, 1);
    const d = st.drag; if (!d) return;
    const mx = e.clientX - d.lx; d.lx = e.clientX;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
    if (!d.moved) return;
    if (st.sel) { if (st.sel.dir > 0 && performance.now() - st.sel.t0 > 700) { st.sel.flT += mx * 0.6; st.sel.flipDrag = true; } return; }   // 선택 중: 드래그 = 카드 뒤집기(이동 잠금)
    st.s = st.sT = clamp(st.s - mx, 0, L.S); st.sv = 0;               // 즉시 반응(스프링 없음)
    d.hist.push([performance.now(), st.s]); if (d.hist.length > 8) d.hist.shift();
    hideHint();
  };
  st.onUp = e => {
    const d = st.drag; if (!d) return; st.drag = null; el.classList.remove('drag');
    const s = st.sel;
    if (s && d.moved) { if (s.flipDrag) { s.flT = Math.round(s.flT / 180) * 180; s.flipDrag = false; } return; }
    if (d.moved) {
      const h = d.hist, n = performance.now(); let v = 0;
      if (h.length > 1 && n - h[h.length - 1][0] < 90) { const a = h[Math.max(0, h.length - 5)], b = h[h.length - 1]; v = (b[1] - a[1]) / Math.max(16, b[0] - a[0]); }
      settle(st.s + clamp(v * 260, -0.5 * L.vw, 0.5 * L.vw)); return;                                 // 관성 투영 후 스냅
    }
    const t = e.target; if (!t.closest || t.closest('button,a,.hl-info')) return;
    if (s) {
      if (s.dir < 0 || performance.now() - s.t0 < 700) return;
      if (t.closest('.hl-sc')) s.flT = (Math.round(s.flT / 180) + 1) * 180; else deselect();
      return;
    }
    const h = t.closest('.hl-c, .hl-n'); if (h && h._c) select(h._c);
  };
  window.addEventListener('pointermove', st.onMove, { passive: true });
  window.addEventListener('pointerup', st.onUp);
  st.onKey = e => {
    if (e.key === 'Escape') { if (st.sel) { e.stopImmediatePropagation(); deselect(); } return; }
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); e.stopImmediatePropagation(); if (st.sel) return; hideHint();
    const dir = e.key === 'ArrowRight' ? 1 : -1, cur = st.sT;
    if (dir > 0 && cur >= L.a2 - 2) st.sT = clamp(cur + 0.3 * L.vw, 0, L.S);
    else if (dir < 0 && cur > L.a2 + 2) st.sT = Math.max(L.a2, cur - 0.3 * L.vw);
    else { const pts = L.snaps; st.sT = dir > 0 ? (pts.find(p => p > cur + 8) ?? cur) : ([...pts].reverse().find(p => p < cur - 8) ?? cur); }
  };
  window.addEventListener('keydown', st.onKey, true);

  // ---------- 프레임 ----------
  // 트랙 위치 s -> 각 컷의 (불투명도, 밀림, 배율, 사진 판 중심 x)
  function stateAt(s) {
    const sh = P.SHIFT * L.vw, o = [{ w: 0, dx: 0, sc: 1, cx: 1360 }, { w: 0, dx: 0, sc: 1, cx: WALLC[0] }, { w: 0, dx: 0, sc: 1, cx: (L.tc0 || 1360) }];
    const wcx = x => WALLC[0] + clamp(x - L.a1, 0, L.wspan) / L.K[1], tcx = x => L.tc0 + clamp(x - L.a2, 0, L.Tspan) / L.K[2];
    const zone = (lo, hi, p) => { const e = sm(p); o[lo].w = 1; o[lo].dx = -e * sh; o[lo].sc = 1 + 0.04 * e; o[hi].w = e; o[hi].dx = (1 - e) * sh; o[hi].sc = 1.04 - 0.04 * e; };
    o[1].cx = wcx(s); o[2].cx = tcx(s);
    if (s <= 0) o[0].w = 1;
    else if (s < L.a1) zone(0, 1, s / L.Z);
    else if (s <= L.b1) o[1].w = 1;
    else if (s < L.a2) zone(1, 2, (s - L.b1) / L.Z);
    else o[2].w = 1;
    return o;
  }
  function tick(now) {
    if (S !== st) return;
    st.raf = requestAnimationFrame(tick);
    const dtRaw = st.last ? Math.min(0.05, (now - st.last) / 1000) : 1 / 60; st.last = now;
    if (!L.K) return;
    if (el.clientWidth !== L.vw || el.clientHeight !== L.vh) layout();     // 창 크기 변경 대응
    const f = dtRaw * 60, ts = now / 1000, pr = st.par;
    for (let r = f; r > 0; r -= 1) {
      const h = Math.min(1, r);
      pr.vx += ((pr.tx * 0.9 - pr.x) * 0.10 - pr.vx * 0.28) * h; pr.vy += ((pr.ty * 0.9 - pr.y) * 0.10 - pr.vy * 0.28) * h; pr.x += pr.vx * h; pr.y += pr.vy * h;
      if (!st.drag || !st.drag.moved || st.sel) { st.sv += ((st.sT - st.s) * P.SK - st.sv * P.SD) * h; st.s += st.sv * h; }
    }
    st.s = clamp(st.s, -L.vw * 0.04, L.S + L.vw * 0.04);
    const o = stateAt(clamp(st.s, 0, L.S)); let dom = 0; o.forEach((v, i) => { if (v.w >= o[dom].w) dom = i; });
    const ovs = st.s < 0 ? -st.s : st.s > L.S ? L.S - st.s : 0;              // 양 끝에서 살짝 더 밀리는 탄력
    for (let i = 0; i < 3; i++) {
      const v = views[i], a = o[i];
      if (a.w > 0.002) { ensureBuilt(i); if (!v.classList.contains('show')) v.classList.add('show'); } else { if (v.classList.contains('show')) v.classList.remove('show'); continue; }
      v.style.opacity = a.w.toFixed(3); v.style.zIndex = i; v.style.transform = `translateX(${(a.dx + ovs * 0.3).toFixed(1)}px) scale(${a.sc.toFixed(4)})`;
      const K = L.K[i], cx = clamp(a.cx, L.vw / (2 * K), IW - L.vw / (2 * K)), x = L.vw / 2 - cx * K;
      const cy = i === 0 ? IH / 2 : i === 1 ? WALL_CY : TABLE_CY, yc = i === 0 ? (L.vh - IH * K) / 2 : (L.vh - P.BAR) / 2 + 6 - cy * K, y = clamp(yc, L.vh - IH * K, 0);
      plates[i].style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${K.toFixed(5)})`;
      pars[i].style.transform = `translate(${(pr.x * P.CUT_PAR).toFixed(2)}px,${(pr.y * P.CUT_PAR).toFixed(2)}px)`;
    }
    if (dom !== st.dom) {
      st.dom = dom; views.forEach((v, i) => v.classList.toggle('ndom', i !== dom)); inds.forEach((n, i) => n.classList.toggle('on', i === dom));
      if (cap.classList.contains('on')) cap.classList.remove('on');
    }
    if (st.newCard && st.newCard.root3 && o[0].w > 0.002) {
      st.autoA = (st.autoA + dtRaw * 9) % 360;                          // 아주 천천히 Y축 회전
      st.newCard.holder.style.transform = `translateY(${(Math.sin(ts * 0.9) * 4).toFixed(2)}px)`;
      st.newCard.root3.style.transform = `perspective(1700px) rotateY(${st.autoA.toFixed(2)}deg)`;
    }
    frameSel(now);
  }
  layout();
  st.raf = requestAnimationFrame(tick);
  return st;
}
