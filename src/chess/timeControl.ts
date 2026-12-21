export type TimeControlId =
  | 'none'
  | '1+0'
  | '3+0'
  | '3+2'
  | '5+0'
  | '10+0'
  | '15+10';

export interface TimeControl {
  id: TimeControlId;
  label: string;
  initialMs: number;
  incrementMs: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { id: 'none', label: 'No limit', initialMs: 0, incrementMs: 0 },
  { id: '1+0', label: '1+0', initialMs: 60_000, incrementMs: 0 },
  { id: '3+0', label: '3+0', initialMs: 180_000, incrementMs: 0 },
  { id: '3+2', label: '3+2', initialMs: 180_000, incrementMs: 2_000 },
  { id: '5+0', label: '5+0', initialMs: 300_000, incrementMs: 0 },
  { id: '10+0', label: '10+0', initialMs: 600_000, incrementMs: 0 },
  { id: '15+10', label: '15+10', initialMs: 900_000, incrementMs: 10_000 },
];

export function getTimeControl(id: TimeControlId): TimeControl {
  return TIME_CONTROLS.find((tc) => tc.id === id) ?? TIME_CONTROLS[0];
}

export function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 10_000) {
    const secs = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  const totalSeconds = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function computeAiMovetimeCapMs(remainingMs: number): number {
  if (remainingMs <= 1_200) {
    return Math.max(50, Math.floor(remainingMs * 0.35));
  }
  if (remainingMs <= 5_000) {
    return Math.max(80, Math.floor(remainingMs * 0.25));
  }
  return Math.max(120, Math.floor(remainingMs * 0.12));
}
