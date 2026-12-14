/* =====================================================
   silk.js — объёмный «небрежный» шёлк (3D, реальное время)
   Рисуется шейдером на WebGL: складки, блики атласа, свет
   следует за мышью, складки плывут при прокрутке.
   Внешние библиотеки не нужны.
   Если WebGL недоступен — остаются ваши фото шёлка.
   ===================================================== */
(() => {
  'use strict';

  const canvas = document.getElementById('silk');
  if (!canvas) return;

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- НАСТРОЙКИ ---------- */
  const SETTINGS = {
    foldScale: 3.2,     // больше = мельче складки
    speed: 0.06,        // скорость движения ткани
    quality: 0.55       // 0.4 (легче) … 1 (чётче)
  };

  const VERT = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
  `;

  const FRAG = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    uniform vec2  uRes;
    uniform float uTime;
    uniform vec2  uLight;
    uniform float uScroll;
    uniform float uScale;
    uniform float uSpeed;

    // два бордовых цвета с ваших фото + светлый тон того же оттенка
    const vec3 DEEP  = vec3(0.290, 0.039, 0.094);   // #4a0a18
    const vec3 RICH  = vec3(0.549, 0.102, 0.200);   // #8c1a33
    const vec3 BLUSH = vec3(0.953, 0.859, 0.878);   // #f3dbe0

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    // высота ткани: большие мягкие складки + «небрежность»
    float height(vec2 p) {
      float t = uTime * uSpeed;
      vec2 q = vec2(noise(p * 0.8 + vec2(t, 0.0)),
                    noise(p * 0.8 + vec2(5.2, 1.3) - t));
      p += (q - 0.5) * 1.7;

      float h = 0.0;
      h += sin(p.x * 1.3 + p.y * 0.7 + t * 2.0) * 0.50;
      h += sin(p.x * 0.6 - p.y * 1.4 - t * 1.5) * 0.35;
      h += noise(p * 1.5 + t) * 0.60;
      h += noise(p * 3.1 - t) * 0.16;
      return h;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / uRes;
      float asp = uRes.x / uRes.y;

      vec2 p = (uv - 0.5) * vec2(asp, 1.0) * uScale;
      p.y += uScroll;

      float e = 0.012;
      float hx1 = height(p + vec2(e, 0.0));
      float hx0 = height(p - vec2(e, 0.0));
      float hy1 = height(p + vec2(0.0, e));
      float hy0 = height(p - vec2(0.0, e));

      vec3 n = normalize(vec3(-(hx1 - hx0) / (2.0 * e) * 0.24,
                              -(hy1 - hy0) / (2.0 * e) * 0.24,
                              1.0));
      float h = (hx1 + hx0 + hy1 + hy0) * 0.25;

      vec3 V  = vec3(0.0, 0.0, 1.0);
      vec3 L1 = normalize(vec3(uLight, 0.62));
      vec3 L2 = normalize(vec3(-uLight.x * 0.6 - 0.3, -uLight.y * 0.6 + 0.2, 0.5));

      float d1 = max(dot(n, L1), 0.0);
      float d2 = max(dot(n, L2), 0.0);
      float s1 = pow(max(dot(n, normalize(L1 + V)), 0.0), 48.0);
      float s2 = pow(max(dot(n, normalize(L2 + V)), 0.0), 24.0);
      float rim = pow(1.0 - max(n.z, 0.0), 2.5);
      float ao = smoothstep(-0.5, 1.1, h);

      vec3 base = mix(DEEP * 0.55, RICH, clamp(d1 * 0.85 + d2 * 0.25, 0.0, 1.0));
      base *= 0.62 + 0.50 * ao;

      vec3 col = base + BLUSH * (s1 * 0.42 + s2 * 0.12) + RICH * rim * 0.35;

      // мягкая виньетка и затемнение, чтобы текст читался
      float vg = smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(asp * 0.8, 1.0)));
      col *= mix(0.72, 1.0, vg);
      col *= 0.88;

      // лёгкий шум против полос на градиентах
      col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  let gl, program, locs, raf = 0, ready = false;
  const state = { px: 0, py: 0, tx: 0, ty: 0, scroll: 0, scrollTarget: 0, w: 0, h: 0 };
  const t0 = performance.now();

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('silk.js: shader error —', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function init() {
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
      || canvas.getContext('experimental-webgl');
    if (!gl) return false;

    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;

    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('silk.js: link error —', gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    locs = {
      res: gl.getUniformLocation(program, 'uRes'),
      time: gl.getUniformLocation(program, 'uTime'),
      light: gl.getUniformLocation(program, 'uLight'),
      scroll: gl.getUniformLocation(program, 'uScroll'),
      scale: gl.getUniformLocation(program, 'uScale'),
      speed: gl.getUniformLocation(program, 'uSpeed')
    };

    resize(true);
    return true;
  }

  function resize(force) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;

    // на телефонах адресная строка «прыгает» — игнорируем маленькие изменения высоты
    if (!force && w === state.w && Math.abs(h - state.h) < 140) return;
    state.w = w;
    state.h = h;

    const k = dpr * SETTINGS.quality;
    canvas.width = Math.max(2, Math.round(w * k));
    canvas.height = Math.max(2, Math.round(h * k));
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (ready) draw(performance.now());
  }

  function draw(now) {
    const t = (now - t0) / 1000;
    const time = reduceMotion ? 8 : t;

    state.px += (state.tx - state.px) * 0.05;
    state.py += (state.ty - state.py) * 0.05;
    state.scroll += (state.scrollTarget - state.scroll) * 0.08;

    // свет: медленно «гуляет» сам + следует за курсором
    const lx = 0.35 + Math.cos(time * 0.17) * 0.35 + state.px * 0.55;
    const ly = 0.45 + Math.sin(time * 0.13) * 0.30 + state.py * 0.45;

    gl.uniform2f(locs.res, canvas.width, canvas.height);
    gl.uniform1f(locs.time, time);
    gl.uniform2f(locs.light, lx, ly);
    gl.uniform1f(locs.scroll, state.scroll);
    gl.uniform1f(locs.scale, SETTINGS.foldScale);
    gl.uniform1f(locs.speed, SETTINGS.speed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop(now) {
    draw(now);
    raf = requestAnimationFrame(loop);
  }

  function updateScrollTarget() {
    state.scrollTarget = (window.scrollY / Math.max(1, window.innerHeight)) * 0.9;
    if (reduceMotion) { state.scroll = state.scrollTarget; draw(performance.now()); }
  }

  function start() {
    if (!init()) return;
    ready = true;
    root.classList.add('webgl');
    draw(performance.now());
    if (!reduceMotion) raf = requestAnimationFrame(loop);
  }

  /* ---------- события ---------- */
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (ready) resize(false); }, 150);
  });
  window.addEventListener('scroll', updateScrollTarget, { passive: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    state.tx = (e.clientX / window.innerWidth - 0.5) * 2;
    state.ty = -(e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    ready = false;
    root.classList.remove('webgl');
  });
  canvas.addEventListener('webglcontextrestored', start);

  start();
})();