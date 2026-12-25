// The 3D world behind the page: one WebGL2 canvas, no libraries.
//
// Two things are drawn:
//   glyphs  tens of thousands of single characters. They form a cloud, spread into a
//           galaxy, close into a tunnel and settle into a landscape as you scroll.
//   racks   one per sample machine in data.js. Search and clicks move the real ones.
//
// Everything is a function of (time, stop), where stop is the scroll position in
// sections: 0 cloud, 1 fleet, 2 search, 3 tunnel, 4 terminal, 5 the rest.

const GLYPHS = " .`:-_,;'~+=<>/|\\?!^*ijltcrvxszyunoeaw1723456980$&%@#MWBSH[]{}()";
const CLOUD = [ // the cumulus: x, y, z, radius
  [0, 1, 0, 8.5], [-8, -1, 1, 6.2], [8.5, -.5, -1, 6.4], [-3.5, 6.5, -1, 5.6], [4.2, 5.8, 1, 5.2],
  [-14, -2.6, 0, 4], [14.6, -2.4, 0, 4.2], [0, -2, 6, 5.4], [-6, -2.6, 6, 4], [7, -2.6, 5, 4.2],
  [.8, 10, -1, 3.5], [-9.5, 3.6, -1, 3.7], [10.4, 4, -2, 3.6], [-18, -3.6, .5, 2.2], [18.8, -3.5, 0, 2.3],
];
const RING = 13;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---- matrices (column-major) ----
function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), d = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * d, -1, 0, 0, 2 * far * near * d, 0];
}
function lookAt(e, c, roll) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]];
  let l = Math.hypot(...z); z = z.map(v => v / l);
  const up = [Math.sin(roll), Math.cos(roll), 0];
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  l = Math.hypot(...x); x = x.map(v => v / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const dot = a => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1];
}

// ---- shaders ----
const GLYPH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a;      // place in the cloud, and how lit it is there
layout(location=1) in vec4 r;      // four random numbers
uniform mat4 V, P;
uniform vec3 form;                 // 0..1 progress: galaxy, tunnel, landscape
uniform vec4 mouse;                // ndc position, strength, aspect
uniform vec4 bolt;                 // lightning: position, strength
uniform float t, px, travel, warp, gain;
uniform vec2 shift;
out vec4 col; flat out float gl;
const float TAU = 6.2831853;
float hash(float n){ return fract(sin(n*127.1)*43758.5453); }
void main(){
  // staggered so that shapes dissolve into each other instead of sliding
  vec3 w = smoothstep(vec3(r.x*.45), vec3(r.x*.45+.55), form);

  // the cloud, breathing
  vec3 cloud = a.xyz + .22*vec3(sin(t*.5+a.y+r.y*6.), sin(t*.4+a.x*.5), cos(t*.45+a.x+r.z*6.));

  // a two-armed galaxy with a data beam through its middle
  float rad = 3.5 + pow(r.y, .7)*46.;
  float ang = floor(r.z*2.)*3.14159 + rad*.17 + (r.w-.5)*1.5 + t*.35/(1.+rad*.12);
  vec3 gal = vec3(cos(ang)*rad, (r.x-.5)*(1.5+rad*.10)-6.5, sin(ang)*rad);
  if (r.w > .95){ float h = fract(r.y+t*.05*(.5+r.x)); ang = floor(r.z*3.)*TAU/3.+t+h*22.;
    gal = vec3(cos(ang)*1.3, (h-.5)*44., sin(ang)*1.3); }

  vec4 v = V*vec4(mix(cloud, gal, w.x), 1.);

  // the tunnel and the landscape live in camera space
  float z = fract(r.y - travel);
  z = -z*150.;
  float strand = floor(r.z*34.)/34.*TAU + z*.012 + t*.12;
  float bend = z*z*.0009;
  vec3 tun = vec3(cos(strand)*(5.4+r.w*1.1)+sin(t*.31)*bend, sin(strand)*(5.4+r.w*1.1)+cos(t*.23)*bend, z);
  vec3 land = vec3((r.z-.5)*150., 0., -6.-r.y*r.y*105.);
  float tz = land.z - t*1.6;
  float hgt = sin(land.x*.13+tz*.05)*1.8 + sin(land.x*.31-tz*.11)*.9 + sin(tz*.2)*.8 + pow(abs(land.x)/40.,2.)*3.2;
  land.y = -9.5 + hgt;
  v.xyz = mix(v.xyz, tun, w.y);
  v.xyz = mix(v.xyz, land, w.z);

  gl_Position = P*v;
  gl_Position.xy += shift*gl_Position.w;
  float d = -v.z;

  // characters scatter around the pointer
  vec2 m = gl_Position.xy/max(gl_Position.w,.01) - mouse.xy; m.x *= mouse.w;
  float push = mouse.z*exp(-dot(m,m)*22.);
  gl_Position.xy += normalize(m+1e-4)*vec2(1./mouse.w,1.)*push*.16*gl_Position.w;

  // colour per shape
  float s = a.w;
  vec3 cC = mix(vec3(.10,.05,.36), vec3(.16,.42,.95), smoothstep(.08,.45,s));
  cC = mix(cC, vec3(.62,.93,1.), smoothstep(.42,.78,s));
  cC = mix(cC, vec3(1.), smoothstep(.86,1.05,s));
  cC += vec3(1.,.0,.85)*smoothstep(-1.,-5.5,a.y)*.55*(.4+r.w);
  float b = bolt.w*exp(-dot(a.xyz-bolt.xyz,a.xyz-bolt.xyz)*.035);
  cC += vec3(1.,.55,1.)*b*2.2;
  cC *= .38+.75*r.w*r.w;                  // uneven ink keeps single characters readable
  float aC = .22+.78*s+b*.6;
  vec3 cG = mix(vec3(.25,.55,1.), vec3(1.,.15,.95), step(.78,r.x)); if (r.w>.95) cG = vec3(.5,.97,1.);
  float aG = .5*(1.-rad/62.)+(r.w>.95?.3:0.);
  vec3 cT = mix(vec3(0.,.85,1.), vec3(1.,.0,.9), step(.5,fract(floor(r.z*34.)*.381)));
  cT = mix(cT, vec3(1.), .55*step(.93,r.x));
  float aT = smoothstep(-150.,-60.,v.z)*.95;
  vec3 cL = mix(vec3(.12,.25,.85), vec3(1.,.1,.9), smoothstep(-.5,3.6,hgt)); 
  float aL = .75*smoothstep(-108.,-50.,v.z);
  vec3 c = mix(mix(mix(cC,cG,w.x),cT,w.y),cL,w.z);
  float al = mix(mix(mix(aC,aG,w.x),aT,w.y),aL,w.z);
  float size = mix(mix(mix(1.02,.46,w.x),.55,w.y),.62,w.z)*(.7+.6*r.w);
  size *= 1.+w.y*(.25+warp)*r.x;

  float tick = floor(t*(.6+r.z*3.)+r.w*10.);
  float dens = mix(s, .25+.6*r.x, max(max(w.x,w.y),w.z));
  gl = clamp(floor(dens*50.+hash(tick+r.y*91.)*13.), 1., 63.);
  float p = size*px/max(d,.1);
  gl_PointSize = clamp(p, 2., 72.);
  al *= min(1.,p*p/16.+.2);
  if (d < .5) { gl_Position = vec4(2.,2.,2.,1.); }
  col = vec4(c*al*gain, smoothstep(.6,5.,d));
}`;
const GLYPH_FS = `#version 300 es
precision mediump float;
in vec4 col; flat in float gl; uniform sampler2D atlas; out vec4 o;
void main(){
  vec2 cell = vec2(mod(gl,8.), floor(gl/8.));
  float k = texture(atlas,(cell+gl_PointCoord)/8.).r;
  if (k < .1) discard;
  o = vec4(col.rgb, smoothstep(.12,.6,k)*col.a);
}`;
const RACK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 uv;
layout(location=3) in vec4 at;     // position, scale
layout(location=4) in vec4 st;     // yaw, heat (match), dim, id
uniform mat4 V, P; uniform vec2 shift;
out vec3 N, W; out vec2 U; out vec4 S; flat out float face;
void main(){
  vec3 q = p*vec3(1.5,2.5,.6)*at.w; vec3 m = n;
  float c = cos(st.x), s = sin(st.x);
  q = vec3(q.x*c+q.z*s, q.y, -q.x*s+q.z*c); m = vec3(m.x*c+m.z*s, m.y, -m.x*s+m.z*c);
  vec4 v = V*vec4(q+at.xyz,1.);
  gl_Position = P*v; gl_Position.xy += shift*gl_Position.w;
  N = m; W = -v.xyz; U = uv; S = st; face = n.z > .5 ? 1. : 0.;
}`;
const RACK_FS = `#version 300 es
precision highp float;
in vec3 N, W; in vec2 U; in vec4 S; flat in float face;
uniform float t, alpha; out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5453); }
void main(){
  float heat = S.y, dim = S.z;
  vec3 tint = mix(vec3(.22,.55,1.), vec3(0.,1.,1.), heat);
  vec2 e = min(U,1.-U)*vec2(1.5,2.5); if (face<.5) e = min(U,1.-U)*2.;
  float w = fwidth(e.x)+fwidth(e.y);
  float edge = 1.-smoothstep(.02,.02+w*1.2+.02, min(e.x,e.y));
  vec3 c = vec3(.012,.016,.05) + tint*.05*max(0.,N.y);
  if (face>.5){                                  // front: nine units, vents and lights
    vec2 g = vec2(U.x, U.y*9.); float u = floor(g.y); float y = fract(g.y);
    float in_ = step(.08,U.x)*step(U.x,.92);
    c += tint*.16*in_*step(.12,y)*step(y,.88)*(.55+.45*step(.5,fract(U.x*22.))*step(.3,U.x));
    float led = step(.11,U.x)*step(U.x,.25)*step(.36,y)*step(y,.66)*step(.35,fract((U.x-.11)/.07));
    float id = hash(vec2(S.w,u+floor((U.x-.11)/.07)*17.));
    float on = step(.35, fract(id*7.+t*(.3+id*1.9)));
    vec3 lc = id>.72 ? vec3(1.,.1,.95) : vec3(.2,1.,.95);
    c += lc*led*on*1.7;
    float bar = step(.62,U.x)*step(U.x,.62+.27*(.3+.7*hash(vec2(S.w,u))*(.7+.3*sin(t*2.+id*40.))))*step(.44,y)*step(y,.6);
    c += tint*bar*.9;
  }
  c += tint*edge*(.75+heat*1.6);
  c += tint*heat*.10;
  float far = exp(-max(0.,length(W)-14.)*.022);
  o = vec4(c*far*mix(1.,.16,dim)*alpha, 1.);
}`;
const QUAD_VS = `#version 300 es
out vec2 u; void main(){ vec2 p = vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); u=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
const BLUR_FS = `#version 300 es
precision mediump float; in vec2 u; uniform sampler2D tex; uniform vec2 dir; uniform float cut; out vec4 o;
vec3 s(vec2 p){ return max(texture(tex,p).rgb-cut,0.); }
void main(){ o = vec4(s(u)*.227+(s(u+dir*1.385)+s(u-dir*1.385))*.316+(s(u+dir*3.231)+s(u-dir*3.231))*.0703,1.); }`;
const FINAL_FS = `#version 300 es
precision highp float; in vec2 u; uniform sampler2D tex, b1, b2; uniform float warp, t, wide; uniform vec4 veil; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23))+t)*43758.5); }
void main(){
  vec2 d = u-.5; vec2 q = u - d*warp*.12*dot(d,d);
  float ab = (.0012+warp*.022)*dot(d,d)*4.;
  vec3 c = vec3(texture(tex,q-d*ab).r, texture(tex,q).g, texture(tex,q+d*ab).b);
  c += texture(b1,q).rgb*.7 + texture(b2,q).rgb*.8;
  c += vec3(.016,.010,.045)*(1.2-length(d));
  float side = wide>.5 ? smoothstep(.62,.30,u.x) : smoothstep(.38,.62,u.y);   // where the words are
  float mid = 1.-smoothstep(.16,.5,length(d*vec2(wide>.5?1.:.6,wide>.5?1.35:1.)));
  c *= 1.-veil.x*side; c *= 1.-veil.y*mid; c *= 1.-veil.z;
  c += warp*warp*warp*vec3(.75,.9,1.)*.9;
  c = c/(1.+max(max(c.r,c.g),c.b)*.22);
  o = vec4(c+(h(gl_FragCoord.xy)-.5)/200., 1.);
}`;

// ---- the world ----
export function createSpace(canvas, machines, { still = false } = {}) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const phone = Math.min(innerWidth, innerHeight) < 600;
  let COUNT = phone ? 14000 : 24000;

  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const loc = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i).name; loc[u] = gl.getUniformLocation(p, u); }
    return { p, loc };
  };
  let glyphs, racks, blur, final;
  try {
    glyphs = program(GLYPH_VS, GLYPH_FS); racks = program(RACK_VS, RACK_FS);
    blur = program(QUAD_VS, BLUR_FS); final = program(QUAD_VS, FINAL_FS);
  } catch (e) { console.warn("cloudssh: 3D background off:", e.message); return null; }

  const buffer = (data, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return b;
  };
  const attr = (i, size, stride = 0, off = 0, div = 0) => {
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(i, div);
  };

  // glyphs: points on the outside of the union of the cloud's spheres
  const glyphVAO = gl.createVertexArray();
  gl.bindVertexArray(glyphVAO);
  {
    const pts = cloudPoints(COUNT);
    buffer(pts); attr(0, 4);
    const rnd = new Float32Array(COUNT * 4).map(Math.random);
    buffer(rnd); attr(1, 4);
  }

  // one box, drawn once per machine
  const N = machines.length;
  const inst = new Float32Array(N * 8);
  const rackVAO = gl.createVertexArray();
  gl.bindVertexArray(rackVAO);
  buffer(boxVertices()); attr(0, 3, 32, 0); attr(1, 3, 32, 12); attr(2, 2, 32, 24);
  const instBuf = buffer(inst, gl.DYNAMIC_DRAW); attr(3, 4, 32, 0, 1); attr(4, 4, 32, 16, 1);
  gl.bindVertexArray(null);

  const atlas = gl.createTexture();
  const drawAtlas = () => {
    const c = document.createElement("canvas"), cell = 64; c.width = c.height = cell * 8;
    const x = c.getContext("2d");
    x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `700 46px "Martian Mono", monospace`;
    for (let i = 0; i < 64; i++) x.fillText(GLYPHS[i] || "#", (i % 8 + .5) * cell, ((i >> 3) + .54) * cell);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  drawAtlas();
  document.fonts?.load(`700 46px "Martian Mono"`).then(drawAtlas, () => {});

  // ---- render targets ----
  let W = 0, H = 0, quality = 1, T = null;
  const target = (w, h) => {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  };
  const drop = o => { gl.deleteTexture(o.tex); gl.deleteFramebuffer(o.fbo); };
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, phone ? 2 : 1.75) * quality;
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (T && w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    if (T) { [T.scene, T.a, T.b, T.c, T.d].forEach(drop); gl.deleteFramebuffer(T.ms); gl.deleteRenderbuffer(T.rc); gl.deleteRenderbuffer(T.rd); }
    const q = (n) => target(Math.max(1, W / n | 0), Math.max(1, H / n | 0));
    T = { scene: target(W, H), a: q(4), b: q(4), c: q(8), d: q(8), ms: gl.createFramebuffer(), rc: gl.createRenderbuffer(), rd: gl.createRenderbuffer() };
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.ms);
    gl.bindRenderbuffer(gl.RENDERBUFFER, T.rc); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, W, H);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, T.rc);
    gl.bindRenderbuffer(gl.RENDERBUFFER, T.rd); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT16, W, H);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, T.rd);
  }

  // ---- machines: where each one wants to be ----
  const zones = [...new Set(machines.map(m => m[3]))].sort();
  const perZone = zones.map(z => machines.filter(m => m[3] === z).length);
  const seen = zones.map(() => 0);
  const items = machines.map((m, i) => {
    const k = zones.indexOf(m[3]);
    return { m, i, ring: k, angle: seen[k]++ / perZone[k] * Math.PI * 2 + k * .06, x: 0, y: 0, z: 0, s: 1, yaw: 0, heat: 0, dim: 0, sx: 0, sy: 0, vis: false };
  });
  let turned = 0;                       // how far the ring turned since the last frame
  let matches = null, hover = -1;       // matches: Set of indexes while searching, or null

  const state = { stop: 0, warp: 0, travel: 0, spin: 1.4, fling: 0, held: false, tilt: 0, mouse: [9, 9], mouseOn: 0, mx: 0, my: 0, bolt: [0, 0, 0, 0], nextBolt: 1.2 };
  let time = 40, view, proj, shift = [0, 0], aspect = 1, first = true;

  function place(dt, stop) {
    const search = smooth(1.45, 1.85, stop) * (1 - smooth(2.35, 2.7, stop));
    const list = matches && search > .02 ? items.filter(o => matches.has(o.i)) : [];
    // matches line up in a wall facing you, sized to fit however many there are
    const wide = aspect > 1, gapX = list.length > 8 ? 1.9 : 2.5, boxW = wide ? 17 : 13, boxH = wide ? 15 : 12;
    const cols = list.length === 4 ? 2 : Math.max(1, Math.ceil(Math.sqrt(list.length * (boxW / gapX) / (boxH / 3))));
    const rows = Math.ceil(list.length / cols), fit = Math.min(1.5, boxW / (cols * gapX), boxH / (rows * 3));
    const spread = mix(.32, 1, smooth(.05, .7, stop)), k = first || still ? 1 : 1 - Math.exp(-dt * 5.5);
    const tc = Math.cos(turned), ts = Math.sin(turned);
    let n = 0;
    for (const o of items) {
      const on = list.length && matches.has(o.i);
      const a = o.angle + state.spin;
      if (!on) { [o.x, o.z] = [o.x * tc - o.z * ts, o.x * ts + o.z * tc]; o.yaw -= turned; }   // turn with the hand, no lag
      let x = Math.sin(a) * RING * spread, y = (1 - o.ring) * 3.9 * spread + Math.sin(time * .6 + o.i) * .12, z = -Math.cos(a) * RING * spread, s = 1, yaw = -a;
      if (!on) z = mix(z, -9 - Math.abs(z) * .6, search);      // clear the view to the matches
      if (on) {
        const c = n % cols, r = n / cols | 0; n++;
        const inRow = r === rows - 1 ? list.length - cols * (rows - 1) : cols;
        x = mix(x, (c - (inRow - 1) / 2) * gapX * fit, search); y = mix(y, ((rows - 1) / 2 - r) * 3 * fit, search);
        z = mix(z, 1, search); s = mix(1, fit, search); yaw = mix(yaw, Math.sin(time * .5 + n * .3) * .16, search);
      }
      if (hover === o.i) s *= 1.14;
      const lag = still ? 1 : on ? k * (.75 + .25 * Math.sin(o.i)) : k;
      o.x += (x - o.x) * lag; o.y += (y - o.y) * lag; o.z += (z - o.z) * lag; o.s += (s - o.s) * lag;
      let dy = yaw - o.yaw; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2; o.yaw += dy * lag;
      o.heat += ((on || hover === o.i ? 1 : 0) - o.heat) * lag;
      o.dim += ((matches && !on ? search : 0) - o.dim) * lag;
      inst.set([o.x, o.y, o.z, o.s, o.yaw, o.heat, o.dim, o.i], o.i * 8);
    }
    first = false;
  }

  const KEYS = { // camera per stop: eye, target, field of view, screen shift for wide and tall screens
    eye: [[0, 1.5, 47], [0, 2.4, 11.5], [0, .5, 19], [0, 0, 4], [0, 0, 3], [0, 0, 3]],
    look: [[0, 1.2, 0], [0, -.4, -6], [0, 0, 0], [0, 0, -20], [0, 0, -20], [0, 0, -20]],
    wide: [[.51, .02], [.40, 0], [.44, 0], [0, 0], [0, 0], [0, 0]],
    tall: [[0, -.7], [0, -.52], [0, -.5], [0, 0], [0, 0], [0, 0]],
    veil: [[.35, 0, 0], [.86, 0, 0], [.9, 0, 0], [0, .9, .1], [0, 0, .3], [0, 0, .4]],
  };
  const key = (list, s) => { const i = clamp(Math.floor(s), 0, list.length - 1), j = Math.min(i + 1, list.length - 1), f = s - i; return list[i].map((v, k) => mix(v, list[j][k], f)); };

  let lastSpin = state.spin;
  function frame(dt) {
    time += dt; state.travel = (state.travel + dt * (.05 + state.warp * .55)) % 1;
    const s = clamp(state.stop, 0, 5), wide = aspect > 1;
    // the ring drifts by itself, follows the hand while held, and glides on when let go
    if (!state.held) { state.fling *= Math.exp(-dt * 1.9); state.spin += (state.fling + .035) * dt; }
    turned = state.spin - lastSpin; lastSpin = state.spin;
    if (!state.held && Math.abs(s - 1) > .6) state.tilt *= Math.exp(-dt * 3);
    resize(); aspect = W / H;
    state.mx += ((state.mouseOn ? state.mouse[0] : 0) - state.mx) * Math.min(1, dt * 3);
    state.my += ((state.mouseOn ? state.mouse[1] : 0) - state.my) * Math.min(1, dt * 3);
    state.nextBolt -= dt; state.bolt[3] *= Math.exp(-dt * 5);
    if (!still && state.nextBolt < 0 && s < .8) { flash(); state.nextBolt = Math.random() < .35 ? .14 : 2 + Math.random() * 3.5; }

    // camera
    const eye = key(KEYS.eye, s), look = key(KEYS.look, s), pull = wide ? 1 : 1 + .75 * (1 - smooth(.1, .8, s));
    eye[0] += state.mx * (s < 1 ? 5 : 1.6) + Math.sin(time * .2) * (s < 1 ? 2.2 : .5); eye[1] += state.my * (s < 1 ? 2.5 : 1) + state.tilt * smooth(.4, 1, s) * (1 - smooth(1.2, 1.7, s)); eye[2] *= pull;
    const fov = (wide ? mix(47, 62, smooth(.3, 1, s)) : mix(46, 78, smooth(.3, 1, s))) + state.warp * 45;
    proj = perspective(fov * Math.PI / 180, aspect, .3, 260);
    view = lookAt(eye, look, state.warp * .5 + Math.sin(time * .13) * .015);
    shift = key(wide ? KEYS.wide : KEYS.tall, s);
    const veil = key(KEYS.veil, s);
    if (!wide && s < 1) veil[0] = mix(.8, veil[0], s);

    place(dt, s);

    gl.bindFramebuffer(gl.FRAMEBUFFER, T.ms); gl.viewport(0, 0, W, H);
    gl.clearColor(.008, .006, .022, 1); gl.enable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const alpha = smooth(.1, .5, s) * (1 - smooth(2.45, 2.85, s)) * (1 - state.warp);
    if (alpha > .01) {
      gl.useProgram(racks.p); gl.bindVertexArray(rackVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst);
      gl.uniformMatrix4fv(racks.loc.V, false, view); gl.uniformMatrix4fv(racks.loc.P, false, proj);
      gl.uniform2fv(racks.loc.shift, shift); gl.uniform1f(racks.loc.t, time % 1000); gl.uniform1f(racks.loc.alpha, alpha);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, N);
    }

    const g = glyphs.loc;
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); // solid characters with smooth edges, no sorting needed
    gl.useProgram(glyphs.p); gl.bindVertexArray(glyphVAO);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.uniform1i(g.atlas, 0);
    gl.uniformMatrix4fv(g.V, false, view); gl.uniformMatrix4fv(g.P, false, proj);
    gl.uniform3f(g.form, smooth(.1, .85, s), Math.max(smooth(2.3, 2.95, s), smooth(0, .4, state.warp)), smooth(3.3, 3.95, s) * (1 - smooth(0, .4, state.warp)));
    gl.uniform4f(g.mouse, state.mouse[0], state.mouse[1], state.mouseOn * (still ? 0 : 1), aspect);
    gl.uniform4fv(g.bolt, state.bolt); gl.uniform1f(g.t, time); gl.uniform1f(g.px, H / 2 / Math.tan(fov * Math.PI / 360));
    gl.uniform1f(g.travel, state.travel); gl.uniform1f(g.warp, state.warp); gl.uniform1f(g.gain, mix(.8, 1.15, smooth(.2, 1, s)) * (1 + state.warp)); gl.uniform2fv(g.shift, shift);
    gl.drawArrays(gl.POINTS, 0, COUNT);

    // resolve, bloom, finish
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.fbo);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.useProgram(blur.p); gl.uniform1i(blur.loc.tex, 0);
    const pass = (from, to, x, y, cut = 0) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo); gl.viewport(0, 0, to.w, to.h); gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(blur.loc.dir, x / to.w, y / to.h); gl.uniform1f(blur.loc.cut, cut); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(T.scene, T.a, 1, 0, .12); pass(T.a, T.b, 0, 1); pass(T.b, T.c, 1, 0); pass(T.c, T.d, 0, 1);
    pass(T.d, T.c, 2.2, 0); pass(T.c, T.d, 0, 2.2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(final.p);
    [T.scene, T.b, T.d].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.tex); });
    gl.uniform1i(final.loc.tex, 0); gl.uniform1i(final.loc.b1, 1); gl.uniform1i(final.loc.b2, 2);
    gl.uniform1f(final.loc.warp, state.warp); gl.uniform1f(final.loc.t, time % 10); gl.uniform1f(final.loc.wide, wide ? 1 : 0); gl.uniform4f(final.loc.veil, ...veil, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    project();
  }

  // where each machine is on screen, for labels and clicks
  function project() {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    for (const o of items) {
      const [x, y, z] = [o.x, o.y, o.z], v = view, p = proj;
      const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13], vz = v[2] * x + v[6] * y + v[10] * z + v[14];
      o.depth = -vz; o.vis = vz < -2;
      o.sx = ((p[0] * vx / -vz + shift[0]) * .5 + .5) * cw; o.sy = (.5 - (p[5] * vy / -vz + shift[1]) * .5) * ch;
      o.r = p[5] * o.s / -vz * ch * .5; // one world unit in pixels, at this machine
    }
  }

  function flash(nx, ny) {
    const p = CLOUD[Math.random() * 10 | 0];
    state.bolt = nx === undefined ? [p[0], p[1], p[2] + 3, 1] : [nx * 16, ny * 10, 6, 1.3];
  }

  return {
    state, items, flash, frame,
    get lost() { return gl.isContextLost(); },
    setMatches(set) { matches = set; },
    setHover(i) { hover = i; },
    /** Turns the ring by a drag of dx, dy pixels, so that the far racks stay under the pointer. Returns the angle. */
    drag(dx, dy) {
      const perUnit = proj[5] * canvas.clientHeight / 2 / (RING + 11.5), a = dx / perUnit / RING;
      state.spin += a; state.tilt = clamp(state.tilt + dy * .012, -5, 5);
      return a;
    },
    pick(x, y) {
      let best = null, d = Infinity;
      for (const o of items) {
        if (!o.vis || o.dim > .5) continue;
        const dx = Math.abs(o.sx - x) / (o.r * .85 + 6), dy = Math.abs(o.sy - y) / (o.r * 1.35 + 6);
        if (dx < 1 && dy < 1 && o.depth < d) { d = o.depth; best = o; }
      }
      return best;
    },
    // called with the average frame time; trades detail for smoothness, one step at a time
    slower() {
      if (quality > .55) quality *= .8; else if (COUNT > 7000) COUNT = COUNT * .7 | 0; else return false;
      return true;
    },
  };
}

function cloudPoints(count) {
  const out = new Float32Array(count * 4), total = CLOUD.reduce((s, c) => s + c[3] ** 2, 0);
  const light = [-.42, .74, .52];
  for (let i = 0; i < count;) {
    let pick = Math.random() * total, c = CLOUD[0];
    for (const q of CLOUD) { pick -= q[3] ** 2; if (pick <= 0) { c = q; break; } }
    const y = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y), n = [Math.cos(a) * r, y, Math.sin(a) * r];
    const rad = c[3] * (1 + (Math.random() - .5) * .14 + Math.sin(n[0] * 9 + c[0]) * Math.sin(n[1] * 8) * .05);
    const p = [c[0] + n[0] * rad, c[1] + n[1] * rad, c[2] + n[2] * rad];
    if (CLOUD.some(q => q !== c && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < q[3] * .93)) continue;
    if (n[2] < -.45) continue;                                     // the far side is never seen
    if (p[1] < -5.4) p[1] = -5.4 - Math.random() * .8;             // cumulus have flat bottoms
    const lit = clamp(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
    out.set([...p, clamp(lit * .92 + (p[1] + 5) * .018 + (Math.random() - .5) * .12, .02)], i * 4);
    i++;
  }
  return out;
}

function boxVertices() {
  const v = [];
  for (const [n, u, w] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]])
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]])
      v.push(...[0, 1, 2].map(k => (n[k] + u[k] * (a * 2 - 1) + w[k] * (b * 2 - 1)) / 2), ...n, a, b);
  return new Float32Array(v);
}
