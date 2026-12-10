/* Homepage mark: 13 flat shapes on a 120-unit grid. They sit as a guru in the hero, fly to a small
   card centred in the empty space right of the content (into the nav when that space is too narrow,
   or onto the brand icon on phones) as you scroll, and rearrange into a new picture for each section.
   How it stays smooth: there are three copies of the picture. One lives in the hero card and scrolls
   with the page, one lives in the nav, and one only shows during the flight between them. The
   flight is a scroll-linked animation (ScrollTimeline), so the browser runs it in step with the
   scroll itself; nothing is measured or written on scroll. Browsers without ScrollTimeline get the
   same states written once per frame. */
(function () {
  'use strict';
  // unit primitives, centred on 0,0
  var PRIM = {
    r: 'M-.5,-.5H.5V.5H-.5Z',                 // rectangle (non-uniform scale)
    q: 'M-.5,.5V-.5A1,1 0 0 1 .5,.5Z',        // quarter disc, right angle bottom-left
    h: 'M-.5,.25A.5,.5 0 0 1 .5,.25Z',        // half disc, dome up
    t: 'M-.5,-.5H.5L-.5,.5Z',                 // right triangle, right angle top-left
    a: 'M-.5,.5L0,-.5L.5,.5Z'                 // triangle, apex up
  };
  // paint order follows this list: rectangles first, then quarters, halves, right triangles, apex
  var KIT = ['r', 'r', 'r', 'r', 'q', 'q', 'q', 'q', 'h', 'h', 't', 't', 'a'];
  var COL = { i: '#141412', a: '#FFC321', c: '#FFFDF7', p: '#CFC8B8' };
  var P = function (x, y) { return [x, y, .01, .01, 0, 'i']; };            // parked
  // circle of four quarter discs, radius r, centre X,Y
  function ring(X, Y, r, c) { var h = r / 2; return [[X + h, Y - h, r, r, 0, c], [X + h, Y + h, r, r, 90, c], [X - h, Y + h, r, r, 180, c], [X - h, Y - h, r, r, 270, c]]; }
  // circle of two half discs, diameter d (the halves overlap a hair so no seam shows)
  function dot(X, Y, d, c) { return [[X, Y - d / 4 + .3, d, d, 0, c], [X, Y + d / 4 - .3, d, d, 180, c]]; }
  // two quarter discs back to back: a dome rx wide on each side and ry tall, flat base at Y
  function dome(X, Y, rx, ry, c) { return [[X - rx / 2 + .5, Y - ry / 2, ry, rx + 1, 270, c], [X + rx / 2 - .5, Y - ry / 2, rx + 1, ry, 0, c]]; }

  var POSES = {
    // seated guru in namaste: a sun rising behind, round head, rounded body, crossed legs that
    // slope out to the knees, amber palms pressed together at the chest, a cushion and a mat
    guru: [
      [60, 108.5, 108, 3, 0, 'p'],     // mat
      [60, 103.5, 88, 4, 0, 'a'],      // cushion
      [60, 94, 92, 12, 0, 'i'],        // crossed legs
      P(60, 104)                       // spare
    ].concat(
      dome(60, 88, 40, 40, 'a'),       // sun, kept inside the width of the knees
      dome(60, 96, 30, 44, 'i'),       // body and shoulders
      dot(60, 44, 22, 'i'),            // head
      [[24, 84, 18, 8, 180, 'i'],      // left thigh, sloping out to the knee
       [96, 84, 8, 18, 270, 'i'],      // right thigh
       [60, 75, 12, 22, 0, 'a']]       // palms together
    ),
    numbers: [
      [24, 92, 16, 24, 0, 'i'], [46, 84, 16, 40, 0, 'i'], [68, 75, 16, 58, 0, 'i'], [90, 63, 16, 82, 0, 'a'],
      P(24, 104), P(46, 104), P(68, 104), P(90, 104)
    ].concat(dot(90, 12, 10, 'i'), [P(30, 60), P(30, 60), P(60, 104)]),
    find: [
      [84, 84, 12, 40, -45, 'i'], P(60, 60), P(60, 60), P(60, 60)
    ].concat(ring(48, 48, 30, 'i'), dot(48, 48, 40, 'a'), [[40, 40, 10, 10, 0, 'c'], P(48, 48), P(48, 48)]),
    folder: [
      [60, 64, 90, 66, 0, 'i'], [62, 56, 74, 42, 0, 'c'], [60, 79, 90, 38, 0, 'a'], [32, 28, 34, 10, 0, 'i'],
      P(60, 60), P(60, 60), P(60, 60), P(60, 60)
    ].concat(dot(60, 79, .01, 'i'), [P(60, 60), P(60, 60), P(60, 60)]),
    steps: [
      [24, 96, 20, 16, 0, 'i'], [44, 88, 20, 32, 0, 'i'], [64, 80, 20, 48, 0, 'i'], [84, 72, 20, 64, 0, 'i'],
      P(24, 88), P(24, 88), P(24, 88), P(24, 88)
    ].concat(dot(24, 82, 10, 'a'), [[84, 25, 16, 14, 0, 'a'], P(84, 40), [76, 26, 3, 28, 0, 'i']]),
    write: [
      [58, 62, 16, 58, 45, 'a'], [82, 38, 16, 10, 45, 'i'], [58, 100, 44, 4, 0, 'i'], [68, 110, 64, 4, 0, 'p'],
      P(30, 90), P(30, 90), P(30, 90), P(30, 90)
    ].concat(dot(30, 90, .01, 'i'), [P(60, 60), P(60, 60), [32.5, 87.5, 16, 14, 225, 'i']]),
    cart: [
      [56, 52, 60, 36, 0, 'a'], [22, 42, 5, 34, -15, 'i'], [56, 78, 64, 5, 0, 'i'], [16, 26, 14, 5, 0, 'i'],
      P(56, 52), P(56, 52), P(56, 52), P(56, 52)
    ].concat([[34, 90, 14, 14, 180, 'i'], [78, 90, 14, 14, 180, 'i']], [[92, 52, 12, 36, 0, 'a'], P(56, 52), P(56, 52)]),
    mail: [
      [60, 66, 88, 58, 0, 'a'], P(60, 66), P(60, 66), P(60, 66),
      P(60, 66), P(60, 66), P(60, 66), P(60, 66)
    ].concat(dot(102, 36, 18, 'i'), [P(60, 66), P(60, 66), [60, 54, 88, 34, 180, 'i']])
  };

  function tf(p) { return 'translate(' + p[0] + 'px,' + p[1] + 'px) rotate(' + p[4] + 'deg) scale(' + p[2] + ',' + p[3] + ')'; }
  function attr(p) { return 'translate(' + p[0] + ' ' + p[1] + ') rotate(' + p[4] + ') scale(' + p[2] + ' ' + p[3] + ')'; }
  window.__MARK = { PRIM: PRIM, KIT: KIT, COL: COL, POSES: POSES, attr: attr };

  var svg = document.getElementById('mark'); if (!svg) return;
  if (svg.querySelectorAll('path').length !== KIT.length) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;   // static guru in the hero
  var board = document.getElementById('mark-slot'), dockD = document.getElementById('mark-dock');
  if (!board || !dockD) return;

  var root = document.documentElement, scroller = document.scrollingElement || root;
  var hb = board.closest('.hero-board'), nav = document.querySelector('.nav');
  var brand = document.querySelector('.nav .brand'), brandIcon = document.querySelector('.nav .brand-icon');
  var replay = document.getElementById('mark-replay');
  var phone = window.matchMedia('(max-width: 720px)');
  var ST = typeof window.ScrollTimeline === 'function' && typeof Element.prototype.animate === 'function';

  // ---- the three copies ----
  function copy() { var s = svg.cloneNode(true); s.removeAttribute('id'); return s; }
  var fly = document.createElement('div');
  fly.className = 'mark-fly'; fly.setAttribute('aria-hidden', 'true');
  var flySvg = copy(); fly.appendChild(flySvg); document.body.appendChild(fly);
  var dockSvg = copy(); dockD.appendChild(dockSvg);
  var phDock = document.createElement('span');                 // on phones the dock is the brand icon
  phDock.className = 'mark-dock-ph'; phDock.setAttribute('aria-hidden', 'true');
  var phSvg = copy(); phDock.appendChild(phSvg);
  if (brand && brandIcon) brand.appendChild(phDock);
  var sideCard = document.createElement('div');                // wide screens: a card in the right-hand margin
  sideCard.className = 'mark-side'; sideCard.setAttribute('aria-hidden', 'true');
  var sideD = document.createElement('span'); sideD.className = 'mark-side-in';
  var sideSvg = copy(); sideD.appendChild(sideSvg); sideCard.appendChild(sideD); document.body.appendChild(sideCard);
  var mainWrap = document.querySelector('main .wrap');
  root.classList.add('mark-on');

  var sets = [svg, flySvg, dockSvg, phSvg, sideSvg].map(function (s) { return Array.prototype.slice.call(s.querySelectorAll('path')); });
  var pose = 'guru', rot = POSES.guru.map(function (p) { return p[4]; });

  function paint(i, p, delay) {
    // optional p[6], p[7]: an outline colour and width in px (otherwise the stroke matches the fill)
    var t = tf(p), f = COL[p[5]], st = p[6] ? COL[p[6]] : p[2] < 1 ? 'transparent' : f, sw = p[7] ? p[7] + 'px' : '';
    for (var k = 0; k < sets.length; k++) {
      var s = sets[k][i].style;
      s.transitionDelay = delay; s.transform = t; s.fill = f; s.stroke = st; s.strokeWidth = sw;
    }
  }
  function setPose(name, ripple) {
    if (name === pose) return;
    POSES[name].forEach(function (q, i) {
      var p = q.slice();
      p[4] += Math.round((rot[i] - p[4]) / 360) * 360;   // turn the short way round
      rot[i] = p[4];
      paint(i, p, ripple ? (i * 18) + 'ms' : '0ms');
    });
    pose = name;
  }
  function snapTo(name) {   // change picture with no transition
    root.classList.add('mark-snap');
    setPose(name, false);
    svg.getBoundingClientRect();
    root.classList.remove('mark-snap');
  }
  POSES.guru.forEach(function (p, i) { paint(i, p, '0ms'); });

  // ---- geometry: measured when the layout changes, never on scroll ----
  var g = { left: 0, top: 0, size: 1, dl: 0, dt: 0, dw: 1, start: 2, end: 3, max: 0, phone: false, side: false, secs: [] };
  function measure() {
    var sy = window.scrollY, b = board.getBoundingClientRect(), ty = 0;
    if (hb) {   // ignore the card's own rise-in on load: measure where it comes to rest
      var tr = getComputedStyle(hb).transform;
      if (tr && tr !== 'none') { try { ty = new DOMMatrixReadOnly(tr).m42; } catch (e) { ty = 0; } }
    }
    // the hero copy sits at inset 7% of the card's padding box (inside its border)
    var bx = board.clientLeft, by = board.clientTop, cw = b.width - 2 * bx, ch = b.height - 2 * by;
    var onPhone = phone.matches && !!brandIcon;
    g.size = Math.max(1, cw * .86);
    g.left = b.left + window.scrollX + bx + cw * .07;
    g.top = b.top - ty + sy + by + ch * .07;
    if (onPhone) {
      phDock.style.left = brandIcon.offsetLeft + 'px'; phDock.style.top = brandIcon.offsetTop + 'px';
      phDock.style.width = brandIcon.offsetWidth + 'px'; phDock.style.height = brandIcon.offsetHeight + 'px';
    }
    var navH = nav ? nav.getBoundingClientRect().height : 74;
    // wide screens: centre a card in the margin right of the content, halfway down the space below the nav
    var side = false;
    if (!onPhone && mainWrap) {
      var wr = mainWrap.getBoundingClientRect(), right = wr.right - (parseFloat(getComputedStyle(mainWrap).paddingRight) || 0);
      var gutter = root.clientWidth - right, outer = Math.min(156, gutter - 40);
      if (outer >= 84) {
        side = true;
        sideCard.style.width = sideCard.style.height = outer + 'px';
        sideCard.style.left = (right + (gutter - outer) / 2) + 'px';
        sideCard.style.top = (navH + (window.innerHeight - navH - outer) / 2) + 'px';
      }
    }
    root.classList.toggle('mark-side-on', side);
    // every dock is fixed to the viewport (the nav is sticky), so its place never changes on scroll
    var d = (onPhone ? phDock : side ? sideD : dockD).getBoundingClientRect();
    g.dl = d.left; g.dt = d.top; g.dw = Math.max(1, d.width);
    g.start = Math.max(2, g.top - navH - g.size * .15);
    g.end = Math.max(g.start + 1, g.top + g.size * .75 - navH);
    g.max = scroller.scrollHeight - scroller.clientHeight;
    g.phone = onPhone; g.side = side;
    g.secs = Array.prototype.map.call(document.querySelectorAll('[data-pose]'), function (s) {
      return { top: s.getBoundingClientRect().top + sy, name: s.getAttribute('data-pose') };
    });
    fly.style.width = g.size + 'px'; fly.style.height = g.size + 'px';
    build();
    frame();
  }

  function prog(s) { return Math.max(0, Math.min(1, (s - g.start) / (g.end - g.start))); }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function flyT(s) {
    var e = smooth(prog(s)), fy = g.top - s;
    var x = g.left + (g.dl - g.left) * e, y = fy + (g.dt - fy) * e, k = 1 + (g.dw / g.size - 1) * e;
    return 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + k.toFixed(5) + ')';
  }

  // ---- scroll-linked animations ----
  // the hero copy shows up to the start of the flight, the flying copy during it, the nav copy after
  var anims = null;
  function steps(a, b, at) {   // opacity a before scroll position `at`, b from there on
    var o = Math.max(0, Math.min(1, at / g.max));
    return [{ offset: 0, opacity: a }, { offset: o, opacity: a }, { offset: o, opacity: b }, { offset: 1, opacity: b }];
  }
  function fade(a, b) {   // opacity 0 before scroll position a, rising to 1 at b
    var o = function (s) { return Math.max(0, Math.min(1, s / g.max)); };
    return [{ offset: 0, opacity: 0 }, { offset: o(a), opacity: 0 }, { offset: o(b), opacity: 1 }, { offset: 1, opacity: 1 }];
  }
  function build() {
    if (!ST || g.max < 1) { stopAnims(); return; }
    var max = g.max, o = function (s) { return Math.max(0, Math.min(1, s / max)); };
    var s0 = Math.min(g.start, max), s1 = Math.min(g.end, max), N = 36, landed = g.end <= max, fr = [];
    fr.push({ offset: 0, transform: flyT(0), opacity: 0 });
    fr.push({ offset: o(s0), transform: flyT(s0), opacity: 0 });
    fr.push({ offset: o(s0), transform: flyT(s0), opacity: 1 });
    for (var i = 1; i < N; i++) { var s = s0 + (s1 - s0) * i / N; fr.push({ offset: o(s), transform: flyT(s), opacity: 1 }); }
    fr.push({ offset: o(s1), transform: flyT(s1), opacity: 1 });
    fr.push({ offset: o(s1), transform: flyT(s1), opacity: landed ? 0 : 1 });
    fr.push({ offset: 1, transform: flyT(max), opacity: landed ? 0 : 1 });
    var kf = {
      fly: fr,
      slot: steps(1, 0, g.start),
      dock: landed ? steps(0, 1, g.end) : steps(0, 0, max),
      brand: g.phone ? steps(1, 0, g.start + .6 * (g.end - g.start)) : steps(1, 1, max),
      card: landed ? fade(g.start + .55 * (g.end - g.start), g.end) : steps(0, 0, max)
    };
    if (!anims) {
      var tl = new ScrollTimeline({ source: scroller, axis: 'block' });
      var mk = function (el, frames) { return el.animate(frames, { timeline: tl, fill: 'both', easing: 'linear' }); };
      anims = { fly: mk(fly, kf.fly), slot: mk(svg, kf.slot), dock: mk(dockSvg, kf.dock), ph: mk(phSvg, kf.dock), side: mk(sideSvg, kf.dock), card: mk(sideCard, kf.card), brand: brandIcon ? mk(brandIcon, kf.brand) : null };
    } else {
      anims.fly.effect.setKeyframes(kf.fly); anims.slot.effect.setKeyframes(kf.slot);
      anims.dock.effect.setKeyframes(kf.dock); anims.ph.effect.setKeyframes(kf.dock);
      anims.side.effect.setKeyframes(kf.dock); anims.card.effect.setKeyframes(kf.card);
      if (anims.brand) anims.brand.effect.setKeyframes(kf.brand);
    }
  }
  function stopAnims() {
    if (!anims) return;
    Object.keys(anims).forEach(function (k) { if (anims[k]) anims[k].cancel(); });
    anims = null;
  }
  // the same states written directly: browsers without ScrollTimeline, or a page too short to scroll
  function applyFallback(s) {
    var slot = s < g.start, dock = s >= g.end;
    fly.style.transform = flyT(s); fly.style.opacity = slot || dock ? 0 : 1;
    svg.style.opacity = slot ? 1 : 0; dockSvg.style.opacity = phSvg.style.opacity = sideSvg.style.opacity = dock ? 1 : 0;
    var a = g.start + .55 * (g.end - g.start);
    sideCard.style.opacity = Math.max(0, Math.min(1, (s - a) / Math.max(1, g.end - a)));
    if (brandIcon) brandIcon.style.opacity = g.phone && prog(s) >= .6 ? 0 : '';
  }

  // ---- which picture: follows the section under the reading line once the mark has docked ----
  var pending = null, timer = 0, raf = 0, assembling = false, asmTimer = 0;
  function poseFor(s) {
    if (s < g.end) return 'guru';
    var line = s + window.innerHeight * .4, name = 'guru';
    for (var i = 0; i < g.secs.length; i++) if (g.secs[i].top <= line) name = g.secs[i].name;
    return name;
  }
  function clearPending() { if (timer) { clearTimeout(timer); timer = 0; } pending = null; }
  function wantPose(name, s) {
    if (name === pose) { clearPending(); return; }
    // heading back to the hero: become the guru straight away, so the flight carries the guru
    if (s < g.end) { clearPending(); setPose(name, false); return; }
    if (name === pending) return;
    // otherwise wait until the reader settles on a section, so a fast scroll doesn't flicker
    pending = name; if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = 0; var n = pending; pending = null; if (n) setPose(n, true); }, 110);
  }
  function frame() {
    raf = 0;
    var s = window.scrollY;
    if (!anims) applyFallback(s);
    if (!assembling) wantPose(poseFor(s), s);
  }
  function onScroll() { if (!raf) raf = requestAnimationFrame(frame); }

  var mq = 0;
  function remeasure() { if (!mq) mq = requestAnimationFrame(function () { mq = 0; measure(); }); }

  // ---- build-in on load and on replay: shapes start scattered and settle into the guru ----
  function assemble() {
    assembling = true; clearPending();
    root.classList.add('mark-snap');
    POSES.guru.forEach(function (p, i) {
      var a = i * 2.39996, dist = 62 + (i % 3) * 14;
      paint(i, [60 + Math.cos(a) * dist, 60 + Math.sin(a) * dist, p[2] * .3, p[3] * .3, p[4] + (i % 2 ? 140 : -140), p[5]], '0ms');
    });
    svg.getBoundingClientRect();
    root.classList.remove('mark-snap');
    requestAnimationFrame(function () {
      POSES.guru.forEach(function (p, i) { paint(i, p, (80 + i * 45) + 'ms'); rot[i] = p[4]; });
      pose = 'guru';
      clearTimeout(asmTimer);
      asmTimer = setTimeout(function () { assembling = false; frame(); }, 80 + 12 * 45 + 800);
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', remeasure);
  window.addEventListener('load', remeasure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  if (window.ResizeObserver) new ResizeObserver(remeasure).observe(document.body);
  if (hb) hb.addEventListener('animationend', remeasure);

  assembling = true; measure(); assembling = false;
  if (window.scrollY < 40) assemble();
  else snapTo(poseFor(window.scrollY));
  if (replay) replay.addEventListener('click', function () {
    var hero = board.closest('.hero-dark'); if (hero) hero.scrollLeft = 0;   // never leave the hero shifted sideways
    if (window.scrollY > 0) window.scrollTo(0, 0);
    assemble();
  });
})();
