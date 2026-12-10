// Run with Node 22 and Forest Drift's npm dependencies installed.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const source = process.argv[2];
if (!source) throw new Error('Pass the Small House Version 3 export directory.');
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
  'Computer Case': ['metal', '33373a', 0.48, 0.65],
  'Plastic Black': ['glass', '303134', 0.49],
  'Plastic Grey': ['glass', '83868a', 0.48],
  'Plastic Red': ['glass', 'bb423c', 0.43],
  'Plastic White': ['glass', 'eceae4', 0.47],
  'Red Fabric': ['fabric', 'a04443', 0.94],
  'Seat Fabric': ['fabric', '646968', 0.93],
  'Tan Carpet Fabric': ['carpet', 'b79d78', 0.99],
  'Weave chair': ['fabric', 'aa8d66', 0.92],
  'Whte Fabric': ['fabric', 'ebe6da', 0.96],
  Wall: ['plaster', 'e6dfd0', 0.89],
  Roof: ['slate', '54575a', 0.82],
  'Outside Ground': ['grass', '879564', 0.97],
  'Klinker Forest Green Tiles': ['paving', '46685b', 0.44],
  'Dark Amber Wood Planks': ['planks', '98663d', 0.55],
  'White Wood Painted': ['timber', 'e4dfd3', 0.53],
  Wood: ['timber', 'b18a63', 0.56],
  'Wood Slats': ['planks', 'ae835c', 0.58],
  'Wood Slats 2': ['planks', '916e4f', 0.58],
};

const doc = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [
    {
      name: 'Small House Version 3',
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

function surface(type) {
  if (surfaces.has(type)) return surfaces.get(type);
  const maps =
    type === 'carpet'
      ? generateCarpet()
      : generateMaterialMaps(
          resolveMaterialRecipe(
            type === 'planks' ? 'timber' : type,
            {
              planks: type === 'planks',
              variant: type === 'paving' ? 'setts' : undefined,
              // Sixteen threads across a 32 mm repeat gives a 2 mm weave.
              scale: type === 'fabric' ? 0.256 : 1,
            },
            'medium',
          ),
        );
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
    normalTexture: { ...tile.normal, scale: type === 'glass' ? 0.035 : 0.65 },
  };
  if (alpha < 1) material.alphaMode = 'BLEND';
  const index = doc.materials.push(material) - 1;
  slots.set(name, index);
  return index;
}
const files = (await readdir(source)).filter((f) => f.endsWith('.glb')).sort();
if (!files.length) throw new Error('The export directory contains no GLB files.');
for (const file of files) {
  const bytes = await readFile(join(source, file));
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
  const primitives = mesh.primitives.map((p) => {
    const attributes = {};
    const name = input.materials?.[p.material]?.name ?? 'Xander Wall';
    const finish = finishes[name.replace(/^Xander /, '')];
    if (!finish) throw new Error(`Add a finish for material “${name}” in ${file} before rebuilding.`);
    const type = finish[0];
    const tiled = ['grass', 'slate', 'plaster', 'planks', 'paving', 'carpet', 'fabric'].includes(type);
    for (const key of tiled ? ['POSITION', 'NORMAL'] : ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
      if (p.attributes[key] !== undefined) attributes[key] = accessor(p.attributes[key]);
    }
    if (tiled) {
      const tile = surface(type);
      const position = input.accessors[p.attributes.POSITION];
      const normal = input.accessors[p.attributes.NORMAL];
      function vector(a, i) {
        const view = input.bufferViews[a.bufferView];
        const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (view.byteStride ?? 12);
        return [0, 4, 8].map((offset) => binary.readFloatLE(start + offset));
      }
      const uv = Buffer.alloc(position.count * 8);
      // Keep cloth UV seams and grain on curved surfaces. Convert the authored
      // UVs to metres using the area of the same triangles in mesh and UV space.
      let metresPerUV = 0;
      const clothUV = input.accessors[p.attributes.TEXCOORD_0];
      function readUV(i) {
        const view = input.bufferViews[clothUV.bufferView];
        const start = (view.byteOffset ?? 0) + (clothUV.byteOffset ?? 0) + i * (view.byteStride ?? 8);
        return [binary.readFloatLE(start), binary.readFloatLE(start + 4)];
      }
      if (type === 'fabric' && clothUV) {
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
        if (metresPerUV) {
          [u, v] = readUV(i).map((value) => value * metresPerUV);
        } else {
          const [x, y, z] = vector(position, i);
          const [nx, ny, nz] = vector(normal, i).map(Math.abs);
          const horizontal = ny >= Math.max(nx, nz);
          u = horizontal || nz >= nx ? x : z;
          v = horizontal ? z : -y;
        }
        uv.writeFloatLE(u / tile.width, i * 8);
        uv.writeFloatLE(v / tile.height, i * 8 + 4);
      }
      attributes.TEXCOORD_0 =
        doc.accessors.push({
          bufferView: append(uv, { target: 34962 }),
          componentType: 5126,
          count: position.count,
          type: 'VEC2',
        }) - 1;
    }
    return { attributes, indices: accessor(p.indices), material: material(name) };
  });
  const idx =
    doc.nodes.push({
      name: objectName,
      translation: scenePosition,
      mesh: doc.meshes.push({ primitives }) - 1,
      extras: {
        apartment_tour: {
          schemaVersion: 1,
          kind: 'object',
          objectName,
          visible: true,
          pivotMode: node.extras.batch_glb.pivotMode,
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
  new URL('../small-house.glb', import.meta.url),
  Buffer.concat([header, json, Buffer.alloc(jsonSize - json.length, 32), binHeader, ...chunks]),
);
