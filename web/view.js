// Beshy 3D viewport: a thin three.js wrapper (load GLB, shading modes, camera presets, picking, highlights).
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

// three.js is Y-up (glTF); Blender is Z-up.
export const toBlender = (v) => [v[0], -v[2], v[1]];

const DIRS = {
  persp: [0.6, 0.35, 1], front: [0, 0, 1], back: [0, 0, -1],
  right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.0001],
};

export class View {
  constructor(canvas, shared) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.helpers = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 6, 5);
    this.scene.add(key, new THREE.HemisphereLight(0xffffff, 0x30323a, 0.35));

    this.camera = shared ? shared.camera : new THREE.PerspectiveCamera(35, 1.5, 0.01, 1000);
    this.controls = null;
    if (!shared) {
      this.camera.position.set(2, 1.5, 4);
      this.controls = new OrbitControls(this.camera, canvas);
      this.controls.enableDamping = false;
      this.controls.zoomSpeed = 1.2;
      this.controls.addEventListener('change', () => { this.onCamera && this.onCamera(); this.request(); });
    }
    this.matClay = new THREE.MeshStandardMaterial({ color: 0xb9b3aa, roughness: 0.78, metalness: 0 });
    this.matSolid = new THREE.MeshBasicMaterial({ color: 0x25272c, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.matWire = new THREE.MeshBasicMaterial({ color: 0xf2b15c, wireframe: true });
    this.matTopo = new THREE.MeshStandardMaterial({ color: 0xb9b3aa, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.matTopoWire = new THREE.MeshBasicMaterial({ color: 0x17181b, wireframe: true, transparent: true, opacity: 0.6 });
    this.matMatcap = new THREE.MeshMatcapMaterial({ matcap: makeMatcap(), color: 0xffffff });
    this.matNormal = new THREE.MeshNormalMaterial();
    this.spinning = false;
    this.mixer = null; this.clips = []; this.playing = -1; this.clock = new THREE.Clock();
    this.checkerTex = makeChecker();
    this.matNoUV = new THREE.MeshBasicMaterial({ color: 0xff3d8b });
    this.hlMat = new THREE.MeshBasicMaterial({ color: 0xff9a1f, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
    this.hlMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.hlMat);
    this.hlMesh.frustumCulled = false;
    this.helpers.add(this.hlMesh);
    this.grid = null;
    this.showGrid = true;
    this.showHighlights = true;
    this.root = null;
    this.mode = 'lit';
    this.center = new THREE.Vector3(0, 1, 0);
    this.radius = 1;
    this.ray = new THREE.Raycaster();
    this.loader = new GLTFLoader();
    this._queued = false;
    this._token = 0;
  }

  request() {
    if (this._queued) return;
    this._queued = true;
    requestAnimationFrame(() => { this._queued = false; this.render(); });
  }

  resize(w, h) {
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    const r = this.renderer, s = this.scene, c = this.camera;
    r.autoClear = true;
    if (this.mode === 'wire') {
      s.overrideMaterial = this.matSolid; r.render(s, c);
      r.autoClear = false;
      s.overrideMaterial = this.matWire; r.render(s, c);
    } else if (this.mode === 'topo') {
      s.overrideMaterial = this.matTopo; r.render(s, c);
      r.autoClear = false;
      s.overrideMaterial = this.matTopoWire; r.render(s, c);
    } else if (this.mode === 'clay') {
      s.overrideMaterial = this.matClay; r.render(s, c);
    } else if (this.mode === 'matcap') {
      s.overrideMaterial = this.matMatcap; r.render(s, c);
    } else if (this.mode === 'normals') {
      s.overrideMaterial = this.matNormal; r.render(s, c);
    } else {
      r.render(s, c);
    }
    s.overrideMaterial = null;
    r.autoClear = false;
    if (this.grid) this.grid.visible = this.showGrid;
    this.hlMesh.visible = this.showHighlights;
    r.render(this.helpers, c);
    r.autoClear = true;
  }

  clear() {
    this._token++;
    if (this.root) { this.scene.remove(this.root); disposeTree(this.root); this.root = null; }
    this.request();
  }

  async load(url, onProgress) {
    const token = ++this._token;
    const gltf = await this.loader.loadAsync(url, onProgress);
    if (token !== this._token) return false;
    if (this.root) { this.scene.remove(this.root); disposeTree(this.root); }
    this.root = gltf.scene;
    this.clips = gltf.animations || [];
    this.mixer = this.clips.length ? new THREE.AnimationMixer(this.root) : null;
    this.playing = -1;
    if (this.boneHelper) { this.helpers.remove(this.boneHelper); this.boneHelper.dispose && this.boneHelper.dispose(); this.boneHelper = null; }
    this.scene.add(this.root);
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.lit = o.material;
      const mk = (m) => new THREE.MeshBasicMaterial({ map: m.map || null, color: m.color ? m.color.clone() : 0xffffff,
        transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors });
      o.userData.unlit = Array.isArray(o.material) ? o.material.map(mk) : mk(o.material);
      o.userData.checker = o.geometry.attributes.uv
        ? new THREE.MeshStandardMaterial({ map: this.checkerTex, roughness: 0.85, metalness: 0 }) : this.matNoUV;
    });
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
    box.getCenter(this.center);
    this.radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-4);
    if (this.grid) { this.helpers.remove(this.grid); this.grid.geometry.dispose(); }
    const cell = Math.pow(10, Math.floor(Math.log10(this.radius * 0.5)));
    this.grid = new THREE.GridHelper(cell * 40, 40, 0x5a5d66, 0x3a3c43);
    this.grid.position.set(this.center.x, box.min.y, this.center.z);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.55;
    this.helpers.add(this.grid);
    this.setMode(this.mode);
    return true;
  }

  setMode(mode) {
    this.mode = mode;
    if (this.root) this.root.traverse((o) => {
      if (o.isMesh && o.userData.lit) o.material = mode === 'unlit' ? o.userData.unlit : mode === 'checker' ? o.userData.checker : o.userData.lit;
    });
    this.request();
  }

  frame(name = 'persp') {
    const d = new THREE.Vector3(...(DIRS[name] || DIRS.persp)).normalize();
    let half = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    if (this.camera.aspect < 1) half = Math.atan(Math.tan(half) * this.camera.aspect);
    const dist = (this.radius / Math.sin(half)) * 1.08;
    this.camera.position.copy(this.center).addScaledVector(d, dist);
    this.camera.near = Math.max(dist / 2000, 0.0005);
    this.camera.far = dist * 40 + this.radius * 40;
    this.camera.updateProjectionMatrix();
    if (this.controls) { this.controls.target.copy(this.center); this.controls.update(); }
    this.camera.lookAt(this.center);
    this.onCamera && this.onCamera();
    this.request();
  }

  // Turntable: orbit the camera around the model until switched off.
  setSpin(on) {
    this.spinning = !!on && !!this.controls;
    if (!this.controls) return;
    this.controls.autoRotate = this.spinning;
    this.controls.autoRotateSpeed = 4;
    const tick = () => {
      if (!this.spinning) return;
      this.controls.update();
      requestAnimationFrame(tick);
    };
    if (this.spinning) requestAnimationFrame(tick);
  }

  rigInfo() {
    let bones = 0, skinned = 0;
    if (this.root) this.root.traverse((o) => { if (o.isBone) bones++; if (o.isSkinnedMesh) skinned++; });
    return { bones, skinned };
  }

  setBones(on) {
    this.showBones = !!on;
    if (on && !this.boneHelper && this.root && this.rigInfo().bones) {
      this.boneHelper = new THREE.SkeletonHelper(this.root);
      this.boneHelper.material.depthTest = false;
      this.helpers.add(this.boneHelper);
    }
    if (this.boneHelper) this.boneHelper.visible = this.showBones;
    this.request();
  }

  // Play one of the model's animation clips; -1 goes back to the pose the file was saved in.
  playClip(i) {
    if (!this.mixer) return;
    this.mixer.stopAllAction();
    this.playing = i >= 0 && this.clips[i] ? i : -1;
    if (this.playing < 0) { this.request(); return; }
    this.mixer.clipAction(this.clips[i]).reset().play();
    this.clock.getDelta();
    const mixer = this.mixer, tick = () => {
      if (this.mixer !== mixer || this.playing !== i) return;
      mixer.update(Math.min(this.clock.getDelta(), 0.1));
      this.render();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  getCam() {
    return { pos: this.camera.position.toArray(), target: this.controls.target.toArray(), fov: this.camera.fov };
  }

  setCam(c) {
    this.camera.position.fromArray(c.pos);
    this.camera.fov = c.fov || 35;
    const dist = this.camera.position.distanceTo(new THREE.Vector3().fromArray(c.target));
    this.camera.near = Math.max(dist / 2000, 0.0005);
    this.camera.far = dist * 40 + this.radius * 40;
    this.camera.updateProjectionMatrix();
    this.controls.target.fromArray(c.target);
    this.controls.update();
    this.onCamera && this.onCamera();
    this.render();
  }

  // nx, ny in normalised device coords (-1..1, y up)
  pick(nx, ny) {
    if (!this.root) return null;
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const hits = this.ray.intersectObject(this.root, true);
    const h = hits.find((x) => x.object.isMesh && x.face);
    if (!h) return null;
    const m = h.object, tri = [];
    for (const i of [h.face.a, h.face.b, h.face.c]) {
      const v = new THREE.Vector3();
      if (m.isSkinnedMesh) m.getVertexPosition(i, v); else v.fromBufferAttribute(m.geometry.attributes.position, i);
      v.applyMatrix4(m.matrixWorld);
      tri.push(v.x, v.y, v.z);
    }
    return { point: h.point.toArray(), object: this.nameOf(m), key: m.uuid + ':' + h.faceIndex, tri };
  }

  nameOf(o) {
    const p = o.parent;
    if (p && p !== this.root && p.isGroup && p.children.every((c) => c.isMesh)) o = p;
    return (o.userData && o.userData.name) || o.name || 'mesh';
  }

  project(p) {
    this.camera.updateMatrixWorld();    // the camera may have moved since the last render
    const v = new THREE.Vector3().fromArray(p).project(this.camera);
    return { x: v.x, y: v.y, behind: v.z > 1 };
  }

  // Per-object triangle counts and whether each has UVs.
  stats() {
    const by = new Map();
    if (this.root) this.root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, n = this.nameOf(o);
      const e = by.get(n) || { name: n, tris: 0, uv: true };
      e.tris += Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3);
      if (!g.attributes.uv) e.uv = false;
      by.set(n, e);
    });
    return [...by.values()].sort((a, b) => b.tris - a.tris);
  }

  // Draws every mesh's UV triangles into a square 2D canvas.
  drawUV(canvas) {
    const ctx = canvas.getContext('2d'), S = canvas.width;
    ctx.fillStyle = '#17181b'; ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#2c2e33'; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 1; i < 8; i++) { ctx.moveTo(i * S / 8, 0); ctx.lineTo(i * S / 8, S); ctx.moveTo(0, i * S / 8); ctx.lineTo(S, i * S / 8); }
    ctx.stroke();
    if (!this.root) return 0;
    let tris = 0, out = 0;
    ctx.strokeStyle = 'rgba(245,160,42,0.5)'; ctx.fillStyle = 'rgba(245,160,42,0.10)'; ctx.lineWidth = 1;
    this.root.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.uv) return;
      const uv = o.geometry.attributes.uv, ix = o.geometry.index, n = ix ? ix.count : uv.count;
      ctx.beginPath();
      for (let i = 0; i + 2 < n; i += 3) {
        const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2;
        const ax = uv.getX(a), ay = uv.getY(a), bx = uv.getX(b), by = uv.getY(b), cx = uv.getX(c), cy = uv.getY(c);
        if (Math.min(ax, bx, cx, ay, by, cy) < -0.001 || Math.max(ax, bx, cx, ay, by, cy) > 1.001) out++;
        ctx.moveTo(ax * S, ay * S); ctx.lineTo(bx * S, by * S); ctx.lineTo(cx * S, cy * S); ctx.closePath();
        tris++;
      }
      ctx.fill(); ctx.stroke();
    });
    return { tris, out };
  }

  // Image textures in the loaded model, plus materials that are only a flat colour.
  textures() {
    const maps = new Map(), flat = new Map();
    const SLOTS = [['map', 'Base colour'], ['normalMap', 'Normal'], ['roughnessMap', 'Rough+metal'], ['metalnessMap', 'Rough+metal'], ['emissiveMap', 'Emission'], ['aoMap', 'Occlusion']];
    if (this.root) this.root.traverse((o) => {
      if (!o.isMesh || !o.userData.lit) return;
      for (const m of Array.isArray(o.userData.lit) ? o.userData.lit : [o.userData.lit]) {
        for (const [k, label] of SLOTS) {
          const t = m[k];
          if (t && t.image && !maps.has(t.uuid)) maps.set(t.uuid, { label, name: t.name || m.name || 'texture', image: t.image, w: t.image.width, h: t.image.height });
        }
        if (!m.map) flat.set(m.uuid, { name: m.name || 'material', color: '#' + (m.color ? m.color.getHexString() : 'ffffff') });
      }
    });
    return { maps: [...maps.values()], flat: [...flat.values()] };
  }

  setHighlights(flat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
    this.hlMesh.geometry.dispose();
    this.hlMesh.geometry = g;
    this.request();
  }
}

// A soft studio "lit sphere" used by the Matcap mode: shows form and surface flow without materials.
function makeMatcap() {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N), L = [-0.45, 0.6, 0.66], R = [0.7, -0.2, 0.3];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N * 2 - 1, v = 1 - (j + 0.5) / N * 2, r2 = Math.min(u * u + v * v, 1), z = Math.sqrt(1 - r2);
    const d = Math.max(0, u * L[0] + v * L[1] + z * L[2]), rim = Math.max(0, u * R[0] + v * R[1] + z * R[2]);
    const spec = Math.pow(Math.max(0, 2 * (u * L[0] + v * L[1] + z * L[2]) * z - L[2]), 28);
    const fres = Math.pow(1 - z, 2.2);
    const k = 0.13 + 0.72 * d + 0.16 * rim + 0.5 * spec - 0.22 * fres, o = (j * N + i) * 4;
    img.data[o] = Math.max(0, Math.min(255, 255 * (k * 0.86 + 0.02)));
    img.data[o + 1] = Math.max(0, Math.min(255, 255 * (k * 0.80 + 0.02)));
    img.data[o + 2] = Math.max(0, Math.min(255, 255 * (k * 0.74 + 0.03)));
    img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeChecker() {
  const N = 1024, C = 8, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d'), s = N / C;
  for (let i = 0; i < C; i++) for (let j = 0; j < C; j++) {
    const hue = (i * 45 + j * 12) % 360;
    x.fillStyle = (i + j) % 2 ? `hsl(${hue} 22% 74%)` : `hsl(${hue} 30% 34%)`;
    x.fillRect(i * s, j * s, s, s);
    x.fillStyle = (i + j) % 2 ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.7)';
    x.font = `600 ${s * 0.32}px "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('ABCDEFGH'[i] + (j + 1), i * s + s / 2, j * s + s / 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(4, 4);
  return t;
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { for (const k in m) { if (m[k] && m[k].isTexture) m[k].dispose(); } m.dispose(); }
  });
}
