import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Crosshair,
  Flame,
  Play,
  Search,
  Sparkles,
} from 'lucide-react';
import { CHESS_OPENINGS, getVariationById } from '../data/openings';
import type { MasteryStatus, PieceSide, TrainingMode, VariationProgress } from '../types';

interface RepertoireViewProps {
  progressMap: Record<string, VariationProgress>;
  recommendedVariationId: string;
  onLaunchVariation: (variationId: string, mode: TrainingMode) => void;
}

export const RepertoireView: React.FC<RepertoireViewProps> = ({
  progressMap,
  recommendedVariationId,
  onLaunchVariation,
}) => {
  const [sideFilter, setSideFilter] = useState<'all' | PieceSide>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | MasteryStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const recommended = useMemo(
    () => getVariationById(recommendedVariationId),
    [recommendedVariationId]
  );

  const filteredOpenings = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return CHESS_OPENINGS.filter((opening) => {
      if (sideFilter !== 'all' && opening.side !== sideFilter) return false;
      if (query) {
        const matchesOpening =
          opening.name.toLowerCase().includes(query) ||
          opening.tagline.toLowerCase().includes(query) ||
          opening.styleTag.toLowerCase().includes(query) ||
          opening.variations.some((v) => v.name.toLowerCase().includes(query));
        if (!matchesOpening) return false;
      }
      if (statusFilter !== 'all') {
        const hasMatchingStatus = opening.variations.some(
          (v) => (progressMap[v.id]?.status ?? 'unstarted') === statusFilter
        );
        if (!hasMatchingStatus) return false;
      }
      return true;
    });
  }, [progressMap, searchTerm, sideFilter, statusFilter]);

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Opening Repertoire</h1>
          <p className="page-subtitle">
            Master the highest-impact chess openings for White and Black with guided lines and interactive drills.
          </p>
        </div>

        <div className="recommended-banner">
          <div className="recommended-info">
            <span className="recommended-kicker">
              <Sparkles size={13} />
              <span>Recommended Next</span>
            </span>
            <div className="recommended-title">
              {recommended.opening.name} — {recommended.variation.name}
            </div>
          </div>
          <button
            id="btn-launch-recommended"
            type="button"
            className="btn-primary"
            onClick={() =>
              onLaunchVariation(
                recommended.variation.id,
                progressMap[recommended.variation.id]?.learnCompleted ? 'drill' : 'learn'
              )
            }
          >
            <Play size={15} />
            <span>Train Now</span>
          </button>
        </div>
      </header>

      <div className="filter-toolbar">
        <div className="filter-group" role="group" aria-label="Filter by side">
          <button
            type="button"
            className={`filter-pill ${sideFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setSideFilter('all')}
          >
            All Sides
          </button>
          <button
            type="button"
            className={`filter-pill ${sideFilter === 'w' ? 'is-active' : ''}`}
            onClick={() => setSideFilter('w')}
          >
            <span className="side-swatch swatch-white swatch-sm" />
            White Openings
          </button>
          <button
            type="button"
            className={`filter-pill ${sideFilter === 'b' ? 'is-active' : ''}`}
            onClick={() => setSideFilter('b')}
          >
            <span className="side-swatch swatch-black swatch-sm" />
            Black Defenses
          </button>
        </div>

        <div className="filter-right">
          <select
            id="select-status-filter"
            className="select-input"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | MasteryStatus)}
            aria-label="Filter by mastery status"
          >
            <option value="all">All Progress States</option>
            <option value="unstarted">Not Started</option>
            <option value="learning">Learning</option>
            <option value="practicing">Practicing</option>
            <option value="mastered">Mastered</option>
          </select>

          <div className="search-box">
            <Search size={15} className="search-icon" />
            <input
              id="input-search-openings"
              type="search"
              placeholder="Search openings or variations..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      {filteredOpenings.length === 0 ? (
        <div className="empty-state-card">
          <p>No openings match your current filter.</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setSideFilter('all');
              setStatusFilter('all');
              setSearchTerm('');
            }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="openings-grid">
          {filteredOpenings.map((opening) => {
            const masteredInOpening = opening.variations.filter(
              (v) => progressMap[v.id]?.status === 'mastered'
            ).length;
            const pct = Math.round((masteredInOpening / opening.variations.length) * 100);

            return (
              <article key={opening.id} className="opening-card">
                <div className="opening-card-header">
                  <div className="opening-meta-row">
                    <span className={`side-badge side-${opening.side}`}>
                      <span
                        className={`side-swatch swatch-sm ${opening.side === 'w' ? 'swatch-white' : 'swatch-black'}`}
                      />
                      {opening.side === 'w' ? 'White' : 'Black'}
                    </span>
                    <span className="eco-chip">{opening.ecoRange}</span>
                    <span className="style-chip">{opening.styleTag}</span>
                  </div>

                  <div className="opening-title-line">
                    <h2 className="opening-card-title">{opening.name}</h2>
                    <span className="mastery-fraction">
                      {masteredInOpening}/{opening.variations.length} Mastered
                    </span>
                  </div>
                  <p className="opening-tagline">{opening.tagline}</p>

                  <div className="progress-track" aria-label={`${pct}% mastered`}>
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <div className="variation-list">
                  {opening.variations.map((variation) => {
                    const rec = progressMap[variation.id];
                    const status: MasteryStatus = rec?.status ?? 'unstarted';
                    return (
                      <div key={variation.id} className="variation-row">
                        <div className="variation-row-info">
                          <div className="variation-row-top">
                            <span className={`dot-status dot-${status}`} />
                            <span className="variation-row-name">{variation.name}</span>
                            <span className="variation-eco">{variation.eco}</span>
                          </div>
                          <div className="variation-row-sub">
                            <span>{variation.moves.length} plies</span>
                            {rec && rec.attempts > 0 && (
                              <span>• Best {rec.bestAccuracy}%</span>
                            )}
                            {status === 'mastered' && (
                              <span className="inline-mastered-tag">
                                <Award size={12} /> Mastered
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="variation-row-actions">
                          <button
                            type="button"
                            className="mini-action"
                            onClick={() => onLaunchVariation(variation.id, 'learn')}
                            title="Learn walkthrough"
                          >
                            <BookOpen size={13} />
                            <span>Learn</span>
                          </button>
                          <button
                            type="button"
                            className="mini-action"
                            onClick={() => onLaunchVariation(variation.id, 'practice')}
                            title="Practice with hints"
                          >
                            <Crosshair size={13} />
                            <span>Practice</span>
                          </button>
                          <button
                            type="button"
                            className="mini-action mini-action-primary"
                            onClick={() => onLaunchVariation(variation.id, 'drill')}
                            title="Mastery drill"
                          >
                            <Flame size={13} />
                            <span>Drill</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
