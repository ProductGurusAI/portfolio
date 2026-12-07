/* ShiftFlow sandbox in the original ShiftFlow PRO interface: team, schedule board with live
   compliance checks, and the daily break planner. All rules live in shiftflow-engine.js. */
(function () {
  'use strict';
  var E = window.ShiftflowEngine, app = document.getElementById('sf-app');
  if (!E || !app) return;
  var $ = function (s) { return document.querySelector(s); };
  var DAYS = E.DAYS, TEAM = E.TEAM, SH = E.SHIFTS;
  var draft, breaks = {}, day = 'Sat', budget = 300;
  var CLS = { OPEN: 'shift-o', AM: 'shift-m', MID: 'shift-mid', PM: 'shift-e', CLOSE: 'shift-c' };
  var WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>';

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function t12(m) { var h = Math.floor(m / 60), mm = m % 60, ap = h >= 12 ? 'p' : 'a'; h = h % 12 || 12; return h + (mm ? ':' + (mm < 10 ? '0' : '') + mm : ':00') + ap; }
  function range(c) { return t12(SH[c].s) + ' - ' + t12(SH[c].e); }
  function roleName(p) { return p.role === 'lead' ? 'Shift Lead' : 'Barista'; }
  function roleBadge(p) { return '<span class="role-badge ' + (p.role === 'lead' ? 'role-lead' : 'role-barista') + '">' + (p.role === 'lead' ? 'LEAD' : 'BAR') + '</span>'; }
  var AV = { all: 'Any shift', am: 'Mornings only', pm: 'Afternoons only', none: 'Unavailable' };

  /* ---------- tabs (sidebar) ---------- */
  var TITLES = {
    team: ['Team & Contracts', 'Who works here, their contract hours, availability and time off.'],
    timetable: ['Schedule Draft Board', 'Review, edit and check the weekly timetable.'],
    breaks: ['Daily Break Planner', 'Select any day to review shift breaks and check for overlap conflicts.']
  };
  function showTab(t) {
    Array.prototype.forEach.call(document.querySelectorAll('.nav-item'), function (b) {
      var on = b.getAttribute('data-tab') === t; b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    ['team', 'timetable', 'breaks'].forEach(function (k) { var s = $('#tab-' + k); s.hidden = k !== t; s.classList.toggle('active', k === t); });
    $('#panel-title').textContent = TITLES[t][0]; $('#panel-desc').textContent = TITLES[t][1];
    if (t === 'breaks') paintBreaks();
    if (t === 'team') paintTeam();
  }
  document.querySelector('.nav-menu').addEventListener('click', function (e) { var b = e.target.closest('.nav-item'); if (b) showTab(b.getAttribute('data-tab')); });

  /* ---------- theme ---------- */
  var themeBox = $('#theme-checkbox');
  try { if (localStorage.getItem('sf-sandbox-theme') === 'light') { document.body.classList.add('light-mode'); themeBox.checked = true; } } catch (e) { /* no storage */ }
  themeBox.addEventListener('change', function () {
    document.body.classList.toggle('light-mode', themeBox.checked);
    try { localStorage.setItem('sf-sandbox-theme', themeBox.checked ? 'light' : 'dark'); } catch (e) { /* no storage */ }
  });

  /* ---------- presets ---------- */
  function mistakes() {   // a clean week with seven typical errors dropped in by hand
    var m = E.build();
    m.nina.Sat = 'MID';
    m.leo.Sat = 'CLOSE'; m.leo.Sun = 'OPEN';
    m.omar.Tue = 'CLOSE';
    m.jack.Fri = null;
    m.sam.Mon = 'OPEN';
    return m;
  }
  function load(name) {
    draft = name === 'mistakes' ? mistakes() : name === 'built' ? E.build() : E.empty();
    breaks = {};
    refresh();
  }
  document.querySelector('.timetable-actions-toolbar').addEventListener('click', function (e) { var b = e.target.closest('[data-preset]'); if (b) load(b.getAttribute('data-preset')); });
  $('#sf-budget-in').addEventListener('input', function () { var v = parseInt(this.value, 10); budget = v > 0 ? v : 300; refresh(); });

  /* ---------- schedule board ---------- */
  var grid = $('#sf-grid');
  function buildGrid() {
    var h = '<thead><tr><th rowspan="2" class="col-sticky-emp">Employee</th><th rowspan="2" class="col-roles col-sticky-roles">Role</th><th colspan="7" class="week-hdr">This Week</th><th rowspan="2">Hours</th></tr><tr>' +
      DAYS.map(function (d) { return '<th>' + d + '</th>'; }).join('') + '</tr></thead><tbody>';
    TEAM.forEach(function (p) {
      h += '<tr data-p="' + p.id + '"><td class="col-sticky-emp"><strong>' + esc(p.name) + '</strong></td><td class="col-roles col-sticky-roles"><div style="display:flex;gap:4px;flex-wrap:wrap;">' + roleBadge(p) + '</div></td>';
      DAYS.forEach(function (d) {
        var note = E.off(p.id, d) ? 'Off requested' : p.avail[d] !== 'all' ? AV[p.avail[d]] : '';
        h += '<td data-d="' + d + '"><select class="badge" aria-label="' + esc(p.name) + ', ' + d + (note ? ' (' + note + ')' : '') + '"><option value="">OFF</option>' +
          E.ORDER.map(function (c) { return '<option value="' + c + '">' + range(c) + '</option>'; }).join('') + '</select>' + (note ? '<span class="sb-tag">' + note + '</span>' : '') + '</td>';
      });
      h += '<td class="sb-hrs" data-h></td></tr>';
    });
    h += '</tbody><tfoot><tr class="sb-foot"><td class="col-sticky-emp">Total Hours</td><td class="col-roles col-sticky-roles"></td>' + DAYS.map(function (d) { return '<td data-t="' + d + '"></td>'; }).join('') + '<td data-t="all"></td></tr></tfoot>';
    grid.innerHTML = h;
    grid.addEventListener('change', function (e) {
      var s = e.target; if (s.tagName !== 'SELECT') return;
      var td = s.closest('td'), id = td.parentNode.getAttribute('data-p'), d = td.getAttribute('data-d');
      draft[id][d] = s.value || null;
      if (breaks[d]) delete breaks[d][id];
      refresh();
    });
  }
  function paintGrid(res) {
    var bad = {};
    res.issues.forEach(function (i) { i.cells.forEach(function (c) { if (c[0]) bad[c[0] + '|' + (c[1] || 'h')] = 1; }); });
    TEAM.forEach(function (p) {
      var tr = grid.querySelector('tr[data-p="' + p.id + '"]');
      DAYS.forEach(function (d) {
        var s = tr.querySelector('td[data-d="' + d + '"] select'), c = draft[p.id][d];
        s.value = c || '';
        s.className = 'badge ' + (c ? CLS[c] : (E.off(p.id, d) ? 'shift-timeoff' : 'shift-off')) + (bad[p.id + '|' + d] ? ' sb-bad' : '');
        s.title = c ? SH[c].label + ' shift, ' + range(c) : 'Off';
      });
      var hc = tr.querySelector('[data-h]');
      hc.textContent = E.weekHours(draft, p.id) + ' hrs';
      hc.className = 'sb-hrs' + (bad[p.id + '|h'] ? ' sb-bad' : '');
    });
    DAYS.forEach(function (d) { grid.querySelector('[data-t="' + d + '"]').textContent = TEAM.reduce(function (t, p) { return t + E.hours(draft[p.id][d]); }, 0) + 'h'; });
    grid.querySelector('[data-t="all"]').textContent = res.total + ' / ' + budget + 'h';
  }

  /* ---------- compliance panel ---------- */
  var KIND = { hours: 'Contract hours', timeoff: 'Time off', avail: 'Availability', rest: 'Rest between shifts', apart: 'Kept apart', cover: 'Coverage', budget: 'Budget' };
  function paintIssues(res) {
    var n = res.issues.length;
    $('#sf-sum').innerHTML = n ? '<span class="sb-badnum">' + n + ' ' + (n === 1 ? 'issue' : 'issues') + ' to fix before publishing</span>' : '<span class="sb-ok">All checks pass. Ready to publish.</span>';
    $('#sf-issues').innerHTML = n ? res.issues.map(function (i, k) {
      var c = i.cells[0] || [];
      return '<button type="button" class="break-conflict-box" data-p="' + (c[0] || '') + '" data-d="' + (c[1] || '') + '">' + WARN + '<span><span class="sb-kind">' + KIND[i.kind] + '</span>' + esc(i.msg) + '</span></button>';
    }).join('') : '<div class="operational-rules-alert"><div class="alert-pill"><span class="pill-dot"></span><strong>Fully compliant:</strong><span style="margin-left:10px;color:var(--text-muted);">contract hours, availability, time off, rest, kept-apart pairs, coverage and budget all pass.</span></div></div>';
  }
  $('#sf-issues').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var id = b.getAttribute('data-p'), d = b.getAttribute('data-d') || 'Mon', target;
    if (id) target = grid.querySelector('tr[data-p="' + id + '"] td[data-d="' + d + '"] select');
    else target = grid.querySelector('thead th:nth-child(' + (DAYS.indexOf(d) + 3) + ')') || grid;
    if (target) { target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); if (target.focus) target.focus({ preventScroll: true }); }
  });

  /* ---------- team tab ---------- */
  function paintTeam() {
    $('#sf-team').innerHTML = TEAM.map(function (p) {
      var avail = DAYS.filter(function (d) { return p.avail[d] !== 'all'; }).map(function (d) { return d + ': ' + AV[p.avail[d]].toLowerCase(); }).join(', ') || 'Any shift, any day';
      var off = E.TIME_OFF.filter(function (t) { return t.id === p.id; }).map(function (t) { return t.day; }).join(', ') || '—';
      var h = E.weekHours(draft, p.id), ok = h >= p.min && h <= p.max;
      return '<tr><td><strong>' + esc(p.name) + '</strong></td><td>' + roleBadge(p) + ' <span style="color:var(--text-muted);font-size:0.8rem;">' + roleName(p) + '</span></td><td>' + p.min + '–' + p.max + ' hrs/wk</td><td style="font-size:0.85rem;color:var(--text-muted);">' + esc(avail) + '</td><td>' + esc(off) + '</td><td><span class="badge ' + (ok ? 'shift-o' : 'shift-off') + '">' + h + ' hrs</span></td></tr>';
    }).join('');
    $('#sf-apart').textContent = E.APART.map(function (a) { return TEAM.filter(function (p) { return a.indexOf(p.id) > -1; }).map(function (p) { return p.name; }).join(' and '); }).join('; ') + ' are scheduled on different days.';
  }

  /* ---------- break planner ---------- */
  var daySel = $('#sf-day');
  daySel.innerHTML = DAYS.map(function (d) { return '<option value="' + d + '">' + d + '</option>'; }).join('');
  daySel.value = day;
  daySel.addEventListener('change', function () { day = daySel.value; paintBreaks(); });
  function dayBreaks(d) {
    breaks[d] = breaks[d] || {};
    TEAM.forEach(function (p) { var c = draft[p.id][d]; if (!c) delete breaks[d][p.id]; else if (!breaks[d][p.id]) breaks[d][p.id] = E.defaultBreaks(c); });
    return breaks[d];
  }
  function paintBreaks() {
    var b = dayBreaks(day), clashes = E.breakClashes(draft, day, b), hot = {};
    clashes.forEach(function (c) { c.ids.forEach(function (x) { hot[x[0] + '|' + x[1]] = 1; }); });
    $('#sf-clashes').innerHTML = clashes.length ? clashes.map(function (c) { return '<div class="break-conflict-box">' + WARN + '<span><strong>' + (c.kind === 'overlap' ? 'Overlap' : 'Handoff warning') + ':</strong> ' + esc(c.msg) + '</span></div>'; }).join('')
      : '<div class="operational-rules-alert"><div class="alert-pill"><span class="pill-dot"></span><strong>Continuous Coverage Confirmed:</strong><span style="margin-left:10px;color:var(--text-muted);">No break overlaps or handoff conflicts on ' + day + '.</span></div></div>';
    var ppl = TEAM.filter(function (p) { return draft[p.id][day]; }).sort(function (x, y) { return SH[draft[x.id][day]].s - SH[draft[y.id][day]].s; });
    $('#sf-breaks').innerHTML = ppl.length ? ppl.map(function (p) {
      var c = draft[p.id][day];
      var sel = b[p.id].map(function (br, k) {
        var w = E.breakWindow(c, br[1]), o = '';
        for (var t = w[0]; t <= w[1]; t += 15) o += '<option value="' + t + '"' + (t === br[0] ? ' selected' : '') + '>' + t12(t) + ' - ' + t12(t + br[1]) + '</option>';
        return '<label class="' + (hot[p.id + '|' + k] ? 'sb-hot' : '') + '">' + br[1] + ' min <select data-p="' + p.id + '" data-k="' + k + '" aria-label="' + esc(p.name) + ', ' + br[1] + '-minute break">' + o + '</select></label>';
      }).join('');
      return '<tr><td><strong>' + esc(p.name) + '</strong></td><td>' + roleBadge(p) + '</td><td><span class="badge ' + CLS[c] + '">' + range(c) + '</span></td><td>' + E.hours(c) + ' hrs</td><td><div class="sb-brk">' + (sel || '<span style="color:var(--text-muted)">No break</span>') + '</div></td></tr>';
    }).join('') : '<tr><td colspan="5" class="empty-state">No one is scheduled to work on ' + day + '.</td></tr>';
    $('#sf-spread').disabled = !clashes.length;
  }
  $('#sf-breaks').addEventListener('change', function (e) {
    var s = e.target; if (s.tagName !== 'SELECT') return;
    breaks[day][s.getAttribute('data-p')][+s.getAttribute('data-k')][0] = +s.value; paintBreaks();
  });
  $('#sf-spread').addEventListener('click', function () { breaks[day] = E.spreadBreaks(draft, day, dayBreaks(day)).breaks; paintBreaks(); });
  $('#sf-resetb').addEventListener('click', function () { delete breaks[day]; paintBreaks(); });

  function refresh() {
    var r = E.check(draft, budget);
    paintGrid(r); paintIssues(r);
    if (!$('#tab-breaks').hidden) paintBreaks();
    if (!$('#tab-team').hidden) paintTeam();
  }

  buildGrid();
  load('mistakes');
  // the hand-made draft also sends two baristas on break together on Saturday
  var sat = dayBreaks('Sat'), bs = TEAM.filter(function (p) { return p.role === 'barista' && draft[p.id].Sat; }), done = false;
  bs.forEach(function (x) { bs.forEach(function (y) {
    if (done || x === y) return;
    sat[x.id].forEach(function (br) { var w = E.breakWindow(draft[y.id].Sat, sat[y.id][0][1]); if (!done && br[0] >= w[0] && br[0] <= w[1]) { sat[y.id][0][0] = br[0]; done = true; } });
  }); });
})();
