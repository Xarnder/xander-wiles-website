import { Color, MeshBasicMaterial } from 'three';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';

function createReflectionMask(source) {
  const material = new MeshBasicMaterial({
    side: source.side,
    visible: source.visible && source.depthWrite,
    map: source.map ?? null,
    alphaMap: source.alphaMap ?? null,
    alphaTest: source.alphaTest,
    alphaHash: source.alphaHash,
    vertexColors: source.vertexColors,
    opacity: source.opacity,
    aoMap: source.roughnessMap ?? null,
    specularMap: source.metalnessMap ?? null,
    toneMapped: false,
    fog: false,
  });
  // Basic materials already support the UV transforms for these two map slots.
  // The mask samples the original glTF roughness (green) and metalness (blue).
  material.color.setRGB(source.roughness ?? 1, source.metalness ?? 0, 0);
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
        float roughness = diffuse.r;
        float metalness = diffuse.g;
        #ifdef USE_AOMAP
          roughness *= texture2D(aoMap, vAoMapUv).g;
        #endif
        #ifdef USE_SPECULARMAP
          metalness *= texture2D(specularMap, vSpecularMapUv).b;
        #endif
        float clarity = 1.0 - smoothstep(0.10, 0.75, roughness);
        float strength = clarity * clarity * mix(0.16, 1.0, metalness) * diffuseColor.a;
        gl_FragColor = vec4(strength, 0.0, 0.0, 1.0);
      `,
    );
  };
  return material;
}

export class MaterialReflectionPass extends SSRPass {
  constructor({ editorOverlays, ...options }) {
    super({ ...options, selects: [] });
    this.editorOverlays = editorOverlays;
    this.masks = new Map();
    this.ssrMaterial.fragmentShader = this.ssrMaterial.fragmentShader
      .replace('float metalness=texture2D(tMetalness,vUv).r;', `
        gl_FragColor = vec4(0.0);
        float metalness=texture2D(tMetalness,vUv).r;
      `)
      .replace('float op=opacity;', 'float op=opacity * metalness;')
      .replace('op=opacity*attenuation;', 'op*=attenuation;');
    this.opacity = 0.65;
  }

  maskFor(source) {
    if (!this.masks.has(source)) {
      const mask = createReflectionMask(source);
      const release = () => {
        source.removeEventListener('dispose', release);
        this.masks.delete(source);
        mask.dispose();
      };
      this.masks.set(source, { mask, release });
      source.addEventListener('dispose', release);
    }
    return this.masks.get(source).mask;
  }

  // SSRPass calls this hook to populate its selection mask. Use continuous
  // reflectivity per material slot instead of the add-on's binary object mask.
  renderMetalness(renderer, _overrideMaterial, target) {
    const scene = this.scene;
    const background = scene.background;
    const autoClear = renderer.autoClear;
    const clearColor = renderer.getClearColor(new Color());
    const clearAlpha = renderer.getClearAlpha();
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const overlaysVisible = this.editorOverlays.visible;
    const originalMaterials = [];
    try {
      scene.background = null;
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      this.editorOverlays.visible = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      scene.traverseVisible(object => {
        if (!object.material) return;
        const material = object.material;
        originalMaterials.push([object, material]);
        object.material = Array.isArray(material)
          ? material.map(slot => this.maskFor(slot))
          : this.maskFor(material);
      });
      renderer.render(scene, this.camera);
    } finally {
      for (const [object, material] of originalMaterials) object.material = material;
      this.editorOverlays.visible = overlaysVisible;
      scene.background = background;
      renderer.shadowMap.autoUpdate = shadowAutoUpdate;
      renderer.autoClear = autoClear;
      renderer.setClearColor(clearColor, clearAlpha);
    }
  }

  dispose() {
    for (const { release } of this.masks.values()) release();
    this.ssrMaterial.dispose();
    super.dispose();
  }
}
