/* ==========================================================================
   TravelMind · Lucian UX/UI 动效增强脚本
   首页：#219 圆形扩散明暗切换 / #237 Hero 遮罩标题 / #228 光标照亮卡片边框
   方案页：#370 滚动点亮时间轴 / #098 逐位滚动数字 / #461 登机牌 3D 路线卡 / #228 摘要卡光环
   ========================================================================== */
(function () {
  "use strict";

  const reducedMotionQuery =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointerQuery =
    window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)");

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function hasFinePointer() {
    return Boolean(finePointerQuery && finePointerQuery.matches);
  }

  /* ========================================================================
     #219 Circular-reveal dark mode
     Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#219
     ======================================================================== */
  function syncThemeAria(button) {
    if (!button) return;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    button.setAttribute("aria-pressed", String(isDark));
  }

  function toggleThemeWithReveal(button, applyTheme) {
    if (typeof applyTheme !== "function") return;

    const triggerSpin = () => {
      if (!button || isReducedMotion()) return;
      button.classList.remove("u219-spinning");
      void button.offsetWidth;
      button.classList.add("u219-spinning");
      window.setTimeout(() => button.classList.remove("u219-spinning"), 650);
    };

    if (
      isReducedMotion() ||
      typeof document.startViewTransition !== "function" ||
      !button
    ) {
      applyTheme();
      syncThemeAria(button);
      triggerSpin();
      return;
    }

    const rect = button.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = Math.hypot(
      Math.max(cx, window.innerWidth - cx),
      Math.max(cy, window.innerHeight - cy),
    );

    const html = document.documentElement;
    html.classList.add("u219-switching");

    let transition;
    try {
      transition = document.startViewTransition(() => {
        applyTheme();
        syncThemeAria(button);
      });
    } catch (err) {
      html.classList.remove("u219-switching");
      applyTheme();
      syncThemeAria(button);
      triggerSpin();
      return;
    }

    transition.ready
      .then(() => {
        triggerSpin();
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`,
              `circle(${Math.ceil(maxRadius)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`,
            ],
          },
          {
            duration: 700,
            easing: "cubic-bezier(.65,0,.35,1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {
        /* 浏览器中止或不支持 pseudoElement 时静默降级 */
      });

    transition.finished.finally(() => {
      html.classList.remove("u219-switching");
    });
  }

  /* ========================================================================
     #237 Line-by-line mask reveal headline
     Lucian UX/UI Prompt #237 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#237
     ======================================================================== */
  function initHeroHeadline() {
    const headline = document.getElementById("heroHeadline");
    const heroBanner = document.getElementById("heroBanner");
    if (!headline) return;

    const underline = headline.querySelector(".u237-u");
    const inners = headline.querySelectorAll(".u237-in");
    const lastInner = inners[inners.length - 1];
    let drawTimer = 0;
    let wasHidden = false;

    function layoutUnderline() {
      if (!underline || !lastInner) return;
      const headRect = headline.getBoundingClientRect();
      const lastRect = lastInner.getBoundingClientRect();
      if (!headRect.width || !lastRect.width) return;
      const width = Math.max(80, Math.min(headRect.width, lastInner.offsetWidth + 10));
      const top = lastRect.bottom - headRect.top - 4;
      underline.style.width = `${Math.round(width)}px`;
      underline.style.top = `${Math.round(top)}px`;
    }

    function play() {
      window.clearTimeout(drawTimer);
      headline.classList.remove("is-in", "is-drawn");
      if (isReducedMotion()) {
        headline.classList.add("is-in", "is-drawn");
        layoutUnderline();
        return;
      }
      void headline.offsetWidth;
      requestAnimationFrame(() => {
        if (!headline.isConnected) return;
        headline.classList.add("is-in");
        layoutUnderline();
        drawTimer = window.setTimeout(() => {
          if (headline.isConnected) {
            layoutUnderline();
            headline.classList.add("is-drawn");
          }
        }, 950);
      });
    }

    window.addEventListener("resize", layoutUnderline, { passive: true });

    if (heroBanner && "IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (!entry.isIntersecting) {
            wasHidden = true;
          } else if (wasHidden) {
            wasHidden = false;
            play();
          }
        },
        { threshold: 0.15 },
      );
      io.observe(heroBanner);
    }

    play();
  }

  /* ========================================================================
     #228 Cursor-lit glowing card borders
     Lucian UX/UI Prompt #228 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#228
     ======================================================================== */
  function mountCardGlow(container, selector) {
    if (!container || !hasFinePointer()) return () => {};
    const cards = Array.from(container.querySelectorAll(selector));
    if (!cards.length) return () => {};

    cards.forEach((card) => card.classList.add("u228-c"));

    let pointer = { x: -500, y: -500 };
    let opacity = 0;
    let targetOpacity = 0;
    let rafId = 0;
    let lastTime = 0;

    function apply() {
      const containerRect = container.getBoundingClientRect();
      if (!containerRect.width) return;
      const scale = container.offsetWidth / (containerRect.width || 1);
      cards.forEach((card) => {
        const rect = card.getBoundingClientRect();
        const lx = pointer.x - (rect.left - containerRect.left) * scale;
        const ly = pointer.y - (rect.top - containerRect.top) * scale;
        card.style.setProperty("--cx", `${lx.toFixed(1)}px`);
        card.style.setProperty("--cy", `${ly.toFixed(1)}px`);
        card.style.setProperty("--o", opacity.toFixed(3));
      });
    }

    function frame(now) {
      rafId = 0;
      if (!container.isConnected) return;
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const rate = targetOpacity ? 8 : 2.5;
      opacity += (targetOpacity - opacity) * (isReducedMotion() ? 1 : Math.min(1, dt * rate));
      apply();
      if (Math.abs(targetOpacity - opacity) > 0.005) {
        rafId = requestAnimationFrame(frame);
      }
    }

    function kick() {
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(frame);
      }
    }

    function onMove(event) {
      const rect = container.getBoundingClientRect();
      if (!rect.width) return;
      const scale = container.offsetWidth / (rect.width || 1);
      pointer = {
        x: (event.clientX - rect.left) * scale,
        y: (event.clientY - rect.top) * scale,
      };
      targetOpacity = 1;
      apply();
      kick();
    }

    function onLeave() {
      targetOpacity = 0;
      kick();
    }

    container.addEventListener("pointermove", onMove, { passive: true });
    container.addEventListener("pointerleave", onLeave, { passive: true });
    apply();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerleave", onLeave);
    };
  }

  /* ========================================================================
     #370 Timeline that lights up
     Lucian UX/UI Prompt #370 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#370
     ======================================================================== */
  function mountTimelines(rootEl) {
    const timelines = Array.from(rootEl.querySelectorAll(".day-card .timeline"));
    if (!timelines.length) return () => {};

    const cleanups = [];
    const tracked = [];

    timelines.forEach((tl) => {
      const cards = Array.from(tl.querySelectorAll(".activity-card"));
      if (!cards.length) return;

      tl.classList.add("u370-tl");
      let line = tl.querySelector(":scope > .u370-ln");
      if (!line) {
        line = document.createElement("span");
        line.className = "u370-ln";
        line.setAttribute("aria-hidden", "true");
        line.innerHTML = "<i></i>";
        tl.insertBefore(line, tl.firstChild);
      }

      cards.forEach((card) => {
        card.classList.add("u370-ev");
        if (!card.querySelector(":scope > .u370-dot")) {
          const dot = document.createElement("span");
          dot.className = "u370-dot";
          dot.setAttribute("aria-hidden", "true");
          card.insertBefore(dot, card.firstChild);
        }
      });

      const details = tl.closest("details.day-card");
      tracked.push({ tl, line, cards, details });
    });

    if (!tracked.length) return () => {};

    let rafId = 0;

    function draw() {
      rafId = 0;
      const ws = document.getElementById("workspaceScroll");
      const wsRect = ws ? ws.getBoundingClientRect() : null;
      const viewTop = wsRect && ws.scrollHeight > ws.clientHeight + 4 ? wsRect.top : 0;
      const viewHeight =
        wsRect && ws.scrollHeight > ws.clientHeight + 4 ? wsRect.height : window.innerHeight;
      const triggerY = viewTop + viewHeight * 0.68;

      tracked.forEach(({ line, cards, details }) => {
        if (details && !details.open) return;
        const lineRect = line.getBoundingClientRect();
        if (lineRect.height <= 0) return;
        const tip = triggerY - lineRect.top;
        const p = isReducedMotion() ? 1 : Math.max(0, Math.min(1, tip / lineRect.height));
        line.style.setProperty("--p", p.toFixed(4));

        cards.forEach((card) => {
          const cardRect = card.getBoundingClientRect();
          const reached = isReducedMotion() || cardRect.top + 28 <= triggerY;
          card.classList.toggle("u370-on", reached);
        });
      });
    }

    function scheduleDraw() {
      if (!rafId) rafId = requestAnimationFrame(draw);
    }

    document.addEventListener("scroll", scheduleDraw, { passive: true, capture: true });
    window.addEventListener("resize", scheduleDraw, { passive: true });
    cleanups.push(() => {
      document.removeEventListener("scroll", scheduleDraw, true);
      window.removeEventListener("resize", scheduleDraw);
    });

    tracked.forEach(({ details }) => {
      if (!details) return;
      const onToggle = () => {
        if (details.open) scheduleDraw();
      };
      details.addEventListener("toggle", onToggle);
      cleanups.push(() => details.removeEventListener("toggle", onToggle));
    });

    scheduleDraw();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      cleanups.forEach((fn) => fn());
    };
  }

  /* ========================================================================
     #098 Live metric with rolling digits
     Lucian UX/UI Prompt #098 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#098
     ======================================================================== */
  const lastMetricText = new Map();

  function renderRollingNumber(node, targetStr, metricKey, labelPrefix) {
    if (!node || !targetStr) return;

    const prevStr = lastMetricText.get(metricKey) || "";
    lastMetricText.set(metricKey, targetStr);

    node.setAttribute("aria-label", labelPrefix ? `${labelPrefix} ${targetStr}` : targetStr);

    if (isReducedMotion()) {
      node.textContent = targetStr;
      return;
    }

    const samePattern =
      Boolean(prevStr) && prevStr.replace(/\d/g, "0") === targetStr.replace(/\d/g, "0");
    const startChars = samePattern ? prevStr.split("") : targetStr.replace(/\d/g, "0").split("");
    const targetChars = targetStr.split("");

    const wrap = document.createElement("span");
    wrap.className = "u098-num";
    wrap.setAttribute("aria-hidden", "true");

    const cols = [];
    targetChars.forEach((ch, idx) => {
      const span = document.createElement("span");
      if (/\d/.test(ch)) {
        span.className = "u098-col";
        span.style.setProperty("--d", startChars[idx] || "0");
        span.style.setProperty("--i", String(idx));
        span.innerHTML =
          "<span>0</span><span>1</span><span>2</span><span>3</span><span>4</span>" +
          "<span>5</span><span>6</span><span>7</span><span>8</span><span>9</span>";
        cols.push({ el: span, digit: ch });
      } else {
        span.className = "u098-sym";
        span.textContent = ch;
      }
      wrap.appendChild(span);
    });

    node.textContent = "";
    node.appendChild(wrap);
    void wrap.offsetWidth;

    requestAnimationFrame(() => {
      if (!wrap.isConnected) return;
      cols.forEach(({ el, digit }) => {
        el.style.setProperty("--d", digit);
      });
    });
  }

  function mountRollingMetrics(rootEl) {
    const moneyNode = rootEl.querySelector("[data-countup-money]");
    if (moneyNode) {
      const val = Number(moneyNode.dataset.countupMoney);
      if (Number.isFinite(val) && val > 0) {
        const formatted = `¥${Math.round(val).toLocaleString("zh-CN")}`;
        renderRollingNumber(moneyNode, formatted, "budget-total", "预计总预算");
      }
    }

    const scoreNode = rootEl.querySelector("[data-countup-int]");
    if (scoreNode) {
      const val = Number(scoreNode.dataset.countupInt);
      if (Number.isFinite(val) && val > 0) {
        renderRollingNumber(scoreNode, String(Math.round(val)), "route-score", "路线体检分");
      }
    }
  }

  /* ========================================================================
     #461 Boarding pass (3D tilt + holographic sheen + plane arc)
     Lucian UX/UI Prompt #461 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#461
     ======================================================================== */
  function mountBoardingPass(rootEl) {
    const card = rootEl.querySelector("#overviewSection .hero-side");
    if (!card) return () => {};

    card.classList.add("u461-card");

    const label = card.querySelector(".hero-route-label");
    const route = card.querySelector(".hero-route");
    const tags = card.querySelector(".hero-tags");
    [label, route, tags].forEach((el) => el && el.classList.add("u461-lay"));

    if (route && !route.querySelector(".u461-pa")) {
      const arrowSpan = route.querySelector("span");
      if (arrowSpan && arrowSpan.textContent.trim() === "→") {
        arrowSpan.className = "u461-pa";
        arrowSpan.setAttribute("aria-label", "至");
        arrowSpan.innerHTML =
          '<svg class="u461-arc" viewBox="0 0 60 26" preserveAspectRatio="none" aria-hidden="true">' +
          '<path d="M3 22C14 4 46 4 57 22"/></svg>' +
          '<span class="u461-pl" aria-hidden="true"><svg viewBox="0 0 24 24">' +
          '<path d="M21.6 12c0-.85-.75-1.4-1.6-1.4h-5.1L9.9 3.4H7.6l2.5 7.2H5.4L3.7 8.5H2.1l.95 3.5-.95 3.5h1.6l1.7-2.1h4.7l-2.5 7.2h2.3l5-7.2H20c.85 0 1.6-.55 1.6-1.4z"/>' +
          "</svg></span>";
      }
    }

    if (!card.querySelector(".u461-sh")) {
      const sh = document.createElement("i");
      sh.className = "u461-sh";
      sh.setAttribute("aria-hidden", "true");
      const gl = document.createElement("i");
      gl.className = "u461-gl";
      gl.setAttribute("aria-hidden", "true");
      card.appendChild(sh);
      card.appendChild(gl);
    }

    if (!hasFinePointer() || isReducedMotion()) return () => {};

    function springState() {
      return { v: 0, t: 0, s: 0 };
    }
    const rx = springState();
    const ry = springState();
    const nx = springState();
    const ny = springState();
    const hot = springState();
    const springs = [rx, ry, nx, ny, hot];
    let rafId = 0;

    function step(p, k, c, dt) {
      const a = k * (p.t - p.v) - c * p.s;
      p.s += a * dt;
      p.v += p.s * dt;
    }

    function isStill() {
      return springs.every((p) => Math.abs(p.t - p.v) < 0.01 && Math.abs(p.s) < 0.02);
    }

    function paint() {
      card.style.setProperty("--u461-rx", rx.v.toFixed(3));
      card.style.setProperty("--u461-ry", ry.v.toFixed(3));
      card.style.setProperty("--u461-nx", nx.v.toFixed(4));
      card.style.setProperty("--u461-ny", ny.v.toFixed(4));
      card.style.setProperty("--u461-hot", Math.max(0, Math.min(1, hot.v)).toFixed(3));
    }

    function frame() {
      rafId = 0;
      if (!card.isConnected) return;
      for (let i = 0; i < 4; i += 1) {
        springs.forEach((p) => step(p, 110, 15, 1 / 240));
      }
      paint();
      if (!isStill()) rafId = requestAnimationFrame(frame);
    }

    function kick() {
      if (!rafId) rafId = requestAnimationFrame(frame);
    }

    function onMove(event) {
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.max(-1, Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)));
      const y = Math.max(-1, Math.min(1, (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)));
      rx.t = -y * 9;
      ry.t = x * 12;
      nx.t = x;
      ny.t = y;
      hot.t = 1;
      kick();
    }

    function onLeave() {
      rx.t = 0;
      ry.t = 0;
      nx.t = 0;
      ny.t = 0;
      hot.t = 0;
      kick();
    }

    card.addEventListener("pointermove", onMove, { passive: true });
    card.addEventListener("pointerleave", onLeave, { passive: true });
    paint();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      card.removeEventListener("pointermove", onMove);
      card.removeEventListener("pointerleave", onLeave);
    };
  }

  /* ========================================================================
     方案页统一挂载与清理
     ======================================================================== */
  let planCleanups = [];

  function cleanupPlan() {
    planCleanups.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        /* ignore */
      }
    });
    planCleanups = [];
  }

  function enhancePlan(rootEl, options = {}) {
    cleanupPlan();
    if (!rootEl) return;

    const signalGrid = rootEl.querySelector(".signal-grid");
    if (signalGrid) {
      planCleanups.push(mountCardGlow(signalGrid, ".signal-card"));
    }

    planCleanups.push(mountBoardingPass(rootEl));
    planCleanups.push(mountTimelines(rootEl));

    if (options.animate !== false) {
      mountRollingMetrics(rootEl);
    }
  }

  /* ========================================================================
     首页初始化
     ======================================================================== */
  function initHome() {
    syncThemeAria(document.getElementById("themeToggleButton"));
    initHeroHeadline();
    const heroBanner = document.getElementById("heroBanner");
    if (heroBanner) {
      mountCardGlow(heroBanner, ".hero-highlight-item, .preset-card");
    }
  }

  window.LucianMotion = {
    toggleThemeWithReveal,
    enhancePlan,
    cleanupPlan,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHome, { once: true });
  } else {
    initHome();
  }
})();
