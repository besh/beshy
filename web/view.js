// Beshy 3D viewport: a thin three.js wrapper (load GLB, shading modes, camera presets, picking, highlights).
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

// three.js is Y-up (glTF); Blender is Z-up.
export const toBlender = (v) => [v[0], -v[2], v[1]];

const DIRS = {
  persp: [0.6, 0.35, 1], front: [0, 0, 1], back: [0, 0, -1],
  right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.0001], row: [0.16, 0.2, 1],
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
    this.scene.add(key, key.target, new THREE.HemisphereLight(0xffffff, 0x30323a, 0.35));
    this.key = key;
    // Things shown around the model for scale: a person, a room, other models. Never picked, counted or sent as part of the model.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.ctx = new THREE.Group(); this.stage = new THREE.Group(); this.others = new THREE.Group();
    this.ctx.add(this.stage, this.others);
    this.scene.add(this.ctx);
    this.ctxOpts = { person: false, room: false, others: [] };
    this.showContext = true;
    this.labels = [];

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
    this.ctx.visible = this.showContext;
    this.stage.visible = !['wire', 'topo', 'normals', 'checker'].includes(this.mode);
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
    if (this.grid) this.grid.visible = this.showGrid && !(this.showContext && this.stage.visible && this.stage.children.length);
    this.hlMesh.visible = this.showHighlights;
    r.render(this.helpers, c);
    r.autoClear = true;
  }

  clear() {
    this._token++;
    if (this.root) { this.scene.remove(this.root); disposeTree(this.root); this.root = null; }
    this.layoutContext();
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
    this.box = box;
    box.getCenter(this.center);
    this.radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-4);
    if (this.grid) { this.helpers.remove(this.grid); this.grid.geometry.dispose(); }
    const cell = Math.pow(10, Math.floor(Math.log10(this.radius * 0.5)));
    this.grid = new THREE.GridHelper(cell * 40, 40, 0x5a5d66, 0x3a3c43);
    this.grid.position.set(this.center.x, box.min.y, this.center.z);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.55;
    this.helpers.add(this.grid);
    this.setMode(this.mode);
    this.layoutContext();
    return true;
  }

  hasContext() { const o = this.ctxOpts; return !!(o.person || o.room || o.others.length); }

  // others: [{ url, name }]. Loads what is not there yet, then arranges everything around the model.
  async setContext(o) {
    this.ctxOpts = o;
    const turn = (this._ctxTurn = (this._ctxTurn || 0) + 1);
    for (const g of [...this.others.children]) if (!o.others.some((x) => x.url === g.userData.url)) { this.others.remove(g); disposeTree(g); }
    const failed = [];
    for (const x of o.others) {
      if (this.others.children.some((g) => g.userData.url === x.url)) continue;
      let g;
      try { g = (await this.loader.loadAsync(x.url)).scene; } catch (e) { failed.push(x.name); continue; }
      if (turn !== this._ctxTurn) { disposeTree(g); return failed; }
      const holder = new THREE.Group();
      holder.add(g); holder.userData = { url: x.url, name: x.name };
      holder.updateMatrixWorld(true);
      holder.userData.box = new THREE.Box3().setFromObject(g);
      this.others.add(holder);
      this.layoutContext();
    }
    this.layoutContext();
    return failed;
  }

  layoutContext() {
    for (const c of [...this.stage.children]) { this.stage.remove(c); disposeTree(c); }
    this.labels = [];
    const o = this.ctxOpts, on = this.hasContext() && !!this.root;
    this.ctx.visible = on;
    this.key.castShadow = on;
    if (!on) { this.others.visible = false; this.ctxBox = null; return this.request(); }
    this.others.visible = true;
    const b = this.box, size = (x) => x.getSize(new THREE.Vector3()), s0 = size(b);
    const row = o.others.map((x) => this.others.children.find((g) => g.userData.url === x.url)).filter((g) => g && !g.userData.box.isEmpty());
    // The other models stand in a row to the right, on the same level and centred front to back on this one.
    let x = b.max.x;
    const all = b.clone(), sizes = [s0];
    if (row.length && o.me) this.labels.push({ name: o.me, point: [this.center.x, b.max.y, this.center.z] });
    for (const g of row) {
      const gb = g.userData.box, s = size(gb), gap = Math.max(0.28 * Math.max(s.x, sizes[sizes.length - 1].x), 0.01);
      g.position.set(x + gap - gb.min.x, b.min.y - gb.min.y, this.center.z - (gb.min.z + gb.max.z) / 2);
      x += gap + s.x;
      sizes.push(s);
      all.union(new THREE.Box3().copy(gb).translate(g.position));
      this.labels.push({ name: g.userData.name, point: [g.position.x + (gb.min.x + gb.max.x) / 2, b.min.y + s.y, this.center.z] });
    }
    // Hand-sized things go on a table when there is a person or a room, or they would sit at ankle height.
    const table = (o.person || o.room) && sizes.every((s) => s.y < 0.6 && Math.max(s.x, s.z) < 0.7), ground = b.min.y - (table ? 0.75 : 0);
    const a = size(all), mid = all.getCenter(new THREE.Vector3());
    const tw = a.x + 0.5, td = Math.max(0.7, a.z + 0.25);
    if (table) { const t = makeTable(tw, td); t.position.set(mid.x, ground, mid.z); this.stage.add(t); all.union(new THREE.Box3().setFromObject(t)); }
    if (o.person) {
      const p = makePerson();
      p.position.set((table ? mid.x - tw / 2 : b.min.x) - 0.42, ground, table ? mid.z : this.center.z);
      this.stage.add(p);
      p.updateMatrixWorld(true);
      all.union(new THREE.Box3().setFromObject(p));
    }
    const f = size(all), fm = all.getCenter(new THREE.Vector3());
    if (o.room && Math.max(f.x, f.z) < 14) {
      const w = Math.max(4.4, f.x + 2.2), d = Math.max(3.8, f.z + 2.6), h = Math.max(2.6, f.y * 1.2);
      const r = makeRoom(w, d, h);
      r.position.set(fm.x + (w - f.x > 2 ? 0.3 : 0), ground, all.min.z - 0.7 + d / 2);
      this.stage.add(r);
    } else {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.35 }));
      const k = f.length() * 8;
      g.scale.set(k, k, 1); g.rotation.x = -Math.PI / 2; g.position.set(fm.x, ground - 0.0005, fm.z); g.receiveShadow = true;
      this.stage.add(g);
    }
    this.ctxBox = all;
    this.root.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
    this.others.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
    // One light covers the whole arrangement.
    const R = f.length() / 2 + 0.05, sh = this.key.shadow, dir = new THREE.Vector3(3, 6, 5).normalize();
    this.key.target.position.copy(fm); this.key.position.copy(fm).addScaledVector(dir, R * 3);
    this.key.target.updateMatrixWorld();
    Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: R * 0.5, far: R * 7 });
    sh.camera.updateProjectionMatrix();
    sh.mapSize.set(2048, 2048); sh.bias = -0.0006; sh.normalBias = R * 0.004; sh.radius = 5;
    this.request();
  }

  // Moves the camera so the model and everything around it is in the picture.
  frameAll(name = 'persp') {
    if (!this.ctxBox) return this.frame(name);
    const keep = [this.center.clone(), this.radius];
    this.ctxBox.getCenter(this.center); this.radius = this.ctxBox.getSize(new THREE.Vector3()).length() / 2;
    this.frame(name);
    this.center.copy(keep[0]); this.radius = keep[1];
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

// ---- things shown for scale. Metres, standing on y = 0.
const mat = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
function part(geo, m, x, y, z, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = o.receiveShadow = true;
  return o;
}
// A plain 1.75 m figure.
function makePerson() {
  const g = new THREE.Group(), m = mat(0x7f94a8, 0.9);
  const head = part(new THREE.SphereGeometry(0.1, 28, 20), m, 0, 1.625, 0); head.scale.set(0.82, 1.25, 0.98);
  const chest = part(new THREE.CapsuleGeometry(0.15, 0.24, 8, 24), m, 0, 1.25, 0); chest.scale.set(1.12, 1, 0.72);
  const hips = part(new THREE.CapsuleGeometry(0.14, 0.1, 8, 24), m, 0, 0.96, 0); hips.scale.set(1.08, 1, 0.76);
  g.add(head, chest, hips, part(new THREE.CapsuleGeometry(0.05, 0.08, 6, 16), m, 0, 1.485, 0));
  for (const s of [-1, 1]) {
    g.add(part(new THREE.CapsuleGeometry(0.072, 0.34, 6, 18), m, s * 0.088, 0.7, 0, s * 0.03), part(new THREE.CapsuleGeometry(0.052, 0.34, 6, 18), m, s * 0.1, 0.28, 0),
      part(new THREE.CapsuleGeometry(0.046, 0.22, 6, 16), m, s * 0.212, 1.24, 0, s * 0.13), part(new THREE.CapsuleGeometry(0.036, 0.22, 6, 16), m, s * 0.248, 0.96, 0.01, s * 0.06),
      part(new THREE.SphereGeometry(0.044, 16, 12), m, s * 0.26, 0.79, 0.015));
    const foot = part(new THREE.CapsuleGeometry(0.045, 0.14, 6, 16), m, s * 0.1, 0.045, 0.05); foot.rotation.x = Math.PI / 2;
    g.add(foot);
  }
  return g;
}
function makeTable(w, d) {
  const g = new THREE.Group(), m = mat(0x8c7051, 0.8), leg = new THREE.BoxGeometry(0.05, 0.71, 0.05);
  g.add(part(new THREE.BoxGeometry(w, 0.04, d), m, 0, 0.73, 0));
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(part(leg, m, x * (w / 2 - 0.06), 0.355, z * (d / 2 - 0.06)));
  return g;
}
// Floor, back wall with a 2.05 m door, and a left wall. Seen from behind they disappear, so they never block the view.
function makeRoom(w, d, h) {
  const g = new THREE.Group(), wall = mat(0x8b867d, 0.95), trim = mat(0xa39e94, 0.85), door = mat(0x55605c, 0.75);
  const plane = (pw, ph, m, x, y, z, ry = 0, rx = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), m); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.receiveShadow = true; return o; };
  const back = -d / 2, dx = w / 2 - 0.95;
  g.add(plane(w, d, mat(0x676157, 0.92), 0, 0, 0, 0, -Math.PI / 2), plane(w, h, wall, 0, h / 2, back), plane(d, h, wall, -w / 2, h / 2, 0, Math.PI / 2),
    plane(w, 0.1, trim, 0, 0.05, back + 0.004), plane(d, 0.1, trim, -w / 2 + 0.004, 0.05, 0, Math.PI / 2),
    plane(1.06, 2.13, trim, dx, 1.065, back + 0.008), plane(0.9, 2.05, door, dx, 1.025, back + 0.012));
  const knob = part(new THREE.SphereGeometry(0.028, 14, 10), mat(0xd8d2c4, 0.4), dx - 0.38, 1.0, back + 0.04);
  g.add(knob);
  return g;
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
