// Runicore Status — shared client code for all pages (index, service, incident)
window.Runicore = (function () {
  const EMOJI_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}|[\u{1F000}-\u{1FAFF}]|[\u2600-\u27BF]\uFE0F?/u;

  function esc(s) {
    const map = { 38: 'amp', 60: 'lt', 62: 'gt', 34: 'quot', 39: '#39' };
    return String(s).replace(/[&<>"']/g, (c) => '&' + map[c.charCodeAt(0)] + ';');
  }

  function fmtTs(ts) {
    return ts ? new Date(ts).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) : null;
  }

  function pluralMin(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return n + ' минуту';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' минуты';
    return n + ' минут';
  }

  // Progressive duration: minutes -> hours -> days (24h) -> months (30d).
  // Zero parts are omitted: 771 -> "12 ч. 51 мин.", 45000 -> "1 мес. 1 д. 6 ч."
  function fmtDuration(totalMinutes) {
    const m = Math.max(0, Math.round(totalMinutes || 0));
    const months = Math.floor(m / 43200);
    let rem = m % 43200;
    const days = Math.floor(rem / 1440);
    rem = rem % 1440;
    const hours = Math.floor(rem / 60);
    const mins = rem % 60;
    const parts = [];
    if (months) parts.push(months + ' мес.');
    if (days) parts.push(days + ' д.');
    if (hours) parts.push(hours + ' ч.');
    if (mins) parts.push(mins + ' мин');
    return parts.length ? parts.join(' ') : '0 мин.';
  }

  function modeOf(info, isMaint) {
    return info.mode || (info.annulled ? 'annulled' : (info.hidden ? 'hidden' : (info.maintenance || isMaint ? 'maintenance' : 'incident')));
  }

  // Event status text (the mode label is rendered separately as a badge before the name).
  // annulled and hidden differ: "Аннулировано" is visible, hidden removes the event entirely.
  function statusText(mode, active, resolved) {
    if (mode === 'rkn') return 'Возможны ограничения';
    if (mode === 'maintenance') return active ? 'Идут плановые работы' : 'Завершены';
    if (mode === 'annulled') return active ? 'Идет аннулирование' : 'Аннулировано';
    return active ? 'Недоступен' : 'Исправлен';
  }

  // Duration in minutes: closed events use `minutes`, active ones count up to now.
  function liveMinutes(info, active) {
    if (info && info.minutes) return info.minutes;
    if (active && info && info.opened) {
      const m = (Date.now() - new Date(info.opened).getTime()) / 60000;
      if (m > 0) return Math.max(1, Math.round(m));
    }
    return 0;
  }

  // Single event card: [favicon+status] <b>Name</b> / started-at line.
  // commentsByIssue — map { "<issue>": [...] }; the comment counter goes to the right
  // column under the duration label. forceServiceLink=true links to site.html?site=slug,
  // otherwise to incident.html?issue=N.
  function incidentCard(info, active, slug, commentsByIssue, iconHtml, forceServiceLink) {
    const mode = modeOf(info, info.maintenance);
    if (mode === 'hidden') return null;
    const d = document.createElement('a');
    d.className = 'incident' + (active ? ' active' : '') + ' ' + mode;
    const target = slug || info.slug;
    if (target) d.href = 'site.html?site=' + encodeURIComponent(target);
    if (!forceServiceLink && info.issue_number) d.href = 'incident.html?issue=' + info.issue_number;
    const started = fmtTs(info.opened);
    const resolved = fmtTs(info.resolved);
    const mins = liveMinutes(info, active);
    // Meta line: "С <date>", plus "· По <date>" when the resolve time is not shown
    // in the duration tooltip (it usually is, to save a line).
    const resolvedInDur = mins > 0 && !!resolved;
    const when = ['С ' + started + ' МСК'];
    if (resolved && !resolvedInDur) when.push('По ' + resolved + ' МСК');
    const metaHtml = '<span class="t ev-meta">' + when.join(' · ') + '</span>';
    const rawName = info.name || (info.title || 'Сервис').replace(/ — недоступен$/, '').replace(/ — техработы$/, '');
    const name = iconHtml ? (rawName.replace(EMOJI_RE, '').trim() || rawName) : rawName;
    const cCount = (commentsByIssue && info.issue_number)
      ? ((commentsByIssue[String(info.issue_number)] || []).length) : 0;
    // Right column: duration "🕑 …" on top, comment counter "💬 N" below.
    // Tooltip: resolved events show the resolve date, active ones the current MSK time.
    const durTitle = resolvedInDur
      ? ' title="' + esc('По ' + resolved + ' МСК') + '"'
      : (mins ? ' title="' + esc('Сейчас: ' + new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + ' МСК') + '"' : '');
    let rightInner = '';
    if (mins) {
      // Long durations do not fit a phone badge: months/days stay on the first
      // line, hours/minutes move to the second. Mark every trailing dot so a
      // compact card can drop line-ending dots generically (д., ч. and so on).
      const durText = fmtDuration(mins);
      const split = durText.match(/^(.*?)(\d+ ч(?:\..*)?)$/);
      const dotted = (s) => {
        let out = '';
        for (let i = 0; i < s.length; i++) {
          if (s[i] === '.') {
            const atEnd = s.slice(i + 1).trim() === '';
            out += '<span class="ev-dot' + (atEnd ? ' ev-dot-end' : '') + '">.</span>';
          } else {
            out += esc(s[i]);
          }
        }
        return out;
      };
      const durHtml = split
        ? '<span class="ev-dur-head">' + dotted(split[1]) + '</span>' +
          '<span class="ev-dur-tail">' + dotted(split[2]) + '</span>'
        : dotted(durText);
      rightInner += '<span class="ev-dur"' + durTitle + '>🕑 <span class="ev-dur-text">' + durHtml + '</span></span>';
    }
    if (cCount > 0) {
      rightInner += '<span class="comment-badge" title="' + esc('Комментариев: ' + cCount) + '">💬 ' + cCount + '</span>';
    }
    const rightHtml = rightInner ? '<span class="ev-right">' + rightInner + '</span>' : '';
    // Status pill of an active event: small, uppercase, sits on the top border.
    // Past events have no pill; nested services hide it via CSS (.evt-sub).
    const statusPill = active
      ? '<span class="ev-status st-' + mode + '">' +
        esc(statusText(mode, active, resolved).toUpperCase()) + '</span>'
      : '';
    // Title row: mode label (with favicon/emoji inside) and the service name in the LAST <b>.
    const headHtml = '<span class="lb lb-' + mode + '">' + (iconHtml || '') + esc(labelPrefix(mode)) + '</span>' +
      '<b></b>';
    d.innerHTML = statusPill + '<span class="ev-body">' + headHtml + metaHtml + '</span>' + rightHtml;
    d.querySelector('b').textContent = name;
    return d;
  }

  // Service favicon/emoji for the event card (same source as the service list).
  function eventIconHtml(info, sumBySlug) {
    const svc = (sumBySlug || {})[info.slug];
    if (!svc) return '';
    if (svc.icon) {
      return '<img class="ev-fav" src="api/' + info.slug + '/' + svc.icon + '" alt="" onerror="this.style.display=\'none\'">';
    }
    const emoji = (svc.name.match(EMOJI_RE) || [''])[0];
    return emoji ? '<span class="ev-fav emoji">' + emoji + '</span>' : '';
  }

  // One logical event: event_id links sibling issues of the same outage,
  // otherwise the issue number is the event key.
  function eventGroupKey(e) {
    return e.event_id ? ('e:' + e.event_id)
      : ((e.issue_number != null) ? ('#' + e.issue_number) : ('s:' + (e.slug || '')));
  }

  // Servers are the group heads (isGroup); they are not counted as services.
  function isServerEntry(e, sumBySlug) {
    const svc = sumBySlug && e && sumBySlug[e.slug];
    return !!(svc && svc.isGroup);
  }

  // Unique affected services of an event, excluding servers.
  function countAffectedServices(entries, sumBySlug) {
    const seen = new Set();
    let n = 0;
    for (const e of entries || []) {
      if (!e || !e.slug || seen.has(e.slug)) continue;
      seen.add(e.slug);
      if (!isServerEntry(e, sumBySlug)) n += 1;
    }
    return n;
  }

  // Sort entries in the same order as the "Все сервисы" list (summary.json).
  function sortBySummary(entries, sumBySlug) {
    const order = new Map();
    let i = 0;
    for (const slug of Object.keys(sumBySlug || {})) order.set(slug, i++);
    return (entries || []).slice().sort((a, b) => {
      const ai = a && order.has(a.slug) ? order.get(a.slug) : Infinity;
      const bi = b && order.has(b.slug) ? order.get(b.slug) : Infinity;
      if (ai !== bi) return ai - bi;
      return 0;
    });
  }

  // Group events by issue_number: the group head goes first, the rest are
  // affected services of the same incident.
  function groupByIssue(entries, sumBySlug) {
    const map = new Map();
    const order = [];
    for (const e of entries) {
      const k = eventGroupKey(e);
      if (!map.has(k)) { map.set(k, []); order.push(k); }
      map.get(k).push(e);
    }
    return order.map((k) => {
      const arr = map.get(k).slice();
      arr.sort((a, b) => {
        const ag = (sumBySlug[a.slug] && sumBySlug[a.slug].isGroup) ? 0 : 1;
        const bg = (sumBySlug[b.slug] && sumBySlug[b.slug].isGroup) ? 0 : 1;
        if (ag !== bg) return ag - bg;
        // Among peers the longest outage is the representative card.
        const am = a.minutes || 0, bm = b.minutes || 0;
        if (am !== bm) return bm - am;
        return (a.opened || '').localeCompare(b.opened || '');
      });
      return { key: k, main: arr[0], others: sortBySummary(arr.slice(1), sumBySlug) };
    });
  }

  // Render one issue group: main card plus a notch that expands the affected services.
  function renderEventGroup(container, group, active, sumBySlug, commentsByIssue) {
    const iconHtml = eventIconHtml(group.main, sumBySlug);
    if (!group.others.length) {
      const card = incidentCard(group.main, active, null, commentsByIssue, iconHtml, false);
      if (card) container.appendChild(card);
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'evt-group';
    const mainCard = incidentCard(group.main, active, null, commentsByIssue, iconHtml, false);
    if (mainCard) wrap.appendChild(mainCard);

    const notch = document.createElement('button');
    notch.type = 'button';
    notch.className = 'evt-notch';
    notch.dataset.mode = modeOf(group.main, group.main.maintenance);
    const arrow = document.createElement('span');
    arrow.className = 'evt-notch-arrow';
    arrow.textContent = '▸';
    const label = document.createElement('span');
    // Servers (group heads) are not services — count only affected services.
    label.textContent = 'Затронуто сервисов: ' + countAffectedServices([group.main].concat(group.others), sumBySlug);
    notch.appendChild(arrow);
    notch.appendChild(label);

    const subs = document.createElement('div');
    subs.className = 'evt-subs';
    subs.style.display = 'none';
    for (const o of group.others) {
      const c = incidentCard(o, active, o.slug, commentsByIssue, eventIconHtml(o, sumBySlug), false);
      if (c) { c.classList.add('evt-sub'); subs.appendChild(c); }
    }
    notch.addEventListener('click', () => {
      const open = subs.style.display !== 'none';
      subs.style.display = open ? 'none' : '';
      notch.classList.toggle('open', !open);
      arrow.textContent = open ? '▸' : '▾';
    });
    wrap.appendChild(notch);
    wrap.appendChild(subs);
    container.appendChild(wrap);
  }

  function setFooterYear() {
    const y = document.getElementById('year');
    if (y) y.textContent = new Date().getFullYear();
  }

  // Pagination: ‹ 1 2 3 … N › buttons plus a "jump to page" input.
  function renderPager(el, totalPages, current, onGo) {
    if (!el) return;
    el.innerHTML = '';
    if (totalPages <= 1) { el.style.display = 'none'; return; }
    el.style.display = '';
    const btn = (label, page, opts) => {
      opts = opts || {};
      const b = document.createElement('button');
      b.textContent = label;
      if (opts.disabled) b.disabled = true;
      if (page === current && !opts.arrow) b.classList.add('active');
      if (!opts.disabled) b.addEventListener('click', () => onGo(page));
      return b;
    };
    el.appendChild(btn('‹', current - 1, { disabled: current <= 1, arrow: true }));
    // At most five numbers, sliding around the current page. The jump input
    // (below) still reaches any page directly, including on mobile.
    const MAX_NUMBERS = 5;
    let first = Math.max(1, current - Math.floor(MAX_NUMBERS / 2));
    let last = Math.min(totalPages, first + MAX_NUMBERS - 1);
    first = Math.max(1, last - MAX_NUMBERS + 1);
    for (let p = first; p <= last; p++) {
      el.appendChild(btn(String(p), p));
    }
    el.appendChild(btn('›', current + 1, { disabled: current >= totalPages, arrow: true }));

    const jump = document.createElement('span');
    jump.className = 'pager-jump';
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.setAttribute('aria-label', 'Перейти к странице');
    input.title = 'Перейти к странице (1–' + totalPages + ')';
    input.placeholder = String(current);
    const go = () => {
      const p = parseInt(input.value, 10);
      if (!isNaN(p)) onGo(Math.min(Math.max(1, p), totalPages));
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    input.addEventListener('change', go);
    jump.appendChild(input);
    el.appendChild(jump);
  }

  // Narrow screens: if the service name or the date line would wrap, hide both
  // and leave just the duration pill. Clicking the pill reveals the date/time.
  function enforceCompact(container) {
    if (!container) return;
    container.querySelectorAll('.incident:not(.evt)').forEach((card) => {
      card.classList.remove('compact');
      const meta = card.querySelector('.ev-meta');
      const name = card.querySelector('b');
      if (!meta || !name) return;
      const lineHeight = parseFloat(getComputedStyle(meta).lineHeight) || 18;
      const wrapped = meta.clientHeight > lineHeight * 1.5 || name.getClientRects().length > 1;
      if (wrapped) card.classList.add('compact');
    });
    if (container.dataset.compactBound) return;
    container.dataset.compactBound = '1';
    container.addEventListener('click', (e) => {
      const dur = e.target.closest ? e.target.closest('.ev-dur') : null;
      if (!dur) return;
      const card = dur.closest('.incident');
      if (!card || !card.classList.contains('compact')) return;
      e.preventDefault();
      e.stopPropagation();
      const right = dur.parentElement;
      let popup = right.querySelector('.ev-popup');
      if (!popup) {
        popup = document.createElement('span');
        popup.className = 'ev-popup';
        right.appendChild(popup);
      }
      // Only the duration is useful here — the name and date are already
      // visible on the card and would duplicate information.
      popup.textContent = dur.textContent.trim();
      popup.classList.toggle('show');
    });
  }

  // Data (api/, history/) lives in the 'data' branch and is baked into the Pages
  // artifact on every monitor run (the deploy is dispatched with ref=data, so
  // its commit SHA changes each time). Read it from the same origin first: no
  // CDN cache, the data arrives as soon as the deployment finishes. The raw
  // branch URL is only a fallback if the deployed copy is unavailable.
  const DATA_RAW = 'https://raw.githubusercontent.com/Freidzher/Runicore-Uptime/data/';
  function isLocalPreview() {
    const h = location.hostname;
    return !h || h === '127.0.0.1' || h === 'localhost';
  }
  async function tryFetch(url) {
    try {
      const opts = { cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(6000);
      const r = await fetch(url, opts);
      return r.ok ? r : null;
    } catch (e) {
      return null;
    }
  }
  async function fetchJson(url) {
    const bust = '?t=' + Date.now();
    const direct = await tryFetch(url + bust);
    if (direct) return direct.json();
    if (!isLocalPreview()) {
      const remote = await tryFetch(DATA_RAW + url + bust);
      if (remote) return remote.json();
    }
    const r = await fetch(url + bust, { cache: 'no-store' });
    if (!r.ok) throw new Error(url);
    return r.json();
  }

  // The monitor writes the snapshot timestamp only on the first summary entry.
  // Always read that one; never substitute the current clock time.
  const STALE_MINUTES = 20;
  function dataTimestamp(summary) {
    const withTs = (summary || []).find((s) => s && s.updatedAt);
    return withTs ? withTs.updatedAt : null;
  }
  // "Обновлено: ..." line. Shows a warning triangle when the data is older
  // than STALE_MINUTES; the tooltip explains it on hover.
  function renderUpdated(el, ts) {
    if (!el) return;
    el.innerHTML = '';
    if (!ts) {
      el.textContent = 'Обновлено: нет данных';
      return;
    }
    const stale = (Date.now() - new Date(ts).getTime()) / 60000 > STALE_MINUTES;
    if (stale) {
      const warn = document.createElement('span');
      warn.className = 'upd-stale';
      warn.textContent = '⚠';
      warn.title = 'Данные устарели';
      warn.setAttribute('aria-label', 'Данные устарели');
      el.appendChild(warn);
      el.appendChild(document.createTextNode(' '));
    }
    el.appendChild(document.createTextNode('Обновлено: ' + fmtTs(ts) + ' МСК'));
  }

  // ---------- Past events calendar filter (index + service pages) ----------
  const MSK_TZ = 'Europe/Moscow';
  const mskDayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: MSK_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  // Calendar day key (YYYY-MM-DD) in Moscow time — matches the timestamps on cards.
  function mskDayKey(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const parts = mskDayFmt.formatToParts(d);
    let y = '', m = '', day = '';
    for (const p of parts) {
      if (p.type === 'year') y = p.value;
      else if (p.type === 'month') m = p.value;
      else if (p.type === 'day') day = p.value;
    }
    return y + '-' + m + '-' + day;
  }
  function dayUtc(key) {
    const p = key.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  }
  function addDays(key, n) {
    const d = dayUtc(key);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function mondayOffset(key) {
    return (dayUtc(key).getUTCDay() + 6) % 7; // 0 = Monday
  }
  function daysInMonth(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  // Shift a day key by whole months, clamping the day to the target month length.
  function shiftMonths(key, delta) {
    const p = key.split('-').map(Number);
    const total = p[0] * 12 + (p[1] - 1) + delta;
    const y = Math.floor(total / 12);
    const m = ((total % 12) + 12) % 12 + 1;
    const d = Math.min(p[2], daysInMonth(y, m));
    return y + '-' + pad2(m) + '-' + pad2(d);
  }
  const MONTHS_RU = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const MONTHS_SHORT_RU = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const CAL_LABELS = ['incident', 'maintenance', 'rkn', 'annulled'];
  // Dot labels of an event: its labels (multiple dots possible), else its mode.
  function eventLabels(e) {
    const list = Array.isArray(e.labels) ? e.labels : [];
    const known = CAL_LABELS.filter((l) => list.includes(l));
    if (known.length) return known;
    const mode = modeOf(e, e.maintenance);
    return CAL_LABELS.includes(mode) ? [mode] : ['incident'];
  }

  // Calendar filter for "✅ Прошлые события": month grid with per-day label dots,
  // month picker, and range modes: day / week (default) / month / all.
  // onChange({mode, from, to}) fires on user actions; from/to are MSK day keys
  // (inclusive) or null for "all". The page filters its past list by event day.
  function createPastCalendar(opts) {
    const mount = opts && opts.mount;
    if (!mount) return null;
    const onChange = (opts && opts.onChange) || function () {};
    let events = [];
    let dayLabels = new Map();
    let dayCounts = new Map();
    let earliestDay = null;
    let mode = (opts && opts.defaultMode) || 'week';
    const initialToday = mskDayKey(Date.now());
    let selectedFrom = initialToday;
    let selectedTo = initialToday;
    let rangePick = null;
    let viewYear = Number(initialToday.slice(0, 4));
    let viewMonth = Number(initialToday.slice(5, 7));
    let popOpen = false;
    let modeMenuOpen = false;
    let popYear = viewYear;
    let gridGhost = null;
    let gridAnims = [];
    let swipeState = null;
    let suppressGridClick = false;
    let suppressTimer = 0;

    mount.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'past-cal';
    const head = document.createElement('div');
    head.className = 'cal-head';
    const monthWrap = document.createElement('div');
    monthWrap.className = 'cal-month-wrap';
    const monthBtn = document.createElement('button');
    monthBtn.type = 'button';
    monthBtn.className = 'cal-month-btn';
    monthBtn.setAttribute('aria-haspopup', 'true');
    monthBtn.setAttribute('aria-expanded', 'false');
    const chev = document.createElement('span');
    chev.className = 'cal-chev';
    const monthLabel = document.createElement('span');
    monthLabel.className = 'cal-month-label';
    const monthNameEl = document.createElement('span');
    monthNameEl.className = 'cal-month-name';
    const monthYearEl = document.createElement('span');
    monthYearEl.className = 'cal-month-year';
    monthLabel.append(monthNameEl, monthYearEl);
    monthBtn.append(chev, monthLabel);
    const pop = document.createElement('div');
    pop.className = 'cal-month-pop';
    pop.hidden = true;
    monthWrap.append(monthBtn, pop);

    const MODE_BUTTONS = [['day', 'день'], ['week', 'неделя'], ['month', 'месяц'], ['year', 'год'], ['all', 'все']];
    function chevronSvg(d) {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
    }
    // Horizontal chevrons for the year picker (left = previous year, right = next year).
    function arrowSvg(dir) {
      return chevronSvg(dir === 'prev' ? 'M14.5 6.5 9 12l5.5 5.5' : 'M9.5 6.5 15 12l-5.5 5.5');
    }
    // Month navigation uses vertical chevrons: up = older month, down = newer month.
    function monthArrowSvg(dir) {
      return chevronSvg(dir === 'prev' ? 'M6.5 14.5 12 9l5.5 5.5' : 'M6.5 9.5 12 15l5.5-5.5');
    }
    function makeArrowBtn(dir) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cal-nav-btn';
      b.innerHTML = monthArrowSvg(dir);
      b.setAttribute('aria-label', dir === 'prev' ? 'Предыдущий месяц' : 'Следующий месяц');
      b.addEventListener('click', () => stepMonth(dir === 'prev' ? -1 : 1));
      return b;
    }
    const modesEl = document.createElement('div');
    modesEl.className = 'cal-modes';
    const modeBtnMap = {};
    for (const [m, label] of MODE_BUTTONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.mode = m;
      b.textContent = label;
      b.addEventListener('click', () => setMode(m));
      modesEl.appendChild(b);
      modeBtnMap[m] = b;
    }

    // Mobile controls: prev arrow, mode dropdown, next arrow.
    const mobileCtrlEl = document.createElement('div');
    mobileCtrlEl.className = 'cal-mobile-ctrl';
    const prevInlineBtn = makeArrowBtn('prev');
    const nextInlineBtn = makeArrowBtn('next');
    const modeWrap = document.createElement('div');
    modeWrap.className = 'cal-mode-wrap';
    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'cal-mode-btn';
    modeBtn.setAttribute('aria-haspopup', 'listbox');
    modeBtn.setAttribute('aria-expanded', 'false');
    const modeBtnLabel = document.createElement('span');
    modeBtnLabel.className = 'cal-mode-btn-label';
    const modeChev = document.createElement('span');
    modeChev.className = 'cal-mode-chev';
    modeBtn.append(modeBtnLabel, modeChev);
    const modePop = document.createElement('div');
    modePop.className = 'cal-mode-pop';
    modePop.hidden = true;
    const modePopMap = {};
    for (const [m, label] of MODE_BUTTONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.mode = m;
      b.textContent = label;
      b.addEventListener('click', () => { modeMenuOpen = false; setMode(m); });
      modePop.appendChild(b);
      modePopMap[m] = b;
    }
    modeWrap.append(modeBtn, modePop);
    mobileCtrlEl.append(prevInlineBtn, modeWrap, nextInlineBtn);

    // Desktop arrows: right next to the month selector (fixed month width keeps them still).
    const desktopNav = document.createElement('div');
    desktopNav.className = 'cal-nav cal-desktop-nav';
    const prevMonthBtn = makeArrowBtn('prev');
    const nextMonthBtn = makeArrowBtn('next');
    desktopNav.append(prevMonthBtn, nextMonthBtn);
    head.append(monthWrap, desktopNav, modesEl, mobileCtrlEl);

    const weekdays = document.createElement('div');
    weekdays.className = 'cal-weekdays';
    for (const w of ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС']) {
      const s = document.createElement('span');
      s.textContent = w;
      weekdays.appendChild(s);
    }
    const grid = document.createElement('div');
    grid.className = 'cal-grid';
    const gridView = document.createElement('div');
    gridView.className = 'cal-grid-view';
    gridView.append(grid);
    root.append(head, weekdays, gridView);
    mount.appendChild(root);

    function todayKey() { return mskDayKey(Date.now()); }
    function currentRange() {
      if (mode === 'all') return null;
      if (mode === 'day' || mode === 'range') return { from: selectedFrom, to: selectedTo };
      // Rolling windows ending today: never include future (nonexistent) days.
      const today = todayKey();
      if (mode === 'week') return { from: addDays(today, -7), to: today };
      if (mode === 'month') return { from: shiftMonths(today, -1), to: today };
      if (mode === 'year') return { from: shiftMonths(today, -12), to: today };
      return null;
    }
    function getFilter() {
      const r = currentRange();
      return { mode: mode, from: r ? r.from : null, to: r ? r.to : null };
    }
    function emit() { onChange(getFilter()); }

    function bounds() {
      const today = todayKey();
      const minY = earliestDay ? Number(earliestDay.slice(0, 4)) : Number(today.slice(0, 4));
      const minM = earliestDay ? Number(earliestDay.slice(5, 7)) : Number(today.slice(5, 7));
      return { minY: minY, minM: minM, maxY: Number(today.slice(0, 4)), maxM: Number(today.slice(5, 7)) };
    }
    function ymValue(y, m) { return y * 12 + (m - 1); }

    function renderPopover() {
      pop.innerHTML = '';
      const b = bounds();
      const yRow = document.createElement('div');
      yRow.className = 'cal-year-row';
      const prevY = document.createElement('button');
      prevY.type = 'button';
      prevY.innerHTML = arrowSvg('prev');
      prevY.setAttribute('aria-label', 'Предыдущий год');
      prevY.disabled = popYear <= b.minY;
      prevY.addEventListener('click', () => { popYear -= 1; renderPopover(); });
      const yLabel = document.createElement('span');
      yLabel.className = 'cal-pop-year';
      const setPopYearText = (m) => { yLabel.textContent = pad2(m) + '.' + popYear; };
      setPopYearText(viewMonth);
      const nextY = document.createElement('button');
      nextY.type = 'button';
      nextY.innerHTML = arrowSvg('next');
      nextY.setAttribute('aria-label', 'Следующий год');
      nextY.disabled = popYear >= b.maxY;
      nextY.addEventListener('click', () => { popYear += 1; renderPopover(); });
      yRow.append(prevY, yLabel, nextY);
      const monthsEl = document.createElement('div');
      monthsEl.className = 'cal-months';
      for (let m = 1; m <= 12; m++) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.textContent = MONTHS_SHORT_RU[m - 1];
        mb.dataset.month = m;
        const v = ymValue(popYear, m);
        mb.disabled = v < ymValue(b.minY, b.minM) || v > ymValue(b.maxY, b.maxM);
        if (popYear === viewYear && m === viewMonth) mb.classList.add('active');
        mb.addEventListener('mouseenter', () => setPopYearText(m));
        mb.addEventListener('focus', () => setPopYearText(m));
        mb.addEventListener('click', () => {
          viewYear = popYear;
          viewMonth = m;
          popOpen = false;
          renderAll();
        });
        monthsEl.appendChild(mb);
      }
      monthsEl.addEventListener('mouseleave', () => setPopYearText(viewMonth));
      monthsEl.addEventListener('mouseover', (e) => {
        const btn = e.target.closest ? e.target.closest('button[data-month]') : null;
        if (btn) setPopYearText(Number(btn.dataset.month));
      });
      monthsEl.addEventListener('focusout', () => setPopYearText(viewMonth));
      pop.append(yRow, monthsEl);
    }

    function renderHeader() {
      monthNameEl.textContent = MONTHS_RU[viewMonth - 1];
      monthYearEl.textContent = String(viewYear);
      const b = bounds();
      const cur = ymValue(viewYear, viewMonth);
      const prevDisabled = cur <= ymValue(b.minY, b.minM);
      const nextDisabled = cur >= ymValue(b.maxY, b.maxM);
      for (const btn of [prevInlineBtn, prevMonthBtn]) btn.disabled = prevDisabled;
      for (const btn of [nextInlineBtn, nextMonthBtn]) btn.disabled = nextDisabled;
      let activeLabel = 'период';
      for (const [m, label] of MODE_BUTTONS) {
        modeBtnMap[m].classList.toggle('active', m === mode);
        modePopMap[m].classList.toggle('active', m === mode);
        if (m === mode) activeLabel = label;
      }
      modeBtnLabel.textContent = activeLabel;
      modeBtn.classList.toggle('open', modeMenuOpen);
      modeBtn.setAttribute('aria-expanded', modeMenuOpen ? 'true' : 'false');
      modePop.hidden = !modeMenuOpen;
      monthBtn.classList.toggle('open', popOpen);
      monthBtn.setAttribute('aria-expanded', popOpen ? 'true' : 'false');
      pop.hidden = !popOpen;
      if (popOpen) renderPopover();
    }

    function outsideCell(dayNum) {
      const cell = document.createElement('div');
      cell.className = 'cal-day outside';
      cell.setAttribute('aria-hidden', 'true');
      const num = document.createElement('span');
      num.className = 'cal-num';
      num.textContent = String(dayNum);
      const dots = document.createElement('span');
      dots.className = 'cal-dots';
      cell.append(num, dots);
      return cell;
    }

    function renderGrid() {
      grid.innerHTML = '';
      const firstKey = viewYear + '-' + pad2(viewMonth) + '-01';
      const lead = mondayOffset(firstKey);
      const total = daysInMonth(viewYear, viewMonth);
      const prevKey = shiftMonths(firstKey, -1);
      const prevTotal = daysInMonth(Number(prevKey.slice(0, 4)), Number(prevKey.slice(5, 7)));
      const today = todayKey();
      const r = currentRange();
      // Always render 6 weeks (42 cells): adjacent-month days fill the leading
      // and trailing slots as inactive numbers, keeping calendar height stable.
      for (let i = 0; i < lead; i++) {
        grid.appendChild(outsideCell(prevTotal - lead + 1 + i));
      }
      for (let d = 1; d <= total; d++) {
        const key = viewYear + '-' + pad2(viewMonth) + '-' + pad2(d);
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cal-day';
        cell.dataset.day = key;
        if (key === today) cell.classList.add('today');
        if (key > today) { cell.classList.add('future'); cell.disabled = true; }
        if (earliestDay && key < earliestDay) cell.classList.add('nodata');
        if ((mode === 'day' || mode === 'range') && r && key >= r.from && key <= r.to) {
          if (key === selectedFrom || key === selectedTo) cell.classList.add('selected');
          else cell.classList.add('in-range');
        }
        if ((mode === 'week' || mode === 'month' || mode === 'year') && r && key >= r.from && key <= r.to) cell.classList.add('in-range');
        const num = document.createElement('span');
        num.className = 'cal-num';
        num.textContent = String(d);
        const dots = document.createElement('span');
        dots.className = 'cal-dots';
        if (key <= today && (!earliestDay || key >= earliestDay)) {
          const labels = dayLabels.get(key);
          if (labels && labels.size) {
            for (const lb of CAL_LABELS) {
              if (!labels.has(lb)) continue;
              const dot = document.createElement('span');
              dot.className = 'cal-dot lb-' + lb;
              dots.appendChild(dot);
            }
          } else {
            const dot = document.createElement('span');
            dot.className = 'cal-dot ok';
            dots.appendChild(dot);
          }
        }
        const cnt = dayCounts.get(key) || 0;
        const titleDate = pad2(d) + '.' + pad2(viewMonth) + '.' + viewYear;
        cell.title = titleDate + ' — ' + (cnt ? ('событий: ' + cnt) : 'нет событий');
        cell.setAttribute('aria-label', cell.title);
        if (!cell.disabled) {
          cell.addEventListener('click', () => {
            if (suppressGridClick) return;
            // First click sets the start of a range, second click sets the end.
            // A click after a completed range starts a new range.
            if (mode === 'range' && rangePick) {
              selectedFrom = rangePick <= key ? rangePick : key;
              selectedTo = rangePick <= key ? key : rangePick;
              rangePick = null;
            } else {
              selectedFrom = key;
              selectedTo = key;
              rangePick = key;
            }
            mode = 'range';
            renderAll();
            emit();
          });
        }
        cell.append(num, dots);
        grid.appendChild(cell);
      }
      let nextDay = 1;
      while (grid.children.length < 42) {
        grid.appendChild(outsideCell(nextDay++));
      }
    }

    function clearGridAnim() {
      for (const a of gridAnims) { try { a.cancel(); } catch (e) {} }
      gridAnims = [];
      if (gridGhost && gridGhost.parentNode) gridGhost.parentNode.removeChild(gridGhost);
      gridGhost = null;
    }

    function startGridGhost() {
      clearGridAnim();
      const ghost = grid.cloneNode(true);
      ghost.classList.add('cal-grid-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      for (const b of ghost.querySelectorAll('button')) b.tabIndex = -1;
      gridView.appendChild(ghost);
      gridGhost = ghost;
      return ghost;
    }

    function runGridSlide(ghost, delta, motion) {
      if (!ghost || !grid.animate || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
        if (gridGhost === ghost) gridGhost = null;
        return;
      }
      // Default (arrows / vertical swipe): older month slides down and enters from above;
      // newer month slides up and enters from below. Horizontal fallback swipes use X.
      const axis = (motion && motion.axis) || 'y';
      const oldDir = (motion && motion.oldDir) || (delta < 0 ? 1 : -1);
      const prop = axis === 'x' ? 'X' : 'Y';
      const outT = 'translate' + prop + '(' + (oldDir * 100) + '%)';
      const inT = 'translate' + prop + '(' + (-oldDir * 100) + '%)';
      const timing = { duration: 240, easing: 'cubic-bezier(.22,.61,.36,1)' };
      const a1 = ghost.animate(
        [{ transform: 'translate' + prop + '(0%)', opacity: 1 }, { transform: outT, opacity: 0 }],
        timing
      );
      const a2 = grid.animate(
        [{ transform: inT, opacity: 0 }, { transform: 'translate' + prop + '(0%)', opacity: 1 }],
        timing
      );
      gridAnims = [a1, a2];
      Promise.all([a1.finished.catch(() => {}), a2.finished.catch(() => {})]).then(() => {
        if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        if (gridGhost === ghost) gridGhost = null;
        if (gridAnims.length === 2 && gridAnims[0] === a1) gridAnims = [];
      });
    }

    function renderAll() {
      clearGridAnim();
      renderHeader();
      renderGrid();
    }

    function stepMonth(delta, animate, motion) {
      const b = bounds();
      const cur = ymValue(viewYear, viewMonth);
      const next = Math.max(ymValue(b.minY, b.minM), Math.min(ymValue(b.maxY, b.maxM), cur + delta));
      if (next === cur) return;
      const doAnim = animate !== false;
      if (doAnim) startGridGhost(); else clearGridAnim();
      viewYear = Math.floor(next / 12);
      viewMonth = next % 12 + 1;
      popOpen = false;
      modeMenuOpen = false;
      renderHeader();
      renderGrid();
      if (doAnim) runGridSlide(gridGhost, delta, motion);
    }

    function setMode(m) {
      rangePick = null;
      if (m === 'day' || m === 'week' || m === 'month' || m === 'year') {
        const today = todayKey();
        selectedFrom = today;
        selectedTo = today;
        viewYear = Number(today.slice(0, 4));
        viewMonth = Number(today.slice(5, 7));
      }
      mode = m;
      popOpen = false;
      modeMenuOpen = false;
      renderAll();
      emit();
    }

    monthBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      popOpen = !popOpen;
      if (popOpen) modeMenuOpen = false;
      popYear = viewYear;
      renderHeader();
    });
    modeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      modeMenuOpen = !modeMenuOpen;
      if (modeMenuOpen) popOpen = false;
      renderHeader();
    });
    pop.addEventListener('click', (e) => e.stopPropagation());
    modePop.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => {
      if (popOpen || modeMenuOpen) {
        popOpen = false;
        modeMenuOpen = false;
        renderHeader();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && (popOpen || modeMenuOpen)) {
        popOpen = false;
        modeMenuOpen = false;
        renderHeader();
      }
    });

    // Swipe over the day grid:
    //   mouse: vertical down = older, up = newer; horizontal left -> right = older, right -> left = newer.
    //   touch: horizontal only (left -> right = older, right -> left = newer);
    //          vertical gestures are left to the browser for page scrolling.
    gridView.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest && e.target.closest('.cal-grid-ghost')) return;
      swipeState = {
        id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(),
        touch: e.pointerType === 'touch',
      };
    });
    gridView.addEventListener('pointermove', (e) => {
      if (!swipeState || e.pointerId !== swipeState.id) return;
      const dx = e.clientX - swipeState.x;
      const dy = e.clientY - swipeState.y;
      if (swipeState.touch) {
        // Only horizontal touch swipes are captured; vertical touch scrolls the page.
        if (Math.abs(dx) > 20 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          try { gridView.setPointerCapture(e.pointerId); } catch (err) {}
        }
        return;
      }
      if (Math.abs(dx) > 20 || Math.abs(dy) > 20) {
        try { gridView.setPointerCapture(e.pointerId); } catch (err) {}
      }
    });
    function finishSwipe(e) {
      if (!swipeState || e.pointerId !== swipeState.id) return;
      const st = swipeState;
      swipeState = null;
      const dx = e.clientX - st.x;
      const dy = e.clientY - st.y;
      const dt = Date.now() - st.t;
      if (dt >= 900) return;
      let delta = 0;
      let motion = null;
      if (st.touch) {
        // Phones: horizontal swipe only. Vertical swipes never change the month.
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          // Left -> right = older (-1), right -> left = newer (+1).
          delta = dx > 0 ? -1 : 1;
          motion = { axis: 'x', oldDir: dx > 0 ? 1 : -1 };
        }
      } else if (Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        // Top -> bottom = older (-1), bottom -> top = newer (+1).
        delta = dy > 0 ? -1 : 1;
        motion = { axis: 'y', oldDir: dy > 0 ? 1 : -1 };
      } else if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        // Left -> right = older (-1), right -> left = newer (+1).
        delta = dx > 0 ? -1 : 1;
        motion = { axis: 'x', oldDir: dx > 0 ? 1 : -1 };
      }
      if (!delta) return;
      suppressGridClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressGridClick = false; }, 120);
      stepMonth(delta, true, motion);
    }
    gridView.addEventListener('pointerup', finishSwipe);
    gridView.addEventListener('pointercancel', () => { swipeState = null; });
    gridView.addEventListener('click', (e) => {
      if (suppressGridClick) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    renderAll();

    return {
      getFilter: getFilter,
      setEvents: function (list) {
        events = list || [];
        dayLabels = new Map();
        dayCounts = new Map();
        earliestDay = null;
        const seenEvents = new Set();
        for (const e of events) {
          const key = mskDayKey(e.opened);
          if (!key) continue;
          if (!earliestDay || key < earliestDay) earliestDay = key;
          if (!dayLabels.has(key)) dayLabels.set(key, new Set());
          const set = dayLabels.get(key);
          for (const lb of eventLabels(e)) set.add(lb);
          // One event = one issue/group, regardless of affected services.
          const gk = key + '|' + eventGroupKey(e);
          if (!seenEvents.has(gk)) {
            seenEvents.add(gk);
            dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
          }
        }
        renderAll();
      },
    };
  }

  // Short mode label shown as a badge before the service name.
  const LABEL_SHORT = { rkn: 'РКН', incident: 'Сбой', maintenance: 'Техработы', annulled: 'Аннул.', hidden: 'Скрыто' };
  function labelPrefix(mode) {
    return LABEL_SHORT[mode] || (mode ? mode[0].toUpperCase() + mode.slice(1) : 'Сбой');
  }

  return { EMOJI_RE, esc, fmtTs, pluralMin, fmtDuration, modeOf, statusText, liveMinutes, labelPrefix, incidentCard, eventIconHtml, eventGroupKey, isServerEntry, countAffectedServices, sortBySummary, groupByIssue, renderEventGroup, enforceCompact, setFooterYear, fetchJson, renderPager, dataTimestamp, renderUpdated, mskDayKey, createPastCalendar };
})();
