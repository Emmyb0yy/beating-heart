import { makeRenderer } from '../gl-node.mjs';
import { buildHeart } from '../../js/heart-model.js';
import { createHeartSim } from '../../js/sim.js';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import fs from 'fs';
const W = 900, H = 900;
const { renderer, read, THREE } = makeRenderer(W, H);
const t0 = Date.now();
const heart = buildHeart(THREE, { step: +(process.env.STEP || 0.14) });
console.log('build', Date.now() - t0, heart.stats);
const scene = new THREE.Scene();
scene.add(heart.root);
const cam = new THREE.PerspectiveCamera(30, W / H, 1, 200);
const sim = createHeartSim();
sim.start();
sim.advance(+(process.env.T || 2.3));
const views = JSON.parse(process.env.VIEWS || '[{"name":"anat"}]');
const yaw = +(process.env.YAW || 0);
for (const v of views) {
  const vw = { cut: 0, ghost: 0, elec: 0, flow: 0, explode: 0, ...v };
  for (let i = 0; i < 30; i++) { sim.advance(1 / 60); heart.update(sim, vw, 1 / 60); }
  const dist = v.dist || 46;
  const a = (v.yaw ?? yaw) * Math.PI / 180;
  cam.position.set(Math.sin(a) * dist, 3 + (v.camY || 0), Math.cos(a) * dist);
  cam.lookAt(0, 1.2, 0);
  renderer.render(scene, cam);
  const px = read();
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  ctx.fillStyle = '#F2EEE6'; ctx.fillRect(0, 0, W, H);
  const tmp = createCanvas(W, H); tmp.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0);
  ctx.drawImage(tmp, 0, 0);
  fs.writeFileSync(`/tmp/still-${v.name}.png`, c.toBuffer('image/png'));
  console.log('wrote', v.name);
}
process.exit(0);
