// Register the page's fonts with @napi-rs/canvas so the video matches the page.
// Skia picks the wrong face when several weights share one family name, so
// each face gets its own name here and fontHook maps the page's font requests
// onto those names.
import { GlobalFonts } from '@napi-rs/canvas';
import path from 'path';
import { fileURLToPath } from 'url';
import { fontHook } from '../js/instruments.js';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
const FACES = [
  ['Fraunces-400.ttf', 'NodeFraunces400'], ['Fraunces-600.ttf', 'NodeFraunces600'], ['Fraunces-400i.ttf', 'NodeFraunces400i'],
  ['InterTight-400.ttf', 'NodeInter400'], ['InterTight-600.ttf', 'NodeInter600'],
  ['JetBrainsMono-400.ttf', 'NodeMono400'], ['JetBrainsMono-600.ttf', 'NodeMono600'],
];
export function mapFont(fam, weight = 400, italic = false) {
  const bold = weight >= 550;
  if (/Fraunces/.test(fam)) return italic ? '"NodeFraunces400i"' : bold ? '"NodeFraunces600"' : '"NodeFraunces400"';
  if (/Inter/.test(fam)) return bold ? '"NodeInter600"' : '"NodeInter400"';
  if (/Mono/.test(fam)) return bold ? '"NodeMono600"' : '"NodeMono400"';
  return fam;
}
export function registerFonts() {
  const ok = FACES.map(([f, fam]) => GlobalFonts.registerFromPath(path.join(dir, f), fam));
  fontHook.map = mapFont;
  return ok.every(Boolean);
}
