// Super Concert video player module. Usage: openConcert(root,{base:'.',src:'assets/video/superconcert28.mp4',intro:true}) — intro:true 면 약 3초 '28' 인트로 후 영상(클릭/Esc 로 건너뛰기)
let S = null;
export function openConcert(rootEl, opt = {}) {
  closeConcert();
  const base = opt.base ?? '.', src = opt.src ?? 'assets/video/superconcert28.mp4';
  const root = rootEl || document.body;
  if (!document.getElementById('hc-concert-css')) {
    const l = document.createElement('link'); l.id = 'hc-concert-css'; l.rel = 'stylesheet';
    l.href = new URL(base + '/modules/concert.css', document.baseURI).href;
    document.head.appendChild(l);
  }
  if (!document.getElementById('hc-fonts-css')) {
    const f = document.createElement('link'); f.id = 'hc-fonts-css'; f.rel = 'stylesheet';
    f.href = new URL(base + '/modules/fonts.css', document.baseURI).href; document.head.appendChild(f);
  }
  const el = document.createElement('div'); el.className = 'hc-concert';
  const yrs = Array.from({length: 20}, (_, i) => { const y = 7 + i; return `<span class="${y === 26 ? 'cur' : ''}">${String(y).padStart(2, '0')}</span>`; }).join('');
  el.innerHTML = `<video playsinline loop preload="auto"></video>
<img class="hc-logo" src="${new URL(base + '/assets/brand/hc_lockup_white.png', document.baseURI).href}" alt="Hyundai Card">
<div class="hc-cap">SUPER CONCERT 28 · THE WEEKND · 2026.10</div>
<button class="hc-x" aria-label="close">✕</button>
<button class="hc-snd" aria-label="sound"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="1.6"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="#fff"/><path d="M17 9l5 6M22 9l-5 6"/></svg></button>
<div class="hc-yrs">${yrs}</div>`;
  const v = el.querySelector('video'), cap = el.querySelector('.hc-cap'), snd = el.querySelector('.hc-snd'), yr = el.querySelector('.hc-yrs');
  const T0 = opt.start != null ? opt.start : 10.9; // 음악이 시작되는 지점(초)부터 재생·반복
  v.loop = false; v.playsInline = true; v.muted = false;
  v.addEventListener('ended', () => { v.currentTime = T0; v.play().catch(() => {}); });
  v.src = new URL(base + '/' + src, document.baseURI).href;
  root.appendChild(el);
  snd.onclick = () => { v.muted = false; snd.classList.remove('show'); };
  let capT = 0, introRaf = 0, intro = null;
  const startVideo = () => {
    v.currentTime = T0; v.volume = 1; el.classList.add('on');
    const p = v.play();
    if (p && p.catch) p.catch(() => { v.muted = true; snd.classList.add('show'); v.play().catch(() => {}); });
    capT = setTimeout(() => cap.classList.add('off'), 1500);
  };
  if (!opt.intro) {
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    startVideo();
  } else {
    // 클릭 제스처 안에서 재생 권한 확보 후 정지(인트로 동안 소리 방지)
    v.volume = 0;
    const pp = v.play(); if (pp && pp.then) pp.then(() => { if (!intro || !intro.done) { v.pause(); v.currentTime = T0; } }).catch(() => {});
    const NS = 'http://www.w3.org/2000/svg';
    const box = document.createElement('div'); box.className = 'hc-intro';
    box.innerHTML = `<svg class="hc-isvg" width="100%" height="100%"><defs><mask id="hcMask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><rect width="100%" height="100%" fill="#fff"/><g class="mg"><text class="n" text-anchor="middle" dominant-baseline="central" fill="#000">28</text></g></mask></defs>
<rect class="blk" width="100%" height="100%" fill="#000" mask="url(#hcMask)"/><g class="fg"><text class="n" text-anchor="middle" dominant-baseline="central" fill="#fff">28</text></g></svg>
<i class="hc-bm b1"></i><i class="hc-bm b2"></i><i class="hc-bm b3"></i><div class="hc-ilb">SUPER CONCERT · THE WEEKND · 2026.10</div>`;
    el.insertBefore(box, el.querySelector('.hc-logo'));
    const svg = box.querySelector('svg'), blk = box.querySelector('.blk'), mg = box.querySelector('.mg'), fg = box.querySelector('.fg'), texts = box.querySelectorAll('text.n'), lb = box.querySelector('.hc-ilb'), bms = box.querySelectorAll('.hc-bm');
    intro = { done: false, t0: 0 };
    const D1 = 2400, D2 = 500, ez = k => k * k * (0.35 + 0.65 * k);
    const layout = () => {
      const w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
      const fs = Math.min(h * 0.92, w * 0.62);
      texts.forEach(t => { t.setAttribute('x', 0); t.setAttribute('y', 0); t.style.fontSize = fs + 'px'; });
      intro.w = w; intro.h = h;
    };
    layout(); const onR = () => layout(); window.addEventListener('resize', onR);
    const frame = now => {
      if (!intro || intro.done) return;
      if (!intro.t0) intro.t0 = now;
      const ms = now - intro.t0, w = intro.w, h = intro.h;
      let sc, k1 = Math.min(1, ms / D1);
      sc = 0.85 + 0.75 * ez(k1);
      let k2 = Math.max(0, Math.min(1, (ms - D1) / D2));
      if (ms > D1) sc = 1.6 + 0.6 * k2 * k2;
      const tf = `translate(${w / 2} ${h / 2}) scale(${sc})`;
      mg.setAttribute('transform', tf); fg.setAttribute('transform', tf);
      const fin = Math.min(1, ms / 350);
      if (ms <= D1) { box.style.opacity = fin; lb.style.opacity = fin * (1 - Math.max(0, (ms - 1900) / 400)); }
      bms.forEach((b, i) => { const kk = Math.max(0, Math.min(1, (ms - 150 - i * 160) / 1200)); b.style.opacity = (ms > D1 ? 1 - k2 : 1) * (kk > 0 ? 0.9 : 0); b.style.transform = `translate(-50%,-50%) rotate(${[-24, 17, 84][i]}deg) scaleX(${0.2 + ez(kk) * 1.6})`; });
      if (ms > D1) {
        if (!intro.vs) { intro.vs = true; startVideo(); }
        fg.style.opacity = Math.max(0, 1 - k2 * 2.2);        // 흰 숫자가 걷히며 영상이 숫자 안에서 보임
        blk.style.opacity = 1 - Math.max(0, (k2 - 0.35) / 0.65); // 이어서 검정 면이 열림
        lb.style.opacity = 0;
        if (ms >= D1 + D2) { finish(); return; }
      }
      introRaf = requestAnimationFrame(frame);
    };
    const finish = () => {
      if (intro.done) return; intro.done = true; cancelAnimationFrame(introRaf);
      window.removeEventListener('resize', onR); box.remove();
      if (!intro.vs) { intro.vs = true; startVideo(); } else el.classList.add('on');
    };
    intro.skip = finish;
    el.classList.add('intro-on');
    el.addEventListener('pointerdown', () => { if (intro && !intro.done) finish(); }, true);
    requestAnimationFrame(() => { box.style.opacity = 0; introRaf = requestAnimationFrame(frame); });
  }
  let t = 0;
  const onMove = e => {
    el.classList.add('ui'); clearTimeout(t); t = setTimeout(() => el.classList.remove('ui'), 3000);
    yr.classList.toggle('show', e.clientY > innerHeight - 70);
  };
  const onKey = e => { if (e.key === 'Escape') { if (intro && !intro.done) { e.stopImmediatePropagation(); intro.skip(); } else closeConcert(); } };
  el.addEventListener('mousemove', onMove); window.addEventListener('keydown', onKey, true);
  el.querySelector('.hc-x').onclick = closeConcert;
  S = { el, v, t: () => { clearTimeout(t); clearTimeout(capT); cancelAnimationFrame(introRaf); if (intro) intro.done = true; }, onKey };
  return v;
}
export function closeConcert() {
  if (!S) return;
  const { el, v, t, onKey } = S; S = null; t();
  window.removeEventListener('keydown', onKey, true);
  v.pause(); v.removeAttribute('src'); v.load(); el.remove();
}
