# Heart

A beating human heart built only from code. Start it, push it from rest to a sprint, cut it open, watch the blood move, follow the spark, then take it apart.

No 3D models, no textures, no image files. The shape, the motion, the drawings and the sound all come from code in this folder, with three.js vendored for WebGL.

**Live:** _link goes here once it is hosted on GitHub Pages_

Demo videos: [landscape](media/heart-x-landscape-1920x1080.mp4) and [portrait](media/heart-ig-portrait-1080x1920.mp4).

## Run it

```
python3 serve.py
```

Then open http://localhost:8000. Any static server works; the page only needs http because it uses ES modules. Nothing to install.

## What you can do

- **Start / Stop** the heart (Space).
- **Exertion** lever from rest to sprint. The heart rate, contraction strength and the whole circulation follow (arrow keys).
- **Views** (keys 1 to 5):
  1. **Anatomy**, the front of the heart with its coronary vessels.
  2. **Cutaway**, a four-chamber section with all four valves and their cords.
  3. **Blood flow**, the wall turns to glass and blood moves through it, blue on the right side, red on the left.
  4. **Electrical**, the sinoatrial node fires, the AV node holds, the bundle of His and Purkinje fibres carry the wave down the septum.
  5. **Exploded**, the heart opens like a book and the four valves lift out in a row.
- **Slow motion** (S), **Sound** (M) with real heart sounds made from the valve closures, an optional monitor beep, and **Reset** (R).
- Drag to turn the specimen, double click to reset the camera.

Every label gives the English name and the Latin anatomical name.

## Instruments

- Heart rate dial with the exertion target.
- Readings: heart rate, aortic pressure, stroke volume, ejection fraction, cardiac output, pulmonary pressure, and the current phase of the beat.
- ECG lead II sweep on a paper grid at 25 mm/s.
- Left heart pressures (the Wiggers diagram) with valve openings and closings marked.
- Left ventricle pressure-volume loop.
- Chamber volumes, live.
- The four valves drawn from above, opening and shutting.
- The conduction system lighting up in step with the ECG.

## Published facts and modelled values

The heart is a working model, not a recording of a patient. This is what is taken from published physiology and what is modelled.

**Published** (healthy adult at rest, standard physiology texts such as Guyton and Hall, Boron and Boulpaep):

| Quantity | Value |
| --- | --- |
| Resting heart rate | 60 to 100 bpm |
| Stroke volume | about 70 mL |
| End-diastolic volume | about 120 mL |
| End-systolic volume | about 50 mL |
| Ejection fraction | about 60 % |
| Cardiac output | about 5 L/min |
| Aortic pressure | about 120/80 mmHg |
| Pulmonary artery pressure | about 25/10 mmHg |
| PR interval | 120 to 200 ms |
| QRS duration | 80 to 100 ms |
| Beats per day at rest | about 100,000 |
| Order of the valves | mitral shuts, aortic opens, aortic shuts, mitral opens |
| Conduction path | SA node, atria, AV node, bundle of His, bundle branches, Purkinje fibres |

**Modelled** (chosen and tuned to land on the published values above):

- The circulation is a closed lumped model: four chambers with time-varying elastance, four one-way valves, compliant arteries and veins on both sides. Every elastance, compliance and resistance is a modelled number.
- How effort maps to heart rate (60 bpm plus 120 bpm across the lever), contraction strength, vessel tone and venous return.
- Beat timing: PR shortens with effort, QT follows Bazett's relation with a modelled QTc of 390 ms.
- The ECG waveform shape is drawn from the model's timing, not recorded.
- The anatomy is built from signed distance fields: shapes, wall thicknesses and positions are drawn to look right in a teaching plate, not measured from a scan.
- Heart sounds are synthesised from the valve closure events.

The readings panel says "live, modelled" for this reason. This is an independent study, not medical advice.

## Check it

```
node test/sim-check.mjs
```

Runs the same `js/sim.js` the page uses, with no browser and no install. It checks the resting numbers against the published values, the order of the valves, that blood is conserved, that a sprint raises rate, output and pressure, and that a stopped heart does not beat.

## Make the demo videos

The videos are rendered frame by frame from the same simulation, mesh, shaders and instruments as the page, with a scripted pointer, so every frame is exact. Sound is mixed from the same valve events.

```
npm install                      # gl and @napi-rs/canvas, only for the videos
npm run video -- landscape       # media/heart-x-landscape-1920x1080.mp4
npm run video -- portrait        # media/heart-ig-portrait-1080x1920.mp4
```

Needs Node 18+, ffmpeg and xvfb on Linux.

## Files

- `index.html`, `css/sheet.css`: the page.
- `js/sim.js`: the circulation and the beat. Pure, no DOM, no three.js.
- `js/anatomy.js`: the heart as signed distance fields, chambers, valves, vessels, conduction paths, blood paths, labels, and the mesher.
- `js/heart-model.js`: three.js meshes and shaders, contraction, cutaway, blood particles, explode.
- `js/director.js`: views and camera.
- `js/instruments.js`: dial, readings, ECG, pressures, PV loop, valves, conduction, labels.
- `js/audio.js`: heart sounds and the monitor beep, made with Web Audio.
- `js/app.js`: the page glue and controls.
- `tools/render-video.mjs`: the frame-exact video renderer.
- `test/sim-check.mjs`: the headless check.
- `PROMPT.md`: the prompt that describes this build.

## Credits

- [three.js](https://threejs.org) r162, MIT licence, in `vendor/`.
- Fraunces, Inter Tight and JetBrains Mono, SIL Open Font License 1.1, in `fonts/` with their licence files.
