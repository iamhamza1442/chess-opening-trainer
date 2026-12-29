import React, { useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { BoardArrow, BoardThemeId, PieceSide, SquareHighlight } from '../types';
import { ChessPieceSvg } from './ChessPieces';

interface ChessboardProps {
  fen: string;
  orientation: PieceSide;
  interactive: boolean;
  allowedSide?: PieceSide;
  theme: BoardThemeId;
  showCoordinates: boolean;
  lastMove: { from: string; to: string } | null;
  wrongMove: { from: string; to: string } | null;
  arrows: BoardArrow[];
  highlights?: SquareHighlight[];
  onMoveAttempt: (from: string, to: string) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function squareToCoords(square: string, orientation: PieceSide): { x: number; y: number } {
  const fileIdx = square.charCodeAt(0) - 97; // 0..7
  const rankNum = Number(square[1]); // 1..8
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? 8 - rankNum : rankNum - 1;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const Chessboard: React.FC<ChessboardProps> = ({
  fen,
  orientation,
  interactive,
  allowedSide,
  theme,
  showCoordinates,
  lastMove,
  wrongMove,
  arrows,
  highlights = [],
  onMoveAttempt,
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [draggingFrom, setDraggingFrom] = useState<string | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const highlightMap = useMemo(() => {
    const map = new Map<string, SquareHighlight>();
    for (const h of highlights) {
      map.set(h.square, h);
    }
    return map;
  }, [highlights]);

  const chess = useMemo(() => {
    const c = new Chess();
    c.load(fen);
    return c;
  }, [fen]);

  const checkKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const board = chess.board();
    for (let r = 0; r < 8; r += 1) {
      for (let f = 0; f < 8; f += 1) {
        const piece = board[r][f];
        if (piece && piece.type === 'k' && piece.color === turn) {
          return piece.square;
        }
      }
    }
    return null;
  }, [chess]);

  const legalTargets = useMemo(() => {
    const source = draggingFrom || selectedSquare;
    if (!source || !interactive) return new Map<string, boolean>();
    const moves = chess.moves({ square: source as Square, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, draggingFrom, selectedSquare, interactive]);

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const canSelectPiece = (sq: string): boolean => {
    if (!interactive) return false;
    const piece = chess.get(sq as Square);
    if (!piece) return false;
    if (piece.color !== chess.turn()) return false;
    if (allowedSide && piece.color !== allowedSide) return false;
    return true;
  };

  const getSquareFromPointer = (clientX: number, clientY: number): string | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const col = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const row = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
    const file = displayFiles[col];
    const rank = displayRanks[row];
    return `${file}${rank}`;
  };

  const handleSquareClick = (sq: string) => {
    if (!interactive) return;

    if (selectedSquare && legalTargets.has(sq)) {
      const from = selectedSquare;
      setSelectedSquare(null);
      onMoveAttempt(from, sq);
      return;
    }

    if (selectedSquare === sq) {
      setSelectedSquare(null);
      return;
    }

    if (canSelectPiece(sq)) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent, sq: string) => {
    if (!interactive || e.button !== 0) return;
    if (!canSelectPiece(sq)) return;

    const el = boardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    setSelectedSquare(sq);
    setDraggingFrom(sq);
    setDragPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingFrom) return;
    const el = boardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setDragPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!draggingFrom) return;
    const from = draggingFrom;
    const targetSq = getSquareFromPointer(e.clientX, e.clientY);
    setDraggingFrom(null);
    setDragPos(null);

    if (targetSq && targetSq !== from && legalTargets.has(targetSq)) {
      setSelectedSquare(null);
      onMoveAttempt(from, targetSq);
    }
  };

  const draggingPiece = draggingFrom ? chess.get(draggingFrom as Square) : null;

  return (
    <div
      ref={boardRef}
      id="interactive-chessboard"
      className={`chessboard theme-${theme} ${wrongMove ? 'is-shaking' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        setDraggingFrom(null);
        setDragPos(null);
      }}
      role="application"
      aria-label="Interactive chessboard"
    >
      <div className="board-grid">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}`;
            const fileIndex = file.charCodeAt(0) - 97;
            const rankNum = Number(rank);
            const isLight = (fileIndex + rankNum) % 2 === 1;
            const piece = chess.get(sq as Square);

            const isSelected = selectedSquare === sq;
            const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
            const isWrong = wrongMove?.from === sq || wrongMove?.to === sq;
            const isCheck = checkKingSquare === sq;
            const isLegalTarget = legalTargets.has(sq);
            const isCaptureTarget = legalTargets.get(sq) === true;
            const isBeingDragged = draggingFrom === sq;
            const cueHighlight = highlightMap.get(sq);

            const showRankLabel = showCoordinates && fIdx === 0;
            const showFileLabel = showCoordinates && rIdx === 7;

            return (
              <div
                key={sq}
                data-square={sq}
                className={[
                  'board-square',
                  isLight ? 'sq-light' : 'sq-dark',
                  isLastMove ? 'sq-last-move' : '',
                  isSelected ? 'sq-selected' : '',
                  isWrong ? 'sq-wrong' : '',
                  isCheck ? 'sq-check' : '',
                  cueHighlight ? `sq-cue sq-cue-${cueHighlight.kind}` : '',
                  canSelectPiece(sq) || isLegalTarget ? 'sq-interactive' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => handleSquareClick(sq)}
                onPointerDown={(e) => handlePointerDown(e, sq)}
              >
                {showRankLabel && <span className="coord coord-rank">{rank}</span>}
                {showFileLabel && <span className="coord coord-file">{file}</span>}
                {cueHighlight && cueHighlight.label && (
                  <span className={`sq-cue-badge badge-${cueHighlight.kind}`}>
                    {cueHighlight.label}
                  </span>
                )}

                {isLegalTarget && !isCaptureTarget && <span className="legal-dot" />}
                {isLegalTarget && isCaptureTarget && <span className="legal-ring" />}

                {piece && (
                  <div className={`piece-wrapper ${isBeingDragged ? 'is-ghost' : ''}`}>
                    <ChessPieceSvg type={piece.type} color={piece.color} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {arrows.length > 0 && (
        <svg className="board-arrows-layer" viewBox="0 0 800 800" aria-hidden="true">
          <defs>
            <marker
              id="arrow-head-coach"
              markerWidth="4.2"
              markerHeight="4.2"
              refX="2.4"
              refY="2.1"
              orient="auto"
            >
              <path d="M 0,0 L 4.2,2.1 L 0,4.2 z" fill="rgba(129, 182, 76, 0.9)" />
            </marker>
            <marker
              id="arrow-head-hint"
              markerWidth="4.2"
              markerHeight="4.2"
              refX="2.4"
              refY="2.1"
              orient="auto"
            >
              <path d="M 0,0 L 4.2,2.1 L 0,4.2 z" fill="rgba(240, 180, 62, 0.94)" />
            </marker>
            <marker
              id="arrow-head-warning"
              markerWidth="4.2"
              markerHeight="4.2"
              refX="2.4"
              refY="2.1"
              orient="auto"
            >
              <path d="M 0,0 L 4.2,2.1 L 0,4.2 z" fill="rgba(224, 90, 71, 0.92)" />
            </marker>
            <marker
              id="arrow-head-threat"
              markerWidth="3.8"
              markerHeight="3.8"
              refX="2.2"
              refY="1.9"
              orient="auto"
            >
              <path d="M 0,0 L 3.8,1.9 L 0,3.8 z" fill="rgba(224, 90, 71, 0.78)" />
            </marker>
            <marker
              id="arrow-head-plan"
              markerWidth="3.8"
              markerHeight="3.8"
              refX="2.2"
              refY="1.9"
              orient="auto"
            >
              <path d="M 0,0 L 3.8,1.9 L 0,3.8 z" fill="rgba(101, 168, 230, 0.85)" />
            </marker>
          </defs>
          {arrows.map((arrow, idx) => {
            const start = squareToCoords(arrow.from, orientation);
            const end = squareToCoords(arrow.to, orientation);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy) || 1;
            const shortenStart = arrow.dashed ? 22 : 18;
            const shortenEnd = arrow.dashed ? 26 : 24;
            const x1 = start.x + (dx / len) * shortenStart;
            const y1 = start.y + (dy / len) * shortenStart;
            const x2 = end.x - (dx / len) * shortenEnd;
            const y2 = end.y - (dy / len) * shortenEnd;
            const strokeColor =
              arrow.color === 'coach'
                ? 'rgba(129, 182, 76, 0.9)'
                : arrow.color === 'hint'
                  ? 'rgba(240, 180, 62, 0.94)'
                  : arrow.color === 'warning'
                    ? 'rgba(224, 90, 71, 0.92)'
                    : arrow.color === 'threat'
                      ? 'rgba(224, 90, 71, 0.78)'
                      : 'rgba(101, 168, 230, 0.85)';

            return (
              <line
                key={`${arrow.from}-${arrow.to}-${arrow.color}-${idx}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={arrow.dashed ? '11' : '15'}
                strokeDasharray={arrow.dashed ? '18 14' : undefined}
                strokeLinecap="round"
                markerEnd={`url(#arrow-head-${arrow.color})`}
              />
            );
          })}
        </svg>
      )}

      {draggingPiece && dragPos && (
        <div
          className="dragging-piece-overlay"
          style={{
            transform: `translate(${dragPos.x}px, ${dragPos.y}px) translate(-50%, -50%)`,
          }}
        >
          <ChessPieceSvg type={draggingPiece.type} color={draggingPiece.color} />
        </div>
      )}
    </div>
  );
};
