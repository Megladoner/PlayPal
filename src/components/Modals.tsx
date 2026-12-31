import { Crown, Home, Play, RotateCcw, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import { COLOR_THEME } from '../game/boardGeometry';
import { getFinalStandings } from '../game/ludoEngine';
import type { LudoGameState } from '../game/types';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onExitToTitle: () => void;
  confirmExitOnLeave?: boolean;
  hideRestart?: boolean;
  leaveLabel?: string;
}

export function PauseModal({
  onResume,
  onRestart,
  onExitToTitle,
  confirmExitOnLeave = false,
  hideRestart = false,
  leaveLabel = 'Back to Lobby',
}: PauseModalProps) {
  const [confirmingExit, setConfirmingExit] = useState(false);

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/65"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[360px] rounded-2xl p-6 text-center flex flex-col gap-5">
        {confirmingExit ? (
          <>
            <div>
              <h2 id="pause-title" className="font-display text-2xl font-bold text-white">
                Leave current match?
              </h2>
              <p className="text-sm text-blue-100/85 mt-1">
                Your current board progress will be lost.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingExit(false)}
                className="h-11 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="ludo-confirm-leave-btn"
                onClick={onExitToTitle}
                className="h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
              >
                Leave
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2 id="pause-title" className="font-display text-3xl font-bold text-white">
                Paused
              </h2>
              <p className="text-sm text-blue-100/85 mt-1">Take a breather — your board is saved.</p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onResume}
                className="h-11 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume Match</span>
              </button>
              {!hideRestart && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-semibold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Restart Game</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (confirmExitOnLeave) {
                    setConfirmingExit(true);
                  } else {
                    onExitToTitle();
                  }
                }}
                className="h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>{leaveLabel}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface VictoryModalProps {
  state: LudoGameState;
  onPlayAgain: () => void;
  onExitToTitle: () => void;
  isRoomMode?: boolean;
  rematchReadyCount?: number;
  rematchTotalCount?: number;
  iVotedRematch?: boolean;
  otherRematchVoters?: string[];
  waitingForNames?: string[];
  onCancelRematch?: () => void;
}

export function VictoryModal({
  state,
  onPlayAgain,
  onExitToTitle,
  isRoomMode = false,
  rematchReadyCount = 0,
  rematchTotalCount = 1,
  iVotedRematch = false,
  otherRematchVoters = [],
  waitingForNames = [],
  onCancelRematch,
}: VictoryModalProps) {
  const standings = getFinalStandings(state);
  const winner = standings[0];
  const needsMutualRematch = isRoomMode && rematchTotalCount > 1;
  const incomingRematchRequest = needsMutualRematch && !iVotedRematch && otherRematchVoters.length > 0;

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-title"
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[440px] rounded-2xl p-6 flex flex-col gap-5">
        <div className="text-center">
          <div className="w-14 h-14 mx-auto mb-2 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
            <Trophy className="w-8 h-8" />
          </div>
          <h2 id="victory-title" className="font-display text-3xl font-bold text-white">
            {winner.player.name} Wins!
          </h2>
          <p className="text-sm text-blue-100/85 mt-1 tabular-nums">
            Finished in {state.turnNumber} turns
          </p>
        </div>

        {/* Standings table */}
        <div className="flex flex-col gap-2">
          {standings.map((row) => {
            const theme = COLOR_THEME[row.player.color];
            return (
              <div
                key={row.player.id}
                className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-[#052654] border border-white/15"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-display font-bold text-base w-6 text-amber-300 tabular-nums shrink-0">
                    {row.rank === 1 ? <Crown className="w-4 h-4 inline" /> : `#${row.rank}`}
                  </span>
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white/70"
                    style={{ backgroundColor: theme.primary }}
                  />
                  <span className="font-semibold text-sm text-white truncate">
                    {row.player.name}
                  </span>
                </div>
                <div className="text-xs text-blue-100/85 tabular-nums whitespace-nowrap">
                  {row.finishedCount}/4 home · {row.stats.captures} capt · {row.stats.sixesRolled} sixes
                </div>
              </div>
            );
          })}
        </div>

        {needsMutualRematch && (rematchReadyCount > 0 || iVotedRematch) && (
          <div
            data-testid="ludo-rematch-status"
            className="rounded-xl bg-[#052654] border border-amber-400/50 px-3.5 py-2 text-center text-xs font-semibold text-amber-200"
          >
            {incomingRematchRequest ? (
              <span>
                {otherRematchVoters.length === 1
                  ? `${otherRematchVoters[0]} wants a rematch!`
                  : `${otherRematchVoters.join(', ')} want a rematch!`}{' '}
                ({rematchReadyCount}/{rematchTotalCount} ready)
              </span>
            ) : (
              <span>
                {waitingForNames.length > 0
                  ? `Waiting for ${waitingForNames.join(', ')}…`
                  : 'Waiting for everyone…'}{' '}
                ({rematchReadyCount}/{rematchTotalCount})
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-start="true"
            data-testid="ludo-rematch-btn"
            onClick={() => {
              if (needsMutualRematch && iVotedRematch && onCancelRematch) {
                onCancelRematch();
              } else {
                onPlayAgain();
              }
            }}
            className={`h-11 rounded-xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 transition-colors cursor-pointer px-2 ${
              needsMutualRematch && iVotedRematch
                ? 'bg-amber-400/25 hover:bg-amber-400/35 border border-amber-300/70 text-amber-100'
                : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
            } ${incomingRematchRequest ? 'flappy-rematch-pulse' : ''}`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {needsMutualRematch
                ? iVotedRematch
                  ? `Cancel (${rematchReadyCount}/${rematchTotalCount})`
                  : incomingRematchRequest
                    ? `Accept (${rematchReadyCount}/${rematchTotalCount})`
                    : 'Rematch'
                : 'Play Again'}
            </span>
          </button>
          <button
            type="button"
            onClick={onExitToTitle}
            className="h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>{isRoomMode ? 'Leave Room' : 'Lobby'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[420px] rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="rules-title" className="font-display text-2xl font-bold text-white">
            How to Play Ludo
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-blue-100 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ul className="space-y-2.5 text-sm text-blue-50 leading-relaxed">
          <li>
            <strong className="text-amber-300">Start:</strong> Roll a <strong>6</strong> to bring a pin out of your home base onto your colored start square.
          </li>
          <li>
            <strong className="text-amber-300">Bonus rolls:</strong> Rolling a 6, capturing an opponent pin, or reaching the center home awards an extra roll.
          </li>
          <li>
            <strong className="text-amber-300">Triple 6 rule:</strong> Three 6s in a row forfeits the turn and passes play to the next player.
          </li>
          <li>
            <strong className="text-amber-300">Safe squares:</strong> All 4 colored start squares and the 4 star cells protect pins from capture.
          </li>
          <li>
            <strong className="text-amber-300">Winning:</strong> Bring all 4 pins around the track and into the center triangle with an exact dice roll.
          </li>
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
