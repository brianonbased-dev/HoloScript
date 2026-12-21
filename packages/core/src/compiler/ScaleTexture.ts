/**
 * Procedural scale textures (hexagonal dragon-scale pattern and its normal map) as raw pixel data.
 *
 * Moved verbatim out of GLTFPipeline.ts (2026-12-21) so a browser can use them without the glTF
 * pipeline, which pulls in Node-only modules. GLTFPipeline imports and re-exports them unchanged.
 */

/**
 * Generate a hexagonal dragon-scale pattern as RGBA pixel data.
 * Each scale is a rounded hexagon cell with a dark border and lighter center.
 */
export function generateScaleTexture(
  size: number = 512,
  baseColor: [number, number, number] = [30, 15, 61], // #1e0f3d
  borderColor: [number, number, number] = [20, 12, 40], // softer — less contrast
  highlightColor: [number, number, number] = [70, 50, 120]
): Uint8Array {
  const data = new Uint8Array(size * size * 4);

  const scaleSize = size / 16;
  const hexH = scaleSize;
  const hexW = scaleSize * Math.sqrt(3);

  // Simple hash for per-scale color jitter
  function scaleHash(row: number, col: number): number {
    let h = (row * 73856093) ^ (col * 19349663);
    h = ((h >> 16) ^ h) * 0x45d9f3b;
    h = ((h >> 16) ^ h) * 0x45d9f3b;
    return ((h >> 16) ^ h) & 0xff;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / (hexH * 0.75));
      const isOddRow = row % 2 === 1;
      const xOff = isOddRow ? hexW * 0.5 : 0;
      const col = Math.floor((x + xOff) / hexW);

      const cx = col * hexW - xOff + hexW * 0.5;
      const cy = row * hexH * 0.75 + hexH * 0.5;

      const dx = (x - cx) / (hexW * 0.5);
      const dy = (y - cy) / (hexH * 0.5);

      const q = Math.abs(dx);
      const r = Math.abs(dy);
      const hexDist = Math.max(q, (q + r * Math.sqrt(3)) / 2);

      // Per-scale color variation: wider jitter range for organic feel
      const jitter = (scaleHash(row, col) / 255 - 0.5) * 40;
      const jR = Math.round(jitter * 0.4);
      const jG = Math.round(jitter * 0.3);
      const jB = Math.round(jitter * 0.6);

      const idx = (y * size + x) * 4;

      if (hexDist > 0.94) {
        // Narrow groove — thin line between scales, not a thick border
        data[idx] = Math.max(0, borderColor[0] + jR);
        data[idx + 1] = Math.max(0, borderColor[1] + jG);
        data[idx + 2] = Math.max(0, borderColor[2] + jB);
        data[idx + 3] = 255;
      } else if (hexDist < 0.12) {
        // Specular highlight — bright dot at center of each scale
        const t = hexDist / 0.12;
        const specR = 100,
          specG = 80,
          specB = 160;
        data[idx] = Math.min(255, Math.round(specR * (1 - t) + highlightColor[0] * t) + jR);
        data[idx + 1] = Math.min(255, Math.round(specG * (1 - t) + highlightColor[1] * t) + jG);
        data[idx + 2] = Math.min(255, Math.round(specB * (1 - t) + highlightColor[2] * t) + jB);
        data[idx + 3] = 255;
      } else if (hexDist < 0.35) {
        // Highlight zone — raised center of scale
        const t = (hexDist - 0.12) / 0.23;
        data[idx] = Math.min(255, Math.round(highlightColor[0] * (1 - t) + baseColor[0] * t) + jR);
        data[idx + 1] = Math.min(
          255,
          Math.round(highlightColor[1] * (1 - t) + baseColor[1] * t) + jG
        );
        data[idx + 2] = Math.min(
          255,
          Math.round(highlightColor[2] * (1 - t) + baseColor[2] * t) + jB
        );
        data[idx + 3] = 255;
      } else {
        // Mid-scale — smooth gradient, mostly base color
        const t = (hexDist - 0.35) / 0.59;
        data[idx] = Math.max(
          0,
          Math.min(255, Math.round(baseColor[0] * (1 - t * 0.3) + borderColor[0] * (t * 0.3)) + jR)
        );
        data[idx + 1] = Math.max(
          0,
          Math.min(255, Math.round(baseColor[1] * (1 - t * 0.3) + borderColor[1] * (t * 0.3)) + jG)
        );
        data[idx + 2] = Math.max(
          0,
          Math.min(255, Math.round(baseColor[2] * (1 - t * 0.3) + borderColor[2] * (t * 0.3)) + jB)
        );
        data[idx + 3] = 255;
      }
    }
  }

  return data;
}

/**
 * Generate a tangent-space normal map for hexagonal scales.
 * Encodes raised scale centers and grooved borders into RGB normals.
 * R = tangent X, G = tangent Y, B = normal Z (all [0-255] mapping to [-1,1])
 */
export function generateScaleNormalMap(size: number = 512): Uint8Array {
  const data = new Uint8Array(size * size * 4);

  const scaleSize = size / 16;
  const hexH = scaleSize;
  const hexW = scaleSize * Math.sqrt(3);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / (hexH * 0.75));
      const isOddRow = row % 2 === 1;
      const xOff = isOddRow ? hexW * 0.5 : 0;
      const col = Math.floor((x + xOff) / hexW);

      const cx = col * hexW - xOff + hexW * 0.5;
      const cy = row * hexH * 0.75 + hexH * 0.5;

      const dx = (x - cx) / (hexW * 0.5);
      const dy = (y - cy) / (hexH * 0.5);

      const q = Math.abs(dx);
      const r = Math.abs(dy);
      const hexDist = Math.max(q, (q + r * Math.sqrt(3)) / 2);

      const idx = (y * size + x) * 4;

      let nx = 0,
        ny = 0,
        nz = 1;

      if (hexDist > 0.92 && hexDist < 1.0) {
        // Narrow groove — moderate deflection (not overpowering)
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const strength = 0.55;
        nx = (dx / len) * strength;
        ny = (dy / len) * strength;
        nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      } else if (hexDist < 0.5) {
        // Smooth dome — gentle curvature across most of the scale face
        const strength = 0.25;
        nx = -dx * strength;
        ny = -dy * strength;
        nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      }

      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  return data;
}
