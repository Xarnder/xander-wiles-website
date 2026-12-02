import * as THREE from 'three';
import { snapPoint, samePoint, validatePath, polygonArea, createWalls, createFloor } from './construction.mjs';

const $ = id => document.getElementById(id);
const locks = ['auto', 'x', 'z', 'free'];

/** Owns only draft geometry. Finished objects are handed to the normal asset/history flow. */
export class DrawingTools {
  constructor({ scene, camera, canvas, onMode, onCreate, onDraft, notify }) {
    Object.assign(this, { scene, camera, canvas, onMode, onCreate, onDraft, notify });
    this.mode = null;
    this.points = [];
    this.future = [];
    this.hover = null;
    this.settings = { grid: 0.5, thickness: 0.2, height: 2.7, floorThickness: 0.15, elevation: 0, axis: 'auto' };
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.preview = new THREE.Group();
    scene.add(this.preview);
    this.rebuildGrid();
    this.bind();
  }

  get active() { return Boolean(this.mode); }
  get hasDraft() { return this.points.length > 0; }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.pan = false;
    $('draw-pan').textContent = 'Pan view';
    $('draw-pan').setAttribute('aria-pressed', 'false');
    this.reset();
    this.grid.visible = this.active;
    $('build-panel').hidden = !this.active;
    $('build-button').setAttribute('aria-expanded', String(this.active));
    $('build-button').classList.toggle('active', this.active);
    this.canvas.classList.toggle('drawing', this.active);
    for (const button of document.querySelectorAll('[data-draw]')) {
      button.classList.toggle('active', button.dataset.draw === mode);
      button.setAttribute('aria-pressed', String(button.dataset.draw === mode));
    }
    $('wall-dimensions').hidden = mode !== 'wall';
    $('floor-dimensions').hidden = mode !== 'floor';
    $('draw-level-label').textContent = mode === 'wall' ? 'Wall base (m)' : 'Floor top (m)';
    this.onMode(mode);
    this.render();
  }

  reset() {
    this.points = [];
    this.future = [];
    this.hover = null;
    this.lastPointer = null;
    this.render();
  }

  rebuildGrid() {
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid.material.dispose(); }
    const step = this.settings.grid;
    const cells = Math.ceil(Math.max(24, step * 40) / step / 2) * 2;
    this.grid = new THREE.GridHelper(cells * step, cells, 0x6e8bb0, 0xa9bbce);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.55;
    this.grid.material.depthWrite = false;
    this.grid.position.y = this.settings.elevation + 0.008;
    this.grid.visible = this.active;
    this.scene.add(this.grid);
  }

  // Keep the same grid spacing while panning around a larger apartment.
  update(target) {
    if (!this.active) return;
    const step = this.settings.grid;
    this.grid.position.x = Math.round(target.x / step) * step;
    this.grid.position.z = Math.round(target.z / step) * step;
    if (this.lastPointer && !this.pan) this.pointAt(this.lastPointer);
  }

  pointAt(event) {
    const rect = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(pointer, this.camera);
    this.plane.constant = -this.settings.elevation;
    const hit = this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
    if (!hit) { if (this.hover) { this.hover = null; this.render(); } return; }
    const next = snapPoint(hit, this.points, this.settings.grid, this.settings.axis);
    if (!this.hover || !samePoint(this.hover, next)) { this.hover = next; this.render(); }
  }

  closureError(points) {
    if (this.settings.axis === 'free' || points.length < 3) return null;
    const first = points[0], last = points.at(-1);
    if (Math.abs(first.x - last.x) > 1e-8 && Math.abs(first.z - last.z) > 1e-8) return 'Add a corner to close along an axis, or choose Free.';
    return null;
  }

  addPoint() {
    if (!this.hover) return;
    const point = { ...this.hover };
    if (this.points.length >= 3 && samePoint(point, this.points[0])) { this.finish(true); return; }
    if (this.points.length && samePoint(point, this.points.at(-1))) return;
    const error = this.points.length ? validatePath([...this.points, point]) : null;
    if (error) return this.notify(error, true);
    this.points.push(point);
    this.future = [];
    this.render();
  }

  finish(closed = false) {
    if (!this.active) return;
    const floor = this.mode === 'floor';
    closed ||= floor;
    const error = validatePath(this.points, closed) || (closed && this.closureError(this.points));
    if (error) return this.notify(error, true);
    try {
      const roots = floor ? [createFloor(THREE, this.points, { thickness: this.settings.floorThickness, elevation: this.settings.elevation })] :
        createWalls(THREE, this.points, this.settings, closed);
      this.onCreate(roots, this.mode);
      this.reset();
      this.notify(floor ? 'Floor added. Draw another outline, or choose Done drawing.' : `${roots.length} wall${roots.length === 1 ? '' : 's'} added. Draw another path, or choose Done drawing.`);
    } catch (error) { this.notify(error.message, true); }
  }

  removePoint() {
    if (this.points.length) this.future.push(this.points.pop());
    this.hover = null;
    if (this.lastPointer) this.pointAt(this.lastPointer);
    this.render();
  }

  travelHistory(direction) {
    if (!this.active || (!this.hasDraft && (direction === 'undo' || !this.future.length))) return false;
    if (direction === 'redo') {
      if (this.future.length) this.points.push(this.future.pop());
      this.hover = null;
      if (this.lastPointer) this.pointAt(this.lastPointer);
      this.render();
    } else this.removePoint();
    return true;
  }

  handleKey(event) {
    if (!this.active || event.altKey) return false;
    const undoKey = event.code === 'KeyZ' || (event.code === 'KeyY' && (event.ctrlKey || event.metaKey));
    const redoKey = event.shiftKey || event.code === 'KeyY';
    if (undoKey && (this.hasDraft || (redoKey && this.future.length))) {
      event.preventDefault();
      if (event.repeat) return true;
      this.travelHistory(redoKey ? 'redo' : 'undo');
      return true;
    }
    if (event.ctrlKey || event.metaKey || !['Enter', 'Escape', 'Backspace', 'KeyB'].includes(event.code)) return false;
    if (event.code === 'Enter' && event.target.closest('button, summary')) return false;
    event.preventDefault();
    if (event.repeat) return true;
    if (event.code === 'Enter') this.finish();
    if (event.code === 'Escape') this.hasDraft ? this.reset() : this.setMode(null);
    if (event.code === 'Backspace') this.removePoint();
    if (event.code === 'KeyB') {
      this.settings.axis = locks[(locks.indexOf(this.settings.axis) + 1) % locks.length];
      $('draw-axis').value = this.settings.axis;
      if (this.lastPointer) this.pointAt(this.lastPointer);
      this.render();
    }
    return true;
  }

  clearPreview() {
    this.preview.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
    this.preview.clear();
  }

  render() {
    this.clearPreview();
    this.onDraft();
    if (!this.mode) return;
    const floor = this.mode === 'floor';
    const closing = this.points.length >= 3 && this.hover && samePoint(this.hover, this.points[0]);
    const points = this.points.map(p => ({ ...p }));
    if (this.hover && !closing && (!points.length || !samePoint(points.at(-1), this.hover))) points.push(this.hover);
    let error = points.length >= 2 ? validatePath(points, floor || closing) : null;
    let meshes = [];
    try {
      if (!error && points.length >= 2) {
        meshes = floor ? [createFloor(THREE, points, { thickness: this.settings.floorThickness, elevation: this.settings.elevation })] :
          createWalls(THREE, points, this.settings, closing);
      }
    } catch (issue) { error = issue.message; }
    const color = error && points.length >= (floor ? 3 : 2) ? 0xc85050 : 0x397ce4;
    for (const mesh of meshes) {
      mesh.material.color.set(color);
      mesh.material.transparent = true;
      mesh.material.opacity = 0.28;
      mesh.material.depthWrite = false;
      mesh.castShadow = mesh.receiveShadow = false;
      this.preview.add(mesh);
    }
    const y = this.settings.elevation + 0.025;
    if (points.length >= 2) {
      const linePoints = points.map(p => new THREE.Vector3(p.x, y, p.z));
      if ((floor && points.length >= 3) || closing) linePoints.push(linePoints[0]);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePoints), new THREE.LineBasicMaterial({ color, depthTest: false }));
      line.renderOrder = 20;
      this.preview.add(line);
    }
    for (let i = 0; i < points.length; i++) {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(Math.min(0.09, this.settings.grid * 0.14), 8, 6), new THREE.MeshBasicMaterial({ color: i === 0 ? 0x1f9e7d : color, depthTest: false }));
      marker.position.set(points[i].x, y, points[i].z);
      marker.renderOrder = 21;
      this.preview.add(marker);
    }
    $('draw-hint').textContent = floor ? 'Click each corner, then the green start point to close the floor. Enter also finishes.' : 'Click a start, then each wall corner. Enter finishes; click the green start to close a room.';
    const last = this.points.at(-1);
    const length = last && this.hover ? Math.hypot(this.hover.x - last.x, this.hover.z - last.z) : 0;
    $('draw-measure').textContent = `${this.points.length} point${this.points.length === 1 ? '' : 's'}${length ? ` · ${length.toFixed(2)} m segment` : ''}${floor && points.length >= 3 && !error ? ` · ${polygonArea(points).toFixed(2)} m²` : ''}`;
    $('finish-drawing').textContent = floor ? 'Create floor' : 'Create walls';
    $('finish-drawing').disabled = this.points.length < (floor ? 3 : 2);
    $('back-drawing').disabled = !this.points.length;
    $('cancel-drawing').disabled = !this.points.length;
  }

  bind() {
    $('build-details').open = false;
    $('draw-pan').addEventListener('click', () => {
      this.pan = !this.pan;
      $('draw-pan').textContent = this.pan ? 'Resume drawing' : 'Pan view';
      $('draw-pan').setAttribute('aria-pressed', String(this.pan));
      this.lastPointer = null; this.hover = null;
      this.canvas.classList.toggle('drawing', !this.pan);
      this.render();
      if (this.pan) this.notify('Drag the view to pan. Choose Resume drawing to place more corners.', false, 3000);
    });
    for (const button of document.querySelectorAll('[data-draw]')) button.addEventListener('click', () => this.setMode(button.dataset.draw));
    $('done-drawing').addEventListener('click', () => { if (this.hasDraft) return this.notify('Create this outline or cancel it before leaving drawing mode.'); this.setMode(null); });
    $('finish-drawing').addEventListener('click', () => this.finish());
    $('back-drawing').addEventListener('click', () => this.removePoint());
    $('cancel-drawing').addEventListener('click', () => this.reset());
    const fields = { 'draw-grid': 'grid', 'draw-thickness': 'thickness', 'draw-height': 'height', 'draw-floor-thickness': 'floorThickness', 'draw-elevation': 'elevation' };
    for (const [id, key] of Object.entries(fields)) {
      const input = $(id);
      const update = (reportInvalid = false) => {
        if (!input.value.trim() || !input.validity.valid || !Number.isFinite(Number(input.value))) {
          if (reportInvalid) { input.value = this.settings[key]; this.notify('Enter a value within the shown limits.', true); }
          return;
        }
        if (this.settings[key] === Number(input.value)) return;
        this.settings[key] = Number(input.value);
        if (key === 'grid' || key === 'elevation') this.rebuildGrid();
        this.hover = null;
        if (this.lastPointer) this.pointAt(this.lastPointer);
        this.render();
      };
      input.addEventListener('input', () => update());
      input.addEventListener('change', () => update(true));
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); update(true); input.blur(); }
      });
    }
    $('draw-axis').addEventListener('change', event => {
      this.settings.axis = event.target.value;
      if (this.lastPointer) this.pointAt(this.lastPointer);
      this.render();
    });
    let start = null;
    this.canvas.addEventListener('pointerdown', event => {
      if (!this.active || this.pan || event.button !== 0 || !event.isPrimary) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      this.canvas.parentElement.focus();
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      this.canvas.setPointerCapture(event.pointerId);
      this.lastPointer = { clientX: event.clientX, clientY: event.clientY };
      this.pointAt(event);
    }, { capture: true });
    this.canvas.addEventListener('pointermove', event => {
      if (!this.active || this.pan || !event.isPrimary) return;
      this.lastPointer = { clientX: event.clientX, clientY: event.clientY };
      this.pointAt(event);
    });
    this.canvas.addEventListener('pointerup', event => {
      if (!start || event.pointerId !== start.id) return;
      event.stopImmediatePropagation();
      const click = Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8;
      start = null;
      if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
      if (this.active && click) { this.pointAt(event); this.addPoint(); }
    }, { capture: true });
    this.canvas.addEventListener('pointercancel', () => { start = null; });
    this.canvas.addEventListener('pointerleave', () => {
      this.lastPointer = null; this.hover = null;
      if (this.active) this.render();
    });
  }

  dispose() {
    this.clearPreview();
    this.scene.remove(this.preview, this.grid);
    this.grid.geometry.dispose(); this.grid.material.dispose();
  }
}
