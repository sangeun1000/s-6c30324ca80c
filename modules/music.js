// 뮤직라이브러리 독립 모듈 — 단일 WebGL 캔버스 원통 캐러셀 + 스프링 물리.
// 사용: openMusic(rootEl,{base:'.'}) / closeMusic()   (three는 importmap)
import * as THREE from 'three';

const CSS_URL = new URL('./music.css', import.meta.url).href;
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';

// 튜닝 값
const P = {
  N: 16,
  // 관성+스냅 물리 (초 단위, 고정 스텝 적분)
  OM: 11,           // 스냅 스프링 각진동수(rad/s) → k=OM^2
  ZETA: 0.56,       // 감쇠비(언더댐핑, 오버슛 약 5~8%)
  FRIC: 7,          // 입력 중 속도 감쇠(1/s)
  GAIN: 0.55,       // 휠 임펄스 이득
  LOOK: 0.13,       // 손뗌 시 착지 예측 시간(s)
  MAXV: 16,         // 속도 상한(장/초)
  PULL: 2.5,        // 스프링 변위 상한(장거리 이동 시 폭주 방지)
  STEP: 1 / 240,    // 적분 고정 스텝
  R: 2.5,           // 원통 반경
  W: 0.86,         // 카드 한 변(월드)
  CAM: 1.3,         // 카메라가 링 중심에서 앞쪽으로 이동한 거리 (중앙 카드는 멀고 가장자리는 가깝게)
  HFOV: 90,         // 가로 시야각
  WHEEL_PX: 170,    // 휠 1카드당 픽셀
  RELEASE_MS: 70,   // 입력이 끊긴 뒤 손뗌으로 간주하는 시간
  LIMIT: 15,        // 곡당 재생 초
  VIS: 4.4,         // 렌더하는 카드 범위
  PX: 0.02,         // 배경 패럴랙스 강도
  DIM: 0.75         // 배경 밝기
};

const VERT = `
uniform float uTheta, uAng, uR, uH, uS, uSk;
varying vec2 vUv;
void main(){
  vUv = uv;
  float phi = uTheta + position.x * uAng * uS + uSk * position.y;
  vec3 p = vec3(uR * sin(phi), position.y * uH * uS, -uR * cos(phi));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform sampler2D uMap;
uniform float uCA;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5;
  float r = 0.0385;
  vec2 q = abs(p) - (0.5 - r);
  float sd = length(max(q, 0.0)) - r;
  float aa = max(fwidth(sd), 1e-5);
  if (sd > aa) discard;
  float m = 1.0 - smoothstep(-aa, aa, sd);
  vec3 c;
  c.r = texture2D(uMap, vUv + vec2(uCA, 0.0)).r;
  c.g = texture2D(uMap, vUv).g;
  c.b = texture2D(uMap, vUv - vec2(uCA, 0.0)).b;
  gl_FragColor = vec4(c, m);
}`;

const BG_VERT = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;
const BG_FRAG = `
uniform sampler2D uImg, uDep;
uniform vec2 uOff, uAsp; // uAsp: cover 스케일(x,y)
uniform float uStr, uDim;
varying vec2 vUv;
void main(){
  vec2 uv = (vUv - 0.5) * uAsp / 1.04 + 0.5;
  float d = texture2D(uDep, uv).r - 0.5;
  uv -= uOff * d * uStr;
  vec3 c = texture2D(uImg, uv).rgb * uDim;
  gl_FragColor = vec4(c, 1.0);
}`;

let S = null; // 현재 인스턴스
const mod = (a, n) => ((a % n) + n) % n;
const wrap = (d, n) => mod(d + n / 2, n) - n / 2;
const pad = n => String(n).padStart(2, '0');
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function closeMusic() {
  if (!S) return;
  const s = S; S = null;
  cancelAnimationFrame(s.raf);
  try { s.player.pause(); s.player.removeAttribute('src'); s.player.load(); } catch (e) {}
  window.removeEventListener('keydown', s.onKey, true);
  window.removeEventListener('resize', s.onResize);
  window.removeEventListener('pointermove', s.onMove); s.offPar && s.offPar();
  window.removeEventListener('pointerup', s.onUp);
  window.removeEventListener('pointercancel', s.onUp);
  try {
    s.geo && s.geo.dispose();
    s.mats.forEach(m => m.dispose());
    s.texs.forEach(t => t.dispose());
    s.renderer && (s.renderer.dispose(), s.renderer.forceContextLoss && s.renderer.forceContextLoss());
  } catch (e) {}
  s.el.remove();
  if (s.link) s.link.remove();
}

export function openMusic(rootEl, opts = {}) {
  closeMusic();
  const base = (opts.base ?? '.').replace(/\/$/, '');
  const root = rootEl || document.body;
  const N = P.N;

  // 제스처 안에서 오디오 엘리먼트 잠금 해제 (Safari) — 이후 이 하나만 재사용
  const player = new Audio();
  player.preload = 'auto';
  player.src = SILENT;
  player.play().catch(() => {});

  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = CSS_URL; document.head.appendChild(link);
  if (!document.getElementById('hc-fonts-css')) { const f = document.createElement('link'); f.id = 'hc-fonts-css'; f.rel = 'stylesheet'; f.href = new URL('./fonts.css', import.meta.url).href; document.head.appendChild(f); }

  const el = document.createElement('div');
  el.className = 'mlib';
  el.innerHTML = `
    <canvas class="mlib-cv"></canvas>
    <div class="mlib-brand"><img src="${new URL('../assets/brand/hc_lockup_white.png', import.meta.url).href}" alt="Hyundai Card"></div>
    <div class="mlib-label">MUSIC LIBRARY (${N})</div>
    <div class="mlib-tools">
      <button class="mlib-snd" aria-label="sound"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l4 6M21 9l-4 6"/></svg></button>
      <button class="mlib-x" aria-label="close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5"><path d="M5 5l14 14M19 5L5 19"/></svg></button>
    </div>
    <div class="mlib-info mv"><div class="mlib-line"></div><div class="mlib-gd"></div><div class="mlib-bar"><i></i></div></div>
    <div class="mlib-nums"></div>`;
  root.appendChild(el);
  const $ = q => el.querySelector(q);
  const cv = $('.mlib-cv'), info = $('.mlib-info'), lineEl = $('.mlib-line'), gdEl = $('.mlib-gd'), barI = $('.mlib-bar i'), numsEl = $('.mlib-nums');

  const st = S = {
    el, link, player, raf: 0, tracks: [], renderer: null, geo: null, mats: [], texs: [], meshes: [],
    cur: -2.4, target: 0, vel: 0, sat: 0, sk: 0, press: 0, acc: 0, dirty: true,
    U: { uS: { value: 1 }, uSk: { value: 0 } },
    input: { active: false, last: 0, dir: 0, drag: false, sx: 0, st0: 0, moved: false, lx: 0, dv: 0, lt: 0, down: false },
    settled: false, playIdx: -1, paused: false, muted: false, playT: 0, gMove: 1, numIdx: -1,
    ready: false, last: 0, nums: [], onKey: null, onResize: null, onMove: null, onUp: null, dbg: { frames: 0 }
  };
  el.__mlib = st; // 디버그/테스트용

  // ---------- three ----------
  const renderer = st.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0xF4F4F2, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
  camera.position.set(0, 0, P.CAM);
  const geo = st.geo = new THREE.PlaneGeometry(1, 1, 28, 1);
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const proj = new THREE.Vector3();
  let bgMat = null, bgAspect = 2720 / 1536;
  const par = { tx: 0, ty: 0, x: 0, y: 0, vx: 0, vy: 0 };

  function layout() {
    const vw = el.clientWidth || innerWidth, vh = el.clientHeight || innerHeight;
    renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh;
    camera.fov = clamp(2 * Math.atan(Math.tan(P.HFOV * Math.PI / 360) / camera.aspect) * 180 / Math.PI, 34, 95);
    camera.setViewOffset(vw, vh, 0, vh * 0.045, vw, vh); // 카드 열을 약간 위로
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (bgMat) { const sa = vw / vh; bgMat.uniforms.uAsp.value.set(sa > bgAspect ? 1 : sa / bgAspect, sa > bgAspect ? bgAspect / sa : 1); }
    st.dirty = true;
  }
  st.onResize = layout;
  window.addEventListener('resize', layout);
  layout();

  // ---------- 데이터 / 텍스처 ----------
  const url = t => `${base}/${t.audio}`;
  function loadTex(src, size = 512, keepAspect = false) {
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        let src2 = im;
        try {
          const c = document.createElement('canvas');
          if (keepAspect) { const k = Math.min(1, size / im.width); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); }
          else c.width = c.height = size;
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); src2 = c;
        } catch (e) {}
        const t = new THREE.Texture(src2);
        t.anisotropy = aniso; t.needsUpdate = true;
        res(t);
      };
      im.onerror = () => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#ddd'; x.fillRect(0, 0, 4, 4); const t = new THREE.Texture(c); t.needsUpdate = true; res(t); };
      im.src = src;
    });
  }

  (async () => {
    let tracks = [];
    try { tracks = await fetch(`${base}/assets/music/tracks.json`).then(r => r.json()); } catch (e) { console.warn('tracks.json 로드 실패', e); }
    if (S !== st) return;
    st.tracks = tracks = tracks.slice(0, N);
    const n = tracks.length; if (!n) return;
    const texs = await Promise.all(tracks.map(t => loadTex(`${base}/${t.cover}`)));
    if (S !== st) { texs.forEach(t => t.dispose()); return; }
    st.texs = texs;
    const [bi, bd] = await Promise.all([loadTex(`${base}/assets/music_bg/music_bg.jpg`, 2048, true), loadTex(`${base}/assets/music_bg/music_depth.png`, 1024, true)]);
    if (S !== st) { bi.dispose(); bd.dispose(); texs.forEach(t => t.dispose()); return; }
    bi.generateMipmaps = false; bi.minFilter = THREE.LinearFilter; bd.generateMipmaps = false; bd.minFilter = THREE.LinearFilter;
    bi.anisotropy = 1;
    st.texs.push(bi, bd);
    bgMat = st.bgMat = new THREE.ShaderMaterial({ vertexShader: BG_VERT, fragmentShader: BG_FRAG, depthTest: false, depthWrite: false,
      uniforms: { uImg: { value: bi }, uDep: { value: bd }, uOff: { value: new THREE.Vector2() }, uAsp: { value: new THREE.Vector2(1, 1) }, uStr: { value: P.PX }, uDim: { value: P.DIM } } });
    const bgm = new THREE.Mesh(geo, bgMat); bgm.frustumCulled = false; bgm.renderOrder = -1; scene.add(bgm);
    renderer.initTexture(bi); renderer.initTexture(bd);
    bgAspect = bi.image.width / bi.image.height; layout();
    for (let i = 0; i < n; i++) {
      const m = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, alphaToCoverage: true,
        uniforms: { uMap: { value: texs[i] }, uTheta: { value: 0 }, uAng: { value: 0 }, uR: { value: P.R }, uH: { value: P.W }, uCA: { value: 0 }, uS: st.U.uS, uSk: st.U.uSk }
      });
      st.mats.push(m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = false; mesh.visible = false;
      scene.add(mesh); st.meshes.push(mesh);
      renderer.initTexture(texs[i]);
    }
    // 번호
    numsEl.innerHTML = tracks.map((_, i) => `<button data-i="${i}">${pad(i + 1)}</button>`).join('');
    st.nums = Array.from(numsEl.children);
    st.ready = true; st.dirty = true; st.last = 0;
    el.classList.add('on');
  })();
  requestAnimationFrame(() => el.classList.add('on'));

  // ---------- 오디오 ----------
  function warm(i) {
    const t = st.tracks[mod(i, st.tracks.length)];
    if (t) try { fetch(url(t), { cache: 'force-cache' }).catch(() => {}); } catch (e) {}
  }
  function setMuted(m) { st.muted = m; player.muted = m; el.classList.toggle('muted', m); }
  function playTrack(idx) {
    const t = st.tracks[idx]; if (!t) return;
    st.playIdx = idx; st.playT = 0; st.paused = false;
    player.loop = false; player.src = url(t); player.currentTime = 0;
    player.volume = 0;
    const p = player.play();
    if (p && p.catch) p.catch(err => {
      if (S !== st || st.paused || (err && err.name !== 'NotAllowedError')) return;
      setMuted(true); player.play().catch(() => {});
    });
    warm(idx + 1); warm(idx - 1);
  }
  function togglePause() {
    if (!st.settled) return;
    if (st.paused) { st.paused = false; player.play().catch(() => {}); }
    else { st.paused = true; try { player.pause(); } catch (e) {} }
  }

  // ---------- 정보 ----------
  function setInfo(i) {
    const t = st.tracks[i]; if (!t) return;
    lineEl.textContent = `${t.title} — ${t.artist}`;
    gdEl.textContent = `${t.genre} · ${t.decade}`;
  }
  function setNum(i) {
    if (st.numIdx === i) return;
    st.numIdx = i;
    for (let k = 0; k < st.nums.length; k++) st.nums[k].classList.toggle('on', k === i);
  }

  // ---------- 이동 / 입력 ----------
  const inp = st.input;
  const kick = v => { st.vel = clamp(st.vel + v, -P.MAXV, P.MAXV); };
  function goToCard(i) {
    const n = st.tracks.length, base0 = Math.round(st.target);
    const t2 = base0 + wrap(i - mod(base0, n), n);
    kick(Math.sign(t2 - st.cur) * 2);
    st.target = t2; inp.active = false;
  }
  function step(dir) { kick(dir * 2); st.target = Math.round(st.target) + dir; inp.active = false; }
  // 입력은 목표값이 아니라 속도에 직접 임펄스(첫 프레임부터 움직임)
  function addImpulse(dv, dir) {
    inp.active = true; inp.last = performance.now();
    kick(dv); inp.dir = dir;
  }
  function release() {
    inp.active = false;
    const v = clamp(st.vel, -P.MAXV, P.MAXV);
    st.target = Math.round(st.cur + clamp(v * P.LOOK, -3, 3) + inp.dir * 0.2);
  }

  const onWheel = e => {
    e.preventDefault(); e.stopPropagation();
    let dx = e.deltaX, dy = e.deltaY, d;
    if (e.deltaMode === 1) { dx *= 16; dy *= 16; } else if (e.deltaMode === 2) { dx *= innerHeight; dy *= innerHeight; }
    d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    st.dbg.wheelT = performance.now(); st.dbg.curAtWheel = st.cur;
    d = clamp(d, -160, 160);                       // 마우스 휠/트랙패드 델타 정규화·상한
    if (d) addImpulse(d * P.FRIC / P.WHEEL_PX * (1 + Math.abs(d) / 60) * P.GAIN, d > 0 ? 1 : -1);
  };
  el.addEventListener('wheel', onWheel, { passive: false });

  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.stopPropagation();
    inp.drag = true; inp.down = true; inp.moved = false; inp.dv = 0; inp.lt = e.timeStamp; inp.sx = e.clientX; inp.lx = e.clientX; inp.st0 = e.clientX;
    inp.px = e.clientX; inp.py = e.clientY;
  });
  st.onMove = e => {
    if (!inp.drag) return;
    const dx = e.clientX - inp.lx; inp.lx = e.clientX;
    if (Math.abs(e.clientX - inp.st0) > 6) inp.moved = true;
    if (inp.moved && dx) {
      const pxc = Math.min(el.clientWidth * 0.16, 240);
      const du = -dx / pxc, dt = Math.max(0.004, (e.timeStamp - inp.lt) / 1000); inp.lt = e.timeStamp;
      inp.active = true; inp.last = performance.now(); inp.dir = du > 0 ? 1 : -1;
      st.cur += du; st.dirty = true;                       // 손가락을 1:1 추종
      inp.dv = inp.dv * 0.5 + (du / dt) * 0.5;
      st.vel = clamp(inp.dv, -P.MAXV, P.MAXV);
    }
  };
  st.onUp = e => {
    if (!inp.drag) return;
    inp.drag = false; inp.down = false;
    if (inp.moved) { release(); return; }
    // 클릭: 카드 판정
    const hit = pick(e.clientX, e.clientY);
    if (hit < 0) return;
    if (hit === mod(Math.round(st.cur), st.tracks.length) && st.settled) togglePause();
    else goToCard(hit);
  };
  const onPar = e => { par.tx = clamp(e.clientX / (el.clientWidth || innerWidth) * 2 - 1, -1, 1); par.ty = clamp(e.clientY / (el.clientHeight || innerHeight) * 2 - 1, -1, 1); };
  const onTilt = e => { if (e.gamma == null) return; par.tx = clamp(e.gamma / 25, -1, 1); par.ty = clamp((e.beta - 45) / 25, -1, 1); };
  window.addEventListener('pointermove', onPar, { passive: true });
  window.addEventListener('deviceorientation', onTilt, { passive: true });
  st.offPar = () => { window.removeEventListener('pointermove', onPar); window.removeEventListener('deviceorientation', onTilt); };
  window.addEventListener('pointermove', st.onMove);
  window.addEventListener('pointerup', st.onUp);
  window.addEventListener('pointercancel', st.onUp);

  numsEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) goToCard(+b.dataset.i); });
  $('.mlib-x').onclick = closeMusic;
  $('.mlib-snd').onclick = () => { setMuted(false); };
  st.onKey = e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); step(-1); }
    else if (e.key === 'Escape') { e.stopImmediatePropagation(); closeMusic(); }
    else if (e.key === ' ') { e.preventDefault(); e.stopImmediatePropagation(); togglePause(); }
  };
  window.addEventListener('keydown', st.onKey, true);

  // 카드 클릭 판정 (셰이더와 동일 수식으로 CPU 투영, 가장 가까운 카드)
  function cardPoint(theta, ang, R, H, lx, ly, out) {
    const phi = theta + lx * ang;
    return out.set(R * Math.sin(phi), ly * H, -R * Math.cos(phi));
  }
  function pick(px, py) {
    const n = st.tracks.length; if (!n) return -1;
    const rc = cv.getBoundingClientRect();
    let best = -1, bd = 1e9;
    const sp = st.sat, step0 = Math.PI * 2 / n * (1 + 0.15 * sp), ang = P.W / P.R * (1 + 0.15 * sp), R = P.R * (1 - 0.1 * sp), H = ang * R;
    for (let i = 0; i < n; i++) {
      const d = wrap(i - st.cur, n);
      if (Math.abs(d) > P.VIS) continue;
      const th = d * step0;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ok = true;
      for (let a = -0.5; a <= 0.5; a += 0.5) for (let b = -0.5; b <= 0.5; b += 1) {
        cardPoint(th, ang, R, H, a, b, proj); proj.project(camera);
        if (proj.z > 1) ok = false;
        const sx = rc.left + (proj.x * 0.5 + 0.5) * rc.width, sy = rc.top + (-proj.y * 0.5 + 0.5) * rc.height;
        if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
      }
      if (ok && px >= x0 && px <= x1 && py >= y0 && py <= y1 && Math.abs(d) < bd) { bd = Math.abs(d); best = i; }
    }
    return best;
  }

  // ---------- 프레임 ----------
  function tick(now) {
    if (S !== st) return;
    st.raf = requestAnimationFrame(tick);
    st.dbg.frames++;
    const dtRaw = st.last ? Math.min(0.05, (now - st.last) / 1000) : 1 / 60;
    st.last = now;
    if (!st.ready) return;
    const f = dtRaw * 60;

    // 손뗌 판정 (휠은 입력이 끊긴 뒤 RELEASE_MS)
    if (inp.active && !inp.drag && now - inp.last > P.RELEASE_MS) release();

    // 고정 스텝 적분 (60/120Hz 동일, 프레임 드랍 시에도 발산 없음)
    const n = st.tracks.length;
    const prev = st.cur;
    st.acc += dtRaw;
    const h = P.STEP, K = P.OM * P.OM, C = 2 * P.ZETA * P.OM, fr = Math.exp(-P.FRIC * h);
    let sub = 0;
    while (st.acc >= h && sub++ < 14) {
      st.acc -= h;
      if (inp.drag) { /* 위치는 포인터가 직접 지배 */ }
      else if (inp.active) { st.vel *= fr; st.cur += st.vel * h; }          // 입력 중: 마찰만 → 관성 글라이드
      else {
        const D = clamp(st.target - st.cur, -P.PULL, P.PULL);               // 놓으면 언더댐핑 스프링으로 착
        st.vel += (D * K - st.vel * C) * h;
        st.vel = clamp(st.vel, -P.MAXV, P.MAXV);
        st.cur += st.vel * h;
      }
    }
    if (st.acc > h * 14) st.acc = 0;
    if (inp.drag) { const stale = (performance.now() - inp.last) / 1000; st.vel = clamp(inp.dv * Math.exp(-stale / 0.05), -P.MAXV, P.MAXV); }
    const av = Math.abs(st.vel);
    const settledNow = !inp.active && !inp.drag && av < 0.06 && Math.abs(st.target - st.cur) < 0.012;
    if (settledNow) { st.cur = st.target; st.vel = 0; }
    const moved = st.cur !== prev;
    // 속도 반응 — 간격·반경 숨쉬기(sat), 진행방향 기울기(sk), 드래그 눌림(press)
    const satT = Math.min(1, av / 9);
    st.sat += (satT - st.sat) * (1 - Math.exp(-dtRaw * (satT > st.sat ? 22 : 6)));
    const skT = clamp(st.vel * 0.0075, -0.07, 0.07);
    st.sk += (skT - st.sk) * (1 - Math.exp(-dtRaw * (Math.abs(skT) > Math.abs(st.sk) ? 24 : 7)));
    const prT = inp.down && inp.moved ? 1 : 0;
    st.press += (prT - st.press) * (1 - Math.exp(-dtRaw * 20));
    st.U.uSk.value = st.sk; st.U.uS.value = 1 - 0.02 * st.press;

    // 배경 패럴랙스 스프링 (캐러셀보다 살짝 부드럽게) + 스크롤 속도 미세 반응
    const px = par.tx + clamp(st.vel * 0.5, -0.4, 0.4);
    par.vx += ((px - par.x) * 0.10 - par.vx * 0.28) * f; par.x += par.vx * f;
    par.vy += ((par.ty - par.y) * 0.10 - par.vy * 0.28) * f; par.y += par.vy * f;
    const parMove = Math.abs(par.vx) + Math.abs(par.vy) > 0.0004;
    if (bgMat) bgMat.uniforms.uOff.value.set(par.x, -par.y);
    if (moved || st.dirty || st.sat > 0.002 || Math.abs(st.sk) > 0.0005 || st.press > 0.002 || parMove) draw(n);
    st.dirty = false;

    // 정지 / 이동 상태 전환
    const idx = mod(Math.round(st.cur), n);
    if (settledNow && !st.settled) {
      st.settled = true; setNum(idx); setInfo(idx); info.classList.remove('mv');
      if (st.playIdx !== idx) playTrack(idx);
    } else if (!settledNow && st.settled) {
      st.settled = false; info.classList.add('mv');
    }
    if (!st.settled && Math.abs(Math.round(st.cur) - st.cur) < 0.5) setNum(idx);

    // 오디오: 이동 중엔 볼륨 급강하, 정지하면 복귀 / 끝 1초 페이드
    const tgt = st.settled ? 1 : 0;
    st.gMove += (tgt - st.gMove) * (tgt < st.gMove ? 0.4 : 0.1) * Math.min(f, 2);
    if (st.settled && !st.paused && st.playIdx === idx) {
      st.playT += dtRaw;
      const pt = st.playT;
      const fadeEnd = pt > P.LIMIT - 1 ? clamp(P.LIMIT - pt, 0, 1) : 1;
      const fadeIn = clamp(pt / 0.25, 0, 1);
      player.volume = clamp(st.gMove * fadeEnd * fadeIn, 0, 1);
      barI.style.transform = 'scaleX(' + Math.min(1, pt / P.LIMIT).toFixed(4) + ')';
      if (pt >= P.LIMIT || player.ended) { player.volume = 0; kick(2); st.target = Math.round(st.target) + 1; }
    } else if (!st.settled) {
      player.volume = st.gMove > 0.02 ? st.gMove * 0.6 : 0;
    }
  }

  function draw(n) {
    const sp = st.sat;
    const step0 = Math.PI * 2 / n * (1 + 0.15 * sp);
    const ang = P.W / P.R * (1 + 0.15 * sp);
    const R = P.R * (1 - 0.1 * sp), H = ang * R;
    const ca = Math.min(0.018, Math.abs(st.vel) * 0.07);
    for (let i = 0; i < n; i++) {
      const d = wrap(i - st.cur, n), m = st.meshes[i];
      const vis = Math.abs(d) <= P.VIS;
      if (m.visible !== vis) m.visible = vis;
      if (!vis) continue;
      const u = st.mats[i].uniforms;
      u.uTheta.value = d * step0; u.uAng.value = ang; u.uR.value = R; u.uH.value = H; u.uCA.value = ca;
    }
    renderer.render(scene, camera);
  }

  st.raf = requestAnimationFrame(tick);
  return st;
}
