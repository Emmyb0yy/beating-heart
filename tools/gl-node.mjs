// Offscreen three.js in Node: headless-gl gives a WebGL 1 context,
// and three's WebGL1Renderer draws into it. Used for stills and the video.
import createGL from 'gl';
import * as THREE from '../vendor/three.module.js';

export function makeRenderer(width, height) {
  const gl = createGL(width, height, { preserveDrawingBuffer: true, antialias: true, alpha: true });
  if (!gl) throw new Error('headless-gl could not create a context (run under xvfb-run)');
  const canvas = {
    width, height, style: {},
    addEventListener() {}, removeEventListener() {},
    getContext: () => gl,
  };
  const renderer = new THREE.WebGL1Renderer({ canvas, context: gl, antialias: true, alpha: true });
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  const pixels = new Uint8Array(width * height * 4);
  function read() {
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    // flip rows and un-premultiply nothing: three writes straight alpha with alpha:true
    const out = new Uint8ClampedArray(width * height * 4);
    const row = width * 4;
    for (let y = 0; y < height; y++) out.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    return out;
  }
  return { gl, renderer, read, THREE };
}
