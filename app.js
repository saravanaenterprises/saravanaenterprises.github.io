/* Group Attendance — mobile app (PWA). Talks to the Apps Script Web App. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var S = { token: localStorage.getItem('att.token') || '', me: null, calMonth: null, calData: null, calSel: null,
    reqKind: 'leave', admKind: 'today', payroll: null, queue: JSON.parse(localStorage.getItem('att.queue') || '[]') };

  // ---------------------------------------------------------------- API
  function apiUrl() {
    var u = (typeof API_URL !== 'undefined' && API_URL && API_URL.indexOf('PASTE') < 0) ? API_URL : localStorage.getItem('att.api') || '';
    return u.trim();
  }
  function api(action, params, opts) {
    opts = opts || {};
    var body = Object.assign({ action: action, token: S.token }, params || {});
    if (!opts.silent) busy(opts.text || 'Working…');
    return fetch(apiUrl(), { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) {
          if (/Session expired|Not logged in/.test(j.error || '')) { logoutLocal(); throw new Error('Please sign in again'); }
          throw new Error(j.error || 'Unknown error');
        }
        return j.data;
      })
      .finally(function () { if (!opts.silent) busy(false); });
  }

  // ---------------------------------------------------------------- UI helpers
  function busy(text) { $('busy').classList.toggle('hidden', !text); if (text) $('busy-text').textContent = text; }
  var toastT;
  function toast(msg, kind) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast ' + (kind || ''); clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.add('hidden'); }, 3500);
  }
  function modal(html) { $('modal-body').innerHTML = html; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtTime(iso) { if (!iso) return '--:--'; var d = new Date(iso); return isNaN(d) ? '--:--' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }); }
  function fmtDate(s) { if (!s) return ''; var p = s.split('-'); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function fmtMin(m) { if (m === null || m === undefined || m === '') return '—'; m = Number(m); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  /** Live-day wording: a day is only final after the nightly close. */
  function liveStatus(day, date) {
    if (!day || !day.status) return { s: 'pending', label: 'No punch yet' };
    if (date === todayStr()) {
      if (day.status === 'incomplete' && day.in && !day.out) return { s: 'working', label: 'Working' };
      if (day.status === 'absent' && !day.in) return { s: 'pending', label: 'No punch yet' };
    }
    return { s: day.status, label: statusLabel(day.status) };
  }
  function statusLabel(s) { return ({ present: 'Present', half_day: 'Half day', absent: 'Absent', incomplete: 'Missing punch', leave: 'Leave', lop_leave: 'Leave (LOP)',
    holiday: 'Holiday', weekly_off: 'Weekly off', not_joined: '—', future: '', pending: 'Not closed', wfh: 'WFH' })[s] || s || '—'; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function monthStr(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function isAdmin() { return S.me && S.me.employee.adminOf && S.me.employee.adminOf.length > 0; }
  function isOwner() { return S.me && S.me.employee.role === 'owner'; }

  // ---------------------------------------------------------------- screens
  function show(screen) { ['screen-login', 'screen-main'].forEach(function (id) { $(id).classList.toggle('hidden', id !== screen); }); }
  function page(name) {
    document.querySelectorAll('.page').forEach(function (p) { p.classList.toggle('hidden', p.id !== 'page-' + name); });
    document.querySelectorAll('.bottom-nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.page === name); });
    window.scrollTo(0, 0);
    if (name === 'calendar') loadCalendar();
    if (name === 'requests') loadRequests();
    if (name === 'admin') loadAdmin();
    if (name === 'more') renderMore();
  }
  document.querySelectorAll('.bottom-nav button').forEach(function (b) { b.addEventListener('click', function () { page(b.dataset.page); }); });

  // ---------------------------------------------------------------- login
  if (!apiUrl()) $('api-url-block').classList.remove('hidden');
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('api-url').value.trim(); if (u) localStorage.setItem('att.api', u);
    if (!apiUrl()) { $('api-url-block').classList.remove('hidden'); return showLoginError('Enter the server URL first'); }
    $('login-error').classList.add('hidden');
    api('login', { code: $('login-code').value.trim(), pin: $('login-pin').value.trim(), device: navigator.userAgent.slice(0, 100) }, { text: 'Signing in…' })
      .then(function (d) { S.token = d.token; localStorage.setItem('att.token', d.token); $('login-pin').value = ''; return loadMe(); })
      .then(function () { show('screen-main'); page('home'); })
      .catch(function (err) { showLoginError(err.message); });
  });
  function showLoginError(m) { $('login-error').textContent = m; $('login-error').classList.remove('hidden'); }
  function logoutLocal() { S.token = ''; S.me = null; localStorage.removeItem('att.token'); show('screen-login'); }
  $('btn-logout').addEventListener('click', function () { api('logout', {}, { silent: true }).catch(function () {}); logoutLocal(); });
  $('btn-refresh').addEventListener('click', function () { loadMe().then(function () { toast('Updated', 'ok'); page('home'); }).catch(function (e) { toast(e.message, 'bad'); }); });

  // ---------------------------------------------------------------- home
  function loadMe() {
    return api('me', {}, { text: 'Loading…' }).then(function (d) { S.me = d; renderHome(); return d; });
  }
  function renderHome() {
    var m = S.me, e = m.employee;
    $('hdr-name').textContent = e.name;
    $('hdr-sub').textContent = e.code + ' · ' + (m.company.name || e.company) + ' · ' + (m.shift.start || '') + '–' + (m.shift.end || '');
    $('login-title').textContent = m.rules.appName || 'Group Attendance';
    $('today-date').textContent = fmtDate(m.date);
    renderToday(m.today);
    $('bal-cl').textContent = m.balances.clEligible || m.balances.cl ? m.balances.cl : '–';
    var clNote = !m.balances.clEligible && m.balances.clEligibleFrom ? ' · CL from ' + fmtDate(m.balances.clEligibleFrom) : '';
    $('rules-text').dataset.phase = (m.balances.phase || '') + clNote;
    $('bal-perm').textContent = m.balances.permissionLeft + 'm';
    $('bal-grace').textContent = m.balances.graceLeft;
    $('rules-text').textContent = ($('rules-text').dataset.phase ? $('rules-text').dataset.phase + ' · ' : '') + 'Grace ' + m.rules.grace + ' min on ' + m.rules.graceDays + ' days/month · Permission ' + m.rules.permission + ' min/month · 1 CL credited monthly' +
      (m.rules.flexi ? ' · Late is waived if full shift hours are completed' : '') + (m.rules.geofence ? ' · Punch only at office' : '') + (m.rules.selfie ? ' · Selfie required' : '');
    $('nav-admin').classList.toggle('hidden', !isAdmin());
    var n = m.adminPending || 0; $('nav-admin-n').textContent = n; $('nav-admin-n').classList.toggle('hidden', !n);
    $('adm-pending-n').textContent = n; $('adm-pending-n').classList.toggle('hidden', !n);
    renderQueue();
  }
  function renderToday(t) {
    var ls = liveStatus(t, S.me.date), st = ls.s;
    var pill = $('today-status'); pill.textContent = ls.label; pill.dataset.s = st;
    $('today-in').textContent = fmtTime(t && t.in); $('today-out').textContent = fmtTime(t && t.out);
    $('today-worked').textContent = t && t.workedMin !== null ? fmtMin(t.workedMin) : '—';
    $('today-remarks').textContent = t ? t.remarks : '';
    var nextOut = t && t.in && !(t.out && new Date(t.out) > new Date(t.in));
    // if last punch today was IN (no OUT after it) -> next is OUT
    var btn = $('punch-btn'); btn.classList.toggle('out', !!nextOut);
    $('punch-label').textContent = nextOut ? 'PUNCH OUT' : 'PUNCH IN';
  }

  // ---------------------------------------------------------------- punch
  $('punch-btn').addEventListener('click', function () {
    if (!S.me) return;
    if (S.me.rules.selfie) $('selfie-input').click(); else doPunch(null);
  });
  $('selfie-input').addEventListener('change', function () {
    var f = this.files && this.files[0]; this.value = '';
    if (!f) return;
    busy('Preparing photo…');
    shrinkImage(f, 480, 0.7).then(function (dataUrl) { return doPunch(dataUrl); }).catch(function (e) { busy(false); toast(e.message, 'bad'); });
  });
  function shrinkImage(file, maxW, q) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, maxW / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q));
      };
      img.onerror = function () { rej(new Error('Could not read the photo')); };
      img.src = url;
    });
  }
  function getLocation(required) {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); },
        function () { res(null); }, { enableHighAccuracy: true, timeout: required ? 15000 : 6000, maximumAge: 30000 });
    });
  }
  function doPunch(selfie) {
    busy('Getting location…');
    var needGeo = S.me.rules.geofence && S.me.company.hasGeo;
    return getLocation(needGeo).then(function (loc) {
      if (needGeo && !loc) { busy(false); return toast('Location is required. Please allow location access and try again.', 'bad'); }
      var payload = { lat: loc ? loc.lat : '', lng: loc ? loc.lng : '', selfie: selfie || '', device: navigator.userAgent.slice(0, 100) };
      busy('Sending punch…');
      return api('punch', payload, { text: 'Sending punch…' }).then(function (d) {
        S.me.today = d.today; S.me.balances = d.balances; renderToday(d.today);
        $('bal-cl').textContent = d.balances.cl; $('bal-perm').textContent = d.balances.permissionLeft + 'm'; $('bal-grace').textContent = d.balances.graceLeft;
        var msg = 'Punch ' + d.punch.type.toUpperCase() + ' at ' + fmtTime(d.punch.at) + (d.today.remarks ? ' · ' + d.today.remarks : '');
        $('punch-msg').textContent = msg; toast(msg, 'ok');
      }).catch(function (err) {
        if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/.test(err.message)) {
          payload.clientTime = new Date().toISOString(); S.queue.push(payload); saveQueue(); renderQueue();
          toast('No internet — punch saved on phone, will sync automatically', '');
        } else toast(err.message, 'bad');
      });
    });
  }
  function saveQueue() { localStorage.setItem('att.queue', JSON.stringify(S.queue)); }
  function renderQueue() {
    var q = $('queue-msg'); q.classList.toggle('hidden', !S.queue.length);
    q.textContent = S.queue.length + ' punch(es) waiting to sync — tap to retry'; q.onclick = flushQueue;
  }
  function flushQueue() {
    if (!S.queue.length || !S.token || !navigator.onLine) return Promise.resolve();
    var item = S.queue[0];
    return api('punch', item, { silent: true }).then(function () { S.queue.shift(); saveQueue(); renderQueue(); toast('Offline punch synced', 'ok'); return flushQueue(); })
      .catch(function (err) {
        if (!(err instanceof TypeError) && !/Failed to fetch|NetworkError|Load failed/.test(err.message)) { S.queue.shift(); saveQueue(); renderQueue(); toast('Offline punch rejected: ' + err.message, 'bad'); return flushQueue(); }
      });
  }
  window.addEventListener('online', function () { $('net-badge').classList.add('hidden'); flushQueue().then(function () { if (S.me) loadMe().catch(function () {}); }); });
  window.addEventListener('offline', function () { $('net-badge').classList.remove('hidden'); });
  if (!navigator.onLine) $('net-badge').classList.remove('hidden');

  // ---------------------------------------------------------------- calendar
  $('cal-prev').addEventListener('click', function () { shiftMonth(-1); });
  $('cal-next').addEventListener('click', function () { shiftMonth(1); });
  function shiftMonth(n) { var p = S.calMonth.split('-').map(Number); S.calMonth = monthStr(new Date(p[0], p[1] - 1 + n, 1)); loadCalendar(); }
  function loadCalendar(code) {
    S.calMonth = S.calMonth || monthStr();
    var params = { month: S.calMonth }; if (code) params.code = code;
    api('month', params, { text: 'Loading…' }).then(function (d) { S.calData = d; S.calSel = null; renderCalendar(); }).catch(function (e) { toast(e.message, 'bad'); });
  }
  function renderCalendar() {
    var d = S.calData, p = S.calMonth.split('-').map(Number);
    $('cal-title').textContent = new Date(p[0], p[1] - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    var g = $('cal-grid'); g.innerHTML = '';
    ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(function (x) { var e = document.createElement('div'); e.className = 'dow'; e.textContent = x; g.appendChild(e); });
    var first = new Date(Date.UTC(p[0], p[1] - 1, 1)).getUTCDay(), today = todayStr();
    for (var i = 0; i < first; i++) { var e0 = document.createElement('div'); e0.className = 'cal-day empty'; g.appendChild(e0); }
    var sum = { present: 0, half: 0, absent: 0, leave: 0, late: 0, grace: 0, inc: 0, paid: 0, lop: 0 };
    d.days.forEach(function (day) {
      var el = document.createElement('div'); el.className = 'cal-day' + (day.date === today ? ' today' : '') + (day.isLate ? ' late' : '') + (S.calSel === day.date ? ' sel' : '');
      el.innerHTML = '<span>' + Number(day.date.slice(8)) + '</span><i class="dot ' + esc(day.status) + '"></i>';
      el.onclick = function () { S.calSel = day.date; renderCalendar(); renderDayDetail(day); };
      g.appendChild(el);
      if (day.status === 'present') sum.present++; if (day.status === 'half_day') sum.half++; if (day.status === 'absent') sum.absent++;
      if (day.status === 'leave' || day.status === 'lop_leave') sum.leave++; if (day.isLate) sum.late++; if (day.graceUsed) sum.grace++;
      if (day.status === 'incomplete') sum.inc++; sum.paid += day.paidDays || 0; sum.lop += day.lopDays || 0;
    });
    $('cal-summary').innerHTML = '<b>Present</b> ' + sum.present + ' · <b>Half</b> ' + sum.half + ' · <b>Absent</b> ' + sum.absent + ' · <b>Leave</b> ' + sum.leave +
      ' · <b>Late marks</b> ' + sum.late + ' · <b>Grace used</b> ' + sum.grace + (sum.inc ? ' · <b class="warn">Missing punch</b> ' + sum.inc : '') + '<br>Paid days so far: ' + sum.paid + ' · LOP: ' + sum.lop;
    if (!S.calSel) $('cal-detail').classList.add('hidden');
  }
  function renderDayDetail(day) {
    var h = (S.calData.holidays || {})[day.date];
    $('cal-detail').classList.remove('hidden');
    $('cal-detail').innerHTML = '<div class="row between"><div class="big">' + fmtDate(day.date) + '</div><span class="status-pill" data-s="' + esc(day.status) + '">' + esc(statusLabel(day.status)) + '</span></div>' +
      (h ? '<div class="muted small">' + esc(h) + '</div>' : '') +
      '<div class="kv" style="margin-top:10px"><div><b>IN</b>' + fmtTime(day.in) + '</div><div><b>OUT</b>' + fmtTime(day.out) + '</div>' +
      '<div><b>Worked</b>' + fmtMin(day.workedMin) + '</div><div><b>Late</b>' + (day.lateMin || 0) + ' min' + (day.graceUsed ? ' (grace)' : '') + (day.isLate ? ' (late mark)' : '') + '</div>' +
      '<div><b>Permission</b>' + (day.permMin || 0) + ' min</div><div><b>OT</b>' + (day.otMin || 0) + ' min' + (day.otMin ? (day.otApproved ? ' ✓' : ' (pending)') : '') + '</div>' +
      '<div><b>Paid</b>' + (day.paidDays || 0) + '</div><div><b>LOP</b>' + (day.lopDays || 0) + '</div></div>' +
      (day.remarks ? '<div class="muted small" style="margin-top:8px">' + esc(day.remarks) + '</div>' : '') +
      (day.status === 'incomplete' || day.status === 'absent' ? '<button class="btn block sm" onclick="document.querySelector(\'[data-page=requests]\').click();window.__prefillReg(\'' + day.date + '\')">Request regularisation</button>' : '');
  }
  window.__prefillReg = function (date) { setReqKind('regularisation'); $('form-regularisation').date.value = date; };

  // ---------------------------------------------------------------- requests
  document.querySelectorAll('#req-seg button').forEach(function (b) { b.addEventListener('click', function () { setReqKind(b.dataset.k); }); });
  function setReqKind(k) {
    S.reqKind = k;
    document.querySelectorAll('#req-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.k === k); });
    ['leave', 'permission', 'regularisation'].forEach(function (x) { $('form-' + x).classList.toggle('hidden', x !== k); });
  }
  function loadRequests() {
    var t = todayStr();
    $('form-leave').from.value = $('form-leave').from.value || t; $('form-leave').to.value = $('form-leave').to.value || t;
    $('form-permission').date.value = $('form-permission').date.value || t;
    $('form-regularisation').date.value = $('form-regularisation').date.value || t; $('form-regularisation').date.max = t;
    api('requests', {}, { text: 'Loading…' }).then(function (d) { renderRequests(d.requests, 'req-list', false); S.me.balances = d.balances; }).catch(function (e) { toast(e.message, 'bad'); });
  }
  function reqTitle(r) {
    if (r.kind === 'leave') return (r.halfDay ? 'Half-day ' : '') + 'CL ' + fmtDate(r.from) + (r.to !== r.from ? ' → ' + fmtDate(r.to) : '') + ' (' + r.days + 'd' + (r.lopDays ? ', ' + r.lopDays + ' LOP' : '') + ')';
    if (r.kind === 'permission') return 'Permission ' + r.minutes + ' min · ' + (r.permKind === 'late_in' ? 'coming late' : 'leaving early') + ' · ' + fmtDate(r.date);
    return 'Regularise ' + fmtDate(r.date) + ' · IN ' + fmtTime(r.in) + ' OUT ' + fmtTime(r.out);
  }
  function renderRequests(list, elId, admin) {
    var el = $(elId); el.innerHTML = '';
    if (!list.length) { el.innerHTML = '<div class="muted center small" style="padding:20px">Nothing here</div>'; return; }
    list.forEach(function (r) {
      var it = document.createElement('div'); it.className = 'item';
      it.innerHTML = '<div class="title">' + (admin ? esc(r.empName) + ' <span class="muted small">' + esc(r.empCode) + '</span><br>' : '') + esc(reqTitle(r)) + '<span class="tag ' + esc(r.status) + '">' + esc(r.status) + '</span></div>' +
        '<div class="sub">' + esc(r.reason || '') + (r.note ? ' · <i>' + esc(r.note) + '</i>' : '') + '</div>';
      var act = document.createElement('div'); act.className = 'actions';
      if (admin) {
        act.innerHTML = '<button class="btn sm primary">Approve</button><button class="btn sm danger">Reject</button>';
        act.children[0].onclick = function () { decide(r, true); }; act.children[1].onclick = function () { decide(r, false); };
      } else if (r.status === 'pending' || (r.status === 'approved' && r.kind !== 'regularisation')) {
        act.innerHTML = '<button class="btn sm">Cancel</button>';
        act.children[0].onclick = function () { if (!confirm('Cancel this request?')) return; api('cancel', { kind: r.kind, id: r.id }).then(loadRequests).catch(function (e) { toast(e.message, 'bad'); }); };
      }
      if (act.children.length) it.appendChild(act);
      el.appendChild(it);
    });
  }
  function submitForm(form, action, build) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      api(action, build(form), { text: 'Submitting…' }).then(function () { toast('Request submitted', 'ok'); form.reason.value = ''; loadRequests(); }).catch(function (err) { toast(err.message, 'bad'); });
    });
  }
  submitForm($('form-leave'), 'applyLeave', function (f) { return { type: 'CL', from: f.from.value, to: f.halfDay.checked ? f.from.value : f.to.value, halfDay: f.halfDay.checked, reason: f.reason.value }; });
  submitForm($('form-permission'), 'applyPermission', function (f) { return { date: f.date.value, kind: f.kind.value, minutes: f.minutes.value, reason: f.reason.value }; });
  submitForm($('form-regularisation'), 'applyRegularisation', function (f) { return { date: f.date.value, inTime: f.inTime.value, outTime: f.outTime.value, reason: f.reason.value }; });

  // ---------------------------------------------------------------- admin
  document.querySelectorAll('#adm-seg button').forEach(function (b) { b.addEventListener('click', function () { S.admKind = b.dataset.k; loadAdmin(); }); });
  $('adm-company').addEventListener('change', loadAdmin); $('adm-date').addEventListener('change', loadAdmin); $('adm-month').addEventListener('change', function () { S.payroll = null; renderPayroll(); });
  function loadAdmin() {
    if (!isAdmin()) return;
    var k = S.admKind;
    document.querySelectorAll('#adm-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.k === k); });
    ['today', 'approvals', 'payroll', 'team'].forEach(function (x) { $('adm-' + x).classList.toggle('hidden', x !== k); });
    var sel = $('adm-company');
    if (!sel.options.length) {
      var cos = S.me.employee.adminOf.slice(); if (isOwner()) cos.unshift('ALL');
      cos.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c === 'ALL' ? 'All companies' : c; sel.appendChild(o); });
      sel.value = isOwner() ? 'ALL' : cos[0];
      $('adm-date').value = todayStr(); $('adm-month').value = monthStr(new Date(new Date().setDate(0)));
    }
    $('adm-date').classList.toggle('hidden', k !== 'today'); $('adm-month').classList.toggle('hidden', k !== 'payroll');
    var co = sel.value === 'ALL' && k === 'payroll' ? 'ALL' : sel.value;
    if (k === 'today') api('muster', { company: co, date: $('adm-date').value }, { text: 'Loading…' }).then(renderMuster).catch(function (e) { toast(e.message, 'bad'); });
    if (k === 'approvals') api('pending', {}, { text: 'Loading…' }).then(function (d) { renderRequests(d.requests.filter(function (r) { return co === 'ALL' || r.company === co; }), 'approval-list', true); }).catch(function (e) { toast(e.message, 'bad'); });
    if (k === 'payroll') renderPayroll();
    if (k === 'team') api('employees', { company: co }, { text: 'Loading…' }).then(renderTeam).catch(function (e) { toast(e.message, 'bad'); });
  }
  function renderMuster(d) {
    var el = $('muster-list'); el.innerHTML = '';
    var c = { present: 0, absent: 0, leave: 0, late: 0, none: 0 };
    d.rows.forEach(function (r) {
      var day = r.day, ls = liveStatus(day, d.date), st = ls.s;
      if (st === 'present' || st === 'half_day' || st === 'working') c.present++; else if (st === 'absent' || st === 'incomplete') c.absent++; else if (st === 'leave' || st === 'lop_leave') c.leave++; else if (st === 'pending') c.none++;
      if (day && day.isLate) c.late++;
      var it = document.createElement('div'); it.className = 'item muster-row';
      it.innerHTML = '<div><div class="title">' + esc(r.name) + '</div><div class="sub">' + esc(r.code) + ' · ' + esc(r.company) + ' · ' + esc(r.shift) + (day && day.remarks ? ' · ' + esc(day.remarks) : '') + '</div></div>' +
        '<div class="small">' + fmtTime(day && day.in) + '<br>' + fmtTime(day && day.out) + '</div><div class="st st-' + esc(st) + '">' + esc(ls.label) + (day && day.isLate ? ' · L' : '') + '</div>';
      it.onclick = function () { openDayEditor(r, d.date); };
      el.appendChild(it);
    });
    var head = document.createElement('div'); head.className = 'card small';
    head.innerHTML = '<b>' + fmtDate(d.date) + '</b> · In/present ' + c.present + ' · Absent/missing ' + c.absent + ' · Leave ' + c.leave + ' · Late ' + c.late + (c.none ? ' · No punch yet ' + c.none : '');
    el.insertBefore(head, el.firstChild);
  }
  function openDayEditor(r, date) {
    var day = r.day || {};
    modal('<div class="big">' + esc(r.name) + ' <span class="muted small">' + esc(r.code) + '</span></div><div class="muted small">' + fmtDate(date) + ' · ' + esc(statusLabel(day.status)) + (day.remarks ? ' · ' + esc(day.remarks) : '') + '</div>' +
      '<div class="row gap"><div class="grow"><label>Set IN</label><input type="time" id="ed-in" value="' + hhmm(day.in) + '"></div><div class="grow"><label>Set OUT</label><input type="time" id="ed-out" value="' + hhmm(day.out) + '"></div></div>' +
      '<p class="muted small">Setting times overrides the punches for this day and is logged in the audit tab. Leave blank to clear an override.</p>' +
      '<div class="row gap"><button class="btn primary grow" id="ed-save">Save times</button>' + (day.otMin ? '<button class="btn grow" id="ed-ot">' + (day.otApproved ? 'Un-approve OT' : 'Approve OT ' + fmtMin(day.otMin)) + '</button>' : '') + '</div>' +
      '<button class="btn block" id="ed-month">View month calendar</button><button class="btn block" onclick="document.getElementById(\'modal\').classList.add(\'hidden\')">Close</button>');
    $('ed-save').onclick = function () {
      api('setTimes', { code: r.code, date: date, inTime: $('ed-in').value, outTime: $('ed-out').value }, { text: 'Saving…' }).then(function () { closeModal(); toast('Saved', 'ok'); loadAdmin(); }).catch(function (e) { toast(e.message, 'bad'); });
    };
    if ($('ed-ot')) $('ed-ot').onclick = function () {
      api('approveOt', { code: r.code, date: date, approved: !day.otApproved }, { text: 'Saving…' }).then(function () { closeModal(); toast('OT updated', 'ok'); loadAdmin(); }).catch(function (e) { toast(e.message, 'bad'); });
    };
    $('ed-month').onclick = function () { closeModal(); S.calMonth = date.slice(0, 7); page('calendar'); loadCalendar(r.code); $('cal-title').textContent += ' · ' + r.name; };
  }
  function hhmm(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function decide(r, approve) {
    var note = approve ? '' : (prompt('Reason for rejecting (optional):') || '');
    api('decide', { kind: r.kind, id: r.id, approve: approve, note: note }, { text: 'Saving…' }).then(function () { toast(approve ? 'Approved' : 'Rejected', 'ok'); loadMe().catch(function () {}); loadAdmin(); }).catch(function (e) { toast(e.message, 'bad'); });
  }
  function renderTeam(d) {
    var el = $('team-list'); el.innerHTML = '';
    d.employees.forEach(function (e) {
      var it = document.createElement('div'); it.className = 'item';
      it.innerHTML = '<div class="title">' + esc(e.name) + ' <span class="muted small">' + esc(e.code) + '</span>' + (String(e.status).toLowerCase() !== 'active' ? '<span class="tag">inactive</span>' : '') + '</div>' +
        '<div class="sub">' + esc(e.company) + ' · ' + esc(e.shift) + ' · ' + esc(e.phase || e.type || '') + ' · joined ' + esc(e.doj) + ' · CL balance <b>' + esc(e.cl) + '</b></div>';
      it.onclick = function () { S.calMonth = monthStr(); page('calendar'); loadCalendar(e.code); };
      el.appendChild(it);
    });
    if (!d.employees.length) el.innerHTML = '<div class="muted center small">No employees. Add them in the Employees tab of the Google Sheet.</div>';
  }
  // payroll
  $('payroll-gen').addEventListener('click', function () {
    api('payroll', { company: $('adm-company').value, month: $('adm-month').value, recompute: true, writeSheet: true }, { text: 'Generating payroll… (30–60 s)' })
      .then(function (d) { S.payroll = d; renderPayroll(); toast('Payroll tab written to the Google Sheet', 'ok'); }).catch(function (e) { toast(e.message, 'bad'); });
  });
  $('payroll-csv').addEventListener('click', function () {
    var p = S.payroll; if (!p) return;
    var csv = [p.headers].concat(p.rows).map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
    var a = document.createElement('a'); a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv); a.download = 'payroll_' + p.company + '_' + p.month + '.csv'; a.click();
  });
  $('payroll-lock').addEventListener('click', function () {
    var p = S.payroll; if (!p) return;
    if (p.locked) { if (!isOwner()) return toast('Only the owner can unlock', 'bad'); if (!confirm('Unlock ' + p.month + '? Days can change again.')) return;
      return api('unlock', { company: p.company, month: p.month }).then(function () { p.locked = false; renderPayroll(); toast('Unlocked', 'ok'); }).catch(function (e) { toast(e.message, 'bad'); }); }
    if (!confirm('Lock ' + p.company + ' ' + p.month + '? Attendance for this month will be frozen.')) return;
    api('lock', { company: p.company, month: p.month }, { text: 'Locking…' }).then(function () { p.locked = true; renderPayroll(); toast('Month locked', 'ok'); }).catch(function (e) { toast(e.message, 'bad'); });
  });
  function renderPayroll() {
    var p = S.payroll, el = $('payroll-table');
    $('payroll-csv').disabled = !p; $('payroll-lock').disabled = !p;
    if (!p) { el.innerHTML = '<div class="muted center small" style="padding:16px">Choose company and month, then Generate.</div>'; return; }
    $('payroll-lock').textContent = p.locked ? 'Unlock month' : 'Lock month';
    var show = ['EmpCode', 'Name', 'Phase', 'WorkingDays', 'Present', 'HalfDays', 'Absent', 'Incomplete', 'PaidLeave', 'LateMarks', 'LatePenaltyLop', 'TotalLop', 'PayableDays', 'PayBasis', 'SalaryPayable'];
    var idx = show.map(function (h) { return p.headers.indexOf(h); });
    var html = '<table><tr>' + show.map(function (h) { return '<th>' + h.replace(/([A-Z])/g, ' $1').trim() + '</th>'; }).join('') + '</tr>';
    p.rows.forEach(function (r) { html += '<tr>' + idx.map(function (i) { return '<td>' + esc(r[i]) + '</td>'; }).join('') + '</tr>'; });
    el.innerHTML = html + '</table>' + (p.locked ? '<div class="small warn" style="padding:8px">This month is locked.</div>' : '');
  }

  // ---------------------------------------------------------------- more
  function renderMore() {
    var e = S.me.employee;
    $('more-profile').innerHTML = '<div class="big">' + esc(e.name) + '</div><div class="muted small">' + esc(e.code) + ' · ' + esc(S.me.company.name || e.company) + ' · ' + esc(e.role) + '</div>' +
      '<div class="kv" style="margin-top:10px"><div><b>Shift</b>' + esc(S.me.shift.name || '') + ' ' + esc(S.me.shift.start) + '–' + esc(S.me.shift.end) + '</div><div><b>Weekly off</b>' + esc(e.weeklyOff || 'Sun') + '</div></div>';
  }
  $('form-pin').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target;
    api('changePin', { oldPin: f.oldPin.value, newPin: f.newPin.value }, { text: 'Updating…' }).then(function () { f.reset(); $('pin-msg').textContent = 'PIN updated'; toast('PIN updated', 'ok'); }).catch(function (err) { toast(err.message, 'bad'); });
  });

  // ---------------------------------------------------------------- boot
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (S.token && apiUrl()) {
    show('screen-main');
    loadMe().then(function () { page('home'); flushQueue(); }).catch(function (e) { if (S.token) { show('screen-main'); toast(e.message, 'bad'); } });
  } else show('screen-login');
})();
