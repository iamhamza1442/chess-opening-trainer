import { Chess, type Color, type Move, type PieceSymbol } from 'chess.js';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 0,
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

export interface MoveAnalysis {
  evalScore: number; // White's perspective in pawns (positive = White better)
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  isCheck: boolean;
  turn: Color;
  materialAdvantage: number; // White - Black in pawns
  headline: string;
}

export interface SuggestedMove {
  from: string;
  to: string;
  san: string;
  promotion?: PieceSymbol;
  reason: string;
  evalAfter: number;
  isMate: boolean;
}

function evaluateBoard(chess: Chess): number {
  if (chess.isCheckmate()) {
    // The side to move has been checkmated
    return chess.turn() === 'w' ? -99 : 99;
  }
  if (chess.isDraw() || chess.isStalemate()) {
    return 0;
  }

  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (!piece) continue;
      const sign = piece.color === 'w' ? 1 : -1;
      let val = PIECE_VALUES[piece.type];

      const sq = piece.square;
      if (CENTER_SQUARES.has(sq)) {
        val += piece.type === 'p' ? 32 : 28;
      } else if (EXTENDED_CENTER.has(sq)) {
        val += piece.type === 'p' ? 12 : 16;
      }

      // Encourage piece development off the back rank
      if (piece.type === 'n' || piece.type === 'b') {
        const homeRank = piece.color === 'w' ? '1' : '8';
        if (sq[1] !== homeRank) val += 18;
      }

      // Slight bonus for advancing central/attacking pawns
      if (piece.type === 'p') {
        const rank = Number(sq[1]);
        const advance = piece.color === 'w' ? rank - 2 : 7 - rank;
        if (sq[0] === 'd' || sq[0] === 'e') {
          val += advance * 9;
        } else if (sq[0] === 'f' || sq[0] === 'g' || sq[0] === 'h') {
          val += advance * 3;
        }
      }

      // Reward castled king safety
      if (piece.type === 'k') {
        if (piece.color === 'w' && (sq === 'g1' || sq === 'c1')) val += 35;
        if (piece.color === 'b' && (sq === 'g8' || sq === 'c8')) val += 35;
      }

      score += sign * val;
    }
  }

  // Mobility bonus for side to move
  const mobility = chess.moves().length * 2.2;
  score += chess.turn() === 'w' ? mobility : -mobility;

  // Check bonus
  if (chess.inCheck()) {
    score += chess.turn() === 'w' ? -25 : 25;
  }

  return Math.round((score / 100) * 10) / 10;
}

export function getMaterialDiff(chess: Chess): number {
  let diff = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (!piece) continue;
      const sign = piece.color === 'w' ? 1 : -1;
      diff += sign * PIECE_VALUES[piece.type];
    }
  }
  return Math.round((diff / 100) * 10) / 10;
}

function describeMoveReason(move: Move, afterChess: Chess): string {
  if (afterChess.isCheckmate()) {
    return `Checkmate! ${move.san} traps the enemy king with zero escapes.`;
  }
  if (afterChess.inCheck()) {
    return `Check! ${move.san} forces the opponent’s king to respond under pressure.`;
  }
  if (move.captured) {
    const capName: Record<PieceSymbol, string> = {
      p: 'pawn',
      n: 'knight',
      b: 'bishop',
      r: 'rook',
      q: 'queen',
      k: 'king',
    };
    return `Wins the ${capName[move.captured]} on ${move.to} and increases your material edge.`;
  }
  if (move.flags.includes('k') || move.flags.includes('q')) {
    return 'Castles your king to safety and brings a rook into the attack.';
  }
  if (CENTER_SQUARES.has(move.to)) {
    return `Fights directly for the central ${move.to} square to squeeze your opponent.`;
  }
  if (move.piece === 'n' || move.piece === 'b') {
    return `Brings your ${move.piece === 'n' ? 'knight' : 'bishop'} into the attack toward the enemy king.`;
  }
  if (move.piece === 'r' || move.piece === 'q') {
    return `Activates a heavy piece along an open line to build attacking pressure.`;
  }
  return `Gains space and opens diagonals to push your advantage forward.`;
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number): number {
  if (depth === 0 || chess.isGameOver()) {
    const ev = evaluateBoard(chess);
    return chess.turn() === 'w' ? ev : -ev;
  }

  const moves = chess.moves({ verbose: true });
  // Order captures and checks first for better pruning
  moves.sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUES[a.captured] : 0) + (a.san.includes('+') ? 150 : 0) + (a.san.includes('#') ? 9999 : 0);
    const scoreB = (b.captured ? PIECE_VALUES[b.captured] : 0) + (b.san.includes('+') ? 150 : 0) + (b.san.includes('#') ? 9999 : 0);
    return scoreB - scoreA;
  });

  // Limit branching on deeper search to stay instant in browser
  const capped = moves.slice(0, depth >= 2 ? 22 : moves.length);
  let best = -Infinity;

  for (const m of capped) {
    chess.move(m);
    const val = -negamax(chess, depth - 1, -beta, -alpha);
    chess.undo();
    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  return best;
}

export function analyzePosition(fen: string): MoveAnalysis {
  const chess = new Chess(fen);
  const evalScore = evaluateBoard(chess);
  const isCheckmate = chess.isCheckmate();
  const isStalemate = chess.isStalemate();
  const isDraw = chess.isDraw();
  const isCheck = chess.inCheck();
  const materialAdvantage = getMaterialDiff(chess);

  let headline = 'Equal Position';
  if (isCheckmate) {
    headline = chess.turn() === 'b' ? 'Checkmate! White Wins!' : 'Checkmate! Black Wins!';
  } else if (isStalemate) {
    headline = 'Stalemate — Draw';
  } else if (isDraw) {
    headline = 'Draw Position';
  } else if (isCheck) {
    headline = chess.turn() === 'w' ? 'White King in Check!' : 'Black King in Check!';
  } else if (evalScore >= 5) {
    headline = 'Winning Attack for White';
  } else if (evalScore >= 1.8) {
    headline = 'Big Advantage for White';
  } else if (evalScore >= 0.7) {
    headline = 'Clear Edge for White';
  } else if (evalScore <= -5) {
    headline = 'Winning Attack for Black';
  } else if (evalScore <= -1.8) {
    headline = 'Big Advantage for Black';
  } else if (evalScore <= -0.7) {
    headline = 'Clear Edge for Black';
  }

  return {
    evalScore,
    isCheckmate,
    isStalemate,
    isDraw,
    isCheck,
    turn: chess.turn(),
    materialAdvantage,
    headline,
  };
}

/**
 * Finds the best attacking move for the side to move using a fast
 * 2-ply tactical search (instant checkmate detection + captures/checks/space).
 */
export function findBestAttackMove(fen: string): SuggestedMove | null {
  const chess = new Chess(fen);
  if (chess.isGameOver()) return null;

  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  let bestMove: Move | null = null;
  let bestScore = -Infinity;
  let bestEvalWhite = 0;

  for (const m of moves) {
    chess.move(m);
    if (chess.isCheckmate()) {
      const reason = describeMoveReason(m, chess);
      chess.undo();
      return {
        from: m.from,
        to: m.to,
        san: m.san,
        promotion: m.promotion,
        reason,
        evalAfter: m.color === 'w' ? 99 : -99,
        isMate: true,
      };
    }

    const score = -negamax(chess, 1, -Infinity, Infinity);
    const whiteEval = evaluateBoard(chess);
    chess.undo();

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
      bestEvalWhite = whiteEval;
    }
  }

  if (!bestMove) return null;
  chess.move(bestMove);
  const reason = describeMoveReason(bestMove, chess);
  chess.undo();

  return {
    from: bestMove.from,
    to: bestMove.to,
    san: bestMove.san,
    promotion: bestMove.promotion,
    reason,
    evalAfter: bestEvalWhite,
    isMate: false,
  };
}

/**
 * Slightly softer sparring opponent reply so the user can practice converting
 * their opening advantage into an attack or checkmate while still facing real moves.
 */
export function findSparringReply(fen: string): SuggestedMove | null {
  const chess = new Chess(fen);
  if (chess.isGameOver()) return null;

  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  const scored: { move: Move; score: number; evalAfter: number }[] = [];
  for (const m of moves) {
    chess.move(m);
    const score = -negamax(chess, 0, -Infinity, Infinity);
    const evalAfter = evaluateBoard(chess);
    chess.undo();
    scored.push({ move: m, score, evalAfter });
  }

  scored.sort((a, b) => b.score - a.score);
  // Pick solidly from the top 2 natural moves so play feels realistic and varied
  const pickIdx = scored.length >= 2 && Math.random() < 0.25 ? 1 : 0;
  const chosen = scored[pickIdx];

  chess.move(chosen.move);
  const reason = describeMoveReason(chosen.move, chess);
  chess.undo();

  return {
    from: chosen.move.from,
    to: chosen.move.to,
    san: chosen.move.san,
    promotion: chosen.move.promotion,
    reason,
    evalAfter: chosen.evalAfter,
    isMate: Math.abs(chosen.evalAfter) >= 90,
  };
}
