export type ChessAiLevelId =
  | 'rookie'
  | 'casual'
  | 'club'
  | 'strong'
  | 'expert'
  | 'master'
  | 'grandmaster';

export interface ChessAiLevel {
  id: ChessAiLevelId;
  label: string;
  randomChance: number;
  limitStrength: boolean;
  uciElo?: number;
  skillLevel?: number;
  depth?: number;
  movetime?: number;
}

export const CHESS_AI_LEVELS: ChessAiLevel[] = [
  { id: 'rookie', label: 'Rookie', randomChance: 0.4, limitStrength: false, skillLevel: 0, depth: 1 },
  { id: 'casual', label: 'Casual', randomChance: 0.15, limitStrength: false, skillLevel: 0, depth: 3 },
  { id: 'club', label: 'Club', randomChance: 0, limitStrength: true, uciElo: 1400, movetime: 800 },
  { id: 'strong', label: 'Strong', randomChance: 0, limitStrength: true, uciElo: 1800, movetime: 800 },
  { id: 'expert', label: 'Expert', randomChance: 0, limitStrength: true, uciElo: 2200, movetime: 800 },
  { id: 'master', label: 'Master', randomChance: 0, limitStrength: true, uciElo: 2600, movetime: 800 },
  { id: 'grandmaster', label: 'Grandmaster', randomChance: 0, limitStrength: false, skillLevel: 20, movetime: 2000 },
];

export function getChessAiLevel(id: ChessAiLevelId): ChessAiLevel {
  return CHESS_AI_LEVELS.find((l) => l.id === id) ?? CHESS_AI_LEVELS[2];
}

const ENGINE_URL = '/stockfish/stockfish-19-lite-single.js';
const LOAD_TIMEOUT_MS = 15_000;
const READY_TIMEOUT_MS = 10_000;

interface ActiveSearch {
  id: number;
  resolve: (bestMove: string | null) => void;
  reject: (err: Error) => void;
  stopped: boolean;
}

export class StockfishClient {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private disposed = false;
  private searchCounter = 0;
  private activeSearch: ActiveSearch | null = null;
  private pendingStoppedBestMoves = 0;
  private readyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void; timer: number }> = [];
  private uciWaiters: Array<{ resolve: () => void; reject: (err: Error) => void; timer: number }> = [];
  private lastAppliedOptionKey: string | null = null;

  public async init(): Promise<void> {
    if (this.disposed) {
      throw new Error('Engine was disposed.');
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<void>((resolve, reject) => {
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        this.rejectAllWaiters(err);
        this.terminateWorkerOnly();
        this.initPromise = null;
        reject(err);
      };

      try {
        const worker = new Worker(ENGINE_URL);
        this.worker = worker;

        worker.onmessage = (event: MessageEvent<unknown>) => {
          const line = String(event.data ?? '').trim();
          if (!line) return;
          this.handleLine(line);
        };

        worker.onerror = (event) => {
          const msg = event.message || 'Failed to load Stockfish worker.';
          if (!settled) {
            fail(new Error(msg));
          } else {
            const err = new Error(msg);
            this.rejectAllWaiters(err);
            if (this.activeSearch) {
              const s = this.activeSearch;
              this.activeSearch = null;
              s.reject(err);
            }
            this.terminateWorkerOnly();
            this.initPromise = null;
          }
        };

        worker.onmessageerror = () => {
          const err = new Error('Stockfish worker message error.');
          if (!settled) {
            fail(err);
          }
        };

        const timer = window.setTimeout(() => {
          fail(new Error('Stockfish engine timed out while loading.'));
        }, LOAD_TIMEOUT_MS);

        this.uciWaiters.push({
          resolve: () => {
            window.clearTimeout(timer);
            if (settled) return;
            settled = true;
            resolve();
          },
          reject: (err) => {
            window.clearTimeout(timer);
            fail(err);
          },
          timer,
        });

        worker.postMessage('uci');
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Could not start Stockfish worker.'));
      }
    });

    return this.initPromise;
  }

  private handleLine(line: string): void {
    if (line === 'uciok') {
      const waiters = this.uciWaiters.splice(0, this.uciWaiters.length);
      for (const w of waiters) {
        window.clearTimeout(w.timer);
        w.resolve();
      }
      return;
    }

    if (line === 'readyok') {
      const waiters = this.readyWaiters.splice(0, this.readyWaiters.length);
      for (const w of waiters) {
        window.clearTimeout(w.timer);
        w.resolve();
      }
      return;
    }

    if (line.startsWith('bestmove')) {
      if (this.pendingStoppedBestMoves > 0) {
        this.pendingStoppedBestMoves -= 1;
        return;
      }
      const search = this.activeSearch;
      if (!search) return;
      this.activeSearch = null;
      if (search.stopped) {
        search.resolve(null);
        return;
      }
      const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);
      search.resolve(match ? match[1].toLowerCase() : null);
    }
  }

  private rejectAllWaiters(err: Error): void {
    const uci = this.uciWaiters.splice(0, this.uciWaiters.length);
    for (const w of uci) {
      window.clearTimeout(w.timer);
      w.reject(err);
    }
    const ready = this.readyWaiters.splice(0, this.readyWaiters.length);
    for (const w of ready) {
      window.clearTimeout(w.timer);
      w.reject(err);
    }
  }

  private waitForReady(): Promise<void> {
    if (!this.worker || this.disposed) {
      return Promise.reject(new Error('Stockfish worker is not available.'));
    }
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w.timer !== timer);
        reject(new Error('Stockfish engine did not respond in time.'));
      }, READY_TIMEOUT_MS);

      this.readyWaiters.push({ resolve, reject, timer });
      this.worker!.postMessage('isready');
    });
  }

  public cancelSearch(): void {
    this.searchCounter++;
    if (this.activeSearch && !this.activeSearch.stopped) {
      this.activeSearch.stopped = true;
      const stoppedSearch = this.activeSearch;
      this.activeSearch = null;
      this.pendingStoppedBestMoves += 1;
      stoppedSearch.resolve(null);
      try {
        this.worker?.postMessage('stop');
      } catch {
        // ignore postMessage errors on closed worker
      }
    }
  }

  public async findBestMove(
    fen: string,
    level: ChessAiLevel,
    maxMovetimeMs?: number,
  ): Promise<string | null> {
    const mySearchId = ++this.searchCounter;

    // Cancel any in-flight search before initializing/running the next one
    if (this.activeSearch) {
      this.cancelSearch();
    }

    await this.init();
    if (this.disposed || mySearchId !== this.searchCounter || !this.worker) {
      return null;
    }

    // Flush any pending stopped search before configuring or starting a new search
    await this.waitForReady();
    if (this.disposed || mySearchId !== this.searchCounter || !this.worker) {
      return null;
    }

    const optionKey = level.limitStrength
      ? `limit:${level.uciElo ?? 1400}`
      : `skill:${level.skillLevel ?? 20}`;

    if (this.lastAppliedOptionKey !== optionKey) {
      if (level.limitStrength) {
        this.worker.postMessage('setoption name UCI_LimitStrength value true');
        this.worker.postMessage(`setoption name UCI_Elo value ${level.uciElo ?? 1400}`);
      } else {
        this.worker.postMessage('setoption name UCI_LimitStrength value false');
        this.worker.postMessage(`setoption name Skill Level value ${level.skillLevel ?? 20}`);
      }
      this.lastAppliedOptionKey = optionKey;
      await this.waitForReady();
      if (this.disposed || mySearchId !== this.searchCounter || !this.worker) {
        return null;
      }
    }

    return new Promise<string | null>((resolve, reject) => {
      if (this.disposed || mySearchId !== this.searchCounter || !this.worker) {
        resolve(null);
        return;
      }

      const search: ActiveSearch = {
        id: mySearchId,
        resolve,
        reject,
        stopped: false,
      };
      this.activeSearch = search;

      this.worker.postMessage(`position fen ${fen}`);
      if (typeof level.depth === 'number') {
        if (typeof maxMovetimeMs === 'number' && maxMovetimeMs < 500) {
          this.worker.postMessage(`go movetime ${Math.max(50, Math.floor(maxMovetimeMs))}`);
        } else {
          this.worker.postMessage(`go depth ${level.depth}`);
        }
      } else {
        const baseMovetime = level.movetime ?? 800;
        const movetime =
          typeof maxMovetimeMs === 'number'
            ? Math.max(50, Math.min(baseMovetime, Math.floor(maxMovetimeMs)))
            : baseMovetime;
        this.worker.postMessage(`go movetime ${movetime}`);
      }
    });
  }

  private terminateWorkerOnly(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore terminate errors
      }
      this.worker = null;
    }
    this.lastAppliedOptionKey = null;
    this.pendingStoppedBestMoves = 0;
  }

  public dispose(): void {
    this.disposed = true;
    this.cancelSearch();
    this.rejectAllWaiters(new Error('Engine disposed.'));
    this.terminateWorkerOnly();
    this.initPromise = null;
  }
}
