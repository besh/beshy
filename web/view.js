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
    } else if (this.mode === 'clay') {
      s.overrideMaterial = this.matClay; r.render(s, c);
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

  async load(url) {
    const token = ++this._token;
    const gltf = await this.loader.loadAsync(url);
    if (token !== this._token) return false;
    if (this.root) { this.scene.remove(this.root); disposeTree(this.root); }
    this.root = gltf.scene;
    this.scene.add(this.root);
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.lit = o.material;
      const mk = (m) => new THREE.MeshBasicMaterial({ map: m.map || null, color: m.color ? m.color.clone() : 0xffffff,
        transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors });
      o.userData.unlit = Array.isArray(o.material) ? o.material.map(mk) : mk(o.material);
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
      if (o.isMesh && o.userData.lit) o.material = mode === 'unlit' ? o.userData.unlit : o.userData.lit;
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
    const v = new THREE.Vector3().fromArray(p).project(this.camera);
    return { x: v.x, y: v.y, behind: v.z > 1 };
  }

  setHighlights(flat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
    this.hlMesh.geometry.dispose();
    this.hlMesh.geometry = g;
    this.request();
  }
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { for (const k in m) { if (m[k] && m[k].isTexture) m[k].dispose(); } m.dispose(); }
  });
}
