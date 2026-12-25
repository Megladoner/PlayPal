// Pure 8-ball rules. Takes the match and the settled shot, returns the next match.
import { createRack } from './poolPhysics';
import {
  BALL_R, FOOT_SPOT, HEAD_STRING_X, TABLE_H, TABLE_W, groupOf,
  type Ball, type BallGroup, type PlayerIndex, type PoolMatch, type ShotRecord,
} from './poolTypes';

export function createMatch(seed = 1, breaker: PlayerIndex = 0): PoolMatch {
  return {
    balls: createRack(seed),
    current: breaker,
    groups: [null, null],
    isBreak: true,
    ballInHand: 'kitchen',
    foul: null,
    winner: null,
    winReason: null,
    shotCount: 0,
    message: 'Break shot',
  };
}

export const remainingIn = (balls: Ball[], group: BallGroup) =>
  balls.filter((b) => !b.pocketed && groupOf(b.id) === group).map((b) => b.id);

export function isValidCuePosition(balls: Ball[], x: number, y: number, kitchen: boolean): boolean {
  if (!(x >= BALL_R && x <= (kitchen ? HEAD_STRING_X : TABLE_W - BALL_R))) return false;
  if (!(y >= BALL_R && y <= TABLE_H - BALL_R)) return false;
  return balls.every(
    (b) => b.id === 0 || b.pocketed || (b.x - x) ** 2 + (b.y - y) ** 2 >= (2 * BALL_R) ** 2,
  );
}

/** Put a ball back on the table at the preferred spot, or the nearest free spot along the long string. */
function spot(balls: Ball[], id: number, x: number, y: number): void {
  const target = balls.find((b) => b.id === id)!;
  const free = (px: number) =>
    balls.every((b) => b.id === id || b.pocketed || (b.x - px) ** 2 + (b.y - y) ** 2 >= (2 * BALL_R) ** 2);
  let px = x;
  for (let step = 1; !free(px) && step < 2000; step += 1) {
    const next = x + (step % 2 ? 1 : -1) * Math.ceil(step / 2);
    if (next >= BALL_R && next <= TABLE_W - BALL_R) px = next;
  }
  Object.assign(target, { x: px, y, vx: 0, vy: 0, pocketed: false });
}

export function applyShot(
  match: PoolMatch,
  settled: Ball[],
  record: ShotRecord,
  names: [string, string] = ['Player 1', 'Player 2'],
): PoolMatch {
  if (match.winner !== null) return match;
  const balls = settled.map((b) => ({ ...b, vx: 0, vy: 0 }));
  const shooter = match.current;
  const opponent = (1 - shooter) as PlayerIndex;
  const groups: PoolMatch['groups'] = [...match.groups];
  const myGroup = groups[shooter];
  const potted = record.pocketedBallIds;
  const objects = potted.filter((id) => id !== 0 && id !== 8);
  const scratch = potted.includes(0);
  const first = record.firstContactBallId;
  const onEight = myGroup !== null && remainingIn(match.balls, myGroup).length === 0;

  let foul: string | null = null;
  if (match.isBreak) {
    const toRail = new Set(record.railContacts.filter((c) => c.ballId !== 0).map((c) => c.ballId));
    if (scratch) foul = 'Scratch on the break';
    else if (potted.length === 0 && toRail.size < 4) foul = 'Illegal break';
  } else {
    if (scratch) foul = 'Scratch';
    else if (first === null) foul = 'No ball hit';
    else if (onEight ? first !== 8 : first === 8 || (myGroup !== null && groupOf(first) !== myGroup)) {
      foul = 'Wrong ball first';
    } else if (potted.length === 0 && !record.railContacts.some((c) => c.afterContact)) {
      foul = 'No rail after contact';
    }
  }

  const base: PoolMatch = {
    ...match,
    balls,
    groups,
    isBreak: false,
    foul,
    shotCount: match.shotCount + 1,
    ballInHand: foul ? (match.isBreak ? 'kitchen' : 'anywhere') : 'none',
  };
  // A break foul means playing from behind the line, so bring the cue ball back there.
  const outOfKitchen = base.ballInHand === 'kitchen' && balls[0]!.x > HEAD_STRING_X;
  if (scratch || outOfKitchen) spot(balls, 0, 180, TABLE_H / 2);

  if (potted.includes(8)) {
    if (match.isBreak) {
      spot(balls, 8, FOOT_SPOT.x, FOOT_SPOT.y); // casual rule: re-spot
    } else {
      const winner = onEight && !foul ? shooter : opponent;
      const winReason = !onEight
        ? `${names[shooter]} pocketed the 8-ball early`
        : scratch
          ? `${names[shooter]} scratched on the 8-ball`
          : foul
            ? `${names[shooter]} fouled on the 8-ball shot`
            : `${names[shooter]} cleared the table and sank the 8-ball`;
      return { ...base, winner, winReason, ballInHand: 'none', message: winReason };
    }
  }

  if (!match.isBreak && !foul && myGroup === null && objects.length > 0) {
    const claimed = groupOf(objects[0]!)!;
    groups[shooter] = claimed;
    groups[opponent] = claimed === 'solids' ? 'stripes' : 'solids';
  }

  const keeps =
    !foul &&
    (match.isBreak
      ? potted.length > 0
      : objects.some((id) => groups[shooter] !== null && groupOf(id) === groups[shooter]));
  const current = keeps ? shooter : opponent;
  const message = foul
    ? `Foul: ${foul.toLowerCase()}. ${names[opponent]} has ball in hand${match.isBreak ? ' behind the line' : ''}`
    : match.groups[shooter] === null && groups[shooter]
      ? `${names[shooter]} takes ${groups[shooter]}`
      : keeps
        ? `${names[shooter]} shoots again`
        : `${names[current]}’s turn`;
  return { ...base, current, message };
}
