export type PieceSide = 'w' | 'b';

export type TrainingMode = 'learn' | 'practice' | 'drill';

export type MasteryStatus = 'unstarted' | 'learning' | 'practicing' | 'mastered';

export type BoardThemeId = 'green' | 'walnut' | 'slate' | 'tournament';

export type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type NavTab = 'train' | 'repertoire' | 'progress' | 'settings';

export interface SquareHighlight {
  square: string;
  kind: 'control' | 'target' | 'danger' | 'goal';
  label?: string;
}

export interface OpeningMoveStep {
  /** Standard Algebraic Notation (e.g. "Nf3", "O-O", "exd5") */
  san: string;
  /** Concise title describing this move's tactical or strategic purpose */
  title: string;
  /** Clear coaching explanation of WHY this move is played */
  explanation: string;
  /** Subtle strategic clue shown in Practice mode without revealing the exact square */
  clue?: string;
  /** Key motif tag (e.g. "Center Control", "King Safety", "Tactical Trap") */
  concept?: string;
  /** Short badge describing the concrete advantage gained by this move */
  advantage?: string;
  /** Approximate positional evaluation from White's perspective (e.g. +0.8) */
  evalScore?: number;
  /** Plain-language goal shown before the player plays this move in Practice mode */
  goal?: string;
  /** 1-line explanation of how the game advances next */
  nextPlan?: string;
  /** Board squares to highlight after this move lands */
  highlights?: SquareHighlight[];
  /** Secondary arrows illustrating pressure, targets, or threats */
  cueArrows?: BoardArrow[];
}

export interface VariationOutcome {
  evalScore: number;
  headline: string;
  advantagePoints: string[];
  howToAdvance: string[];
  continuationPreview?: string;
}

export interface OpeningVariation {
  id: string;
  openingId: string;
  name: string;
  eco: string;
  difficulty: DifficultyLevel;
  summary: string;
  keyIdeas: string[];
  outcome?: VariationOutcome;
  moves: OpeningMoveStep[];
}

export interface ChessOpening {
  id: string;
  name: string;
  ecoRange: string;
  side: PieceSide;
  tagline: string;
  description: string;
  difficulty: DifficultyLevel;
  popularity: number;
  styleTag: string;
  variations: OpeningVariation[];
}

export interface VariationProgress {
  ownerId: string;
  openingId: string;
  variationId: string;
  status: Exclude<MasteryStatus, 'unstarted'>;
  learnCompleted: boolean;
  attempts: number;
  cleanRuns: number;
  bestAccuracy: number;
  lastAccuracy: number;
  streak: number;
  mistakesTotal: number;
  lastPracticedAt: string;
  masteredAt: string;
  nextReviewAt: string;
}

export interface PracticeSession {
  id?: string;
  ownerId: string;
  openingId: string;
  variationId: string;
  mode: TrainingMode;
  accuracy: number;
  mistakes: number;
  hintsUsed: number;
  passed: boolean;
  completedAt: string;
}

export interface UserSettings {
  ownerId: string;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  showCoordinates: boolean;
  autoHintOnMistakes: boolean;
  updatedAt: string;
}

export interface PendingCompletion {
  openingId: string;
  variationId: string;
  mode: TrainingMode;
  accuracy: number;
  mistakes: number;
  hintsUsed: number;
  passed: boolean;
  earnedMastery: boolean;
}

export interface BoardArrow {
  from: string;
  to: string;
  color: 'coach' | 'hint' | 'warning' | 'threat' | 'plan';
  dashed?: boolean;
}
