/* ShiftFlow sandbox UI: a week grid you can edit, the rule checks re-running on every change,
   and a break planner for one day at a time. All logic lives in shiftflow-engine.js. */
(function () {
  'use strict';
  var E = window.ShiftflowEngine, root = document.getElementById('sf-demo');
  if (!E || !root) return;
  var $ = function (s) { return root.querySelector(s); };
  var DAYS = E.DAYS, TEAM = E.TEAM, SH = E.SHIFTS;
  var draft, breaks = {}, day = 'Mon', presetName = 'mistakes';

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function range(c) { return E.clock(SH[c].s) + '–' + E.clock(SH[c].e); }

  // the hand-made draft: a clean week with seven typical mistakes dropped in
  function mistakes() {
    var m = E.build();
    m.nina.Sat = 'MID';             // works on a day she asked for off
    m.leo.Sat = 'CLOSE'; m.leo.Sun = 'OPEN';   // close then open: 7.5 h rest
    m.omar.Tue = 'CLOSE';           // on the same day as Zoe
    m.jack.Fri = null;              // drops below his contract minimum, thins Friday evening
    m.sam.Mon = 'OPEN';             // Sam only works afternoons on weekdays
    return m;
  }
  var PRESETS = { mistakes: mistakes, built: E.build, empty: E.empty };

  /* ---------- week grid ---------- */
  var grid = $('#sf-grid');
  function buildGrid() {
    var h = '<thead><tr><th scope="col">Team</th>' + DAYS.map(function (d) { return '<th scope="col">' + d + '</th>'; }).join('') + '<th scope="col">Hours</th></tr></thead><tbody>';
    TEAM.forEach(function (p) {
      h += '<tr data-p="' + p.id + '"><th scope="row"><b>' + esc(p.name) + '</b><span>' + (p.role === 'lead' ? 'Shift lead' : 'Barista') + ', ' + p.min + '–' + p.max + ' h</span></th>';
      DAYS.forEach(function (d) {
        var cls = E.off(p.id, d) ? ' sf-req' : (p.avail[d] === 'none' ? ' sf-na' : '');
        var note = E.off(p.id, d) ? 'asked for this day off' : (p.avail[d] === 'none' ? 'not available' : (p.avail[d] === 'am' ? 'mornings only' : (p.avail[d] === 'pm' ? 'afternoons only' : '')));
        h += '<td class="sf-cell' + cls + '" data-d="' + d + '"' + (note ? ' title="' + note + '"' : '') + '><select aria-label="' + esc(p.name) + ', ' + d + (note ? ' (' + note + ')' : '') + '"><option value="">Off</option>' +
          E.ORDER.map(function (c) { return '<option value="' + c + '">' + SH[c].label + '</option>'; }).join('') + '</select>' +
          (note && p.avail[d] !== 'all' ? '<i class="sf-tag">' + (E.off(p.id, d) ? 'Off asked' : p.avail[d] === 'none' ? 'Unavailable' : p.avail[d] === 'am' ? 'AM only' : 'PM only') + '</i>' : '') + '</td>';
      });
      h += '<td class="sf-hrs" data-h></td></tr>';
    });
    grid.innerHTML = h + '</tbody>';
    $('#sf-legend').innerHTML = E.ORDER.map(function (c) { return '<span class="sf-lg sf-' + c.toLowerCase() + '"><b>' + SH[c].label + '</b> ' + range(c) + '</span>'; }).join('');
    grid.addEventListener('change', function (e) {
      var sel = e.target; if (sel.tagName !== 'SELECT') return;
      var td = sel.closest('td'), id = td.parentNode.getAttribute('data-p'), d = td.getAttribute('data-d');
      draft[id][d] = sel.value || null;
      delete (breaks[d] || {})[id];     // their breaks follow the new shift
      presetName = ''; markPreset();
      refresh();
    });
  }
  function paintGrid(res) {
    var bad = {};
    res.issues.forEach(function (i) { i.cells.forEach(function (c) { if (c[0] && c[1]) bad[c[0] + '|' + c[1]] = 1; if (c[0] && !c[1]) bad[c[0] + '|h'] = 1; }); });
    TEAM.forEach(function (p) {
      var tr = grid.querySelector('tr[data-p="' + p.id + '"]');
      DAYS.forEach(function (d) {
        var td = tr.querySelector('td[data-d="' + d + '"]'), sel = td.querySelector('select'), c = draft[p.id][d];
        sel.value = c || '';
        td.className = 'sf-cell' + (E.off(p.id, d) ? ' sf-req' : (p.avail[d] === 'none' ? ' sf-na' : '')) + (c ? ' sf-on sf-' + c.toLowerCase() : '') + (bad[p.id + '|' + d] ? ' sf-bad' : '');
      });
      var h = E.weekHours(draft, p.id), hc = tr.querySelector('[data-h]');
      hc.textContent = h + ' h'; hc.className = 'sf-hrs' + (bad[p.id + '|h'] ? ' sf-bad' : '');
    });
  }

  /* ---------- checks panel ---------- */
  var KIND = { hours: 'Contract hours', timeoff: 'Time off', avail: 'Availability', rest: 'Rest between shifts', apart: 'Kept apart', cover: 'Coverage', budget: 'Budget' };
  function paintIssues(res) {
    var n = res.issues.length, sum = $('#sf-sum');
    sum.className = 'sf-sum ' + (n ? 'sf-sum-bad' : 'sf-sum-ok');
    sum.innerHTML = n ? '<b>' + n + ' ' + (n === 1 ? 'problem' : 'problems') + '</b> the manager would have to catch' : '<b>All checks pass</b> for this week';
    $('#sf-budget').textContent = res.total + ' of ' + E.BUDGET + ' budgeted hours';
    $('#sf-issues').innerHTML = n ? res.issues.map(function (i, k) {
      var c = i.cells[0] || [];
      return '<li><button type="button" data-k="' + k + '" data-p="' + (c[0] || '') + '" data-d="' + (c[1] || '') + '"><span class="sf-kind">' + KIND[i.kind] + '</span>' + esc(i.msg) + '</button></li>';
    }).join('') : '<li class="sf-none">Every rule is met: contract hours, availability, time off, rest, kept-apart pairs, coverage and budget.</li>';
  }
  $('#sf-issues').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var id = b.getAttribute('data-p'), d = b.getAttribute('data-d'), target = null;
    if (id && d) target = grid.querySelector('tr[data-p="' + id + '"] td[data-d="' + d + '"] select');
    else if (id) target = grid.querySelector('tr[data-p="' + id + '"] td[data-d="Mon"] select');
    else if (d) { pickDay(d); target = $('#sf-breaks'); }
    if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.focus({ preventScroll: true }); }
  });

  /* ---------- break planner ---------- */
  var T0 = 360, T1 = 1350, SPAN = T1 - T0;
  function pct(m) { return ((m - T0) / SPAN * 100).toFixed(3) + '%'; }
  function dayBreaks(d) {
    breaks[d] = breaks[d] || {};
    TEAM.forEach(function (p) {
      var c = draft[p.id][d];
      if (!c) { delete breaks[d][p.id]; return; }
      if (!breaks[d][p.id]) breaks[d][p.id] = E.defaultBreaks(c);
    });
    return breaks[d];
  }
  function paintBreaks() {
    var b = dayBreaks(day), clashes = E.breakClashes(draft, day, b), hot = {};
    clashes.forEach(function (c) { c.ids.forEach(function (x) { hot[x[0] + '|' + x[1]] = 1; }); });
    var ppl = TEAM.filter(function (p) { return draft[p.id][day]; });
    ppl.sort(function (a, c) { return SH[draft[a.id][day]].s - SH[draft[c.id][day]].s; });
    $('#sf-timeline').innerHTML = ppl.length ? ppl.map(function (p) {
      var c = draft[p.id][day], s = SH[c];
      var blocks = '', sels = '';
      b[p.id].forEach(function (br, k) {
        var w = E.breakWindow(c, br[1]), opts = '';
        for (var t = w[0]; t <= w[1]; t += 15) opts += '<option value="' + t + '"' + (t === br[0] ? ' selected' : '') + '>' + E.clock(t) + '</option>';
        blocks += '<span class="sf-br' + (hot[p.id + '|' + k] ? ' sf-hot' : '') + '" style="left:' + pct(br[0]) + ';width:' + (br[1] / SPAN * 100).toFixed(3) + '%"></span>';
        sels += '<label class="sf-brsel' + (hot[p.id + '|' + k] ? ' sf-hot' : '') + '">' + br[1] + '-min break <select data-p="' + p.id + '" data-k="' + k + '" aria-label="' + esc(p.name) + ', ' + br[1] + '-minute break start">' + opts + '</select></label>';
      });
      return '<div class="sf-line"><div class="sf-who"><b>' + esc(p.name) + '</b><span>' + (p.role === 'lead' ? 'Shift lead' : 'Barista') + ', ' + s.label + ' ' + range(c) + '</span></div>' +
        '<div class="sf-track"><span class="sf-shift sf-' + c.toLowerCase() + '" style="left:' + pct(s.s) + ';width:' + ((s.e - s.s) / SPAN * 100).toFixed(3) + '%"></span>' + blocks + '</div>' +
        '<div class="sf-brs">' + sels + '</div></div>';
    }).join('') : '<p class="sf-none">Nobody is working on ' + day + '.</p>';
    var cl = $('#sf-clashes');
    cl.className = 'sf-clashes ' + (clashes.length ? 'sf-sum-bad' : 'sf-sum-ok');
    cl.innerHTML = clashes.length ? '<b>' + clashes.length + ' break ' + (clashes.length === 1 ? 'clash' : 'clashes') + '</b><ul>' + clashes.map(function (c) { return '<li>' + esc(c.msg) + '</li>'; }).join('') + '</ul>' : '<b>No break clashes on ' + day + '.</b> Every role stays covered and each handover has 15 minutes.';
    $('#sf-spread').disabled = !clashes.length;
  }
  $('#sf-timeline').addEventListener('change', function (e) {
    var s = e.target; if (s.tagName !== 'SELECT') return;
    breaks[day][s.getAttribute('data-p')][+s.getAttribute('data-k')][0] = +s.value;
    paintBreaks();
  });
  $('#sf-spread').addEventListener('click', function () {
    var r = E.spreadBreaks(draft, day, dayBreaks(day)); breaks[day] = r.breaks; paintBreaks();
  });
  $('#sf-resetb').addEventListener('click', function () { delete breaks[day]; paintBreaks(); });
  var dayTabs = $('#sf-days');
  dayTabs.innerHTML = DAYS.map(function (d) { return '<button type="button" data-d="' + d + '">' + d + '</button>'; }).join('');
  function pickDay(d) {
    day = d;
    Array.prototype.forEach.call(dayTabs.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-d') === d)); });
    paintBreaks();
  }
  dayTabs.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) pickDay(b.getAttribute('data-d')); });

  /* ---------- presets ---------- */
  function markPreset() {
    Array.prototype.forEach.call(root.querySelectorAll('[data-preset]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-preset') === presetName)); });
  }
  function load(name) {
    presetName = name; draft = PRESETS[name](); breaks = {};
    if (name === 'mistakes') {   // plus one break clash: two baristas sent on break together on Saturday
      var sat = dayBreaks('Sat'), bs = TEAM.filter(function (p) { return p.role === 'barista' && draft[p.id].Sat; }), done = false;
      bs.forEach(function (x) { bs.forEach(function (y) {
        if (done || x === y) return;
        sat[x.id].forEach(function (br) {
          var w = E.breakWindow(draft[y.id].Sat, sat[y.id][0][1]);
          if (!done && br[0] >= w[0] && br[0] <= w[1]) { sat[y.id][0][0] = br[0]; done = true; }
        });
      }); });
    }
    markPreset(); refresh();
  }
  root.addEventListener('click', function (e) { var b = e.target.closest('[data-preset]'); if (b) load(b.getAttribute('data-preset')); });

  function refresh() { var r = E.check(draft); paintGrid(r); paintIssues(r); paintBreaks(); }

  buildGrid();
  load('mistakes');
  pickDay('Sat');
  root.classList.add('sf-ready');
})();
