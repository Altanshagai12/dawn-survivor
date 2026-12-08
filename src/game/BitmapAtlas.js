// Big atlases decoded off the main thread. Phaser's loader turns a downloaded image
// into pixels and hands it to the GPU in one go on the main thread: a boss atlas
// froze the run for a third of a second on a desktop (far longer on a phone) a
// minute before each boss. createImageBitmap does the decoding on another thread;
// what is left on the main thread is the upload, a few milliseconds.
//
// Phaser uploads an image flipped and premultiplied (UNPACK_FLIP_Y_WEBGL and
// UNPACK_PREMULTIPLY_ALPHA_WEBGL), but WebGL ignores both settings for an
// ImageBitmap, so the bitmap is made that way instead. A browser that does it
// differently is caught by a two-pixel probe once per page and keeps the loader.
export const BITMAP_OPTIONS = Object.freeze({ imageOrientation: 'flipY', premultiplyAlpha: 'premultiply' });

// The probe image: an opaque red pixel over a half-transparent blue one. Read back
// from the GPU, Phaser's rows come bottom first and premultiplied.
const PROBE_TOP = [255, 0, 0, 255];
const PROBE_BOTTOM_STRAIGHT = [0, 0, 255, 128];
const PROBE_EXPECTED = [0, 0, 128, 128, ...PROBE_TOP];

export function probePixelsMatch(pixels, tolerance = 3) {
  return pixels?.length === PROBE_EXPECTED.length
    && PROBE_EXPECTED.every((value, index) => Math.abs(pixels[index] - value) <= tolerance);
}

function probeBlob(doc) {
  const canvas = doc.createElement('canvas');
  canvas.width = 1;
  canvas.height = 2;
  const context = canvas.getContext('2d');
  if (!context || !canvas.toBlob) return Promise.resolve(null);
  const image = context.createImageData(1, 2);
  image.data.set([...PROBE_TOP, ...PROBE_BOTTOM_STRAIGHT]);
  context.putImageData(image, 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

// Uploads the probe the way Phaser uploads images, on a throwaway context so the
// game's own WebGL state is never touched.
function uploadProbe(doc, bitmap) {
  const canvas = doc.createElement('canvas');
  const gl = canvas.getContext('webgl');
  if (!gl) return null;
  try {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
    const pixels = new Uint8Array(8);
    gl.readPixels(0, 0, 1, 2, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

async function probe(env) {
  const doc = env.document;
  if (!doc?.createElement || typeof env.createImageBitmap !== 'function') return false;
  const blob = await probeBlob(doc);
  if (!blob) return false;
  const bitmap = await env.createImageBitmap(blob, BITMAP_OPTIONS);
  try {
    return probePixelsMatch(uploadProbe(doc, bitmap));
  } finally {
    bitmap.close?.();
  }
}

// Decodes atlas pictures for Phaser's WebGL renderer. `supported` stays false until
// the probe has passed (it takes a few milliseconds, long before a boss is asked for).
export class BitmapAtlasDecoder {
  constructor(env = globalThis) {
    this.env = env;
    this.supported = false;
    this.ready = probe(env).catch(() => false).then((ok) => { this.supported = ok; return ok; });
  }

  async decode(imageUrl, dataUrl) {
    const { fetch, createImageBitmap } = this.env;
    const [image, data] = await Promise.all([fetch(imageUrl), fetch(dataUrl)]);
    if (!image.ok || !data.ok) throw new Error(`atlas download failed (${image.status}/${data.status})`);
    const [blob, frames] = await Promise.all([image.blob(), data.json()]);
    return { bitmap: await createImageBitmap(blob, BITMAP_OPTIONS), frames };
  }
}

let shared = null;
export function sharedBitmapAtlasDecoder() {
  shared ??= new BitmapAtlasDecoder();
  return shared;
}
