import React from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Flame,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { CHESS_OPENINGS, getVariationById } from '../data/openings';
import type { MasteryStatus, PracticeSession, TrainingMode, VariationProgress } from '../types';

interface ProgressViewProps {
  user: User | null;
  progressMap: Record<string, VariationProgress>;
  sessions: PracticeSession[];
  summaryStats: {
    totalVariations: number;
    masteredCount: number;
    practicingCount: number;
    learningCount: number;
    dueForReviewCount: number;
    avgAccuracy: number;
    totalSessions: number;
  };
  onSignIn: () => void;
  onLaunchVariation: (variationId: string, mode: TrainingMode) => void;
}

function formatRelativeDate(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMins = Math.round((Date.now() - date.getTime()) / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  user,
  progressMap,
  sessions,
  summaryStats,
  onSignIn,
  onLaunchVariation,
}) => {
  const masteryPercent = Math.round(
    (summaryStats.masteredCount / Math.max(1, summaryStats.totalVariations)) * 100
  );

  const whiteVariations = CHESS_OPENINGS.filter((o) => o.side === 'w').flatMap((o) => o.variations);
  const blackVariations = CHESS_OPENINGS.filter((o) => o.side === 'b').flatMap((o) => o.variations);
  const whiteMastered = whiteVariations.filter(
    (v) => progressMap[v.id]?.status === 'mastered'
  ).length;
  const blackMastered = blackVariations.filter(
    (v) => progressMap[v.id]?.status === 'mastered'
  ).length;

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Mastery & Progress</h1>
          <p className="page-subtitle">
            Track which openings and variations you’ve mastered, pinpoint weak spots, and review lines on schedule.
          </p>
        </div>
      </header>

      {!user && (
        <div className="signin-callout">
          <div className="signin-callout-text">
            <ShieldCheck size={22} className="icon-green" />
            <div>
              <h2>Sign in to save your mastery progress</h2>
              <p>
                Your accuracy scores, streaks, and mastered opening badges sync automatically to your account once you sign in with Google.
              </p>
            </div>
          </div>
          <button id="btn-progress-signin" type="button" className="btn-primary" onClick={onSignIn}>
            Sign in with Google
          </button>
        </div>
      )}

      <div className="stats-strip">
        <div className="stat-card">
          <div className="stat-icon-wrap stat-gold">
            <Award size={20} />
          </div>
          <div>
            <div className="stat-value">
              {summaryStats.masteredCount} / {summaryStats.totalVariations}
            </div>
            <div className="stat-label">Variations Mastered ({masteryPercent}%)</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon-wrap stat-green">
            <Target size={20} />
          </div>
          <div>
            <div className="stat-value">{summaryStats.avgAccuracy}%</div>
            <div className="stat-label">Average Drill Accuracy</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon-wrap stat-sky">
            <TrendingUp size={20} />
          </div>
          <div>
            <div className="stat-value">
              {summaryStats.practicingCount + summaryStats.learningCount}
            </div>
            <div className="stat-label">Lines Currently In Progress</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon-wrap stat-coral">
            <Clock size={20} />
          </div>
          <div>
            <div className="stat-value">{summaryStats.totalSessions}</div>
            <div className="stat-label">Completed Sessions</div>
          </div>
        </div>
      </div>

      <div className="side-breakdown-grid">
        <div className="breakdown-card">
          <div className="breakdown-top">
            <span className="breakdown-title">
              <span className="side-swatch swatch-white swatch-sm" />
              White Repertoire Mastery
            </span>
            <span className="breakdown-count">
              {whiteMastered} / {whiteVariations.length}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.round((whiteMastered / Math.max(1, whiteVariations.length)) * 100)}%`,
              }}
            />
          </div>
        </div>

        <div className="breakdown-card">
          <div className="breakdown-top">
            <span className="breakdown-title">
              <span className="side-swatch swatch-black swatch-sm" />
              Black Defense Mastery
            </span>
            <span className="breakdown-count">
              {blackMastered} / {blackVariations.length}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.round((blackMastered / Math.max(1, blackVariations.length)) * 100)}%`,
              }}
            />
          </div>
        </div>
      </div>

      <div className="progress-columns">
        <section className="panel-block">
          <div className="panel-block-header">
            <h2>Opening Mastery Matrix</h2>
            <span className="panel-hint">Score 100% in a Drill (or two 90%+ drills) to master</span>
          </div>

          <div className="matrix-list">
            {CHESS_OPENINGS.map((opening) => (
              <div key={opening.id} className="matrix-group">
                <div className="matrix-group-header">
                  <span className="matrix-opening-name">{opening.name}</span>
                  <span className="eco-chip">{opening.side === 'w' ? 'White' : 'Black'}</span>
                </div>
                {opening.variations.map((variation) => {
                  const rec: VariationProgress | undefined = progressMap[variation.id];
                  const status: MasteryStatus = rec ? rec.status : 'unstarted';
                  return (
                    <div key={variation.id} className="matrix-row">
                      <div className="matrix-var-info">
                        <span className={`dot-status dot-${status}`} />
                        <span className="matrix-var-name">{variation.name}</span>
                      </div>
                      <div className="matrix-var-stats">
                        <span className={`status-pill status-${status}`}>
                          {status === 'mastered' ? 'Mastered' : status === 'practicing' ? 'Practicing' : status === 'learning' ? 'Learning' : 'Not Started'}
                        </span>
                        <span className="matrix-acc">
                          {rec && rec.attempts > 0 ? `${rec.bestAccuracy}%` : '—'}
                        </span>
                        <button
                          type="button"
                          className="mini-action mini-action-primary"
                          onClick={() =>
                            onLaunchVariation(
                              variation.id,
                              status === 'unstarted' ? 'learn' : 'drill'
                            )
                          }
                        >
                          <Flame size={12} />
                          <span>{status === 'unstarted' ? 'Start' : 'Drill'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        <section className="panel-block">
          <div className="panel-block-header">
            <h2>Recent Training Activity</h2>
            <span className="panel-hint">Latest saved runs</span>
          </div>

          {sessions.length === 0 ? (
            <div className="empty-history">
              <CheckCircle2 size={28} />
              <p>
                {user
                  ? 'No completed sessions yet. Finish a Learn walkthrough or Drill to see your history here.'
                  : 'Sign in with Google and complete a session to build your training log.'}
              </p>
            </div>
          ) : (
            <div className="session-feed">
              {sessions.slice(0, 15).map((session, idx) => {
                const { opening, variation } = getVariationById(session.variationId);
                return (
                  <div key={session.id ?? `${session.variationId}-${idx}`} className="session-item">
                    <div className="session-item-left">
                      <span className={`mode-tag mode-tag-${session.mode}`}>
                        {session.mode}
                      </span>
                      <div>
                        <div className="session-var-title">{variation.name}</div>
                        <div className="session-opening-sub">
                          {opening.name} • {formatRelativeDate(session.completedAt)}
                        </div>
                      </div>
                    </div>
                    <div className="session-item-right">
                      <span className="session-accuracy">{session.accuracy}%</span>
                      <span className="session-mistakes">
                        {session.mistakes === 0 ? 'Flawless' : `${session.mistakes} err`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
