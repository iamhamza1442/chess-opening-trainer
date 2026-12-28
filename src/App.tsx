import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookMarked,
  ExternalLink,
  LogIn,
  LogOut,
  Settings,
  Swords,
  X,
} from 'lucide-react';
import { getVariationById } from './data/openings';
import { useChessProgress } from './hooks/useChessProgress';
import { TrainerWorkspace } from './components/TrainerWorkspace';
import { RepertoireView } from './components/RepertoireView';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';
import type { NavTab, TrainingMode } from './types';

export const App: React.FC = () => {
  const {
    user,
    progressMap,
    sessions,
    settings,
    authNotice,
    syncError,
    isSaving,
    summaryStats,
    recommendedNextVariationId,
    handleSignIn,
    handleSignOut,
    persistCompletion,
    signInAndSaveCompletion,
    updateSettings,
    clearAuthNotice,
  } = useChessProgress();

  const [activeTab, setActiveTab] = useState<NavTab>('train');
  const [activeVariationId, setActiveVariationId] = useState<string>('italian-giuoco-piano');
  const [trainingMode, setTrainingMode] = useState<TrainingMode>('learn');

  const { opening: activeOpening, variation: activeVariation } = useMemo(
    () => getVariationById(activeVariationId),
    [activeVariationId]
  );

  const handleLaunchVariation = (variationId: string, nextMode?: TrainingMode) => {
    setActiveVariationId(variationId);
    if (nextMode) {
      setTrainingMode(nextMode);
    }
    setActiveTab('train');
  };

  const handleNextRecommended = () => {
    const targetId =
      recommendedNextVariationId !== activeVariationId
        ? recommendedNextVariationId
        : activeOpening.variations.find((v) => v.id !== activeVariationId)?.id ??
          recommendedNextVariationId;
    const rec = progressMap[targetId];
    handleLaunchVariation(targetId, rec?.learnCompleted ? 'drill' : 'learn');
  };

  return (
    <div className="app-shell">
      {/* Left Navigation Rail (Desktop) / Bottom Nav (Mobile) */}
      <nav className="nav-rail" aria-label="Primary navigation">
        <div className="nav-brand" onClick={() => setActiveTab('train')}>
          <div className="brand-emblem" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
              <path
                d="M19.5 6C16.5 6.4 13.5 8 11.2 11.2C9.7 13.3 8.8 16 9 18.2C9.2 19.8 11.3 19.7 12.7 18.4C14.1 17 15.8 16.2 17.5 16.5C15.9 19 11.5 20.8 10.5 25.5H23.5C24.2 17.4 23.2 11.3 19.5 6Z"
                fill="#81b64c"
                stroke="#f5f4f0"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <rect x="8.5" y="25.5" width="16.5" height="3" rx="1.2" fill="#f5f4f0" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-name">OpeningLab</span>
            <span className="brand-tag">Opening Trainer</span>
          </div>
        </div>

        <div className="nav-links">
          <button
            id="nav-train"
            type="button"
            className={`nav-item ${activeTab === 'train' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('train')}
          >
            <Swords size={19} />
            <span>Train</span>
          </button>

          <button
            id="nav-repertoire"
            type="button"
            className={`nav-item ${activeTab === 'repertoire' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('repertoire')}
          >
            <BookMarked size={19} />
            <span>Openings</span>
          </button>

          <button
            id="nav-progress"
            type="button"
            className={`nav-item ${activeTab === 'progress' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('progress')}
          >
            <BarChart3 size={19} />
            <span>Progress</span>
            {summaryStats.masteredCount > 0 && (
              <span className="nav-badge">{summaryStats.masteredCount}</span>
            )}
          </button>

          <button
            id="nav-settings"
            type="button"
            className={`nav-item ${activeTab === 'settings' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </div>

        <div className="nav-footer">
          {user ? (
            <div className="account-card">
              <div className="account-meta">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Player avatar'}
                    className="account-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="account-avatar-fallback">
                    {(user.displayName || user.email || 'P')[0].toUpperCase()}
                  </span>
                )}
                <div className="account-info">
                  <span className="account-name">{user.displayName || 'Player'}</span>
                  <span className="account-sub">
                    {summaryStats.masteredCount}/{summaryStats.totalVariations} Mastered
                  </span>
                </div>
              </div>
              <button
                id="btn-sign-out"
                type="button"
                className="icon-btn"
                onClick={handleSignOut}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              id="btn-nav-signin"
              type="button"
              className="btn-signin-rail"
              onClick={handleSignIn}
            >
              <LogIn size={16} />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="main-viewport">
        {(authNotice || syncError) && (
          <div className="alert-banner" role="alert">
            <div className="alert-banner-content">
              <AlertCircle size={17} />
              <span>{authNotice?.message || syncError}</span>
              {authNotice?.standaloneUrl && (
                <a
                  href={authNotice.standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="alert-link"
                >
                  <span>Open in Browser to Sign In</span>
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
            {authNotice && (
              <button
                type="button"
                className="alert-dismiss"
                onClick={clearAuthNotice}
                aria-label="Dismiss alert"
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        {activeTab === 'train' && (
          <TrainerWorkspace
            opening={activeOpening}
            variation={activeVariation}
            mode={trainingMode}
            boardTheme={settings.boardTheme}
            soundEnabled={settings.soundEnabled}
            showCoordinates={settings.showCoordinates}
            autoHintOnMistakes={settings.autoHintOnMistakes}
            user={user}
            isSaving={isSaving}
            progressMap={progressMap}
            onSelectMode={setTrainingMode}
            onSelectVariation={handleLaunchVariation}
            onToggleSound={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
            onAutoSaveCompletion={persistCompletion}
            onSignInAndSave={signInAndSaveCompletion}
            onNextRecommended={handleNextRecommended}
          />
        )}

        {activeTab === 'repertoire' && (
          <RepertoireView
            progressMap={progressMap}
            recommendedVariationId={recommendedNextVariationId}
            onLaunchVariation={handleLaunchVariation}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            user={user}
            progressMap={progressMap}
            sessions={sessions}
            summaryStats={summaryStats}
            onSignIn={handleSignIn}
            onLaunchVariation={handleLaunchVariation}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView user={user} settings={settings} onUpdateSettings={updateSettings} />
        )}
      </main>
    </div>
  );
};
