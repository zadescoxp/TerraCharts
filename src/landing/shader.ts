export const MAX_BLOBS = 6;
export const MAX_BODIES = 4;
export const MAX_COOL = 4;

export const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }`;

/** Adds up every heat source at a point, then colours it like a thermal camera. */
export const FRAG = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uDpr, uTime, uMarkOn;
uniform sampler2D uTrail, uMark;
uniform vec4 uBlob[${MAX_BLOBS}];        // x, y, radius, heat
uniform vec4 uBody[${MAX_BODIES}];       // centre, half size
uniform vec3 uBodyTurn[${MAX_BODIES}];   // cos, sin, glow
uniform vec4 uCool[${MAX_COOL}];         // centre, half size
uniform vec4 uMarkBox;                   // left, top, width, height
out vec4 color;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float box(vec2 p, vec2 half_, float r) { vec2 q = abs(p) - half_ + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }

float heat(vec2 p) {
  float n = noise(p * .006 + uTime * .09), m = noise(p * .011 - uTime * .07 + 9.);
  vec2 w = p + (vec2(n, m) - .5) * 90.;
  float h = 0.;
  for (int i = 0; i < ${MAX_BLOBS}; i++) {
    vec4 b = uBlob[i];
    if (b.w <= 0.) continue;
    vec2 d = (w - b.xy) / b.z;
    h += b.w * exp(-dot(d, d));
  }
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    vec3 t = uBodyTurn[i];
    if (t.z <= 0.) continue;
    vec2 d = p - uBody[i].xy;
    d = vec2(d.x * t.x + d.y * t.y, -d.x * t.y + d.y * t.x);
    float s = max(box(d, uBody[i].zw, 14.), 0.);
    // Uneven, so the edge looks warm rather than outlined.
    float leak = smoothstep(.2, .85, noise(p * .0042 + float(i) * 7. + uTime * .06));
    h += t.z * (.3 + .85 * leak) * exp(-s / (16. + 62. * leak));
  }
  if (uMarkOn > 0.) {
    vec2 q = (w * .35 + p * .65 - uMarkBox.xy) / uMarkBox.zw;
    if (q.x > 0. && q.y > 0. && q.x < 1. && q.y < 1.) h += uMarkOn * texture(uMark, q).r * (1.5 + .9 * n);
  }
  // Sources add up gently, so red is kept for the hottest spots.
  h = 1. - exp(-1.45 * h);
  h += texture(uTrail, p / uSize).r * (1.2 - .5 * h);
  for (int i = 0; i < ${MAX_COOL}; i++) {
    if (uCool[i].z <= 0.) continue;
    float s = box(p - uCool[i].xy, uCool[i].zw, 20.);
    h = mix(min(h, .13), h, smoothstep(0., 90., s));
  }
  return h;
}

vec3 ramp(float t) {
  t = clamp(t, 0., 1.);
  vec3 c = mix(vec3(.020, .027, .047), vec3(.030, .055, .34), smoothstep(.02, .16, t));
  c = mix(c, vec3(.07, .27, 1.), smoothstep(.14, .32, t));
  c = mix(c, vec3(.05, .74, .96), smoothstep(.32, .46, t));
  c = mix(c, vec3(.14, .84, .46), smoothstep(.46, .57, t));
  c = mix(c, vec3(.98, .93, .13), smoothstep(.57, .69, t));
  c = mix(c, vec3(1., .46, .05), smoothstep(.69, .82, t));
  return mix(c, vec3(.96, .07, .05), smoothstep(.82, .97, t));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  const float CELL = 9.;
  vec2 cell = floor(p / CELL), q = (fract(p / CELL) - .5) * CELL;
  float h = heat(p), hc = heat((cell + .5) * CELL);

  // Cool areas break up into small sensor cells; hot ones melt together.
  float r = mix(.5, 3.9, smoothstep(.05, .42, hc));
  float s = box(q, vec2(r), min(r, 1.4));
  float ring = 1. - smoothstep(0., .9, abs(s + .7) - .35);
  float dotty = 1. - smoothstep(-.4, .5, s);
  vec3 cells = ramp(hc) * .42 + ramp(hc + .12) * mix(dotty, ring, smoothstep(.1, .25, hc)) * smoothstep(.015, .09, hc);
  vec3 c = mix(mix(ramp(0.), cells, smoothstep(0., .06, hc)), ramp(h), smoothstep(.3, .62, h));
  c += (ramp(hc + .1) - ramp(hc)) * ring * .35 * smoothstep(.3, .5, h);

  c += (hash(p + fract(uTime)) - .5) * .055 * smoothstep(0., .3, h) + (hash(p * 1.7) - .5) * .012;
  color = vec4(c, 1.);
}`;
