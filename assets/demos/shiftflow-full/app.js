// ShiftFlow PRO - State & Logic Controller

document.addEventListener('DOMContentLoaded', () => {
  // --- SAFE STORAGE HELPERS ---
  function safeParse(json, fallback) {
    try {
      const v = JSON.parse(json);
      return (v === null || v === undefined) ? fallback : v;
    } catch (e) {
      console.warn('Corrupt localStorage entry ignored:', e);
      return fallback;
    }
  }

  // Escape user-entered content before inserting into innerHTML
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const STATE_STORAGE_KEY = 'shiftflow_demo_state_v1';

  // --- APPLICATION STATE ---
  const state = {
    employees: [],
    timeoffs: [],
    collisions: [],
    // Daily Peak Hours configuration
    peakHours: {
      'Monday': new Set(['07:00 AM', '08:00 AM', '12:00 PM', '01:00 PM']),
      'Tuesday': new Set(['07:00 AM', '08:00 AM', '12:00 PM', '01:00 PM']),
      'Wednesday': new Set(['07:00 AM', '08:00 AM', '12:00 PM', '01:00 PM']),
      'Thursday': new Set(['07:00 AM', '08:00 AM', '12:00 PM', '01:00 PM']),
      'Friday': new Set(['07:00 AM', '08:00 AM', '12:00 PM', '01:00 PM', '03:00 PM']),
      'Saturday': new Set(['09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '01:00 PM']),
      'Sunday': new Set(['10:00 AM', '11:00 AM', '12:00 PM'])
    },
    activePeakDay: 'Sunday',
    // Café opening hours in minutes from midnight (editable in Rules tab)
    storeHours: {
      weekdayOpen: 7 * 60,   // 7:00 AM
      weekdayClose: 19 * 60, // 7:00 PM
      sundayOpen: 8 * 60,    // 8:00 AM
      sundayClose: 17 * 60   // 5:00 PM
    },
    targetHours: 300,
    trendNotes: '',
    screenshots: [],
    draft: {}, // Formatted as { employeeId: { dayKey: shiftCode } }
    customBreaks: {}, // Formatted as { dayKey: { employeeId: [break1String, break2String] } }
    chatRules: [],
    roles: safeParse(localStorage.getItem('shiftflow_demo_roles'), ["Shift Lead", "Barista", "Kitchen"]),
    holidays: safeParse(localStorage.getItem('shiftflow_demo_holidays'), [])
  };

  // --- FULL STATE PERSISTENCE ---
  function saveState() {
    try {
      const serializable = {
        version: 1,
        employees: state.employees,
        timeoffs: state.timeoffs,
        collisions: state.collisions,
        draft: state.draft,
        customBreaks: state.customBreaks,
        targetHours: state.targetHours,
        trendNotes: state.trendNotes,
        activePeakDay: state.activePeakDay,
        storeHours: state.storeHours,
        // Sets are not JSON-serializable; store as arrays (screenshots excluded: too large)
        peakHours: Object.fromEntries(
          Object.entries(state.peakHours).map(([day, set]) => [day, Array.from(set)])
        )
      };
      localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(serializable));
    } catch (e) {
      console.error('Failed to save state:', e);
    }
  }

  function loadState() {
    const saved = safeParse(localStorage.getItem(STATE_STORAGE_KEY), null);
    if (!saved || !Array.isArray(saved.employees)) return false;
    state.employees = saved.employees;
    state.timeoffs = Array.isArray(saved.timeoffs) ? saved.timeoffs : [];
    state.collisions = Array.isArray(saved.collisions) ? saved.collisions : [];
    state.draft = saved.draft || {};
    state.customBreaks = saved.customBreaks || {};
    state.targetHours = typeof saved.targetHours === 'number' ? saved.targetHours : 300;
    state.trendNotes = saved.trendNotes || '';
    state.activePeakDay = saved.activePeakDay || 'Sunday';
    if (saved.storeHours && typeof saved.storeHours.weekdayOpen === 'number') {
      state.storeHours = saved.storeHours;
    }
    if (saved.peakHours) {
      Object.keys(state.peakHours).forEach(day => {
        if (Array.isArray(saved.peakHours[day])) {
          state.peakHours[day] = new Set(saved.peakHours[day]);
        }
      });
    }
    return true;
  }

  let customAvailState = null;
  let currentAvailabilityWeek = 1;

  // Available Shift Types and Codes.
  // SINGLE SOURCE OF TRUTH for shift times: shifts are ANCHORED to the
  // configured café hours (Rules tab) instead of fixed clock times.
  //   anchor 'open'  -> shift STARTS at store open + offset (may be negative
  //                     for pre-open prep, e.g. Kitchen Prep)
  //   anchor 'close' -> shift ENDS exactly at store close + offset (offset 0
  //                     means no one is scheduled past closing time)
  //   onSite         -> minutes on site; hours = PAID hours (O/C include an
  //                     unpaid 30-min lunch, so 510 on-site = 8 paid)
  // Changing café hours automatically moves every derived shift time.
  const SHIFT_TYPES = {
    'PR':   { name: 'Kitchen Prep',       hours: 8, class: 'shift-m',    anchor: 'open',  offset: { weekday: -60, sunday: -30 }, onSite: 480 },
    'OL':   { name: 'Opening Lead',       hours: 8, class: 'shift-o',    anchor: 'open',  offset: { weekday: -30, sunday: -30 }, onSite: 510 },
    'CLD':  { name: 'Closing Lead',       hours: 8, class: 'shift-c',    anchor: 'close', offset: { weekday: 0,   sunday: 0 },   onSite: 510 },
    'BAR':  { name: 'Barista Day',        hours: 8, class: 'shift-p',    anchor: 'open',  offset: { weekday: 60,  sunday: 30 },  onSite: 510 },
    'MID':  { name: 'Mid-day Shift',      hours: 6, class: 'shift-mid',  anchor: 'open',  offset: { weekday: 240, sunday: 120 }, onSite: 360 },
    'E':    { name: 'Evening Shift',      hours: 7, class: 'shift-e',    anchor: 'close', offset: { weekday: 0,   sunday: 0 },   onSite: 420 },
    'BS':   { name: 'Barista Lunch Cover',hours: 4, class: 'shift-cs',   anchor: 'open',  offset: { weekday: 300, sunday: 180 }, onSite: 240 },
    'CB':   { name: 'Closing Barista',    hours: 5, class: 'shift-cl',   anchor: 'close', offset: { weekday: 0,   sunday: 0 },   onSite: 300 },
    'STAT': { name: 'Holiday Taken',      hours: 0, class: 'shift-stat', anchor: null },
    'OFF':  { name: 'Rest Day',           hours: 0, class: 'shift-off',  anchor: null }
  };

  // Contracts (fictional café): weekly hours each employment type must get, and may not exceed
  const CONTRACTS = {
    'Full-time': { min: 32, max: 32, label: 'FT',  desc: 'Full-time' },
    'Part-time': { min: 24, max: 32, label: 'PT',  desc: 'Part-time' },
    'Casual':    { min: 0,  max: 24, label: 'CAS', desc: 'Casual' }
  };
  function contractOf(empOrType) {
    const t = typeof empOrType === 'string' ? empOrType : (empOrType && empOrType.employmentType);
    return CONTRACTS[t] || CONTRACTS['Casual'];
  }
  function isGuaranteedType(t) { return contractOf(t).min > 0; }

  // Derived display string, e.g. "08:00 AM - 04:30 PM (Sun: 09:30 AM - 06:00 PM)"
  function getShiftRangeDescription(code) {
    const st = SHIFT_TYPES[code];
    if (!st || !st.anchor) return 'N/A';
    return `${getPresetTimeRange(code, false)} (Sun: ${getPresetTimeRange(code, true)})`;
  }

  // One-week roster
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // --- WEEKLY AVAILABILITY HELPERS ---
  function createDefaultAvailability(preset = 'All Day') {
    const singleWeek = {
      'Monday': preset,
      'Tuesday': preset,
      'Wednesday': preset,
      'Thursday': preset,
      'Friday': preset,
      'Saturday': preset,
      'Sunday': preset
    };
    return {
      week1: { ...singleWeek }
    };
  }

  function getWeekdayNameFromKey(dayKey) {
    const prefix = dayKey.split(' ')[0]; // 'Mon', 'Tue', etc.
    if (prefix === 'Mon') return 'Monday';
    if (prefix === 'Tue') return 'Tuesday';
    if (prefix === 'Wed') return 'Wednesday';
    if (prefix === 'Thu') return 'Thursday';
    if (prefix === 'Fri') return 'Friday';
    if (prefix === 'Sat') return 'Saturday';
    if (prefix === 'Sun') return 'Sunday';
    return prefix;
  }

  function getScheduleBaseDate() {
    const base = new Date();
    const currentDay = base.getDay(); // 0 is Sunday, 1 is Monday, ...
    const distanceToSunday = -currentDay;
    base.setDate(base.getDate() + distanceToSunday);
    base.setHours(0, 0, 0, 0);
    return base;
  }

  // Format a date as YYYY-MM-DD in LOCAL time (toISOString() uses UTC and
  // shifts the date by a day in timezones east of UTC)
  function formatLocalDate(d) {
    const pad = n => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function getDateStringForDayKey(dayKey) {
    const dayIndex = DAYS.indexOf(dayKey);
    if (dayIndex === -1) return '';
    const d = new Date(getScheduleBaseDate());
    d.setDate(d.getDate() + dayIndex);
    return formatLocalDate(d);
  }

  function getAvailabilityMinutes(availType) {
    if (availType === 'All Day') {
      return { start: 0, end: 1440 };
    }
    if (availType === 'Not Available') {
      return { start: 0, end: 0 };
    }
    if (availType === 'After 1 PM') {
      return { start: 13 * 60, end: 22 * 60 };
    }
    if (availType === 'After 5 PM') {
      return { start: 17 * 60, end: 22 * 60 };
    }
    if (availType === 'Before 4 PM') {
      return { start: 7.5 * 60, end: 16 * 60 };
    }
    
    // Custom range
    try {
      const parsed = parseTimeRangeToMinutes(availType);
      if (parsed) return parsed;
    } catch (e) {
      console.error("Failed to parse availability range:", availType, e);
    }
    return null;
  }

  // Week-aware availability lookup: single source of truth for both
  // scheduling and compliance checking (handles legacy shapes)
  function getAvailForDay(emp, dayKey) {
    const isWeek1 = DAYS.indexOf(dayKey) < 7;
    const weekday = getWeekdayNameFromKey(dayKey);
    if (!emp.weeklyAvailability) return 'All Day';
    if (emp.weeklyAvailability.week1) {
      const availWeek = emp.weeklyAvailability.week1;
      return availWeek[weekday] || 'All Day';
    }
    return emp.weeklyAvailability[weekday] || 'All Day';
  }

  function isEmployeeAvailableForShift(emp, dayKey, shiftCode) {
    if (shiftCode === 'OFF') return true;

    // Check date-based timeoff override
    const targetDate = getDateStringForDayKey(dayKey);
    const isOff = state.timeoffs.some(to => to.employeeId === emp.id && to.date === targetDate);
    if (isOff) return false;

    const availType = getAvailForDay(emp, dayKey);

    if (availType === 'Not Available') return false;
    if (availType === 'All Day') return true;

    // Find shift range (from the single source of truth, or a custom range string)
    const isSunday = dayKey.includes('Sun');
    const shiftRangeStr = SHIFT_TYPES[shiftCode] ? getPresetTimeRange(shiftCode, isSunday) : shiftCode;

    const shiftParsed = parseTimeRangeToMinutes(shiftRangeStr);
    const availParsed = getAvailabilityMinutes(availType);

    if (!shiftParsed || !availParsed) return false;
    return (shiftParsed.start >= availParsed.start && shiftParsed.end <= availParsed.end);
  }

  function getRoleFromShift(shiftCode) {
    if (!shiftCode || shiftCode === 'OFF') return '';
    if (shiftCode === 'OL' || shiftCode === 'CLD') return 'Shift Lead';
    if (shiftCode === 'PR') return 'Kitchen';
    if (shiftCode === 'BAR' || shiftCode === 'BS' || shiftCode === 'CB' || shiftCode === 'MID' || shiftCode === 'E') return 'Barista';
    return '';
  }

  // Calculate total hours dynamically for standard presets and custom time strings
  function calculateHoursFromRange(rangeStr) {
    if (!rangeStr || rangeStr === 'OFF') return 0;
    const st = SHIFT_TYPES[rangeStr];
    if (st) return st.hours;
    
    // Parse as custom time range "HH:MM AM/PM - HH:MM AM/PM"
    try {
      const parsed = parseTimeRangeToMinutes(rangeStr);
      if (parsed) {
        let diff = parsed.end - parsed.start;
        if (diff < 0) diff += 1440; // wrap around midnight
        return Math.round((diff / 60) * 10) / 10;
      }
    } catch (e) {
      console.error("Failed to parse custom shift hours:", rangeStr, e);
    }
    return 0;
  }

  // Format custom shift label to short format e.g. "9:00a - 5:00p"
  function formatCustomShiftLabel(rangeStr) {
    if (rangeStr === 'OFF') return 'OFF';
    const parsed = parseTimeRangeToMinutes(rangeStr);
    if (!parsed) return rangeStr;
    
    function shortTime(m) {
      m = m % 1440;
      let hr = Math.floor(m / 60);
      const min = m % 60;
      const ampm = hr >= 12 ? 'p' : 'a';
      hr = hr % 12;
      if (hr === 0) hr = 12;
      const minStr = min < 10 ? '0' + min : min;
      return `${hr}:${minStr}${ampm}`;
    }
    return `${shortTime(parsed.start)} - ${shortTime(parsed.end)}`;
  }

  // Calculate total hours assigned to an employee in the current draft
  function calculateAssignedHoursForEmployee(empId) {
    let total = 0;
    if (state.draft[empId]) {
      Object.values(state.draft[empId]).forEach(shiftCode => {
        total += calculateHoursFromRange(shiftCode);
      });
    }
    return total;
  }

  // Get short formatted shift times for table cell rendering.
  // Derived from SHIFT_TYPES.times so labels can never drift from actual times.
  function getShiftTimeLabel(shiftCode, isSunday) {
    if (shiftCode === 'OFF') return 'OFF';
    if (shiftCode === 'STAT') return 'STAT';
    const range = SHIFT_TYPES[shiftCode] ? getPresetTimeRange(shiftCode, isSunday) : shiftCode;
    return formatCustomShiftLabel(range);
  }

  // --- PRELOAD DEMO DATA ---
  function preloadDemoData() {
    const baseDate = getScheduleBaseDate();
    function getOffsetDateString(dayIndex) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + dayIndex);
      return formatLocalDate(d);
    }
    function week(o) {
      const all = { Monday: 'All Day', Tuesday: 'All Day', Wednesday: 'All Day', Thursday: 'All Day', Friday: 'All Day', Saturday: 'All Day', Sunday: 'All Day' };
      const w = Object.assign(all, o || {});
      return { week1: w };
    }
    // A fictional café team. None of these people exist.
    state.employees = [
      { id: '1001', name: 'Ava Brooks',  employmentType: 'Full-time', reliability: 5, roles: ['Shift Lead', 'Barista'], weeklyAvailability: week({ Saturday: 'Not Available', Sunday: 'Not Available' }), preferences: 'Prefers opening shifts' },
      { id: '1002', name: 'Noah Kim',    employmentType: 'Full-time', reliability: 5, roles: ['Shift Lead', 'Barista'], weeklyAvailability: week({ Monday: 'Not Available', Tuesday: 'Not Available' }), preferences: '' },
      { id: '1003', name: 'Maya Singh',  employmentType: 'Full-time', reliability: 4, roles: ['Shift Lead', 'Barista'], weeklyAvailability: week({ Wednesday: 'Not Available' }), preferences: 'Prefers closing shifts' },
      { id: '1004', name: 'Leo Martin',  employmentType: 'Full-time', reliability: 4, roles: ['Shift Lead', 'Barista'], weeklyAvailability: week(), preferences: '' },
      { id: '1005', name: 'Zoe Chen',    employmentType: 'Part-time', reliability: 5, roles: ['Barista'],               weeklyAvailability: week({ Saturday: 'Not Available' }), preferences: 'Mornings if possible' },
      { id: '1006', name: 'Omar Haddad', employmentType: 'Part-time', reliability: 4, roles: ['Kitchen'],               weeklyAvailability: week({ Sunday: 'Not Available' }), preferences: '' },
      { id: '1007', name: 'Nina Patel',  employmentType: 'Part-time', reliability: 4, roles: ['Barista', 'Kitchen'],    weeklyAvailability: week(), preferences: '' },
      { id: '1008', name: 'Jack Moreau', employmentType: 'Part-time', reliability: 3, roles: ['Barista'],               weeklyAvailability: week({ Monday: 'Not Available' }), preferences: '' },
      { id: '1009', name: 'Sam Ortiz',   employmentType: 'Casual',    reliability: 4, roles: ['Barista'],               weeklyAvailability: week({ Monday: 'After 1 PM', Tuesday: 'After 1 PM', Wednesday: 'After 1 PM', Thursday: 'After 1 PM', Friday: 'After 1 PM' }), preferences: 'Student: afternoons on weekdays' },
      { id: '1010', name: 'Ivy Nguyen',  employmentType: 'Casual',    reliability: 3, roles: ['Barista'],               weeklyAvailability: week({ Monday: 'Not Available', Tuesday: 'Not Available', Wednesday: 'Not Available', Thursday: 'Not Available' }), preferences: 'Weekends' },
      { id: '1011', name: 'Ella Fraser', employmentType: 'Casual',    reliability: 3, roles: ['Kitchen'],               weeklyAvailability: week({ Monday: 'Before 4 PM', Tuesday: 'Before 4 PM', Wednesday: 'Before 4 PM', Thursday: 'Before 4 PM', Friday: 'Before 4 PM' }), preferences: '' },
      { id: '1012', name: 'Ben Wright',  employmentType: 'Casual',    reliability: 3, roles: ['Barista'],               weeklyAvailability: week({ Saturday: 'Not Available' }), preferences: 'Up to two shifts a week' }
    ];

    state.timeoffs = [
      { id: 't1', employeeId: '1004', date: getOffsetDateString(3), shift: 'All Day', reason: 'Requested off' },
      { id: 't2', employeeId: '1007', date: getOffsetDateString(6), shift: 'All Day', reason: 'Family event' }
    ];

    state.collisions = [
      { id: 'c1', emp1Id: '1009', emp2Id: '1012', reason: 'Share one car; keep on different days' }
    ];

    state.draft = {};
    state.employees.forEach(emp => {
      state.draft[emp.id] = {};
      DAYS.forEach(day => { state.draft[emp.id][day] = 'OFF'; });
    });
    state.trendNotes = '';
    state.customBreaks = {};

    updateUI();
    generateMockTimetable();
    showToast('Demo café loaded. Every name and rule here is fictional.', 'success');
  }

  // --- TAB NAVIGATION ---
  const tabButtons = document.querySelectorAll('.nav-menu .nav-item');
  const tabContents = document.querySelectorAll('.tab-content');

  const panelHeaders = {
    'employees': { title: 'Employees & Employment Types', desc: 'Configure scheduling profiles and select employment types.' },
    'availability': { title: 'Availability & Time-Off Requests', desc: 'Manage time-off bookings and standard weekly availability.' },
    'rules': { title: 'Constraints & Peak Hours', desc: 'Input custom separation rules and highlight peak traffic times.' },
    'prompt-compiler': { title: 'AI Draft', desc: 'Let an AI model draft the week, then check it against every rule.' },
    'timetable': { title: 'Schedule Draft Board', desc: 'Review, modify, or export the generated weekly timetable.' },
    'breaks': { title: 'Daily Break Planner', desc: 'Select any day to review shift breaks and check for overlap conflicts.' }
  };

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.getAttribute('data-tab');
      
      tabButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      tabContents.forEach(content => content.classList.remove('active'));
      document.getElementById(`tab-${tabId}`).classList.add('active');
      
      const headerInfo = panelHeaders[tabId];
      if (headerInfo) {
        document.getElementById('panel-title').innerText = headerInfo.title;
        document.getElementById('panel-desc').innerText = headerInfo.desc;
      }

      if (tabId === 'prompt-compiler') {
        compileMasterPrompt();
      } else if (tabId === 'timetable') {
        renderTimetableGrid();
      } else if (tabId === 'breaks') {
        renderBreaksPlanner();
      } else if (tabId === 'rules') {
        renderTimelineGrid();
      } else if (tabId === 'availability') {
        renderAvailabilityGrid();
      }
    });
  });
  // --- THEME TOGGLE (LIGHT / DARK MODE) ---
  const themeCheckbox = document.getElementById('theme-checkbox');
  const currentTheme = localStorage.getItem('theme') || 'dark';

  if (currentTheme === 'light') {
    document.body.classList.add('light-mode');
    if (themeCheckbox) themeCheckbox.checked = true;
  } else {
    document.body.classList.remove('light-mode');
    if (themeCheckbox) themeCheckbox.checked = false;
  }

  if (themeCheckbox) {
    themeCheckbox.addEventListener('change', () => {
      if (themeCheckbox.checked) {
        document.body.classList.add('light-mode');
        localStorage.setItem('theme', 'light');
      } else {
        document.body.classList.remove('light-mode');
        localStorage.setItem('theme', 'dark');
      }
    });
  }

  // --- UI UPDATERS ---
  const selectedTimeOffDays = new Set();

  function renderAddTimeOffDatePicker() {
    const grid = document.getElementById('to-date-grid');
    if (!grid) return;
    grid.innerHTML = '';

    // Prepend 7 weekday column headers (Sun-first to match DAYS ordering)
    const headers = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    headers.forEach(h => {
      const headerCell = document.createElement('div');
      headerCell.className = 'selector-hdr-cell';
      headerCell.innerText = h;
      grid.appendChild(headerCell);
    });

    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    DAYS.forEach((dayKey, idx) => {
      const dateStr = getDateStringForDayKey(dayKey);
      const dateParts = dateStr.split('-');
      const monthIdx = parseInt(dateParts[1]) - 1;
      const dayNum = parseInt(dateParts[2]);

      const cell = document.createElement('div');
      cell.className = 'date-cell-btn';
      if (selectedTimeOffDays.has(dayKey)) {
        cell.classList.add('selected');
      }

      // Format date like Google Calendar: 25 May, 26, 27..., 1 Jun, 2
      let labelText = dayNum.toString();
      if (idx === 0 || dayNum === 1) {
        labelText = `${dayNum} ${monthsShort[monthIdx]}`;
      }

      cell.innerHTML = `
        <span class="num-label">${labelText}</span>
      `;

      cell.addEventListener('click', () => {
        if (selectedTimeOffDays.has(dayKey)) {
          selectedTimeOffDays.delete(dayKey);
          cell.classList.remove('selected');
        } else {
          selectedTimeOffDays.add(dayKey);
          cell.classList.add('selected');
        }
      });

      grid.appendChild(cell);
    });
  }

  function updateUI() {
    renderAvailabilityGrid();
    renderHolidaySelector();
    renderRolesChecklists();
    renderConfiguredRoles();
    updateEmployeeList();
    updateEmployeeDropdowns();
    updateTimeOffList();
    updateCollisionsList();
    updateBadgeCounts();
    renderAddTimeOffDatePicker();
    
    // Refresh Assistant status and data
    hideRecommendations = false;
    resetChatSession();
    generateScheduleRecommendations();
    updateChatEmployeeSelect();
    updateChatStatusIndicator();

    if (window.populateCoverageFinderSelects) {
      window.populateCoverageFinderSelects();
    }

    saveState();
  }

  function updateBadgeCounts() {
    const count = state.employees.length;
    document.getElementById('employee-count').innerText = count;
    document.getElementById('employee-count-badge').innerText = count ? 'Demo team loaded' : 'No team yet';
  }

  function renderRolesChecklists() {
    const addChecklist = document.getElementById('emp-roles-checklist');
    const editChecklist = document.getElementById('edit-emp-roles-checklist');
    
    if (addChecklist) {
      addChecklist.innerHTML = '';
      if (state.roles.length === 0) {
        addChecklist.innerHTML = '<span class="text-dark" style="font-size:0.8rem; padding: 4px;">No roles configured.</span>';
      } else {
        state.roles.forEach(role => {
          const label = document.createElement('label');
          label.className = 'checkbox-container';
          label.innerHTML = `
            <input type="checkbox" id="add-role-${role.replace(/\s+/g, '-')}" value="${esc(role)}">
            <span class="checkmark"></span>
            ${esc(role)}
          `;
          addChecklist.appendChild(label);
        });
      }
    }
    
    if (editChecklist) {
      editChecklist.innerHTML = '';
      if (state.roles.length === 0) {
        editChecklist.innerHTML = '<span class="text-dark" style="font-size:0.8rem; padding: 4px;">No roles configured.</span>';
      } else {
        state.roles.forEach(role => {
          const label = document.createElement('label');
          label.className = 'checkbox-container';
          label.innerHTML = `
            <input type="checkbox" id="edit-role-${role.replace(/\s+/g, '-')}" value="${esc(role)}">
            <span class="checkmark"></span>
            ${esc(role)}
          `;
          editChecklist.appendChild(label);
        });
      }
    }
  }

  function renderConfiguredRoles() {
    const listBody = document.getElementById('roles-list-body');
    if (!listBody) return;
    
    listBody.innerHTML = '';
    if (state.roles.length === 0) {
      listBody.innerHTML = `
        <tr class="empty-state-row">
          <td colspan="3" class="empty-state">
            <p>No custom roles configured yet.</p>
          </td>
        </tr>`;
      return;
    }
    
    state.roles.forEach((role, idx) => {
      const row = document.createElement('tr');
      const badgeClass = getRoleBadgeClass(role);
      
      row.innerHTML = `
        <td><strong>${esc(role)}</strong></td>
        <td><span class="role-badge ${badgeClass}">${esc(role)}</span></td>
        <td style="text-align: right;">
          <button class="btn btn-secondary btn-xs btn-delete-role" data-index="${idx}" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">
            Remove
          </button>
        </td>
      `;
      
      row.querySelector('.btn-delete-role').addEventListener('click', () => {
        removeConfiguredRole(idx);
      });
      
      listBody.appendChild(row);
    });
  }

  function removeConfiguredRole(index) {
    const roleName = state.roles[index];
    const isAssigned = state.employees.some(emp => emp.roles && emp.roles.includes(roleName));
    
    if (isAssigned) {
      showToast(`Cannot delete role "${roleName}" because it is currently assigned to one or more employees.`, 'error');
      return;
    }
    
    if (confirm(`Are you sure you want to remove the role "${roleName}"?`)) {
      state.roles.splice(index, 1);
      localStorage.setItem('shiftflow_demo_roles', JSON.stringify(state.roles));
      updateUI();
      showToast(`Role "${roleName}" removed successfully.`, 'success');
    }
  }


  function renderAvailabilityGrid() {
    const gridBody = document.getElementById('availability-grid-body');
    if (!gridBody) return;
    
    gridBody.innerHTML = '';
    
    if (state.employees.length === 0) {
      gridBody.innerHTML = `
        <tr class="empty-state-row">
          <td colspan="8" class="empty-state">
            <p>No employees added yet. Use the roster panel to add employees first.</p>
          </td>
        </tr>`;
      return;
    }
    
    const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const presets = ['All Day', 'Not Available', 'After 1 PM', 'After 5 PM', 'Before 4 PM', 'Custom...'];
    
    state.employees.forEach(emp => {
      const row = document.createElement('tr');
      
      let nameCell = `<td><strong>${esc(emp.name)}</strong><br><small style="color:var(--text-dark);">${esc(emp.employmentType)}</small></td>`;
      let daysHtml = '';
      
      daysOfWeek.forEach(day => {
        let avail = 'All Day';
        if (emp.weeklyAvailability) {
          if (emp.weeklyAvailability.week1) {
            const availWeek = emp.weeklyAvailability.week1;
            avail = availWeek[day] || 'All Day';
          } else {
            avail = emp.weeklyAvailability[day] || 'All Day';
          }
        }
        
        let dataAvail = 'all-day';
        if (avail === 'Not Available') dataAvail = 'off';
        else if (avail === 'After 1 PM' || avail === 'After 5 PM' || avail === 'Before 4 PM') dataAvail = 'partial';
        else if (avail !== 'All Day') dataAvail = 'custom';
        
        let selectHtml = `<select class="weekly-avail-select" data-emp="${emp.id}" data-day="${day}" aria-label="${esc(emp.name)}, ${day}">`;
        
        const isCustomVal = !presets.includes(avail);
        if (isCustomVal) {
          selectHtml += `<option value="${esc(avail)}" selected>${esc(avail)}</option>`;
        }
        
        presets.forEach(p => {
          const isSelected = p === avail;
          selectHtml += `<option value="${p}" ${isSelected ? 'selected' : ''}>${p === 'Not Available' ? 'Off' : p}</option>`;
        });
        
        selectHtml += `</select>`;
        
        daysHtml += `<td data-avail="${dataAvail}">${selectHtml}</td>`;
      });
      
      row.innerHTML = nameCell + daysHtml;
      
      row.querySelectorAll('.weekly-avail-select').forEach(select => {
        select.addEventListener('change', (e) => {
          const empId = e.target.getAttribute('data-emp');
          const day = e.target.getAttribute('data-day');
          const value = e.target.value;
          
          handleAvailabilityChange(empId, day, value, e.target);
        });
      });
      
      gridBody.appendChild(row);
    });
  }

  function handleAvailabilityChange(empId, day, value, selectEl) {
    const emp = state.employees.find(e => e.id === empId);
    if (!emp) return;
    
    // Ensure the availability structure is initialized
    if (!emp.weeklyAvailability.week1) {
      const legacyAvail = { ...emp.weeklyAvailability };
      emp.weeklyAvailability = {
        week1: legacyAvail
      };
    }
    
    const targetWeek = emp.weeklyAvailability.week1;
    const previousValue = targetWeek[day] || 'All Day';
    
    if (value === 'Custom...') {
      customAvailState = { empId, day, selectEl, previousValue };
      const customAvailDialog = document.getElementById('custom-avail-dialog');
      const customAvailSubtitle = document.getElementById('custom-avail-subtitle');
      const customAvailInput = document.getElementById('custom-avail-input');
      
      if (customAvailSubtitle) {
        customAvailSubtitle.innerText = `Set custom availability for ${emp.name} on ${day}`;
      }
      if (customAvailInput) {
        customAvailInput.value = previousValue.includes('-') ? previousValue : '09:00 AM - 05:30 PM';
      }
      if (customAvailDialog) {
        customAvailDialog.showModal();
      }
    } else {
      targetWeek[day] = value;
      saveState();
      renderAvailabilityGrid();
    }
  }


  // Helper to resolve role color styles
  function getRoleBadgeClass(roleName) {
    const norm = roleName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm.includes('lead')) return 'role-lead';
    if (norm.includes('barista')) return 'role-barista';
    if (norm.includes('kitchen')) return 'role-kitchen';
    return 'role-custom';
  }

  // Helper to resolve role abbreviation initials
  function getRoleAbbreviation(roleName) {
    const norm = roleName.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    if (norm === 'shift lead') return 'SL';
    if (norm === 'barista') return 'B';
    if (norm === 'kitchen') return 'K';

    // Custom roles fallback abbreviation
    const words = norm.split(/\s+/);
    if (words.length > 1) {
      return words.map(w => w[0].toUpperCase()).join('').slice(0, 3);
    }
    return roleName.slice(0, 2).toUpperCase();
  }


  // Render Roster list
  function updateEmployeeList() {
    const listBody = document.getElementById('roster-list-body');
    listBody.innerHTML = '';

    if (state.employees.length === 0) {
      listBody.innerHTML = `
        <tr class="empty-state-row">
          <td colspan="6" class="empty-state">
            <p>No employees added yet. Use the form on the left or upload an availability sheet to get started.</p>
          </td>
        </tr>`;
      return;
    }

    state.employees.forEach(emp => {
      const row = document.createElement('tr');
      
      const ct = contractOf(emp);
      const typeClass = emp.employmentType === 'Full-time' ? 'full-time' : emp.employmentType === 'Part-time' ? 'part-time' : 'casual';
      const typeTagHtml = `<span class="role-tag ${typeClass}">${esc(emp.employmentType)}</span>`;

      const rolesBadgeHtml = (emp.roles && emp.roles.length > 0)
        ? emp.roles.map(r => `<span class="role-badge ${getRoleBadgeClass(r)}">${esc(r)}</span>`).join('')
        : '<span class="text-dark" style="font-size:0.8rem;">None</span>';

      const stars = '★'.repeat(emp.reliability) + '☆'.repeat(5 - emp.reliability);
      const hoursAssigned = calculateAssignedHoursForEmployee(emp.id);

      row.innerHTML = `
        <td><strong>${esc(emp.name)}</strong></td>
        <td>${typeTagHtml}</td>
        <td><div style="display:flex; flex-wrap:wrap; gap:2px;">${rolesBadgeHtml}</div></td>
        <td><span style="color:var(--accent-amber); font-weight:700;">${stars}</span></td>
        <td><span class="badge ${hoursAssigned > 0 ? 'shift-o' : 'shift-off'}">${hoursAssigned} hrs</span></td>
        <td>
          <div style="display: flex; gap: 0.5rem;">
            <button class="btn btn-accent btn-xs btn-edit-emp" data-id="${emp.id}" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">
              Edit
            </button>
            <button class="btn btn-secondary btn-xs btn-delete-emp" data-id="${emp.id}" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">
              Remove
            </button>
          </div>
        </td>
      `;

      row.querySelector('.btn-edit-emp').addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-id');
        openEditEmployeeDialog(id);
      });

      row.querySelector('.btn-delete-emp').addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-id');
        removeEmployee(id);
      });

      listBody.appendChild(row);
    });
  }

  // Dialog for editing employee profiles
  function openEditEmployeeDialog(empId) {
    const dialog = document.getElementById('edit-employee-dialog');
    const idInput = document.getElementById('edit-emp-id');
    const nameInput = document.getElementById('edit-emp-name');
    const typeSelect = document.getElementById('edit-emp-employment-type');
    const reliabilityInput = document.getElementById('edit-emp-reliability');
    const starsLabel = document.getElementById('edit-rating-stars-label');
    const preferencesInput = document.getElementById('edit-emp-preferences');
    const saveBtn = document.getElementById('edit-employee-save-btn');
    
    const emp = state.employees.find(e => e.id === empId);
    if (!emp) return;
    
    idInput.value = emp.id;
    nameInput.value = emp.name;
    typeSelect.value = emp.employmentType;
    reliabilityInput.value = emp.reliability;
    preferencesInput.value = emp.preferences || '';
    
    // Render and check roles checkboxes
    renderRolesChecklists();
    const editCheckboxes = document.querySelectorAll('#edit-emp-roles-checklist input[type="checkbox"]');
    editCheckboxes.forEach(cb => {
      cb.checked = emp.roles && emp.roles.includes(cb.value);
    });
    
    const stars = document.querySelectorAll('#edit-reliability-star-container .star-btn');
    const labels = {
      1: '(Unreliable / Backup Only)',
      2: '(Inconsistent)',
      3: '(Standard)',
      4: '(Very Reliable)',
      5: '(Highly Reliable)'
    };
    
    function updateStarsDisplay(val) {
      stars.forEach(s => {
        const starVal = parseInt(s.getAttribute('data-value'));
        if (starVal <= val) {
          s.classList.add('active');
        } else {
          s.classList.remove('active');
        }
      });
      starsLabel.innerText = labels[val] || '(Standard)';
    }
    
    updateStarsDisplay(emp.reliability);
    
    stars.forEach(star => {
      star.onclick = () => {
        const val = parseInt(star.getAttribute('data-value'));
        reliabilityInput.value = val;
        updateStarsDisplay(val);
      };
    });
    
    saveBtn.onclick = () => {
      const newName = nameInput.value.trim();
      const newType = typeSelect.value;
      const newReliability = parseInt(reliabilityInput.value);
      const newPreferences = preferencesInput.value.trim();
      
      if (!newName) {
        showToast('Please enter a valid employee name.', 'error');
        return;
      }
      
      // Gather checked roles
      const updatedRoles = [];
      document.querySelectorAll('#edit-emp-roles-checklist input[type="checkbox"]:checked').forEach(cb => {
        updatedRoles.push(cb.value);
      });
      
      // Update employee details
      emp.name = newName;
      emp.employmentType = newType;
      emp.reliability = newReliability;
      emp.preferences = newPreferences;
      emp.roles = updatedRoles;
      
      dialog.close();

      
      // Full UI Refresh (including Schedule Board and Breaks Planner)
      updateUI();
      renderTimetableGrid();
      renderBreaksPlanner();
      
      showToast(`Updated employee ${newName} successfully!`, 'success');
    };
    
    dialog.showModal();
  }

  // Keep dropdown selects synchronized
  function updateEmployeeDropdowns() {
    const selectors = ['to-emp-select', 'col-emp-1', 'col-emp-2'];
    selectors.forEach(selectId => {
      const dropdown = document.getElementById(selectId);
      if (!dropdown) return;
      const currentValue = dropdown.value;
      dropdown.innerHTML = '';
      
      const placeholderText = selectId.includes('col') ? '-- Select Employee --' : '-- Choose Employee --';
      dropdown.innerHTML = `<option value="">${placeholderText}</option>`;
      
      state.employees.forEach(emp => {
        dropdown.innerHTML += `<option value="${esc(emp.id)}">${esc(emp.name)}</option>`;
      });
      
      if (state.employees.some(e => e.id === currentValue)) {
        dropdown.value = currentValue;
      }
    });
  }

  // Render Time-Off list
  // Render Time-Off calendar grid
  function updateTimeOffList() {
    const calendarGrid = document.getElementById('timeoff-calendar-grid');
    if (!calendarGrid) return;
    calendarGrid.innerHTML = '';

    // Prepend 7 weekday column headers (Sun-first to match DAYS ordering)
    const headers = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    headers.forEach(h => {
      const headerCell = document.createElement('div');
      headerCell.className = 'calendar-hdr-cell';
      headerCell.innerText = h;
      calendarGrid.appendChild(headerCell);
    });

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    DAYS.forEach((dayKey, idx) => {
      const cell = document.createElement('div');
      cell.className = 'calendar-day-box';

      const dateStr = getDateStringForDayKey(dayKey); // "YYYY-MM-DD"
      const dateParts = dateStr.split('-');
      const monthIdx = parseInt(dateParts[1]) - 1;
      const dayNum = parseInt(dateParts[2]);

      const header = document.createElement('div');
      header.className = 'calendar-day-header';

      // Format date like Google Calendar: 25 May, 26, 27..., 1 Jun, 2
      let labelText = dayNum.toString();
      if (idx === 0 || dayNum === 1) {
        labelText = `${dayNum} ${months[monthIdx]}`;
      }

      header.innerHTML = `
        <span class="calendar-day-number">${labelText}</span>
      `;
      cell.appendChild(header);

      const requests = state.timeoffs.filter(to => to.date === dateStr);

      const pillsList = document.createElement('div');
      pillsList.className = 'calendar-pills-list';

      if (requests.length > 0) {
        requests.forEach(to => {
          const emp = state.employees.find(e => e.id === to.employeeId);
          const empName = emp ? emp.name : 'Unknown';

          const pill = document.createElement('div');
          
          let reasonClass = 'reason-other';
          const reasonLower = (to.reason || '').toLowerCase();
          if (reasonLower.includes('vacation') || reasonLower.includes('vac')) {
            reasonClass = 'reason-vacation';
          } else if (reasonLower.includes('requested') || reasonLower.includes('off') || reasonLower.includes('personal')) {
            reasonClass = 'reason-requested-off';
          }

          pill.className = `timeoff-pill ${reasonClass}`;
          
          let shiftText = to.shift === 'All Day' ? '' : ` (${esc(to.shift)})`;
          pill.innerHTML = `
            <span class="pill-name" title="${esc(empName)}${shiftText}${to.reason ? ' - ' + esc(to.reason) : ''}">
              <strong>${esc(empName)}</strong>${shiftText}
            </span>
            <button class="pill-cancel-btn" data-id="${esc(to.id)}" title="Cancel request">&times;</button>
          `;

          pill.querySelector('.pill-cancel-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            const id = e.target.getAttribute('data-id');
            removeTimeOff(id);
          });

          pillsList.appendChild(pill);
        });
      } else {
        const emptyLabel = document.createElement('div');
        emptyLabel.className = 'calendar-empty-cell-label';
        emptyLabel.innerText = 'No off requests';
        pillsList.appendChild(emptyLabel);
      }

      cell.appendChild(pillsList);
      calendarGrid.appendChild(cell);
    });
  }



  // Render Collisions List
  function updateCollisionsList() {
    const list = document.getElementById('collision-rules-list');
    list.innerHTML = '';

    if (state.collisions.length === 0) {
      list.innerHTML = '<li class="empty-list-item">No separation rules set yet.</li>';
      return;
    }

    state.collisions.forEach(col => {
      const emp1 = state.employees.find(e => e.id === col.emp1Id);
      const emp2 = state.employees.find(e => e.id === col.emp2Id);
      const name1 = emp1 ? emp1.name : 'Unknown';
      const name2 = emp2 ? emp2.name : 'Unknown';

      const li = document.createElement('li');
      li.innerHTML = `
        <div>
          <strong style="color:var(--color-primary-red); font-size:1.15rem; margin-right: 5px;">&otimes;</strong>
          <span>Keep <strong>${esc(name1)}</strong> and <strong>${esc(name2)}</strong> on separate shifts.</span>
          <br><small class="text-muted" style="margin-left: 18px;">${col.reason ? `Reason: ${esc(col.reason)}` : ''}</small>
        </div>
        <button class="btn btn-secondary btn-xs btn-delete-col" data-id="${col.id}">Delete</button>
      `;

      li.querySelector('.btn-delete-col').addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-id');
        removeCollision(id);
      });

      list.appendChild(li);
    });
  }

  // --- ACTIONS & HANDLERS ---
  const addEmpForm = document.getElementById('add-employee-form');
  if (addEmpForm) {
    addEmpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('emp-name').value.trim();
      const employmentType = document.getElementById('emp-employment-type').value;
      const reliability = parseInt(document.getElementById('emp-reliability').value);
      const preferences = document.getElementById('emp-preferences').value.trim();

      // Gather checked roles
      const checkedRoles = [];
      document.querySelectorAll('#emp-roles-checklist input[type="checkbox"]:checked').forEach(cb => {
        checkedRoles.push(cb.value);
      });

      const newEmp = {
        id: Date.now().toString(),
        name: name,
        employmentType: employmentType,
        reliability: reliability,
        weeklyAvailability: createDefaultAvailability('All Day'),
        preferences: preferences,
        roles: checkedRoles
      };

      state.employees.push(newEmp);
      addEmpForm.reset();
      
      // Uncheck roles checklist checkboxes
      document.querySelectorAll('#emp-roles-checklist input[type="checkbox"]').forEach(cb => cb.checked = false);
      
      // Reset stars to 5 stars
      const hiddenInput = document.getElementById('emp-reliability');
      if (hiddenInput) hiddenInput.value = 5;
      const stars = document.querySelectorAll('#reliability-star-container .star-btn');
      stars.forEach(s => s.classList.add('active'));
      const starsLabel = document.getElementById('rating-stars-label');
      if (starsLabel) starsLabel.innerText = '(Highly Reliable)';
      
      updateUI();
      showToast(`Added ${name} successfully!`, 'success');
    });
  }

  // --- SUBTABS INTERACTION ---
  // Roster / Roles subtabs:
  const rosterSubtabsContainer = document.querySelector('#tab-employees .subtabs-container');
  if (rosterSubtabsContainer) {
    const btns = rosterSubtabsContainer.querySelectorAll('.subtab-btn');
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        btns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const targetSubtab = btn.getAttribute('data-subtab');
        const rosterPanel = document.getElementById('subtab-content-roster');
        const rolesPanel = document.getElementById('subtab-content-roles');
        if (rosterPanel && rolesPanel) {
          if (targetSubtab === 'roster') {
            rosterPanel.style.display = 'block';
            rolesPanel.style.display = 'none';
          } else {
            rosterPanel.style.display = 'none';
            rolesPanel.style.display = 'block';
          }
        }
      });
    });
  }

  // Availability / Bookings / Coverage subtabs:
  const availSubtabsContainer = document.querySelector('#tab-availability > .subtabs-container');
  if (availSubtabsContainer) {
    const btns = availSubtabsContainer.querySelectorAll('.subtab-btn');
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        btns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const targetSubtab = btn.getAttribute('data-subtab');
        const gridPanel = document.getElementById('subtab-content-grid');
        const bookingsPanel = document.getElementById('subtab-content-bookings');
        const coveragePanel = document.getElementById('subtab-content-coverage');
        
        if (gridPanel) gridPanel.style.display = targetSubtab === 'grid' ? 'block' : 'none';
        if (bookingsPanel) bookingsPanel.style.display = targetSubtab === 'bookings' ? 'block' : 'none';
        if (coveragePanel) coveragePanel.style.display = targetSubtab === 'coverage' ? 'block' : 'none';
      });
    });
  }

  // --- ADD CUSTOM ROLE FORM ---
  const addRoleForm = document.getElementById('add-role-form');
  if (addRoleForm) {
    addRoleForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const roleName = document.getElementById('role-name-input').value.trim();
      
      if (!roleName) {
        showToast('Please enter a valid role name.', 'error');
        return;
      }
      
      if (state.roles.some(r => r.toLowerCase() === roleName.toLowerCase())) {
        showToast(`Role "${roleName}" already exists.`, 'error');
        return;
      }
      
      state.roles.push(roleName);
      localStorage.setItem('shiftflow_demo_roles', JSON.stringify(state.roles));
      addRoleForm.reset();
      updateUI();
      showToast(`Role "${roleName}" added successfully.`, 'success');
    });
  }

  // --- RELIABILITY STAR RATING INTERACTION ---

  function initReliabilityStarSelector() {
    const stars = document.querySelectorAll('#reliability-star-container .star-btn');
    const hiddenInput = document.getElementById('emp-reliability');
    const starsLabel = document.getElementById('rating-stars-label');
    if (!stars.length || !hiddenInput || !starsLabel) return;
    
    const labels = {
      1: '(Unreliable / Backup Only)',
      2: '(Inconsistent)',
      3: '(Standard)',
      4: '(Very Reliable)',
      5: '(Highly Reliable)'
    };
    
    stars.forEach(star => {
      star.addEventListener('click', () => {
        const val = parseInt(star.getAttribute('data-value'));
        hiddenInput.value = val;
        
        // Update active states
        stars.forEach(s => {
          const sVal = parseInt(s.getAttribute('data-value'));
          if (sVal <= val) {
            s.classList.add('active');
          } else {
            s.classList.remove('active');
          }
        });
        
        // Update label text
        starsLabel.innerText = labels[val];
      });
    });
  }

  function removeEmployee(id) {
    const index = state.employees.findIndex(e => e.id === id);
    if (index > -1) {
      const name = state.employees[index].name;
      state.employees.splice(index, 1);
      state.timeoffs = state.timeoffs.filter(to => to.employeeId !== id);
      state.collisions = state.collisions.filter(col => col.emp1Id !== id && col.emp2Id !== id);
      delete state.draft[id];
      updateUI();
      showToast(`Removed employee ${name} and related records.`, 'info');
    }
  }

  const timeoffForm = document.getElementById('add-timeoff-form');
  timeoffForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const empId = document.getElementById('to-emp-select').value;
    const shift = document.getElementById('to-shift').value;
    const reason = document.getElementById('to-reason').value.trim();
    
    let shiftPeriod = shift;
    if (shift === 'Specific Time Range') {
      const customRange = document.getElementById('to-time-range').value.trim();
      if (!customRange) {
        showToast('Please specify a time range.', 'error');
        return;
      }
      shiftPeriod = customRange;
    }

    if (!empId) {
      showToast('Please select an employee.', 'error');
      return;
    }

    if (selectedTimeOffDays.size === 0) {
      showToast('Please select at least one date in the grid below.', 'error');
      return;
    }

    let savedCount = 0;
    selectedTimeOffDays.forEach(dayKey => {
      const dateStr = getDateStringForDayKey(dayKey);
      
      // Avoid duplicate timeoffs for same employee on same date
      const duplicateExists = state.timeoffs.some(to => to.employeeId === empId && to.date === dateStr);
      if (duplicateExists) return;

      const newRequest = {
        id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
        employeeId: empId,
        date: dateStr,
        shift: shiftPeriod,
        reason: reason
      };

      state.timeoffs.push(newRequest);
      savedCount++;
    });

    timeoffForm.reset();
    document.getElementById('to-range-wrapper').style.display = 'none';
    selectedTimeOffDays.clear();
    renderAddTimeOffDatePicker();
    updateTimeOffList();
    saveState();
    compileMasterPrompt(); // Keep AI prompt updated with new requests

    if (savedCount > 0) {
      showToast(`Recorded ${savedCount} time-off request(s).`, 'success');
    } else {
      showToast('Requests already exist for selected dates.', 'info');
    }
  });

  document.getElementById('to-shift').addEventListener('change', (e) => {
    const wrapper = document.getElementById('to-range-wrapper');
    if (e.target.value === 'Specific Time Range') {
      wrapper.style.display = 'flex';
    } else {
      wrapper.style.display = 'none';
    }
  });

  function removeTimeOff(id) {
    state.timeoffs = state.timeoffs.filter(t => t.id !== id);
    updateTimeOffList();
    saveState();
    compileMasterPrompt(); // Keep AI prompt updated after removal
    showToast('Time-off request removed.', 'info');
  }



  const colForm = document.getElementById('add-collision-form');
  colForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const emp1 = document.getElementById('col-emp-1').value;
    const emp2 = document.getElementById('col-emp-2').value;
    const reason = document.getElementById('col-reason').value.trim();

    if (!emp1 || !emp2) {
      showToast('Please select two employees.', 'error');
      return;
    }
    
    if (emp1 === emp2) {
      showToast('You must select two different employees.', 'error');
      return;
    }

    const newRule = {
      id: Date.now().toString(),
      emp1Id: emp1,
      emp2Id: emp2,
      reason: reason
    };

    state.collisions.push(newRule);
    colForm.reset();
    updateCollisionsList();
    saveState();
    showToast('Separation rule added.', 'success');
  });

  function removeCollision(id) {
    state.collisions = state.collisions.filter(c => c.id !== id);
    updateCollisionsList();
    saveState();
    showToast('Separation rule removed.', 'info');
  }

  const targetInput = document.getElementById('target-hours');
  targetInput.addEventListener('change', (e) => {
    state.targetHours = parseInt(e.target.value) || 0;
    saveState();
    showToast(`Weekly hours budget updated to ${state.targetHours} hours.`, 'info');
  });

  // Save Buttons handlers to explicitly update the compiled master prompt and notify the user
  const btnSaveAvailability = document.getElementById('btn-save-availability');
  if (btnSaveAvailability) {
    btnSaveAvailability.addEventListener('click', () => {
      saveState();
      compileMasterPrompt();
      showToast('Weekly availability saved to this browser & AI master prompt updated.', 'success');
    });
  }

  const btnSaveRulesPeaks = document.getElementById('btn-save-rules-peaks');
  if (btnSaveRulesPeaks) {
    btnSaveRulesPeaks.addEventListener('click', () => {
      saveState();
      compileMasterPrompt();
      showToast('Constraints and peak hours saved to this browser & AI master prompt updated.', 'success');
    });
  }

  // --- STORE TRAFFIC & DAILY PEAK HOURS EDITOR ---
  const hoursGrid = document.getElementById('timeline-hours-grid');
  const hoursHeader = document.getElementById('timeline-hours-header');
  const peakDaysTabBar = document.getElementById('peak-days-tab-bar');

  if (peakDaysTabBar) {
    peakDaysTabBar.querySelectorAll('.day-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        peakDaysTabBar.querySelectorAll('.day-tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');
        
        state.activePeakDay = e.target.getAttribute('data-day');
        renderTimelineGrid();
      });
    });
  }

  // Format minutes-from-midnight as "9:00 AM" / "09:00 PM" style label
  function minutesToLabel(m, padHour = true) {
    m = ((m % 1440) + 1440) % 1440;
    let hr = Math.floor(m / 60);
    const min = m % 60;
    const ampm = hr >= 12 ? 'PM' : 'AM';
    hr = hr % 12;
    if (hr === 0) hr = 12;
    const hrStr = padHour && hr < 10 ? '0' + hr : '' + hr;
    const minStr = min < 10 ? '0' + min : '' + min;
    return `${hrStr}:${minStr} ${ampm}`;
  }

  function getStoreOpenClose(day) {
    const isSunday = day === 'Sunday';
    return {
      open: isSunday ? state.storeHours.sundayOpen : state.storeHours.weekdayOpen,
      close: isSunday ? state.storeHours.sundayClose : state.storeHours.weekdayClose
    };
  }

  // Hour blocks for the peak-hours timeline, derived from configured café hours
  function getStoreHoursForDay(day) {
    const { open, close } = getStoreOpenClose(day);
    const hours = [];
    for (let h = Math.floor(open / 60); h <= Math.floor(close / 60); h++) {
      hours.push(minutesToLabel(h * 60));
    }
    return hours;
  }

  // --- STORE HOURS EDITOR ---
  function minutesToTimeInput(m) {
    const pad = n => (n < 10 ? '0' + n : '' + n);
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }

  function timeInputToMinutes(v) {
    const match = String(v).match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  }

  function updateStoreHoursDesc() {
    const desc = document.getElementById('store-hours-desc');
    if (!desc) return;
    desc.innerText = `Configure peak hours for each day of the week to direct the scheduling priorities. Café hours: Mon-Sat ${minutesToLabel(state.storeHours.weekdayOpen, false)} - ${minutesToLabel(state.storeHours.weekdayClose, false)}, Sun & Holidays ${minutesToLabel(state.storeHours.sundayOpen, false)} - ${minutesToLabel(state.storeHours.sundayClose, false)}`;
  }

  function initStoreHoursEditor() {
    const wOpen = document.getElementById('sh-weekday-open');
    const wClose = document.getElementById('sh-weekday-close');
    const sOpen = document.getElementById('sh-sunday-open');
    const sClose = document.getElementById('sh-sunday-close');
    const saveBtn = document.getElementById('btn-save-store-hours');
    if (!wOpen || !wClose || !sOpen || !sClose || !saveBtn) return;

    function hydrate() {
      wOpen.value = minutesToTimeInput(state.storeHours.weekdayOpen);
      wClose.value = minutesToTimeInput(state.storeHours.weekdayClose);
      sOpen.value = minutesToTimeInput(state.storeHours.sundayOpen);
      sClose.value = minutesToTimeInput(state.storeHours.sundayClose);
    }
    hydrate();

    saveBtn.addEventListener('click', () => {
      const vals = {
        weekdayOpen: timeInputToMinutes(wOpen.value),
        weekdayClose: timeInputToMinutes(wClose.value),
        sundayOpen: timeInputToMinutes(sOpen.value),
        sundayClose: timeInputToMinutes(sClose.value)
      };

      if (Object.values(vals).some(v => v === null)) {
        showToast('Please fill in all four opening-hour times.', 'error');
        return;
      }
      if (vals.weekdayOpen >= vals.weekdayClose || vals.sundayOpen >= vals.sundayClose) {
        showToast('Opening time must be before closing time.', 'error');
        return;
      }
      if (vals.weekdayClose - vals.weekdayOpen < 240 || vals.sundayClose - vals.sundayOpen < 240) {
        showToast('The café must be open at least 4 hours (minimum shift length).', 'error');
        return;
      }

      state.storeHours = vals;

      // Prune peak-hour selections that now fall outside café hours
      Object.keys(state.peakHours).forEach(day => {
        const valid = new Set(getStoreHoursForDay(day));
        state.peakHours[day] = new Set(Array.from(state.peakHours[day]).filter(h => valid.has(h)));
      });

      saveState();
      updateStoreHoursDesc();
      renderTimelineGrid();
      compileMasterPrompt();
      showToast(`Café hours updated: Mon-Sat ${minutesToLabel(vals.weekdayOpen, false)}-${minutesToLabel(vals.weekdayClose, false)}, Sun ${minutesToLabel(vals.sundayOpen, false)}-${minutesToLabel(vals.sundayClose, false)}. AI prompt updated.`, 'success');
    });
  }

  function renderTimelineGrid() {
    hoursGrid.innerHTML = '';
    const activeDay = state.activePeakDay;
    const hours = getStoreHoursForDay(activeDay);
    
    const { open, close } = getStoreOpenClose(activeDay);
    const midLabel = minutesToLabel(Math.round((open + close) / 2 / 60) * 60);
    const dayPrefix = activeDay === 'Sunday' ? 'Sunday ' : '';
    hoursHeader.innerHTML = `
      <span>${minutesToLabel(open)} (${dayPrefix}Opens)</span>
      <span>${midLabel} (Mid-day)</span>
      <span>${minutesToLabel(close)} (${dayPrefix}Closes)</span>
    `;

    hours.forEach(hour => {
      const isBusy = state.peakHours[activeDay].has(hour);
      const block = document.createElement('div');
      block.className = `timeline-hour ${isBusy ? 'busy' : ''}`;
      block.setAttribute('data-hour', hour);
      
      const parts = hour.split(' ');
      block.innerHTML = `
        <span>${parts[0]}</span>
        <span class="label">${isBusy ? 'PEAK' : 'Quiet'}</span>
      `;

      block.addEventListener('click', () => {
        if (state.peakHours[activeDay].has(hour)) {
          state.peakHours[activeDay].delete(hour);
          block.classList.remove('busy');
          block.querySelector('.label').innerText = 'Quiet';
        } else {
          state.peakHours[activeDay].add(hour);
          block.classList.add('busy');
          block.querySelector('.label').innerText = 'PEAK';
        }
        saveState();
      });

      hoursGrid.appendChild(block);
    });
  }

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const preset = e.target.getAttribute('data-preset');
      const activeDay = state.activePeakDay;
      const hours = getStoreHoursForDay(activeDay);
      
      if (preset === 'clear') {
        state.peakHours[activeDay].clear();
      } else if (preset === 'lunch-rush') {
        state.peakHours[activeDay].clear();
        ['11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM'].forEach(h => {
          if (hours.includes(h)) state.peakHours[activeDay].add(h);
        });
      } else if (preset === 'evening-rush') {
        state.peakHours[activeDay].clear();
        ['04:00 PM', '05:00 PM', '06:00 PM', '07:00 PM'].forEach(h => {
          if (hours.includes(h)) state.peakHours[activeDay].add(h);
        });
      } else if (preset === 'double-peak') {
        state.peakHours[activeDay].clear();
        ['11:00 AM', '12:00 PM', '01:00 PM', '04:00 PM', '05:00 PM', '06:00 PM', '07:00 PM'].forEach(h => {
          if (hours.includes(h)) state.peakHours[activeDay].add(h);
        });
      }
      
      saveState();
      renderTimelineGrid();
      showToast(`Peak hours for ${activeDay} updated.`, 'info');
    });
  });

  // (Schedule trends and AI file analysis are not part of the public demo.)
  const trendNotesText = null;
  function renderScreenshotsGallery() {}

  // --- PARSE ROSTER FROM TEXT/CSV ---
  const sheetDropZone = document.getElementById('sheet-drop-zone');
  const parseBtn = document.getElementById('dialog-btn-parse');
  const uploadDialog = document.getElementById('upload-dialog');

  document.getElementById('btn-trigger-upload').addEventListener('click', () => {
    uploadDialog.showModal();
  });

  parseBtn.addEventListener('click', () => {
    const rawText = document.getElementById('dialog-availability-paste').value;
    if (rawText.trim()) {
      parseAvailabilitySheet(rawText);
      uploadDialog.close();
      document.getElementById('dialog-availability-paste').value = '';
    } else {
      showToast('Please paste data to parse.', 'error');
    }
  });

  sheetDropZone.addEventListener('click', () => {
    document.getElementById('paste-box-container').style.display = 'block';
    sheetDropZone.style.display = 'none';
  });

  document.getElementById('btn-cancel-paste').addEventListener('click', () => {
    document.getElementById('paste-box-container').style.display = 'none';
    sheetDropZone.style.display = 'block';
  });

  document.getElementById('btn-process-paste').addEventListener('click', () => {
    const rawText = document.getElementById('raw-availability-paste').value;
    if (rawText.trim()) {
      parseAvailabilitySheet(rawText);
      document.getElementById('raw-availability-paste').value = '';
      document.getElementById('paste-box-container').style.display = 'none';
      sheetDropZone.style.display = 'block';
    } else {
      showToast('Please paste some text data first.', 'error');
    }
  });

  function parseAvailabilitySheet(text) {
    const lines = text.split('\n');
    let importedCount = 0;
    
    lines.forEach(line => {
      if (!line.trim() || line.startsWith('#')) return;
      
      let parts = line.split(',');
      if (parts.length < 2) parts = line.split('\t');
      
      if (parts.length >= 2) {
        const name = parts[0].trim();
        const rawRoles = parts[1].trim();
        
        const roles = [];
        state.roles.forEach(r => {
          if (rawRoles.toLowerCase().includes(r.toLowerCase())) {
            roles.push(r);
          }
        });
        
        // Only assign roles that actually exist in the configured roles list
        if (roles.length === 0 && state.roles.includes('Barista')) roles.push('Barista');

        let reliability = 3;
        if (parts[2]) {
          const rNum = parseInt(parts[2].trim());
          if (!isNaN(rNum) && rNum >= 1 && rNum <= 5) {
            reliability = rNum;
          }
        }

        const availabilityNote = parts[3] ? parts[3].trim() : '';

        // Use the same schema as manually-added employees so imported rows
        // behave correctly in every downstream feature
        state.employees.push({
          id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
          name: name,
          employmentType: 'Part-Time',
          roles: roles,
          reliability: reliability,
          weeklyAvailability: createDefaultAvailability('All Day'),
          preferences: availabilityNote ? `Imported availability note: ${availabilityNote}` : ''
        });
        importedCount++;
      }
    });

    if (importedCount > 0) {
      updateUI();
      showToast(`Imported ${importedCount} employees from text sheet!`, 'success');
    } else {
      showToast('Could not parse any valid employee profiles.', 'error');
    }
  }

  // --- PROMPT COMPILER ENGINE ---
  const copyPromptBtn = document.getElementById('btn-copy-prompt');
  const promptOutput = document.getElementById('compiled-prompt-text');

  copyPromptBtn.addEventListener('click', () => {
    promptOutput.select();
    navigator.clipboard.writeText(promptOutput.value)
      .then(() => showToast('Master Prompt copied to clipboard!', 'success'))
      .catch(() => showToast('Failed to copy. Please manually copy from the textarea.', 'error'));
  });

  function compileMasterPrompt() {
    let p = `## CONTEXT: CAFÉ WORK SCHEDULE OPTIMIZATION PROMPT (ShiftFlow PRO demo)\n`;
    p += `You are an expert AI café scheduling optimizer. Generate a one-week staff schedule that meets every rule below and stays within the weekly hours budget.\n\n`;

    p += `### WEEKLY HOURS BUDGET:\n`;
    p += `- **${state.targetHours} hours** for the week.\n\n`;

    const shWeekday = `${minutesToLabel(state.storeHours.weekdayOpen, false)} to ${minutesToLabel(state.storeHours.weekdayClose, false)}`;
    const shSunday = `${minutesToLabel(state.storeHours.sundayOpen, false)} to ${minutesToLabel(state.storeHours.sundayClose, false)}`;
    p += `### CAFÉ OPENING HOURS:\n`;
    p += `- **Monday through Saturday**: ${shWeekday}\n`;
    p += `- **Sundays & Holidays**: ${shSunday}\n`;
    if (state.holidays && state.holidays.length > 0) {
      p += `- **Holidays this week**: **${state.holidays.join(', ')}** (Sunday hours. Employees not working on these days get code **STAT** instead of OFF).\n`;
    }
    p += `\n`;

    p += `### SCHEDULING RULES:\n`;
    p += `- **Minimum shift**: 4 hours.\n`;
    p += `- **Breaks**: do NOT plan breaks; the app plans them.\n`;
    p += `- **Minimum rest (HARD RULE)**: at least **${MIN_REST_MINUTES / 60} hours** between the end of one shift and the start of the next day's shift.\n`;
    p += `- **Preferences** are soft; coverage and contract hours come first.\n`;
    p += `- **CONTRACT HOURS PER WEEK (HARD RULES)**:\n`;
    Object.keys(CONTRACTS).forEach(t => {
      const c = CONTRACTS[t];
      p += `  - **${t}**: ${c.min === c.max ? `exactly ${c.min} hours` : `between ${c.min} and ${c.max} hours`}, unless time off blocks it.\n`;
    });
    p += `- **ALLOCATION ORDER (HARD RULE)**: fill Full-time contracts first, then bring every Part-time employee up to their minimum, and only then give the remaining budget to Casual staff. Never give a shift to a Casual employee while a Full-time or Part-time employee below their minimum is available for it.\n`;
    const notesEl = document.getElementById('extra-operational-notes');
    const extraNotes = notesEl ? notesEl.value.trim() : '';
    if (extraNotes) p += `- **Specific guidelines:** ${extraNotes}\n`;
    p += `\n`;

    p += `### BUSY HOURS:\n`;
    Object.keys(state.peakHours).forEach(day => {
      const peaks = Array.from(state.peakHours[day]);
      p += `- **${day}**: ${peaks.length ? peaks.join(', ') : 'standard coverage'}\n`;
    });
    p += `\n`;

    p += `### SHIFT CODES:\n`;
    let shiftIdx = 1;
    Object.keys(SHIFT_TYPES).forEach(code => {
      const st = SHIFT_TYPES[code];
      if (!st.anchor) return;
      const onSiteHrs = st.onSite / 60;
      const paidNote = onSiteHrs !== st.hours ? ` (${onSiteHrs} hrs on site, ${st.hours} hrs paid)` : ` (${st.hours} hrs)`;
      p += `${shiftIdx}. **${st.name} (${code})**\n`;
      p += `   - Mon-Sat: ${getPresetTimeRange(code, false)}${paidNote}\n`;
      p += `   - Sunday: ${getPresetTimeRange(code, true)}${paidNote}\n`;
      shiftIdx++;
    });
    p += `${shiftIdx}. **OFF**: rest day (0 hrs)\n\n`;
    p += `No shift may run past closing. Closing shifts (CLD, E, CB) end exactly at close. Every day needs an Opening Lead (OL) and a Closing Lead (CLD), given only to employees with the Shift Lead role.\n\n`;

    p += `### TEAM (reliability 1-5; prefer higher ratings for more hours):\n`;
    state.employees.forEach(emp => {
      p += `- **${emp.name}** (ID ${emp.id})\n`;
      p += `  - Contract: ${emp.employmentType}\n`;
      p += `  - Roles: ${emp.roles && emp.roles.length > 0 ? emp.roles.join(', ') : 'None'}\n`;
      p += `  - Reliability: ${emp.reliability}/5\n`;
      const wa = emp.weeklyAvailability && emp.weeklyAvailability.week1 ? emp.weeklyAvailability.week1 : (emp.weeklyAvailability || {});
      p += `  - Availability: ${Object.keys(wa).map(d => `${d}: ${wa[d]}`).join(', ')}\n`;
      if (emp.preferences) p += `  - Preference (soft): ${emp.preferences}\n`;
    });
    p += `\n`;

    p += `### TIME OFF (do not schedule):\n`;
    if (state.timeoffs.length > 0) {
      state.timeoffs.forEach(to => {
        const emp = state.employees.find(e => e.id === to.employeeId);
        p += `- **${emp ? emp.name : 'Employee'}**: ${to.date} (${to.shift}). ${to.reason || ''}\n`;
      });
    } else {
      p += `- None.\n`;
    }
    p += `\n`;

    p += `### KEEP APART (never on the same day):\n`;
    if (state.collisions.length > 0) {
      state.collisions.forEach(col => {
        const emp1 = state.employees.find(e => e.id === col.emp1Id);
        const emp2 = state.employees.find(e => e.id === col.emp2Id);
        p += `- **${emp1 ? emp1.name : 'A'}** and **${emp2 ? emp2.name : 'B'}** (${col.reason || 'conflict'})\n`;
      });
    } else {
      p += `- None.\n`;
    }
    p += `\n`;

    p += `### OUTPUT:\n`;
    p += `1. Schedule every listed employee for each day: ${DAYS.join(', ')}. Use only these codes: ${Object.keys(SHIFT_TYPES).filter(c => SHIFT_TYPES[c].anchor).join(', ')}, STAT, OFF.\n`;
    p += `2. Keep the week's total as close as possible to ${state.targetHours} hours without going over.\n`;
    p += `3. In "reasoning", explain the main decisions: how the allocation order was followed, how coverage and busy hours were met, and any rule that could not be met and why.\n`;

    promptOutput.value = p;
  }

  // --- TIMETABLE GRID RENDERING & DRAFT GENERATION ---
  const timetableBody = document.getElementById('timetable-body-preview');
  
  function renderTimetableGrid() {
    timetableBody.innerHTML = '';
    if (state.employees.length === 0) {
      timetableBody.innerHTML = `
        <tr class="empty-state-row">
          <td colspan="9" class="empty-state">
            Add employees in the roster panel first, then click "Auto-Generate Mock Draft" to populate the scheduling grid.
          </td>
        </tr>`;
      return;
    }

    state.employees.forEach(emp => {
      const row = document.createElement('tr');
      
      const typeLabel = contractOf(emp).label;
      
      let roleTagsHtml = `<span class="role-tooltip-badge" data-tooltip="${esc(emp.employmentType)}">${typeLabel}</span>`;
      if (emp.roles && emp.roles.length > 0) {
        emp.roles.forEach(r => {
          const abbrev = getRoleAbbreviation(r);
          const badgeClass = getRoleBadgeClass(r);
          roleTagsHtml += `<span class="role-badge ${badgeClass}" style="margin: 0; padding: 0.15rem 0.35rem; font-size: 0.65rem;" title="${esc(r)}">${esc(abbrev)}</span>`;
        });
      }


      let daysHtml = '';
      DAYS.forEach((dayKey, idx) => {
        const currentShift = (state.draft[emp.id] && state.draft[emp.id][dayKey]) || 'OFF';
        const isCustom = !SHIFT_TYPES[currentShift];
        
        // Check for timeoff on this day
        const targetDate = getDateStringForDayKey(dayKey);
        const hasTimeoff = state.timeoffs.some(to => to.employeeId === emp.id && to.date === targetDate);
        
        let badgeClass = '';
        let shiftName = '';
        if (hasTimeoff) {
          badgeClass = 'shift-timeoff';
          shiftName = 'Time-Off / Vacation';
        } else if (currentShift === 'STAT') {
          badgeClass = 'shift-stat';
          shiftName = 'Holiday';
        } else {
          const st = isCustom ? { name: 'Custom Shift', class: 'shift-custom' } : SHIFT_TYPES[currentShift];
          badgeClass = st.class;
          shiftName = st.name;
        }

        const isSunday = dayKey.includes('Sun');
        const timeLabel = getShiftTimeLabel(currentShift, isSunday);
        
        daysHtml += `
          <td>
            <span class="badge ${badgeClass}" data-emp="${esc(emp.id)}" data-day="${dayKey}" title="${esc(shiftName)}">
              ${esc(timeLabel)}
            </span>
          </td>
        `;
      });

      row.innerHTML = `
        <td class="col-sticky-emp"><strong>${esc(emp.name)}</strong></td>
        <td class="col-roles col-sticky-roles"><div style="display:flex; gap:4px; flex-wrap:wrap;">${roleTagsHtml}</div></td>
        ${daysHtml}
      `;

      row.querySelectorAll('.badge').forEach(badge => {
        badge.addEventListener('click', (e) => {
          const empId = e.target.getAttribute('data-emp');
          const day = e.target.getAttribute('data-day');
          openEditShiftDialog(empId, day, e.target);
        });
      });

      timetableBody.appendChild(row);
    });

    // Calculate total hours utilized per day
    const dailyTotals = {};
    DAYS.forEach(dayKey => {
      dailyTotals[dayKey] = 0;
    });

    state.employees.forEach(emp => {
      DAYS.forEach(dayKey => {
        const currentShift = (state.draft[emp.id] && state.draft[emp.id][dayKey]) || 'OFF';
        dailyTotals[dayKey] += calculateHoursFromRange(currentShift);
      });
    });

    // Create the daily totals row
    const footerRow = document.createElement('tr');
    footerRow.className = 'totals-row';
    
    let dailyTotalsHtml = '';
    DAYS.forEach(dayKey => {
      dailyTotalsHtml += `
        <td><strong>${dailyTotals[dayKey]}h</strong></td>
      `;
    });

    footerRow.innerHTML = `
      <td class="col-sticky-emp"><strong>Total Hours</strong></td>
      <td class="col-roles col-sticky-roles"></td>
      ${dailyTotalsHtml}
    `;

    timetableBody.appendChild(footerRow);
    
    // Update recommendations and chat selections
    generateScheduleRecommendations();
    updateChatEmployeeSelect();
  }

  // Resolve a shift code to its time range string for the given day type.
  // Times are computed from café hours + the shift's anchor definition, so
  // no standard shift can ever end after the store closes.
  function getPresetTimeRange(shiftCode, isSunday) {
    if (shiftCode === 'OFF') return 'OFF';
    const st = SHIFT_TYPES[shiftCode];
    if (!st || !st.anchor) return '';

    const open = isSunday ? state.storeHours.sundayOpen : state.storeHours.weekdayOpen;
    const close = isSunday ? state.storeHours.sundayClose : state.storeHours.weekdayClose;
    const offset = isSunday ? st.offset.sunday : st.offset.weekday;

    let start, end;
    if (st.anchor === 'open') {
      start = open + offset;
      end = start + st.onSite;
      // Never schedule past close even for open-anchored shifts
      if (end > close) {
        end = close;
        start = end - st.onSite;
      }
    } else { // 'close'
      end = close + offset;
      start = end - st.onSite;
    }
    return `${minutesToLabel(start)} - ${minutesToLabel(end)}`;
  }

  function openEditShiftDialog(empId, day, badgeElement) {
    const dialog = document.getElementById('edit-shift-dialog');
    const subtitle = document.getElementById('edit-shift-subtitle');
    const select = document.getElementById('edit-shift-preset');
    const customInput = document.getElementById('edit-shift-custom');
    const saveBtn = document.getElementById('edit-shift-save-btn');
    
    const emp = state.employees.find(e => e.id === empId);
    if (!emp) return;
    
    const isSunday = day.includes('Sun');
    subtitle.innerText = `Employee: ${emp.name} | Day: ${day}`;
    
    // Clear and populate dropdown
    select.innerHTML = '';
    
    const optOff = document.createElement('option');
    optOff.value = 'OFF';
    optOff.innerText = 'Rest Day (OFF)';
    select.appendChild(optOff);
    
    Object.keys(SHIFT_TYPES).forEach(key => {
      if (key === 'OFF') return;
      const opt = document.createElement('option');
      opt.value = key;
      opt.innerText = `${SHIFT_TYPES[key].name} (${getPresetTimeRange(key, isSunday)})`;
      select.appendChild(opt);
    });
    
    const optCustom = document.createElement('option');
    optCustom.value = 'CUSTOM';
    optCustom.innerText = 'Custom Time Range...';
    select.appendChild(optCustom);
    
    const currentShift = (state.draft[empId] && state.draft[empId][day]) || 'OFF';
    const isStandard = SHIFT_TYPES[currentShift] !== undefined;
    
    if (isStandard) {
      select.value = currentShift;
      customInput.value = getPresetTimeRange(currentShift, isSunday);
    } else {
      select.value = 'CUSTOM';
      customInput.value = currentShift;
    }
    
    // Update input field on preset change
    select.onchange = () => {
      if (select.value === 'CUSTOM') {
        customInput.value = '';
        customInput.focus();
      } else {
        customInput.value = getPresetTimeRange(select.value, isSunday);
      }
    };
    
    // Save button click
    saveBtn.onclick = () => {
      let customValue = customInput.value.trim();
      
      if (select.value === 'OFF' || customValue.toUpperCase() === 'OFF' || customValue === '') {
        if (!state.draft[empId]) state.draft[empId] = {};
        state.draft[empId][day] = 'OFF';
        
        // Remove custom breaks for this cell since it's now OFF
        if (state.customBreaks[day] && state.customBreaks[day][empId]) {
          delete state.customBreaks[day][empId];
        }
        
        dialog.close();
        hideRecommendations = false;
        resetChatSession();
        saveState();
        renderTimetableGrid();
        updateEmployeeList();
        renderBreaksPlanner();
        showToast(`Shift updated to OFF for ${emp.name} on ${day}.`, 'success');
        return;
      }
      
      // Check if custom input matches a preset range
      let mappedCode = null;
      for (let key of Object.keys(SHIFT_TYPES)) {
        if (key === 'OFF') continue;
        const presetRange = getPresetTimeRange(key, isSunday);
        if (customValue.toLowerCase() === presetRange.toLowerCase()) {
          mappedCode = key;
          break;
        }
      }
      
      let finalShiftVal = customValue;
      if (mappedCode) {
        finalShiftVal = mappedCode;
      } else {
        // Validate custom input format
        const parsed = parseTimeRangeToMinutes(customValue);
        if (!parsed) {
          showToast('Invalid format. Please enter as e.g. 09:00 AM - 05:00 PM', 'error');
          return;
        }
        
        // Check minimum shift length (4 hours)
        const hrs = calculateHoursFromRange(customValue);
        if (hrs < 4) {
          showToast('Minimum shift length is 4.0 hours.', 'error');
          return;
        }
      }
      
      if (!state.draft[empId]) state.draft[empId] = {};
      state.draft[empId][day] = finalShiftVal;
      
      // Clear custom breaks for this cell to force regeneration based on new shift hours
      if (state.customBreaks[day] && state.customBreaks[day][empId]) {
        delete state.customBreaks[day][empId];
      }
      
      dialog.close();
      hideRecommendations = false;
      resetChatSession();
      saveState();
      renderTimetableGrid();
      updateEmployeeList();
      renderBreaksPlanner();

      const displayTime = getShiftTimeLabel(finalShiftVal, isSunday);
      showToast(`Shift updated to ${displayTime} for ${emp.name} on ${day}.`, 'success');
    };
    
    dialog.showModal();
  }

  // --- DAILY BREAKS PLANNER & OVERLAP ANALYZER ENGINE ---
  const breakDaySelector = document.getElementById('break-day-selector');
  if (breakDaySelector) {
    breakDaySelector.addEventListener('change', () => {
      renderBreaksPlanner();
    });
  }

  // Resolve any shift code (standard or custom range) to parsed minutes
  function resolveShiftRange(shiftCode, isSunday) {
    const rangeStr = SHIFT_TYPES[shiftCode] ? getPresetTimeRange(shiftCode, isSunday) : shiftCode;
    return parseTimeRangeToMinutes(rangeStr);
  }

  // --- MINIMUM REST BETWEEN SHIFTS (anti-"clopening") ---
  // At least 8 hours off between shifts.
  const MIN_REST_MINUTES = 8 * 60;

  function isWorkingShift(shiftCode) {
    return shiftCode && shiftCode !== 'OFF' && shiftCode !== 'STAT';
  }

  // Minutes of rest between the end of a shift on day i and the start of a
  // shift on day i+1. Returns null if either day is not a working shift.
  function getRestGapMinutes(shiftA, dayKeyA, shiftB, dayKeyB) {
    if (!isWorkingShift(shiftA) || !isWorkingShift(shiftB)) return null;
    const a = resolveShiftRange(shiftA, dayKeyA.includes('Sun'));
    const b = resolveShiftRange(shiftB, dayKeyB.includes('Sun'));
    if (!a || !b) return null;
    return (1440 - a.end) + b.start;
  }

  // Would assigning `shiftCode` to `empId` on `dayKey` violate the minimum
  // rest window against the shifts already in the draft on adjacent days?
  function violatesMinRest(empId, dayKey, shiftCode) {
    if (!isWorkingShift(shiftCode)) return false;
    const idx = DAYS.indexOf(dayKey);
    if (idx === -1) return false;

    if (idx > 0) {
      const prevKey = DAYS[idx - 1];
      const prevShift = (state.draft[empId] && state.draft[empId][prevKey]) || 'OFF';
      const gap = getRestGapMinutes(prevShift, prevKey, shiftCode, dayKey);
      if (gap !== null && gap < MIN_REST_MINUTES) return true;
    }
    if (idx < DAYS.length - 1) {
      const nextKey = DAYS[idx + 1];
      const nextShift = (state.draft[empId] && state.draft[empId][nextKey]) || 'OFF';
      const gap = getRestGapMinutes(shiftCode, dayKey, nextShift, nextKey);
      if (gap !== null && gap < MIN_REST_MINUTES) return true;
    }
    return false;
  }

  // Default breaks computed dynamically from the shift's actual time range,
  // so they stay correct when café hours (and therefore shifts) change.
  // 7+ paid hrs -> two 30-min breaks; 6 hrs -> one 30-min; 4-5 hrs -> one 15-min.
  function getDefaultBreaksForShift(shiftCode, isSunday) {
    const hrs = calculateHoursFromRange(shiftCode);
    if (hrs < 4) return [];

    const parsed = resolveShiftRange(shiftCode, isSunday);
    if (!parsed) return [];
    const startMin = parsed.start;

    if (hrs >= 7) {
      const b1 = startMin + 150;
      const b2 = startMin + 330;
      return [
        `${minutesToLabel(b1)} - ${minutesToLabel(b1 + 30)}`,
        `${minutesToLabel(b2)} - ${minutesToLabel(b2 + 30)}`
      ];
    } else if (hrs >= 6) {
      const b = startMin + 180;
      return [`${minutesToLabel(b)} - ${minutesToLabel(b + 30)}`];
    }
    const b = startMin + 120;
    return [`${minutesToLabel(b)} - ${minutesToLabel(b + 15)}`];
  }

  // Give staff without saved breaks a default that keeps same-role breaks apart:
  // no overlap and at least a 15-minute handover gap. Saved breaks are never moved.
  function staggerDefaultBreaks(dayKey, roster, isSunday) {
    const taken = {};
    const clash = (a, b) => a.start < b.end && b.start < a.end || (Math.max(a.start, b.start) - Math.min(a.end, b.end) >= 0 && Math.max(a.start, b.start) - Math.min(a.end, b.end) < 15);
    roster.forEach(emp => {
      const saved = state.customBreaks[dayKey][emp.id];
      if (!saved) return;
      const role = getRoleFromShift(state.draft[emp.id][dayKey]);
      (taken[role] = taken[role] || []).push(...saved.map(parseTimeRangeToMinutes).filter(Boolean));
    });
    roster.forEach(emp => {
      if (state.customBreaks[dayKey][emp.id]) return;
      const shift = state.draft[emp.id][dayKey];
      const role = getRoleFromShift(shift);
      const list = (taken[role] = taken[role] || []);
      const picked = getDefaultBreaksForShift(shift, isSunday).map((def, idx) => {
        const d = parseTimeRangeToMinutes(def);
        const options = getBreakOptionsList(shift, idx, isSunday)
          .map(o => ({ o, t: parseTimeRangeToMinutes(o) })).filter(x => x.t);
        if (!d || !options.length) return def;
        options.sort((a, b) => Math.abs(a.t.start - d.start) - Math.abs(b.t.start - d.start));
        const free = options.find(x => !list.some(t => clash(t, x.t)));
        const choice = free || options[0];
        list.push(choice.t);
        return choice.o;
      });
      state.customBreaks[dayKey][emp.id] = picked;
    });
  }

  // Alternative break time options for dropdowns, computed dynamically from
  // the shift's actual time range (three 30-min slots around the default).
  function getBreakOptionsList(shiftCode, breakIdx, isSunday) {
    const hrs = calculateHoursFromRange(shiftCode);
    if (hrs < 4) return [];

    const parsed = resolveShiftRange(shiftCode, isSunday);
    if (!parsed) return [];
    const startMin = parsed.start;

    function slots(baseOffset, count, len, step) {
      const list = [];
      for (let i = 0; i < count; i++) {
        const s = startMin + baseOffset + i * step;
        list.push(`${minutesToLabel(s)} - ${minutesToLabel(s + len)}`);
      }
      return list;
    }

    if (hrs >= 7) {
      return breakIdx === 0
        ? slots(90, 9, 30, 15)    // first break: 1.5h-3.5h into shift
        : slots(270, 9, 30, 15);  // second break: 4.5h-6.5h into shift
    } else if (hrs >= 6) {
      return slots(120, 9, 30, 15);
    }
    return slots(75, 9, 15, 15);
  }

  // Parse a single time like "10:30 AM", "9 PM", "9:00pm" to minutes from midnight
  function parseTimeToMinutes(timeStr) {
    const match = String(timeStr).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (!match) return null;
    let hr = parseInt(match[1], 10);
    const min = match[2] ? parseInt(match[2], 10) : 0;
    if (hr < 1 || hr > 12 || min > 59) return null;
    const ampm = match[3].toUpperCase();
    if (ampm === 'PM' && hr !== 12) hr += 12;
    if (ampm === 'AM' && hr === 12) hr = 0;
    return hr * 60 + min;
  }

  // Parse time range string ("10:30 AM - 11:00 AM") to minutes from midnight.
  // Returns null (instead of NaN) on any malformed input.
  function parseTimeRangeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const parts = timeStr.split(/\s*[-–—]\s*/);
    if (parts.length !== 2) return null;
    const start = parseTimeToMinutes(parts[0]);
    const end = parseTimeToMinutes(parts[1]);
    if (start === null || end === null) return null;
    return { start, end };
  }

  // Visual Break Renderer
  function renderBreaksPlanner() {
    const plannerBody = document.getElementById('breaks-planner-body');
    if (!plannerBody) return;
    
    const dayKey = breakDaySelector.value;
    const isSunday = dayKey.includes('Sun');
    plannerBody.innerHTML = '';

    // Find all scheduled employees for this day
    const activeRoster = state.employees.filter(emp => {
      const shift = (state.draft[emp.id] && state.draft[emp.id][dayKey]) || 'OFF';
      return shift !== 'OFF';
    });

    if (activeRoster.length === 0) {
      plannerBody.innerHTML = `
        <tr>
          <td colspan="5" class="empty-state">No employees scheduled to work on ${dayKey} (Roster is off).</td>
        </tr>
      `;
      document.getElementById('break-conflicts-alerts').innerHTML = '';
      return;
    }

    // Populate custom breaks if empty
    if (!state.customBreaks[dayKey]) {
      state.customBreaks[dayKey] = {};
    }

    staggerDefaultBreaks(dayKey, activeRoster, isSunday);

    activeRoster.forEach(emp => {
      const shift = state.draft[emp.id][dayKey];
      const st = SHIFT_TYPES[shift] || { name: 'Custom Shift', hours: calculateHoursFromRange(shift), class: 'shift-custom' };
      const rangeDesc = SHIFT_TYPES[shift] ? getPresetTimeRange(shift, isSunday) : shift;
      const hours = st.hours;
      
      // Load saved breaks or compute defaults
      if (!state.customBreaks[dayKey][emp.id]) {
        state.customBreaks[dayKey][emp.id] = getDefaultBreaksForShift(shift, isSunday);
      }
      
      const empBreaks = state.customBreaks[dayKey][emp.id];
      const row = document.createElement('tr');
      
      // Compile selectors for breaks
      let breaksSelectorHtml = '';
      if (empBreaks.length > 0) {
        empBreaks.forEach((brTime, idx) => {
          const options = getBreakOptionsList(shift, idx, isSunday);
          
          if (options.length > 0) {
            let select = `<select class="breaks-planner-select" data-emp="${emp.id}" data-idx="${idx}">`;
            options.forEach(opt => {
              const isSelected = opt === brTime;
              select += `<option value="${opt}" ${isSelected ? 'selected' : ''}>${opt}</option>`;
            });
            select += `</select>`;
            breaksSelectorHtml += `<div class="mb-2"><strong>Break ${idx+1}:</strong> ${select}</div>`;
          } else {
            // Uneditable static break display
            breaksSelectorHtml += `<div class="mb-2"><strong>Break ${idx+1}:</strong> <code>${brTime}</code></div>`;
          }
        });
      } else {
        breaksSelectorHtml = '<span class="text-dark">No breaks required</span>';
      }

      const rolesBadgeHtml = (emp.roles && emp.roles.length > 0)
        ? emp.roles.map(r => `<span class="role-badge ${getRoleBadgeClass(r)}" style="margin: 0; padding: 0.1rem 0.3rem; font-size: 0.65rem;">${esc(r)}</span>`).join(' ')
        : '<small style="color:var(--text-dark)">No Roles</small>';

      row.innerHTML = `
        <td>
          <strong>${esc(emp.name)}</strong>
          <div style="margin-top: 4px; display: flex; gap: 4px; flex-wrap: wrap;">${rolesBadgeHtml}</div>
        </td>
        <td>${esc(emp.employmentType)}</td>
        <td><span class="badge ${st.class}">${esc(shift)}</span> <small>(${esc(rangeDesc)})</small></td>
        <td>${hours} hrs</td>
        <td>${breaksSelectorHtml}</td>
      `;


      // Event listener for break changes
      row.querySelectorAll('.breaks-planner-select').forEach(select => {
        select.addEventListener('change', (e) => {
          const empId = e.target.getAttribute('data-emp');
          const idx = parseInt(e.target.getAttribute('data-idx'));
          state.customBreaks[dayKey][empId][idx] = e.target.value;
          saveState();
          checkBreakConflicts(dayKey);
        });
      });

      plannerBody.appendChild(row);
    });

    checkBreakConflicts(dayKey);
  }

  // Conflict Overlap Calculator
  function checkBreakConflicts(dayKey) {
    const alertsContainer = document.getElementById('break-conflicts-alerts');
    if (!alertsContainer) return;
    
    alertsContainer.innerHTML = '';
    
    const activeRoster = state.employees.filter(emp => {
      const shift = (state.draft[emp.id] && state.draft[emp.id][dayKey]) || 'OFF';
      return shift !== 'OFF';
    });

    const conflicts = [];

    // Compare all pairs of scheduled employees
    for (let i = 0; i < activeRoster.length; i++) {
      for (let j = i + 1; j < activeRoster.length; j++) {
        const emp1 = activeRoster[i];
        const emp2 = activeRoster[j];
        
        const shift1 = (state.draft[emp1.id] && state.draft[emp1.id][dayKey]) || 'OFF';
        const shift2 = (state.draft[emp2.id] && state.draft[emp2.id][dayKey]) || 'OFF';
        const role1 = getRoleFromShift(shift1);
        const role2 = getRoleFromShift(shift2);
        
        const isLeadConflict = role1 === 'Shift Lead' && role2 === 'Shift Lead';
        const isBaristaConflict = role1 === 'Barista' && role2 === 'Barista';
        
        if (!isLeadConflict && !isBaristaConflict) continue;
        
        const breaks1 = state.customBreaks[dayKey][emp1.id] || [];
        const breaks2 = state.customBreaks[dayKey][emp2.id] || [];
        
        breaks1.forEach(b1 => {
          const t1 = parseTimeRangeToMinutes(b1);
          if (!t1) return;
          
          breaks2.forEach(b2 => {
            const t2 = parseTimeRangeToMinutes(b2);
            if (!t2) return;
            
            // 1. Direct Overlap Check
            const maxStart = Math.max(t1.start, t2.start);
            const minEnd = Math.min(t1.end, t2.end);
            
            if (maxStart < minEnd) {
              const roleType = isLeadConflict ? 'Shift Lead' : 'Barista';
              conflicts.push({
                type: 'Overlap',
                msg: `<strong>${roleType} Overlap:</strong> <strong>${esc(emp1.name)}</strong> and <strong>${esc(emp2.name)}</strong> have overlapping breaks at <strong>${esc(b1)}</strong> and <strong>${esc(b2)}</strong>.`
              });
            } else {
              // 2. 15-minute gap check
              const startLater = Math.max(t1.start, t2.start);
              const endEarlier = Math.min(t1.end, t2.end);
              // Wait, if they do not overlap, gap is:
              const gap = startLater - endEarlier;
              if (gap >= 0 && gap < 15) {
                const roleType = isLeadConflict ? 'Shift Lead' : 'Barista';
                conflicts.push({
                  type: 'Handoff Gap',
                  msg: `<strong>Handoff Warning (${roleType}):</strong> <strong>${esc(emp1.name)}</strong> and <strong>${esc(emp2.name)}</strong> breaks are too close (only <strong>${gap} mins</strong> gap: ${esc(b1)} & ${esc(b2)}). A 15-min gap is recommended.`
                });
              }
            }
          });
        });
      }
    }

    if (conflicts.length > 0) {
      conflicts.forEach(c => {
        alertsContainer.innerHTML += `
          <div class="break-conflict-box">
            <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
            <span>${c.msg}</span>
          </div>
        `;
      });
    } else {
      alertsContainer.innerHTML = `
        <div class="operational-rules-alert" style="background:rgba(16, 185, 129, 0.05); border-color:rgba(16, 185, 129, 0.15);">
          <div class="alert-pill" style="color:var(--accent-emerald);">
            <span class="pill-dot" style="background-color:var(--accent-emerald); box-shadow:0 0 8px var(--accent-emerald);"></span>
            <strong>Continuous Coverage Confirmed:</strong> No break overlaps or handoff conflicts detected for critical roles.
          </div>
        </div>
      `;
    }
  }

  // Backup of the last draft state, so destructive actions can be undone
  let lastDraftBackup = null;

  function backupDraft() {
    lastDraftBackup = {
      draft: JSON.parse(JSON.stringify(state.draft)),
      customBreaks: JSON.parse(JSON.stringify(state.customBreaks))
    };
  }

  function restoreDraftBackup() {
    if (!lastDraftBackup) {
      showToast('Nothing to restore yet.', 'info');
      return;
    }
    const current = {
      draft: JSON.parse(JSON.stringify(state.draft)),
      customBreaks: JSON.parse(JSON.stringify(state.customBreaks))
    };
    state.draft = lastDraftBackup.draft;
    state.customBreaks = lastDraftBackup.customBreaks;
    lastDraftBackup = current; // allow toggling back
    hideRecommendations = false;
    resetChatSession();
    saveState();
    renderTimetableGrid();
    updateEmployeeList();
    renderBreaksPlanner();
    showToast('Previous draft restored.', 'success');
  }

  const btnRestoreDraft = document.getElementById('btn-restore-draft');
  if (btnRestoreDraft) {
    btnRestoreDraft.addEventListener('click', restoreDraftBackup);
  }

  document.getElementById('btn-reset-draft').addEventListener('click', () => {
    if (!confirm('Reset the entire draft schedule and all break customizations? You can undo this with "Restore Previous".')) return;
    backupDraft();
    state.draft = {};
    state.customBreaks = {};
    hideRecommendations = false;
    resetChatSession();
    const rationalePanel = document.getElementById('ai-rationale-panel');
    if (rationalePanel) rationalePanel.style.display = 'none';
    saveState();
    renderTimetableGrid();
    updateEmployeeList();
    renderBreaksPlanner();
    showToast('Draft schedule and breaks reset. Use "Restore Previous" to undo.', 'info');
  });

  document.getElementById('btn-generate-draft').addEventListener('click', () => {
    backupDraft();
    hideRecommendations = false;
    resetChatSession();
    generateMockTimetable();
    renderBreaksPlanner();
  });

  document.getElementById('btn-print-timetable').addEventListener('click', () => {
    window.print();
  });

  // creditStat: when true, a STAT holiday day is credited as 8 paid hours
  // toward weekly guarantees (stat pay), even though it adds 0 scheduled hours.
  function getEmployeeWeeklyHours(empId, weekNum, creditStat = false) {
    let total = 0;
    const startIndex = weekNum === 1 ? 0 : 7;
    const endIndex = weekNum === 1 ? 7 : 14;

    for (let i = startIndex; i < endIndex; i++) {
      const dayKey = DAYS[i];
      const currentShift = (state.draft[empId] && state.draft[empId][dayKey]) || 'OFF';
      if (creditStat && currentShift === 'STAT') {
        total += 8;
      } else {
        total += calculateHoursFromRange(currentShift);
      }
    }
    return total;
  }

  // Count approved time-off days for an employee within a given week
  function getTimeoffDaysInWeek(empId, weekNum) {
    const startIndex = weekNum === 1 ? 0 : 7;
    const endIndex = weekNum === 1 ? 7 : 14;
    let count = 0;
    for (let i = startIndex; i < endIndex; i++) {
      const dateStr = getDateStringForDayKey(DAYS[i]);
      if (state.timeoffs.some(to => to.employeeId === empId && to.date === dateStr)) count++;
    }
    return count;
  }

  function checkCollision(empId, dayKey) {
    for (let otherEmp of state.employees) {
      if (otherEmp.id === empId) continue;
      if (state.draft[otherEmp.id] && state.draft[otherEmp.id][dayKey] !== 'OFF') {
        const collisionExists = state.collisions.some(c => 
          (c.emp1Id === empId && c.emp2Id === otherEmp.id) || 
          (c.emp2Id === empId && c.emp1Id === otherEmp.id)
        );
        if (collisionExists) return true;
      }
    }
    return false;
  }

  // Lead shifts need the Shift Lead role; kitchen prep needs Kitchen; barista shifts need Barista or Shift Lead
  function canWorkShift(emp, shiftCode) {
    const roles = emp.roles || [];
    if (shiftCode === 'OL' || shiftCode === 'CLD') return roles.includes('Shift Lead');
    if (shiftCode === 'PR') return roles.includes('Kitchen');
    if (['BAR', 'BS', 'CB', 'MID', 'E'].includes(shiftCode)) return roles.includes('Barista') || roles.includes('Shift Lead');
    return true;
  }

  // The greedy pass is order-sensitive, so try several shuffles and keep the draft with the fewest rule issues.
  function generateMockTimetable() {
    if (state.employees.length === 0) {
      showToast('Please add employees before generating a schedule.', 'error');
      return;
    }
    let best = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const hours = generateMockTimetableOnce();
      const issues = (generateScheduleRecommendations() || []).length;
      if (!best || issues < best.issues) best = { issues, hours, draft: JSON.parse(JSON.stringify(state.draft)) };
      if (issues === 0) break;
    }
    state.draft = best.draft;
    state.customBreaks = {};
    saveState();
    renderTimetableGrid();
    updateEmployeeList();
    const violations = generateScheduleRecommendations() || [];
    const targetLimit = state.targetHours;
    if (violations.length > 0) {
      showToast(
        `Draft generated with ${best.hours} / ${targetLimit} hrs, but ${violations.length} rule issue(s) need review.`,
        'error',
        { label: 'Review Issues', onClick: goToCompliancePanel }
      );
    } else {
      showToast(`Draft generated (${best.hours} / ${targetLimit} hours). All hard rules satisfied.`, 'success');
    }
  }

  function generateMockTimetableOnce() {
    if (state.employees.length === 0) {
      showToast('Please add employees before generating a schedule.', 'error');
      return;
    }

    const rationalePanel = document.getElementById('ai-rationale-panel');
    if (rationalePanel) rationalePanel.style.display = 'none';

    state.draft = {};
    state.customBreaks = {};
    state.employees.forEach(emp => {
      state.draft[emp.id] = {};
      DAYS.forEach(dayKey => {
        state.draft[emp.id][dayKey] = 'OFF';
      });
    });

    let totalMockHours = 0;
    const targetLimit = state.targetHours;

    const shiftsToSchedule = [
      { code: 'OL', label: 'Opening Lead' },
      { code: 'CLD', label: 'Closing Lead' },
      { code: 'PR', label: 'Kitchen Prep' },
      { code: 'BAR', label: 'Barista Day' },
      { code: 'CB', label: 'Closing Barista' },
      { code: 'BS', label: 'Barista Lunch Cover' }
    ];

    const shiftDemands = [];
    DAYS.forEach(dayKey => {
      shiftsToSchedule.forEach(demand => {
        shiftDemands.push({
          dayKey: dayKey,
          shiftCode: demand.code
        });
      });
    });
    // Weekends are busier: a second day barista on Fri, Sat and Sun.
    ['Fri', 'Sat', 'Sun'].forEach(dayKey => shiftDemands.push({ dayKey, shiftCode: 'BAR' }));

    // Sort demands by hours descending to schedule 8h shifts first across all days
    shiftDemands.forEach(d => { d.r = Math.random(); });
    shiftDemands.sort((a, b) => (SHIFT_TYPES[b.shiftCode].hours - SHIFT_TYPES[a.shiftCode].hours) || (a.r - b.r));

    const unassignedDemands = [];
    
    // Pass 1: Only schedule to help Full-time and Part-time employees reach their contract minimum
    // We do NOT strictly reject candidates with collisions here, but we sort them to prefer no collision.
    for (let demand of shiftDemands) {
      const { dayKey, shiftCode } = demand;
      const shiftHours = SHIFT_TYPES[shiftCode].hours;

      const candidates = state.employees.filter(emp => {
        if (!isGuaranteedType(emp)) return false;
        if (!canWorkShift(emp, shiftCode)) return false;

        // Contracted staff work 8-hour shifts to reach their minimum
        if (shiftHours !== 8) return false;

        const guaranteeLimit = contractOf(emp).min;
        const isWeek1 = DAYS.indexOf(dayKey) < 7;
        const week = isWeek1 ? 1 : 2;
        const weekHours = getEmployeeWeeklyHours(emp.id, week);
        if (weekHours + shiftHours > guaranteeLimit) return false;

        if (!isEmployeeAvailableForShift(emp, dayKey, shiftCode)) return false;
        if (state.draft[emp.id][dayKey] !== 'OFF') return false;

        // Separation rules are HARD constraints:
        // enforce strictly in Pass 1 too. Unmet guarantees are surfaced by
        // the post-generation audit instead of silently breaking separation.
        if (checkCollision(emp.id, dayKey)) return false;

        // Minimum rest between shifts (no close -> early open under 8h)
        if (violatesMinRest(emp.id, dayKey, shiftCode)) return false;

        return true;
      });

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const limitA = contractOf(a).min;
          const limitB = contractOf(b).min;
          const isWeek1 = DAYS.indexOf(dayKey) < 7;
          const week = isWeek1 ? 1 : 2;
          const hoursA = getEmployeeWeeklyHours(a.id, week);
          const hoursB = getEmployeeWeeklyHours(b.id, week);
          const defA = limitA - hoursA;
          const defB = limitB - hoursB;
          if (defA !== defB) return defB - defA;

          // If deficiency is equal, prioritize NO collision
          const colA = checkCollision(a.id, dayKey) ? 1 : 0;
          const colB = checkCollision(b.id, dayKey) ? 1 : 0;
          if (colA !== colB) return colA - colB;
          
          const totalA = calculateAssignedHoursForEmployee(a.id);
          const totalB = calculateAssignedHoursForEmployee(b.id);
          if (totalA !== totalB) return totalA - totalB;

          if (b.reliability !== a.reliability) return b.reliability - a.reliability;
          return Math.random() - 0.5;
        });

        const selectedEmp = candidates[0];
        state.draft[selectedEmp.id][dayKey] = shiftCode;
        totalMockHours += shiftHours;
      } else {
        unassignedDemands.push(demand);
      }
    }

    // Pass 2: Schedule remaining demands to any employee up to their contract maximum, respecting the budget
    // Here we STRICTLY enforce collision rules to avoid unnecessary conflicts.
    for (let demand of unassignedDemands) {
      const { dayKey, shiftCode } = demand;
      const shiftHours = SHIFT_TYPES[shiftCode].hours;

      if (totalMockHours + shiftHours > targetLimit) continue;

      const candidates = state.employees.filter(emp => {
        const isWeek1 = DAYS.indexOf(dayKey) < 7;
        const week = isWeek1 ? 1 : 2;
        const weekHours = getEmployeeWeeklyHours(emp.id, week);
        if (weekHours + shiftHours > contractOf(emp).max) return false;
        if (!canWorkShift(emp, shiftCode)) return false;

        if (!isEmployeeAvailableForShift(emp, dayKey, shiftCode)) return false;
        if (state.draft[emp.id][dayKey] !== 'OFF') return false;

        // Enforce collision strictly in Pass 2
        if (checkCollision(emp.id, dayKey)) return false;

        // Minimum rest between shifts
        if (violatesMinRest(emp.id, dayKey, shiftCode)) return false;

        return true;
      });

      if (candidates.length === 0) continue;

      candidates.sort((a, b) => {
        const isA_Guaranteed = isGuaranteedType(a);
        const isB_Guaranteed = isGuaranteedType(b);
        if (isA_Guaranteed !== isB_Guaranteed) {
          return isA_Guaranteed ? -1 : 1;
        }

        const totalA = calculateAssignedHoursForEmployee(a.id);
        const totalB = calculateAssignedHoursForEmployee(b.id);
        if (totalA !== totalB) return totalA - totalB;

        if (b.reliability !== a.reliability) return b.reliability - a.reliability;
        return Math.random() - 0.5;
      });

      const selectedEmp = candidates[0];
      state.draft[selectedEmp.id][dayKey] = shiftCode;
      totalMockHours += shiftHours;
    }

    state.employees.forEach(emp => {
      DAYS.forEach(dayKey => {
        if (state.holidays.includes(dayKey) && state.draft[emp.id][dayKey] === 'OFF') {
          state.draft[emp.id][dayKey] = 'STAT';
        }
      });
    });

    return totalMockHours;
  }

  // showToast(message, type, action)
  // action (optional): { label: 'Review Issues', onClick: fn } renders a
  // button inside the toast; clicking it runs onClick and dismisses the toast.
  function showToast(message, type = 'info', action = null) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    const ICONS = {
      info: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>',
      success: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm-2 15l-5-5 1.4-1.4 3.6 3.6 7.6-7.6L19 8l-9 9z"/>',
      error: '<path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>'
    };
    const icon = `<svg class="toast-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[type] || ICONS.info}</svg>`;

    toast.innerHTML = `<span>${icon}</span> <span>${esc(message)}</span>`;

    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.className = 'toast-action-btn';
      btn.innerText = action.label;
      btn.addEventListener('click', () => {
        action.onClick();
        toast.remove();
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);

    // Errors stay visible longer; toasts with an action longer still
    let duration = (type === 'error' || type === 'warning') ? 9000 : 4000;
    if (action) duration = 15000;
    setTimeout(() => {
      toast.style.animation = 'slideIn 0.3s reverse forwards';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // Navigate to the compliance panel on the Schedule Board and highlight it
  function goToCompliancePanel() {
    const timetableNav = document.querySelector('.nav-menu .nav-item[data-tab="timetable"]');
    if (timetableNav && !timetableNav.classList.contains('active')) {
      timetableNav.click();
    }
    const recsBox = document.getElementById('chat-recommendations-box');
    if (!recsBox) return;
    // Panel may be hidden if user cleared it — re-run the audit to repopulate
    if (recsBox.style.display === 'none') {
      hideRecommendations = false;
      generateScheduleRecommendations();
    }
    recsBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    recsBox.classList.remove('flash-highlight');
    void recsBox.offsetWidth; // restart animation
    recsBox.classList.add('flash-highlight');
    setTimeout(() => recsBox.classList.remove('flash-highlight'), 2600);
  }

  // --- DIRECT GOOGLE GEMINI API SCHEDULER ---
  function initGeminiAPIScheduler() {
    const providerSelect = document.getElementById('ai-provider-select');
    const apiKeyInput = document.getElementById('gemini-api-key');
    const saveKeyChk = document.getElementById('save-api-key-chk');
    const modelSelect = document.getElementById('gemini-model-select');
    const generateBtn = document.getElementById('btn-generate-gemini-api');
    const statusContainer = document.getElementById('gemini-status-message');
    const statusText = document.getElementById('gemini-status-text');

    if (!apiKeyInput || !saveKeyChk || !modelSelect || !generateBtn || !statusContainer || !statusText) return;

    const providerModels = {
      free: [
        { value: 'free', label: 'Gemini Flash (hosted)' }
      ],
      gemini: [
        { value: 'gemini-flash-low', label: 'Gemini 3.5 Flash (Precise, low temp)' },
        { value: 'gemini-flash-med', label: 'Gemini 3.5 Flash (Balanced)' },
        { value: 'gemini-pro-high', label: 'Gemini 3.1 Pro (Most capable)' }
      ],
      claude: [
        { value: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 (Recommended)' },
        { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Fast)' },
        { value: 'claude-opus-4-1', label: 'Claude Opus 4.1 (Expert)' }
      ],
      openai: [
        { value: 'gpt-4o', label: 'GPT-4o (Recommended)' },
        { value: 'gpt-4o-mini', label: 'GPT-4o mini (Fast)' },
        { value: 'o1-mini', label: 'o1-mini (Reasoning)' }
      ]
    };

    const keyLabel = document.querySelector('label[for="gemini-api-key"]');
    const apiNoteText = document.querySelector('.alert-info');

    function updateProviderUI() {
      if (!providerSelect) return;
      const provider = providerSelect.value;
      
      const keyGroup = apiKeyInput.closest('.form-group');
      const modelGroup = modelSelect.closest('.form-group');
      if (keyGroup) keyGroup.style.display = provider === 'free' ? 'none' : '';
      if (modelGroup) modelGroup.style.display = provider === 'free' ? 'none' : '';
      if (provider === 'free') {
        if (apiNoteText) {
          apiNoteText.innerHTML = `<strong>One free AI draft per visitor each week.</strong> The roster on this page (fictional names only) is sent to Google's Gemini API through this site, which keeps no copy. To enforce the limit, a one-way hash of your IP address is kept for 7 days. After that, choose your own provider and key.`;
        }
        generateBtn.innerHTML = `Generate Free AI Draft`;
      } else if (provider === 'gemini') {
        if (keyLabel) keyLabel.innerText = 'Gemini API Key';
        apiKeyInput.placeholder = 'Enter your AIzaSy... API key';
        if (apiNoteText) {
          apiNoteText.innerHTML = `<strong>Note:</strong> Your key is sent directly to Google's API server. It is never sent to any third-party servers. Get a free API key from Google AI Studio.`;
        }
        generateBtn.innerHTML = `
          <svg class="btn-icon" viewBox="0 0 24 24" style="fill: currentColor; width: 18px; height: 18px;"><path d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7zm2.85 11.1l-.85.6V16h-4v-2.3l-.85-.6C8.74 12.16 8 10.66 8 9c0-2.21 1.79-4 4-4s4 1.79 4 4c0 1.66-.74 3.16-2.15 4.1z"/></svg>
          Generate Timetable with Gemini
        `;
      } else if (provider === 'claude') {
        if (keyLabel) keyLabel.innerText = 'Claude API Key';
        apiKeyInput.placeholder = 'Enter your sk-ant-... API key';
        if (apiNoteText) {
          apiNoteText.innerHTML = `<strong>Note:</strong> Your key is sent directly to Anthropic's API server. Client-side requests may require bypassing CORS in your browser. Get an API key from Anthropic Console.`;
        }
        generateBtn.innerHTML = `
          <svg class="btn-icon" viewBox="0 0 24 24" style="fill: currentColor; width: 18px; height: 18px;"><path d="M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"/></svg>
          Generate Timetable with Claude
        `;
      } else if (provider === 'openai') {
        if (keyLabel) keyLabel.innerText = 'OpenAI API Key';
        apiKeyInput.placeholder = 'Enter your sk-... API key';
        if (apiNoteText) {
          apiNoteText.innerHTML = `<strong>Note:</strong> Your key is sent directly to OpenAI's API server. It is never sent to any third-party servers. Get an API key from OpenAI Platform.`;
        }
        generateBtn.innerHTML = `
          <svg class="btn-icon" viewBox="0 0 24 24" style="fill: currentColor; width: 18px; height: 18px;"><path d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7zm2.85 11.1l-.85.6V16h-4v-2.3l-.85-.6C8.74 12.16 8 10.66 8 9c0-2.21 1.79-4 4-4s4 1.79 4 4c0 1.66-.74 3.16-2.15 4.1z"/></svg>
          Generate Timetable with OpenAI
        `;
      }
      
      modelSelect.innerHTML = '';
      const models = providerModels[provider] || [];
      models.forEach(m => {
        modelSelect.innerHTML += `<option value="${m.value}">${m.label}</option>`;
      });
      
      const key = localStorage.getItem(`${provider}_api_key`) || '';
      apiKeyInput.value = key;
      saveKeyChk.checked = !!key;
    }

    if (providerSelect) {
      providerSelect.addEventListener('change', updateProviderUI);
      const savedProvider = localStorage.getItem('active_ai_provider') || 'free';
      providerSelect.value = savedProvider;
      updateProviderUI();
    } else {
      const savedKey = localStorage.getItem('gemini_api_key');
      if (savedKey) {
        apiKeyInput.value = savedKey;
        saveKeyChk.checked = true;
      }
    }

    function processScheduledJSON(parsedJSON) {
      const scheduleArray = parsedJSON.schedule;
      if (!Array.isArray(scheduleArray)) {
        throw new Error('Invalid JSON structure: schedule must be an array.');
      }

      statusText.innerText = 'Validating AI schedule...';

      // Build and validate the new draft FIRST — do not touch the existing
      // draft until we know the AI response is usable.
      const newDraft = {};
      state.employees.forEach(emp => {
        newDraft[emp.id] = {};
        DAYS.forEach(day => {
          newDraft[emp.id][day] = 'OFF';
        });
      });

      let appliedCount = 0;
      const skipped = [];

      scheduleArray.forEach(item => {
        const empId = item.employeeId !== undefined ? String(item.employeeId).trim() : '';
        const shifts = item.shifts;
        // Fallback: match by name if the model mangled the ID
        let targetId = empId && newDraft[empId] ? empId : null;
        if (!targetId && item.employeeName) {
          const byName = state.employees.find(e => e.name.toLowerCase() === String(item.employeeName).trim().toLowerCase());
          if (byName) targetId = byName.id;
        }
        if (!targetId || !Array.isArray(shifts)) {
          skipped.push(item.employeeName || empId || 'unknown employee');
          return;
        }
        shifts.forEach(s => {
          if (!s.day || !s.shiftCode) return;
          const day = String(s.day).trim();
          const shiftCode = String(s.shiftCode).trim();
          if (!DAYS.includes(day)) return;
          // Accept only known shift codes or a parseable custom time range
          const isKnown = SHIFT_TYPES[shiftCode] !== undefined;
          const isValidCustom = !isKnown && parseTimeRangeToMinutes(shiftCode) !== null;
          if (!isKnown && !isValidCustom) return;
          newDraft[targetId][day] = shiftCode;
          if (shiftCode !== 'OFF') appliedCount++;
        });
      });

      if (appliedCount === 0) {
        throw new Error('AI response contained no valid shift assignments. Your existing draft was left untouched.');
      }

      statusText.innerText = 'Updating schedule board...';
      backupDraft(); // allow "Restore Previous" to undo the AI overwrite
      state.draft = newDraft;
      state.customBreaks = {};

      if (skipped.length > 0) {
        showToast(`Note: could not match ${skipped.length} employee entr(ies) from the AI response: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''}`, 'error');
      }

      // Update AI Rationale panel
      const rationalePanel = document.getElementById('ai-rationale-panel');
      const rationaleText = document.getElementById('ai-rationale-text');
      if (rationalePanel && rationaleText) {
        if (parsedJSON.reasoning) {
          rationaleText.innerText = parsedJSON.reasoning;
          rationalePanel.style.display = 'block';
        } else {
          rationaleText.innerText = '';
          rationalePanel.style.display = 'none';
        }
      }

      updateUI();
      renderTimetableGrid();
      renderBreaksPlanner();

      const aiViolations = generateScheduleRecommendations() || [];
      if (aiViolations.length > 0) {
        showToast(
          `AI schedule applied, but ${aiViolations.length} rule issue(s) need review.`,
          'error',
          { label: 'Review Issues', onClick: goToCompliancePanel }
        );
      } else {
        showToast('Schedule successfully created! All hard rules satisfied.', 'success');
      }
    }

    generateBtn.addEventListener('click', async () => {
      const provider = providerSelect ? providerSelect.value : 'gemini';
      const apiKey = apiKeyInput.value.trim();
      const model = modelSelect.value;

      if (!apiKey && provider !== 'free') {
        showToast(`Please enter your ${provider === 'gemini' ? 'Gemini' : provider === 'openai' ? 'OpenAI' : 'Claude'} API Key first.`, 'error');
        apiKeyInput.focus();
        return;
      }

      if (state.employees.length === 0) {
        showToast('Roster is empty. Please add employees first.', 'error');
        return;
      }

      if (provider === 'free') {
        // nothing to save
      } else if (saveKeyChk.checked) {
        localStorage.setItem(`${provider}_api_key`, apiKey);
        if (providerSelect) {
          localStorage.setItem('active_ai_provider', provider);
        }
      } else {
        localStorage.removeItem(`${provider}_api_key`);
      }

      compileMasterPrompt();
      const promptContent = document.getElementById('compiled-prompt-text').value;

      statusContainer.style.display = 'flex';
      statusText.innerText = 'Compiling roster and constraints...';
      generateBtn.disabled = true;

      const responseSchemaObj = {
        type: "OBJECT",
        properties: {
          schedule: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                employeeId: {
                  type: "STRING",
                  description: "The unique ID (employee number) of the employee."
                },
                employeeName: {
                  type: "STRING",
                  description: "The name of the employee."
                },
                shifts: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      day: {
                        type: "STRING",
                        description: "The day of the schedule, exactly one of: Sun, Mon, Tue, Wed, Thu, Fri, Sat."
                      },
                      shiftCode: {
                        type: "STRING",
                        description: "The scheduled shift code: PR, OL, CLD, BAR, MID, E, BS, CB, STAT, or OFF (or a custom range like '09:00 AM - 05:30 PM')."
                      }
                    },
                    required: ["day", "shiftCode"]
                  }
                }
              },
              required: ["employeeId", "shifts"]
            }
          },
          reasoning: {
            type: "STRING",
            description: "A detailed explanation of the scheduling decisions made, explaining the 'why' (e.g. why hours/shifts were assigned, how guaranteed hours per employment type were satisfied, how soft preferences were balanced, and any specific choices made due to conflicts or availability limitations)."
          }
        },
        required: ["schedule", "reasoning"]
      };

      try {
        if (provider === 'free') {
          statusText.innerText = 'Asking Gemini for a draft (about 20-60 seconds)...';
          const response = await fetch('/api/shiftflow-draft', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: promptContent })
          });
          const data = await response.json().catch(() => ({}));
          if (response.status === 429) {
            const when = data.nextAt ? new Date(data.nextAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : 'next week';
            if (providerSelect) { providerSelect.value = 'gemini'; updateProviderUI(); }
            throw new Error(`You've used this week's free AI draft. You can get another on ${when}, or use your own API key now.`);
          }
          if (!response.ok || !data.text) {
            throw new Error(data.error || 'The free draft service is unavailable right now. Try again later or use your own API key.');
          }
          statusText.innerText = 'Parsing JSON schedule result...';
          processScheduledJSON(JSON.parse(data.text));
          showToast('Free AI draft applied. Check the compliance panel for anything it missed.', 'success');
        } else if (provider === 'gemini') {
          // Gemini 2.5 is deprecated (shutdown ~Oct 2026) — use the 3.x tier.
          let apiModel = 'gemini-3.5-flash';
          let temp = 0.7;
          if (model === 'gemini-flash-low') {
            temp = 0.2;
          } else if (model === 'gemini-flash-med') {
            temp = 0.7;
          } else if (model === 'gemini-pro-high') {
            apiModel = 'gemini-3.1-pro-preview';
            temp = 0.4;
          }

          statusText.innerText = `Calling Google Gemini API (${apiModel})...`;
          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${apiModel}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${promptContent}\n\nPlease generate content exactly matching the required JSON schema output (which includes both the "schedule" array and the detailed "reasoning" explanation string).` }] }],
              generationConfig: {
                responseMimeType: "application/json",
                responseSchema: responseSchemaObj,
                temperature: temp
              }
            })
          });

          if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            const errMsg = (errData.error && errData.error.message) || `HTTP error ${response.status}`;
            throw new Error(errMsg);
          }

          statusText.innerText = 'Parsing JSON schedule result...';
          const resData = await response.json();
          const textResponse = resData.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!textResponse) {
            throw new Error('No candidate content returned from model.');
          }

          const parsedJSON = JSON.parse(textResponse);
          processScheduledJSON(parsedJSON);
          showToast('Schedule successfully created using Google Gemini API!', 'success');

        } else if (provider === 'openai') {
          statusText.innerText = `Calling OpenAI API (${model})...`;
          const response = await fetch(`https://api.openai.com/v1/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model: model,
              messages: [
                {
                  role: 'system',
                  content: 'You are an expert AI café scheduling optimizer. You must return only a valid JSON object matching the requested schema. Do not output markdown code blocks or any other explanation, only the raw JSON.'
                },
                {
                  role: 'user',
                  content: `${promptContent}\n\nYou must output a JSON object containing the "schedule" array and a "reasoning" string. Each item in the "schedule" array has "employeeId", "employeeName", and a "shifts" array of {"day", "shiftCode"} objects. The "reasoning" string must contain a detailed explanation of the scheduling decisions made, including how budget was met, how guarantees were satisfied, how soft preferences were handled, and any specific choices made due to conflicts or availability limitations. Example format:\n{"schedule": [{"employeeId": "1001", "employeeName": "Ava Brooks", "shifts": [{"day": "Mon", "shiftCode": "OL"}]}], "reasoning": "Ava Brooks was given opening shifts because..."}`
                }
              ],
              response_format: { type: "json_object" }
            })
          });

          if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            const errMsg = (errData.error && errData.error.message) || `HTTP error ${response.status}`;
            throw new Error(errMsg);
          }

          statusText.innerText = 'Parsing JSON schedule result...';
          const resData = await response.json();
          const textResponse = resData.choices?.[0]?.message?.content;
          if (!textResponse) {
            throw new Error('No content returned from OpenAI model.');
          }

          const parsedJSON = JSON.parse(textResponse);
          processScheduledJSON(parsedJSON);
          showToast('Schedule successfully created using OpenAI API!', 'success');

        } else if (provider === 'claude') {
          statusText.innerText = `Calling Anthropic Claude API (${model})...`;
          const response = await fetch(`https://api.anthropic.com/v1/messages`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-api-key': apiKey,
              'anthropic-version': '2023-06-01',
              'anthropic-dangerous-direct-browser-access': 'true'
            },
            body: JSON.stringify({
              model: model,
              max_tokens: 4000,
              system: 'You are an expert AI café scheduling optimizer. You must output only a valid JSON object matching the requested schema. Return the JSON object directly. Do not include markdown code blocks, intro, or outro text.',
              messages: [
                {
                  role: 'user',
                  content: `${promptContent}\n\nYou must output a JSON object containing the "schedule" array and a "reasoning" string. Each item in the "schedule" array has "employeeId", "employeeName", and a "shifts" array of {"day", "shiftCode"} objects. The "reasoning" string must contain a detailed explanation of the scheduling decisions made, including how budget was met, how guarantees were satisfied, how soft preferences were handled, and any specific choices made due to conflicts or availability limitations. Example format:\n{"schedule": [{"employeeId": "1001", "employeeName": "Ava Brooks", "shifts": [{"day": "Mon", "shiftCode": "OL"}]}], "reasoning": "Ava Brooks was given opening shifts because..."}`
                }
              ]
            })
          });

          if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            const errMsg = (errData.error && errData.error.message) || `HTTP error ${response.status}`;
            throw new Error(errMsg);
          }

          statusText.innerText = 'Parsing JSON schedule result...';
          const resData = await response.json();
          const textResponse = resData.content?.[0]?.text;
          if (!textResponse) {
            throw new Error('No content returned from Claude model.');
          }

          let cleanText = textResponse.trim();
          if (cleanText.startsWith('```json')) {
            cleanText = cleanText.substring(7);
          }
          if (cleanText.startsWith('```')) {
            cleanText = cleanText.substring(3);
          }
          if (cleanText.endsWith('```')) {
            cleanText = cleanText.substring(0, cleanText.length - 3);
          }
          cleanText = cleanText.trim();

          const parsedJSON = JSON.parse(cleanText);
          processScheduledJSON(parsedJSON);
          showToast('Schedule successfully created using Anthropic Claude API!', 'success');
        }

      } catch (error) {
        console.error('API Error:', error);
        showToast(provider === 'free' ? error.message : `API Error: ${error.message}`, 'error');
      } finally {
        statusContainer.style.display = 'none';
        generateBtn.disabled = false;
      }
    });
  }

  let hideRecommendations = false;

  function generateScheduleRecommendations() {
    const recsList = document.getElementById('chat-recs-list');
    const recsBox = document.getElementById('chat-recommendations-box');
    if (!recsList || !recsBox) return;

    if (hideRecommendations) {
      recsBox.style.display = 'none';
      return;
    }

    const recs = [];

    // 1. Budget check
    let totalScheduledHours = 0;
    state.employees.forEach(emp => {
      totalScheduledHours += calculateAssignedHoursForEmployee(emp.id);
    });

    if (totalScheduledHours > state.targetHours) {
      recs.push(`Total hours scheduled (${totalScheduledHours} hrs) exceeds the weekly budget (${state.targetHours} hrs).`);
    }

    // 2. Guarantees & Hard Hours Check
    // STAT days are credited as 8 paid hours toward guarantees; weeks with
    // approved time-off are flagged as notes rather than hard violations.
    state.employees.forEach(emp => {
      [1].forEach(weekNum => {
        const w = getEmployeeWeeklyHours(emp.id, weekNum, true);
        const timeoffDays = getTimeoffDaysInWeek(emp.id, weekNum);
        const timeoffNote = timeoffDays > 0 ? ` Note: has ${timeoffDays} approved time-off day(s) this week.` : '';
        const c = contractOf(emp), t = emp.employmentType;
        if (w > c.max) {
          recs.push(`${emp.name} (${t}) has ${w} hrs (Hard rule: maximum is ${c.max} hrs).`);
        } else if (w < c.min && timeoffDays === 0) {
          recs.push(`${emp.name} (${t}) has ${w} hrs (Hard rule: ${c.min === c.max ? `must be exactly ${c.min}` : `minimum is ${c.min}`} hrs).`);
        } else if (w < c.min && timeoffDays > 0 && w + timeoffDays * 8 < c.min) {
          recs.push(`${emp.name} (${t}) has ${w} hrs, below ${c.min} even accounting for time off.${timeoffNote}`);
        }
      });
    });

    function typeLabel(type) { return contractOf(type).label; }

    // 3. Availability check & Time-Off check
    state.employees.forEach(emp => {
      DAYS.forEach(dayKey => {
        const shiftCode = (state.draft[emp.id] && state.draft[emp.id][dayKey]) || 'OFF';
        if (shiftCode === 'OFF') return;

        const availType = getAvailForDay(emp, dayKey);

        if (availType === 'Not Available') {
          recs.push(`${emp.name} is scheduled for ${shiftCode} on ${dayKey} but is marked Not Available.`);
        } else if (availType !== 'All Day') {
          const shiftParsed = getShiftParsedRange(shiftCode, dayKey.includes('Sun'));
          const availParsed = getAvailabilityMinutes(availType);
          if (shiftParsed && availParsed) {
            if (shiftParsed.start < availParsed.start || shiftParsed.end > availParsed.end) {
              recs.push(`${emp.name} is scheduled ${shiftCode} on ${dayKey} which is outside availability (${availType}).`);
            }
          }
        }

        const targetDate = getDateStringForDayKey(dayKey);
        const hasTimeoff = state.timeoffs.find(to => to.employeeId === emp.id && to.date === targetDate);
        if (hasTimeoff) {
          recs.push(`${emp.name} is scheduled on ${dayKey} but has a logged Time-Off Request (${hasTimeoff.reason || 'No reason'}).`);
        }
      });
    });

    // 3.5 Minimum rest check (anti-clopening): 8h between shift end and next start
    state.employees.forEach(emp => {
      for (let i = 0; i < DAYS.length - 1; i++) {
        const dayA = DAYS[i];
        const dayB = DAYS[i + 1];
        const shiftA = (state.draft[emp.id] && state.draft[emp.id][dayA]) || 'OFF';
        const shiftB = (state.draft[emp.id] && state.draft[emp.id][dayB]) || 'OFF';
        const gap = getRestGapMinutes(shiftA, dayA, shiftB, dayB);
        if (gap !== null && gap < MIN_REST_MINUTES) {
          recs.push(`${emp.name} has only ${Math.round(gap / 6) / 10}h rest between ${dayA} (${shiftA}) and ${dayB} (${shiftB}) — minimum is ${MIN_REST_MINUTES / 60}h.`);
        }
      }
    });

    // 3.75 Lead coverage: every day needs an opening and a closing Shift Lead
    DAYS.forEach(dayKey => {
      const codes = state.employees.map(e => (state.draft[e.id] && state.draft[e.id][dayKey]) || 'OFF');
      if (!codes.includes('OL')) recs.push(`No Opening Lead (OL) scheduled on ${dayKey}.`);
      if (!codes.includes('CLD')) recs.push(`No Closing Lead (CLD) scheduled on ${dayKey}.`);
      state.employees.forEach(e => {
        const c = (state.draft[e.id] && state.draft[e.id][dayKey]) || 'OFF';
        if (SHIFT_TYPES[c] && SHIFT_TYPES[c].anchor && !canWorkShift(e, c)) recs.push(`${e.name} is on ${SHIFT_TYPES[c].name} on ${dayKey} without the role for it.`);
      });
    });

    // 4. Separation check
    DAYS.forEach(dayKey => {
      state.collisions.forEach(col => {
        const emp1 = state.employees.find(e => e.id === col.emp1Id);
        const emp2 = state.employees.find(e => e.id === col.emp2Id);
        if (!emp1 || !emp2) return;

        const shift1 = (state.draft[emp1.id] && state.draft[emp1.id][dayKey]) || 'OFF';
        const shift2 = (state.draft[emp2.id] && state.draft[emp2.id][dayKey]) || 'OFF';

        if (shift1 !== 'OFF' && shift2 !== 'OFF') {
          recs.push(`Separation violation: ${emp1.name} & ${emp2.name} scheduled together on ${dayKey} (${col.reason || 'conflict'}).`);
        }
      });
    });

    // Update recommendations UI
    if (recs.length > 0) {
      recsList.innerHTML = '';
      recs.forEach(r => {
        const li = document.createElement('li');
        li.innerText = r;
        recsList.appendChild(li);
      });
      recsBox.style.display = 'flex';
    } else {
      recsBox.style.display = 'none';
    }
    return recs;
  }

  function getShiftParsedRange(shiftCode, isSunday) {
    const shiftRangeStr = SHIFT_TYPES[shiftCode] ? getPresetTimeRange(shiftCode, isSunday) : shiftCode;
    return parseTimeRangeToMinutes(shiftRangeStr);
  }

  // (The schedule assistant chat is not part of the public demo.)
  function updateChatStatusIndicator() {}
  function updateChatEmployeeSelect() {}
  function initScheduleAssistant() {}
  function resetChatSession() {}

  function renderHolidaySelector() {
    const grid = document.getElementById('holiday-select-grid');
    if (!grid) return;
    grid.innerHTML = '';
    
    DAYS.forEach(day => {
      const isHoliday = state.holidays.includes(day);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `holiday-cell-btn ${isHoliday ? 'selected' : ''}`;
      btn.innerText = day;
      btn.addEventListener('click', () => {
        if (state.holidays.includes(day)) {
          state.holidays = state.holidays.filter(d => d !== day);
        } else {
          state.holidays.push(day);
        }
        localStorage.setItem('shiftflow_demo_holidays', JSON.stringify(state.holidays));
        renderHolidaySelector();
        compileMasterPrompt();
      });
      grid.appendChild(btn);
    });
  }

  function initCustomAvailDialog() {
    const customAvailDialog = document.getElementById('custom-avail-dialog');
    const customAvailInput = document.getElementById('custom-avail-input');
    const customAvailCancelBtn = document.getElementById('custom-avail-cancel-btn');
    const customAvailSaveBtn = document.getElementById('custom-avail-save-btn');

    if (customAvailCancelBtn && customAvailDialog) {
      customAvailCancelBtn.addEventListener('click', () => {
        if (customAvailState) {
          customAvailState.selectEl.value = customAvailState.previousValue;
        }
        customAvailState = null;
        customAvailDialog.close();
      });
    }

    if (customAvailDialog) {
      customAvailDialog.addEventListener('close', () => {
        if (customAvailState) {
          customAvailState.selectEl.value = customAvailState.previousValue;
          customAvailState = null;
        }
      });
    }

    if (customAvailSaveBtn && customAvailDialog) {
      customAvailSaveBtn.addEventListener('click', () => {
        if (!customAvailState) return;
        const { empId, day, selectEl } = customAvailState;
        const customValue = customAvailInput.value.trim();
        
        const parsed = parseTimeRangeToMinutes(customValue);
        if (!parsed) {
          showToast('Invalid time range format. Please use "HH:MM AM/PM - HH:MM AM/PM" (e.g. 09:00 AM - 05:30 PM)', 'error');
          return;
        }
        
        const emp = state.employees.find(e => e.id === empId);
        if (emp) {
          if (!emp.weeklyAvailability.week1) {
            const legacyAvail = { ...emp.weeklyAvailability };
            emp.weeklyAvailability = {
              week1: legacyAvail
            };
          }
          const targetWeek = emp.weeklyAvailability.week1;
          targetWeek[day] = customValue;
          saveState();
          showToast(`Set custom availability for ${emp.name} on ${day} to ${customValue}`, 'success');
        }
        
        customAvailState = null;
        customAvailDialog.close();
        renderAvailabilityGrid();
      });
    }
  }

  function initCoverageFinder() {
    const covDaySelect = document.getElementById('cov-day-select');
    const covSickSelect = document.getElementById('cov-sick-emp-select');
    const covShiftSelect = document.getElementById('cov-shift-select');
    const covShiftWrapper = document.getElementById('cov-shift-wrapper');
    const findBtn = document.getElementById('btn-find-coverage');
    const resultsContainer = document.getElementById('coverage-results-container');
    const candidatesList = document.getElementById('coverage-candidates-list');

    if (!covDaySelect || !covSickSelect || !covShiftSelect || !findBtn || !resultsContainer || !candidatesList) return;

    function populateCovSelects() {
      const currentDayVal = covDaySelect.value;
      const currentSickVal = covSickSelect.value;

      covDaySelect.innerHTML = '';
      DAYS.forEach(day => {
        covDaySelect.innerHTML += `<option value="${day}">${day}</option>`;
      });

      covSickSelect.innerHTML = '<option value="">-- Choose Employee (Optional) --</option>';
      state.employees.forEach(emp => {
        covSickSelect.innerHTML += `<option value="${emp.id}">${emp.name}</option>`;
      });

      if (DAYS.includes(currentDayVal)) covDaySelect.value = currentDayVal;
      if (state.employees.some(e => e.id === currentSickVal)) covSickSelect.value = currentSickVal;
    }

    function handleSickEmployeeChange() {
      const empId = covSickSelect.value;
      const day = covDaySelect.value;
      if (!empId) {
        covShiftWrapper.style.display = 'block';
        return;
      }

      const currentShift = (state.draft[empId] && state.draft[empId][day]) || 'OFF';
      if (currentShift !== 'OFF' && currentShift !== 'STAT') {
        covShiftSelect.value = currentShift;
        covShiftWrapper.style.display = 'block';
      } else {
        showToast('This employee is not scheduled on the selected day.', 'info');
      }
    }

    covSickSelect.addEventListener('change', handleSickEmployeeChange);
    covDaySelect.addEventListener('change', handleSickEmployeeChange);

    findBtn.addEventListener('click', () => {
      const selectedDay = covDaySelect.value;
      const sickEmpId = covSickSelect.value;
      let shiftCode = covShiftSelect.value;

      if (sickEmpId) {
        const currentShift = (state.draft[sickEmpId] && state.draft[sickEmpId][selectedDay]) || 'OFF';
        if (currentShift === 'OFF' || currentShift === 'STAT') {
          showToast('Absent employee is not scheduled for an active shift on this day.', 'error');
          return;
        }
        shiftCode = currentShift;
      }

      const shiftHours = SHIFT_TYPES[shiftCode] ? SHIFT_TYPES[shiftCode].hours : 8;

      const eligible = state.employees.filter(candidate => {
        if (sickEmpId && candidate.id === sickEmpId) return false;

        if (!isEmployeeAvailableForShift(candidate, selectedDay, shiftCode)) return false;
        if (state.draft[candidate.id][selectedDay] !== 'OFF') return false;

        const targetDate = getDateStringForDayKey(selectedDay);
        const hasTimeoff = state.timeoffs.some(to => to.employeeId === candidate.id && to.date === targetDate);
        if (hasTimeoff) return false;

        const isWeek1 = DAYS.indexOf(selectedDay) < 7;
        const week = isWeek1 ? 1 : 2;
        const weekHours = getEmployeeWeeklyHours(candidate.id, week);
        if (weekHours + shiftHours > contractOf(candidate).max) return false;

        let hasCollision = false;
        for (let otherEmp of state.employees) {
          if (otherEmp.id === candidate.id) continue;
          if (sickEmpId && otherEmp.id === sickEmpId) continue;
          if (state.draft[otherEmp.id][selectedDay] !== 'OFF') {
            const collisionExists = state.collisions.some(c => 
              (c.emp1Id === candidate.id && c.emp2Id === otherEmp.id) || 
              (c.emp2Id === candidate.id && c.emp1Id === otherEmp.id)
            );
            if (collisionExists) {
              hasCollision = true;
              break;
            }
          }
        }
        if (hasCollision) return false;

        // Replacement must still get the legal minimum rest window
        if (violatesMinRest(candidate.id, selectedDay, shiftCode)) return false;

        return true;
      });

      candidatesList.innerHTML = '';
      if (eligible.length === 0) {
        candidatesList.innerHTML = '<li class="text-muted" style="font-size:0.8rem; padding: 4px;">No available replacements found.</li>';
      } else {
        eligible.sort((a, b) => {
          if (b.reliability !== a.reliability) return b.reliability - a.reliability;
          return calculateAssignedHoursForEmployee(a.id) - calculateAssignedHoursForEmployee(b.id);
        });

        eligible.forEach(candidate => {
          const isWeek1 = DAYS.indexOf(selectedDay) < 7;
          const week = isWeek1 ? 1 : 2;
          const currentHours = getEmployeeWeeklyHours(candidate.id, week);

          const li = document.createElement('li');
          li.style.display = 'flex';
          li.style.justifyContent = 'space-between';
          li.style.alignItems = 'center';
          li.style.padding = '8px';
          li.style.background = 'var(--bg-tertiary)';
          li.style.borderRadius = 'var(--radius-sm)';
          li.style.border = '1px solid var(--glass-border)';

          li.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:2px; text-align:left;">
              <span style="font-size:0.85rem; font-weight:600; color:var(--text-main);">${esc(candidate.name)}</span>
              <span style="font-size:0.7rem; color:var(--text-muted);">${esc(candidate.employmentType)} | ${currentHours} hrs this week</span>
            </div>
            <button type="button" class="btn btn-accent btn-xs btn-assign-cov" data-cand="${candidate.id}" style="padding: 4px 8px; font-size: 0.75rem;">
              Assign
            </button>
          `;

          li.querySelector('.btn-assign-cov').addEventListener('click', () => {
            if (sickEmpId) {
              state.draft[sickEmpId][selectedDay] = 'OFF';
            }
            state.draft[candidate.id][selectedDay] = shiftCode;

            if (sickEmpId) {
              const dateStr = getDateStringForDayKey(selectedDay);
              const duplicateExists = state.timeoffs.some(to => to.employeeId === sickEmpId && to.date === dateStr);
              if (!duplicateExists) {
                state.timeoffs.push({
                  id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                  employeeId: sickEmpId,
                  date: dateStr,
                  shift: shiftCode,
                  reason: 'Absent / Sick Call'
                });
              }
            }

            candidatesList.innerHTML = '';
            resultsContainer.style.display = 'none';
            if (covSickSelect) covSickSelect.value = '';

            updateUI();
            renderTimetableGrid();
            renderBreaksPlanner();
            
            showToast(`${candidate.name} scheduled to cover shift on ${selectedDay}!`, 'success');
          });

          candidatesList.appendChild(li);
        });
      }
      resultsContainer.style.display = 'block';
    });

    populateCovSelects();
    window.populateCoverageFinderSelects = populateCovSelects;
  }

  initReliabilityStarSelector();
  initGeminiAPIScheduler();
  initScheduleAssistant();
  initCustomAvailDialog();
  initCoverageFinder();

  // Boot: restore saved state if present; load demo data only on first run
  if (loadState()) {
    updateUI();
  } else {
    preloadDemoData();
  }

  // Hydrate inputs that reflect persisted state (must run AFTER loadState)
  const targetHoursInput = document.getElementById('target-hours');
  if (targetHoursInput) targetHoursInput.value = state.targetHours;
  if (trendNotesText) trendNotesText.value = state.trendNotes;
  initStoreHoursEditor();
  updateStoreHoursDesc();

  renderHolidaySelector();
  renderTimelineGrid();

});
