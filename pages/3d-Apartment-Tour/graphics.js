import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MaterialReflectionPass } from './reflection-pass.js';

const $ = id => document.getElementById(id);

export function setupGraphics({ renderer, scene, camera, orbit, sun, ambient, notify, resetView }) {
  function slider(id, apply, unit = '') {
    $(id).addEventListener('input', () => {
      $(id + '-value').value = $(id).value + unit;
      apply($(id).valueAsNumber);
    });
  }
  slider('fov', value => {
    camera.fov = value;
    camera.updateProjectionMatrix();
  }, '°');
  $('reset-camera').onclick = () => {
    $('fov').value = $('fov').defaultValue;
    $('fov').dispatchEvent(new Event('input'));
    resetView();
  };
  slider('sun', value => { sun.intensity = value; });
  slider('ambient', value => { ambient.intensity = value; });
  slider('environment', value => { scene.environmentIntensity = value; });
  $('background').oninput = event => { scene.background = new THREE.Color(event.target.value); };

  let uploadedEnvironment;
  let uploadGeneration = 0;
  $('env-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    const generation = ++uploadGeneration;
    const url = URL.createObjectURL(file);
    try {
      const hdr = /\.hdr$/i.test(file.name);
      const texture = await (hdr ? new RGBELoader() : new THREE.TextureLoader()).loadAsync(url);
      if (generation !== uploadGeneration) { texture.dispose(); return; }
      if (!hdr) texture.colorSpace = THREE.SRGBColorSpace;
      texture.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = texture;
      scene.background = texture;
      uploadedEnvironment?.dispose();
      uploadedEnvironment = texture;
    } catch {
      if (generation === uploadGeneration) notify('Could not read the environment image.', true);
    } finally { URL.revokeObjectURL(url); }
  };

  const lights = new Map();
  let nextLight = 1;
  const selected = () => lights.get($('light-list').value);
  function showLight() {
    const entry = selected();
    $('light-editor').hidden = !entry;
    if (!entry) return;
    const { light } = entry;
    $('light-color').value = '#' + light.color.getHexString();
    $('light-power').value = $('light-power-value').value = light.intensity;
    for (const axis of 'xyz') $('light-' + axis).value = light.position[axis];
  }
  function releaseLight({ light, helper }) {
    scene.remove(helper, light);
    helper.dispose();
    light.dispose();
  }
  $('add-light').onclick = () => {
    const light = new THREE.PointLight(0xffffff, 50);
    light.position.copy(orbit.target);
    light.position.y += 1.5;
    const helper = new THREE.PointLightHelper(light, 0.12);
    helper.visible = $('light-helpers').checked;
    scene.add(light, helper);
    const id = String(nextLight++);
    lights.set(id, { light, helper });
    $('light-list').add(new Option('Point light ' + id, id));
    $('light-list').value = id;
    showLight();
  };
  $('light-list').onchange = showLight;
  $('light-color').oninput = event => {
    const { light, helper } = selected();
    light.color.set(event.target.value);
    helper.update();
  };
  slider('light-power', value => { selected().light.intensity = value; });
  for (const axis of 'xyz') $('light-' + axis).oninput = event => {
    const value = event.target.valueAsNumber;
    if (Number.isFinite(value)) selected().light.position[axis] = value;
  };
  $('remove-light').onclick = () => {
    releaseLight(selected());
    lights.delete($('light-list').value);
    $('light-list').selectedOptions[0].remove();
    showLight();
  };
  $('light-helpers').onchange = event => {
    for (const { helper } of lights.values()) helper.visible = event.target.checked;
  };

  let composer, ssao, ssr;
  const projection = new THREE.Matrix4();
  function disposeEffects() {
    if (!composer) return;
    for (const pass of composer.passes) pass.dispose();
    composer.dispose();
    composer = ssao = ssr = null;
  }
  function configureEffects() {
    disposeEffects();
    if (!['ssao', 'gtao', 'ssr'].some(id => $(id).checked)) return;
    composer = new EffectComposer(renderer);
    // Screen-space buffers use CSS pixels to bound GPU cost on high-DPI screens.
    composer.setPixelRatio(1);
    const { x: width, y: height } = renderer.getSize(new THREE.Vector2());
    if ($('ssr').checked) {
      ssr = new MaterialReflectionPass({ renderer, scene, camera, width, height });
      composer.addPass(ssr);
    } else composer.addPass(new RenderPass(scene, camera));
    if ($('ssao').checked) {
      ssao = new SSAOPass(scene, camera, width, height);
      ssao.kernelRadius = 16;
      composer.addPass(ssao);
    }
    if ($('gtao').checked) composer.addPass(new GTAOPass(scene, camera, width, height));
    composer.addPass(new OutputPass());
    projection.elements.fill(0);
  }
  for (const id of ['ssao', 'gtao', 'ssr']) $(id).onchange = configureEffects;
  configureEffects();
  return {
    get lightHelpers() { return Array.from(lights.values(), entry => entry.helper); },
    resize(width, height) { composer?.setSize(width, height); },
    render() {
      if (!composer) { renderer.render(scene, camera); return; }
      if (!projection.equals(camera.projectionMatrix)) {
        projection.copy(camera.projectionMatrix);
        for (const material of [ssao?.ssaoMaterial, ssr?.ssrMaterial]) {
          if (!material) continue;
          const uniforms = material.uniforms;
          uniforms.cameraProjectionMatrix.value.copy(projection);
          uniforms.cameraInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);
          uniforms.cameraNear.value = camera.near;
          uniforms.cameraFar.value = camera.far;
        }
      }
      composer.render();
    },
    dispose() {
      uploadGeneration++;
      uploadedEnvironment?.dispose();
      for (const entry of lights.values()) releaseLight(entry);
      disposeEffects();
    },
  };
}
