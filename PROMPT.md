# Build prompt: a beating human heart

Build an interactive 3D web page: a live teaching plate of the **human heart**. Visitors should be able to start it beating, push it from rest to a sprint, cut it open, watch the blood move through it, follow the electrical spark that drives it, and take it apart. The page should feel like a beautifully printed medical plate that happens to be alive.

## Hard rules

- **Everything procedural.** No 3D models, no Blender, no textures, no image files, no audio files. Geometry, materials, drawings and sound are all generated in code.
- **three.js (WebGL)**, vendored locally, ES modules with an importmap, no build step. It must run from a plain static server.
- **60 fps** on a recent laptop at 1440x900 and on a retina display.
- **Desktop:** the whole sheet fits a 1440x900 viewport with no scrolling.
- **Phone width:** the sheet becomes a vertical scroll with nothing cut off. On touch, horizontal drags turn the heart and vertical swipes scroll the page.
- **No em dashes** anywhere in the copy.

## The heart: facts

Only these figures are published (healthy adult at rest, standard physiology texts). Use them exactly:

- resting heart rate 60 to 100 bpm
- stroke volume about 70 mL, end-diastolic volume about 120 mL, end-systolic volume about 50 mL, ejection fraction about 60 %
- cardiac output about 5 L/min
- aortic pressure about 120/80 mmHg, pulmonary artery pressure about 25/10 mmHg
- PR interval 120 to 200 ms, QRS 80 to 100 ms
- about 100,000 beats a day
- valve order each beat: mitral shuts, aortic opens, aortic shuts, mitral opens (tricuspid and pulmonary do the same on the right)
- conduction path: sinoatrial node, atria, AV node (which delays the wave), bundle of His, left and right bundle branches, Purkinje fibres, apex up

The anatomy to build:

- four chambers: right atrium, right ventricle, left atrium, left ventricle, with a thick left ventricular wall, a thinner right wall wrapped around it, and the interventricular septum
- four valves: tricuspid (three leaflets) and mitral (two leaflets) with chordae tendineae to papillary muscles, pulmonary and aortic (three cusps each)
- great vessels: superior and inferior vena cava, pulmonary trunk, four pulmonary veins, aorta with its arch
- coronary vessels on the surface: left anterior descending, circumflex, right coronary, a diagonal, a marginal branch and the great cardiac vein

Everything else is an assumption and must be labelled **modelled** on the page:

- every elastance, compliance and resistance in the circulation
- how effort maps to heart rate, contraction strength and venous return
- beat timing laws (PR shortening with effort, QT by Bazett's relation)
- the ECG waveform shape
- the exact shapes and wall thicknesses of the anatomy

## Art direction: a 1970s Swiss medical teaching plate

It must not look like a glossy 3D render or a cartoon. Think of a page from a Swiss anatomy atlas or a wall chart from a medical school, printed in two inks on cream stock.

- **Paper:** warm cream (about #F2EEE6) with fine grain.
- **Inks:** arterial red (#D62A2A), venous blue (#2E4FA3), near-black ink (#1D1D1F), and a signal yellow (#F2B705) used only for the electrical system. ECG paper is pink (#F1B8B0).
- **Type:**
  - Fraunces for display: a huge "Heart", an italic Latin "cor humanum" above it in red.
  - Inter Tight for labels, letter-spaced small caps.
  - JetBrains Mono for numbers.
  - Every label carries its Latin anatomical name in small italic Fraunces (for example: Left ventricle *ventriculus sinister*).
- **Print details:** a faint giant numeral "IV" printed behind the specimen, cut faces printed as a red diagonal hatch, a soft shadow on the paper below the heart.
- **Layout at 1440x900:**
  - left column: title, deck, lede, controls and a narration line
  - centre: the 3D heart, with the view name and its Latin name under it
  - right column: live instruments
  - bottom strip: the four valves seen from above and the conduction system

Copy:
- Kicker: "Human physiology · plate 04"
- Deck: "Four chambers. One beat."
- Lede: "Around 100,000 times a day a spark from the sinoatrial node crosses the atria, pauses at the AV node, then runs down the septum and squeezes the ventricles from the apex up. At rest that moves about 5 litres of blood a minute."

## The 3D model

Build the heart from signed distance fields and mesh it once with surface nets, so chambers, walls, vessels and the septum are one continuous solid.

- Each vertex carries a weight for the chamber it belongs to, so the walls contract and relax from the simulation's live chamber volumes. The atria squeeze first, then the ventricles, apex up.
- Valves are separate meshes whose leaflets open and shut from the simulation's valve state. The AV valves have their chords.
- The conduction system is a set of glowing tubes that light in sequence from the simulation's timing.
- Coronary vessels are tubes laid onto the surface.
- Materials: a muscle shader with faint fibre striation, red on the left side, blue on the right, a fresnel rim, and a soft contact shadow on the paper.

## The simulation

Write it as a pure, testable module with no DOM and no three.js.

- A closed-loop lumped circulation: four chambers with time-varying elastance, four one-way valves, compliant arteries and veins on both the body side and the lung side. Blood volume is conserved.
- Calibrate so that at rest (72 bpm) it lands on 120/80 mmHg, EDV about 120 mL, ESV about 50 mL, SV about 70 mL, EF about 58 %, CO about 5 L/min, pulmonary 25/10 mmHg.
- An effort input from rest to sprint raises heart rate (60 to 180 bpm), contraction strength and venous return, and lowers vascular resistance, so output rises to about 20 L/min.
- It reports the phase of the beat: isovolumic contraction, ejection, isovolumic relaxation, filling, atrial kick.
- It emits timestamped events: SA firing, P wave, QRS, each valve opening and closing, each completed beat with its measurements. Events raised between frames must not be lost.

## Interaction

- **Start / Stop** switch (Space).
- **Exertion** lever from rest to sprint, showing the target heart rate (arrow keys).
- **Five views** (keys 1 to 5), each with a smooth camera move:
  - **Anatomy:** the front of the heart with its coronary vessels.
  - **Cutaway:** a four-chamber section. The plane slides in, cut faces are printed as red hatch, all four valves and their chords are visible.
  - **Blood flow:** the wall becomes a ghost and blood particles move through it, blue through the right side to the lungs, red from the lungs through the left side to the body, speed following the live flow.
  - **Electrical:** the muscle fades to cream and the conduction system lights up in yellow in step with the ECG.
  - **Exploded:** the heart opens like a book along the section and the four valves lift out into a row above it.
- Each view gets callouts: English name in small caps, Latin name in italic, a leader line to a red dot. Labels never overlap.
- Slow motion (S) runs time at 1/10. Sound (M), an optional monitor beep, Reset (R).
- Drag to orbit, double click to reset the camera.
- **Narration line:** one italic line that follows the phase of the beat. Examples:
  - "The ventricles squeeze with every valve shut. Pressure climbs while the volume holds."
  - "The aortic and pulmonary valves open. Blood leaves for the body and the lungs."
  - "The mitral and tricuspid valves open. Blood pours in from the atria."
  - "The atria squeeze last and top up the ventricles."

## Live instruments (Canvas 2D, ink on paper)

1. **Heart rate dial** with shaded bands for rest, moderate and hard effort, and a red mark for the exertion target.
2. **Readings:** heart rate, aortic pressure, stroke volume, ejection fraction, cardiac output, lung-side pressure and the current phase, marked "live, modelled".
3. **ECG lead II** sweeping across pink paper at 25 mm/s with an erase bar.
4. **Left heart pressures** (Wiggers diagram): left ventricle, aorta, left atrium, ejection shaded, valve openings and closings marked MO, MC, AO, AC.
5. **Pressure-volume loop** of the left ventricle, older beats fading.
6. **Chamber volumes** as live bars.
7. **Valves from above:** four drawings whose leaflets open and shut, marked OPEN or SHUT.
8. **Conduction diagram:** SA and AV nodes, bundles and Purkinje fibres lighting in sequence.

## Sound (Web Audio, synthesised)

- The first and second heart sounds (lub, dub) scheduled from the simulation's own mitral and aortic closing events, louder with effort.
- An optional monitor beep on each QRS.
- Slow motion deepens and spaces the sounds.
- Run everything through a limiter so it never clips. Audio starts only after the user turns sound on.

## Deliverables

- the page: `index.html`, `css/`, `js/`, with three.js vendored in `vendor/` and the fonts in `fonts/`
- a tiny static server (`serve.py`)
- a README that separates published facts from modelled ones
- a headless Node check of the simulation that asserts the resting values above, the valve order, blood conservation, a sprint raising rate, output and pressure, and that a stopped heart does not beat
- a frame-exact video renderer: virtual time at 60 fps, the same simulation, mesh and instruments, a drawn cursor with click rings, sound mixed offline from the event log, one landscape cut (1920x1080) and one portrait cut (1080x1920)

## Done means

1. The sheet loads with no console errors and holds 60 fps.
2. Pressing Start shows 72 bpm and about 120/80 within a few beats.
3. Pushing the lever to sprint reads about 180 bpm and a cardiac output near 20 L/min.
4. Every view works, the cutaway shows all four valves moving, and blood flows the right way.
5. Labels are readable and never overlap.
6. Every figure that is not published is labelled as modelled.
7. At 1440x900 nothing overflows, and at phone width nothing is cut off.
