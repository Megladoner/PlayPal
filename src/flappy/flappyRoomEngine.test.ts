import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyBackup, mergeBackup } from '../sync/mergeBackup.ts';
import {
  createCourseRules,
  createOnlineRun,
  FlappyRoomEngine,
  roomSettings,
  STALL_MS,
  twistAt,
} from './flappyRoomEngine.ts';
import { recordFlappyOnlineMatch, loadFlappyStats } from './flappyStats.ts';
import { FLAPPY_MODES, FLAPPY_TIME_ATTACK_MS, type FlappyRoomMode } from './onlineProtocol.ts';

/** Autopilot that flies the course, so scoring and pipe spawning are exercised. */
function fly(mode: FlappyRoomMode, seed: number, ticks = 1500) {
  const run = createOnlineRun({ mode, seed, settings: roomSettings('day') });
  const pipes = new Map<number, string>();
  for (let i = 0; i < ticks && run.state.phase === 'playing'; i += 1) {
    const next = run.state.pipes.find((p) => p.x + 52 > run.state.birdX - 17);
    const floor = next ? next.gapTop + next.gapSize - 14 : 260;
    if (run.state.birdY > floor && run.state.birdVy > 0) run.flap();
    run.step();
    for (const p of run.state.pipes) pipes.set(p.id, `${p.baseGapTop}/${p.gapSize}`);
  }
  return { tick: run.tick, score: run.state.score, y: run.state.birdY, pipes: [...pipes] };
}

for (const { id } of FLAPPY_MODES) {
  test(`shared seed gives an identical ${id} course`, () => {
    const a = fly(id, 12345);
    assert.deepEqual(a, fly(id, 12345));
    assert.notDeepEqual(a.pipes, fly(id, 999).pipes);
    assert.ok(a.score >= 3, `autopilot only reached ${a.score}`);
    // Sky and personal preferences never change the course.
    const watch = createOnlineRun({ mode: id, seed: 12345, settings: roomSettings('storm'), spectate: true });
    for (let i = 0; i < a.tick; i += 1) watch.step();
    for (const p of watch.state.pipes) assert.equal(new Map(a.pipes).get(p.id) ?? `${p.baseGapTop}/${p.gapSize}`, `${p.baseGapTop}/${p.gapSize}`);
  });
}

test('mode rules: squeeze floor, turbo speed, last bird ramp, surprise twists by pipe index', () => {
  const squeeze = createCourseRules('squeeze', 1);
  assert.equal(squeeze.gapAt(1), 112);
  assert.ok(squeeze.gapAt(5) < squeeze.gapAt(4));
  assert.equal(squeeze.gapAt(500), 82);
  assert.equal(createCourseRules('turbo', 1).speedAt(0), 1.4);
  assert.equal(createCourseRules('last_bird', 1).speedAt(100), 1.4);
  assert.equal(twistAt(7, 4), null);
  assert.equal(twistAt(7, 5), twistAt(7, 9));
  assert.ok(new Set(Array.from({ length: 30 }, (_, i) => twistAt(7, (i + 1) * 5))).size > 3);
});

function room(kind: 'duel' | 'royale', size: number, mode: FlappyRoomMode = 'standard') {
  const clock = { t: 1_000_000 };
  const engine = new FlappyRoomEngine({ now: () => clock.t });
  const tokens = Array.from({ length: size }, (_, i) => `token-${String(i).padStart(16, '0')}`);
  assert.ok(engine.create('ABC234', { token: tokens[0], name: 'Bird 1', kind, mode }).ok);
  for (const [i, token] of tokens.entries()) if (i) assert.ok(engine.join({ token, name: `Bird ${i + 1}` }).ok);
  const report = (i: number, score: number, tick: number, extra: object = {}) =>
    engine.die(tokens[i]!, { score, tick, gameNumber: engine.state!.gameNumber, ...extra });
  const go = (ms: number) => {
    clock.t = engine.state!.startedAt! + ms;
  };
  return { engine, tokens, clock, report, go };
}

test('1v1: seats, token auth, host-only controls, ranking and rematch', () => {
  const { engine, tokens, report, go } = room('duel', 3);
  assert.equal(engine.state!.players.length, 2);
  assert.equal(engine.state!.spectators.length, 1);
  assert.equal(engine.join({ token: 'short' }).error?.code, 'bad_token');
  assert.equal(engine.start(tokens[1]!).error?.code, 'not_host');
  assert.equal(engine.setMode(tokens[2]!, 'turbo').error?.code, 'not_host');
  assert.ok(!JSON.stringify(engine.snapshot(tokens[1]!)).includes(tokens[0]!));
  assert.equal(engine.snapshot('unknown-token-000000'), null);
  assert.ok(engine.start(tokens[0]!).ok);
  go(20_000);
  assert.equal(engine.preview(tokens[2]!, { gameNumber: 1 }), null, 'spectators cannot relay');
  report(0, 3, 600);
  assert.equal(engine.state!.status, 'playing');
  report(1, 5, 900);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.state!.results!.map((r) => [r.id, r.place]), [['p2', 1], ['p1', 2]]);
  const seed = engine.state!.seed;
  assert.ok(engine.rematch(tokens[0]!).ok);
  assert.equal(engine.state!.status, 'finished', 'host alone must not start rematch');
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, ['p1']);
  assert.ok(engine.rematch(tokens[1]!).ok);
  assert.equal(engine.state!.status, 'playing');
  assert.equal(engine.state!.gameNumber, 2);
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, []);
  assert.notEqual(engine.state!.seed, seed);
});

test('mutual rematch: solo votes, cancel, double-vote, spectator, disconnect, and stale guards', () => {
  const { engine, tokens, report, go } = room('duel', 3);
  assert.ok(engine.start(tokens[0]!).ok);
  go(15_000);
  // Stale rematch vote during active match is rejected without changing state.
  assert.equal(engine.rematch(tokens[0]!).error?.code, 'bad_state');
  assert.equal(engine.state!.status, 'playing');

  report(0, 4, 600);
  report(1, 2, 500);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, []);

  // Spectator vote is rejected and does not affect readiness.
  assert.equal(engine.rematch(tokens[2]!).error?.code, 'spectator_vote');
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, []);

  // Non-host tapping rematch alone does not start the next round.
  assert.ok(engine.rematch(tokens[1]!).ok);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, ['p2']);

  // Double-voting is a no-op.
  const dup = engine.rematch(tokens[1]!);
  assert.ok(dup.ok);
  assert.equal(dup.changed, undefined);
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, ['p2']);

  // Canceling clears the player's vote.
  assert.ok(engine.rematch(tokens[1]!, false, { gameNumber: 1, cancel: true }).ok);
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, []);

  // Host tapping alone does not start the next round.
  assert.ok(engine.rematch(tokens[0]!, false, { gameNumber: 1 }).ok);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.snapshot(tokens[1]!)!.rematchReadyIds, ['p1']);

  // Stale gameNumber vote is silently ignored.
  const stale = engine.rematch(tokens[1]!, false, { gameNumber: 0 });
  assert.ok(stale.ok);
  assert.equal(stale.changed, undefined);
  assert.equal(engine.state!.status, 'finished');

  // If the opponent disconnects mid-rematch check, stay in results (never start solo).
  engine.disconnect(tokens[1]!);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.snapshot(tokens[0]!)!.rematchReadyIds, ['p1']);

  // Reconnecting restores opponent without carrying a ready vote; both voting starts round 2.
  assert.ok(engine.join({ token: tokens[1]! }).ok);
  assert.equal(engine.state!.status, 'finished');
  assert.ok(engine.rematch(tokens[1]!, false, { gameNumber: 1 }).ok);
  assert.equal(engine.state!.status, 'playing');
  assert.equal(engine.state!.gameNumber, 2);
  assert.deepEqual(engine.state!.rematchReadyIds, []);

  // Stale vote from round 1 while round 2 is playing is rejected cleanly.
  assert.equal(engine.rematch(tokens[0]!, false, { gameNumber: 1 }).error?.code, 'bad_state');
});

test('Bird Royale rematch waits for all connected active players and re-evaluates on disconnect', () => {
  const { engine, tokens, report, go } = room('royale', 3);
  assert.ok(engine.start(tokens[0]!).ok);
  go(20_000);
  report(0, 5, 600);
  report(1, 3, 500);
  report(2, 1, 400);
  assert.equal(engine.state!.status, 'finished');

  // 2/3 ready keeps match in finished state.
  assert.ok(engine.rematch(tokens[0]!).ok);
  assert.ok(engine.rematch(tokens[1]!).ok);
  assert.equal(engine.state!.status, 'finished');
  assert.deepEqual(engine.snapshot(tokens[2]!)!.rematchReadyIds, ['p1', 'p2']);

  // When the unready 3rd player disconnects, remaining 2/2 are ready and round 2 starts.
  engine.disconnect(tokens[2]!);
  assert.equal(engine.state!.status, 'playing');
  assert.equal(engine.state!.gameNumber, 2);
  assert.equal(engine.state!.players.length, 2);
  assert.deepEqual(engine.state!.rematchReadyIds, []);
});

test('host can swap a spectator into the opponent seat and demote the opponent to spectator', () => {
  const { engine, tokens } = room('duel', 3);
  assert.equal(engine.state!.players.length, 2);
  assert.equal(engine.state!.spectators.length, 1);

  const specId = engine.state!.spectators[0]!.id;
  // Non-host and spectator cannot swap.
  assert.equal(engine.swapSpectator(tokens[1]!, specId).error?.code, 'not_host');
  assert.equal(engine.swapSpectator(tokens[2]!, specId).error?.code, 'not_host');
  // Unknown spectator fails cleanly.
  assert.equal(engine.swapSpectator(tokens[0]!, 'missing').error?.code, 'spectator_not_found');

  // Host swaps spectator in: old opponent (p2) becomes spectator, spectator (p3) becomes player.
  assert.ok(engine.swapSpectator(tokens[0]!, specId).ok);
  assert.deepEqual(engine.state!.players.map((p) => p.id), ['p1', 'p3']);
  assert.deepEqual(engine.state!.spectators.map((s) => s.id), ['p2']);
  assert.equal(engine.snapshot(tokens[2]!)!.isSpectator, false);
  assert.equal(engine.snapshot(tokens[1]!)!.isSpectator, true);
  assert.ok(!JSON.stringify(engine.snapshot(tokens[0]!)).includes(tokens[2]!));

  // If the opponent leaves so a seat is open, promoting a spectator fills it without demoting anyone.
  engine.leave(tokens[2]!);
  assert.equal(engine.state!.players.length, 1);
  assert.ok(engine.swapSpectator(tokens[0]!, 'p2').ok);
  assert.deepEqual(engine.state!.players.map((p) => p.id), ['p1', 'p2']);
  assert.equal(engine.state!.spectators.length, 0);

  // Swapping is disallowed once a match has started.
  assert.ok(engine.start(tokens[0]!).ok);
  assert.equal(engine.swapSpectator(tokens[0]!, 'p3').error?.code, 'not_waiting');
});

test('Bird Royale holds 20 birds plus 5 spectators and ranks all of them', () => {
  const { engine, tokens, report, go } = room('royale', 25);
  assert.equal(engine.state!.players.length, 20);
  assert.equal(engine.state!.spectators.length, 5);
  assert.equal(engine.join({ token: 'one-too-many-000000' }).error?.code, 'room_full');
  engine.start(tokens[0]!);
  go(60_000);
  for (let i = 0; i < 20; i += 1) report(i, i, 200 + i * 100);
  assert.equal(engine.state!.results!.length, 20);
  assert.equal(engine.state!.results![0]!.id, 'p20');
});

test('last bird wins only once it has outlasted the rest, whatever the message order', () => {
  const { engine, tokens, report, go } = room('duel', 2, 'last_bird');
  engine.start(tokens[0]!);
  go(30_000);
  report(0, 4, 700);
  assert.equal(engine.state!.status, 'playing', 'opponent has not yet proven it flew longer');
  engine.preview(tokens[1]!, { score: 4, tick: 710, gameNumber: 1 });
  assert.equal(engine.state!.status, 'finished');
  assert.equal(engine.state!.results![0]!.id, 'p2');
});

test('time attack keeps the best run and ends on the clock', () => {
  const { engine, tokens, report, go, clock } = room('duel', 2, 'time_attack');
  engine.start(tokens[0]!);
  go(20_000);
  report(0, 6, 900);
  report(0, 2, 300);
  assert.equal(engine.state!.players[0]!.score, 6);
  assert.equal(engine.state!.status, 'playing');
  go(FLAPPY_TIME_ATTACK_MS);
  report(0, 6, 900, { final: true });
  clock.t += 3_000;
  engine.checkDeadlines();
  assert.equal(engine.state!.status, 'finished');
  assert.equal(engine.state!.results![0]!.id, 'p1');
});

test('a silent bird is ruled down and impossible scores are clamped', () => {
  const { engine, tokens, report, go, clock } = room('duel', 2);
  engine.start(tokens[0]!);
  go(1_000);
  report(0, 9999, 60);
  assert.ok(engine.state!.players[0]!.score <= 2);
  engine.checkDeadlines();
  clock.t += STALL_MS;
  engine.checkDeadlines();
  assert.equal(engine.state!.status, 'finished');
});

test('online stats are deduplicated and merge with old backups by max', () => {
  const items = new Map<string, string>();
  const storage = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
  assert.ok(recordFlappyOnlineMatch({ id: 'room-A-1', score: 7, won: true }, storage));
  assert.ok(!recordFlappyOnlineMatch({ id: 'room-A-1', score: 7, won: true }, storage));
  const local = { ...emptyBackup(), flappy: loadFlappyStats(storage) };
  const old = emptyBackup() as any;
  for (const key of ['onlineRuns', 'onlineWins', 'bestOnlineScore']) delete old.flappy.totals[key];
  old.flappy.totals.totalRuns = 4;
  for (const merged of [mergeBackup(local, old), mergeBackup(old, local)]) {
    const t = merged.flappy.totals;
    assert.deepEqual([t.totalRuns, t.onlineRuns, t.onlineWins, t.bestOnlineScore], [4, 1, 1, 7]);
  }
});
