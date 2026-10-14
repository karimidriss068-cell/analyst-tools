/* Analyst Tools — "Futuristic" layer. Self-contained raw WebGL (no third-party code, no CDN). Decorative only:
   hero scene (index), 3D scenario bars (memo), CSS-3D card tilt/glare + floor grid (all pages).
   Honors prefers-reduced-motion, pauses off-screen, caps DPR, degrades silently without WebGL. */
(function () {
  'use strict';
  var D = document, W = window;
  if (W.__fxLoaded) return; W.__fxLoaded = true;
  var RM = !!(W.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var FINE = !!(W.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);
  var SMALL = Math.min(screen.width || 9999, W.innerWidth) < 700;
  var HQ = /[?&]fxq=high/.test(location.search);
  var stats = W.__fx = { hero: 0, heroMs: 0, bars: 0, barsMs: 0, gl: null };
  var mx = 0, my = 0, tx = 0, ty = 0;
  W.addEventListener('pointermove', function (e) { tx = e.clientX / W.innerWidth * 2 - 1; ty = e.clientY / W.innerHeight * 2 - 1; }, { passive: true });

  /* ---------- math ---------- */
  function mul(a, b) { var o = new Float32Array(16); for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s } return o }
  function persp(f, a, n, fa) { var t = 1 / Math.tan(f / 2), r = 1 / (n - fa); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (n + fa) * r, -1, 0, 0, 2 * n * fa * r, 0]) }
  function rx(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]) }
  function ry(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]) }
  function tr(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]) }
  function shiftClip(ox, oy) { var m = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); m[12] = ox; m[13] = oy; return m }
  function mix(a, b, t) { return a + (b - a) * t }
  function seeded(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }

  /* ---------- GL helpers ---------- */
  function getGL(c, aa) {
    var o = { alpha: true, antialias: !!aa, premultipliedAlpha: true, powerPreference: 'low-power' };
    try { return c.getContext('webgl', o) || c.getContext('experimental-webgl', o) } catch (e) { return null }
  }
  function prog(gl, vs, fs) {
    function sh(t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o }
    var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function buf(gl, arr) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); return b }
  function lowPower(gl) {
    try { var e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : false } catch (x) { return false }
  }
  function visWatch(el, cb) {
    var vis = true;
    if ('IntersectionObserver' in W) new IntersectionObserver(function (en) { vis = en[0].isIntersecting; cb(vis && !D.hidden) }, { threshold: 0 }).observe(el);
    D.addEventListener('visibilitychange', function () { cb(vis && !D.hidden) });
    return function () { return vis && !D.hidden };
  }

  /* ---------- 1. HERO SCENE ---------- */
  var GOLD = [0.86, 0.76, 0.55], GREEN = [0.25, 0.95, 0.6], DEEP = [0.12, 0.6, 0.38];
  var HVS = 'attribute vec3 p;attribute vec4 c;attribute vec2 e;uniform mat4 m;uniform float t,k,pt;varying vec4 v;varying float vq;' +
    'void main(){vec4 q=m*vec4(p,1.);gl_Position=q;vq=pt;float tw=.68+.32*sin(t*1.6+e.y*6.283);' +
    'gl_PointSize=e.x*k*(5./q.w)*mix(1.,.6+.5*tw,pt);float f=clamp(1.55-.15*(q.w-3.),.22,1.25);v=vec4(c.rgb,c.a*f*mix(1.,tw,pt));}';
  var HFS = 'precision mediump float;varying vec4 v;varying float vq;' +
    'void main(){if(vq>.5){float d=length(gl_PointCoord-.5)*2.;float a=1.-smoothstep(.0,1.,d);a=a*a;gl_FragColor=vec4(v.rgb*a*v.a,a*v.a);}else gl_FragColor=vec4(v.rgb*v.a,v.a);}';

  function icosphere(level) {
    var X = .525731112119133606, Z = .850650808352039932;
    var V = [[-X, 0, Z], [X, 0, Z], [-X, 0, -Z], [X, 0, -Z], [0, Z, X], [0, Z, -X], [0, -Z, X], [0, -Z, -X], [Z, X, 0], [-Z, X, 0], [Z, -X, 0], [-Z, -X, 0]];
    var F = [[0, 4, 1], [0, 9, 4], [9, 5, 4], [4, 5, 8], [4, 8, 1], [8, 10, 1], [8, 3, 10], [5, 3, 8], [5, 2, 3], [2, 7, 3], [7, 10, 3], [7, 6, 10], [7, 11, 6], [11, 0, 6], [0, 1, 6], [6, 1, 10], [9, 0, 11], [9, 11, 2], [9, 2, 5], [7, 2, 11]];
    for (var l = 0; l < level; l++) {
      var cache = {}, nf = [];
      var mid = function (a, b) {
        var key = a < b ? a + '_' + b : b + '_' + a; if (cache[key] != null) return cache[key];
        var p = [(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2, (V[a][2] + V[b][2]) / 2], n = Math.hypot(p[0], p[1], p[2]);
        V.push([p[0] / n, p[1] / n, p[2] / n]); return cache[key] = V.length - 1;
      };
      F.forEach(function (f) { var a = mid(f[0], f[1]), b = mid(f[1], f[2]), c = mid(f[2], f[0]); nf.push([f[0], a, c], [f[1], b, a], [f[2], c, b], [a, b, c]) });
      F = nf;
    }
    var seen = {}, E = [];
    F.forEach(function (f) { for (var i = 0; i < 3; i++) { var a = f[i], b = f[(i + 1) % 3], key = a < b ? a + '_' + b : b + '_' + a; if (!seen[key]) { seen[key] = 1; E.push([a, b]) } } });
    return { V: V, E: E };
  }
  function vcol(y, a) { var t = (y + 1) / 2; return [mix(GREEN[0], GOLD[0], t), mix(GREEN[1], GOLD[1], t), mix(GREEN[2], GOLD[2], t), a] }

  function initHero(hero) {
    var saveData = !!(navigator.connection && navigator.connection.saveData);
    var lowMem = !!(navigator.deviceMemory && navigator.deviceMemory <= 2);
    if (!HQ && (saveData || (SMALL && lowMem))) { hero.classList.add('fx-css-only'); return }
    var cv = D.createElement('canvas'); cv.className = 'fx-c'; cv.setAttribute('aria-hidden', 'true');
    var gl = getGL(cv, !SMALL); if (!gl) { hero.classList.add('fx-css-only'); return }
    stats.gl = 'webgl';
    var LOW = lowPower(gl) && !HQ, rnd = seeded(7);
    var prg;
    try { prg = prog(gl, HVS, HFS) } catch (e) { if (HQ) console.error('fx shader', e.message); return }
    gl.useProgram(prg);
    var loc = { p: gl.getAttribLocation(prg, 'p'), c: gl.getAttribLocation(prg, 'c'), e: gl.getAttribLocation(prg, 'e'), m: gl.getUniformLocation(prg, 'm'), t: gl.getUniformLocation(prg, 't'), k: gl.getUniformLocation(prg, 'k'), pt: gl.getUniformLocation(prg, 'pt') };
    [loc.p, loc.c, loc.e].forEach(function (a) { gl.enableVertexAttribArray(a) });
    function put(arr, p, c, s, ph) { arr.push(p[0], p[1], p[2], c[0], c[1], c[2], c[3], s, ph) }

    /* geometry */
    var outer = icosphere(2), lines = [];
    outer.E.forEach(function (e) { var a = outer.V[e[0]], b = outer.V[e[1]]; put(lines, a, vcol(a[1], .5), 0, 0); put(lines, b, vcol(b[1], .5), 0, 0) });
    var oL = buf(gl, new Float32Array(lines)), oN = lines.length / 9;
    var inner = icosphere(0), il = [];
    inner.E.forEach(function (e) { [e[0], e[1]].forEach(function (i) { var v = inner.V[i]; put(il, [v[0] * .62, v[1] * .62, v[2] * .62], [DEEP[0] + .1, DEEP[1] + .25, DEEP[2] + .2, .8], 0, 0) }) });
    var iL = buf(gl, new Float32Array(il)), iN = il.length / 9;
    var vp = []; outer.V.forEach(function (v) { put(vp, v, vcol(v[1], .95), 4.2 + rnd() * 2, rnd()) });
    var vP = buf(gl, new Float32Array(vp)), vN = vp.length / 9;
    var ringsDef = [{ r: 1.38, inc: .44, phi: .2, c: GOLD, a: .3 }, { r: 1.68, inc: -.7, phi: 1.3, c: GREEN, a: .28 }, { r: 2.0, inc: 1.2, phi: 2.4, c: GOLD, a: .2 }];
    function ringPt(rd, a) { var x = rd.r * Math.cos(a), z = rd.r * Math.sin(a), c = Math.cos(rd.inc), s = Math.sin(rd.inc), y = -z * s; z = z * c; var cp = Math.cos(rd.phi), sp = Math.sin(rd.phi); return [x * cp + z * sp, y, -x * sp + z * cp] }
    var rg = [], SEG = 120;
    ringsDef.forEach(function (rd) { for (var i = 0; i <= SEG; i++) put(rg, ringPt(rd, i / SEG * 6.2832), [rd.c[0], rd.c[1], rd.c[2], rd.a], 0, 0) });
    var rB = buf(gl, new Float32Array(rg));
    var NODES = SMALL ? 9 : 15, TRAIL = 5, nodes = [];
    for (var i = 0; i < NODES; i++) nodes.push({ ring: i % 3, a0: rnd() * 6.28, sp: (.18 + rnd() * .22) * (i % 2 ? 1 : -1) });
    var nArr = new Float32Array(NODES * TRAIL * 9), nB = gl.createBuffer();
    var PN = LOW ? 260 : SMALL ? 280 : 720, pr = [];
    for (i = 0; i < PN; i++) {
      var u = rnd() * 2 - 1, th = rnd() * 6.2832, rr = 2.3 + Math.pow(rnd(), .8) * 5, s = Math.sqrt(1 - u * u), gold = rnd() < .28, col = gold ? GOLD : GREEN;
      put(pr, [rr * s * Math.cos(th), rr * u * .7, rr * s * Math.sin(th)], [col[0], col[1], col[2], .25 + rnd() * .6], 1.1 + rnd() * 2.4, rnd());
    }
    var pB = buf(gl, new Float32Array(pr));

    function bind(b) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 36, 0); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, 36, 12); gl.vertexAttribPointer(loc.e, 2, gl.FLOAT, false, 36, 28) }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);

    var born = performance.now(), cw = 0, ch = 0, dpr = 1, cx = .74, cy = .5, R = 260, H = 700, W2 = 1200;
    function size() {
      W2 = hero.clientWidth; H = hero.clientHeight;
      dpr = Math.min(W.devicePixelRatio || 1, SMALL ? 1 : (LOW ? 1 : 1.5));
      cw = Math.max(2, Math.round(W2 * dpr)); ch = Math.max(2, Math.round(H * dpr));
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch }
      var sp = hero.querySelector('.specimen'), hr = hero.getBoundingClientRect();
      if (sp) { var r = sp.getBoundingClientRect(); cx = (r.left - hr.left + r.width / 2) / W2; cy = (r.top - hr.top + r.height / 2) / H; R = Math.min(Math.max(r.height, r.width) * .62, H * .46, 330) }
      else { cx = .62; cy = Math.max(.4, 1 - (W2 * .5 + 40) / H); R = Math.min(W2 * .5, H * .3) }
    }
    var reduced = RM, vis = true, running = false, last = 0;
    function draw(now) {
      var t = reduced ? 3.2 : (now - born) / 1000;
      mx += (tx - mx) * .05; my += (ty - my) * .05;
      if (reduced) { mx = 0; my = 0 }
      gl.viewport(0, 0, cw, ch); gl.clear(gl.COLOR_BUFFER_BIT);
      var d = 5, halfH = (ch / dpr / 2) / R, fov = 2 * Math.atan(halfH / d);
      var VP = mul(shiftClip(cx * 2 - 1, 1 - cy * 2), mul(persp(fov, cw / ch, .5, 40), tr(0, 0, -d)));
      var M = mul(VP, mul(rx(.38 + my * .22), ry(t * .17 + mx * .5)));
      gl.uniform1f(loc.t, t); gl.uniform1f(loc.k, dpr * (SMALL ? .9 : 1));
      gl.uniform1f(loc.pt, 0); gl.uniformMatrix4fv(loc.m, false, M);
      bind(oL); gl.drawArrays(gl.LINES, 0, oN);
      bind(rB); for (var r = 0; r < 3; r++) gl.drawArrays(gl.LINE_STRIP, r * (SEG + 1), SEG + 1);
      gl.uniformMatrix4fv(loc.m, false, mul(VP, mul(rx(.38 - my * .3), ry(-t * .31 - mx * .4))));
      bind(iL); gl.drawArrays(gl.LINES, 0, iN);
      gl.uniform1f(loc.pt, 1); gl.uniformMatrix4fv(loc.m, false, M);
      bind(vP); gl.drawArrays(gl.POINTS, 0, vN);
      var o = 0; nodes.forEach(function (n, ni) {
        var rd = ringsDef[n.ring];
        for (var j = 0; j < TRAIL; j++) {
          var p = ringPt(rd, n.a0 + t * n.sp * 2.2 - j * .075 * Math.sign(n.sp)), head = j === 0, c = ni % 4 === 0 ? GREEN : GOLD, f = 1 - j / TRAIL;
          nArr[o++] = p[0]; nArr[o++] = p[1]; nArr[o++] = p[2]; nArr[o++] = c[0]; nArr[o++] = c[1]; nArr[o++] = c[2]; nArr[o++] = head ? 1 : .6 * f; nArr[o++] = head ? 11 : 6 * f; nArr[o++] = ni / NODES;
        }
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, nB); gl.bufferData(gl.ARRAY_BUFFER, nArr, gl.DYNAMIC_DRAW); bind(nB); gl.drawArrays(gl.POINTS, 0, NODES * TRAIL);
      gl.uniformMatrix4fv(loc.m, false, mul(VP, mul(rx(.12 + my * .1), ry(t * .02 - mx * .16))));
      bind(pB); gl.drawArrays(gl.POINTS, 0, PN);
    }
    function loop(now) {
      if (!running) return;
      requestAnimationFrame(loop);
      if (LOW && now - last < 66) return;
      if (!born) born = now; last = now;
      var s = performance.now(); draw(now); stats.hero++; stats.heroMs += performance.now() - s;
    }
    function setRun(on) { if (on && !reduced) { if (!running) { running = true; requestAnimationFrame(loop) } } else running = false }
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); running = false; cv.classList.remove('on') });
    hero.insertBefore(cv, hero.firstChild);
    size();
    if ('ResizeObserver' in W) new ResizeObserver(function () { size(); if (reduced || !running) draw(performance.now()) }).observe(hero);
    else W.addEventListener('resize', function () { size() });
    var isVis = visWatch(hero, setRun);
    draw(performance.now()); cv.classList.add('on');
    if (!reduced) setRun(isVis());
    if (W.matchMedia) { var mq = matchMedia('(prefers-reduced-motion: reduce)'); var chg = function () { reduced = mq.matches; if (reduced) { running = false; draw(performance.now()) } else setRun(isVis()) }; mq.addEventListener ? mq.addEventListener('change', chg) : mq.addListener(chg) }
  }

  /* ---------- 2. MEMO 3D SCENARIO BARS ---------- */
  var BVS = 'attribute vec3 p;attribute vec3 n;uniform mat4 m;uniform vec3 off,sc;varying vec3 vn;varying float vy;' +
    'void main(){gl_Position=m*vec4(p*sc+off,1.);vn=n;vy=p.y+.5;}';
  var BFS = 'precision mediump float;varying vec3 vn;varying float vy;uniform vec3 col;uniform float al,fx;' +
    'void main(){if(fx>.5){gl_FragColor=vec4(col*al,al);return;}vec3 l=normalize(vec3(.45,.9,.55));float d=max(dot(normalize(vn),l),0.);' +
    'vec3 c=col*(.32+.68*d)*(.72+.5*vy)+col*.12*pow(1.-abs(vn.y),2.);gl_FragColor=vec4(c,1.);}';
  function cubeData() {
    var f = [[[0, 0, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[0, 0, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[0, 1, 0], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], [[1, 0, 0], [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, 0, 0], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]];
    var s = [], q = [0, 1, 2, 0, 2, 3];
    f.forEach(function (fc) { q.forEach(function (i) { var v = fc[i + 1]; s.push(v[0] / 2, v[1] / 2, v[2] / 2, fc[0][0], fc[0][1], fc[0][2]) }) });
    var e = [], c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
    [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(function (p) { [p[0], p[1]].forEach(function (i) { e.push(c[i][0] / 2, c[i][1] / 2, c[i][2] / 2, 0, 0, 0) }) });
    return { solid: new Float32Array(s), edges: new Float32Array(e) };
  }
  function ease(x) { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3) }
  var money = function (v) { return '$' + (v >= 100 ? v.toFixed(0) : v.toFixed(2)) };

  function initBars() {
    var ff = D.getElementById('ff'); if (!ff || !ff.parentNode) return;
    var panel = null, st = null, pending = null;
    function data() {
      var S_; try { S_ = typeof S !== 'undefined' ? S : null } catch (e) { S_ = null }
      var m = S_ && S_.memo && S_.memo.model; if (!m || !m.available || !m.scenarios) return null;
      var sc = m.scenarios, ks = ['bear', 'base', 'bull'], out = [];
      for (var i = 0; i < 3; i++) { var v = sc[ks[i]] && sc[ks[i]].result && sc[ks[i]].result.perShare; if (!(v > 0) || !isFinite(v)) return null; out.push({ k: ks[i], n: ks[i][0].toUpperCase() + ks[i].slice(1), v: v, p: sc[ks[i]].prob }) }
      var w = m.weighted; if (w > 0 && isFinite(w)) out.push({ k: 'wtd', n: 'Weighted', v: w });
      var px = S_.memo.target && S_.memo.target.price;
      return { bars: out, price: px > 0 ? px : null, ticker: S_.memo.ticker };
    }
    function build(d) {
      var cv = D.createElement('canvas'); cv.setAttribute('aria-hidden', 'true');
      var gl = getGL(cv, true); if (!gl) return null;
      stats.gl = stats.gl || 'webgl';
      var P; try { P = prog(gl, BVS, BFS) } catch (e) { return null }
      gl.useProgram(P);
      var L = { p: gl.getAttribLocation(P, 'p'), n: gl.getAttribLocation(P, 'n'), m: gl.getUniformLocation(P, 'm'), off: gl.getUniformLocation(P, 'off'), sc: gl.getUniformLocation(P, 'sc'), col: gl.getUniformLocation(P, 'col'), al: gl.getUniformLocation(P, 'al'), fl: gl.getUniformLocation(P, 'fx') };
      gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.n);
      var cd = cubeData(), sB = buf(gl, cd.solid), eB = buf(gl, cd.edges);
      var grid = [], g; for (g = -4; g <= 4; g++) { grid.push(g * .9, 0, -2.7, 0, 0, 0, g * .9, 0, 2.7, 0, 0, 0) } for (g = -3; g <= 3; g++) { grid.push(-3.6, 0, g * .9, 0, 0, 0, 3.6, 0, g * .9, 0, 0, 0) }
      var gB = buf(gl, new Float32Array(grid)), gN = grid.length / 6;
      var quad = [-.5, 0, -.5, 0, 0, 0, .5, 0, -.5, 0, 0, 0, .5, 0, .5, 0, 0, 0, -.5, 0, -.5, 0, 0, 0, .5, 0, .5, 0, 0, 0, -.5, 0, .5, 0, 0, 0], qB = buf(gl, new Float32Array(quad));
      var loop4 = [-.5, 0, -.5, 0, 0, 0, .5, 0, -.5, 0, 0, 0, .5, 0, -.5, 0, 0, 0, .5, 0, .5, 0, 0, 0, .5, 0, .5, 0, 0, 0, -.5, 0, .5, 0, 0, 0, -.5, 0, .5, 0, 0, 0, -.5, 0, -.5, 0, 0, 0], lB = buf(gl, new Float32Array(loop4));
      function bind(b) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(L.n, 3, gl.FLOAT, false, 24, 12) }
      var COL = { bear: [.56, .66, .6], base: [.14, .74, .45], bull: [.86, .75, .52], wtd: [.95, .86, .62] };
      var EDG = { bear: [.62, .78, .7], base: [.35, 1, .66], bull: [1, .9, .62], wtd: [1, .95, .8] };
      var o = { cv: cv, d: d, t0: 0, vis: true, running: false, w: 0, h: 0, dpr: 1, labs: [] };
      gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
      o.size = function () {
        var r = cv.parentNode.getBoundingClientRect(); o.w = Math.max(2, r.width); o.h = Math.max(2, r.height);
        o.dpr = Math.min(W.devicePixelRatio || 1, SMALL ? 1.5 : 2);
        var cw = Math.round(o.w * o.dpr), chh = Math.round(o.h * o.dpr); if (cv.width !== cw || cv.height !== chh) { cv.width = cw; cv.height = chh }
      };
      o.draw = function (now) {
        var d = o.d, N = d.bars.length, t = (now - o.t0) / 1000, still = RM;
        var maxV = Math.max.apply(null, d.bars.map(function (b) { return b.v }).concat(d.price || 0)) * 1.08, HT = 2.7;
        mx += (tx - mx) * .05; my += (ty - my) * .05; if (still) { mx = 0; my = 0 }
        var yaw = still ? -.42 : Math.sin(t * .45) * .55 - .15 + mx * .28, pitch = .5 + (still ? 0 : my * .08);
        var asp = o.w / o.h, M = mul(persp(.62, asp, .5, 60), mul(tr(0, SMALL ? -.8 : -1.0, SMALL ? -12.2 : -10), mul(rx(pitch), ry(yaw))));
        gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(P); gl.uniformMatrix4fv(L.m, false, M);
        var xs = [], spacing = 1.55, x0 = -(N - 1) * spacing / 2;
        gl.disable(gl.BLEND); gl.uniform1f(L.fl, 0); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
        bind(sB);
        d.bars.forEach(function (b, i) {
          var gr = still ? 1 : ease((t - .15 * i) / 1.25), h = Math.max(.001, b.v / maxV * HT * gr); xs.push([x0 + i * spacing, h]);
          gl.uniform3f(L.sc, .98, h, .98); gl.uniform3f(L.off, x0 + i * spacing, h / 2, 0); gl.uniform3fv(L.col, COL[b.k]); gl.uniform1f(L.al, 1);
          gl.drawArrays(gl.TRIANGLES, 0, 36);
        });
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1f(L.fl, 1);
        gl.depthMask(false);
        bind(gB); gl.uniform3f(L.sc, 1, 1, 1); gl.uniform3f(L.off, 0, 0, 0); gl.uniform3f(L.col, .2, .75, .5); gl.uniform1f(L.al, .26); gl.drawArrays(gl.LINES, 0, gN);
        bind(eB);
        d.bars.forEach(function (b, i) { var h = xs[i][1]; gl.uniform3f(L.sc, .98, h, .98); gl.uniform3f(L.off, xs[i][0], h / 2, 0); gl.uniform3fv(L.col, EDG[b.k]); gl.uniform1f(L.al, .9); gl.drawArrays(gl.LINES, 0, 24) });
        if (d.price) {
          var hp = d.price / maxV * HT, pulse = still ? 1 : .8 + .2 * Math.sin(t * 2.4), W3 = (N - 1) * spacing + 1.9;
          bind(qB); gl.uniform3f(L.sc, W3, 1, 1.9); gl.uniform3f(L.off, 0, hp, 0); gl.uniform3f(L.col, .9, .3, .3); gl.uniform1f(L.al, .13); gl.drawArrays(gl.TRIANGLES, 0, 6);
          bind(lB); gl.uniform3f(L.col, 1, .45, .42); gl.uniform1f(L.al, .95 * pulse); gl.drawArrays(gl.LINES, 0, 8);
          xs.price = hp;
        }
        gl.depthMask(true);
        for (var i = 0; i < N; i++) { var v = [xs[i][0], xs[i][1] + .12, 0], c = [0, 0, 0, 0]; for (var r = 0; r < 4; r++) c[r] = M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]; var sx = (c[0] / c[3] * .5 + .5) * o.w, sy = (1 - (c[1] / c[3] * .5 + .5)) * o.h; o.labs[i].style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-100%)' }
        if (d.price && o.priceLab) { var v2 = [-(N - 1) * spacing / 2 - 1.05, xs.price, 0], c2 = [0, 0, 0, 0]; for (r = 0; r < 4; r++) c2[r] = M[r] * v2[0] + M[4 + r] * v2[1] + M[8 + r] * v2[2] + M[12 + r]; var px_ = (c2[0] / c2[3] * .5 + .5) * o.w, py_ = (1 - (c2[1] / c2[3] * .5 + .5)) * o.h; o.priceLab.style.transform = 'translate(' + Math.max(8, px_).toFixed(1) + 'px,' + py_.toFixed(1) + 'px) translate(0,-50%)' }
      };
      o.frame = function (now) {
        if (!o.running) return; requestAnimationFrame(o.frame);
        var s = performance.now(); o.draw(now); stats.bars++; stats.barsMs += performance.now() - s;
      };
      o.run = function (on) { if (on && !RM) { if (!o.running) { o.running = true; requestAnimationFrame(o.frame) } } else o.running = false };
      cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); o.running = false });
      return o;
    }
    function mkPanel(d) {
      var el = D.createElement('div'); el.className = 'fx3d'; el.setAttribute('role', 'group');
      var desc = d.bars.map(function (b) { return b.n + ' ' + money(b.v) }).join(', ') + (d.price ? '; current price ' + money(d.price) : '');
      el.setAttribute('aria-label', '3D bar chart of DCF value per share: ' + desc + '. The 2D football field below shows the same figures.');
      var cap = D.createElement('div'); cap.className = 'fx-cap'; cap.textContent = 'DCF value per share \u00b7 bear / base / bull \u00b7 placeholder assumptions';
      el.appendChild(cap);
      return el;
    }
    function labels(el, o) {
      o.labs = []; o.d.bars.forEach(function (b) {
        var l = D.createElement('div'); l.className = 'fx-lab fx-' + b.k; l.innerHTML = '<span>' + b.n + (b.p != null ? ' ' + Math.round(b.p * 100) + '%' : '') + '</span><b>' + money(b.v) + '</b>'; el.appendChild(l); o.labs.push(l);
      });
      if (o.d.price) { var pl = D.createElement('div'); pl.className = 'fx-lab fx-price'; pl.innerHTML = '<span>Price</span><b>' + money(o.d.price) + '</b>'; el.appendChild(pl); o.priceLab = pl }
    }
    function sync() {
      var d = data();
      if (!d) { if (panel) { panel.style.display = 'none'; if (st) st.run(false) } return }
      if (!panel) {
        panel = mkPanel(d); var probe = D.createElement('canvas');
        if (!getGL(probe, false)) { panel = null; ff.__fxNoGL = true; return }
        ff.parentNode.insertBefore(panel, ff);
      } else {
        panel.setAttribute('aria-label', mkPanel(d).getAttribute('aria-label'));
        panel.style.display = '';
      }
      if (st) { panel.removeChild(st.cv); st.labs.forEach(function (l) { l.parentNode && l.parentNode.removeChild(l) }); if (st.priceLab && st.priceLab.parentNode) st.priceLab.parentNode.removeChild(st.priceLab); st.run(false); st = null }
      st = build(d); if (!st) { panel.style.display = 'none'; return }
      panel.insertBefore(st.cv, panel.firstChild); labels(panel, st); st.size();
      st.t0 = performance.now(); st.draw(st.t0 + (RM ? 0 : 1)); 
      var shown = false;
      st.isVis = visWatch(panel, function (v) { if (v && !shown) { shown = true; st.t0 = performance.now() } st.run(v) });
      if (RM) st.draw(performance.now());
      if (W.ResizeObserver) new ResizeObserver(function () { if (st) { st.size(); st.draw(performance.now()) } }).observe(panel);
    }
    new MutationObserver(function () { clearTimeout(pending); pending = setTimeout(sync, 30) }).observe(ff, { childList: true });
    if (ff.firstChild) sync();
  }

  /* ---------- 3. CSS-3D layer: floor grid, tilt + glare ---------- */
  function tiltEl(el, ampY, ampX) {
    if (el.classList.contains('fx-tilt')) return;
    var g = D.createElement('i'); g.className = 'fx-glare'; g.setAttribute('aria-hidden', 'true'); el.appendChild(g); el.classList.add('fx-tilt');
    var raf = 0, ev;
    el.addEventListener('pointermove', function (e) {
      ev = e; if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0; var r = el.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
        el.classList.add('is-tilting');
        el.style.setProperty('--ry', ((x - .5) * ampY).toFixed(2) + 'deg'); el.style.setProperty('--rx', ((.5 - y) * ampX).toFixed(2) + 'deg');
        el.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      });
    });
    el.addEventListener('pointerleave', function () {
      el.classList.remove('is-tilting');
      el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
    });
  }
  function initCss() {
    D.querySelectorAll('.hero,.phead').forEach(function (h) { var f = D.createElement('div'); f.className = 'fx-floor'; f.setAttribute('aria-hidden', 'true'); f.appendChild(D.createElement('i')); h.insertBefore(f, h.firstChild) });
    if (!FINE || RM) return;
    D.querySelectorAll('.feat:not(.steps)').forEach(function (el) { tiltEl(el, 12, 10) });
    D.querySelectorAll('.specimen').forEach(function (el) { tiltEl(el, 14, 10) });
  }

  function boot() {
    try { initCss() } catch (e) { }
    try { var hero = D.querySelector(".hero"); if (hero) initHero(hero) } catch (e) { if (HQ) console.error("fx hero", e) }
    try { initBars() } catch (e) { }
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
