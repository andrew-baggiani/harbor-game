// The hero's night skyline: one fullscreen WebGL2 fragment shader that ray-casts a handful of office towers, lights
// their windows procedurally, and plays the game's loop on the facade: a window lights gold (a decision), the call is
// made (mint if right, red if wrong), and a wrong call comes back later somewhere else in the building.
//
// No three.js: the scene is ~20 boxes and a sky, so a single shader is lighter than any engine and the lazy chunk
// stays a few KB. Loaded with a dynamic import after first paint; never imported on the server.

import { subscribe, snapshot } from "./bus";

export type TowerOptions = {
  /** Draw one frame and stop: reduced motion. */
  still: boolean;
  /** Phones and low-power devices: lower resolution, fewer towers, no story tags. */
  lite: boolean;
  /** Screen rects (client coordinates) that story tags must not cover: the headline, the reel, the buttons. */
  avoid: () => DOMRect[];
  /** 0..1 how far the hero has scrolled out of view. */
  scroll: () => number;
  /** QA only: never step quality down or freeze (to record motion on a software renderer). */
  noGuard?: boolean;
  /** Called once the first frame is on screen. */
  onReady: () => void;
};

export type TowerHandle = { dispose(): void; setVisible(v: boolean): void };

/* ------------------------------------------------------------------------------------------------ the city */

type Box = {
  x: number;
  z: number;
  hw: number;
  hd: number;
  top: number;
  yaw: number;
  floorH: number;
  bay: number;
  seed: number;
  density: number;
  bright: number;
  beacon: number;
};

const GROUND = -40;

function city(lite: boolean): Box[] {
  // Hand-placed, so the composition is designed rather than random: the main tower stands right of centre behind the
  // reel and runs off the top of the frame; a second tall one anchors the left; the rest step back into the haze.
  const b = (
    x: number,
    z: number,
    hw: number,
    hd: number,
    top: number,
    yaw: number,
    seed: number,
    o: Partial<Box> = {},
  ): Box => ({
    x,
    z,
    hw,
    hd,
    top,
    yaw,
    seed,
    floorH: 4,
    bay: 3,
    density: 0.42,
    bright: 1,
    beacon: 0,
    ...o,
  });
  const near = [
    b(50, -262, 17, 15, 290, 0.5, 1, { density: 0.4, bright: 1 }), // main tower, behind the reel
    b(-78, -340, 14, 12, 205, -0.3, 2, { density: 0.3, bay: 2.6, beacon: 1 }),
    b(150, -420, 18, 16, 175, -0.2, 5, { density: 0.28, bay: 2.8, beacon: 1 }),
    b(-6, -520, 19, 17, 235, 0.12, 3, { density: 0.26, floorH: 3.8, bay: 3.4, beacon: 1 }),
    b(-40, -150, 26, 22, 14, 0.08, 4, { density: 0.22, bay: 3.6 }),
  ];
  if (lite) return near;
  return [
    ...near,
    b(260, -600, 24, 20, 250, 0.3, 6, { density: 0.22, beacon: 1 }),
    b(-230, -560, 26, 22, 165, 0.4, 7, { density: 0.2, floorH: 3.6 }),
    b(100, -760, 22, 22, 140, -0.1, 8, { density: 0.22, bay: 3.6 }),
    b(-150, -860, 30, 26, 300, -0.15, 9, { density: 0.2, beacon: 1 }),
    b(420, -820, 30, 24, 200, 0.2, 10, { density: 0.2 }),
    b(-420, -760, 28, 30, 140, 0.1, 11, { density: 0.18 }),
    b(-330, -400, 18, 18, 90, 0.6, 13, { density: 0.22 }),
    b(120, -170, 18, 14, 12, -0.4, 14, { density: 0.2, bay: 3.4 }),
  ];
}

/* ------------------------------------------------------------------------------------------------ shaders */

const MAXB = 14;
const MAXE = 8;

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
#define MAXB ${MAXB}
#define MAXE ${MAXE}
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;
uniform mat3 uRot;
uniform float uFocal;
uniform int uNB;
uniform vec4 uA[MAXB]; // x, z, hw, hd
uniform vec4 uB[MAXB]; // top, yaw, floorH, bay
uniform vec4 uC[MAXB]; // seed, density, bright, beacon
uniform vec4 uEv[MAXE];  // box, face, cellU, floor
uniform vec4 uEvC[MAXE]; // rgb, intensity
uniform vec4 uAlarm;     // box, floor, intensity, -
uniform float uExpo;
out vec4 o;

float h11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float h31(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  float a=h31(vec3(i,1.)), b=h31(vec3(i+vec2(1,0),1.)), c=h31(vec3(i+vec2(0,1),1.)), d=h31(vec3(i+vec2(1,1),1.));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }

vec3 skyGrad(vec3 rd){
  float y = rd.y;
  vec3 top = vec3(.030,.034,.055);
  vec3 hor = vec3(.075,.045,.135);
  vec3 c = mix(hor, top, smoothstep(-.02, .5, y));
  c += vec3(.30,.13,.42) * exp(-max(y+.02,0.)*12.) * .24;           // the city's own glow from below
  c += vec3(.04,.30,.22) * .10 * pow(max(dot(rd, normalize(vec3(.75,.45,-1.))),0.), 6.); // teal, high right
  c += vec3(.35,.12,.60) * .08 * pow(max(dot(rd, normalize(vec3(-.8,.25,-1.))),0.), 5.); // violet, low left
  return c;
}
vec3 skyBase(vec3 rd){
  vec3 c = skyGrad(rd);
  float y = rd.y;
  if (y > 0.) {
    vec2 q = rd.xz / (y + .08) * .55 + vec2(uTime*.006, uTime*.002);
    float n = fbm(q);
    c += vec3(.20,.10,.30) * smoothstep(.48,.9,n) * .45 * smoothstep(.0,.2,y);
  }
  return c;
}
vec3 sky(vec3 rd){ return skyBase(rd); }

// Ray against box i in its own rotated frame. Returns t (or 1e9) and fills local hit + axis/sign.
float hitBox(int i, vec3 ro, vec3 rd, out vec3 lp, out int ax, out float sg){
  vec4 A = uA[i]; vec4 B = uB[i];
  float c = cos(B.y), s = sin(B.y);
  vec3 o = ro - vec3(A.x, 0., A.y);
  vec3 lo = vec3(c*o.x - s*o.z, o.y, s*o.x + c*o.z);
  vec3 ld = vec3(c*rd.x - s*rd.z, rd.y, s*rd.x + c*rd.z);
  vec3 bmin = vec3(-A.z, ${GROUND.toFixed(1)}, -A.w), bmax = vec3(A.z, B.x, A.w);
  vec3 inv = 1. / (ld + vec3(1e-6));
  vec3 t0 = (bmin-lo)*inv, t1 = (bmax-lo)*inv;
  vec3 mn = min(t0,t1), mx = max(t0,t1);
  float tn = max(max(mn.x,mn.y),mn.z), tf = min(min(mx.x,mx.y),mx.z);
  if (tn > tf || tn < 0.) return 1e9;
  lp = lo + ld*tn;
  if (tn == mn.x) { ax = 0; sg = -sign(ld.x); }
  else if (tn == mn.z) { ax = 2; sg = -sign(ld.z); }
  else { ax = 1; sg = 1.; }
  return tn;
}

vec3 litColor(float k){
  // Mostly warm office light (the game's gold), some cool screens, a little teal and violet from the brand.
  if (k < .58) return vec3(1.,.76,.46)*.72;
  if (k < .92) return vec3(.74,.82,1.)*.62;
  if (k < .96) return vec3(.30,.95,.75)*.5;
  return vec3(.66,.46,1.)*.6;
}

void main(){
  vec2 uv = (gl_FragCoord.xy - .5*uRes) / uRes.y;
  vec3 rd = normalize(uRot * vec3(uv, -uFocal));
  vec3 ro = uCam;

  float best = 1e9; int bi = -1; vec3 lp = vec3(0); int ax = 0; float sg = 1.;
  for (int i = 0; i < MAXB; i++) {
    if (i >= uNB) break;
    vec3 l; int a; float s;
    float t = hitBox(i, ro, rd, l, a, s);
    if (t < best) { best = t; bi = i; lp = l; ax = a; sg = s; }
  }

  vec3 col;
  vec3 skyc = sky(rd);
  if (bi < 0) {
    col = skyc;
  } else {
    vec4 A = uA[bi]; vec4 B = uB[bi]; vec4 C = uC[bi];
    float fh = B.z, bay = B.w;
    vec3 nl = ax == 0 ? vec3(sg,0,0) : ax == 2 ? vec3(0,0,sg) : vec3(0,1,0);
    float cy = cos(B.y), sy = sin(B.y);
    vec3 nw = vec3(cy*nl.x + sy*nl.z, nl.y, -sy*nl.x + cy*nl.z);
    float hw = ax == 0 ? A.w : A.z;
    float u = (ax == 0 ? lp.z * -sg : lp.x * sg) + hw;
    float y = lp.y;
    // facade: near-black with a cool rim from the sky and a violet bounce from the street
    vec3 fac = vec3(.020,.022,.034) + vec3(.05,.03,.10)*max(dot(nw, normalize(vec3(-.6,.2,.5))),0.)*.6
             + vec3(.02,.06,.07)*max(dot(nw, normalize(vec3(.7,.3,.4))),0.)*.5;
    if (ax == 1) {
      // roof: dark, with a faint parapet line
      float edge = max(abs(lp.x)-A.z+1.2, abs(lp.z)-A.w+1.2);
      col = fac*.8 + vec3(.06,.05,.10)*step(0.,edge);
    } else {
      float cols = floor(2.*hw / bay);
      float pad = (2.*hw - cols*bay) * .5;
      float uu = u - pad;
      float cu = floor(uu / bay);
      float fl = floor(y / fh);
      vec2 f = vec2(fract(uu/bay), fract(y/fh));
      vec2 fw = fwidth(vec2(uu/bay, y/fh));
      float far = smoothstep(.22, .55, max(fw.x, fw.y));
      float inCol = step(0., uu) * step(uu, cols*bay);
      // window opening with anti-aliased edges
      vec2 lo = vec2(.05,.22), hi = vec2(.95,.88);
      vec2 aa = max(fw, vec2(1e-4));
      float win = smoothstep(lo.x-aa.x, lo.x+aa.x, f.x) * smoothstep(hi.x+aa.x, hi.x-aa.x, f.x)
                * smoothstep(lo.y-aa.y, lo.y+aa.y, f.y) * smoothstep(hi.y+aa.y, hi.y-aa.y, f.y) * inCol;
      float faceId = float(ax) + (sg > 0. ? 1. : 0.);
      vec3 cell = vec3(cu + faceId*97., fl, C.x);
      // offices, not single windows: lights come on in runs of 2 to 6 bays along a floor
      float run = 2. + floor(h11(fl*3.1 + C.x*7.7) * 5.);
      float grp = floor((cu + floor(h11(fl + C.x)*run)) / run);
      float hA = h31(vec3(grp + faceId*53., fl, C.x));
      float floorBias = h11(fl*1.7 + C.x*13.1);          // some floors busy, some dark
      float dens = C.y * (.35 + 1.3*floorBias*floorBias);
      float lit = step(hA, dens) * step(.06, h31(cell + 11.3)); // the odd empty desk inside a lit office
      // a few windows change through the night: motion-sensor lights, someone leaving
      float hB = h31(cell + 7.7);
      if (hB < .14) {
        float per = 7. + 26.*h31(cell + 3.1);
        float k = floor(uTime/per + hB*40.);
        lit = step(h31(cell + k), dens + .1);
      }
      vec3 lc = litColor(h31(vec3(grp, fl, C.x) + 1.9)) * (.48 + .4*h31(cell + 5.3)) * C.z;
      // interior: a ceiling light strip, desks and partitions low down
      float strip = smoothstep(.74, .80, f.y) * smoothstep(.86, .82, f.y);
      float desk = step(f.y, .34 + .1*h31(vec3(floor(f.x*4.), fl, cu))) * step(.35, h31(vec3(floor(f.x*4.)+cu*4., fl, 9.)));
      vec3 inside = lc * (.74 + .7*strip) * mix(1., .8, desk) * (.78 + .22*f.y);
      // glass reflects the sky a little
      vec3 refl = skyGrad(reflect(rd, nw)) * .55 + vec3(.012,.014,.024);
      vec3 glass = mix(refl, inside, lit);
      float evGlow = 0.;
      vec3 evCol = vec3(0);
      // story events: one window lit gold, then mint or red; a halo bleeds onto the facade around it
      for (int k = 0; k < MAXE; k++) {
        vec4 E = uEv[k]; vec4 EC = uEvC[k];
        if (EC.a <= .001 || int(E.x) != bi || abs(E.y - faceId) > .5) continue;
        vec2 d = vec2((uu - (E.z+.5)*bay)/bay, (y - (E.w+.5)*fh)/fh);
        float on = step(abs(cu - E.z), .1) * step(abs(fl - E.w), .1);
        glass = mix(glass, EC.rgb * (1.6 + .5*strip), on * EC.a);
        evGlow += exp(-dot(d*vec2(1.,1.4), d*vec2(1.,1.4)) * 1.6) * EC.a;
        evCol += EC.rgb * exp(-dot(d,d) * 1.6) * EC.a;
      }
      // a whole floor going down (the ransomware morning)
      if (uAlarm.z > .001 && int(uAlarm.x) == bi && abs(fl - uAlarm.y) < .1) {
        float fl2 = .75 + .25*step(.5, h31(vec3(cu, floor(uTime*9.), 2.)));
        glass = mix(glass, vec3(1.,.30,.32) * 1.5 * fl2, uAlarm.z * win);
        evCol += vec3(1.,.25,.28) * .35 * uAlarm.z;
      }
      // mullions catch a little light between windows
      vec3 frame = fac + vec3(.03,.03,.05) * step(.96, f.x);
      col = mix(frame, glass, win);
      // far away the grid is sub-pixel: fade to its average instead of shimmering
      vec3 avg = mix(fac, mix(vec3(.02,.022,.04), vec3(1.,.8,.6)*.5*C.z, dens*.7), .5);
      col = mix(col, avg, far);
      col += evCol * .55;
    }
    // haze: distance and height fog in the sky's own colour, so towers step back into the night
    float fog = 1. - exp(-best * .0011);
    float lowFog = exp(-max(y + 6., 0.) * .022);
    col = mix(col, skyc * .8 + vec3(.004,.005,.008), clamp(fog + lowFog * .85, 0., 1.));
  }

  // aircraft warning lights on the tall roofs: slow red blink
  for (int i = 0; i < MAXB; i++) {
    if (i >= uNB) break;
    if (uC[i].w < .5) continue;
    vec3 bp = vec3(uA[i].x, uB[i].x + 4., uA[i].y);
    vec3 d = bp - ro;
    float t = dot(d, rd);
    if (t <= 0. || t > best + 8.) continue;
    float ang = length(d - rd*t) / t;
    float blink = smoothstep(.0, .15, sin(uTime*1.6 + uC[i].x*2.1)) ;
    col += vec3(1.,.22,.2) * (2.2e-6 / (ang*ang + 1.2e-6)) * blink * .5;
  }

  col *= uExpo;
  col = col / (1. + col*.35);                    // soft shoulder so gold and red never clip
  col = pow(col, vec3(.92));
  o = vec4(col, 1.);
}`;

/* ------------------------------------------------------------------------------------------------ the story */

type Beat = {
  clock: string;
  beat: string;
  ask: string;
  call: string;
  good: boolean;
  later?: { gap: string; text: string; floor?: boolean };
};

// Every line here is a scene the site already describes (Monday's nine decisions, and what comes back later).
const STORY: Beat[] = [
  {
    clock: "20:40",
    beat: "The drive",
    ask: "USB stick by the elevator",
    call: "Plugged in",
    good: false,
    later: { gap: "75 seconds later", text: "The printer wakes up on its own" },
  },
  {
    clock: "02:13",
    beat: "The push",
    ask: "A sign-in you didn't start",
    call: "Denied",
    good: true,
  },
  {
    clock: "21:30",
    beat: "The send",
    ask: "Autocomplete picked the wrong Mark",
    call: "Sent",
    good: false,
    later: { gap: "60 seconds later", text: "A stranger calls the desk" },
  },
  {
    clock: "16:52",
    beat: "The wire",
    ask: "New bank details, pay today",
    call: "Called to check",
    good: true,
  },
  {
    clock: "19:36",
    beat: "The call",
    ask: "IT needs the code on your phone",
    call: "Read it out",
    good: false,
    later: { gap: "Friday", text: "Every screen on the floor: files unavailable", floor: true },
  },
];

const GOLD: [number, number, number] = [1, 0.8, 0.42];
const MINT: [number, number, number] = [0.1, 0.96, 0.65];
const RED: [number, number, number] = [1, 0.27, 0.3];

/* ------------------------------------------------------------------------------------------------ math */

type V3 = [number, number, number];
type M3 = number[]; // column-major 3x3

function rotYX(yaw: number, pitch: number): M3 {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  // R = Ry(yaw) * Rx(pitch); columns
  return [cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp];
}

function mulT(m: M3, v: V3): V3 {
  // transpose(m) * v
  return [
    m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2],
    m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2],
    m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2],
  ];
}

/** World-space centre and outward normal of one window, mirroring the shader's face/cell layout exactly. */
function windowWorld(
  b: Box,
  face: number,
  cu: number,
  fl: number,
): { p: V3; n: V3; size: [number, number] } {
  const ax = face < 2 ? 0 : 2;
  const sg = face % 2 === 1 ? 1 : -1;
  const hw = ax === 0 ? b.hd : b.hw;
  const cols = Math.floor((2 * hw) / b.bay);
  const pad = (2 * hw - cols * b.bay) / 2;
  const u = pad + (cu + 0.5) * b.bay - hw; // back to local coordinate along the face
  const y = (fl + 0.53) * b.floorH;
  let lx: number, lz: number, nx: number, nz: number;
  if (ax === 0) {
    lx = sg * b.hw;
    lz = -sg * u;
    nx = sg;
    nz = 0;
  } else {
    lx = sg * u;
    lz = sg * b.hd;
    nx = 0;
    nz = sg;
  }
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw);
  return {
    p: [b.x + c * lx + s * lz, y, b.z - s * lx + c * lz],
    n: [c * nx + s * nz, 0, -s * nx + c * nz],
    size: [b.bay * 0.8, b.floorH * 0.66],
  };
}

function rayBox(b: Box, ro: V3, rd: V3): number {
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw);
  const ox = ro[0] - b.x,
    oz = ro[2] - b.z;
  const lo: V3 = [c * ox - s * oz, ro[1], s * ox + c * oz];
  const ld: V3 = [c * rd[0] - s * rd[2], rd[1], s * rd[0] + c * rd[2]];
  const mn: V3 = [-b.hw, GROUND, -b.hd],
    mx: V3 = [b.hw, b.top, b.hd];
  let tn = -Infinity,
    tf = Infinity;
  for (let i = 0; i < 3; i++) {
    const inv = 1 / (ld[i]! + 1e-6);
    let t0 = (mn[i]! - lo[i]!) * inv,
      t1 = (mx[i]! - lo[i]!) * inv;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tn = Math.max(tn, t0);
    tf = Math.min(tf, t1);
  }
  return tn <= tf && tn > 0 ? tn : Infinity;
}

/* ------------------------------------------------------------------------------------------------ engine */

export let cancelBoot = () => {};

export function startTower(
  canvas: HTMLCanvasElement,
  overlay: HTMLElement,
  opts: TowerOptions,
): Promise<TowerHandle | null> | null {
  const ctx = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
  });
  if (!ctx) return null;
  const gl: WebGL2RenderingContext = ctx;

  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT);
  const fs = sh(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  // Where the browser can compile in the background, wait for it across frames instead of blocking the main thread.
  const par = gl.getExtension("KHR_parallel_shader_compile") as {
    COMPLETION_STATUS_KHR: number;
  } | null;
  const linked = () => {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("[tower]", gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(prog));
      return false;
    }
    return true;
  };
  return new Promise<TowerHandle | null>((resolve) => {
    let disposed = false;
    const wait = () => {
      if (disposed) return resolve(null);
      if (par && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR)) {
        requestAnimationFrame(wait);
        return;
      }
      resolve(linked() ? begin() : null);
    };
    cancelBoot = () => (disposed = true);
    requestAnimationFrame(wait);
  });

  function begin(): TowerHandle {
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const u = {
      res: U("uRes"),
      time: U("uTime"),
      cam: U("uCam"),
      rot: U("uRot"),
      focal: U("uFocal"),
      nb: U("uNB"),
      a: U("uA"),
      b: U("uB"),
      c: U("uC"),
      ev: U("uEv"),
      evc: U("uEvC"),
      alarm: U("uAlarm"),
      expo: U("uExpo"),
    };

    const boxes = city(opts.lite);
    const A = new Float32Array(MAXB * 4),
      B = new Float32Array(MAXB * 4),
      C = new Float32Array(MAXB * 4);
    boxes.forEach((b, i) => {
      A.set([b.x, b.z, b.hw, b.hd], i * 4);
      B.set([b.top, b.yaw, b.floorH, b.bay], i * 4);
      C.set([b.seed, b.density, b.bright, b.beacon], i * 4);
    });
    gl.uniform1i(u.nb, boxes.length);
    gl.uniform4fv(u.a, A);
    gl.uniform4fv(u.b, B);
    gl.uniform4fv(u.c, C);
    const EV = new Float32Array(MAXE * 4);
    const EVC = new Float32Array(MAXE * 4);
    const ALARM = new Float32Array(4);

    /* ---- sizing: cap the pixel count so a 4K screen costs about what a laptop does */
    let W = 0,
      H = 0,
      scale = 1;
    const maxDpr = opts.lite ? 1 : 1.25;
    const budget = opts.lite ? 0.6e6 : 1.6e6;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      scale = Math.min(dpr, Math.sqrt(budget / (W * H))) * quality;
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.res, canvas.width, canvas.height);
    };
    let quality = 1;
    const ro = new ResizeObserver(() => {
      resize();
      if (opts.still) frame(performance.now());
    });
    ro.observe(canvas);

    /* ---- camera */
    const focal = 1 / Math.tan((50 * Math.PI) / 360);
    gl.uniform1f(u.focal, focal);
    let cam: V3 = [0, 30, 40];
    let rot: M3 = rotYX(0, 0);
    const camera = () => {
      const s = snapshot();
      const sc = opts.scroll();
      // Wider screens see more of the city; phones step back so the main tower still fits behind the headline.
      const aspect = W / H;
      const back = aspect < 0.9 ? 60 : 0;
      const side = aspect < 0.9 ? 18 : 0;
      cam = [s.x * 3.2 + side, 30 + s.y * -1.6 - sc * 26, 40 + back];
      rot = rotYX(-s.x * 0.05 + (aspect < 0.9 ? -0.08 : 0), 0.2 - s.y * 0.035 + sc * 0.12);
      gl.uniform3f(u.cam, cam[0], cam[1], cam[2]);
      gl.uniformMatrix3fv(u.rot, false, rot);
    };

    const project = (p: V3): [number, number, number] | null => {
      const d: V3 = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
      const l = mulT(rot, d);
      if (l[2] > -1) return null;
      const k = focal / -l[2];
      return [W / 2 + l[0] * k * H, H / 2 - l[1] * k * H, k * H];
    };

    /* ---- the story on the facade */
    const tagEl = document.createElement("div");
    tagEl.className = "tw-tag";
    tagEl.innerHTML = `<span class="tw-lock"></span><span class="tw-line"></span><span class="tw-chip"><span class="tw-k"></span><span class="tw-t"></span></span>`;
    const tag2 = tagEl.cloneNode(true) as HTMLDivElement;
    if (!opts.lite) overlay.append(tagEl, tag2);
    type Slot = {
      box: number;
      face: number;
      cu: number;
      fl: number;
      rgb: [number, number, number];
      a: number;
      target: number;
    };
    const slots: Slot[] = [];
    let alarm = { box: 0, fl: 0, a: 0, target: 0 };
    type Pin = { el: HTMLDivElement; slot: Slot | null; side: 1 | -1 };
    const pins: Pin[] = [
      { el: tagEl, slot: null, side: 1 },
      { el: tag2, slot: null, side: 1 },
    ];

    const occluded = (p: V3, self: number) => {
      const d: V3 = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
      const len = Math.hypot(d[0], d[1], d[2]);
      const rd: V3 = [d[0] / len, d[1] / len, d[2] / len];
      for (let i = 0; i < boxes.length; i++) {
        if (i === self) continue;
        if (rayBox(boxes[i]!, cam, rd) < len - 2) return true;
      }
      return false;
    };

    /** Pick a window that is on screen, facing us, not behind another tower, and not under the copy or the reel. */
    const pick = (prefer?: { box: number; face: number; fl?: number }) => {
      const hero = overlay.getBoundingClientRect();
      const avoid = opts.avoid().map((r) => ({
        l: r.left - hero.left - 24,
        t: r.top - hero.top - 24,
        r: r.right - hero.left + 24,
        b: r.bottom - hero.top + 24,
      }));
      // under the sticky nav (the stage starts 96px above the hero) and out of the fade at the bottom
      const top = 200;
      const bottom = H * 0.78;
      const hits = (l: number, t: number, r: number, b: number) =>
        l < 10 ||
        r > W - 10 ||
        t < top ||
        b > bottom ||
        avoid.some((a) => l < a.r && r > a.l && t < a.b && b > a.t);
      const cand: {
        box: number;
        face: number;
        cu: number;
        fl: number;
        x: number;
        y: number;
        side: 1 | -1;
        down: boolean;
      }[] = [];
      const tries = boxes.slice(0, Math.min(boxes.length, 7));
      for (let t = 0; t < 220 && cand.length < 24; t++) {
        const bi = prefer && t < 110 ? prefer.box : Math.floor(Math.random() * tries.length);
        const b = boxes[bi]!;
        if (b.top < 40) continue; // the low roofs in front are too small to read
        const face = prefer && t < 110 ? prefer.face : Math.floor(Math.random() * 4);
        const hw = face < 2 ? b.hd : b.hw;
        const cols = Math.floor((2 * hw) / b.bay);
        const cu = Math.floor(Math.random() * cols);
        const fl =
          prefer?.fl !== undefined && t < 70
            ? prefer.fl
            : Math.floor(2 + Math.random() * (b.top / b.floorH - 3));
        const w = windowWorld(b, face, cu, fl);
        const toCam: V3 = [cam[0] - w.p[0], cam[1] - w.p[1], cam[2] - w.p[2]];
        if (w.n[0] * toCam[0] + w.n[2] * toCam[2] < 0) continue;
        const s = project(w.p);
        if (!s) continue;
        const [x, y, k] = s;
        if (k * b.bay < 7) continue; // too small to read as a window
        if (hits(x - 14, y - 14, x + 14, y + 14)) continue;
        if (occluded(w.p, bi)) continue;
        // The chip goes wherever it fits: up-right, up-left, down-right, down-left.
        for (const [side, down] of [
          [1, false],
          [-1, false],
          [1, true],
          [-1, true],
        ] as const) {
          const l = side === 1 ? x + 28 : x - 290;
          const r = side === 1 ? x + 290 : x - 28;
          const tt = down ? y + 8 : y - 52;
          const bb = down ? y + 60 : y + 4;
          if (hits(l, tt, r, bb)) continue;
          cand.push({ box: bi, face, cu, fl, x, y, side, down });
          break;
        }
      }
      return cand.length ? cand[Math.floor(Math.random() * cand.length)]! : null;
    };

    const show = (
      pin: Pin,
      slot: Slot,
      k: string,
      t: string,
      tone: "gold" | "mint" | "red",
      side: 1 | -1,
      down = false,
    ) => {
      pin.slot = slot;
      pin.side = side;
      pin.el.dataset.tone = tone;
      pin.el.dataset.side = side === 1 ? "r" : "l";
      pin.el.dataset.v = down ? "d" : "u";
      pin.el.querySelector(".tw-k")!.textContent = k;
      pin.el.querySelector(".tw-t")!.textContent = t;
      pin.el.classList.add("is-on");
    };
    const hide = (pin: Pin) => pin.el.classList.remove("is-on");

    let scene = 0;
    let timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    const runScene = () => {
      if (opts.lite || opts.still) return;
      const st = STORY[scene % STORY.length]!;
      const c = pick();
      if (!c) {
        at(1500, runScene);
        return;
      }
      scene++;
      const s1: Slot = { box: c.box, face: c.face, cu: c.cu, fl: c.fl, rgb: GOLD, a: 0, target: 1 };
      slots.push(s1);
      const pin1 = pins[0]!;
      show(pin1, s1, `${st.clock} · ${st.beat}`, st.ask, "gold", c.side, c.down);
      at(2600, () => {
        s1.rgb = st.good ? MINT : RED;
        show(
          pin1,
          s1,
          st.good ? "Good call" : st.beat,
          st.call,
          st.good ? "mint" : "red",
          c.side,
          c.down,
        );
        pin1.el.classList.add("is-hit");
        at(500, () => pin1.el.classList.remove("is-hit"));
      });
      if (!st.later) {
        at(5600, () => {
          s1.target = 0;
          hide(pin1);
        });
        at(7400, runScene);
        return;
      }
      const later = st.later;
      at(4600, () => {
        s1.target = 0.45; // the mistake smoulders
        hide(pin1);
      });
      at(5200, () => {
        // It comes back on the same floor, somewhere else in the building, if we can see one; else anywhere.
        const c2 = pick({ box: c.box, face: c.face, fl: c.fl }) ?? pick();
        if (!c2) return;
        const s2: Slot = {
          box: c2.box,
          face: c2.face,
          cu: c2.cu,
          fl: c2.fl,
          rgb: RED,
          a: 0,
          target: 1,
        };
        slots.push(s2);
        const pin2 = pins[1]!;
        show(pin2, s2, later.gap, later.text, "red", c2.side, c2.down);
        if (later.floor) {
          alarm = { box: c2.box, fl: c2.fl, a: 0, target: 1 };
        } else {
          // the trouble spreads a window or two along the floor
          const b = boxes[c2.box]!;
          const cols = Math.floor((2 * (c2.face < 2 ? b.hd : b.hw)) / b.bay);
          [1, -1].forEach((d, i) => {
            const cu = c2.cu + d;
            if (cu < 0 || cu >= cols) return;
            at(700 + i * 500, () =>
              slots.push({
                box: c2.box,
                face: c2.face,
                cu,
                fl: c2.fl,
                rgb: RED,
                a: 0,
                target: 0.7,
              }),
            );
          });
        }
        at(4200, () => {
          for (const s of slots) s.target = 0;
          alarm.target = 0;
          hide(pin2);
        });
      });
      at(11200, runScene);
    };

    /* ---- frame loop: paused offscreen, with the tab hidden, and (reduced motion) after the first frame */
    let raf = 0;
    let visible = true;
    let ready = false;
    const t0 = performance.now();
    let last = t0;
    let win: number[] = [];
    let winT = 0;
    let frozen = false;
    let half = false;
    const skip = () => {
      raf = requestAnimationFrame(frame);
    };
    let unsub: () => void = () => {};

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      camera();
      gl.uniform1f(u.time, opts.still ? 40 : (now - t0) / 1000 + 40);
      // ease story intensities
      EV.fill(0);
      EVC.fill(0);
      for (let i = slots.length - 1; i >= 0; i--) {
        const s = slots[i]!;
        s.a += (s.target - s.a) * Math.min(1, dt * 5);
        if (s.target === 0 && s.a < 0.01) slots.splice(i, 1);
      }
      slots.slice(-MAXE).forEach((s, i) => {
        const pulse = s.rgb === GOLD ? 0.75 + 0.25 * Math.sin(now / 160) : 1;
        EV.set([s.box, s.face, s.cu, s.fl], i * 4);
        EVC.set([s.rgb[0], s.rgb[1], s.rgb[2], s.a * pulse], i * 4);
      });
      alarm.a += (alarm.target - alarm.a) * Math.min(1, dt * 3);
      ALARM.set([alarm.box, alarm.fl, alarm.a, 0]);
      gl.uniform4fv(u.ev, EV);
      gl.uniform4fv(u.evc, EVC);
      gl.uniform4fv(u.alarm, ALARM);
      gl.uniform1f(u.expo, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // pin the tags to their windows
      for (const p of pins) {
        if (!p.slot) continue;
        const s = p.slot;
        const w = windowWorld(boxes[s.box]!, s.face, s.cu, s.fl);
        const pr = project(w.p);
        if (!pr) continue;
        const [x, y, k] = pr;
        p.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        p.el.style.setProperty("--ww", `${Math.max(10, w.size[0] * k).toFixed(1)}px`);
        p.el.style.setProperty("--wh", `${Math.max(8, w.size[1] * k).toFixed(1)}px`);
      }
      if (!ready) {
        ready = true;
        opts.onReady();
        at(1400, runScene);
      }
      // Watch real frame times over ~1 s windows. Slow: step the resolution down, then draw every other frame, and
      // if even that can't keep up, freeze on the current frame (a still skyline beats a janky page).
      if (!opts.still && !opts.noGuard && ready && dt > 0) {
        win.push(dt);
        winT += dt;
        if (winT > 1 || win.length >= 60) {
          const avg = winT / win.length / (half ? 2 : 1);
          win = [];
          winT = 0;
          if (avg > 0.026) {
            if (quality > 0.6) {
              quality = Math.max(0.55, quality - 0.22);
              resize();
            } else if (!half) half = true;
            else frozen = true;
          }
        }
      }
      if (!opts.still && !frozen && visible && !document.hidden)
        raf = requestAnimationFrame(half ? skip : frame);
    };

    const wake = () => {
      if (!raf && visible && !document.hidden && !opts.still && !frozen) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    const onVis = () => (document.hidden ? undefined : wake());
    document.addEventListener("visibilitychange", onVis);
    if (!opts.still) unsub = subscribe(() => {});

    resize();
    frame(performance.now());

    return {
      setVisible(v) {
        visible = v;
        if (v) {
          if (!opts.still) unsub = subscribe(() => {});
          wake();
        } else {
          unsub();
          if (raf) cancelAnimationFrame(raf);
          raf = 0;
        }
      },
      dispose() {
        unsub();
        if (raf) cancelAnimationFrame(raf);
        timers.forEach((t) => window.clearTimeout(t));
        timers = [];
        ro.disconnect();
        document.removeEventListener("visibilitychange", onVis);
        tagEl.remove();
        tag2.remove();
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  }
}
