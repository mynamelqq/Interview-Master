import sharp from "sharp";

export function visualWebp(data: Uint8Array) {
  return sharp(data, { limitInputPixels: 40000000 }).rotate()
    .webp({ quality: 88, smartSubsample: true }).toBuffer();
}
