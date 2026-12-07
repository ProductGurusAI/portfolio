/* Homepage hero: the knight's route is drawn first, then it lifts, jumps over its own pawns, and the team follows.
   One 11-second loop built with the Web Animations API. Pauses off-screen, on the Pause button, and never runs under reduced motion. */
(function () {
  'use strict';
  var board = document.getElementById('chess'); if (!board) return;
  var btn = document.getElementById('chess-pause');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !board.animate) return;

  var T = 11000, SQ = 16;                         // loop length; one square in cqw (80cqw board / 5)
  var EASE = 'cubic-bezier(.45,0,.35,1)';
  function mv(dx, dy) { return 'translate3d(' + dx * SQ + 'cqw,' + dy * SQ + 'cqw,0)'; }
  function up(z) { return 'translateZ(' + z + 'cqw)'; }
  function $(id) { return document.getElementById(id); }
  var anims = [];
  function run(el, frames) { if (!el) return; anims.push(el.animate(frames, { duration: T, iterations: Infinity, easing: 'linear' })); }
  // keyframes: [offset, value] pairs for one property
  function kf(prop, pairs) { return pairs.map(function (p) { var o = { offset: p[0], easing: EASE }; o[prop] = p[1]; return o; }); }
  function moves(id, pairs) { var el = $(id); run(el, kf('transform', pairs)); }
  function home(stay) { return [[0, mv(0, 0)]].concat(stay, [[.94, stay[stay.length - 1][1]], [.95, mv(0, 0)], [1, mv(0, 0)]]); }

  // the knight: b1 -> c3 over the pawns, then c3 -> e4
  moves('pc-wn', home([[.19, mv(0, 0)], [.27, mv(1, -2)], [.53, mv(1, -2)], [.61, mv(3, -3)]]));
  run($('pc-wn').querySelector('.pc-up'), kf('transform', [[0, up(0)], [.13, up(0)], [.17, up(3)], [.19, up(3)], [.23, up(13)], [.27, up(0)], [.49, up(0)], [.52, up(2.5)], [.57, up(11)], [.61, up(0)], [1, up(0)]]));
  run($('pc-wn').querySelector('.pc-sh'), kf('transform', [[0, 'translateZ(.5px) scale(1)'], [.19, 'translateZ(.5px) scale(.85)'], [.23, 'translateZ(.5px) scale(.55)'], [.27, 'translateZ(.5px) scale(1)'], [.57, 'translateZ(.5px) scale(.6)'], [.61, 'translateZ(.5px) scale(1)'], [1, 'translateZ(.5px) scale(1)']]));
  // the rest of the board answers, and the team follows the route the knight scouted
  moves('pc-bp2', home([[.31, mv(0, 0)], [.35, mv(0, 1)]]));
  moves('pc-wp2', home([[.40, mv(0, 0)], [.44, mv(0, -1)]]));
  moves('pc-wp3', home([[.66, mv(0, 0)], [.70, mv(0, -1)]]));
  moves('pc-bb', home([[.74, mv(0, 0)], [.78, mv(1, 1)]]));
  moves('pc-wp1', home([[.81, mv(0, 0)], [.85, mv(0, -1)]]));

  // routes and landing squares: shown before each jump, gone once the knight lands
  function show(id, a, b) { run($(id), kf('opacity', [[0, 0], [a, 0], [a + .03, 1], [b - .03, 1], [b, 0], [1, 0]])); }
  show('cb-r1', .03, .27); show('cb-t1', .06, .30);
  show('cb-r2', .38, .61); show('cb-t2', .41, .64);
  ['cb-r1', 'cb-r2'].forEach(function (id) { anims.push($(id).animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -.56 }], { duration: 1400, iterations: Infinity })); });

  // everything fades out and resets together at the end of the loop
  Array.prototype.forEach.call(board.querySelectorAll('.pc'), function (el) {
    el.querySelector('img').animate(kf('opacity', [[0, 1], [.89, 1], [.92, 0], [.96, 0], [1, 1]]), { duration: T, iterations: Infinity });
  });
  anims = anims.concat(board.getAnimations({ subtree: true }).filter(function (a) { return anims.indexOf(a) < 0; }));

  var userPaused = false, visible = true;
  function sync() { anims.forEach(function (a) { if (userPaused || !visible) a.pause(); else a.play(); }); }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; sync(); }).observe(board);
  }
  document.addEventListener('visibilitychange', function () { visible = !document.hidden; sync(); });
  if (btn) btn.addEventListener('click', function () {
    userPaused = !userPaused; btn.textContent = userPaused ? 'Play' : 'Pause'; btn.setAttribute('aria-pressed', String(userPaused)); sync();
  });
})();
