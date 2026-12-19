// Headless gameplay validation. Run: npx tsx tests/sim.ts
import { World } from '../src/engine/world';
import { EndlessSource, StaticSource } from '../src/engine/sources';
import { Bot, simulate } from '../src/engine/bot';
import { TUNING as T } from '../src/engine/tuning';

let failures = 0;
function check(name: string, ok: boolean, info = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
  if (!ok) failures++;
}

// 1. flat ground: cruise vs throttle
{
  const w = new World(new StaticSource((b) => b.line(20000)));
  for (let i = 0; i < 120 * 6; i++) w.step();
  check('cruise speed reached without input', Math.abs(w.bike.v - T.cruiseSpeed) < 25, `v=${w.bike.v.toFixed(0)}`);
  w.setHolding(true);
  for (let i = 0; i < 120 * 4; i++) w.step();
  check('throttle reaches max speed', Math.abs(w.bike.v - T.maxSpeed) < 25, `v=${w.bike.v.toFixed(0)}`);
  check('stays grounded on flat', w.bike.mode === 'ground');
}

// 2. kicker jump with no rotation lands safely
{
  const w = new World(
    new StaticSource((b) => {
      b.line(600);
      b.curve(190, -70, -25);
      b.line(20);
      b.gap(150, 40, 20);
      b.line(400);
      b.curve(200, 40, 0);
      b.line(3000);
    }),
  );
  let tookOff = false, landed = false;
  for (let i = 0; i < 120 * 5; i++) {
    w.setHolding(w.bike.mode === 'ground');
    w.step();
    for (const e of w.events) {
      if (e.type === 'takeoff') tookOff = true;
      if (e.type === 'land') landed = true;
    }
    w.events.length = 0;
  }
  check('kicker: takes off and lands', tookOff && landed && !w.over, `mode=${w.bike.mode} over=${w.over}`);
}

// 3. holding in the air the whole time over a long drop -> crash (lands upside down)
{
  const w = new World(
    new StaticSource((b) => {
      b.line(500);
      b.gap(100, 500, 25);
      b.line(3000);
    }),
  );
  let flips = 0;
  for (let i = 0; i < 120 * 4 && !w.over; i++) {
    w.setHolding(w.bike.mode === 'air' && w.bike.airTime < 0.33);
    w.step();
    for (const e of w.events) if (e.type === 'flip') flips++;
    w.events.length = 0;
  }
  check('half rotation then land = crash', w.over === 'crash', `reason=${w.crashReason}`);
}

// 4. full loop is traversable
{
  const w = new World(
    new StaticSource((b) => {
      b.line(300);
      b.boost(120);
      b.line(80);
      b.loop(165);
      b.line(2000);
      b.finish();
      b.line(3000);
    }),
  );
  let loops = 0;
  for (let i = 0; i < 120 * 6 && !w.over; i++) {
    w.setHolding(w.bike.mode === 'ground');
    w.step();
    for (const e of w.events) if (e.type === 'loop') loops++;
    w.events.length = 0;
  }
  check('loop completed', loops === 1 && w.over === 'finish', `loops=${loops} over=${w.over} x=${w.bike.x.toFixed(0)}`);
}

// 5. bot flips over a big drop and lands
{
  const w = new World(
    new StaticSource((b) => {
      b.line(500);
      b.gap(120, 1000, 25);
      b.line(3000);
      b.finish();
      b.line(800);
    }),
  );
  const r = simulate(w, new Bot({ greed: 2 }), 20);
  check('bot does a flip on a big drop', r.outcome === 'finish' && r.flips >= 1, JSON.stringify(r));
}

// 6. endless runs with the bot: how far does it get on many seeds?
{
  const results: string[] = [];
  const crashes: Record<string, number> = {};
  let total = 0;
  const N = 30;
  for (let seed = 1; seed <= N; seed++) {
    const src = new EndlessSource(seed);
    const w = new World(src);
    const r = simulate(w, new Bot({ greed: 1 }), 150);
    total += r.x;
    if (r.outcome === 'crash') {
      const sec = [...src.log].reverse().find((s) => s.x <= r.x);
      const key = `${sec?.name ?? '?'}:${r.reason}`;
      crashes[key] = (crashes[key] ?? 0) + 1;
      results.push(`seed ${seed}: crash at x=${r.x.toFixed(0)} in ${sec?.name} (d=${sec?.d.toFixed(2)}) ${r.reason} score=${r.score} flips=${r.flips}`);
    } else {
      results.push(`seed ${seed}: ${r.outcome} x=${r.x.toFixed(0)} score=${r.score} flips=${r.flips} loops=${r.loops}`);
    }
  }
  console.log(results.join('\n'));
  console.log('crash causes:', crashes);
  console.log('avg distance', (total / N).toFixed(0));
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
