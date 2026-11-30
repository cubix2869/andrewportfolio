import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Shared "studio" look for the hero pieces: one soft room reflection map (made once per
 * renderer) and a fresnel rim light that wraps the silhouettes in the site's cool accent,
 * so objects read as solid and rounded instead of flat against the dark rooms.
 */
const envs = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
export function studioEnv(gl: THREE.WebGLRenderer) {
  let tex = envs.get(gl);
  if (!tex) {
    const pm = new THREE.PMREMGenerator(gl);
    tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    envs.set(gl, tex);
  }
  return tex;
}

/** Adds a soft fresnel rim to a lit material (standard or physical). Shares one shader program. */
export function addRim<T extends THREE.MeshStandardMaterial>(m: T, color = '#9fe9ff', strength = 0.35, power = 3): T {
  const rimColor = new THREE.Color(color);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: rimColor };
    shader.uniforms.rimStrength = { value: strength };
    shader.uniforms.rimPower = { value: power };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nuniform float rimStrength;\nuniform float rimPower;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          outgoingLight += rimColor * pow(1.0 - facing, rimPower) * rimStrength;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'rim';
  return m;
}

/**
 * Optical-glass finish: crisp diagonal glare streaks that sweep across the surface as it turns, a top-to-bottom depth gradient, and a fresnel sheen at grazing angles.
 * Gives a polished glass read without washing the whole colour out with uniform reflection.
 */
export function addGlassSheen<T extends THREE.MeshStandardMaterial>(m: T, panel = 0.9, sheen = 0.25): T {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPanel = { value: panel };
    shader.uniforms.uSheen = { value: sheen };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uPanel;\nuniform float uSheen;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 gv = normalize(vViewPosition);
          vec3 gn = normalize(normal);
          vec3 gr = reflect(-gv, gn);
          // depth: deeper colour looking down into the glass, lighter where it faces the sky
          outgoingLight *= 0.82 + 0.4 * clamp(gr.y * 0.5 + 0.5, 0.0, 1.0);
          // diagonal glare streaks: a long studio light reflected in the glass. They sit in view space
          // and shift with the surface's tilt, so they sweep across the tiles as the cube turns.
          float t = dot(-vViewPosition.xy, normalize(vec2(0.62, 0.78))) * 0.42 + dot(gn.xy, vec2(0.9, -0.55)) * 0.55;
          float f = fract(t);
          float streak = smoothstep(0.035, 0.0, abs(f - 0.5)) + 0.35 * smoothstep(0.16, 0.0, abs(f - 0.36));
          outgoingLight += vec3(streak) * uPanel * (0.4 + 0.6 * clamp(gn.z, 0.0, 1.0));
          float facing = clamp(dot(gn, gv), 0.0, 1.0);
          outgoingLight += vec3(pow(1.0 - facing, 2.4)) * uSheen;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'glass-sheen';
  return m;
}

/** Volumetric light-shaft shader for open cones (brightest at the silhouette, fading as it falls). */
export const SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
export const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    // a cone of lit air looks brightest where you look through the most of it: its silhouette edges
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float edge = pow(1.0 - facing, 1.6);
    float body = 0.18 + edge * 0.9;
    // fades as it falls from the portal, with a little lift where it meets the plinth
    float fall = pow(vUv.y, 1.35) + smoothstep(0.08, 0.0, vUv.y) * 0.25;
    // slow god-rays sweeping around the cone
    float a = vUv.x * 6.2831853;
    float rays = 0.55 + 0.25 * sin(a * 9.0 + uTime * 0.35) + 0.2 * sin(a * 23.0 - uTime * 0.6);
    vec3 col = mix(uEdge, uCore, clamp(fall * 0.9 + (1.0 - edge) * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col, body * fall * rays * uStrength);
  }
`;

/**
 * A thin, flat glass tile with a crisp chamfer: `size` wide, lying in the XY plane facing +Z,
 * its back face at z = 0 so it sits flush on a cubie face.
 */
let tileGeo: THREE.BufferGeometry | null = null;
export function glassTileGeometry(size = 0.84) {
  if (tileGeo) return tileGeo;
  const bevel = 0.007;
  const h = size / 2 - bevel;
  const r = 0.035; // small, sharp corner radius: engineered, not bubbly
  const s = new THREE.Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: bevel,
    bevelSegments: 1, // one flat chamfer catches a sharp line of light
    curveSegments: 4,
  });
  g.translate(0, 0, 0.005);
  g.computeVertexNormals();
  tileGeo = g;
  return g;
}

/** A flat rounded-square sticker (the original cube's sticker shape). Cached per size/radius. */
const flatTiles = new Map<string, THREE.BufferGeometry>();
export function flatStickerGeometry(size = 0.84, r = 0.12) {
  const key = `${size}:${r}`;
  const hit = flatTiles.get(key);
  if (hit) return hit;
  const h = size / 2;
  const s = new THREE.Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new THREE.ShapeGeometry(s, 4);
  flatTiles.set(key, g);
  return g;
}

/**
 * A softer cube tile: rounded corners and a rounded bevel along the edge, so highlights roll
 * around it instead of catching one hard line. Cached per size/radius.
 */
const softTiles = new Map<string, THREE.BufferGeometry>();
export function softTileGeometry(size = 0.84, r = 0.1) {
  const key = `${size}:${r}`;
  const hit = softTiles.get(key);
  if (hit) return hit;
  const bevel = 0.016;
  const h = size / 2 - bevel;
  const rr = Math.max(0.001, r - bevel);
  const s = new THREE.Shape();
  s.moveTo(-h + rr, -h);
  s.lineTo(h - rr, -h);
  s.quadraticCurveTo(h, -h, h, -h + rr);
  s.lineTo(h, h - rr);
  s.quadraticCurveTo(h, h, h - rr, h);
  s.lineTo(-h + rr, h);
  s.quadraticCurveTo(-h, h, -h, h - rr);
  s.lineTo(-h, -h + rr);
  s.quadraticCurveTo(-h, -h, -h + rr, -h);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 6,
  });
  g.translate(0, 0, 0.008);
  g.computeVertexNormals();
  softTiles.set(key, g);
  return g;
}

/**
 * Gives a cube tile a slight dome: the colour is a touch fuller at the centre and falls off toward
 * the bevel, like a moulded tile catching the room light, so a face never reads as flat print.
 */
export function addTileDome<T extends THREE.MeshStandardMaterial>(m: T, half = 0.42, depth = 0.22): T {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDomeHalf = { value: half };
    shader.uniforms.uDomeDepth = { value: depth };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 vTileXY;\nvoid main() {\n  vTileXY = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec2 vTileXY;\nuniform float uDomeHalf;\nuniform float uDomeDepth;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec2 q = abs(vTileXY) / uDomeHalf;
          float d = max(q.x, q.y);
          float soft = length(q) * 0.7071;
          float dome = 1.0 - uDomeDepth * (0.55 * soft * soft + 0.45 * smoothstep(0.7, 1.0, d));
          outgoingLight *= dome;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'tile-dome';
  return m;
}

/**
 * Smoked optical glass: dark, rich colour under a mirror-polished clear coat, a faint thin-film
 * iridescence, slight anisotropy so highlights streak as the cube turns, and no glow of its own.
 */
export function glassSticker(color: string, env: THREE.Texture | null) {
  return new THREE.MeshPhysicalMaterial({
    // a shade deeper than the swatch: the room's key lights would otherwise lift it toward pastel
    color: new THREE.Color(color).multiplyScalar(0.72),
    roughness: 0.08,
    metalness: 0.1,
    ior: 1.6,
    specularIntensity: 1,
    specularColor: new THREE.Color('#ffffff'),
    clearcoat: 1,
    clearcoatRoughness: 0.015,
    iridescence: 0.18,
    iridescenceIOR: 1.35,
    iridescenceThicknessRange: [220, 480],
    anisotropy: 0.25,
    envMap: env,
    envMapIntensity: 0.7,
    // the room is dark: a whisper of self-light keeps the hue readable without looking lit up
    emissive: new THREE.Color(color).multiplyScalar(0.06),
  });
}

/** Black titanium chassis: near-black, finely brushed metal that only shows itself in highlights. */
export function anodizedGunmetal(color: string, env: THREE.Texture | null) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.55,
    roughness: 0.3,
    anisotropy: 0.6,
    clearcoat: 0.3,
    clearcoatRoughness: 0.12,
    envMap: env,
    envMapIntensity: 0.18,
  });
}
