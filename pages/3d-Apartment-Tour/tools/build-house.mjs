// Run with Node 22 and Forest Drift's npm dependencies installed.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { fitWoodUV, generateWoodSurface } from './wood-surfaces.mjs';

const [, , source, file = 'small-house'] = process.argv;
const sceneNames = { 'small-house': 'Small House Version 3', 'flat-11': 'Flat 11' };
const sceneName = sceneNames[file];
if (!source || !sceneName) throw new Error('Usage: node tools/build-house.mjs <export directory> [small-house|flat-11]');
const forest = new URL('../../Forest-Drift/', import.meta.url);
const require = createRequire(new URL('package.json', forest));
const { createServer } = await import(require.resolve('vite'));
const server = await createServer({
  root: fileURLToPath(forest),
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
const modulePath = '/src/lib/game/materials/';
const { generateMaterialMaps } = await server.ssrLoadModule(modulePath + 'generateMaterialMaps.ts');
const { resolveMaterialRecipe } = await server.ssrLoadModule(modulePath + 'materialPresets.ts');
const { SurfaceCanvas, finalizeSurface } = await server.ssrLoadModule(modulePath + 'SurfaceCanvas.ts');
const { gradientNoise, hash01 } = await server.ssrLoadModule(modulePath + 'noise/tileableNoise.ts');
await server.close();

// Slot name, Forest Drift surface, sRGB tint, roughness, metalness, opacity.
const finishes = {
  'Chrome Metal': ['metal', 'dddddf', 0.13, 1],
  'Rough Chrome': ['metal', 'bcbfc2', 0.37, 1],
  'Metal  Dark Grey': ['metal', '474949', 0.46, 0.9],
  'Rough Metal Grey': ['metal', '969999', 0.55, 0.9],
  'Shiny Metal': ['metal', 'c1c5c8', 0.22, 1],
  'Gold Shiny Metal': ['metal', 'e1b967', 0.21, 1],
  Mirror: ['glass', 'f4f6f7', 0.025, 1],
  Glass: ['glass', 'd9ebee', 0.08, 0.1, 0.19],
  Water: ['glass', '9fcfd4', 0.09, 0.12, 0.46],
  'Monitor Screen': ['glass', '222934', 0.18, 0.22],
  'Stova Top': ['glass', '242525', 0.14, 0.2],
  'Glossy Black': ['glass', '272729', 0.22, 0.06],
  'Glossy Grey': ['glass', '929598', 0.23, 0.06],
  'White Cermamic': ['glass', 'f4f0e8', 0.19, 0.04],
  'Computer Case': ['metal', '33373a', 0.59, 0.65],
  'Plastic Black': ['glass', '303134', 0.58],
  'Plastic Grey': ['glass', '83868a', 0.56],
  'Plastic Red': ['glass', 'bb423c', 0.5],
  'Plastic White': ['glass', 'eceae4', 0.55],
  'Red Fabric': ['fabric', 'a04443', 0.94],
  'Seat Fabric': ['fabric', '646968', 0.93],
  'Tan Carpet Fabric': ['carpet', 'b79d78', 0.99],
  'Weave chair': ['fabric', 'aa8d66', 0.92],
  'Whte Fabric': ['fabric', 'ebe6da', 0.96],
  Wall: ['plaster', 'e6dfd0', 0.93],
  Roof: ['slate', '54575a', 0.88],
  'Outside Ground': ['grass', '879564', 0.97],
  'Klinker Forest Green Tiles': ['paving', '46685b', 0.62],
  'Dark Amber Wood Planks': ['planks', '98663d', 0.64],
  'White Wood Painted': ['timber', 'e4dfd3', 0.66],
  Wood: ['timber', 'b18a63', 0.67],
  'Wood Slats': ['planks', 'ae835c', 0.7],
  'Wood Slats 2': ['planks', '916e4f', 0.7],
  'Warm plaster': ['plaster', 'e7dfd0', 0.92],
  'Oak slat flooring': ['planks', 'ab8460', 0.66],
  'Kitchen and bath': ['paving', 'aaa9a2', 0.79],
  'Door leaf | oak': ['timber', 'b28b60', 0.63],
  'Furniture | light oak': ['timber', 'c0a174', 0.64],
  'Furniture | sage': ['fabric', '849276', 0.93],
  'Furniture | linen': ['fabric', 'ddd3bf', 0.96],
  'Furniture | graphite': ['fabric', '454643', 0.94],
  'Cabinet fronts': ['plaster', 'c4c7bc', 0.76],
  Worktop: ['granite', '66676a', 0.29],
  'Kitchen worktop | granite': ['granite', '606064', 0.28],
  'Sanitary porcelain': ['glass', 'f7f5ef', 0.22, 0.03],
  'Brushed steel': ['metal', 'b1b5b7', 0.36, 0.88],
  'Boiler casing': ['glass', 'eae8e4', 0.49],
  'Hob glass': ['glass', '23262a', 0.14, 0.12],
  'Window | satin anthracite aluminium': ['metal', '434d54', 0.32, 0.55],
  'Window | clear insulating glass': ['glass', 'e1edf1', 0.055, 0.07, 0.18],
  'Warm limestone': ['granite', 'c6b49f', 0.52],
  'Smoked walnut': ['timber', '694c3a', 0.43],
  'Oatmeal upholstery': ['fabric', 'b5a594', 0.89],
  'Ebony feet': ['timber', '302823', 0.78],
  Recess: ['glass', '30221c', 0.35],
  'Ivory satin lacquer': ['glass', 'eee9df', 0.3],
  'Recessed grip': ['glass', '9d9182', 0.35],
  'Satin alloy': ['metal', '969ca1', 0.29, 0.82],
  'Snow laminate': ['glass', 'edece8', 0.5],
  'Grip rubber': ['glass', '050405', 0.72],
  'Flush hinge': ['metal', 'd4d6d6', 0.5, 0.5],
  'Pebble grey': ['metal', '63675c', 0.5],
  'Chalk white': ['metal', 'e3e0d1', 0.5],
  Gasket: ['glass', '050606', 0.72],
  'Handle satin': ['metal', 'adb0a8', 0.5, 0.55],
  'Atlas charcoal': ['glass', '0a0a0c', 0.5],
  'Atlas silver': ['metal', 'a3a8b0', 0.23, 0.86],
  'Atlas tyre': ['glass', '040405', 0.72],
  'Atlas seat': ['fabric', '1b1c1f', 0.92],
  'Atlas weave': ['fabric', '24262a', 0.86, 0, 0.65],
  'Pearl ash desk': ['painted-timber', 'ebe8e3', 0.5],
  'White steel': ['metal', 'cfd1d6', 0.5, 0.32],
  'Desk fasteners': ['metal', '616366', 0.5, 0.72],
  'Satin chalk': ['painted-timber', 'e5e2da', 0.48],
  'Chalk casing': ['painted-timber', 'eae6da', 0.54],
  'Ivory inset': ['painted-timber', 'd3ccc0', 0.55],
  'Shadow line': ['glass', '504940', 0.72],
  'Black lever': ['metal', '191817', 0.34, 0.65],
  Latch: ['metal', '6b6d72', 0.32, 0.9],
  'Snow lacquer': ['glass', 'e7e3e0', 0.31],
  'Wardrobe interior': ['timber', 'b9b6ae', 0.65],
  'Pearl aluminium': ['metal', 'c0beb9', 0.37, 0.8],
  Linen: ['fabric', '575553', 0.94],
  Slate: ['fabric', '2d2c2f', 0.92],
  Cloud: ['fabric', 'f2efe7', 0.96],
  Steel: ['metal', '171719', 0.42, 0.78],
  Ash: ['timber', '634b39', 0.55],
  Porcelain: ['glass', 'e0e0e2', 0.26],
  Nickel: ['metal', 'a4a7ae', 0.32, 0.9],
  Canvas: ['fabric', 'aeaca4', 0.95],
  Bolt: ['metal', '141414', 0.4, 0.9],
  'TV screen | black glass': ['glass', '08090b', 0.15, 0.08],
  'TV stand | satin black': ['metal', '191a1c', 0.42, 0.32],
  'Black enamel': ['metal', '191918', 0.28, 0.35],
  Main: ['plaster', 'e9e7df', 0.8],
  Material: ['metal', '8b8e91', 0.48, 0.6],
};

const flatFinishAliases = {
  'Steel.001': 'Steel',
  'Natural oak 160': 'Furniture | light oak',
  'Glazed ceramic': 'Sanitary porcelain',
  'Polished chrome': 'Chrome Metal',
  'Bath screen': 'Window | clear insulating glass',
  'Silver mirror': 'Mirror',
  'Ceramic hob': 'Hob glass',
  'Brushed steel.001': 'Brushed steel',
  'Pale quartz': 'Worktop',
};

const doc = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [
    {
      name: sceneName,
      children: [],
      extras: { apartment_tour: { kind: 'scene', schemaVersion: 1, coordinateSystem: 'glTF_Y_UP' } },
    },
  ],
  meshes: [],
  materials: [],
  textures: [],
  images: [],
  accessors: [],
  bufferViews: [],
  buffers: [],
};
const chunks = [],
  views = new Map(),
  surfaces = new Map(),
  slots = new Map();
let length = 0;
function append(data, extra = {}) {
  const index = doc.bufferViews.length;
  doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length, ...extra });
  const pad = (4 - (data.length % 4)) % 4;
  chunks.push(data, Buffer.alloc(pad));
  length += data.length + pad;
  return index;
}
function uint32(number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(number);
  return bytes;
}
function png(size, rgba) {
  const header = Buffer.concat([uint32(size), uint32(size), Buffer.from([8, 6, 0, 0, 0])]);
  const rows = Buffer.alloc(size * (1 + 4 * size));
  for (let y = 0; y < size; y++)
    rows.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * (1 + 4 * size) + 1);
  function chunk(name, data) {
    const body = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
// Bake periodic noise at several physical scales into one colour/normal pair.
function generateCarpet() {
  const canvas = new SurfaceCanvas(512, 0.512, 0.512);
  for (let y = 0; y < canvas.size; y++) {
    const v = (y + 0.5) / canvas.size;
    for (let x = 0; x < canvas.size; x++) {
      const u = (x + 0.5) / canvas.size;
      const nap = gradientNoise(u * 2, v * 3, 2, 3, 7141);
      const clump = gradientNoise(u * 13, v * 9, 13, 9, 357);
      // Bend the fine pile along the larger patches of nap to break up straight rows.
      const tuft = gradientNoise(u * 119 + clump, v * 137 + nap, 119, 137, 820);
      const yarn = gradientNoise(u * 213 + tuft, v * 85 + clump, 213, 85, 532);
      const fuzz = hash01(x, y, 162) - 0.5;
      const i = y * canvas.size + x;
      const shade = 0.72 + nap * 0.028 + clump * 0.055 + tuft * 0.095 + yarn * 0.045 + fuzz * 0.045;
      canvas.setColor(i, [shade, shade, shade]);
      canvas.height[i] = clump * 0.0008 + tuft * 0.00065 + yarn * 0.0003 + fuzz * 0.00015;
      canvas.roughness[i] = 0.99;
    }
  }
  return finalizeSurface(canvas, { normalStrength: 0.7, ormSize: 32 });
}

function generateGranite() {
  const canvas = new SurfaceCanvas(1024, 8, 6);
  const seed = file === 'flat-11' ? 19273 : 81029;
  for (let y = 0; y < canvas.size; y++) {
    for (let x = 0; x < canvas.size; x++) {
      const u = x * canvas.tileWidth / canvas.size;
      const v = y * canvas.tileHeight / canvas.size;
      const cloud = gradientNoise(u * 2.7, v * 3.1, 4096, 4096, seed);
      const feldspar = gradientNoise(u * 27, v * 34, 4096, 4096, seed + 31);
      const quartz = Math.max(0, gradientNoise(u * 61, v * 57, 4096, 4096, seed + 17) - 0.13);
      const grain = hash01(x, y, seed + 12);
      const mica = grain > 0.91 ? 0.12 : grain < 0.12 ? -0.16 : 0;
      const shade = 0.71 + cloud * 0.065 + feldspar * 0.16 + quartz * 0.32 + mica;
      const i = y * canvas.size + x;
      canvas.setColor(i, [shade, shade, shade]);
      canvas.height[i] = feldspar * 0.00010 + quartz * 0.00005;
      canvas.roughness[i] = 0.29;
    }
  }
  return finalizeSurface(canvas, { normalStrength: 0.7, ormSize: 32 });
}

function surface(type) {
  if (surfaces.has(type)) return surfaces.get(type);
  let maps;
  if (type === 'timber' || type === 'painted-timber' || type === 'planks') {
    maps = generateWoodSurface(type, file, { SurfaceCanvas, finalizeSurface, gradientNoise, hash01 });
  } else if (type === 'carpet') {
    maps = generateCarpet();
  } else if (type === 'granite') {
    maps = generateGranite();
  } else {
    maps = generateMaterialMaps(
          resolveMaterialRecipe(
            type,
            {
              variant: type === 'paving' ? 'setts' : undefined,
              // Sixteen threads across a 32 mm repeat gives a 2 mm weave.
              scale: type === 'fabric' ? 0.256 : 1,
            },
            'medium',
          ),
        );
  }
  const { size, albedo, normal } = maps;
  // Keep the generator's tonal detail and tint each shared tile with the house palette.
  let total = 0;
  for (let i = 0; i < albedo.length; i += 4) total += albedo[i + 1];
  const mean = total / (size * size);
  for (let i = 0; i < albedo.length; i += 4)
    albedo.fill(Math.min(255, (220 * albedo[i + 1]) / mean), i, i + 3);
  function texture(pixels) {
    const image = doc.images.push({ bufferView: append(png(size, pixels)), mimeType: 'image/png' }) - 1;
    return { index: doc.textures.push({ source: image }) - 1 };
  }
  const result = {
    map: texture(albedo),
    normal: texture(normal),
    width: maps.tileWidth,
    height: maps.tileHeight,
  };
  surfaces.set(type, result);
  return result;
}
function material(name) {
  if (slots.has(name)) return slots.get(name);
  const [type, hex, roughnessFactor, metallicFactor = 0, alpha = 1] = finishes[name.replace(/^Xander /, '')];
  const tile = surface(type);
  const rgb = hex
    .match(/../g)
    .map((byte) => Number.parseInt(byte, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const material = {
    name,
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [...rgb, alpha],
      baseColorTexture: tile.map,
      roughnessFactor,
      metallicFactor,
    },
    normalTexture: { ...tile.normal, scale: type === 'glass' ? 0.035 : type === 'granite' ? 0.3 : 0.65 },
  };
  if (alpha < 1) material.alphaMode = 'BLEND';
  const index = doc.materials.push(material) - 1;
  slots.set(name, index);
  return index;
}
const files = (await readdir(source)).filter((f) => f.endsWith('.glb')).sort();
if (!files.length) throw new Error('The export directory contains no GLB files.');
for (const inputFile of files) {
  const bytes = await readFile(join(source, inputFile));
  const end = 20 + bytes.readUInt32LE(12);
  const input = JSON.parse(bytes.subarray(20, end));
  const binary = bytes.subarray(end + 8);
  const accessors = new Map();
  function accessor(index) {
    if (accessors.has(index)) return accessors.get(index);
    const a = input.accessors[index];
    const { byteOffset = 0, byteLength, buffer, ...extra } = input.bufferViews[a.bufferView];
    const data = binary.subarray(byteOffset, byteOffset + byteLength);
    const key = JSON.stringify(extra) + ':' + data.toString('base64');
    if (!views.has(key)) views.set(key, append(data, extra));
    const output = doc.accessors.push({ ...a, bufferView: views.get(key) }) - 1;
    accessors.set(index, output);
    return output;
  }
  const [node] = input.nodes;
  const { objectName, scenePosition } = node.extras.batch_glb;
  const mesh = input.meshes[node.mesh];
  function vector(a, i) {
    const view = input.bufferViews[a.bufferView];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (view.byteStride ?? 12);
    return [0, 4, 8].map((offset) => binary.readFloatLE(start + offset));
  }
  function buildPrimitive(p, name, sceneIndices) {
    const attributes = {};
    const finish = finishes[name.replace(/^Xander /, '')];
    if (!finish) throw new Error(`Add a finish for material “${name}” in ${inputFile} before rebuilding.`);
    const type = finish[0];
    const flat = file === 'flat-11';
    const scaleAuthoredUV = type === 'fabric' || type === 'timber';
    const tiled = scaleAuthoredUV || type === 'painted-timber' || (flat && p.attributes.TEXCOORD_0 === undefined) ||
      ['grass', 'slate', 'plaster', 'planks', 'paving', 'carpet', 'granite'].includes(type);
    for (const key of tiled ? ['POSITION', 'NORMAL'] : ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
      if (p.attributes[key] !== undefined) attributes[key] = accessor(p.attributes[key]);
    }
    if (tiled) {
      const tile = surface(type);
      const position = input.accessors[p.attributes.POSITION];
      const normal = input.accessors[p.attributes.NORMAL];
      const uv = Buffer.alloc(position.count * 8);
      // Keep authored seams and grain on curved surfaces. Convert the authored
      // UVs to metres using the area of the same triangles in mesh and UV space.
      let metresPerUV = 0;
      const authoredUV = input.accessors[p.attributes.TEXCOORD_0];
      function readUV(i) {
        const view = input.bufferViews[authoredUV.bufferView];
        const start = (view.byteOffset ?? 0) + (authoredUV.byteOffset ?? 0) + i * (view.byteStride ?? 8);
        return [binary.readFloatLE(start), binary.readFloatLE(start + 4)];
      }
      if (scaleAuthoredUV && authoredUV) {
        const indices = input.accessors[p.indices];
        const base = (input.bufferViews[indices.bufferView].byteOffset ?? 0) + (indices.byteOffset ?? 0);
        const stride = { 5121: 1, 5123: 2, 5125: 4 }[indices.componentType];
        let meshArea = 0,
          uvArea = 0;
        for (let i = 0; i < indices.count; i += 3) {
          const corners = [0, 1, 2].map((j) => binary.readUIntLE(base + (i + j) * stride, stride));
          const [a, b, c] = corners.map((j) => vector(position, j));
          const [d, e, f] = corners.map(readUV);
          const area = Math.abs((e[0] - d[0]) * (f[1] - d[1]) - (e[1] - d[1]) * (f[0] - d[0]));
          if (!area) continue;
          const [x, y, z] = b.map((v, k) => v - a[k]);
          const [u, v, w] = c.map((n, k) => n - a[k]);
          meshArea += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u);
          uvArea += area;
        }
        if (uvArea > 0) metresPerUV = Math.sqrt(meshArea / uvArea);
      }
      for (let i = 0; i < position.count; i++) {
        let u, v;
        if (type === 'granite') {
          const [x, y, z] = vector(position, i).map((value, axis) => value + scenePosition[axis]);
          // Oblique projection keeps the texture continuous around slab edges
          // and across separate worktop meshes surrounding the sink.
          u = x + 0.32 * y + (flat ? 0.8 : 3.25);
          v = z + 0.65 * y + 3.5;
        } else if (metresPerUV) {
          [u, v] = readUV(i).map((value) => value * metresPerUV);
        } else {
          let [x, y, z] = vector(position, i);
          const [nx, ny, nz] = vector(normal, i).map(Math.abs);
          const horizontal = ny >= Math.max(nx, nz);
          if (type === 'planks') {
            // The same plank runs through adjoining floors in world space.
            x += scenePosition[0];
            y += scenePosition[1];
            z += scenePosition[2];
          }
          u = horizontal || nz >= nx ? x : z;
          v = horizontal ? z : -y;
          // The wood generator runs grain along U. Keep it upright on both
          // sides of every painted door and frame, regardless of authored UVs.
          // Both desktops run lengthwise along Z, including their long edges.
          if (name === 'Pearl ash desk') {
            if (horizontal) [u, v] = [z, x];
          } else if (type === 'painted-timber' && !horizontal) [u, v] = [y, u];
          if (type === 'planks') {
            u += tile.width * 0.42;
            v += tile.height * 0.59;
          }
        }
        uv.writeFloatLE(u / tile.width, i * 8);
        uv.writeFloatLE(v / tile.height, i * 8 + 4);
      }
      if (type === 'timber' || type === 'painted-timber') fitWoodUV(uv, doc.nodes.length * 31 + p.material, hash01);
      attributes.TEXCOORD_0 =
        doc.accessors.push({
          bufferView: append(uv, { target: 34962 }),
          componentType: 5126,
          count: position.count,
          type: 'VEC2',
        }) - 1;
    }
    return { attributes, indices: sceneIndices ?? accessor(p.indices), material: material(name) };
  }
  const primitives = mesh.primitives.flatMap((p) => {
    const sourceName = input.materials?.[p.material]?.name ?? 'Xander Wall';
    // Kitchen and Bathroom share a source slot, but only Kitchen gets oak.
    const flatOakFloor = file === 'flat-11' && (
      sourceName === 'Main room' || sourceName === 'Hall and stores' ||
      (sourceName === 'Kitchen and bath' && objectName === 'Kitchen')
    );
    let name = sourceName;
    if (flatOakFloor) name = 'Oak slat flooring';
    else if (file === 'flat-11' && Object.hasOwn(flatFinishAliases, sourceName)) name = flatFinishAliases[sourceName];
    const tv = file === 'flat-11' && objectName === 'Cube.003';
    const stand = 'TV stand | satin black';
    if (tv && sourceName === 'Material') return [buildPrimitive(p, stand)];
    const counter = file === 'small-house' && objectName === 'Cube.005' && name === 'Xander Plastic Grey';
    if (!counter && !(tv && sourceName === 'Main')) return [buildPrimitive(p, name)];

    // Both models share a material slot across parts with different finishes.
    const positions = input.accessors[p.attributes.POSITION];
    const indices = input.accessors[p.indices];
    const base = (input.bufferViews[indices.bufferView].byteOffset ?? 0) + (indices.byteOffset ?? 0);
    const stride = { 5121: 1, 5123: 2, 5125: 4 }[indices.componentType];
    const selected = [], surrounding = [];
    for (let i = 0; i < indices.count; i += 3) {
      const corners = [0, 1, 2].map(j => binary.readUIntLE(base + (i + j) * stride, stride));
      const separate = corners.every(index => {
        // The glass sits 5 mm behind the bezel at local Z = ±68.4 mm, depending on orientation.
        if (tv) {
          const [, y, z] = vector(positions, index);
          return y > 0.82 && Math.abs(Math.abs(z) - 0.0684) < 0.001;
        }
        const [x, y, z] = vector(positions, index).map((value, axis) => value + scenePosition[axis]);
        return x >= -2.401 && x <= 2.401 && y >= 1.099 && y <= 1.151 && z >= -3.001 && z <= -2.329;
      });
      (separate ? selected : surrounding).push(...corners);
    }
    if (!selected.length || !surrounding.length) throw new Error(`Could not separate material regions in ${inputFile}.`);
    function indexAccessor(values) {
      const data = Buffer.alloc(values.length * stride);
      values.forEach((value, i) => data.writeUIntLE(value, i * stride, stride));
      return doc.accessors.push({
        bufferView: append(data, { target: 34963 }),
        componentType: indices.componentType, count: values.length, type: 'SCALAR',
      }) - 1;
    }
    return [
      buildPrimitive(p, tv ? stand : name, indexAccessor(surrounding)),
      buildPrimitive(p, tv ? 'TV screen | black glass' : 'Kitchen worktop | granite', indexAccessor(selected)),
    ];
  });
  const meshIndex = doc.meshes.push({ primitives }) - 1;
  let translation = scenePosition;
  let pivotMode = node.extras.batch_glb.pivotMode;
  let content = { mesh: meshIndex };
  if (file === 'flat-11' && scenePosition.every(value => value === 0)) {
    const positions = mesh.primitives.map(p => input.accessors[p.attributes.POSITION]);
    const low = [0, 1, 2].map(axis => Math.min(...positions.map(a => a.min[axis])));
    const high = [0, 1, 2].map(axis => Math.max(...positions.map(a => a.max[axis])));
    // Keep authored pivots on the object, including hinge pivots. Recenter only
    // exports anchored to the apartment origin well away from their geometry.
    if (Math.hypot(...low.map((value, axis) => Math.max(value, -high[axis], 0))) > 0.2) {
      translation = low.map((value, axis) => (value + high[axis]) / 2);
      pivotMode = 'GEOMETRY';
      const child = doc.nodes.push({ mesh: meshIndex, translation: translation.map(value => -value) }) - 1;
      content = { children: [child] };
    }
  }
  const idx =
    doc.nodes.push({
      name: objectName,
      translation,
      ...content,
      extras: {
        apartment_tour: {
          schemaVersion: 1,
          kind: 'object',
          objectName,
          visible: true,
          pivotMode,
          exteriorGround: input.materials?.every((m) => m.name === 'Xander Outside Ground') ?? false,
        },
      },
    }) - 1;
  doc.nodes[0].children.push(idx);
}
doc.buffers.push({ byteLength: length });
const json = Buffer.from(JSON.stringify(doc));
const jsonSize = Math.ceil(json.length / 4) * 4;
const header = Buffer.alloc(20);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + jsonSize + length, 8);
header.writeUInt32LE(jsonSize, 12);
header.write('JSON', 16);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(length);
binHeader.write('BIN', 4);
await writeFile(
  new URL(`../${file}.glb`, import.meta.url),
  Buffer.concat([header, json, Buffer.alloc(jsonSize - json.length, 32), binHeader, ...chunks]),
);
