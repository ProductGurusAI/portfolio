/* ShiftFlow sandbox engine. A small, generic rebuild of ShiftFlow's deterministic layer for the
   website demo: a fictional café team, one week, plain shift names. It checks a draft against
   contract hours, availability, time off, keep-apart pairs, minimum rest, coverage and budget,
   plans breaks and flags break clashes. It can also build a draft itself. No AI, no network. */
(function (root) {
  'use strict';
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  // minutes from midnight
  var SHIFTS = {
    OPEN: { label: 'Open', s: 360, e: 840 },     // 6:00 to 14:00
    AM:   { label: 'Morning', s: 360, e: 660 },  // 6:00 to 11:00
    MID:  { label: 'Mid', s: 600, e: 1080 },     // 10:00 to 18:00
    PM:   { label: 'Evening', s: 1050, e: 1350 },// 17:30 to 22:30
    CLOSE:{ label: 'Close', s: 870, e: 1350 }    // 14:30 to 22:30
  };
  var ORDER = ['OPEN', 'AM', 'MID', 'PM', 'CLOSE'];
  var MIN_REST = 8 * 60, BUDGET = 300;
  // coverage: at least `n` people on the floor for the whole window, every day
  var COVER = [
    { from: 360, to: 660, n: 2, label: 'morning (6:00 to 11:00)' },
    { from: 720, to: 840, n: 3, label: 'lunch (12:00 to 14:00)' },
    { from: 1050, to: 1350, n: 2, label: 'evening (17:30 to 22:30)' }
  ];

  // avail: per day 'all' | 'am' (shifts ending by 18:00) | 'pm' (shifts starting 10:00 or later) | 'none'
  function A(s) { var o = {}; DAYS.forEach(function (d, i) { o[d] = { a: 'all', m: 'am', p: 'pm', x: 'none' }[s[i]]; }); return o; }
  var TEAM = [
    { id: 'ava',  name: 'Ava Brooks',   role: 'lead', min: 32, max: 40, avail: A('aaaaaxx') },
    { id: 'noah', name: 'Noah Kim',     role: 'lead', min: 32, max: 40, avail: A('xxaaaaa') },
    { id: 'maya', name: 'Maya Singh',   role: 'lead', min: 24, max: 40, avail: A('aaxaaaa') },
    { id: 'leo',  name: 'Leo Martin',   role: 'barista', min: 32, max: 40, avail: A('aaaaaaa') },
    { id: 'zoe',  name: 'Zoe Chen',     role: 'barista', min: 24, max: 32, avail: A('mmmmmxa') },
    { id: 'sam',  name: 'Sam Ortiz',    role: 'barista', min: 16, max: 24, avail: A('pppppaa') },
    { id: 'ivy',  name: 'Ivy Nguyen',   role: 'barista', min: 16, max: 24, avail: A('xxxxaaa') },
    { id: 'omar', name: 'Omar Haddad',  role: 'barista', min: 24, max: 32, avail: A('aaaaaax') },
    { id: 'ella', name: 'Ella Fraser',  role: 'barista', min: 0,  max: 16, avail: A('aaaaaaa') },
    { id: 'ben',  name: 'Ben Wright',   role: 'barista', min: 0,  max: 16, avail: A('ppppaaa') },
    { id: 'nina', name: 'Nina Patel',   role: 'barista', min: 24, max: 32, avail: A('aaaaaaa') },
    { id: 'jack', name: 'Jack Moreau',  role: 'barista', min: 16, max: 24, avail: A('xaaaaxa') }
  ];
  var TIME_OFF = [{ id: 'leo', day: 'Wed' }, { id: 'nina', day: 'Sat' }];
  var APART = [['zoe', 'omar']];   // two people the manager keeps on different days

  function hours(code) { return code && SHIFTS[code] ? (SHIFTS[code].e - SHIFTS[code].s) / 60 : 0; }
  function person(id) { for (var i = 0; i < TEAM.length; i++) if (TEAM[i].id === id) return TEAM[i]; return null; }
  function fits(p, day, code) {
    var a = p.avail[day], s = SHIFTS[code];
    if (a === 'none') return false;
    if (a === 'am') return s.e <= 1080;
    if (a === 'pm') return s.s >= 600;
    return true;
  }
  function off(id, day) { return TIME_OFF.some(function (t) { return t.id === id && t.day === day; }); }
  function partner(id) { for (var i = 0; i < APART.length; i++) { var p = APART[i]; if (p[0] === id) return p[1]; if (p[1] === id) return p[0]; } return null; }
  function weekHours(draft, id) { return DAYS.reduce(function (t, d) { return t + hours(draft[id][d]); }, 0); }
  function restOK(draft, id, di, code) {
    var s = SHIFTS[code];
    if (di > 0) { var prev = draft[id][DAYS[di - 1]]; if (prev && 1440 - SHIFTS[prev].e + s.s < MIN_REST) return false; }
    if (di < 6) { var next = draft[id][DAYS[di + 1]]; if (next && 1440 - s.e + SHIFTS[next].s < MIN_REST) return false; }
    return true;
  }
  function empty() { var d = {}; TEAM.forEach(function (p) { d[p.id] = {}; DAYS.forEach(function (x) { d[p.id][x] = null; }); }); return d; }
  function clone(d) { return JSON.parse(JSON.stringify(d)); }
  function onFloor(draft, day, t0, t1) {   // people working the whole window [t0, t1)
    return TEAM.filter(function (p) { var c = draft[p.id][day]; return c && SHIFTS[c].s <= t0 && SHIFTS[c].e >= t1; });
  }
  function headcount(draft, day, from, to) {   // the thinnest moment in the window
    var low = Infinity;
    for (var t = from; t < to; t += 30) {
      var n = TEAM.filter(function (p) { var c = draft[p.id][day]; return c && SHIFTS[c].s <= t && SHIFTS[c].e >= t + 30; }).length;
      low = Math.min(low, n);
    }
    return low;
  }

  /* ---------- checks ---------- */
  function check(draft, budget) {
    var B = budget || BUDGET;
    var issues = [];
    function add(kind, msg, cells) { issues.push({ kind: kind, msg: msg, cells: cells || [] }); }
    TEAM.forEach(function (p) {
      var h = weekHours(draft, p.id);
      if (h < p.min) add('hours', p.name + ' has ' + h + ' h; their contract minimum is ' + p.min + ' h.', [[p.id]]);
      if (h > p.max) add('hours', p.name + ' has ' + h + ' h; their contract maximum is ' + p.max + ' h.', [[p.id]]);
      DAYS.forEach(function (d, i) {
        var c = draft[p.id][d]; if (!c) return;
        if (off(p.id, d)) add('timeoff', p.name + ' asked for ' + d + ' off but is on ' + SHIFTS[c].label + '.', [[p.id, d]]);
        else if (!fits(p, d, c)) add('avail', p.name + ' isn’t available for ' + SHIFTS[c].label + ' on ' + d + '.', [[p.id, d]]);
        if (i < 6) {
          var n = draft[p.id][DAYS[i + 1]];
          if (n) { var gap = 1440 - SHIFTS[c].e + SHIFTS[n].s; if (gap < MIN_REST) add('rest', p.name + ' gets ' + (gap / 60) + ' h between ' + d + ' ' + SHIFTS[c].label + ' and ' + DAYS[i + 1] + ' ' + SHIFTS[n].label + '; the minimum is 8 h.', [[p.id, d], [p.id, DAYS[i + 1]]]); }
        }
      });
    });
    APART.forEach(function (pair) {
      DAYS.forEach(function (d) {
        if (draft[pair[0]][d] && draft[pair[1]][d]) add('apart', person(pair[0]).name + ' and ' + person(pair[1]).name + ' are both on ' + d + '; they’re kept on different days.', [[pair[0], d], [pair[1], d]]);
      });
    });
    DAYS.forEach(function (d) {
      var openLead = TEAM.some(function (p) { return p.role === 'lead' && draft[p.id][d] === 'OPEN'; });
      var closeLead = TEAM.some(function (p) { return p.role === 'lead' && draft[p.id][d] === 'CLOSE'; });
      if (!openLead) add('cover', 'No shift lead opens on ' + d + '.', [[null, d]]);
      if (!closeLead) add('cover', 'No shift lead closes on ' + d + '.', [[null, d]]);
      COVER.forEach(function (w) {
        var n = headcount(draft, d, w.from, w.to);
        if (n < w.n) add('cover', d + ' ' + w.label + ' drops to ' + n + ' on the floor; it needs ' + w.n + '.', [[null, d]]);
      });
    });
    var total = TEAM.reduce(function (t, p) { return t + weekHours(draft, p.id); }, 0);
    if (total > B) add('budget', 'The week uses ' + total + ' h; the budget is ' + B + ' h.', []);
    return { issues: issues, total: total };
  }

  /* ---------- code-built draft: contract minimums first, then coverage ---------- */
  function canTake(draft, p, di, code) {
    var d = DAYS[di];
    if (draft[p.id][d] || off(p.id, d) || !fits(p, d, code)) return false;
    if (weekHours(draft, p.id) + hours(code) > p.max) return false;
    var mate = partner(p.id); if (mate && draft[mate][d]) return false;
    return restOK(draft, p.id, di, code);
  }
  function need(draft, p) { return p.min - weekHours(draft, p.id); }
  // best person and shift for a slot: whoever is furthest below their contract minimum,
  // on the longer shift if they still need the hours
  function choose(draft, pool, di, codes) {
    var best = null;
    pool.forEach(function (p) {
      var ok = codes.filter(function (c) { return canTake(draft, p, di, c); });
      if (!ok.length) return;
      ok.sort(function (x, y) { return hours(y) - hours(x); });
      var code = need(draft, p) >= hours(ok[0]) ? ok[0] : ok[ok.length - 1];
      var score = [need(draft, p), -weekHours(draft, p.id), -TEAM.indexOf(p)];
      if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && (score[1] > best.score[1] || (score[1] === best.score[1] && score[2] > best.score[2])))) best = { p: p, code: code, score: score };
    });
    return best;
  }
  function build() {
    var draft = empty();
    var leads = TEAM.filter(function (p) { return p.role === 'lead'; }), crew = TEAM.filter(function (p) { return p.role !== 'lead'; });
    // pass 1: a shift lead opens and closes every day
    DAYS.forEach(function (d, di) {
      ['OPEN', 'CLOSE'].forEach(function (code) { var c = choose(draft, leads, di, [code]); if (c) draft[c.p.id][d] = c.code; });
    });
    // pass 2: crew until every coverage window is met
    var plan = [[0, ['OPEN', 'AM']], [2, ['CLOSE', 'PM']], [1, ['MID', 'OPEN']]];
    DAYS.forEach(function (d, di) {
      plan.forEach(function (step) {
        var w = COVER[step[0]], guard = 0;
        while (headcount(draft, d, w.from, w.to) < w.n && guard++ < 6) {
          var c = choose(draft, crew, di, step[1]); if (!c) break;
          draft[c.p.id][d] = c.code;
        }
      });
    });
    // pass 3: lift anyone still under their contract minimum, inside the budget
    TEAM.forEach(function (p) {
      for (var di = 0; di < 7 && need(draft, p) > 0; di++) {
        var codes = p.role === 'lead' ? ['MID'] : ['MID', 'OPEN', 'CLOSE', 'AM', 'PM'];
        for (var k = 0; k < codes.length; k++) {
          if (canTake(draft, p, di, codes[k]) && check(draft).total + hours(codes[k]) <= BUDGET) { draft[p.id][DAYS[di]] = codes[k]; break; }
        }
      }
    });
    return draft;
  }

  /* ---------- breaks: 7+ h two 30-min, 6 h one 30-min, 4-5 h one 15-min ---------- */
  function defaultBreaks(code) {
    var h = hours(code), s = SHIFTS[code].s;
    if (h >= 7) return [[s + 150, 30], [s + 330, 30]];
    if (h >= 6) return [[s + 180, 30]];
    if (h >= 4) return [[s + 120, 15]];
    return [];
  }
  // two people in the same role can't be on break together, and need 15 minutes between
  // their breaks for the handover (shift leads: someone runs the floor; baristas: the bar stays staffed)
  function breakClashes(draft, day, breaks) {
    var out = [];
    ['lead', 'barista'].forEach(function (role) {
      var ppl = TEAM.filter(function (p) { return p.role === role && draft[p.id][day]; });
      for (var i = 0; i < ppl.length; i++) for (var j = i + 1; j < ppl.length; j++) {
        (breaks[ppl[i].id] || []).forEach(function (a, ai) {
          (breaks[ppl[j].id] || []).forEach(function (b, bi) {
            var gap = Math.max(a[0], b[0]) - Math.min(a[0] + a[1], b[0] + b[1]);
            var who = ppl[i].name + ' and ' + ppl[j].name, at = clock(Math.max(a[0], b[0]));
            if (gap < 0) out.push({ ids: [[ppl[i].id, ai], [ppl[j].id, bi]], kind: 'overlap', msg: who + ' are both on break at ' + at + (role === 'lead' ? '; one shift lead has to be on the floor.' : '; the bar is a barista short.') });
            else if (gap < 15) out.push({ ids: [[ppl[i].id, ai], [ppl[j].id, bi]], kind: 'handoff', msg: 'Only ' + gap + ' min between ' + ppl[i].name + '’s and ' + ppl[j].name + '’s breaks; leave 15 for the handover.' });
          });
        });
      }
    });
    return out;
  }
  // where a break may sit: not in the first 90 minutes or the last hour of the shift
  function breakWindow(code, len) { var s = SHIFTS[code]; return [s.s + 90, s.e - 60 - len]; }
  // move breaks in 15-minute steps until nothing clashes (deterministic, same answer every time)
  function spreadBreaks(draft, day, breaks) {
    var b = JSON.parse(JSON.stringify(breaks));
    for (var round = 0; round < 60; round++) {
      var c = breakClashes(draft, day, b); if (!c.length) return { breaks: b, ok: true };
      var id = c[0].ids[1][0], k = c[0].ids[1][1], code = draft[id][day], w = breakWindow(code, b[id][k][1]);
      var moved = false;
      for (var step = 1; step <= 16 && !moved; step++) {
        [step, -step].forEach(function (dir) {
          if (moved) return;
          var t = b[id][k][0] + dir * 15;
          if (t < w[0] || t > w[1]) return;
          var other = b[id].filter(function (x, i) { return i !== k; });
          if (other.some(function (o) { return Math.abs(o[0] - t) < 120; })) return;   // keep a person's two breaks apart
          var trial = JSON.parse(JSON.stringify(b)); trial[id][k][0] = t;
          if (breakClashes(draft, day, trial).length < c.length) { b = trial; moved = true; }
        });
      }
      if (!moved) return { breaks: b, ok: false };
    }
    return { breaks: b, ok: !breakClashes(draft, day, b).length };
  }
  function clock(m) { var h = Math.floor(m / 60), mm = m % 60; return h + ':' + (mm < 10 ? '0' : '') + mm; }

  root.ShiftflowEngine = { DAYS: DAYS, SHIFTS: SHIFTS, ORDER: ORDER, TEAM: TEAM, TIME_OFF: TIME_OFF, APART: APART, BUDGET: BUDGET, COVER: COVER,
    hours: hours, weekHours: weekHours, check: check, build: build, empty: empty, clone: clone, defaultBreaks: defaultBreaks, breakClashes: breakClashes, breakWindow: breakWindow, spreadBreaks: spreadBreaks, clock: clock, off: off, fits: fits };
})(typeof window !== 'undefined' ? window : globalThis);
