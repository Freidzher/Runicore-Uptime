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
      rightInner += '<span class="ev-dur"' + durTitle + '>🕑 ' + durHtml + '</span>';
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

  // Group events by issue_number: the group head goes first, the rest are
  // affected services of the same incident.
  function groupByIssue(entries, sumBySlug) {
    const map = new Map();
    const order = [];
    for (const e of entries) {
      // event_id groups siblings that have separate issues/links but belong to
      // the same outage; otherwise fall back to the issue number.
      const k = e.event_id ? ('e:' + e.event_id)
        : ((e.issue_number != null) ? ('#' + e.issue_number) : ('s:' + (e.slug || '')));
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
      return { key: k, main: arr[0], others: arr.slice(1) };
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
    label.textContent = 'Затронуто сервисов: ' + (group.others.length + 1);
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
      const wrapped = meta.scrollHeight > meta.clientHeight + 1 || name.getClientRects().length > 1;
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
      const meta = card.querySelector('.ev-meta');
      const name = card.querySelector('b');
      popup.textContent = [name ? name.textContent.trim() : '',
                            meta ? meta.textContent.trim() : '',
                            dur.textContent.trim()].filter(Boolean).join(' · ');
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

  // Short mode label shown as a badge before the service name.
  const LABEL_SHORT = { rkn: 'РКН', incident: 'Сбой', maintenance: 'Техработы', annulled: 'Аннул.', hidden: 'Скрыто' };
  function labelPrefix(mode) {
    return LABEL_SHORT[mode] || (mode ? mode[0].toUpperCase() + mode.slice(1) : 'Сбой');
  }

  return { EMOJI_RE, esc, fmtTs, pluralMin, fmtDuration, modeOf, statusText, liveMinutes, labelPrefix, incidentCard, eventIconHtml, groupByIssue, renderEventGroup, enforceCompact, setFooterYear, fetchJson, renderPager, dataTimestamp, renderUpdated };
})();
