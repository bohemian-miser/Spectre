/**
 * Draws the meshes with WebGL2. Every vertex carries its segment's two ends
 * at t = 0 and at t = 1 in the supertile's own frames; every instance
 * carries the two maps that place them. The vertex shader maps both, mixes
 * them by the uniform `uT`, and widens the segment to a strip of pixels.
 * A frame of a zoom changes uniforms only.
 *
 * A followed strand's trail is one more buffer per level in the same vertex
 * form, already placed, drawn last through the same shader: its third meta
 * float is the trail coordinate, coloured by the Explorer's rainbow
 * (`core/colors.ts`, `rainbow`) from the tail to the head, or in one colour
 * once the circuit has closed. The part between the trail coordinates of
 * `mark` is drawn twice as wide.
 */
import { VERTEX_FLOATS, type Instance, type PackedMesh, type Range, type Recoloured } from './engine';
import { KNOT_ROW, fadeAt, knotAt, type KnotMesh } from './knots';

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aFrom;
layout(location = 1) in vec4 aTo;
layout(location = 2) in vec3 aMeta;
layout(location = 3) in vec4 iFrom;
layout(location = 4) in vec4 iTo;
layout(location = 5) in float iBase;
uniform float uT;
uniform vec2 uCam;
uniform vec2 uTurn;
uniform float uScale;
uniform vec2 uHalf;
uniform float uWidth;
uniform float uOpenWidth;
uniform int uLines;
uniform vec4 uColour;
uniform vec3 uOpen;
uniform vec3 uUnknown;
uniform highp sampler2D uColours;
uniform vec2 uTau;
uniform vec4 uSolid;
uniform vec2 uMark;
uniform int uKnot;
uniform highp sampler2D uKnotTex;
uniform int uKnots;
uniform int uKnotAt;
uniform float uU;
uniform vec2 uS;
out vec2 vAt;
out float vLen;
out float vHalf;
out vec3 vColour;
out float vDotted;
vec2 place(vec4 m, vec2 p) { return vec2(m.x * p.x - m.y * p.y + m.z, m.y * p.x + m.x * p.y + m.w); }
vec3 hsl(float h, float s, float l) {
  vec3 k = mod(vec3(0.0, 8.0, 4.0) + h * 12.0, 12.0);
  float a = s * min(l, 1.0 - l);
  return l - a * clamp(min(k - 3.0, 9.0 - k), -1.0, 1.0);
}
vec2 screen(vec2 p) { vec2 v = (p - uCam) * uScale; return vec2(uTurn.x * v.x - uTurn.y * v.y, uTurn.y * v.x + uTurn.x * v.y); }
void main() {
  vec2 a, b;
  if (uKnot == 1) {
    // a candidate morph: the picture mixed between two knots, placed by the first map, and the hexagon's shift taken up as t goes
    int i = (gl_VertexID >> 2) * uKnots + uKnotAt;
    vec4 m = mix(texelFetch(uKnotTex, ivec2(i % ${KNOT_ROW}, i / ${KNOT_ROW}), 0), texelFetch(uKnotTex, ivec2((i + 1) % ${KNOT_ROW}, (i + 1) / ${KNOT_ROW}), 0), uU);
    vec2 shift = uT * (iTo.zw - place(iFrom, uS));
    a = screen(place(iFrom, m.xy) + shift);
    b = screen(place(iFrom, m.zw) + shift);
  } else {
    a = screen(mix(place(iFrom, aFrom.xy), place(iTo, aTo.xy), uT));
    b = screen(mix(place(iFrom, aFrom.zw), place(iTo, aTo.zw), uT));
  }
  float w = uWidth;
  vec3 colour = uColour.rgb;
  float dotted = 0.0;
  if (uLines == 1) {
    int at = int(iBase) + int(aMeta.z);
    vec4 c = texelFetch(uColours, ivec2(at % 1024, at / 1024), 0);
    // alpha 0: never closes; about a half: not worked out yet; 1: on a closed circuit, in its colour
    if (c.a < 0.25) { colour = uOpen; w = uOpenWidth; } else if (c.a < 0.75) { colour = uUnknown; dotted = 1.0; } else { colour = c.rgb; }
  } else if (uLines == 2) {
    float deg = clamp((aMeta.z - uTau.x) / max(uTau.y - uTau.x, 1e-6), 0.0, 1.0) * 300.0;
    colour = mix(hsl(deg / 360.0, 1.0, 0.5 + 0.15 * cos(radians(deg - 240.0))), uSolid.rgb, uSolid.a);
    if (uMark.y > uMark.x && aMeta.z >= uMark.x - 1e-4 && aMeta.z <= uMark.y + 1e-4) w *= 2.0;
  }
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  float r = w + 1.0;
  float along = aMeta.x * len + (aMeta.x * 2.0 - 1.0) * r;
  vec2 p = a + dir * along + n * aMeta.y * r;
  vAt = vec2(along, aMeta.y * r);
  vLen = len;
  vHalf = w;
  vColour = colour;
  vDotted = dotted;
  gl_Position = vec4(p / uHalf, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vAt;
in float vLen;
in float vHalf;
in vec3 vColour;
in float vDotted;
uniform vec3 uBack;
uniform float uOpacity;
out vec4 colour;
void main() {
  float x = clamp(vAt.x, 0.0, vLen);
  float d = length(vec2(vAt.x - x, vAt.y));
  float cover = clamp(vHalf + 0.5 - d, 0.0, 1.0);
  if (cover <= 0.0) discard;
  // a faded line is its colour mixed toward the background, so overlapping segment ends do not show
  // a line not worked out yet is dotted: every other 3-pixel square of the screen is left out
  if (vDotted > 0.5 && mod(floor(gl_FragCoord.x / 3.0) + floor(gl_FragCoord.y / 3.0), 2.0) < 1.0) discard;
  colour = vec4(mix(uBack, vColour, uOpacity), cover);
}`;

export type Rgb = readonly [number, number, number];

export interface Look {
  readonly back: Rgb;
  readonly edge: Rgb;
  readonly open: Rgb;
  /** Lines not worked out yet. */
  readonly unknown: Rgb;
  /** Half widths in CSS pixels. */
  readonly edgeWidth: number;
  readonly lineWidth: number;
  readonly openWidth: number;
  /** How strongly the hexagon edges are drawn, 0 to 1. */
  readonly edgeStrength: number;
  /** A followed strand's trail: its half width, and its colour once it has closed. */
  readonly trailWidth: number;
  readonly trail: Rgb;
}

export interface DrawArgs {
  readonly level: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  /** The angle the frame is drawn at, in radians. */
  readonly turn: number;
  /** CSS pixels per unit, and the canvas size in CSS pixels. */
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly edges: boolean;
  readonly look: Look;
  /** The trail coordinate at the tail and the head, and whether the trail is a closed circuit; null draws no trail. */
  readonly trail?: { readonly tau: readonly [number, number]; readonly closed: boolean; readonly mark?: readonly [number, number] | null } | null;
}

/** A candidate morph's segments (`knots.ts`) on the GPU, drawn with the mesh's instances. */
interface GlKnots { readonly knots: KnotMesh; readonly vao: WebGLVertexArrayObject; readonly vbo: WebGLBuffer; readonly ibo: WebGLBuffer; readonly tex: WebGLTexture }
interface GlMesh { readonly mesh: PackedMesh; readonly vao: WebGLVertexArrayObject; readonly vbo: WebGLBuffer; readonly ibo: WebGLBuffer; readonly inst: WebGLBuffer; count: number; knots: GlKnots | null }

export interface LevelStore {
  readonly meshes: Map<string, GlMesh>;
  readonly instances: Map<string, Instance>;
  /** Per instance: where its colours start in the level's colour texture. */
  readonly base: Map<string, number>;
  texture: WebGLTexture | null;
  dirty: boolean;
  /** The trail over this level's supertiles. */
  trail: { readonly vao: WebGLVertexArrayObject; readonly vbo: WebGLBuffer; readonly ibo: WebGLBuffer; readonly verts: Float32Array; readonly segments: number } | null;
}

export interface MetaRenderer {
  readonly levels: Map<number, LevelStore>;
  setMesh(level: number, mesh: PackedMesh): void;
  /** Draw a mesh's strands and circuits with a candidate morph; null goes back to the page's. */
  setKnots(level: number, key: string, knots: KnotMesh | null): void;
  /** The meshes of a level that have a candidate morph. */
  knotted(level: number): number;
  /** `keep`: the keys to go on drawing, or null for all there are. */
  setInstances(level: number, keep: readonly string[] | null, add: readonly Instance[]): void;
  /** New colours for supertiles the level has. */
  setColours(list: readonly Recoloured[]): void;
  /** The trail's segments for a level (`followEngine.ts`); none removes it. */
  setTrail(level: number, verts: Float32Array | null): void;
  /** Drop levels other than these. */
  keepLevels(lo: number, hi: number): void;
  clear(): void;
  /** Draws a frame; returns the vertices sent to the GPU. */
  draw(args: DrawArgs): number;
  dispose(): void;
  readonly lost: boolean;
}

/** Null when the browser has no WebGL2. */
export function createMetaRenderer(canvas: HTMLCanvasElement): MetaRenderer | null {
  let G: WebGL2RenderingContext | null = null;
  try {
    G = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
  } catch {
    G = null;
  }
  if (!G) return null;
  const gl = G;

  const compile = (type: number, src: string): WebGLShader => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(String(gl.getShaderInfoLog(sh)));
    return sh;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(String(gl.getProgramInfoLog(program)));
  const U = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name);
  const u = {
    t: U('uT'), cam: U('uCam'), turn: U('uTurn'), scale: U('uScale'), half: U('uHalf'), width: U('uWidth'), openWidth: U('uOpenWidth'),
    lines: U('uLines'), colour: U('uColour'), open: U('uOpen'), unknown: U('uUnknown'), colours: U('uColours'), back: U('uBack'), opacity: U('uOpacity'),
    tau: U('uTau'), solid: U('uSolid'), mark: U('uMark'),
    knot: U('uKnot'), knotTex: U('uKnotTex'), knotCount: U('uKnots'), at: U('uKnotAt'), mix: U('uU'), home: U('uS'),
  };
  /** One instance that leaves the trail's points where they are. */
  const still = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, still);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0]), gl.STATIC_DRAW);
  const levels = new Map<number, LevelStore>();
  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  const store = (level: number): LevelStore => {
    let s = levels.get(level);
    if (!s) levels.set(level, (s = { meshes: new Map(), instances: new Map(), base: new Map(), texture: null, dirty: true, trail: null }));
    return s;
  };

  const freeMesh = (m: GlMesh): void => {
    gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vbo); gl.deleteBuffer(m.ibo); gl.deleteBuffer(m.inst);
    freeKnots(m);
  };
  const freeKnots = (m: GlMesh): void => {
    if (!m.knots) return;
    gl.deleteVertexArray(m.knots.vao); gl.deleteBuffer(m.knots.vbo); gl.deleteBuffer(m.knots.ibo); gl.deleteTexture(m.knots.tex);
    m.knots = null;
  };
  const freeTrail = (s: LevelStore): void => {
    if (!s.trail) return;
    gl.deleteVertexArray(s.trail.vao); gl.deleteBuffer(s.trail.vbo); gl.deleteBuffer(s.trail.ibo);
    s.trail = null;
  };
  const freeLevel = (s: LevelStore): void => {
    freeTrail(s);
    for (const m of s.meshes.values()) freeMesh(m);
    if (s.texture) gl.deleteTexture(s.texture);
  };

  function setMesh(level: number, mesh: PackedMesh): void {
    const s = store(level);
    const old = s.meshes.get(mesh.key);
    if (old) freeMesh(old);
    const vao = gl.createVertexArray()!, vbo = gl.createBuffer()!, ibo = gl.createBuffer()!, inst = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
    const stride = VERTEX_FLOATS * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (const [loc, size, at] of [[3, 4, 0], [4, 4, 16], [5, 1, 32]]) {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, at); gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    s.meshes.set(mesh.key, { mesh, vao, vbo, ibo, inst, count: 0, knots: null });
    s.dirty = true;
  }

  function setKnots(level: number, key: string, knots: KnotMesh | null): void {
    const m = levels.get(level)?.meshes.get(key);
    if (!m) return;
    freeKnots(m);
    if (!knots) return;
    const vao = gl.createVertexArray()!, vbo = gl.createBuffer()!, ibo = gl.createBuffer()!, tex = gl.createTexture()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, knots.verts, gl.STATIC_DRAW);
    const stride = VERTEX_FLOATS * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, knots.index, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.inst);
    for (const [loc, size, at] of [[3, 4, 0], [4, 4, 16], [5, 1, 32]]) {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, at); gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, KNOT_ROW, knots.rows, 0, gl.RGBA, gl.FLOAT, knots.texels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    m.knots = { knots, vao, vbo, ibo, tex };
  }

  function setInstances(level: number, keep: readonly string[] | null, add: readonly Instance[]): void {
    const s = store(level);
    if (keep) {
      const wanted = new Set(keep);
      for (const k of [...s.instances.keys()]) if (!wanted.has(k)) s.instances.delete(k);
    }
    for (const i of add) s.instances.set(i.key, i);
    s.dirty = true;
  }

  function setTrail(level: number, verts: Float32Array | null): void {
    const s = verts && verts.length > 0 ? store(level) : levels.get(level);
    if (!s) return;
    freeTrail(s);
    if (!verts || verts.length === 0) return;
    const segments = verts.length / (4 * VERTEX_FLOATS);
    const index = new Uint32Array(segments * 6);
    for (let n = 0; n < segments; n++) index.set([4 * n, 4 * n + 1, 4 * n + 2, 4 * n + 2, 4 * n + 1, 4 * n + 3], 6 * n);
    const vao = gl.createVertexArray()!, vbo = gl.createBuffer()!, ibo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    const stride = VERTEX_FLOATS * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, still);
    for (const [loc, size, at] of [[3, 4, 0], [4, 4, 16], [5, 1, 32]]) {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, at); gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    s.trail = { vao, vbo, ibo, verts, segments };
  }

  /** The level's instance buffers and its colour texture, from its instances. */
  function rebuild(s: LevelStore): void {
    s.dirty = false;
    s.base.clear();
    let total = 0;
    const per = new Map<string, Instance[]>();
    for (const i of s.instances.values()) {
      const m = s.meshes.get(i.mesh);
      if (!m) continue;
      s.base.set(i.key, total);
      total += m.mesh.strandCount + m.mesh.loopCount;
      const list = per.get(i.mesh);
      if (list) list.push(i); else per.set(i.mesh, [i]);
    }
    const rows = Math.max(1, Math.ceil(total / 1024));
    const pixels = new Uint8Array(rows * 1024 * 4);
    for (const i of s.instances.values()) { const b = s.base.get(i.key); if (b !== undefined) pixels.set(i.colours, 4 * b); }
    if (!s.texture) s.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, s.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1024, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    for (const m of s.meshes.values()) {
      const list = per.get(m.mesh.key) ?? [];
      const data = new Float32Array(list.length * 9);
      list.forEach((i, k) => { data.set(i.from, 9 * k); data.set(i.to, 9 * k + 4); data[9 * k + 8] = s.base.get(i.key)!; });
      gl.bindBuffer(gl.ARRAY_BUFFER, m.inst);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      m.count = list.length;
    }
  }

  function draw(a: DrawArgs): number {
    const W = Math.max(1, Math.round(a.width * a.dpr)), H = Math.max(1, Math.round(a.height * a.dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H);
    const k = a.look;
    gl.clearColor(k.back[0], k.back[1], k.back[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const s = levels.get(a.level);
    if (!s) return 0;
    if (s.dirty) rebuild(s);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(u.t, a.t);
    gl.uniform2f(u.cam, a.x, a.y);
    gl.uniform2f(u.turn, Math.cos(a.turn), Math.sin(a.turn));
    gl.uniform1f(u.scale, a.scale * a.dpr);
    gl.uniform2f(u.half, W / 2, H / 2);
    gl.uniform3f(u.back, k.back[0], k.back[1], k.back[2]);
    gl.uniform3f(u.open, k.open[0], k.open[1], k.open[2]);
    gl.uniform3f(u.unknown, k.unknown[0], k.unknown[1], k.unknown[2]);
    gl.uniform1f(u.openWidth, k.openWidth * a.dpr);
    gl.uniform4f(u.colour, k.edge[0], k.edge[1], k.edge[2], 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.texture);
    gl.uniform1i(u.colours, 0);
    gl.uniform1i(u.knotTex, 1);
    gl.uniform1i(u.knot, 0);
    const fade = 1 - a.t;
    let vertices = 0;
    /** A mesh with a candidate morph: its circuits or its strands from the knots, through the mesh's instances. */
    const drawKnots = (m: GlMesh, g: GlKnots, loops: boolean, opacity: number): void => {
      const kn = g.knots, r = loops ? kn.loops : kn.strands, { k, u: along } = knotAt(kn.times, a.t);
      const shown = loops ? fadeAt(kn.times, kn.fade, a.t) : opacity;
      if (r.count === 0 || shown <= 0) return;
      gl.uniform1i(u.knot, 1);
      gl.uniform1i(u.knotCount, kn.times.length);
      gl.uniform1i(u.at, k);
      gl.uniform1f(u.mix, along);
      gl.uniform2f(u.home, kn.s[0], kn.s[1]);
      gl.uniform1f(u.opacity, shown);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, g.tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(g.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, r.count * 6, gl.UNSIGNED_INT, r.start * 6 * 4, m.count);
      vertices += r.count * 4 * m.count;
      gl.uniform1i(u.knot, 0);
      gl.uniform1f(u.opacity, opacity);
    };
    const pass = (range: (m: PackedMesh) => Range, lines: boolean, width: number, opacity: number, knots: 'loops' | 'strands' | null = null): void => {
      if (opacity <= 0) return;
      gl.uniform1i(u.lines, lines ? 1 : 0);
      gl.uniform1f(u.width, width * a.dpr);
      gl.uniform1f(u.opacity, opacity);
      for (const m of s.meshes.values()) {
        if (knots && m.knots) {
          if (m.count > 0) drawKnots(m, m.knots, knots === 'loops', opacity);
          continue;
        }
        const r = range(m.mesh);
        if (m.count === 0 || r.count === 0) continue;
        gl.bindVertexArray(m.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, r.count * 6, gl.UNSIGNED_INT, r.start * 6 * 4, m.count);
        vertices += r.count * 4 * m.count;
      }
    };
    if (a.edges) pass((m) => m.inner, false, k.edgeWidth, fade * k.edgeStrength);
    pass((m) => m.loops, true, k.lineWidth, fade, 'loops');
    if (a.edges) pass((m) => m.outline, false, k.edgeWidth, k.edgeStrength);
    pass((m) => m.strands, true, k.lineWidth, 1, 'strands');
    if (a.trail && s.trail) {
      gl.uniform1i(u.lines, 2);
      gl.uniform1f(u.width, k.trailWidth * a.dpr);
      gl.uniform1f(u.opacity, 1);
      gl.uniform2f(u.tau, a.trail.tau[0], a.trail.tau[1]);
      gl.uniform2f(u.mark, a.trail.mark?.[0] ?? 0, a.trail.mark?.[1] ?? 0);
      gl.uniform4f(u.solid, k.trail[0], k.trail[1], k.trail[2], a.trail.closed ? 1 : 0);
      gl.bindVertexArray(s.trail.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, s.trail.segments * 6, gl.UNSIGNED_INT, 0, 1);
      vertices += s.trail.segments * 4;
    }
    gl.bindVertexArray(null);
    return vertices;
  }

  return {
    levels,
    setMesh,
    setKnots,
    knotted(level) { let n = 0; for (const m of levels.get(level)?.meshes.values() ?? []) if (m.knots) n++; return n; },
    setInstances,
    setColours(list) {
      for (const c of list) {
        const s = levels.get(c.level), inst = s?.instances.get(c.key);
        if (!s || !inst) continue;
        s.instances.set(c.key, { ...inst, colours: c.colours, open: c.open, unknown: c.unknown });
        s.dirty = true;
      }
    },
    setTrail,
    keepLevels(lo, hi) {
      for (const [l, s] of [...levels]) if (l < lo || l > hi) { freeLevel(s); levels.delete(l); }
    },
    clear() {
      for (const s of levels.values()) freeLevel(s);
      levels.clear();
    },
    draw,
    dispose() {
      for (const s of levels.values()) freeLevel(s);
      levels.clear();
      gl.deleteBuffer(still);
      gl.deleteProgram(program);
    },
    get lost() { return lost; },
  };
}
