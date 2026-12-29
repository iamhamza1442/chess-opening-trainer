import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Flame,
  HelpCircle,
  Lightbulb,
  Play,
  Pause,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  TrendingUp,
  Undo2,
  Users,
  Bot,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  BoardArrow,
  BoardThemeId,
  ChessOpening,
  MasteryStatus,
  OpeningVariation,
  PendingCompletion,
  PieceSide,
  SquareHighlight,
  TrainingMode,
  VariationProgress,
} from '../types';
import { Chessboard } from './Chessboard';
import { playBoardSound } from '../utils/sound';
import {
  analyzePosition,
  findBestAttackMove,
  findSparringReply,
  type SuggestedMove,
} from '../utils/attackEngine';

interface TrainerWorkspaceProps {
  opening: ChessOpening;
  variation: OpeningVariation;
  mode: TrainingMode;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  showCoordinates: boolean;
  autoHintOnMistakes: boolean;
  user: User | null;
  isSaving: boolean;
  progressMap: Record<string, VariationProgress>;
  onSelectMode: (mode: TrainingMode) => void;
  onSelectVariation: (variationId: string, nextMode?: TrainingMode) => void;
  onToggleSound: () => void;
  onAutoSaveCompletion: (
    completion: Omit<PendingCompletion, 'earnedMastery'>
  ) => Promise<{ saved: boolean; earnedMastery: boolean }>;
  onSignInAndSave: (
    completion: Omit<PendingCompletion, 'earnedMastery'>
  ) => Promise<{ saved: boolean; earnedMastery: boolean }>;
  onNextRecommended: () => void;
}

interface ComputedLineStep {
  ply: number; // 1-indexed
  san: string;
  from: string;
  to: string;
  fenAfter: string;
  fenBefore: string;
  color: PieceSide;
  captured: boolean;
  inCheck: boolean;
}

interface CoachFeedback {
  tone: 'neutral' | 'success' | 'error' | 'hint' | 'complete';
  headline: string;
  detail: string;
  concept?: string;
  advantage?: string;
  nextPlan?: string;
}

interface UserMoveInsight {
  san: string;
  moveNumber: number;
  title: string;
  explanation: string;
  advantage?: string;
  nextPlan?: string;
}

function formatEvalScore(score: number): string {
  if (score >= 90) return '1-0';
  if (score <= -90) return '0-1';
  if (Math.abs(score) < 0.05) return '0.0';
  return `${score > 0 ? '+' : ''}${score.toFixed(1)}`;
}

function computeVariationSteps(variation: OpeningVariation): ComputedLineStep[] {
  const chess = new Chess();
  const steps: ComputedLineStep[] = [];
  for (let i = 0; i < variation.moves.length; i += 1) {
    const fenBefore = chess.fen();
    const move: Move | null = chess.move(variation.moves[i].san);
    if (!move) break;
    steps.push({
      ply: i + 1,
      san: move.san,
      from: move.from,
      to: move.to,
      fenAfter: chess.fen(),
      fenBefore,
      color: move.color,
      captured: Boolean(move.captured),
      inCheck: chess.inCheck(),
    });
  }
  return steps;
}

function statusBadgeLabel(status: MasteryStatus): string {
  switch (status) {
    case 'mastered':
      return 'Mastered';
    case 'practicing':
      return 'Practicing';
    case 'learning':
      return 'Learning';
    default:
      return 'Not Started';
  }
}

export const TrainerWorkspace: React.FC<TrainerWorkspaceProps> = ({
  opening,
  variation,
  mode,
  boardTheme,
  soundEnabled,
  showCoordinates,
  autoHintOnMistakes,
  user,
  isSaving,
  progressMap,
  onSelectMode,
  onSelectVariation,
  onToggleSound,
  onAutoSaveCompletion,
  onSignInAndSave,
  onNextRecommended,
}) => {
  const lineSteps = useMemo(() => computeVariationSteps(variation), [variation]);
  const playerSide: PieceSide = opening.side;
  const totalUserMoves = useMemo(
    () => lineSteps.filter((s) => s.color === playerSide).length,
    [lineSteps, playerSide]
  );

  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<PieceSide>(playerSide);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);

  // Practice & Drill tracking state
  const [mistakes, setMistakes] = useState(0);
  const [plyMistakes, setPlyMistakes] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [showClueText, setShowClueText] = useState(false);
  const [showHintArrow, setShowHintArrow] = useState(false);
  const [wrongMoveFlash, setWrongMoveFlash] = useState<{ from: string; to: string } | null>(null);
  const [feedback, setFeedback] = useState<CoachFeedback | null>(null);
  const [lastUserInsight, setLastUserInsight] = useState<UserMoveInsight | null>(null);
  const [runCompletion, setRunCompletion] = useState<
    (PendingCompletion & { savedToAccount: boolean }) | null
  >(null);

  // Explore / Play On past the end of the opening line
  const [isExploring, setIsExploring] = useState(false);
  const [exploreBaseFen, setExploreBaseFen] = useState<string | null>(null);
  const [exploreSteps, setExploreSteps] = useState<ComputedLineStep[]>([]);
  const [exploreAutoReply, setExploreAutoReply] = useState(true);
  const [exploreSuggestion, setExploreSuggestion] = useState<SuggestedMove | null>(null);

  const opponentTimerRef = useRef<number | null>(null);
  const autoPlayTimerRef = useRef<number | null>(null);
  const wrongFlashTimerRef = useRef<number | null>(null);
  const exploreBotTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (opponentTimerRef.current !== null) {
      window.clearTimeout(opponentTimerRef.current);
      opponentTimerRef.current = null;
    }
    if (autoPlayTimerRef.current !== null) {
      window.clearInterval(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
    if (wrongFlashTimerRef.current !== null) {
      window.clearTimeout(wrongFlashTimerRef.current);
      wrongFlashTimerRef.current = null;
    }
    if (exploreBotTimerRef.current !== null) {
      window.clearTimeout(exploreBotTimerRef.current);
      exploreBotTimerRef.current = null;
    }
  }, []);

  const resetSession = useCallback(
    (targetMode: TrainingMode = mode) => {
      clearTimers();
      setCurrentPly(0);
      setOrientation(opening.side);
      setIsAutoPlaying(false);
      setMistakes(0);
      setPlyMistakes(0);
      setHintsUsed(0);
      setShowClueText(false);
      setShowHintArrow(false);
      setWrongMoveFlash(null);
      setLastUserInsight(null);
      setRunCompletion(null);
      setIsExploring(false);
      setExploreBaseFen(null);
      setExploreSteps([]);
      setExploreSuggestion(null);

      if (targetMode === 'learn') {
        setFeedback({
          tone: 'neutral',
          headline: `Learn: ${variation.name}`,
          detail: variation.summary,
          concept: 'Guided Walkthrough',
        });
      } else if (targetMode === 'practice') {
        const firstGoal =
          opening.side === 'w' ? variation.moves[0]?.goal : variation.moves[1]?.goal;
        setFeedback({
          tone: 'neutral',
          headline: `Your turn as ${opening.side === 'w' ? 'White' : 'Black'}`,
          detail:
            firstGoal ||
            (opening.side === 'w'
              ? 'Play the opening move on the board. Use Strategic Clue or Show Move anytime if you want help.'
              : 'Watch White’s opening move, then respond with the main-line reply.'),
          concept: 'Interactive Sparring',
        });
      } else {
        setFeedback({
          tone: 'neutral',
          headline: 'Mastery Drill Ready',
          detail:
            'Play the full variation from memory with zero hints. Score 100% cleanly (or 2 runs at 90%+) to earn Mastery.',
          concept: 'Mastery Exam',
        });
      }
    },
    [clearTimers, mode, opening.side, variation.name, variation.summary]
  );

  // Reset whenever variation or mode changes
  useEffect(() => {
    resetSession(mode);
    return clearTimers;
  }, [variation.id, mode, resetSession, clearTimers]);

  const finishLine = useCallback(
    async (finalMistakes: number, finalHints: number, activeMode: TrainingMode) => {
      playBoardSound('success', soundEnabled);
      const denominator = Math.max(1, totalUserMoves + finalMistakes);
      const rawAccuracy =
        activeMode === 'learn' ? 100 : Math.max(0, Math.round((totalUserMoves / denominator) * 100));
      const passed =
        activeMode === 'learn'
          ? true
          : activeMode === 'drill'
            ? rawAccuracy >= 90 && finalHints === 0
            : rawAccuracy >= 75;

      const payload: Omit<PendingCompletion, 'earnedMastery'> = {
        openingId: opening.id,
        variationId: variation.id,
        mode: activeMode,
        accuracy: rawAccuracy,
        mistakes: finalMistakes,
        hintsUsed: finalHints,
        passed,
      };

      const existing = progressMap[variation.id];
      const willEarnMastery =
        activeMode === 'drill' &&
        finalHints === 0 &&
        existing?.status !== 'mastered' &&
        (rawAccuracy === 100 || (rawAccuracy >= 90 && (existing?.cleanRuns ?? 0) + 1 >= 2));

      if (user) {
        const res = await onAutoSaveCompletion(payload);
        setRunCompletion({
          ...payload,
          earnedMastery: res.earnedMastery || willEarnMastery,
          savedToAccount: res.saved,
        });
      } else {
        setRunCompletion({
          ...payload,
          earnedMastery: willEarnMastery,
          savedToAccount: false,
        });
      }

      setFeedback({
        tone: 'complete',
        headline:
          activeMode === 'learn'
            ? 'Walkthrough Complete!'
            : willEarnMastery
              ? 'Variation Mastered!'
              : passed
                ? 'Line Completed!'
                : 'Line Finished — Keep Sharpening!',
        detail:
          activeMode === 'learn'
            ? 'You walked through every move and strategic idea. Ready to test yourself in Practice mode?'
            : `Finished with ${rawAccuracy}% accuracy (${finalMistakes} mistake${finalMistakes === 1 ? '' : 's'}, ${finalHints} hint${finalHints === 1 ? '' : 's'}).`,
        concept: activeMode === 'drill' ? 'Mastery Drill' : undefined,
      });
    },
    [onAutoSaveCompletion, opening.id, progressMap, soundEnabled, totalUserMoves, user, variation.id]
  );

  // Auto-play opponent moves in Practice and Drill modes
  useEffect(() => {
    if (mode === 'learn' || runCompletion) return;
    if (currentPly >= lineSteps.length) return;

    const nextStep = lineSteps[currentPly];
    if (!nextStep || nextStep.color === playerSide) return;

    opponentTimerRef.current = window.setTimeout(() => {
      const nextPly = currentPly + 1;
      setCurrentPly(nextPly);
      playBoardSound(
        nextStep.inCheck ? 'check' : nextStep.captured ? 'capture' : 'move',
        soundEnabled
      );

      if (nextPly >= lineSteps.length) {
        void finishLine(mistakes, hintsUsed, mode);
      } else {
        const oppInfo = variation.moves[currentPly];
        const nextUserInfo = variation.moves[nextPly];
        setFeedback({
          tone: 'neutral',
          headline: `Opponent played ${nextStep.san}`,
          detail: oppInfo?.explanation || 'Your turn — find the main-line response.',
          concept: 'Opponent Reply',
          nextPlan: mode === 'practice' ? nextUserInfo?.goal : undefined,
        });
      }
    }, 950);

    return () => {
      if (opponentTimerRef.current !== null) {
        window.clearTimeout(opponentTimerRef.current);
        opponentTimerRef.current = null;
      }
    };
  }, [
    currentPly,
    finishLine,
    hintsUsed,
    lineSteps,
    mistakes,
    mode,
    playerSide,
    runCompletion,
    soundEnabled,
    variation.moves,
  ]);

  // Learn mode auto-play
  useEffect(() => {
    if (!isAutoPlaying || mode !== 'learn') return;
    autoPlayTimerRef.current = window.setInterval(() => {
      setCurrentPly((prev) => {
        if (prev >= lineSteps.length) {
          setIsAutoPlaying(false);
          return prev;
        }
        const step = lineSteps[prev];
        playBoardSound(step.inCheck ? 'check' : step.captured ? 'capture' : 'move', soundEnabled);
        const next = prev + 1;
        if (next >= lineSteps.length) {
          setIsAutoPlaying(false);
          void finishLine(0, 0, 'learn');
        }
        return next;
      });
    }, 1150);

    return () => {
      if (autoPlayTimerRef.current !== null) {
        window.clearInterval(autoPlayTimerRef.current);
        autoPlayTimerRef.current = null;
      }
    };
  }, [finishLine, isAutoPlaying, lineSteps, mode, soundEnabled]);

  const currentFen = useMemo(() => {
    if (isExploring) {
      if (exploreSteps.length > 0) return exploreSteps[exploreSteps.length - 1].fenAfter;
      return exploreBaseFen ?? lineSteps[lineSteps.length - 1]?.fenAfter ?? new Chess().fen();
    }
    if (currentPly === 0) return new Chess().fen();
    return lineSteps[currentPly - 1]?.fenAfter ?? new Chess().fen();
  }, [currentPly, exploreBaseFen, exploreSteps, isExploring, lineSteps]);

  const exploreAnalysis = useMemo(() => {
    if (!isExploring) return null;
    return analyzePosition(currentFen);
  }, [currentFen, isExploring]);

  const lastMove = useMemo(() => {
    if (isExploring && exploreSteps.length > 0) {
      const s = exploreSteps[exploreSteps.length - 1];
      return { from: s.from, to: s.to };
    }
    if (currentPly === 0) return null;
    const step = lineSteps[currentPly - 1];
    return step ? { from: step.from, to: step.to } : null;
  }, [currentPly, exploreSteps, isExploring, lineSteps]);

  const expectedNextStep = currentPly < lineSteps.length ? lineSteps[currentPly] : null;
  const expectedMoveMeta = currentPly < variation.moves.length ? variation.moves[currentPly] : null;
  const currentMoveMeta = currentPly > 0 ? variation.moves[currentPly - 1] : null;

  const isUsersTurn = isExploring
    ? Boolean(
        exploreAnalysis &&
          !exploreAnalysis.isCheckmate &&
          !exploreAnalysis.isStalemate &&
          !exploreAnalysis.isDraw &&
          (!exploreAutoReply || exploreAnalysis.turn === playerSide)
      )
    : Boolean(expectedNextStep) &&
      !runCompletion &&
      (mode === 'learn' || expectedNextStep?.color === playerSide);

  const arrows = useMemo<BoardArrow[]>(() => {
    if (isExploring) {
      if (exploreSuggestion) {
        return [{ from: exploreSuggestion.from, to: exploreSuggestion.to, color: 'coach' }];
      }
      return [];
    }
    const result: BoardArrow[] = [];
    // Show subtle positional cue arrows in Learn & Practice (never in hint-free Drill exam)
    if (mode !== 'drill' && !runCompletion && currentMoveMeta?.cueArrows) {
      result.push(...currentMoveMeta.cueArrows);
    }
    if (!expectedNextStep || runCompletion) return result;
    if (mode === 'learn') {
      result.push({ from: expectedNextStep.from, to: expectedNextStep.to, color: 'coach' });
    } else if (mode === 'practice' && showHintArrow && expectedNextStep.color === playerSide) {
      result.push({ from: expectedNextStep.from, to: expectedNextStep.to, color: 'hint' });
    }
    return result;
  }, [
    currentMoveMeta?.cueArrows,
    expectedNextStep,
    exploreSuggestion,
    isExploring,
    mode,
    playerSide,
    runCompletion,
    showHintArrow,
  ]);

  const highlights = useMemo<SquareHighlight[]>(() => {
    if (isExploring) {
      if (exploreSuggestion) {
        return [{ square: exploreSuggestion.to, kind: 'goal', label: exploreSuggestion.isMate ? 'Mate!' : 'Idea' }];
      }
      return [];
    }
    if (mode === 'drill' && !runCompletion) return [];
    if (currentPly > 0 && currentMoveMeta?.highlights) {
      return currentMoveMeta.highlights;
    }
    if (runCompletion && currentMoveMeta?.highlights) {
      return currentMoveMeta.highlights;
    }
    return [];
  }, [currentMoveMeta?.highlights, currentPly, exploreSuggestion, isExploring, mode, runCompletion]);

  const liveEval = useMemo(() => {
    if (isExploring && exploreAnalysis) {
      return exploreAnalysis.evalScore;
    }
    // Walk backward from currentPly to find the latest annotated evalScore
    for (let i = currentPly - 1; i >= 0; i -= 1) {
      const score = variation.moves[i]?.evalScore;
      if (typeof score === 'number') return score;
    }
    if (runCompletion && variation.outcome) {
      return variation.outcome.evalScore;
    }
    return 0;
  }, [currentPly, exploreAnalysis, isExploring, runCompletion, variation.moves, variation.outcome]);

  const liveAdvantageLabel = useMemo(() => {
    if (isExploring && exploreAnalysis) {
      return exploreAnalysis.headline;
    }
    for (let i = currentPly - 1; i >= 0; i -= 1) {
      const adv = variation.moves[i]?.advantage;
      if (adv) return adv;
    }
    return variation.outcome ? variation.outcome.headline : 'Equal Starting Position';
  }, [currentPly, exploreAnalysis, isExploring, variation.moves, variation.outcome]);

  const evalFillPercent = useMemo(() => {
    if (liveEval >= 90) return 100;
    if (liveEval <= -90) return 0;
    // Clamp [-4, +4] into [12%, 88%] bar fill from White's perspective
    const clamped = Math.max(-4, Math.min(4, liveEval));
    return Math.round(50 + (clamped / 4) * 38);
  }, [liveEval]);

  const enterExploreMode = useCallback(() => {
    clearTimers();
    const endFen = lineSteps[lineSteps.length - 1]?.fenAfter ?? new Chess().fen();
    setIsExploring(true);
    setExploreBaseFen(endFen);
    setExploreSteps([]);
    setExploreSuggestion(null);
    setCurrentPly(lineSteps.length);
  }, [clearTimers, lineSteps]);

  const exitExploreMode = useCallback(() => {
    clearTimers();
    setIsExploring(false);
    setExploreBaseFen(null);
    setExploreSteps([]);
    setExploreSuggestion(null);
  }, [clearTimers]);

  const handleExploreReset = useCallback(() => {
    clearTimers();
    setExploreSteps([]);
    setExploreSuggestion(null);
  }, [clearTimers]);

  const handleExploreUndo = useCallback(() => {
    clearTimers();
    setExploreSuggestion(null);
    setExploreSteps((prev) => {
      if (prev.length === 0) return prev;
      // In vs. Coach Bot mode, undo back to the user's turn cleanly
      if (exploreAutoReply && prev.length >= 2 && prev[prev.length - 1].color !== playerSide) {
        return prev.slice(0, -2);
      }
      return prev.slice(0, -1);
    });
  }, [clearTimers, exploreAutoReply, playerSide]);

  const handleExploreHint = useCallback(() => {
    const suggestion = findBestAttackMove(currentFen);
    if (!suggestion) return;
    setExploreSuggestion(suggestion);
  }, [currentFen]);

  // Auto-reply sparring opponent in Explore mode when vs. Coach Bot is enabled
  useEffect(() => {
    if (!isExploring || !exploreAutoReply || !exploreAnalysis) return;
    if (exploreAnalysis.isCheckmate || exploreAnalysis.isStalemate || exploreAnalysis.isDraw) return;
    if (exploreAnalysis.turn === playerSide) return;

    exploreBotTimerRef.current = window.setTimeout(() => {
      const reply = findSparringReply(currentFen);
      if (!reply) return;
      const chess = new Chess(currentFen);
      const moved = chess.move({
        from: reply.from,
        to: reply.to,
        promotion: reply.promotion ?? 'q',
      });
      if (!moved) return;

      playBoardSound(
        chess.isCheckmate() ? 'success' : chess.inCheck() ? 'check' : moved.captured ? 'capture' : 'move',
        soundEnabled
      );

      setExploreSuggestion(null);
      setExploreSteps((prev) => [
        ...prev,
        {
          ply: lineSteps.length + prev.length + 1,
          san: moved.san,
          from: moved.from,
          to: moved.to,
          fenAfter: chess.fen(),
          fenBefore: currentFen,
          color: moved.color,
          captured: Boolean(moved.captured),
          inCheck: chess.inCheck(),
        },
      ]);
    }, 650);

    return () => {
      if (exploreBotTimerRef.current !== null) {
        window.clearTimeout(exploreBotTimerRef.current);
        exploreBotTimerRef.current = null;
      }
    };
  }, [currentFen, exploreAnalysis, exploreAutoReply, isExploring, lineSteps.length, playerSide, soundEnabled]);

  const stepForwardLearn = useCallback(() => {
    if (mode !== 'learn') return;
    setIsAutoPlaying(false);
    if (currentPly >= lineSteps.length) return;
    const step = lineSteps[currentPly];
    playBoardSound(step.inCheck ? 'check' : step.captured ? 'capture' : 'move', soundEnabled);
    const nextPly = currentPly + 1;
    setCurrentPly(nextPly);
    if (nextPly >= lineSteps.length && !runCompletion) {
      void finishLine(0, 0, 'learn');
    }
  }, [currentPly, finishLine, lineSteps, mode, runCompletion, soundEnabled]);

  const stepBackwardLearn = useCallback(() => {
    if (mode !== 'learn' && !runCompletion) return;
    setIsAutoPlaying(false);
    setCurrentPly((prev) => Math.max(0, prev - 1));
  }, [mode, runCompletion]);

  // Keyboard shortcuts for Learn / post-run review
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        if (mode === 'learn') stepForwardLearn();
        else if (runCompletion) setCurrentPly((p) => Math.min(lineSteps.length, p + 1));
      } else if (e.key === 'ArrowLeft') {
        stepBackwardLearn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lineSteps.length, mode, runCompletion, stepBackwardLearn, stepForwardLearn]);

  const handleMoveAttempt = (from: string, to: string) => {
    if (isExploring) {
      const chess = new Chess(currentFen);
      const moved = chess.move({ from, to, promotion: 'q' });
      if (!moved) return;

      playBoardSound(
        chess.isCheckmate() ? 'success' : chess.inCheck() ? 'check' : moved.captured ? 'capture' : 'move',
        soundEnabled
      );

      setExploreSuggestion(null);
      setExploreSteps((prev) => [
        ...prev,
        {
          ply: lineSteps.length + prev.length + 1,
          san: moved.san,
          from: moved.from,
          to: moved.to,
          fenAfter: chess.fen(),
          fenBefore: currentFen,
          color: moved.color,
          captured: Boolean(moved.captured),
          inCheck: chess.inCheck(),
        },
      ]);
      return;
    }

    if (!expectedNextStep || runCompletion) return;
    if (mode !== 'learn' && expectedNextStep.color !== playerSide) return;

    const isMatch = expectedNextStep.from === from && expectedNextStep.to === to;

    if (isMatch) {
      playBoardSound(
        expectedNextStep.inCheck ? 'check' : expectedNextStep.captured ? 'capture' : 'move',
        soundEnabled
      );
      const playedMeta = variation.moves[currentPly];
      const nextPly = currentPly + 1;
      setCurrentPly(nextPly);
      setPlyMistakes(0);
      setShowClueText(false);
      setShowHintArrow(false);
      setWrongMoveFlash(null);

      if (nextPly >= lineSteps.length) {
        setLastUserInsight({
          san: expectedNextStep.san,
          moveNumber: Math.ceil(nextPly / 2),
          title: playedMeta?.title ?? 'Accurate move!',
          explanation: playedMeta?.explanation ?? 'Right on the book line.',
          advantage: playedMeta?.advantage,
          nextPlan: playedMeta?.nextPlan,
        });
        void finishLine(mistakes, hintsUsed, mode);
      } else {
        setLastUserInsight({
          san: expectedNextStep.san,
          moveNumber: Math.ceil(nextPly / 2),
          title: playedMeta?.title ?? 'Accurate move!',
          explanation: playedMeta?.explanation ?? 'Right on the book line.',
          advantage: playedMeta?.advantage,
          nextPlan: playedMeta?.nextPlan,
        });
        setFeedback({
          tone: 'success',
          headline: `${expectedNextStep.san} — ${playedMeta?.title ?? 'Accurate move!'}`,
          detail: playedMeta?.explanation ?? 'Right on the book line.',
          concept: playedMeta?.concept,
          advantage: playedMeta?.advantage,
          nextPlan: playedMeta?.nextPlan,
        });
      }
      return;
    }

    // Wrong move attempted
    playBoardSound('mistake', soundEnabled);
    setWrongMoveFlash({ from, to });
    if (wrongFlashTimerRef.current !== null) {
      window.clearTimeout(wrongFlashTimerRef.current);
    }
    wrongFlashTimerRef.current = window.setTimeout(() => setWrongMoveFlash(null), 520);

    if (mode === 'learn') {
      setFeedback({
        tone: 'hint',
        headline: `Follow the green arrow: ${expectedNextStep.san}`,
        detail: expectedMoveMeta?.explanation ?? 'Try playing the highlighted book move.',
        concept: expectedMoveMeta?.concept,
      });
      return;
    }

    const nextMistakes = mistakes + 1;
    const nextPlyMistakes = plyMistakes + 1;
    setMistakes(nextMistakes);
    setPlyMistakes(nextPlyMistakes);

    if (mode === 'practice' && autoHintOnMistakes && nextPlyMistakes >= 2) {
      setShowHintArrow(true);
      setFeedback({
        tone: 'hint',
        headline: `Hint shown — try ${expectedNextStep.san}`,
        detail:
          expectedMoveMeta?.clue ||
          expectedMoveMeta?.explanation ||
          'Follow the golden arrow to stay on the main line.',
        concept: expectedMoveMeta?.concept,
      });
    } else if (mode === 'practice') {
      setFeedback({
        tone: 'error',
        headline: 'Not the book move — try again',
        detail:
          expectedMoveMeta?.clue ||
          'Look for a more active move that follows the opening’s main strategic idea.',
        concept: 'Try Again',
      });
    } else {
      setFeedback({
        tone: 'error',
        headline: 'Missed the line — stay sharp!',
        detail: 'Recall the exact main-line continuation for this variation.',
        concept: 'Mastery Drill',
      });
    }
  };

  const handleRequestClue = () => {
    if (mode !== 'practice' || !expectedMoveMeta) return;
    if (!showClueText) {
      setShowClueText(true);
      setHintsUsed((h) => h + 1);
    }
    setFeedback({
      tone: 'hint',
      headline: 'Coach Clue',
      detail: expectedMoveMeta.clue || expectedMoveMeta.explanation,
      concept: expectedMoveMeta.concept,
    });
  };

  const handleRequestArrowHint = () => {
    if (mode !== 'practice' || !expectedNextStep) return;
    if (!showHintArrow) {
      setShowHintArrow(true);
      setHintsUsed((h) => h + 1);
    }
    setFeedback({
      tone: 'hint',
      headline: `Book Move: ${expectedNextStep.san}`,
      detail: expectedMoveMeta?.explanation || 'Follow the golden arrow on the board.',
      concept: expectedMoveMeta?.concept,
    });
  };

  const handleSaveAfterSignIn = async () => {
    if (!runCompletion) return;
    const res = await onSignInAndSave({
      openingId: runCompletion.openingId,
      variationId: runCompletion.variationId,
      mode: runCompletion.mode,
      accuracy: runCompletion.accuracy,
      mistakes: runCompletion.mistakes,
      hintsUsed: runCompletion.hintsUsed,
      passed: runCompletion.passed,
    });
    if (res.saved) {
      setRunCompletion((prev) =>
        prev ? { ...prev, savedToAccount: true, earnedMastery: res.earnedMastery || prev.earnedMastery } : prev
      );
    }
  };

  const progress = progressMap[variation.id];
  const currentStatus: MasteryStatus = progress?.status ?? 'unstarted';

  const completedUserMoves = useMemo(
    () => lineSteps.slice(0, currentPly).filter((s) => s.color === playerSide).length,
    [currentPly, lineSteps, playerSide]
  );

  const liveAccuracy = useMemo(() => {
    if (mode === 'learn') return 100;
    const totalAttempts = completedUserMoves + mistakes;
    if (totalAttempts === 0) return 100;
    return Math.round((completedUserMoves / totalAttempts) * 100);
  }, [completedUserMoves, mistakes, mode]);

  // Group moves into pairs for Chess.com 2-column notation sheet (includes free-play Explore moves)
  const moveRows = useMemo(() => {
    const combined = isExploring ? [...lineSteps, ...exploreSteps] : lineSteps;
    const rows: {
      moveNumber: number;
      white?: ComputedLineStep;
      black?: ComputedLineStep;
    }[] = [];
    for (let i = 0; i < combined.length; i += 2) {
      rows.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: combined[i],
        black: combined[i + 1],
      });
    }
    return rows;
  }, [exploreSteps, isExploring, lineSteps]);

  const topPlayerIsWhite = orientation === 'b';
  const topLabel =
    topPlayerIsWhite === (playerSide === 'w')
      ? `You (${topPlayerIsWhite ? 'White' : 'Black'})`
      : `Coach Engine (${topPlayerIsWhite ? 'White' : 'Black'})`;
  const bottomLabel =
    topPlayerIsWhite !== (playerSide === 'w')
      ? `You (${!topPlayerIsWhite ? 'White' : 'Black'})`
      : `Coach Engine (${!topPlayerIsWhite ? 'White' : 'Black'})`;

  // Active commentary for Learn mode reflects either the just-played move or upcoming move
  const learnDisplayCard = useMemo<CoachFeedback>(() => {
    if (runCompletion && feedback) return feedback;
    if (currentPly === 0 && expectedMoveMeta) {
      return {
        tone: 'neutral',
        headline: `Move 1: ${expectedNextStep?.san} — ${expectedMoveMeta.title}`,
        detail: expectedMoveMeta.explanation,
        concept: expectedMoveMeta.concept ?? 'Start Position',
        advantage: expectedMoveMeta.advantage,
        nextPlan: expectedMoveMeta.nextPlan,
      };
    }
    if (currentMoveMeta && currentPly > 0) {
      const step = lineSteps[currentPly - 1];
      return {
        tone: 'neutral',
        headline: `${Math.ceil(currentPly / 2)}${step?.color === 'w' ? '.' : '...'} ${step?.san} — ${currentMoveMeta.title}`,
        detail: currentMoveMeta.explanation,
        concept: currentMoveMeta.concept,
        advantage: currentMoveMeta.advantage,
        nextPlan: currentMoveMeta.nextPlan,
      };
    }
    return {
      tone: 'neutral',
      headline: variation.name,
      detail: variation.summary,
    };
  }, [currentMoveMeta, currentPly, expectedMoveMeta, expectedNextStep?.san, feedback, lineSteps, runCompletion, variation.name, variation.summary]);

  const displayedCoach = mode === 'learn' ? learnDisplayCard : feedback;

  return (
    <div className="trainer-layout">
      {/* Left/Center Column: Chessboard Stage */}
      <section className="board-stage" aria-label="Chessboard training area">
        <div className="player-strip">
          <div className="player-identity">
            <span className={`side-swatch ${topPlayerIsWhite ? 'swatch-white' : 'swatch-black'}`} />
            <span className="player-name">{topLabel}</span>
            <span className="eco-chip">{variation.eco}</span>
          </div>
          <div className="strip-actions">
            <span className="progress-counter">
              {isExploring
                ? `Free Play +${exploreSteps.length}`
                : mode === 'learn'
                  ? `Ply ${currentPly} / ${lineSteps.length}`
                  : `Move ${completedUserMoves} / ${totalUserMoves}`}
            </span>
          </div>
        </div>

        {/* Live Advantage & Eval Bar */}
        {(isExploring || mode !== 'drill' || runCompletion) && (
          <div className="eval-advantage-strip" aria-label="Live positional advantage">
            <div className="eval-meta-row">
              <span className="eval-score-pill">
                <TrendingUp size={13} />
                <span>{formatEvalScore(liveEval)}</span>
              </span>
              <span className="eval-advantage-text">{liveAdvantageLabel}</span>
            </div>
            <div className="eval-track" aria-hidden="true">
              <div className="eval-fill-white" style={{ width: `${evalFillPercent}%` }} />
              <span className="eval-midline" />
            </div>
          </div>
        )}

        <div className="board-frame">
          <Chessboard
            fen={currentFen}
            orientation={orientation}
            interactive={isUsersTurn}
            allowedSide={
              isExploring
                ? exploreAutoReply
                  ? playerSide
                  : undefined
                : mode === 'learn'
                  ? undefined
                  : playerSide
            }
            theme={boardTheme}
            showCoordinates={showCoordinates}
            lastMove={lastMove}
            wrongMove={wrongMoveFlash}
            arrows={arrows}
            highlights={highlights}
            onMoveAttempt={handleMoveAttempt}
          />
        </div>

        {(mode !== 'drill' || runCompletion) && (
          <div className="cue-legend" aria-label="Visual cue guide">
            {mode === 'learn' && (
              <span className="legend-item">
                <span className="legend-dot dot-cue-move" />
                <span>Your Move</span>
              </span>
            )}
            <span className="legend-item">
              <span className="legend-dot dot-cue-control" />
              <span>Gained / Controlled</span>
            </span>
            <span className="legend-item">
              <span className="legend-dot dot-cue-target" />
              <span>Target / Goal</span>
            </span>
            <span className="legend-item">
              <span className="legend-dot dot-cue-danger" />
              <span>Threat</span>
            </span>
            <span className="legend-item">
              <span className="legend-line line-cue-plan" />
              <span>Plan / Pressure</span>
            </span>
          </div>
        )}

        <div className="player-strip player-strip-bottom">
          <div className="player-identity">
            <span className={`side-swatch ${!topPlayerIsWhite ? 'swatch-white' : 'swatch-black'}`} />
            <span className="player-name">{bottomLabel}</span>
            <span className={`status-pill status-${currentStatus}`}>
              {currentStatus === 'mastered' && <Award size={12} />}
              {statusBadgeLabel(currentStatus)}
            </span>
          </div>
          <div className="strip-controls">
            <button
              id="btn-flip-board"
              type="button"
              className="icon-btn"
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              title="Flip board"
              aria-label="Flip board"
            >
              <RefreshCw size={16} />
            </button>
            <button
              id="btn-toggle-sound-quick"
              type="button"
              className="icon-btn"
              onClick={onToggleSound}
              title={soundEnabled ? 'Mute sounds' : 'Enable sounds'}
              aria-label={soundEnabled ? 'Mute sounds' : 'Enable sounds'}
            >
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              id="btn-restart-line"
              type="button"
              className="icon-btn"
              onClick={() => resetSession(mode)}
              title="Restart line"
              aria-label="Restart line"
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* Right Column: Coach Panel, Controls & Move Sheet */}
      <aside className="coach-sidebar" aria-label="Opening coaching panel">
        <div className="coach-header">
          <div className="coach-title-row">
            <div>
              <span className="opening-kicker">
                {opening.name} • Play as {playerSide === 'w' ? 'White' : 'Black'}
              </span>
              <h1 className="variation-heading">{variation.name}</h1>
            </div>
            <span className={`difficulty-tag diff-${variation.difficulty.toLowerCase()}`}>
              {variation.difficulty}
            </span>
          </div>

          <div className="mode-segmented" role="tablist" aria-label="Training mode">
            <button
              id="tab-mode-learn"
              role="tab"
              type="button"
              aria-selected={mode === 'learn'}
              className={`mode-btn ${mode === 'learn' ? 'is-active' : ''}`}
              onClick={() => onSelectMode('learn')}
            >
              <BookOpen size={15} />
              <span>Learn</span>
            </button>
            <button
              id="tab-mode-practice"
              role="tab"
              type="button"
              aria-selected={mode === 'practice'}
              className={`mode-btn ${mode === 'practice' ? 'is-active' : ''}`}
              onClick={() => onSelectMode('practice')}
            >
              <Crosshair size={15} />
              <span>Practice</span>
            </button>
            <button
              id="tab-mode-drill"
              role="tab"
              type="button"
              aria-selected={mode === 'drill'}
              className={`mode-btn ${mode === 'drill' ? 'is-active' : ''}`}
              onClick={() => onSelectMode('drill')}
            >
              <Flame size={15} />
              <span>Drill</span>
            </button>
          </div>
        </div>

        {/* Live Metrics Bar in Practice / Drill (hidden during Explore) */}
        {!isExploring && mode !== 'learn' && (
          <div className="drill-metrics-bar">
            <div className="metric-pill">
              <span className="metric-label">Accuracy</span>
              <span className="metric-val">{liveAccuracy}%</span>
            </div>
            <div className="metric-pill">
              <span className="metric-label">Mistakes</span>
              <span className={`metric-val ${mistakes > 0 ? 'val-warn' : ''}`}>{mistakes}</span>
            </div>
            <div className="metric-pill">
              <span className="metric-label">Mastery</span>
              <span className="metric-val">
                {progress?.status === 'mastered'
                  ? 'Mastered'
                  : `${progress?.cleanRuns ?? 0}/2 drills`}
              </span>
            </div>
          </div>
        )}

        {/* Explore / Play On & Attack Panel */}
        {isExploring && exploreAnalysis ? (
          <div className={`explore-panel-card ${exploreAnalysis.isCheckmate ? 'is-checkmate' : ''}`}>
            <div className="explore-header">
              <div className="explore-title-group">
                <span className="coach-badge explore-badge">
                  <Swords size={13} />
                  <span>{exploreAnalysis.isCheckmate ? 'Game Over!' : 'Free Play & Attack'}</span>
                </span>
                <h2 className="explore-headline">{exploreAnalysis.headline}</h2>
                <p className="explore-sub">
                  {exploreAnalysis.isCheckmate
                    ? 'You turned the opening into a checkmating attack! Hit Reset to try another line.'
                    : exploreAnalysis.isCheck
                      ? `${exploreAnalysis.turn === 'w' ? 'White' : 'Black'} is in check — keep the pressure on!`
                      : exploreAutoReply
                        ? `Move any piece as ${playerSide === 'w' ? 'White' : 'Black'}. The sparring bot replies so you can practice hurting your opponent and chasing mate.`
                        : `Both Sides mode: move either White or Black freely to test attacks and checkmate ideas.`}
                </p>
              </div>
            </div>

            {exploreSuggestion && (
              <div className="explore-suggestion-box">
                <div className="explore-suggestion-top">
                  <span className="next-move-chip">
                    {exploreSuggestion.isMate ? 'Checkmate!' : `Best Attack: ${exploreSuggestion.san}`}
                  </span>
                  <span className="eval-score-pill">
                    <TrendingUp size={12} />
                    <span>{formatEvalScore(exploreSuggestion.evalAfter)}</span>
                  </span>
                </div>
                <p className="explore-suggestion-reason">{exploreSuggestion.reason}</p>
              </div>
            )}

            <div className="explore-mode-toggle" role="group" aria-label="Explore opponent toggle">
              <button
                id="btn-explore-bot"
                type="button"
                className={`explore-toggle-btn ${exploreAutoReply ? 'is-active' : ''}`}
                onClick={() => setExploreAutoReply(true)}
              >
                <Bot size={14} />
                <span>vs. Sparring Bot</span>
              </button>
              <button
                id="btn-explore-both"
                type="button"
                className={`explore-toggle-btn ${!exploreAutoReply ? 'is-active' : ''}`}
                onClick={() => setExploreAutoReply(false)}
              >
                <Users size={14} />
                <span>Move Both Sides</span>
              </button>
            </div>

            <div className="explore-actions">
              <button
                id="btn-explore-hint"
                type="button"
                className="btn-primary"
                disabled={exploreAnalysis.isCheckmate || exploreAnalysis.isStalemate || exploreAnalysis.isDraw}
                onClick={handleExploreHint}
              >
                <Lightbulb size={15} />
                <span>Best Attack Move</span>
              </button>
              <button
                id="btn-explore-undo"
                type="button"
                className="btn-secondary"
                disabled={exploreSteps.length === 0}
                onClick={handleExploreUndo}
              >
                <Undo2 size={14} />
                <span>Undo</span>
              </button>
              <button
                id="btn-explore-reset"
                type="button"
                className="btn-secondary"
                disabled={exploreSteps.length === 0}
                onClick={handleExploreReset}
              >
                <RotateCcw size={14} />
                <span>Reset</span>
              </button>
              <button
                id="btn-explore-exit"
                type="button"
                className="btn-subtle"
                onClick={exitExploreMode}
              >
                Back to Summary
              </button>
            </div>
          </div>
        ) : runCompletion ? (
          <div className={`completion-card ${runCompletion.earnedMastery ? 'is-mastered' : ''}`}>
            <div className="completion-top">
              {runCompletion.earnedMastery ? (
                <Award size={26} className="completion-icon icon-gold" />
              ) : runCompletion.passed ? (
                <CheckCircle2 size={26} className="completion-icon icon-green" />
              ) : (
                <XCircle size={26} className="completion-icon icon-coral" />
              )}
              <div>
                <h2 className="completion-title">
                  {runCompletion.earnedMastery
                    ? 'Variation Mastered!'
                    : runCompletion.mode === 'learn'
                      ? 'Walkthrough Complete'
                      : runCompletion.passed
                        ? 'Great Execution!'
                        : 'Keep Practicing This Line'}
                </h2>
                <p className="completion-sub">
                  {runCompletion.mode === 'learn'
                    ? 'Now lock it into muscle memory in Practice mode.'
                    : `${runCompletion.accuracy}% accuracy • ${runCompletion.mistakes} mistake${runCompletion.mistakes === 1 ? '' : 's'} • ${runCompletion.hintsUsed} hint${runCompletion.hintsUsed === 1 ? '' : 's'}`}
                </p>
              </div>
            </div>

            {variation.outcome && (
              <div className="outcome-summary-box">
                <div className="outcome-header-row">
                  <span className="eval-score-pill">
                    <TrendingUp size={13} />
                    <span>{formatEvalScore(variation.outcome.evalScore)}</span>
                  </span>
                  <span className="outcome-headline">{variation.outcome.headline}</span>
                </div>

                <div className="outcome-section">
                  <div className="outcome-label">Advantage You Gained</div>
                  <ul className="outcome-list">
                    {variation.outcome.advantagePoints.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>

                <div className="outcome-section">
                  <div className="outcome-label">How the Game Advances Next</div>
                  <ul className="outcome-list">
                    {variation.outcome.howToAdvance.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>

                {variation.outcome.continuationPreview && (
                  <p className="outcome-continuation">{variation.outcome.continuationPreview}</p>
                )}
              </div>
            )}

            {!user && !runCompletion.savedToAccount && (
              <div className="save-prompt-box">
                <p className="save-prompt-text">
                  Sign in with Google to save this run and track your opening mastery across sessions.
                </p>
                <button
                  id="btn-save-progress-signin"
                  type="button"
                  className="btn-primary btn-full"
                  disabled={isSaving}
                  onClick={handleSaveAfterSignIn}
                >
                  <ShieldCheck size={16} />
                  <span>{isSaving ? 'Saving...' : 'Sign in with Google & Save Progress'}</span>
                </button>
              </div>
            )}

            {runCompletion.savedToAccount && (
              <div className="saved-confirmation">
                <CheckCircle2 size={14} />
                <span>Progress synced to your account</span>
              </div>
            )}

            <div className="completion-actions">
              <button
                id="btn-play-on-explore"
                type="button"
                className="btn-primary btn-explore-launch"
                onClick={enterExploreMode}
              >
                <Swords size={15} />
                <span>Play On & Attack</span>
              </button>
              {runCompletion.mode === 'learn' && (
                <button
                  id="btn-advance-practice"
                  type="button"
                  className="btn-secondary"
                  onClick={() => onSelectMode('practice')}
                >
                  <span>Start Practice</span>
                  <ArrowRight size={15} />
                </button>
              )}
              {runCompletion.mode === 'practice' && (
                <button
                  id="btn-advance-drill"
                  type="button"
                  className="btn-secondary"
                  onClick={() => onSelectMode('drill')}
                >
                  <Flame size={15} />
                  <span>Take Mastery Drill</span>
                </button>
              )}
              {runCompletion.mode === 'drill' && (
                <button
                  id="btn-next-recommended"
                  type="button"
                  className="btn-secondary"
                  onClick={onNextRecommended}
                >
                  <span>Next Line</span>
                  <ArrowRight size={15} />
                </button>
              )}
              <button
                id="btn-retry-variation"
                type="button"
                className="btn-secondary"
                onClick={() => resetSession(mode)}
              >
                <RotateCcw size={14} />
                <span>Replay</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Persistent User Move Recap in Practice Mode so opponent replies never erase WHY your move worked */}
            {mode === 'practice' && lastUserInsight && (
              <div className="last-move-insight-card">
                <div className="insight-top-row">
                  <span className="insight-check-label">
                    <CheckCircle2 size={13} />
                    <span>
                      You played {lastUserInsight.moveNumber}
                      {playerSide === 'w' ? '.' : '...'} {lastUserInsight.san}
                    </span>
                  </span>
                  {lastUserInsight.advantage && (
                    <span className="advantage-badge">{lastUserInsight.advantage}</span>
                  )}
                </div>
                <p className="insight-explanation">{lastUserInsight.explanation}</p>
              </div>
            )}

            {displayedCoach && (
              <div className={`coach-card tone-${displayedCoach.tone}`}>
                <div className="coach-card-top">
                  <span className="coach-badge">
                    <Sparkles size={13} />
                    <span>{displayedCoach.concept || 'Coach Insight'}</span>
                  </span>
                  {mode === 'learn' && expectedNextStep && (
                    <span className="next-move-chip">Next: {expectedNextStep.san}</span>
                  )}
                  {mode === 'learn' && displayedCoach.advantage && (
                    <span className="advantage-badge">{displayedCoach.advantage}</span>
                  )}
                </div>
                <h2 className="coach-headline">{displayedCoach.headline}</h2>
                <p className="coach-detail">{displayedCoach.detail}</p>

                {displayedCoach.nextPlan && (
                  <div className="next-plan-callout">
                    <Compass size={14} className="next-plan-icon" />
                    <span>
                      <strong>{mode === 'practice' ? 'Your Goal Now: ' : 'How It Advances: '}</strong>
                      {displayedCoach.nextPlan}
                    </span>
                  </div>
                )}

                {mode === 'practice' && isUsersTurn && (
                  <div className="hint-actions">
                    <button
                      id="btn-coach-clue"
                      type="button"
                      className="btn-subtle"
                      onClick={handleRequestClue}
                    >
                      <Lightbulb size={14} />
                      <span>Strategic Clue</span>
                    </button>
                    <button
                      id="btn-show-arrow"
                      type="button"
                      className="btn-subtle"
                      onClick={handleRequestArrowHint}
                    >
                      <HelpCircle size={14} />
                      <span>Show Move</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Key Ideas visible in both Learn and Practice modes */}
        {(mode === 'learn' || mode === 'practice') && (
          <div className="key-ideas-box">
            <div className="section-label">
              {mode === 'practice' ? 'Game Plan & Key Advantages' : 'Key Strategic Ideas'}
            </div>
            <ul className="key-ideas-list">
              {variation.keyIdeas.map((idea) => (
                <li key={idea}>{idea}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Move List (Chess.com algebraic notation table) */}
        <div className="move-sheet-card">
          <div className="move-sheet-header">
            <span className="section-label">Move Sequence</span>
            <span className="move-sheet-meta">
              {isExploring ? (
                `${lineSteps.length} book + ${exploreSteps.length} free play`
              ) : mode === 'learn' ? (
                <button
                  type="button"
                  className="inline-play-on-link"
                  onClick={enterExploreMode}
                >
                  <Swords size={12} />
                  <span>Play on from end</span>
                </button>
              ) : (
                `${lineSteps.length} half-moves`
              )}
            </span>
          </div>

          <div className="move-sheet-scroll">
            <table className="move-table">
              <tbody>
                {moveRows.map((row) => {
                  const whiteVisible =
                    isExploring ||
                    mode === 'learn' ||
                    runCompletion !== null ||
                    (row.white && row.white.ply <= currentPly);
                  const blackVisible =
                    isExploring ||
                    mode === 'learn' ||
                    runCompletion !== null ||
                    (row.black && row.black.ply <= currentPly);
                  const latestExplorePly =
                    isExploring && exploreSteps.length > 0
                      ? exploreSteps[exploreSteps.length - 1].ply
                      : currentPly;

                  return (
                    <tr key={row.moveNumber}>
                      <td className="move-num">{row.moveNumber}.</td>
                      <td>
                        {row.white && whiteVisible ? (
                          <button
                            type="button"
                            className={`move-cell ${latestExplorePly === row.white.ply ? 'is-current' : ''} ${row.white.ply > lineSteps.length ? 'is-explore-move' : ''}`}
                            disabled={isExploring || (mode !== 'learn' && !runCompletion)}
                            onClick={() => {
                              setIsAutoPlaying(false);
                              setCurrentPly(row.white!.ply);
                            }}
                          >
                            {row.white.san}
                          </button>
                        ) : (
                          <span className="move-placeholder">…</span>
                        )}
                      </td>
                      <td>
                        {row.black ? (
                          blackVisible ? (
                            <button
                              type="button"
                              className={`move-cell ${latestExplorePly === row.black.ply ? 'is-current' : ''} ${row.black.ply > lineSteps.length ? 'is-explore-move' : ''}`}
                              disabled={isExploring || (mode !== 'learn' && !runCompletion)}
                              onClick={() => {
                                setIsAutoPlaying(false);
                                setCurrentPly(row.black!.ply);
                              }}
                            >
                              {row.black.san}
                            </button>
                          ) : (
                            <span className="move-placeholder">…</span>
                          )
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* VCR Controls for Learn mode or post-run review */}
          {!isExploring && (mode === 'learn' || runCompletion) && (
            <div className="vcr-controls">
              <button
                id="btn-vcr-start"
                type="button"
                className="vcr-btn"
                onClick={() => {
                  setIsAutoPlaying(false);
                  setCurrentPly(0);
                }}
                disabled={currentPly === 0}
                aria-label="Jump to start"
              >
                <ChevronFirst size={17} />
              </button>
              <button
                id="btn-vcr-prev"
                type="button"
                className="vcr-btn"
                onClick={stepBackwardLearn}
                disabled={currentPly === 0}
                aria-label="Previous move"
              >
                <ChevronLeft size={17} />
              </button>
              {mode === 'learn' && (
                <button
                  id="btn-vcr-autoplay"
                  type="button"
                  className={`vcr-btn vcr-play ${isAutoPlaying ? 'is-playing' : ''}`}
                  onClick={() => {
                    if (currentPly >= lineSteps.length) {
                      setCurrentPly(0);
                    }
                    setIsAutoPlaying((p) => !p);
                  }}
                  aria-label={isAutoPlaying ? 'Pause walkthrough' : 'Auto-play walkthrough'}
                >
                  {isAutoPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
              )}
              <button
                id="btn-vcr-next"
                type="button"
                className="vcr-btn"
                onClick={() => {
                  if (mode === 'learn') stepForwardLearn();
                  else setCurrentPly((p) => Math.min(lineSteps.length, p + 1));
                }}
                disabled={currentPly >= lineSteps.length}
                aria-label="Next move"
              >
                <ChevronRight size={17} />
              </button>
              <button
                id="btn-vcr-end"
                type="button"
                className="vcr-btn"
                onClick={() => {
                  setIsAutoPlaying(false);
                  setCurrentPly(lineSteps.length);
                  if (mode === 'learn' && !runCompletion) {
                    void finishLine(0, 0, 'learn');
                  }
                }}
                disabled={currentPly >= lineSteps.length}
                aria-label="Jump to end"
              >
                <ChevronLast size={17} />
              </button>
            </div>
          )}
        </div>

        {/* Sibling Variations Switcher */}
        <div className="sibling-variations">
          <div className="section-label">Variations in {opening.name}</div>
          <div className="sibling-list">
            {opening.variations.map((v) => {
              const st = progressMap[v.id]?.status ?? 'unstarted';
              const isCurrent = v.id === variation.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  className={`sibling-item ${isCurrent ? 'is-selected' : ''}`}
                  onClick={() => onSelectVariation(v.id)}
                >
                  <span className="sibling-name">{v.name}</span>
                  <span className={`dot-status dot-${st}`} title={statusBadgeLabel(st)} />
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
};
