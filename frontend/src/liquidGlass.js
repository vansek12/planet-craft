// WebGL2 Liquid Glass backdrop with crisp obsidian ridge contours & high-definition lens refraction

const VERT_SRC = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform int u_count;
uniform vec4 u_rects[24];
uniform float u_radii[24];

out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.04;
    a *= 0.5;
  }
  return v;
}

float sdRoundBox(vec2 p, vec2 c, vec2 b, float r) {
  vec2 q = abs(p - c) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec2 sdGrad(vec2 p, vec2 c, vec2 b, float r) {
  const float e = 1.25;
  float dx = sdRoundBox(p + vec2(e, 0.0), c, b, r) - sdRoundBox(p - vec2(e, 0.0), c, b, r);
  float dy = sdRoundBox(p + vec2(0.0, e), c, b, r) - sdRoundBox(p - vec2(0.0, e), c, b, r);
  vec2 g = vec2(dx, dy);
  float len = length(g);
  return len > 0.0001 ? g / len : vec2(0.0);
}

// High-contrast dark obsidian terrain + crisp silver-white contour lines so lens refraction pops!
vec3 sampleScene(vec2 uv, float t) {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y);

  vec3 col = mix(vec3(0.02, 0.024, 0.03), vec3(0.07, 0.08, 0.095), 1.0 - uv.y * 0.9);

  // Subtle top-right rim light
  float spot = exp(-length(p - vec2(0.85 * aspect, 0.08)) * 1.9);
  col += vec3(0.18, 0.21, 0.25) * spot;

  // Sharp rocky elevation field
  float elev = fbm(p * 2.8 + vec2(0.25, 0.55));
  float rockSlope = 0.25 + uv.x * 0.48 + (elev - 0.5) * 0.36;
  float rockMask = smoothstep(rockSlope - 0.02, rockSlope + 0.015, uv.y);

  // Crisp topographic/crystalline ridge lines on the obsidian rock
  float ridges = abs(fract(elev * 9.0 + uv.y * 1.5) - 0.5) * 2.0;
  float crispLine = smoothstep(0.09, 0.01, ridges);

  vec3 rock = vec3(0.028, 0.032, 0.038);
  rock += vec3(0.28, 0.31, 0.36) * crispLine * 0.55;
  // Bright crest edge along the main mountain ridge
  float crest = exp(-abs(uv.y - rockSlope) * 42.0);
  col = mix(col, rock, rockMask * 0.95) + vec3(0.45, 0.50, 0.58) * crest * 0.45;

  // Crisp flowing silver light thread across the scene (bends visibly at every glass border)
  float threadY = 0.44 + 0.14 * sin(uv.x * 5.0 + t * 0.28);
  float thread = exp(-abs(uv.y - threadY) * 75.0);
  col += vec3(0.65, 0.72, 0.82) * thread * 0.55;

  return col;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 uv = px / u_res;

  float t = u_time;
  vec3 base = sampleScene(uv, t);

  float bestD = 1e5;
  vec2 bestC = vec2(0.0);
  vec2 bestB = vec2(0.0);
  float bestR = 0.0;

  for (int i = 0; i < 24; i++) {
    if (i >= u_count) break;
    vec4 r = u_rects[i];
    vec2 b = r.zw * 0.5;
    vec2 c = r.xy + b;
    float rad = min(u_radii[i], min(b.x, b.y));
    float d = sdRoundBox(px, c, b, rad);
    if (d < 2.0 && d < bestD) {
      bestD = d;
      bestC = c;
      bestB = b;
      bestR = rad;
    }
  }

  vec3 finalCol = base;

  if (bestD < 0.0) {
    float edgeBand = 26.0;
    float inside = -bestD;
    float edgeFactor = clamp(1.0 - inside / edgeBand, 0.0, 1.0);
    // Steep Apple-style curved meniscus profile at the border, clear center
    float lens = pow(edgeFactor, 1.85);
    vec2 n = sdGrad(px, bestC, bestB, bestR);

    // Strong optical bend + visible RGB prism split at the curved edge
    vec2 disp = n * lens * (58.0 / max(u_res.y, 1.0));
    float r = sampleScene(uv - disp * 1.24, t).r;
    float g = sampleScene(uv - disp * 1.00, t).g;
    float b = sampleScene(uv - disp * 0.76, t).b;

    finalCol = vec3(r, g, b) * 0.90;

    // Sharp specular glass rim
    float rim = exp(-inside * 0.65);
    float fresnel = pow(edgeFactor, 3.2);
    finalCol += vec3(0.88, 0.92, 0.98) * (rim * 0.28 + fresnel * 0.14);
  }

  outColor = vec4(finalCol, 1.0);
}
`;

export function createLiquidGlassController() {
  let canvas = null;
  let gl = null;
  let prog = null;
  let rafId = 0;
  let running = false;
  let startTime = performance.now();
  let locs = {};

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('LiquidGlass shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function init(canvasEl) {
    if (!canvasEl) return false;
    canvas = canvasEl;
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return false;

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return false;

    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    locs = {
      res: gl.getUniformLocation(prog, 'u_res'),
      time: gl.getUniformLocation(prog, 'u_time'),
      count: gl.getUniformLocation(prog, 'u_count'),
      rects: gl.getUniformLocation(prog, 'u_rects'),
      radii: gl.getUniformLocation(prog, 'u_radii'),
    };
    return true;
  }

  function collectGlassRects() {
    const rects = new Float32Array(24 * 4);
    const radii = new Float32Array(24);
    let count = 0;

    const modals = document.querySelectorAll('.modal');
    const targets = modals.length
      ? modals
      : document.querySelectorAll('.hit, .pop-card, .inst-card, .card, .side-card, .home-hero');

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const vpEl = document.querySelector('.viewport');
    const vp = vpEl ? vpEl.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh };

    for (const el of targets) {
      if (count >= 24) break;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) continue;
      const isViewportCard = !el.classList.contains('modal') && !el.classList.contains('side-card');
      const minX = isViewportCard ? vp.left : 0;
      const minY = isViewportCard ? vp.top : 0;
      const maxX = isViewportCard ? vp.right : vw;
      const maxY = isViewportCard ? vp.bottom : vh;
      const cl = Math.max(r.left, minX);
      const ct = Math.max(r.top, minY);
      const cr = Math.min(r.right, maxX);
      const cb = Math.min(r.bottom, maxY);
      const cw = cr - cl;
      const ch = cb - ct;
      if (cw < 24 || ch < 24) continue;
      const base = count * 4;
      rects[base] = cl;
      rects[base + 1] = ct;
      rects[base + 2] = cw;
      rects[base + 3] = ch;
      radii[count] = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 16;
      count++;
    }
    return { count, rects, radii };
  }

  function frame(now) {
    if (!running || !gl || !canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);

    const { count, rects, radii } = collectGlassRects();
    for (let i = 0; i < count * 4; i++) rects[i] *= dpr;
    for (let i = 0; i < count; i++) radii[i] *= dpr;

    gl.uniform2f(locs.res, w, h);
    gl.uniform1f(locs.time, (now - startTime) * 0.001);
    gl.uniform1i(locs.count, count);
    gl.uniform4fv(locs.rects, rects);
    gl.uniform1fv(locs.radii, radii);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    rafId = requestAnimationFrame(frame);
  }

  return {
    start(canvasEl) {
      if (running) return;
      if (!gl && !init(canvasEl)) return;
      running = true;
      rafId = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
  };
}
