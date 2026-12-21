/* Runicore Snow */
/* CONFIG_START */
window.RunicoreSnowConfig = window.RunicoreSnowConfig || {
  enabled: true,
  density: 2,
  speed: 1,
  buttonBg: 'rgba(15, 15, 20, 0.55)'
};
/* CONFIG_END */
(function () {
  'use strict';
  if (window.RunicoreSnow) return;

  var STORAGE_KEY = 'runicore_snow_enabled';

  var cfg = { enabled: true, density: 1, speed: 1, buttonBg: 'rgba(15, 15, 20, 0.55)' };
  var initialized = false;
  var manualConfig = false;
  var enabled = false;
  var canvas = null;
  var ctx = null;
  var toggleBtn = null;
  var flakes = [];
  var rafId = 0;
  var running = false;
  var lastTs = 0;
  var viewW = 0;
  var viewH = 0;
  var dpr = 1;
  var resizeTimer = 0;
  var reduceMotion = false;

  try {
    reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {}

  var api = {
    enable: function () { return setEnabled(true, true); },
    disable: function () { return setEnabled(false, true); },
    toggle: function () { return setEnabled(!enabled, true); },
    isEnabled: function () { return !!enabled; },
    configure: configure
  };
  window.RunicoreSnow = api;

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function rand(min, max) { return min + Math.random() * (max - min); }

  function readStored() {
    try {
      var v = window.localStorage.getItem(STORAGE_KEY);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (e) {}
    return null;
  }

  function writeStored(on) {
    try { window.localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch (e) {}
  }

  function mergeConfig(obj) {
    if (typeof obj === 'boolean') { cfg.enabled = obj; return; }
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.enabled === 'boolean') cfg.enabled = obj.enabled;
    var d = parseFloat(obj.density);
    if (!isNaN(d)) cfg.density = clamp(d, 0.2, 2);
    var s = parseFloat(obj.speed);
    if (!isNaN(s)) cfg.speed = clamp(s, 0.3, 2.5);
    if (typeof obj.buttonBg === 'string' && obj.buttonBg.trim()) cfg.buttonBg = obj.buttonBg.trim();
  }

  function injectStyles() {
    if (document.getElementById('runicore-snow-styles')) return;
    var css = [
      '.runicore-snow-canvas{position:fixed;top:0;left:0;width:100%;height:100%;display:block;pointer-events:none;user-select:none;-webkit-user-select:none;z-index:0;opacity:0;transition:opacity .8s ease;}',
      '.runicore-snow-canvas.is-ready{opacity:1;}',
      '.runicore-snow-canvas.is-off{display:none;}',
      '.runicore-snow-toggle{position:fixed;left:18px;bottom:18px;width:40px;height:40px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:var(--runicore-btn-bg,rgba(15,15,20,.55));color:#eaf4ff;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:1400;opacity:.78;box-shadow:0 4px 14px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:opacity .2s,filter .2s,transform .2s;}',
      '@media (hover:hover) and (pointer:fine){.runicore-snow-toggle:hover{opacity:1;filter:brightness(1.3);}.runicore-snow-toggle.is-off:hover{opacity:1;}}',
      '.runicore-snow-toggle:active{transform:scale(.96);}',
      '.runicore-snow-toggle:focus-visible{outline:2px solid #eaf4ff;outline-offset:2px;}',
      '.runicore-snow-toggle svg{width:20px;height:20px;display:block;}',
      '.runicore-snow-toggle .runicore-snow-flake{opacity:1;}',
      '.runicore-snow-toggle .runicore-snow-cross{opacity:0;transition:opacity .2s;}',
      '.runicore-snow-toggle.is-off{opacity:.4;}',
      '.runicore-snow-toggle.is-off .runicore-snow-cross{opacity:1;}',
      '.runicore-snow-toggle--lifted{bottom:68px;}',
      '@media (prefers-reduced-motion:reduce){.runicore-snow-canvas{transition:none;}.runicore-snow-toggle,.runicore-snow-toggle .runicore-snow-flake,.runicore-snow-toggle .runicore-snow-cross{transition:none;}}'
    ].join('');
    var style = document.createElement('style');
    style.id = 'runicore-snow-styles';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function createToggle() {
    if (toggleBtn) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'runicore-snow-toggle';
    if (document.querySelector('.bonus-fab')) btn.classList.add('runicore-snow-toggle--lifted');
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<g class="runicore-snow-flake">' +
          '<line x1="12" y1="2" x2="12" y2="22"></line>' +
          '<line x1="2" y1="12" x2="22" y2="12"></line>' +
          '<line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>' +
          '<line x1="19.07" y1="4.93" x2="4.93" y2="19.07"></line>' +
          '<path d="M9 4l3 2 3-2M9 20l3-2 3 2M4 9l2 3-2 3M20 9l-2 3 2 3"></path>' +
        '</g>' +
        '<g class="runicore-snow-cross">' +
          '<line x1="0.5" y1="0.5" x2="23.5" y2="23.5"></line>' +
          '<line x1="23.5" y1="0.5" x2="0.5" y2="23.5"></line>' +
        '</g>' +
      '</svg>';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      api.toggle();
      btn.blur();
    });
    document.body.appendChild(btn);
    toggleBtn = btn;
    updateToggle();
  }

  function updateToggle() {
    if (!toggleBtn) return;
    var label = enabled ? 'Отключить снег' : 'Включить снег';
    toggleBtn.classList.toggle('is-off', !enabled);
    toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    toggleBtn.setAttribute('aria-label', label);
    toggleBtn.setAttribute('title', label);
  }

  function makeFlake(initial) {
    var big = Math.random() < 0.18;
    var r = big ? rand(1.8, 2.8) : rand(0.7, 1.7);
    return {
      x: rand(-20, viewW + 20),
      y: initial ? rand(-viewH * 0.25, viewH) : rand(-40, -10),
      r: r,
      vy: rand(16, 34) + r * 6,
      vx: rand(-7, 9),
      sway: rand(6, 20),
      swaySpeed: rand(0.5, 1.3),
      phase: rand(0, Math.PI * 2),
      alpha: rand(0.28, 0.62),
      star: big && Math.random() < 0.55,
      rot: rand(0, Math.PI * 2),
      rotSpeed: rand(-0.5, 0.5)
    };
  }

  function targetCount() {
    var base = Math.round((viewW < 600 ? 30 : 62) * cfg.density);
    return Math.max(12, Math.min(140, base));
  }

  function ensureFlakes() {
    var target = targetCount();
    var initial = flakes.length === 0;
    while (flakes.length < target) flakes.push(makeFlake(initial));
    if (flakes.length > target) flakes.length = target;
  }

  function resize() {
    if (!canvas || !ctx) return;
    viewW = window.innerWidth || document.documentElement.clientWidth || 0;
    viewH = window.innerHeight || document.documentElement.clientHeight || 0;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ensureFlakes();
  }

  function draw(ts) {
    if (!running) return;
    if (!lastTs) lastTs = ts;
    var dt = Math.min((ts - lastTs) / 1000, 0.05);
    lastTs = ts;
    var t = ts / 1000;
    var speed = cfg.speed;

    ctx.clearRect(0, 0, viewW, viewH);

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy * speed * dt;
      f.x += (f.vx * speed + Math.cos(t * f.swaySpeed * speed + f.phase) * f.sway * speed) * dt;
      f.rot += f.rotSpeed * speed * dt;

      if (f.y - f.r > viewH + 10) {
        f.y = -10 - f.r;
        f.x = rand(-10, viewW + 10);
      }
      if (f.x < -30) f.x = viewW + 25;
      else if (f.x > viewW + 30) f.x = -25;

      ctx.globalAlpha = f.alpha;
      if (f.star) {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.6, f.r * 0.38);
        ctx.lineCap = 'round';
        var len = f.r * 2.1;
        ctx.beginPath();
        for (var k = 0; k < 3; k++) {
          var a = (Math.PI / 3) * k;
          var dx = Math.cos(a) * len;
          var dy = Math.sin(a) * len;
          ctx.moveTo(-dx, -dy);
          ctx.lineTo(dx, dy);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    rafId = window.requestAnimationFrame(draw);
  }

  function start() {
    if (running || !enabled || !canvas || !ctx || document.hidden) return;
    running = true;
    lastTs = 0;
    rafId = window.requestAnimationFrame(draw);
  }

  function stop() {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (ctx) ctx.clearRect(0, 0, viewW, viewH);
  }

  function emit(name) {
    if (typeof window.CustomEvent !== 'function') return;
    try {
      document.dispatchEvent(new CustomEvent(name, {
        detail: { enabled: enabled, density: cfg.density, speed: cfg.speed }
      }));
    } catch (e) {}
  }

  function onVisibility() {
    if (document.hidden) {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else if (enabled) {
      start();
    }
  }

  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 120);
  }

  function setEnabled(on, persist) {
    on = !!on;
    enabled = on;
    if (persist) writeStored(on);
    if (canvas) {
      if (on) {
        canvas.classList.remove('is-off');
        window.requestAnimationFrame(function () {
          if (canvas && enabled) canvas.classList.add('is-ready');
        });
      } else {
        canvas.classList.remove('is-ready');
        canvas.classList.add('is-off');
      }
    }
    updateToggle();
    if (on) start();
    else stop();
    emit('runicoresnow:change');
    return enabled;
  }

  function applyTheme() {
    document.documentElement.style.setProperty('--runicore-btn-bg', cfg.buttonBg);
  }

  function configure(next) {
    if (!next || typeof next !== 'object') return api;
    manualConfig = true;
    var wantEnabled = typeof next.enabled === 'boolean' ? next.enabled : null;
    mergeConfig(next);
    if (initialized) {
      applyTheme();
      if (wantEnabled !== null) setEnabled(wantEnabled, false);
      if (canvas) ensureFlakes();
      if (wantEnabled === null) emit('runicoresnow:change');
    }
    return api;
  }

  function initDom() {
    injectStyles();
    applyTheme();
    canvas = document.createElement('canvas');
    canvas.className = 'runicore-snow-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) return false;
    document.body.appendChild(canvas);
    createToggle();
    resize();
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return true;
  }

  function startWithConfig() {
    if (initialized) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', startWithConfig, { once: true });
      return;
    }
    if (!initDom()) return;
    initialized = true;

    var stored = readStored();
    var initial;
    if (manualConfig) initial = cfg.enabled;
    else if (stored !== null) initial = stored;
    else if (reduceMotion) initial = false;
    else initial = cfg.enabled;

    setEnabled(initial, false);
    emit('runicoresnow:ready');
  }

  function boot() {
    if (initialized) return;
    if (!manualConfig) mergeConfig(window.RunicoreSnowConfig);
    startWithConfig();
  }

  var bootScheduled = false;
  function scheduleBoot() {
    if (bootScheduled) return;
    bootScheduled = true;
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(boot, { timeout: 1500 });
    } else {
      setTimeout(boot, 300);
    }
  }

  var fallbackTimer = setTimeout(scheduleBoot, 4000);
  if (document.readyState === 'complete') {
    clearTimeout(fallbackTimer);
    scheduleBoot();
  } else {
    window.addEventListener('load', function () {
      clearTimeout(fallbackTimer);
      scheduleBoot();
    }, { once: true });
  }
})();
