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
  TrainingMode,
  VariationProgress,
} from '../types';
import { Chessboard } from './Chessboard';
import { playBoardSound } from '../utils/sound';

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
  const [runCompletion, setRunCompletion] = useState<
    (PendingCompletion & { savedToAccount: boolean }) | null
  >(null);

  const opponentTimerRef = useRef<number | null>(null);
  const autoPlayTimerRef = useRef<number | null>(null);
  const wrongFlashTimerRef = useRef<number | null>(null);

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
      setRunCompletion(null);

      if (targetMode === 'learn') {
        setFeedback({
          tone: 'neutral',
          headline: `Learn: ${variation.name}`,
          detail: variation.summary,
          concept: 'Guided Walkthrough',
        });
      } else if (targetMode === 'practice') {
        setFeedback({
          tone: 'neutral',
          headline: `Your turn as ${opening.side === 'w' ? 'White' : 'Black'}`,
          detail:
            opening.side === 'w'
              ? 'Play the opening move on the board. Use Clue or Show Move anytime if you get stuck.'
              : 'Watch White’s opening move, then respond with the main-line reply.',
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
        const stepInfo = variation.moves[currentPly];
        setFeedback({
          tone: 'neutral',
          headline: `Opponent played ${nextStep.san}`,
          detail: stepInfo?.explanation || 'Your turn — find the main-line response.',
          concept: 'Your Turn',
        });
      }
    }, 420);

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
    if (currentPly === 0) return new Chess().fen();
    return lineSteps[currentPly - 1]?.fenAfter ?? new Chess().fen();
  }, [currentPly, lineSteps]);

  const lastMove = useMemo(() => {
    if (currentPly === 0) return null;
    const step = lineSteps[currentPly - 1];
    return step ? { from: step.from, to: step.to } : null;
  }, [currentPly, lineSteps]);

  const expectedNextStep = currentPly < lineSteps.length ? lineSteps[currentPly] : null;
  const expectedMoveMeta = currentPly < variation.moves.length ? variation.moves[currentPly] : null;
  const currentMoveMeta = currentPly > 0 ? variation.moves[currentPly - 1] : null;

  const isUsersTurn =
    Boolean(expectedNextStep) &&
    !runCompletion &&
    (mode === 'learn' || expectedNextStep?.color === playerSide);

  const arrows = useMemo<BoardArrow[]>(() => {
    if (!expectedNextStep || runCompletion) return [];
    if (mode === 'learn') {
      return [{ from: expectedNextStep.from, to: expectedNextStep.to, color: 'coach' }];
    }
    if (mode === 'practice' && showHintArrow && expectedNextStep.color === playerSide) {
      return [{ from: expectedNextStep.from, to: expectedNextStep.to, color: 'hint' }];
    }
    return [];
  }, [expectedNextStep, mode, playerSide, runCompletion, showHintArrow]);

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
        void finishLine(mistakes, hintsUsed, mode);
      } else {
        setFeedback({
          tone: 'success',
          headline: `${expectedNextStep.san} — ${playedMeta?.title ?? 'Accurate move!'}`,
          detail: playedMeta?.explanation ?? 'Right on the book line.',
          concept: playedMeta?.concept,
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

  // Group moves into pairs for Chess.com 2-column notation sheet
  const moveRows = useMemo(() => {
    const rows: {
      moveNumber: number;
      white?: ComputedLineStep;
      black?: ComputedLineStep;
    }[] = [];
    for (let i = 0; i < lineSteps.length; i += 2) {
      rows.push({
        moveNumber: Math.floor(i / 2) + 1,
        white: lineSteps[i],
        black: lineSteps[i + 1],
      });
    }
    return rows;
  }, [lineSteps]);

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
      };
    }
    if (currentMoveMeta && currentPly > 0) {
      const step = lineSteps[currentPly - 1];
      return {
        tone: 'neutral',
        headline: `${Math.ceil(currentPly / 2)}${step?.color === 'w' ? '.' : '...'} ${step?.san} — ${currentMoveMeta.title}`,
        detail: currentMoveMeta.explanation,
        concept: currentMoveMeta.concept,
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
              {mode === 'learn'
                ? `Ply ${currentPly} / ${lineSteps.length}`
                : `Move ${completedUserMoves} / ${totalUserMoves}`}
            </span>
          </div>
        </div>

        <div className="board-frame">
          <Chessboard
            fen={currentFen}
            orientation={orientation}
            interactive={isUsersTurn}
            allowedSide={mode === 'learn' ? undefined : playerSide}
            theme={boardTheme}
            showCoordinates={showCoordinates}
            lastMove={lastMove}
            wrongMove={wrongMoveFlash}
            arrows={arrows}
            onMoveAttempt={handleMoveAttempt}
          />
        </div>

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

        {/* Live Metrics Bar in Practice / Drill */}
        {mode !== 'learn' && (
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

        {/* Coach Feedback / Completion Card */}
        {runCompletion ? (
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
              {runCompletion.mode === 'learn' && (
                <button
                  id="btn-advance-practice"
                  type="button"
                  className="btn-primary"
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
                  className="btn-primary"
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
                  className="btn-primary"
                  onClick={onNextRecommended}
                >
                  <span>Next Recommended Line</span>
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
          displayedCoach && (
            <div className={`coach-card tone-${displayedCoach.tone}`}>
              <div className="coach-card-top">
                <span className="coach-badge">
                  <Sparkles size={13} />
                  <span>{displayedCoach.concept || 'Coach Insight'}</span>
                </span>
                {mode === 'learn' && expectedNextStep && (
                  <span className="next-move-chip">Next: {expectedNextStep.san}</span>
                )}
              </div>
              <h2 className="coach-headline">{displayedCoach.headline}</h2>
              <p className="coach-detail">{displayedCoach.detail}</p>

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
          )
        )}

        {/* Key Ideas Accordion / Compact List in Learn Mode */}
        {mode === 'learn' && (
          <div className="key-ideas-box">
            <div className="section-label">Key Strategic Ideas</div>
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
              {mode === 'learn' ? 'Click any move to inspect' : `${lineSteps.length} half-moves`}
            </span>
          </div>

          <div className="move-sheet-scroll">
            <table className="move-table">
              <tbody>
                {moveRows.map((row) => {
                  const whiteVisible =
                    mode === 'learn' || runCompletion !== null || (row.white && row.white.ply <= currentPly);
                  const blackVisible =
                    mode === 'learn' || runCompletion !== null || (row.black && row.black.ply <= currentPly);

                  return (
                    <tr key={row.moveNumber}>
                      <td className="move-num">{row.moveNumber}.</td>
                      <td>
                        {row.white && whiteVisible ? (
                          <button
                            type="button"
                            className={`move-cell ${currentPly === row.white.ply ? 'is-current' : ''}`}
                            disabled={mode !== 'learn' && !runCompletion}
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
                              className={`move-cell ${currentPly === row.black.ply ? 'is-current' : ''}`}
                              disabled={mode !== 'learn' && !runCompletion}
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
          {(mode === 'learn' || runCompletion) && (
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
