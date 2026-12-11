/* Fischlen – Lichtkante
   Überblendet zwei Bilder mit einer geraden, blau leuchtenden Kante (WebGL2).
   Fällt automatisch auf eine einfache DOM-Variante zurück, wenn WebGL2 fehlt. */

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uNew;
uniform sampler2D uOld;
uniform vec2 uRes;
uniform vec2 uSizeNew;
uniform vec2 uSizeOld;
uniform vec2 uFocus;
uniform float uLine;
uniform float uOn;
uniform float uTime;
uniform float uZoom;
uniform float uGrade;

vec2 coverUv(vec2 uv, vec2 img) {
  float rs = uRes.x / uRes.y;
  float ri = img.x / img.y;
  vec2 s = rs > ri ? vec2(1.0, ri / rs) : vec2(rs / ri, 1.0);
  s /= uZoom;
  vec2 c = clamp(uFocus, s * 0.5, 1.0 - s * 0.5);
  return c + (uv - 0.5) * s;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;

  // Gerade, ruhige Kante wie ein Fensterprofil
  float d = (uv.x - uLine) * aspect;   // < 0: neu (links), > 0: Bestand (rechts)
  float ad = abs(d);

  vec3 nw = texture(uNew, coverUv(uv, uSizeNew)).rgb;
  vec3 od = texture(uOld, coverUv(uv, uSizeOld)).rgb;

  // Bestand: grau, flach, etwas dunkler
  float lum = dot(od, vec3(0.299, 0.587, 0.114));
  vec3 graded = mix(vec3(lum), od, 0.35) * vec3(0.96, 0.98, 1.02) * 0.86;
  od = mix(od, graded, uGrade);

  float px = 1.0 / uRes.y;
  float m = smoothstep(-1.0 * px, 1.0 * px, d);
  vec3 col = mix(nw, od, m);

  // Kühler Schimmer auf der neuen Seite, direkt an der Kante
  float spill = exp(-max(-d, 0.0) * 9.0) * (1.0 - m);
  col = mix(col, col * vec3(0.94, 1.0, 1.08) + vec3(0.0, 0.015, 0.04), spill * uOn * 0.7);

  // Die Kante: heller Kern, blaues Leuchten und eine feine zweite Linie wie bei Doppelglas
  vec3 core = vec3(0.86, 0.94, 1.0);
  vec3 blue = vec3(0.32, 0.6, 1.0);
  float k = exp(-pow(d / (1.4 * px), 2.0));
  float k2 = exp(-pow((d + 7.0 * px) / (0.9 * px), 2.0)) * 0.35;
  float glow = exp(-ad * 140.0);
  float halo = exp(-ad * 16.0);
  col += core * (k * 1.2 + k2) * uOn;
  col += blue * (glow * 0.55 + halo * 0.12) * uOn;

  outColor = vec4(col, 1.0);
}`;

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Bild nicht geladen: ' + src));
  img.src = src;
});

export class LightWipe {
  constructor(canvas, { grade = 1, focus = [0.5, 0.5], maxPixels = 2.4e6 } = {}) {
    this.canvas = canvas;
    this.line = -0.06;
    this.on = 0;
    this.zoom = 1;
    this.grade = grade;
    this.focus = focus;
    this.maxPixels = maxPixels;
    this.textures = [];
    this.sizes = [];
    this.pair = [0, 1];
    this.t0 = performance.now();

    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 nicht verfügbar');
    this.gl = gl;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader-Fehler');
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'Link-Fehler');
    this.prog = prog;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.u = {};
    for (const n of ['uNew', 'uOld', 'uRes', 'uSizeNew', 'uSizeOld', 'uFocus', 'uLine', 'uOn', 'uTime', 'uZoom', 'uGrade']) {
      this.u[n] = gl.getUniformLocation(prog, n);
    }
  }

  async load(urls) {
    const imgs = await Promise.all(urls.map(loadImage));
    const gl = this.gl;
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.textures = imgs.map((img) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    });
    this.sizes = imgs.map((i) => [i.naturalWidth, i.naturalHeight]);
    this.setPair(0, Math.min(1, imgs.length - 1));
  }

  /* newIdx wird links der Kante gezeigt, oldIdx rechts davon */
  setPair(newIdx, oldIdx) {
    this.pair = [newIdx, oldIdx];
  }

  resize(dpr = Math.min(window.devicePixelRatio || 1, 1.5)) {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    const scale = Math.max(0.5, Math.min(dpr, Math.sqrt(this.maxPixels / (w * h))));
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  render() {
    if (!this.textures.length) return;
    const gl = this.gl;
    const u = this.u;
    const [a, b] = this.pair;
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[a]);
    gl.uniform1i(u.uNew, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[b]);
    gl.uniform1i(u.uOld, 1);
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uSizeNew, this.sizes[a][0], this.sizes[a][1]);
    gl.uniform2f(u.uSizeOld, this.sizes[b][0], this.sizes[b][1]);
    gl.uniform2f(u.uFocus, this.focus[0], this.focus[1]);
    gl.uniform1f(u.uLine, this.line);
    gl.uniform1f(u.uOn, this.on);
    gl.uniform1f(u.uZoom, this.zoom);
    gl.uniform1f(u.uGrade, this.grade);
    gl.uniform1f(u.uTime, (performance.now() - this.t0) / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const gl = this.gl;
    this.textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteProgram(this.prog);
  }
}

/* Ersatz ohne WebGL: zwei übereinanderliegende Bilder, das neue wird per clip-path freigelegt */
export class DomWipe {
  constructor(host, { grade = 1, focus = [0.5, 0.5] } = {}) {
    this.host = host;
    this.line = -0.06;
    this.on = 0;
    this.zoom = 1;
    this.grade = grade;
    this.focus = focus;
    this.pair = [0, 1];
    this.urls = [];
    this.wrap = document.createElement('div');
    this.wrap.className = 'domwipe';
    this.oldImg = document.createElement('img');
    this.newImg = document.createElement('img');
    this.edge = document.createElement('span');
    this.edge.className = 'domwipe__edge';
    for (const im of [this.oldImg, this.newImg]) {
      im.alt = '';
      im.decoding = 'async';
      im.style.objectPosition = `${focus[0] * 100}% ${(1 - focus[1]) * 100}%`;
    }
    this.newImg.className = 'domwipe__new';
    this.oldImg.className = 'domwipe__old';
    this.wrap.append(this.oldImg, this.newImg, this.edge);
    host.appendChild(this.wrap);
  }

  async load(urls) {
    this.urls = urls;
    await Promise.all(urls.map(loadImage));
    this.setPair(0, Math.min(1, urls.length - 1));
  }

  setPair(newIdx, oldIdx) {
    this.pair = [newIdx, oldIdx];
    if (this.newImg.getAttribute('src') !== this.urls[newIdx]) this.newImg.src = this.urls[newIdx];
    if (this.oldImg.getAttribute('src') !== this.urls[oldIdx]) this.oldImg.src = this.urls[oldIdx];
    this.oldImg.style.filter = this.grade > 0 ? `saturate(${1 - 0.3 * this.grade}) brightness(${1 - 0.1 * this.grade})` : 'none';
  }

  resize() {}

  render() {
    const x = Math.max(0, Math.min(1, this.line)) * 100;
    this.newImg.style.clipPath = `inset(0 ${(100 - x).toFixed(2)}% 0 0)`;
    const t = `scale(${this.zoom.toFixed(4)})`;
    this.newImg.style.transform = t;
    this.oldImg.style.transform = t;
    this.edge.style.left = `${x.toFixed(2)}%`;
    this.edge.style.opacity = this.on.toFixed(3);
  }

  dispose() {
    this.wrap.remove();
  }
}

/* Liefert die passende Variante: WebGL, sonst DOM */
export function createWipe(canvas, opts) {
  try {
    if (new URLSearchParams(location.search).has('nowebgl')) throw new Error('Test ohne WebGL');
    return new LightWipe(canvas, opts);
  } catch (e) {
    const host = canvas.parentElement;
    canvas.remove();
    return new DomWipe(host, opts);
  }
}
