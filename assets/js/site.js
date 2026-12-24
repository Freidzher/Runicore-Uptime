// Runicore Status — service page (uses assets/common.js)
(async function () {
  const banner = document.getElementById('banner');
  const updatedEl = document.getElementById('updated');
  const nameEl = document.getElementById('siteName');
  const statsEl = document.getElementById('stats');
  const pastEl = document.getElementById('past');
  const pastPagerEl = document.getElementById('pastPager');
  const pastCalEl = document.getElementById('pastCalendar');
  const tabs = document.getElementById('rangeTabs');
  const { EMOJI_RE, setFooterYear, fetchJson, renderPager, groupByIssue, renderEventGroup, enforceCompact, esc, dataTimestamp, renderUpdated, mskDayKey, createPastCalendar } = window.Runicore;

  setFooterYear();

  const params = new URLSearchParams(location.search);
  const slug = params.get('site') || '';
  let chart = null;
  let range = 24;
  let cachedPoints = [];
  const PAST_PAGE_SIZE = 10;
  let allPastList = [];
  let allPastGroups = [];
  let pastCal = null;
  let pastPage = 1;
  let commentsByIssue = {};
  let sumBySlug = {};

  // Point/segment colour by priority label: annulled > maintenance > rkn > actual status.
  function pointColor(p) {
    if (!p) return '#2ecc71';
    if (p.annulled) return '#8a9b8f';
    if (p.maint) return '#f1c40f';
    if (p.rkn) return '#37b6ff';
    return p.ok ? '#2ecc71' : '#ff4f6d';
  }

  // ---------- Chart tooltip (HTML: coloured labels, aligned columns) ----------
  let chartTip = null;
  function ensureChartTip() {
    if (chartTip) return chartTip;
    const card = document.querySelector('.chart-card');
    chartTip = document.createElement('div');
    chartTip.className = 'chart-tip';
    chartTip.style.display = 'none';
    if (card) card.appendChild(chartTip);
    return chartTip;
  }
  function hideChartTip() {
    if (chartTip) chartTip.style.display = 'none';
  }

  function fmtTipTs(ts) {
    return new Date(ts).toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function modeRow(label, color, countText) {
    return '<div class="ct-row"><span class="ct-ind"><span class="ct-dot" style="background:' + color + '"></span></span>' +
      '<span class="ct-txt" style="color:' + color + '">' + esc(label) + (countText ? ': ' + esc(countText) : '') + '</span></div>';
  }

  function statRow(label, value) {
    return '<div class="ct-row"><span class="ct-ind"></span>' +
      '<span class="ct-txt" style="color:var(--muted)">' + esc(label) + ': ' +
      '<span style="color:var(--text)">' + esc(value) + '</span></span></div>';
  }

  // Tooltip markup for one exact point: time, ping (status square), event mode, status.
  // Indicators sit in a fixed column so all texts align.
  function tipHtml(p) {
    const ok = !!p.ok;
    const stColor = ok ? '#2ecc71' : '#ff4f6d';
    let h = '<div class="ct-time">' + esc(fmtTipTs(p.ts)) + '</div>';
    h += '<div class="ct-row"><span class="ct-ind"><span class="ct-sq" style="background:' + stColor + '"></span></span>' +
      '<span class="ct-txt">' + esc(String(p.ms || 0)) + ' мс</span></div>';
    if (p.maint) h += modeRow('Техработы', '#f1c40f');
    if (p.rkn) h += modeRow('Ограничено РКН', '#37b6ff');
    if (p.annulled) h += modeRow('Аннулировано', '#8a9b8f');
    h += '<div class="ct-row"><span class="ct-ind"><span class="ct-dot" style="background:' + stColor + '"></span></span>' +
      '<span class="ct-txt" style="color:' + stColor + '">' + (ok ? 'Работает' : 'Сбой') + '</span></div>';
    return h;
  }

  // Tooltip markup for an aggregated bucket (dense ranges): covers the whole
  // interval, so every check is represented even when points are compressed.
  // Every label shows how many checks of the bucket it covers (k/total).
  function tipBucketHtml(b) {
    const total = String(b.count);
    const ok = b.ok;
    const stColor = ok ? '#2ecc71' : '#ff4f6d';
    let h = '<div class="ct-time">' + esc(fmtTipTs(b.t0)) + ' – ' + esc(fmtTipTs(b.t1)) + '</div>';
    h += '<div class="ct-row"><span class="ct-ind"><span class="ct-sq" style="background:' + stColor + '"></span></span>' +
      '<span class="ct-txt">Среднее: ' + esc(String(b.avgMs)) + ' мс</span></div>';
    h += statRow('Мин', String(b.minMs) + ' мс');
    h += statRow('Макс', String(b.maxMs) + ' мс');
    if (b.maintCount) h += modeRow('Техработы', '#f1c40f', b.maintCount + '/' + total);
    if (b.rknCount) h += modeRow('Ограничено РКН', '#37b6ff', b.rknCount + '/' + total);
    if (b.annulledCount) h += modeRow('Аннулировано', '#8a9b8f', b.annulledCount + '/' + total);
    if (b.down > 0) {
      h += modeRow('Сбой', '#ff4f6d', b.down + '/' + total);
    } else {
      h += modeRow('Работает', '#2ecc71', total + '/' + total);
    }
    return h;
  }

  const MAX_CHART_POINTS = 360;
  let activeChart = null;
  let activeSeries = [];
  let chartBound = false;

  function normalizePoints(raw) {
    return (raw || []).map((p) => ({
      t: Date.parse(p.ts),
      ts: p.ts,
      ms: Number(p.ms) || 0,
      ok: !!p.ok,
      code: p.code,
      maint: !!p.maint,
      rkn: !!p.rkn,
      annulled: !!p.annulled,
    })).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  }

  // Dense ranges are aggregated into time buckets so the chart stays smooth and
  // every time span remains inspectable. A bucket with any failed check is marked
  // down (and plotted at its max latency) so short outages are never hidden.
  function buildSeries(entries, rangeHours) {
    if (!entries.length) return [];
    const latest = entries[entries.length - 1].t;
    const anchor = Math.min(Date.now(), latest);
    const cutoff = anchor - rangeHours * 3600 * 1000;
    const pts = entries.filter((e) => e.t > cutoff);
    if (!pts.length) return [];
    let step = 1;
    if (pts.length > MAX_CHART_POINTS) step = Math.ceil(pts.length / MAX_CHART_POINTS);
    const buckets = [];
    for (let i = 0; i < pts.length; i += step) {
      const arr = pts.slice(i, i + step);
      if (arr.length === 1) {
        const p = arr[0];
        buckets.push({
          t: p.t, t0: p.t, t1: p.t, y: p.ms, avgMs: p.ms, minMs: p.ms, maxMs: p.ms,
          count: 1, down: p.ok ? 0 : 1, ok: p.ok,
          maint: !!p.maint, rkn: !!p.rkn, annulled: !!p.annulled,
          maintCount: p.maint ? 1 : 0, rknCount: p.rkn ? 1 : 0, annulledCount: p.annulled ? 1 : 0,
          single: p,
        });
        continue;
      }
      let sum = 0, min = Infinity, max = 0, down = 0;
      let maintCount = 0, rknCount = 0, annulledCount = 0;
      for (const p of arr) {
        sum += p.ms;
        if (p.ms < min) min = p.ms;
        if (p.ms > max) max = p.ms;
        if (!p.ok) down++;
        if (p.maint) maintCount++;
        if (p.rkn) rknCount++;
        if (p.annulled) annulledCount++;
      }
      const avg = Math.round(sum / arr.length);
      buckets.push({
        t: (arr[0].t + arr[arr.length - 1].t) / 2,
        t0: arr[0].t, t1: arr[arr.length - 1].t,
        y: down ? max : avg,
        avgMs: avg, minMs: min, maxMs: max,
        count: arr.length, down, ok: down === 0,
        maint: maintCount > 0, rkn: rknCount > 0, annulled: annulledCount > 0,
        maintCount: maintCount, rknCount: rknCount, annulledCount: annulledCount,
        single: null,
      });
    }
    return buckets;
  }

  function fmtAxisTime(v, rangeHours) {
    const opts = rangeHours <= 24
      ? { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' }
      : { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' };
    return new Date(v).toLocaleString('ru-RU', opts);
  }

  // Bind canvas listeners once: chart instances are recreated on every range
  // switch, and re-adding listeners each time used to stack stale handlers.
  function bindChartTip() {
    if (chartBound) return;
    const canvas = document.getElementById('chart');
    if (!canvas) return;
    chartBound = true;
    const tip = ensureChartTip();
    const card = tip.parentElement;

    function showAt(clientX) {
      const ch = activeChart;
      const series = activeSeries;
      if (!ch || !series || !series.length) { hideChartTip(); return; }
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      if (mx < 0 || mx > rect.width) { hideChartTip(); return; }
      const xScale = ch.scales && ch.scales.x;
      const yScale = ch.scales && ch.scales.y;
      if (!xScale || !yScale) { hideChartTip(); return; }
      const tv = xScale.getValueForPixel(mx);
      // Binary search: nearest bucket by centre timestamp (O(log n)).
      let lo = 0, hi = series.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (series[mid].t < tv) lo = mid + 1; else hi = mid;
      }
      let idx = lo;
      if (idx > 0 && Math.abs(series[idx - 1].t - tv) < Math.abs(series[idx].t - tv)) idx -= 1;
      const b = series[idx];
      if (!b) { hideChartTip(); return; }
      tip.innerHTML = b.single ? tipHtml(b.single) : tipBucketHtml(b);
      tip.style.display = '';
      const px = xScale.getPixelForValue(b.t);
      const py = yScale.getPixelForValue(b.y);
      const cardRect = card.getBoundingClientRect();
      const cx = rect.left - cardRect.left + px;
      const cy = rect.top - cardRect.top + py;
      let x = cx - tip.offsetWidth / 2;
      let y = cy - tip.offsetHeight - 12;
      if (y < 6) y = cy + 14;
      x = Math.max(6, Math.min(x, cardRect.width - tip.offsetWidth - 6));
      y = Math.max(6, Math.min(y, cardRect.height - tip.offsetHeight - 6));
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    }

    canvas.addEventListener('mousemove', (ev) => showAt(ev.clientX));
    canvas.addEventListener('mouseleave', hideChartTip);
    // Touch: swipe left/right moves the tooltip across points/buckets.
    // touch-action: pan-y (CSS) keeps vertical page scrolling working.
    canvas.addEventListener('touchstart', (ev) => {
      if (ev.touches && ev.touches.length) showAt(ev.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('touchmove', (ev) => {
      if (ev.touches && ev.touches.length) showAt(ev.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('touchend', hideChartTip);
    canvas.addEventListener('touchcancel', hideChartTip);
  }

  function renderChart(entries) {
    const buckets = buildSeries(entries, range);
    activeSeries = buckets;
    hideChartTip();
    const canvas = document.getElementById('chart');
    if (chart) { chart.destroy(); chart = null; }
    if (!canvas) return;
    if (!buckets.length) { activeChart = null; return; }
    const isAgg = buckets.some((b) => b.count > 1);
    const pointRadii = buckets.map((b) => {
      const flagged = !b.ok || b.maint || b.rkn || b.annulled;
      if (isAgg) return flagged ? 3.5 : 1.2;
      return (b.maint || b.rkn) ? 3.5 : 2;
    });
    chart = new Chart(canvas, {
      type: 'line',
      data: {
        datasets: [{
          data: buckets.map((b) => ({ x: b.t, y: b.y })),
          parsing: false,
          normalized: true,
          borderColor: '#2ecc71',
          backgroundColor: 'rgba(46,204,113,.12)',
          pointBackgroundColor: buckets.map((b) => (b.ok ? '#2ecc71' : '#ff4f6d')),
          pointBorderColor: buckets.map(pointColor),
          pointRadius: pointRadii,
          pointHoverRadius: pointRadii,
          borderWidth: 2,
          fill: true,
          tension: 0.25,
          segment: {
            borderColor: (ctx) => {
              const p0 = buckets[ctx.p0DataIndex];
              const p1 = buckets[ctx.p1DataIndex];
              return (p0 && p0.ok && p1 && p1.ok) ? '#2ecc71' : '#ff4f6d';
            },
          },
        }],
      },
      options: {
        animation: false,
        responsive: true,
        parsing: false,
        events: [],
        plugins: {
          legend: { display: false },
          // Built-in tooltip disabled: the HTML tooltip (.chart-tip) provides
          // coloured labels aligned in columns.
          tooltip: { enabled: false },
        },
        scales: {
          x: {
            type: 'linear',
            bounds: 'data',
            ticks: {
              color: 'rgba(255,255,255,0.4)', maxTicksLimit: 8,
              callback: (v) => fmtAxisTime(v, range),
            },
            grid: { display: false },
          },
          y: {
            ticks: { color: 'rgba(255,255,255,0.4)' },
            grid: { color: 'rgba(46, 204, 113, 0.08)' },
            beginAtZero: true,
          },
        },
      },
    });
    activeChart = chart;
    bindChartTip();
  }

  async function load() {
    try {
      const [summary, points, log, comments, incidents] = await Promise.all([
        fetchJson('history/summary.json'),
        fetchJson('api/' + slug + '/points.json').catch(() => []),
        fetchJson('api/incidents-log.json').catch(() => []),
        fetchJson('api/issue-comments.json').catch(() => ({})),
        fetchJson('api/incidents.json').catch(() => ({})),
      ]);
      cachedPoints = normalizePoints(points || []);
      commentsByIssue = comments || {};
      const s = summary.find((x) => x.slug === slug);
      if (!s) { banner.className = 'banner fail'; banner.textContent = 'Сайт не найден'; return; }
      const clean = s.name.replace(EMOJI_RE, '').trim();
      document.title = clean + ' — Runicore';
      nameEl.textContent = clean;

      renderUpdated(updatedEl, dataTimestamp(summary));

      const favEl = document.getElementById('siteFavicon');
      if (favEl) {
        if (s.icon) {
          favEl.src = 'api/' + slug + '/' + s.icon;
          favEl.style.display = '';
          favEl.onerror = () => { favEl.style.display = 'none'; };
        } else {
          const emoji = (s.name.match(EMOJI_RE) || [''])[0];
          if (emoji) {
            favEl.outerHTML = '<span id="siteFavicon" style="font-size:28px; vertical-align:middle; margin-right:10px; -webkit-text-fill-color:initial; background:none;">' + emoji + '</span>';
          }
        }
      }

      const up = s.status === 'up';
      // Service under maintenance / RKN restrictions (active event for this slug).
      const isMaint = Object.values(incidents || {}).some((i) => i.maintenance && i.slug === slug);
      const isRkn = Object.values(incidents || {}).some((i) => (i.mode || '') === 'rkn' && i.slug === slug);
      banner.style.display = 'none';
      const dotEl = document.getElementById('siteDot');
      if (dotEl) {
        dotEl.className = 'dot ' + (up ? 'up' : 'down') + (isMaint ? ' maint' : (isRkn ? ' rkn' : ''));
        dotEl.style.display = '';
      }

      const stats = [
        { v: s.timeDay + ' мс', l: 'Отклик 24ч' }, { v: s.timeWeek + ' мс', l: 'Отклик 7д' },
        { v: s.timeMonth + ' мс', l: 'Отклик 30д' }, { v: s.timeYear + ' мс', l: 'Отклик 1г' },
        { v: s.uptimeDay, l: 'Аптайм 24ч' }, { v: s.uptimeWeek, l: 'Аптайм 7д' },
        { v: s.uptimeMonth, l: 'Аптайм 30д' }, { v: s.uptimeYear, l: 'Аптайм 1г' },
      ];
      statsEl.innerHTML = '';
      for (const st of stats) {
        const d = document.createElement('div');
        d.className = 'stat';
        d.innerHTML = '<div class="v"></div><div class="l"></div>';
        d.querySelector('.v').textContent = st.v;
        d.querySelector('.l').textContent = st.l;
        statsEl.appendChild(d);
      }

      renderChart(cachedPoints);

      sumBySlug = {};
      for (const x of summary) sumBySlug[x.slug] = x;

      // Active events of this service (from incidents.json), newest first.
      const activeList = Object.values(incidents || {})
        .filter((i) => i.slug === slug && (i.mode || 'incident') !== 'hidden')
        .sort((a, b) => (b.issue_number || 0) - (a.issue_number || 0));
      // Safety: an active issue must never appear under "past".
      const activeNums = new Set(activeList.map((i) => i.issue_number));
      const activeGroups = groupByIssue(activeList, sumBySlug)
        .sort((a, b) => ((b.main.issue_number || 0) - (a.main.issue_number || 0)));
      const activeEl = document.getElementById('activeIncidents');
      if (activeEl) {
        activeEl.innerHTML = '';
        for (const g of activeGroups) renderEventGroup(activeEl, g, true, sumBySlug, commentsByIssue);
        enforceCompact(activeEl);
      }
      const activeTitle = document.getElementById('activeTitle');
      if (activeTitle) {
        activeTitle.textContent = '⚡️ Активные события' + (activeGroups.length ? ' (' + activeGroups.length + ')' : '');
        activeTitle.style.display = activeGroups.length ? '' : 'none';
      }

      const pastList = (log || []).filter((i) => i.slug === slug && !i.hidden && !activeNums.has(i.issue_number))
        .sort((a, b) => (b.issue_number || 0) - (a.issue_number || 0));
      allPastList = pastList;
      const pastTitle = document.getElementById('pastTitle');
      if (!pastCal && pastCalEl) {
        pastCal = createPastCalendar({
          mount: pastCalEl,
          onChange: () => applyPastFilter(true),
        });
      }
      if (pastCal) pastCal.setEvents(allPastList);
      const hasPast = allPastList.length > 0;
      if (pastCalEl) pastCalEl.style.display = hasPast ? '' : 'none';
      if (pastTitle) pastTitle.style.display = hasPast ? '' : 'none';
      if (hasPast) {
        applyPastFilter(false);
      } else {
        allPastGroups = [];
        pastEl.innerHTML = '';
        pastPagerEl.style.display = 'none';
      }
    } catch (e) {
      banner.className = 'banner fail';
      banner.textContent = '⚠ Не удалось загрузить данные';
    }
  }

  // Keep past events whose start day (MSK) falls inside the calendar range.
  function applyPastFilter(resetPage) {
    const f = pastCal ? pastCal.getFilter() : null;
    const list = (f && f.from)
      ? allPastList.filter((e) => {
        const day = mskDayKey(e.opened);
        return day >= f.from && day <= f.to;
      })
      : allPastList;
    allPastGroups = groupByIssue(list, sumBySlug)
      .sort((a, b) => ((b.main.issue_number || 0) - (a.main.issue_number || 0)));
    const pastTitle = document.getElementById('pastTitle');
    if (pastTitle) pastTitle.textContent = '✅ Прошлые события (' + allPastGroups.length + ')';
    if (resetPage) pastPage = 1;
    renderPast();
  }

  // Render the current page of past events.
  function renderPast() {
    const total = Math.max(1, Math.ceil(allPastGroups.length / PAST_PAGE_SIZE));
    if (pastPage > total) pastPage = total;
    if (pastPage < 1) pastPage = 1;
    const start = (pastPage - 1) * PAST_PAGE_SIZE;
    pastEl.innerHTML = '';
    if (!allPastGroups.length) {
      const empty = document.createElement('div');
      empty.className = 'past-empty';
      empty.textContent = 'За выбранный период событий нет';
      pastEl.appendChild(empty);
    } else {
      for (const g of allPastGroups.slice(start, start + PAST_PAGE_SIZE)) {
        renderEventGroup(pastEl, g, !g.main.resolved, sumBySlug, commentsByIssue);
      }
      enforceCompact(pastEl);
    }
    renderPager(pastPagerEl, total, pastPage, (p) => { pastPage = p; renderPast(); });
  }

  if (tabs) {
    tabs.addEventListener('click', (e) => {
      if (e.target.tagName !== 'BUTTON') return;
      range = Number(e.target.dataset.r);
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === e.target));
      renderChart(cachedPoints);
    });
    tabs.querySelector('button[data-r="24"]').classList.add('active');
  }

  // Re-check wrapping once web fonts are loaded (metrics change after render).
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      enforceCompact(document.getElementById('activeIncidents'));
      enforceCompact(pastEl);
    });
  }

  await load();
  setInterval(load, 60000);
})();
