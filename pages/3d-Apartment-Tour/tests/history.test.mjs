import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { captureTransform } from '../placement.mjs';
import { EditHistory } from '../history.mjs';

const packageRoot = process.env.THREE_TEST_PACKAGE;
const THREE = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'build/three.module.js')) : 'three');

test('a whole drag is one step; move, scale and rotation undo/redo in order', () => {
  const root = new THREE.Object3D();
  root.position.set(-2.1, 0, 0.95);
  const history = new EditHistory();
  const initial = captureTransform(root);
  history.begin([root], 'Move');
  for (let i = 1; i <= 20; i++) root.position.y = i / 10;
  assert.equal(history.undo(), null, 'Do not undo an unfinished drag');
  history.commit();
  const moved = captureTransform(root);
  history.begin([root], 'Scale');
  root.scale.set(1.5, 2, 0.75);
  history.commit();
  const scaled = captureTransform(root);
  history.begin([root], 'Rotate');
  root.rotation.set(0.2, Math.PI / 2, -0.3);
  history.commit();
  const rotated = captureTransform(root);
  for (const [label, expected] of [['Rotate', scaled], ['Scale', moved], ['Move', initial]]) {
    assert.equal(history.undo(), label);
    assert.deepEqual(captureTransform(root), expected);
  }
  assert.equal(history.canUndo, false);
  for (const [label, expected] of [['Move', moved], ['Scale', scaled], ['Rotate', rotated]]) {
    assert.equal(history.redo(), label);
    assert.deepEqual(captureTransform(root), expected);
  }
  assert.equal(history.canRedo, false);
  assert.deepEqual(root.matrix.elements, new THREE.Matrix4().compose(root.position, root.quaternion, root.scale).elements);
});

test('unchanged clicks preserve redo while a new edit starts a new branch', () => {
  const root = new THREE.Object3D();
  const history = new EditHistory();
  history.begin([root], 'Move'); root.position.x = 3; history.commit();
  history.undo();
  history.begin([root], 'Move'); history.commit();
  assert.equal(history.canRedo, true);
  assert.equal(history.canUndo, false);
  history.redo();
  assert.equal(root.position.x, 3);
  history.undo();
  history.begin([root], 'Scale'); root.scale.y = 2; history.commit();
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), null);
  assert.equal(root.position.x, 0);
  assert.equal(root.scale.y, 2);
});

test('restore layout and visibility changes form a single action across objects', () => {
  const roots = [new THREE.Object3D(), new THREE.Object3D()];
  const history = new EditHistory();
  roots[0].position.x = 4;
  roots[1].scale.y = 3;
  roots[1].visible = false;
  history.begin(roots, 'Restore layout');
  roots[0].position.x = 0;
  roots[1].scale.y = 1;
  roots[1].visible = true;
  history.commit();
  history.undo();
  assert.equal(roots[0].position.x, 4);
  assert.equal(roots[1].scale.y, 3);
  assert.equal(roots[1].visible, false);
  assert.equal(history.canUndo, false);
  history.redo();
  assert.equal(roots[0].position.x, 0);
  assert.equal(roots[1].scale.y, 1);
  assert.equal(roots[1].visible, true);
});

test('removing one model releases its history without affecting another model', () => {
  const removed = new THREE.Object3D();
  const kept = new THREE.Object3D();
  const history = new EditHistory();
  history.begin([removed], 'Move'); removed.position.x = 1; history.commit();
  history.begin([removed, kept], 'Move both'); removed.position.y = kept.position.y = 2; history.commit();
  history.undo();
  history.forget(removed);
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, true);
  history.redo();
  assert.equal(removed.position.y, 0);
  assert.equal(kept.position.y, 2);
  history.undo();
  assert.equal(kept.position.y, 0);
  assert.ok([...history.past, ...history.future].every(entry => entry.changes.every(change => change.root !== removed)));
});

test('history is bounded and clearing a scene removes pending edits and both stacks', () => {
  const root = new THREE.Object3D();
  const history = new EditHistory(2);
  for (let i = 1; i <= 3; i++) {
    history.begin([root], 'Move'); root.position.x = i; history.commit();
  }
  history.undo(); history.undo();
  assert.equal(root.position.x, 1);
  assert.equal(history.undo(), null);
  history.redo();
  history.begin([root], 'Move');
  history.clear();
  history.commit();
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
});

test('drawn paths undo together, redo before later edits, and release only abandoned objects', () => {
  const roots = [new THREE.Object3D(), new THREE.Object3D()];
  const live = new Set(roots), disposed = [];
  const history = new EditHistory();
  const callbacks = { add: root => live.add(root), remove: root => live.delete(root), dispose: root => { if (!live.has(root)) disposed.push(root); } };
  history.recordAddition(roots, 'Draw walls', callbacks);
  history.begin([roots[0]], 'Move'); roots[0].position.x = 5; history.commit();
  history.undo(); assert.equal(roots[0].position.x, 0);
  history.undo(); assert.equal(live.size, 0); assert.equal(disposed.length, 0);
  history.redo(); assert.equal(live.size, 2);
  history.redo(); assert.equal(roots[0].position.x, 5);
  history.undo(); history.undo();
  const floor = new THREE.Object3D(); live.add(floor);
  history.recordAddition([floor], 'Draw floor', callbacks);
  assert.equal(history.canRedo, false);
  assert.deepEqual(disposed, roots);
  history.clear();
  assert.equal(live.has(floor), true, 'Clearing history must not dispose a live model');
});

test('removing one wall from a path prunes its creation, and clearing an undone path releases the rest', () => {
  const roots = [new THREE.Object3D(), new THREE.Object3D()];
  const live = new Set(roots), disposed = [];
  const history = new EditHistory();
  history.recordAddition(roots, 'Draw walls', { add: root => live.add(root), remove: root => live.delete(root), dispose: root => { if (!live.has(root)) disposed.push(root); } });
  history.forget(roots[0]); live.delete(roots[0]);
  history.undo(); assert.equal(live.size, 0);
  history.redo(); assert.deepEqual([...live], [roots[1]]);
  history.undo(); history.clear();
  assert.deepEqual(disposed, [roots[1]]);
});
