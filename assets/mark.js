/* Homepage mark: 13 flat shapes on a 120-unit grid. They sit as a guru in the hero,
   fly into the nav as you scroll, and rearrange into a new picture for each section. */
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
  var KIT = ['r', 'r', 'r', 'r', 'q', 'q', 'q', 'q', 'h', 'h', 't', 't', 'a'];
  var COL = { i: '#141412', a: '#FFC321', c: '#FFFDF7', p: '#CFC8B8' };
  var P = function (x, y) { return [x, y, .01, .01, 0, 'i']; };            // parked
  // circle of four quarter discs, radius r, centre X,Y
  function ring(X, Y, r, c) { var h = r / 2; return [[X + h, Y - h, r, r, 0, c], [X + h, Y + h, r, r, 90, c], [X - h, Y + h, r, r, 180, c], [X - h, Y - h, r, r, 270, c]]; }
  // circle of two half discs, diameter d
  function dot(X, Y, d, c) { return [[X, Y - d / 4, d, d, 0, c], [X, Y + d / 4, d, d, 180, c]]; }

  var POSES = {
    guru: [                                                                   // seated guru: glow, topknot, head, shoulders, arms to the knees, crossed legs, hands in the lap
      [60, 89, 92, 15, 0, 'i'], [60, 81, 22, 7, 0, 'a'], [60, 61, 34, 32, 0, 'i'], [60, 104, 104, 5, 0, 'p']
    ].concat(ring(60, 28, 23, 'a'), dot(60, 28, 20, 'i'), [[36.5, 64, 13, 32, 180, 'i'], [83.5, 64, 32, 13, 270, 'i'], [60, 13, 9, 9, 0, 'i']]),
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
  var shapes = Array.prototype.slice.call(svg.querySelectorAll('path'));
  if (shapes.length !== KIT.length) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var root = document.documentElement;
  var board = document.getElementById('mark-slot'), dockD = document.getElementById('mark-dock'),
      brandIcon = document.querySelector('.nav .brand-icon'), replay = document.getElementById('mark-replay');
  var phone = window.matchMedia('(max-width: 720px)');
  var pose = 'guru', rot = POSES.guru.map(function (p) { return p[4]; });

  function setPose(name, ripple) {
    if (name === pose) return;
    var list = POSES[name];
    shapes.forEach(function (el, i) {
      var p = list[i].slice();
      p[4] += Math.round((rot[i] - p[4]) / 360) * 360;   // turn the short way round
      rot[i] = p[4];
      el.style.transitionDelay = ripple ? (i * 24) + 'ms' : '0ms';
      el.style.transform = tf(p);
      el.style.fill = COL[p[5]]; el.style.stroke = p[2] < 1 ? 'transparent' : COL[p[5]];
    });
    pose = name;
  }

  if (reduce.matches) return;   // static picture in the hero, nothing moves

  // the flying layer: a fixed copy position driven by scroll; the svg itself moves into it
  var fly = document.createElement('div');
  fly.className = 'mark-fly'; fly.setAttribute('aria-hidden', 'true');
  document.body.appendChild(fly); fly.appendChild(svg);
  root.classList.add('mark-on');
  shapes.forEach(function (el, i) { var p = POSES.guru[i]; el.style.transform = tf(p); el.style.fill = COL[p[5]]; el.style.stroke = p[2] < 1 ? 'transparent' : COL[p[5]]; });

  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-pose]'));
  var ease = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var ticking = false, navH = 74;
  function frame() {
    ticking = false;
    var b = board.getBoundingClientRect(), pad = b.width * .07, d = (phone.matches ? brandIcon : dockD).getBoundingClientRect();
    var s = { left: b.left + pad, top: b.top + pad, width: b.width - 2 * pad, height: b.height - 2 * pad };
    navH = document.querySelector('.nav').getBoundingClientRect().height;
    var y = window.scrollY, slotTop = s.top + y;
    var start = Math.max(0, slotTop - navH - s.height * .15), end = slotTop + s.height * .75 - navH;
    var p = Math.max(0, Math.min(1, (y - start) / Math.max(1, end - start))), e = ease(p);
    var x = s.left + (d.left - s.left) * e, top = s.top + (d.top - s.top) * e, w = s.width + (d.width - s.width) * e;
    fly.style.width = s.width + 'px'; fly.style.height = s.width + 'px';
    fly.style.transform = 'translate(' + x + 'px,' + top + 'px) scale(' + (w / s.width) + ')';
    root.classList.toggle('mark-docked', p >= 1);
    if (brandIcon) brandIcon.style.opacity = phone.matches && p > .6 ? 0 : '';
    // which section is under the reading line
    var line = window.innerHeight * .4, name = 'guru';
    if (p >= 1) {
      for (var i = 0; i < sections.length; i++) {
        var r = sections[i].getBoundingClientRect();
        if (r.top <= line) name = sections[i].getAttribute('data-pose');
      }
    }
    setPose(name, true);
  }
  function req() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  window.addEventListener('scroll', req, { passive: true });
  window.addEventListener('resize', req);
  frame();

  // build-in on load and on replay: shapes start scattered and settle into the guru
  function assemble() {
    root.classList.add('mark-snap');
    shapes.forEach(function (el, i) {
      var p = POSES.guru[i], a = i * 2.39996, dist = 62 + (i % 3) * 14;
      el.style.transitionDelay = '0ms';
      el.style.transform = tf([60 + Math.cos(a) * dist, 60 + Math.sin(a) * dist, p[2] * .3, p[3] * .3, p[4] + (i % 2 ? 140 : -140)]);
    });
    svg.getBoundingClientRect();
    root.classList.remove('mark-snap');
    requestAnimationFrame(function () {
      shapes.forEach(function (el, i) { var p = POSES.guru[i]; el.style.transitionDelay = (80 + i * 45) + 'ms'; el.style.transform = tf(p); rot[i] = p[4]; });
      pose = 'guru';
    });
  }
  if (window.scrollY < 40) assemble();
  if (replay) replay.addEventListener('click', function () { if (window.scrollY > 0) window.scrollTo(0, 0); assemble(); });
})();
