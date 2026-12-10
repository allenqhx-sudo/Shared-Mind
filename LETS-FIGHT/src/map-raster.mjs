// Static WebP may have a VP8X canvas header, metadata and a separate VP8/VP8L
// frame. Check both dimensions before handing any compressed bytes to a decoder.
function webpSize(bytes, view) {
  if (bytes.length < 20 || view.getUint32(0) !== 0x52494646 ||
      view.getUint32(4, true) + 8 !== bytes.length || view.getUint32(8) !== 0x57454250) return;
  let canvas, frameSize;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return;
    const type = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const length = view.getUint32(offset + 4, true), data = offset + 8;
    offset = data + length + (length % 2);
    if (offset > bytes.length || type === "ANIM" || type === "ANMF") return;
    if (type === "VP8X") {
      if (data !== 20 || length !== 10 || (bytes[data] & 2)) return;
      canvas = [4, 7].map(i => 1 + view.getUint16(data + i, true) + bytes[data + i + 2] * 65536);
    } else if (type === "VP8 ") {
      if (frameSize || length < 10 || (bytes[data] & 1) ||
          bytes[data + 3] !== 157 || bytes[data + 4] !== 1 || bytes[data + 5] !== 42) return;
      frameSize = [view.getUint16(data + 6, true) & 16383, view.getUint16(data + 8, true) & 16383];
    } else if (type === "VP8L") {
      if (frameSize || length < 5 || bytes[data] !== 47) return;
      const bits = view.getUint32(data + 1, true);
      if (bits >>> 29) return;
      frameSize = [1 + (bits & 16383), 1 + ((bits >>> 14) & 16383)];
    }
  }
  if (canvas && (!frameSize || canvas[0] !== frameSize[0] || canvas[1] !== frameSize[1])) return;
  return frameSize;
}

// Read validated dimensions before allocating a browser bitmap.
function imageSize(bytes, mime) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === "image/webp") return webpSize(bytes, view);
  if (mime === "image/png" && bytes.length >= 24 && view.getUint32(0) === 0x89504e47 &&
      view.getUint32(4) === 0x0d0a1a0a && view.getUint32(8) === 13 &&
      view.getUint32(12) === 0x49484452) {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (mime !== "image/jpeg" || bytes.length < 4 || view.getUint16(0) !== 0xffd8) return;
  for (let i = 2; i + 4 <= bytes.length;) {
    if (bytes[i++] !== 0xff) return;
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i++];
    if (i + 2 > bytes.length || marker === 0xda || marker === 0xd9) return;
    const length = view.getUint16(i);
    if (length < 2 || i + length > bytes.length) return;
    if (marker >= 0xc0 && marker <= 0xc2 && length >= 8)
      return [view.getUint16(i + 5), view.getUint16(i + 3)];
    i += length;
  }
}
// Each shared room retains v41's worst-case aggregate decode and wire costs.
// A wide hero can borrow space that a thumbnail does not need.
export const roomPhotoEdge = 2048;
export const roomPhotoPixels = 2 * 1024 * 1024;
export const roomPhotoChars = 384 * 1024;
export const roomPhotoTotalPixels = 64 * 640 * 480;
export const roomPhotoTotalChars = 64 * 60 * 1024;
// Up to one 3 MiB source photo fits the roughly 4 MiB encoded batch.
export const pageImageBytes = 3 * 1024 * 1024;
export function boundedRasterSize(bytes, mime) {
  const size = imageSize(bytes, mime);
  if (!size) return;
  const [width, height] = size;
  if (width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 4000000) return size;
}
