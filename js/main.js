/* Fischlen – Startseite
   Scroll-Geschichte mit Lichtkante, Einblendungen, Menü und Farbwahl. */

import { createWipe } from './lightwipe.js';

const root = document.documentElement;
root.classList.add('reveal-on');

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const range = (p, a, b) => clamp((p - a) / (b - a));
const ease = {
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
};
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const idle = (fn) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 300));
const isMobile = () => innerWidth < 768;
const scrollBehavior = reduceMotion ? 'auto' : 'smooth';

/* ---------- Kopfzeile und Menü ---------- */

const header = $('.header');
const menu = $('#menu');
const menuBtn = $('.menu-btn');
const menuLabel = $('.menu-btn__label');
let menuOpen = false;

function setMenu(open, { restoreFocus = true } = {}) {
  if (open === menuOpen) return;
  menuOpen = open;
  menu.classList.toggle('is-open', open);
  menu.inert = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuLabel.textContent = open ? 'Schließen' : 'Menü';
  root.classList.toggle('menu-open', open);
  root.style.overflow = open ? 'hidden' : '';
  if (open) {
    header.classList.remove('is-hidden');
    setTimeout(() => menuOpen && $('.menu__link', menu).focus({ preventScroll: true }), 320);
  } else if (restoreFocus) {
    menuBtn.focus({ preventScroll: true });
  }
}

menuBtn.addEventListener('click', () => setMenu(!menuOpen));

document.addEventListener('keydown', (e) => {
  if (!menuOpen) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    setMenu(false);
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...$$('a, button', header), ...$$('a, button', menu)].filter((el) => el.getClientRects().length);
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

header.addEventListener('focusin', () => header.classList.remove('is-hidden'));

/* Sprungmarken weich anfahren, Fokus mitnehmen */
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute('href').slice(1);
  const target = id && document.getElementById(id);
  if (!target) return;
  e.preventDefault();
  if (menuOpen) setMenu(false, { restoreFocus: false });
  const y = target.getBoundingClientRect().top + scrollY;
  window.scrollTo({ top: y, behavior: scrollBehavior });
  target.focus({ preventScroll: true });
  history.replaceState(null, '', '#' + id);
});

/* ---------- Scroll-Geschichte ---------- */

const story = $('.story');
const stage = $('.story__stage');
const scene = $('.story__scene');
const poster = $('.story__scene img');
const sceneCanvas = $('.story__scene canvas');
const frame = $('.story__frame');
const panel = $('.story__panel');
const panelLine = $('.story__panel-line');
const intro = $('.story__intro');
const hero = $('.story__hero');
const eyebrow = $('.story__eyebrow');
const words = $$('.story__h1 .line > span');
const sub = $('.story__sub');
const caps = $$('.story__cap');
const capTitles = caps.map((c) => $('.display', c));
const hud = $('.story__hud');
const hudUw = $('[data-hud="uw"]');
const hudGlas = $('[data-hud="glas"]');
const hudLicht = $('[data-hud="licht"]');
const edgeLabel = $('.story__edge-label');
const chapterBtns = $$('.chapters button');
const chapterBar = $('.chapters__bar');
const chapterAt = chapterBtns.map((b) => parseFloat(b.dataset.at));

/* Zeitplan der Geschichte (Fortschritt 0 bis 1).
   Jede Szene bekommt nach ihrem Übergang eine Haltezeit, damit Text in Ruhe stehen bleibt. */
const T = {
  introOut: [0.04, 0.09],
  edgeOn: [0.03, 0.07],
  sweep: [0.06, 0.36],
  edgeOff: [0.34, 0.38],
  labelIn: [0.09, 0.12],
  labelOut: [0.25, 0.29],
  eyebrow: [0.35, 0.39],
  words: { from: 0.36, stagger: 0.01, dur: 0.05 },
  hudOut: [0.4, 0.44],
  sub: [0.42, 0.46],
  hold: [0.47, 0.56],
  heroOut: [0.56, 0.6],
  dim: [0.58, 0.65],
  reveal: [0.59, 0.66],
  panelZoom: [0.59, 0.75],
};
const CAPS = [
  { inn: [0.66, 0.695], out: [0.745, 0.765] },
  { inn: [0.8, 0.835], out: [0.87, 0.89] },
  { inn: [0.94, 0.975], out: [2, 3] },
];
const WIPES = [
  { on: [0.755, 0.775], line: [0.765, 0.815], off: [0.805, 0.825] },
  { on: [0.88, 0.9], line: [0.89, 0.94], off: [0.93, 0.95] },
];
const PAIR_SWITCH = 0.8275;

let start = 0;
let end = 1;
let stageW = innerWidth;
let frameH = 1;
let target = 0;
let current = 0;
let lastP = -1;
let lastChapter = -1;
let rafId = 0;
let lastT = 0;
let storyVisible = true;
let sceneWipe = null;
let panelWipe = null;
let sceneSrc = '';

function measure() {
  const r = story.getBoundingClientRect();
  start = r.top + scrollY;
  stageW = stage.offsetWidth;
  end = start + Math.max(1, story.offsetHeight - stage.offsetHeight);
  frameH = frame.offsetHeight || 1;
}

const progress = () => clamp((scrollY - start) / (end - start));

function render(p) {
  const s = ease.inOutQuad(range(p, ...T.sweep));
  const line = lerp(-0.04, 1.04, s);
  const on = range(p, ...T.edgeOn) * (1 - range(p, ...T.edgeOff));
  const changed = p !== lastP;

  if (sceneWipe) {
    sceneWipe.line = line;
    sceneWipe.on = on;
    sceneWipe.zoom = 1 + Math.min(p, T.heroOut[1]) * 0.14;
    if (changed) sceneWipe.render();
  }

  const reveal = ease.inOutCubic(range(p, ...T.reveal));
  if (panelWipe) {
    const second = p >= PAIR_SWITCH;
    const w = WIPES[second ? 1 : 0];
    if (second) panelWipe.setPair(2, 1);
    else panelWipe.setPair(1, 0);
    panelWipe.line = lerp(-0.04, 1.04, ease.inOutQuad(range(p, ...w.line)));
    panelWipe.on = range(p, ...w.on) * (1 - range(p, ...w.off));
    panelWipe.zoom = 1.08 - 0.08 * ease.outCubic(range(p, ...T.panelZoom));
    if (reveal > 0 && changed) panelWipe.render();
  }

  if (!changed) return;
  lastP = p;

  /* Einstieg */
  const introOut = range(p, ...T.introOut);
  intro.style.opacity = (1 - introOut).toFixed(3);
  intro.style.transform = `translate3d(0, ${(-introOut * 40).toFixed(1)}px, 0)`;
  intro.style.visibility = introOut >= 1 ? 'hidden' : '';

  /* Beschriftung an der Lichtkante */
  edgeLabel.style.opacity = (range(p, ...T.labelIn) * (1 - range(p, ...T.labelOut))).toFixed(3);
  edgeLabel.style.transform = `translate3d(${(line * stageW).toFixed(1)}px, 0, 0)`;

  /* Messwerte */
  hud.style.opacity = (1 - range(p, ...T.hudOut)).toFixed(3);
  hudUw.textContent = lerp(2.8, 0.9, s).toFixed(1).replace('.', ',');
  hudGlas.textContent = s > 0.5 ? '3-fach' : '2-fach';
  hudLicht.textContent = String(Math.round(s * 100));

  /* Überschrift */
  const heroOut = range(p, ...T.heroOut);
  const { from, stagger, dur } = T.words;
  words.forEach((w, i) => {
    const t = ease.outCubic(range(p, from + i * stagger, from + i * stagger + dur));
    w.style.transform = `translate3d(0, ${((1 - t) * 135).toFixed(2)}%, 0)`;
  });
  eyebrow.style.opacity = range(p, ...T.eyebrow).toFixed(3);
  /* Abdunklung hinter dem Text erst, wenn die Lichtkante durch ist */
  hero.style.setProperty('--scrim', ease.inOutCubic(range(p, T.edgeOff[0], T.eyebrow[1])).toFixed(3));
  const subIn = ease.outCubic(range(p, ...T.sub));
  sub.style.opacity = subIn.toFixed(3);
  sub.style.transform = `translate3d(0, ${((1 - subIn) * 24).toFixed(1)}px, 0)`;
  hero.style.opacity = (1 - heroOut).toFixed(3);
  hero.style.transform = `translate3d(0, ${(-heroOut * 50).toFixed(1)}px, 0)`;
  hero.style.visibility = heroOut >= 1 ? 'hidden' : '';
  sub.style.pointerEvents = subIn > 0.6 && heroOut < 0.4 ? 'auto' : 'none';

  /* Hintergrund tritt zurück */
  const dim = ease.inOutCubic(range(p, ...T.dim));
  scene.style.opacity = (isMobile() ? 1 - dim : lerp(1, 0.16, dim)).toFixed(3);
  scene.style.transform = `scale(${lerp(1, 0.94, dim).toFixed(4)})`;

  /* Detailfenster öffnet sich von unten */
  panel.style.clipPath = `inset(${((1 - reveal) * 100).toFixed(2)}% 0 0 0)`;
  panelLine.style.transform = `translate3d(0, ${((1 - reveal) * frameH).toFixed(1)}px, 0)`;
  panelLine.style.opacity = reveal > 0 && reveal < 1 ? Math.min(1, Math.sin(Math.PI * reveal) * 2.5).toFixed(3) : '0';
  frame.style.visibility = reveal > 0 ? 'visible' : 'hidden';

  /* Kapiteltexte */
  caps.forEach((c, i) => {
    const k = CAPS[i];
    const tin = ease.outCubic(range(p, k.inn[0], k.inn[1]));
    const tout = range(p, k.out[0], k.out[1]);
    const o = tin * (1 - tout);
    c.style.opacity = o.toFixed(3);
    c.style.visibility = o > 0.002 ? 'visible' : 'hidden';
    c.style.transform = `translate3d(0, ${((1 - tin) * 28 - tout * 28).toFixed(1)}px, 0)`;
    capTitles[i].style.clipPath = `inset(-12% ${((1 - tin) * 100).toFixed(2)}% -12% 0)`;
  });

  /* Kapitelnavigation */
  chapterBar.style.transform = `scaleX(${p.toFixed(4)})`;
  let active = 0;
  chapterAt.forEach((at, i) => {
    if (p >= at - 0.004) active = i;
  });
  if (active !== lastChapter) {
    lastChapter = active;
    chapterBtns.forEach((b, i) => {
      b.classList.toggle('is-active', i === active);
      if (i === active) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
  }
}

function tick(now) {
  rafId = 0;
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  target = progress();
  current += (target - current) * (1 - Math.exp(-dt / 0.085));
  if (Math.abs(target - current) < 0.00005) current = target;
  render(current);
  if (storyVisible && current !== target) rafId = requestAnimationFrame(tick);
}

function kick() {
  if (!story || rafId || reduceMotion) return;
  lastT = performance.now();
  rafId = requestAnimationFrame(tick);
}

function renderStatic() {
  /* Ohne Bewegung: fertiges Ergebnis mit Überschrift */
  if (sceneWipe) {
    sceneWipe.line = 1.04;
    sceneWipe.on = 0;
    sceneWipe.zoom = 1;
    sceneWipe.render();
  }
  words.forEach((w) => (w.style.transform = 'none'));
  eyebrow.style.opacity = '1';
  hero.style.setProperty('--scrim', '1');
  sub.style.opacity = '1';
  sub.style.transform = 'none';
  sub.style.pointerEvents = 'auto';
}

const posterLoaded = () =>
  poster.complete && poster.naturalWidth
    ? Promise.resolve()
    : new Promise((resolve) => poster.addEventListener('load', resolve, { once: true }));

async function loadScene() {
  const before = poster.currentSrc || poster.src;
  if (!before || before === sceneSrc) return;
  sceneSrc = before;
  await sceneWipe.load([before.replace('vorher', 'nachher'), before]);
  sceneWipe.setPair(0, 1);
  sceneWipe.resize();
  lastP = -1;
  if (reduceMotion) renderStatic();
  else render(current);
}

async function initPanel() {
  try {
    panelWipe = createWipe($('canvas', panel), { grade: 0, focus: [0.5, 0.5] });
    await panelWipe.load(['bilder/detail-fenster-1200.webp', 'bilder/detail-tuer-1200.webp', 'bilder/detail-einbau-1200.webp']);
    panelWipe.setPair(1, 0);
    panelWipe.resize();
    lastP = -1;
    kick();
  } catch (err) {
    console.warn('Detailbilder:', err);
    panelWipe = null;
  }
}

async function initStory() {
  if (!story) return;
  measure();
  target = current = progress();

  chapterBtns.forEach((b) =>
    b.addEventListener('click', () => {
      const go = parseFloat(b.dataset.go ?? b.dataset.at);
      window.scrollTo({ top: start + (end - start) * go, behavior: scrollBehavior });
    }),
  );

  /* Wer per Tastatur in die Knöpfe springt, landet direkt bei der Überschrift */
  sub.addEventListener('focusin', () => {
    if (reduceMotion || (current > T.hold[0] && current < T.hold[1])) return;
    window.scrollTo({ top: start + (end - start) * ((T.hold[0] + T.hold[1]) / 2), behavior: 'auto' });
  });

  new IntersectionObserver(
    ([entry]) => {
      storyVisible = entry.isIntersecting;
      if (storyVisible) kick();
    },
    { rootMargin: '120px 0px' },
  ).observe(story);

  if (reduceMotion) renderStatic();
  else render(current);

  await posterLoaded();
  try {
    sceneWipe = createWipe(sceneCanvas, { grade: 1, focus: [0.5, 0.5] });
    await loadScene();
    story.classList.add('is-ready');
    poster.addEventListener('load', () => loadScene().catch(() => {}));
  } catch (err) {
    console.warn('Lichtkante:', err);
    sceneWipe = null;
  }
  kick();
  if (!reduceMotion) idle(initPanel);
}

/* ---------- Abschnitte beim Scrollen ---------- */

const parallaxImgs = $$('.parallax-img');
const steps = $('.steps');
const stepsFill = $('.steps__fill');
const stepEls = $$('.step');
let lastY = scrollY;
let sectionRaf = 0;

function updateHeader() {
  const y = scrollY;
  header.classList.toggle('is-solid', y > end + 40);
  if (!menuOpen) {
    if (y > end + innerHeight && y > lastY + 6) header.classList.add('is-hidden');
    else if (y < lastY - 6 || y <= end + innerHeight) header.classList.remove('is-hidden');
  }
  lastY = y;
}

function updateSections() {
  sectionRaf = 0;
  updateHeader();
  const vh = innerHeight;

  if (!reduceMotion) {
    for (const img of parallaxImgs) {
      const box = img.parentElement.getBoundingClientRect();
      if (box.bottom < -80 || box.top > vh + 80) continue;
      const c = clamp((box.top + box.height / 2 - vh / 2) / (vh / 2 + box.height / 2), -1, 1);
      img.style.setProperty('--py', `${(-c * box.height * 0.06).toFixed(1)}px`);
    }
  }

  if (steps) {
    const r = steps.getBoundingClientRect();
    if (r.bottom > -50 && r.top < vh + 50) {
      const mark = vh * 0.62;
      stepsFill.style.transform = `scaleY(${clamp((mark - r.top) / r.height).toFixed(4)})`;
      for (const el of stepEls) {
        const d = el.firstElementChild.getBoundingClientRect();
        el.classList.toggle('is-lit', d.top + d.height / 2 < mark);
      }
    }
  }
}

addEventListener(
  'scroll',
  () => {
    kick();
    if (!sectionRaf) sectionRaf = requestAnimationFrame(updateSections);
  },
  { passive: true },
);

let resizeTimer = 0;
let lastW = innerWidth;
let lastH = innerHeight;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const w = innerWidth;
    const h = innerHeight;
    if (story) measure();
    /* Leisten im Handy-Browser ändern nur die Höhe: Zeichenfläche dann in Ruhe lassen */
    if (w !== lastW || Math.abs(h - lastH) > 160) {
      sceneWipe?.resize();
      panelWipe?.resize();
      configWipe?.resize();
      configWipe?.render();
      lastW = w;
      lastH = h;
    }
    if (story) {
      lastP = -1;
      if (reduceMotion) renderStatic();
      else render(current);
      kick();
    }
    updateSections();
  }, 120);
});

/* ---------- Einblendungen ---------- */

function wrapRevealText(el) {
  const inner = document.createElement('span');
  inner.className = 'rt-inner';
  while (el.firstChild) inner.appendChild(el.firstChild);
  const lightLine = document.createElement('span');
  lightLine.className = 'rt-line';
  lightLine.setAttribute('aria-hidden', 'true');
  el.append(inner, lightLine);
}

const revealer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-in');
      revealer.unobserve(entry.target);
    }
  },
  { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
);
$$('.reveal-text').forEach((el) => {
  wrapRevealText(el);
  revealer.observe(el);
});
$$('.reveal-img, .reveal-up, .cta__rule').forEach((el) => revealer.observe(el));

/* ---------- Knöpfe folgen dem Mauszeiger ---------- */

if (finePointer && !reduceMotion) {
  $$('[data-magnetic]').forEach((btn) => {
    let raf = 0;
    let dx = 0;
    let dy = 0;
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      dx = e.clientX - (r.left + r.width / 2);
      dy = e.clientY - (r.top + r.height / 2);
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        btn.style.setProperty('--mx', `${(dx * 0.22).toFixed(1)}px`);
        btn.style.setProperty('--my', `${(dy * 0.32).toFixed(1)}px`);
        btn.style.setProperty('--rot', `${((dx / r.width) * 5).toFixed(2)}deg`);
      });
    });
    btn.addEventListener('pointerleave', () => {
      btn.style.setProperty('--mx', '0px');
      btn.style.setProperty('--my', '0px');
      btn.style.setProperty('--rot', '0deg');
    });
  });
}

/* ---------- Farbwahl ---------- */

let configWipe = null;

function initConfig() {
  const cfg = $('.config');
  if (!cfg) return;
  const stageEl = $('.config__stage', cfg);
  const fallbackImg = $('img', stageEl);
  const swatches = $$('.swatch', cfg);
  const codeEl = $('.config__code', cfg);
  const nameEl = $('.config__name', cfg);
  const textEl = $('.config__text', cfg);
  const keys = swatches.map((s) => s.dataset.key);
  let cur = 0;
  let anim = null;
  let textTimer = 0;
  let loading = null;

  const size = () => (stageEl.clientWidth * Math.min(devicePixelRatio || 1, 1.5) > 1300 ? 1920 : 1200);

  const load = () => {
    if (loading) return loading;
    loading = (async () => {
      try {
        configWipe = createWipe($('canvas', stageEl), { grade: 0, focus: [0.5, 0.55] });
        await configWipe.load(keys.map((k) => `bilder/farbe-${k}-${size()}.webp`));
        configWipe.setPair(cur, cur);
        configWipe.line = 1.04;
        configWipe.on = 0;
        configWipe.resize();
        configWipe.render();
        cfg.classList.add('is-ready');
      } catch (err) {
        console.warn('Farbwahl:', err);
        configWipe = null;
      }
    })();
    return loading;
  };

  new IntersectionObserver(
    ([entry], obs) => {
      if (!entry.isIntersecting) return;
      obs.disconnect();
      load();
    },
    { rootMargin: '700px 0px' },
  ).observe(stageEl);

  function showText(i) {
    const sw = swatches[i];
    cfg.classList.add('is-switching');
    clearTimeout(textTimer);
    textTimer = setTimeout(() => {
      codeEl.textContent = sw.dataset.code;
      nameEl.textContent = sw.dataset.name;
      textEl.textContent = sw.dataset.text;
      fallbackImg.alt = `Modernes Einfamilienhaus mit weißer Putzfassade und Fenstern in ${sw.dataset.name} (beispielhafte Visualisierung)`;
      cfg.classList.remove('is-switching');
    }, 360);
  }

  function select(i) {
    if (anim) {
      cancelAnimationFrame(anim.raf);
      cur = anim.to;
      anim = null;
    }
    swatches.forEach((s, j) => s.setAttribute('aria-pressed', String(j === i)));
    if (i === cur) return;
    showText(i);

    if (!configWipe || reduceMotion) {
      cur = i;
      if (configWipe) {
        configWipe.setPair(i, i);
        configWipe.render();
      } else {
        fallbackImg.src = `bilder/farbe-${keys[i]}-1200.webp`;
      }
      return;
    }

    configWipe.setPair(i, cur);
    const t0 = performance.now();
    const dur = 1300;
    anim = { to: i, raf: 0 };
    const step = (now) => {
      const t = clamp((now - t0) / dur);
      configWipe.line = lerp(-0.04, 1.04, ease.inOutCubic(t));
      configWipe.on = Math.min(1, Math.sin(Math.PI * t) * 2.2);
      configWipe.render();
      if (t < 1) {
        anim.raf = requestAnimationFrame(step);
      } else {
        cur = i;
        anim = null;
        configWipe.setPair(i, i);
        configWipe.on = 0;
        configWipe.line = 1.04;
        configWipe.render();
      }
    };
    anim.raf = requestAnimationFrame(step);
  }

  swatches.forEach((sw, i) => sw.addEventListener('click', () => select(i)));
}

/* ---------- Start ---------- */

initStory();
initConfig();
updateSections();
