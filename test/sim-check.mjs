// Headless check of the heart simulation: node test/sim-check.mjs
// It needs no install. It runs the same js/sim.js the page uses.
import { createHeartSim } from '../js/sim.js';

let fails = 0;
function check(name, value, lo, hi, unit = '') {
  const ok = value >= lo && value <= hi;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${typeof value === 'number' ? value.toFixed(2) : value}${unit} (want ${lo} to ${hi})`);
}
function settle(sim, seconds) {
  const dt = 0.001;
  for (let t = 0; t < seconds; t += dt) sim.advance(dt);
  sim.drainEvents();
}

// 1. Stopped heart stays still.
const sim = createHeartSim();
let beats = 0;
sim.on((e) => { if (e.type === 'qrs' || e.type === 'beat' || e.type === 'aorticOpen') beats++; });
settle(sim, 3);
check('stopped heart does not beat', beats, 0, 0, ' beats');
check('stopped heart reports the stopped phase', sim.phase() === 'stopped' ? 1 : 0, 1, 1);

// 2. Resting heart, published adult resting values (see README).
sim.setEffort(0.1);
sim.start();
settle(sim, 25);
const m = sim.state.meas;
check('resting heart rate', sim.state.hr, 66, 78, ' bpm');
check('aortic systolic', m.aoSys, 110, 130, ' mmHg');
check('aortic diastolic', m.aoDia, 70, 90, ' mmHg');
check('end-diastolic volume', m.edv, 105, 135, ' mL');
check('end-systolic volume', m.esv, 40, 65, ' mL');
check('stroke volume', m.sv, 60, 85, ' mL');
check('ejection fraction', m.ef * 100, 52, 68, ' %');
check('cardiac output', m.co, 4.4, 6.0, ' L/min');
check('pulmonary systolic', m.paSys, 18, 30, ' mmHg');
check('pulmonary diastolic', m.paDia, 6, 14, ' mmHg');

// 3. Events arrive in order each beat: mitral shuts before the aortic valve opens,
//    the aortic valve shuts before the mitral opens again.
const order = [];
sim.on((e) => { if (/mitral|aortic/.test(e.type)) order.push(e.type); });
settle(sim, 4);
const seq = order.join(' ');
check('valve sequence repeats as MC, AO, AC, MO', /mitralClose aorticOpen aorticClose mitralOpen/.test(seq) ? 1 : 0, 1, 1);

// 4. Blood is conserved.
const total = Object.values(sim.state.V).reduce((a, b) => a + b, 0);
settle(sim, 10);
const total2 = Object.values(sim.state.V).reduce((a, b) => a + b, 0);
check('blood volume conserved over 10 s', Math.abs(total2 - total), 0, 1, ' mL drift');

// 5. Hard exercise: rate, output and pressure rise.
sim.setEffort(1);
settle(sim, 30);
const x = sim.state.meas;
check('sprint heart rate', sim.state.hr, 170, 190, ' bpm');
check('sprint cardiac output', x.co, 14, 25, ' L/min');
check('sprint aortic systolic', x.aoSys, 140, 175, ' mmHg');

// 6. Stop really stops.
sim.stop();
settle(sim, 3);
check('stopped after stop()', sim.state.running ? 0 : 1, 1, 1);

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
