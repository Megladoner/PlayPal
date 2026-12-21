import type { Color } from 'chess.js';
import { defaultPieces } from 'react-chessboard';
import type { PromotionPiece } from './chessUtils';

const PROMOTION_OPTIONS: Array<{ symbol: PromotionPiece; label: string }> = [
  { symbol: 'q', label: 'Queen' },
  { symbol: 'r', label: 'Rook' },
  { symbol: 'b', label: 'Bishop' },
  { symbol: 'n', label: 'Knight' },
];

export function ConfirmLeaveModal({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chess-leave-title"
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center">
        <div>
          <h2 id="chess-leave-title" className="font-display text-2xl font-bold text-white">
            Leave this game?
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
            Returning to setup will end the current match.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="chess-leave-cancel"
            onClick={onCancel}
            className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            Keep playing
          </button>
          <button
            type="button"
            data-testid="chess-leave-confirm"
            onClick={onConfirm}
            className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
          >
            Back to setup
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmResignModal({
  playerName,
  onCancel,
  onConfirm,
}: {
  playerName: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chess-resign-title"
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center">
        <div>
          <h2 id="chess-resign-title" className="font-display text-2xl font-bold text-white">
            Resign this game?
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
            {playerName} forfeits the match.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="chess-resign-cancel"
            onClick={onCancel}
            className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="chess-resign-confirm"
            onClick={onConfirm}
            className="h-10 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-display font-bold text-sm transition-colors cursor-pointer"
          >
            Resign
          </button>
        </div>
      </div>
    </div>
  );
}

export function DrawOfferModal({
  offererName,
  recipientName,
  rotated,
  onAccept,
  onDecline,
}: {
  offererName: string;
  recipientName: string;
  rotated: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chess-draw-offer-title"
    >
      <div
        data-testid="chess-draw-offer-dialog"
        data-rotated={rotated ? 'true' : 'false'}
        className={`player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center ${
          rotated ? 'rotate-180 ui-modal-card-rotated' : 'ui-modal-card'
        }`}
      >
        <div>
          <h2 id="chess-draw-offer-title" className="font-display text-2xl font-bold text-white">
            Draw Offered
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
            {offererName} offers a draw to {recipientName}.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="chess-draw-decline"
            onClick={onDecline}
            className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            Decline
          </button>
          <button
            type="button"
            data-testid="chess-draw-accept"
            onClick={onAccept}
            className="h-10 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}

export function PromotionModal({
  color,
  rotated,
  onChoose,
  onCancel,
}: {
  color: Color;
  rotated: boolean;
  onChoose: (piece: PromotionPiece) => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chess-promotion-title"
    >
      <div
        data-testid="chess-promotion-dialog"
        data-rotated={rotated ? 'true' : 'false'}
        className={`player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center ${
          rotated ? 'rotate-180 ui-modal-card-rotated' : 'ui-modal-card'
        }`}
      >
        <h2 id="chess-promotion-title" className="font-display text-2xl font-bold text-white">
          Promote Pawn
        </h2>

        <div className="grid grid-cols-4 gap-2">
          {PROMOTION_OPTIONS.map(({ symbol, label }) => {
            const pieceKey = `${color}${symbol.toUpperCase()}`;
            const renderPiece = defaultPieces[pieceKey];
            return (
              <button
                key={symbol}
                type="button"
                data-testid={`promote-${symbol}`}
                aria-label={`Promote to ${label}`}
                onClick={() => onChoose(symbol)}
                className="aspect-square rounded-xl bg-[#052654] hover:bg-[#0d468c] border-2 border-amber-300/60 hover:border-amber-300 p-1.5 flex flex-col items-center justify-center transition-colors cursor-pointer"
              >
                {renderPiece?.({ svgStyle: { width: '100%', height: '100%' } })}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
