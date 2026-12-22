import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MaterialReflectionPass } from './reflection-pass.js';

const $ = id => document.getElementById(id);
const cityPanorama = new URL('../../assets/HDRIS/City Golden Hour.webp', import.meta.url);
const dayPanorama = new URL('../../assets/HDRIS/Bloem Hill Day.hdr', import.meta.url);
const cityYaw = Math.PI * 0.10;
const cityPitch = 0.13;
// The bright patch in the panorama is at about (65%, 46%), from the top left.
const citySunElevation = Math.PI * (0.5 - 0.46);
const citySunAzimuth = Math.PI * 2 * (0.65 - 0.5);
const citySunDirection = new THREE.Vector3(
  Math.cos(citySunAzimuth) * Math.cos(citySunElevation),
  Math.sin(citySunElevation),
  Math.sin(citySunAzimuth) * Math.cos(citySunElevation),
).applyEuler(new THREE.Euler(cityPitch, cityYaw, 0, 'YXZ'));
const dayDirection = new THREE.Vector3(0.55, 0.8, 0.35).normalize();
const lightingPresets = {
  studio: {
    direction: dayDirection, sky: 0xf5f6ff, ground: 0xb9b5ae, sunColor: 0xfff5e9,
    sun: 2, ambient: 1.3, environment: 0.85, background: 1, exposure: 1.1,
  },
  day: {
    direction: dayDirection, sky: 0xe1ebff, ground: 0xa8a18f, sunColor: 0xfff0db,
    sun: 1.2, ambient: 1.4, environment: 0.85, background: 0.95, exposure: 1.1,
  },
  golden: {
    direction: citySunDirection, sky: 0xd0dbff, ground: 0xa89180, sunColor: 0xffad68,
    sun: 2.4, ambient: 1.5, environment: 1.35, background: 1.0, exposure: 1.2,
  },
  dusk: {
    direction: citySunDirection, sky: 0xb6bafa, ground: 0x947e84, sunColor: 0xff9779,
    sun: 0.9, ambient: 1.2, environment: 0.85, background: 0.80, exposure: 1.1, lamps: 0.3,
    grade: ['#a1a2df', '#dfafb2'],
  },
  twilight: {
    direction: dayDirection, sky: 0x94b5ff, ground: 0x7d87ae, sunColor: 0xbac9ff,
    sun: 0.4, ambient: 0.9, environment: 0.60, background: 0.66, exposure: 1.1, lamps: 0.65,
    grade: ['#8fafff', '#939bd8'],
  },
  night: {
    direction: dayDirection, sky: 0x7f9acb, ground: 0x6a7183, sunColor: 0xa4b8df,
    sun: 0.2, ambient: 0.7, environment: 0.40, background: 0.54, exposure: 1.1, lamps: 1,
    grade: ['#536caa', '#45618d'],
  },
};

function preparePanorama(texture, colorSpace) {
  texture.colorSpace = colorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

function gradeCityPanorama(image, grade) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(2048, image.width);
  canvas.height = canvas.width / 2;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const tint = context.createLinearGradient(0, 0, 0, canvas.height);
  tint.addColorStop(0, grade[0]);
  tint.addColorStop(0.47, grade[1]);
  tint.addColorStop(0.58, '#fff');
  context.globalCompositeOperation = 'multiply';
  context.fillStyle = tint;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return preparePanorama(new THREE.CanvasTexture(canvas), THREE.SRGBColorSpace);
}

// The stock AO passes treat a leaf card as a solid polygon in their
// normal/depth buffer. Use the same alpha cutout as the color pass.
function useCutoutNormals(pass, editorOverlays) {
  const masks = new Map();
  if (pass.blendMaterial) {
    // Thin foliage still picks up overly strong cavity shading at close
    // overlaps. The normal buffer's alpha marks those pixels independently.
    const blend = pass.blendMaterial;
    blend.uniforms.tSurfaceNormals = { value: pass.normalRenderTarget.texture };
    blend.fragmentShader = blend.fragmentShader
      .replace('uniform float intensity;', 'uniform float intensity; uniform sampler2D tSurfaceNormals;')
      .replace('texel.rgb, intensity)', 'texel.rgb, intensity * mix(0.25, 1.0, texture2D(tSurfaceNormals, vUv).a))');
  }
  function normalFor(source) {
    if (!source.alphaTest || (!source.map && !source.alphaMap)) return pass.normalMaterial;
    if (masks.has(source)) return masks.get(source).material;
    const material = pass.normalMaterial.clone();
    material.side = source.side;
    material.map = source.map;
    material.alphaMap = source.alphaMap;
    material.alphaTest = source.alphaTest;
    material.opacity = source.opacity;
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_pars_fragment>', `
        #include <normal_pars_fragment>
        #include <map_pars_fragment>
        #include <alphamap_pars_fragment>
        #include <alphatest_pars_fragment>
      `).replace('#include <normal_fragment_begin>', `
        #include <map_fragment>
        #include <alphamap_fragment>
        #include <alphatest_fragment>
        #include <normal_fragment_begin>
      `).replace('packNormalToRGB( normal ), diffuseColor.a', 'packNormalToRGB( normal ), 0.0');
    };
    const release = () => {
      source.removeEventListener('dispose', release);
      masks.delete(source);
      material.dispose();
    };
    masks.set(source, { material, release });
    source.addEventListener('dispose', release);
    return material;
  }
  pass.renderOverride = function (renderer, _override, target, clearColor, clearAlpha) {
    const originalColor = renderer.getClearColor(this.originalClearColor);
    const originalAlpha = renderer.getClearAlpha();
    const originalAutoClear = renderer.autoClear;
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const overlaysVisible = editorOverlays.visible;
    const materials = [];
    try {
      renderer.setRenderTarget(target);
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      // TransformControls needs its original materials during matrix updates.
      editorOverlays.visible = false;
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.clear();
      this.scene.traverseVisible(object => {
        if (!object.isMesh) return;
        const source = object.material;
        materials.push([object, source]);
        object.material = Array.isArray(source) ? source.map(normalFor) : normalFor(source);
      });
      renderer.render(this.scene, this.camera);
    } finally {
      for (const [object, source] of materials) object.material = source;
      editorOverlays.visible = overlaysVisible;
      renderer.shadowMap.autoUpdate = shadowAutoUpdate;
      renderer.autoClear = originalAutoClear;
      renderer.setClearColor(originalColor, originalAlpha);
    }
  };
  const dispose = pass.dispose.bind(pass);
  pass.dispose = () => {
    for (const { release } of masks.values()) release();
    dispose();
  };
  return pass;
}

export function setupGraphics({ renderer, scene, camera, orbit, sun, ambient, editorOverlays, roomEnvironment, notify, resetView, refreshLighting }) {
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
  slider('exposure', value => { renderer.toneMappingExposure = value; });

  let uploadedEnvironment, activeLighting = null;
  const presetTextures = new Map();
  let environmentGeneration = 0;
  $('background').oninput = event => {
    environmentGeneration++;
    scene.background = new THREE.Color(event.target.value);
    $('lighting-preset').value = 'custom';
  };
  function setLightingSlider(id, value) {
    $(id).value = value;
    $(id).dispatchEvent(new Event('input'));
  }
  function setEnvironment(texture, presetName = 'custom') {
    const preset = lightingPresets[presetName];
    const city = preset && presetName !== 'day' && presetName !== 'studio';
    scene.environment = texture;
    scene.background = presetName === 'studio' ? new THREE.Color(0x343840) : texture;
    scene.backgroundRotation.set(city ? cityPitch : 0, city ? cityYaw : presetName === 'day' ? -2.15 : 0, 0);
    scene.environmentRotation.copy(scene.backgroundRotation);
    scene.backgroundIntensity = preset?.background ?? 1;
    activeLighting = preset ?? null;
    ambient.color.setHex(preset?.sky ?? 0xe9f2ff);
    ambient.groundColor.setHex(preset?.ground ?? 0x99a7b5);
    $('lighting-preset').value = presetName;
    if (preset) {
      for (const id of ['exposure', 'environment', 'sun', 'ambient']) setLightingSlider(id, preset[id]);
    }
    refreshLighting();
  }
  async function applyLightingPreset(name, signal) {
    const preset = lightingPresets[name];
    if (!preset) return;
    const generation = ++environmentGeneration;
    try {
      const base = name === 'day' || name === 'studio' ? name : 'golden';
      if (base === 'studio') {
        setEnvironment(roomEnvironment, name);
      } else {
        if (!presetTextures.has(base)) {
          const texture = base === 'day'
            ? preparePanorama(await new RGBELoader().loadAsync(dayPanorama.href), THREE.LinearSRGBColorSpace)
            : preparePanorama(await new THREE.TextureLoader().loadAsync(cityPanorama.href), THREE.SRGBColorSpace);
          if (signal?.aborted || generation !== environmentGeneration) { texture.dispose(); return; }
          presetTextures.set(base, texture);
        }
        if (!presetTextures.has(name)) {
          presetTextures.set(name, gradeCityPanorama(presetTextures.get(base).image, preset.grade));
        }
        setEnvironment(presetTextures.get(name), name);
      }
      uploadedEnvironment?.dispose();
      uploadedEnvironment = null;
      $('env-file').value = '';
    } catch {
      if (!signal?.aborted && generation === environmentGeneration) {
        $('lighting-preset').value = Object.keys(lightingPresets).find(key => lightingPresets[key] === activeLighting) ?? 'custom';
        notify('Could not load the selected lighting preset.', true);
      }
    }
  }
  $('lighting-preset').onchange = event => applyLightingPreset(event.target.value);
  $('city-environment').onclick = () => applyLightingPreset('golden');
  $('env-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    const generation = ++environmentGeneration;
    const url = URL.createObjectURL(file);
    try {
      const hdr = /\.hdr$/i.test(file.name);
      const texture = await (hdr ? new RGBELoader() : new THREE.TextureLoader()).loadAsync(url);
      if (generation !== environmentGeneration) { texture.dispose(); return; }
      setEnvironment(preparePanorama(texture, hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace));
      uploadedEnvironment?.dispose();
      uploadedEnvironment = texture;
    } catch {
      if (generation === environmentGeneration) notify('Could not read the environment image.', true);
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
      ssr = new MaterialReflectionPass({ renderer, scene, camera, width, height, editorOverlays });
      composer.addPass(ssr);
    } else composer.addPass(new RenderPass(scene, camera));
    if ($('ssao').checked) {
      ssao = useCutoutNormals(new SSAOPass(scene, camera, width, height), editorOverlays);
      ssao.kernelRadius = 16;
      composer.addPass(ssao);
    }
    if ($('gtao').checked) composer.addPass(useCutoutNormals(new GTAOPass(scene, camera, width, height), editorOverlays));
    composer.addPass(new OutputPass());
    projection.elements.fill(0);
  }
  for (const id of ['ssao', 'gtao', 'ssr']) $(id).onchange = configureEffects;
  configureEffects();
  return {
    applyLightingPreset,
    get lighting() { return activeLighting; },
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
      environmentGeneration++;
      for (const texture of presetTextures.values()) texture.dispose();
      uploadedEnvironment?.dispose();
      for (const entry of lights.values()) releaseLight(entry);
      disposeEffects();
    },
  };
}
