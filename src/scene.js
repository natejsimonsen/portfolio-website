// The picture behind every page: stones in raked sand, running back into
// mist. It was modelled and lit in Blender (tools/garden.py). The page gets two
// finished pictures per theme, the sand and the stones, and projects them onto
// simple real shapes, so the view has true depth when the camera moves.
//
// Behind the text the picture goes soft and misty (the "veil"), so the words
// always come first. The home page starts clear, and the veil scrolls in with
// the text; the camera glides forward and the stones slide into the margin.
//
// Plain WebGL 2, no library. Without it the page keeps its plain background.
import plan from './garden.json';

// Per theme: page colour (the mist fades to it), disc colour, how far you can see (metres), halo
// strength, how much is hidden behind text.
const LOOK = {
  day: { page: [246, 243, 236], disc: [201, 78, 52], sight: 26, glow: 0.07, veil: 0.78 },
  night: { page: [13, 15, 20], disc: [232, 226, 210], sight: 30, glow: 0.12, veil: 0.8 },
};
// Where the sun or moon hangs, and its radius, in degrees.
const DISC = { wide: { side: 13.9, up: 3.05, size: 2.9 }, tall: { side: 3.5, up: 2.35, size: 2.2 } };
const MARGIN = 0.9; // show a little less than the picture holds, so the camera has room to move
const RAD = Math.PI / 180;

const SHARED = `
precision highp float;
uniform vec3 page0, page1;   // this theme and the one we are fading from
uniform float fade, time, sight, bottom;
uniform vec3 eye;
uniform vec2 screen;
uniform vec4 column;         // text column: left, right, top, and top softness (pixels, from the top left)
uniform vec2 melt;           // how gradually the veil clears on the left and right
uniform float thick;         // how much the veil hides
uniform float calm;          // how much is hidden everywhere, on pages made for reading
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// Mist: thicker with distance and close to the ground, slowly drifting.
float mist(vec3 p) {
  float far = length(p.xz - eye.xz);
  float drift = soft(p.xz * .09 + vec2(time * .05, 0.)) * .65 + soft(p.xz * .23 - vec2(time * .04, time * .02)) * .35;
  float low = exp(-max(p.y, 0.) * .55);
  float amount = pow(far / sight, 2.3) * (.45 + .75 * low) * (.55 + .9 * drift);
  return 1. - exp(-amount);
}
vec3 page() { return mix(page0, page1, fade); }
// The picture melts into the page at the bottom edge. Tiny noise hides colour steps.
float ground() { return smoothstep(0., bottom, gl_FragCoord.y / screen.y); }
float veil() {
  vec2 p = vec2(gl_FragCoord.x, screen.y - gl_FragCoord.y);
  float s = column.w;
  return smoothstep(column.x - melt.x, column.x, p.x) * (1. - smoothstep(column.y, column.y + melt.y, p.x)) * smoothstep(column.z - s, column.z + s, p.y);
}
float hidden(float v) { return mix(calm, thick, v); }
vec3 speck() { return vec3((hash(gl_FragCoord.xy) - .5) / 255.); }
`;

const SHAPE_V = `
attribute vec3 point;
uniform mat4 view;
uniform float size;
varying vec3 at;
void main() { at = point * size; gl_Position = view * vec4(at, 1.); }`;

const SHAPE_F = `${SHARED}
uniform sampler2D now, before;
uniform mat4 lens;           // the Blender camera
varying vec3 at;
void main() {
  vec4 p = lens * vec4(at, 1.);
  vec2 uv = p.xy / p.w * .5 + .5;
  uv.y = 1. - uv.y;
  float v = veil();
  float blur = mix(calm, 1., v) * 4.;        // reads a smaller, softer copy of the picture
  vec4 c = mix(texture2D(now, uv, blur), texture2D(before, uv, blur), fade);
  c.rgb = mix(c.rgb, page() * c.a, mist(at));
  c.rgb = mix(page() * c.a, c.rgb, ground() * (1. - hidden(v)));
  gl_FragColor = vec4(c.rgb + speck() * c.a, c.a);
}`;

const SKY_V = `
attribute vec3 point;
void main() { gl_Position = vec4(point.xy, 0., 1.); }`;

const SKY_F = `${SHARED}
uniform vec3 disc0, disc1;
uniform vec3 disc;           // its middle and radius, in pixels
uniform float skyline, glow;
void main() {
  float v = veil();
  float off = distance(gl_FragCoord.xy, disc.xy) - disc.z;
  float haze = mix(calm, 1., v) * disc.z * .3;
  float round = smoothstep(.5 + haze, -.5 - haze, off);
  float up = smoothstep(-.9, 1.1, (gl_FragCoord.y - skyline) / disc.z);   // sinks into the mist
  float halo = exp(-max(off, 0.) / disc.z * 2.2) * glow * up;
  vec3 c = mix(page(), mix(disc0, disc1, fade), max(round * up, halo) * (1. - hidden(v)));
  gl_FragColor = vec4(c + speck(), 1.);
}`;

// ---------- small matrix kit (column-major, like WebGL wants) ----------
const times = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
// A lens given by its half-width and half-height at one metre, slid sideways to choose the crop.
const lensOf = (w, h, slideX, slideY) => {
  const near = 0.3;
  const far = 400;
  return new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, slideX / w, slideY / h, -(far + near) / (far - near), -1, 0, 0, (-2 * far * near) / (far - near), 0]);
};
const looking = ([x, y, z], tilt, pan) => {
  const [ct, st, cp, sp] = [Math.cos(tilt), Math.sin(tilt), Math.cos(pan), Math.sin(pan)];
  const right = [cp, 0, -sp];
  const up = [sp * st, ct, cp * st];
  const back = [sp * ct, -st, cp * ct];
  const along = (v) => -(v[0] * x + v[1] * y + v[2] * z);
  return new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, along(right), along(up), along(back), 1]);
};

async function scene() {
  const canvas = document.createElement('canvas');
  canvas.className = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' });
  if (!gl) return;

  const root = document.documentElement;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const themeNow = () => ((root.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'dark' ? 'night' : 'day');
  const frameNow = () => (innerWidth / innerHeight > 1 ? 'wide' : 'tall');

  // ---------- programs, shapes, pictures ----------
  const program = (vertex, fragment) => {
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'point');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const places = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(p, i);
      places[name] = gl.getUniformLocation(p, name);
    }
    return { p, places };
  };
  const shape = program(SHAPE_V, SHAPE_F);
  const sky = program(SKY_V, SKY_F);
  const buffer = (kind, data) => {
    const b = gl.createBuffer();
    gl.bindBuffer(kind, b);
    gl.bufferData(kind, data, gl.STATIC_DRAW);
    return b;
  };
  const corners = buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]));
  const W = 200;
  const floor = buffer(gl.ARRAY_BUFFER, new Float32Array([-W, 0, 12, W, 0, 12, -W, 0, -W, W, 0, -W]));

  const picture = async (name) => {
    const reply = await fetch(`/scene/${name}.webp`);
    if (!reply.ok) throw new Error(`${name}: ${reply.status}`);
    const image = await createImageBitmap(await reply.blob(), { premultiplyAlpha: 'premultiply' });
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    image.close();
    return t;
  };
  const held = new Map(); // each pair of pictures is fetched once, when first needed
  const pictures = (frame, theme) => {
    const key = `${frame}-${theme}`;
    if (!held.has(key)) held.set(key, Promise.all([picture(`${key}-sand`), picture(`${key}-stones`)]));
    return held.get(key);
  };

  let theme = themeNow();
  let frame = frameNow();
  const [bytes, first] = await Promise.all([fetch('/scene/garden.bin').then((r) => r.arrayBuffer()), pictures(frame, theme)]);
  const rock = buffer(gl.ARRAY_BUFFER, new Int16Array(bytes, 0, plan.points * 3));
  const rockOrder = buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bytes, plan.points * 6, plan.corners));

  let now = { theme, set: first };
  let before = now;
  let fade = 0; // 1 = still the old theme, 0 = fully the new one

  // ---------- where the text is ----------
  const hero = document.querySelector('.hero');
  const words = document.querySelector('main');
  let text = { left: 0, right: 0, top: 0, narrow: true };
  const measure = () => {
    const box = words.getBoundingClientRect();
    text = { left: box.left, right: box.right, top: hero ? hero.getBoundingClientRect().bottom + scrollY : -1e4 };
    text.narrow = canvas.clientWidth - text.right < 200; // no margin for the stone: the veil covers the whole width
  };

  // ---------- camera ----------
  // read: 0 on the opening view, 1 once reading. deep: how far down the page.
  const ease = { x: 0, y: 0, read: hero ? 0 : 1, deep: 0 };
  const aim = { ...ease };
  const STONE = { left: 1.95, middle: 2.75, far: -1.6 }; // the main stone, in metres
  const cameras = () => {
    const v = plan.views[frame];
    const [tilt, pan] = [v.tilt * RAD, v.pan * RAD];
    const h = Math.tan((v.fovY * RAD) / 2);
    const w = h * v.aspect;
    const extra = 2 * h * v.left; // spare picture on the left
    const lens = times(lensOf(w + extra / 2, h, -extra / 2, 0), looking(v.at, tilt, pan));
    const shape = canvas.width / canvas.height;
    const half = MARGIN * Math.min(h, w / shape);
    const wide = half * shape;
    // Spare width is cropped from the left, so the stones stay in view. Spare
    // height is cropped more from the bottom, so the words keep their sky.
    const spareX = w * MARGIN - wide;
    const spareY = h * MARGIN - half;
    const sway = hero ? 1 - ease.read * 0.5 : 0; // calmer while reading, still on writing pages
    const eye = [v.at[0] + ease.x * 0.32 * sway, v.at[1] + ease.y * 0.12 * sway + ease.read * 0.2, v.at[2] - ease.read * 0.6 - ease.deep * 0.9];
    let slide = frame === 'wide' ? spareX * 0.8 : 0;
    if (frame === 'wide' && !text.narrow) {
      // Slide until the stone stands just right of the text, if there is room.
      const away = eye[2] - STONE.far;
      const at = (x) => (((x - eye[0]) / away - slide) / wide / 2 + 0.5) * canvas.clientWidth;
      const goal = Math.min(text.right + 40, canvas.clientWidth - (at(STONE.middle) - at(STONE.left)) * 1.5);
      const move = Math.max(0, goal - at(STONE.left)) / canvas.clientWidth * 2 * wide;
      slide -= Math.min(move * ease.read, Math.max(0, slide - wide + (w + extra) * 0.98));
    }
    const view = times(lensOf(wide, half, slide, spareY * 0.35), looking(eye, tilt, pan + ease.x * 0.012 * sway));
    return { lens, view, eye };
  };

  // ---------- drawing ----------
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const unit = (c) => c.map((v) => v / 255);

  const draw = (time) => {
    const { lens, view, eye } = cameras();
    const [a, b] = [LOOK[now.theme], LOOK[before.theme]];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const common = ({ p, places }) => {
      gl.useProgram(p);
      gl.uniform3fv(places.page0, unit(a.page));
      gl.uniform3fv(places.page1, unit(b.page));
      gl.uniform1f(places.fade, fade);
      gl.uniform3fv(places.eye, eye);
      if (places.time) gl.uniform1f(places.time, time);
      if (places.sight) gl.uniform1f(places.sight, (a.sight + (b.sight - a.sight) * fade) * (frame === 'tall' ? 1.3 : 1)) /* the tall camera stands further back */;
      if (places.screen) gl.uniform2f(places.screen, canvas.width, canvas.height);
      if (places.bottom) gl.uniform1f(places.bottom, 0.15 * (1 - ease.read) + 0.001);
      const dense = canvas.width / canvas.clientWidth;
      const { narrow } = text;
      gl.uniform4f(places.column, narrow ? -1e4 : text.left * dense, narrow ? 1e5 : text.right * dense, (text.top - scrollY) * dense, 72 * dense);
      gl.uniform2f(places.melt, Math.max(1, text.left * 0.9) * dense, (hero ? 44 : 220) * dense);
      gl.uniform1f(places.thick, hero ? a.veil + (b.veil - a.veil) * fade + (narrow ? 0.08 : 0) : 0.97);
      gl.uniform1f(places.calm, hero ? 0 : 0.9); // writing pages: a faint trace in the margins, next to nothing behind the text
    };
    const points = (b, kind, normal) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, kind, normal, 0, 0);
    };

    common(sky);
    gl.disable(gl.DEPTH_TEST); // sky, then sand, then stones
    gl.uniform3fv(sky.places.disc0, unit(a.disc));
    gl.uniform3fv(sky.places.disc1, unit(b.disc));
    // Placed by direction, but drawn as a true circle: a wide lens would stretch it.
    const { side, up, size } = DISC[frame];
    const spot = (degreesUp) => {
      const v = [Math.tan((side + (frame === 'wide' ? ease.read * 1.6 : 0)) * RAD), Math.tan(degreesUp * RAD), -1];
      const on = (r) => view[r] * v[0] + view[r + 4] * v[1] + view[r + 8] * v[2];
      return [(on(0) / on(3) / 2 + 0.5) * canvas.width, (on(1) / on(3) / 2 + 0.5) * canvas.height];
    };
    const middle = spot(up - ease.deep * 1.6); // it sets slowly as you read down the page
    const skyline = spot(0)[1];
    gl.uniform3f(sky.places.disc, middle[0], middle[1], (spot(1)[1] - skyline) * size);
    gl.uniform1f(sky.places.skyline, skyline);
    gl.uniform1f(sky.places.glow, a.glow + (b.glow - a.glow) * fade);
    points(corners, gl.FLOAT, false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    common(shape);
    gl.uniform1i(shape.places.now, 0);
    gl.uniform1i(shape.places.before, 1);
    gl.uniformMatrix4fv(shape.places.lens, false, lens);
    const paint = (i) => {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, before.set[i]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, now.set[i]);
    };
    paint(0);
    gl.uniform1f(shape.places.size, 1);
    gl.uniformMatrix4fv(shape.places.view, false, view);
    points(floor, gl.FLOAT, false);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    paint(1);
    // The stones are stored as whole numbers from -1 to 1; `size` turns them back into metres.
    gl.uniform1f(shape.places.size, plan.size);
    points(rock, gl.SHORT, true);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rockOrder);
    gl.drawElements(gl.TRIANGLES, plan.corners, gl.UNSIGNED_SHORT, 0);
  };

  // ---------- keeping it moving ----------
  let running = false;
  let last = 0;
  let time = 20;
  let count = 0;
  const tick = (ms) => {
    // When only the mist is moving, a third of the frames is plenty.
    const busy = fade > 0 || Object.keys(ease).some((key) => Math.abs(aim[key] - ease[key]) > 0.0005);
    if (!busy && !still && ++count % 3) return void requestAnimationFrame(tick);
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    time += still ? 0 : dt;
    const k = 1 - Math.exp(-dt * 3.2);
    for (const key in ease) ease[key] += (aim[key] - ease[key]) * (key === 'read' || key === 'deep' ? 1 - Math.exp(-dt * 7) : k);
    fade = Math.max(0, fade - dt / (still ? 0.01 : 0.4));
    draw(time);
    if (!still || fade > 0) requestAnimationFrame(tick);
    else running = false;
  };
  const wake = () => {
    if (running) return;
    running = true;
    requestAnimationFrame((ms) => {
      last = ms - 16;
      tick(ms);
    });
  };

  const change = async () => {
    const [t, f] = [themeNow(), frameNow()];
    theme = t;
    const set = await pictures(f, t);
    if (theme !== t || frameNow() !== f) return; // changed again while loading
    if (f !== frame) {
      frame = f;
      now = before = { theme: t, set };
      fade = 0;
    } else if (t !== now.theme) {
      before = now;
      now = { theme: t, set };
      fade = 1;
    }
    wake();
  };

  let sized = [0, 0];
  const fit = () => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    measure();
    if (w === sized[0] && h === sized[1]) return;
    sized = [w, h];
    const dense = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(w * dense);
    canvas.height = Math.round(h * dense);
    if (frameNow() !== frame) change().catch(() => {});
    wake();
  };

  document.body.prepend(canvas);
  canvas.addEventListener('webglcontextlost', () => canvas.remove());
  fit();
  addEventListener('resize', fit);
  dark.addEventListener('change', () => change().catch(() => {}));
  new MutationObserver(() => change().catch(() => {})).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (!still) {
    if (matchMedia('(hover: hover)').matches) {
      addEventListener('pointermove', (e) => {
        aim.x = (e.clientX / innerWidth) * 2 - 1;
        aim.y = 1 - (e.clientY / innerHeight) * 2;
      }, { passive: true });
    }
  }
  // With reduced motion the camera stays put, but the veil still follows the text.
  const scrolled = () => {
    if (!still) {
      const screenful = Math.min(1, scrollY / innerHeight / 0.5);
      aim.read = hero ? screenful * screenful * (3 - 2 * screenful) : 1;
      aim.deep = Math.min(1, Math.max(0, scrollY / Math.max(1, root.scrollHeight - innerHeight)));
    }
    wake();
  };
  addEventListener('scroll', scrolled, { passive: true });
  scrolled();
  Object.assign(ease, aim);
  requestAnimationFrame(() => canvas.classList.add('ready'));
}

scene().catch((err) => console.error('scene:', err));
