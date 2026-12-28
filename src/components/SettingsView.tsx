import React from 'react';
import { Check, Palette, ShieldCheck, Sliders } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { BoardThemeId, UserSettings } from '../types';

interface SettingsViewProps {
  user: User | null;
  settings: Omit<UserSettings, 'ownerId' | 'updatedAt'>;
  onUpdateSettings: (
    patch: Partial<Omit<UserSettings, 'ownerId' | 'updatedAt'>>,
    promptSignInIfNeeded?: boolean
  ) => void;
}

const THEMES: { id: BoardThemeId; name: string; light: string; dark: string; desc: string }[] = [
  {
    id: 'green',
    name: 'Classic Green',
    light: '#eeeed2',
    dark: '#769656',
    desc: 'Iconic tournament green & cream',
  },
  {
    id: 'walnut',
    name: 'Tournament Walnut',
    light: '#f0d9b5',
    dark: '#b58863',
    desc: 'Warm classic wood grain contrast',
  },
  {
    id: 'slate',
    name: 'Grandmaster Slate',
    light: '#dee3e6',
    dark: '#8ca2ad',
    desc: 'Cool, calm studio slate tones',
  },
  {
    id: 'tournament',
    name: 'Emerald Club',
    light: '#ebecd0',
    dark: '#4f7a65',
    desc: 'Deep forest emerald felt squares',
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  settings,
  onUpdateSettings,
}) => {
  return (
    <div className="page-container page-narrow">
      <header className="page-header">
        <div>
          <h1 className="page-title">Board & Training Settings</h1>
          <p className="page-subtitle">
            Customize your chessboard appearance, sound feedback, and practice coaching behavior.
          </p>
        </div>
      </header>

      <section className="panel-block">
        <div className="panel-block-header">
          <h2 className="icon-heading">
            <Palette size={18} />
            <span>Chessboard Theme</span>
          </h2>
        </div>

        <div className="theme-grid">
          {THEMES.map((theme) => {
            const selected = settings.boardTheme === theme.id;
            return (
              <button
                key={theme.id}
                id={`btn-theme-${theme.id}`}
                type="button"
                className={`theme-card ${selected ? 'is-selected' : ''}`}
                onClick={() => onUpdateSettings({ boardTheme: theme.id })}
              >
                <div className="mini-board-preview" aria-hidden="true">
                  {[0, 1, 2, 3].map((r) =>
                    [0, 1, 2, 3].map((c) => (
                      <span
                        key={`${r}-${c}`}
                        style={{ backgroundColor: (r + c) % 2 === 0 ? theme.light : theme.dark }}
                      />
                    ))
                  )}
                </div>
                <div className="theme-card-info">
                  <div className="theme-card-title">
                    <span>{theme.name}</span>
                    {selected && <Check size={15} className="icon-green" />}
                  </div>
                  <span className="theme-card-desc">{theme.desc}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="panel-block">
        <div className="panel-block-header">
          <h2 className="icon-heading">
            <Sliders size={18} />
            <span>Training Preferences</span>
          </h2>
        </div>

        <div className="toggle-list">
          <label className="toggle-row" htmlFor="toggle-sound">
            <div>
              <div className="toggle-title">Move & Feedback Sound Effects</div>
              <div className="toggle-desc">
                Play subtle audio cues for moves, captures, checks, mistakes, and completed lines.
              </div>
            </div>
            <input
              id="toggle-sound"
              type="checkbox"
              className="switch-input"
              checked={settings.soundEnabled}
              onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
            />
          </label>

          <label className="toggle-row" htmlFor="toggle-coords">
            <div>
              <div className="toggle-title">Show Board Coordinates</div>
              <div className="toggle-desc">
                Display rank (1–8) and file (a–h) labels along the edges of the chessboard.
              </div>
            </div>
            <input
              id="toggle-coords"
              type="checkbox"
              className="switch-input"
              checked={settings.showCoordinates}
              onChange={(e) => onUpdateSettings({ showCoordinates: e.target.checked })}
            />
          </label>

          <label className="toggle-row" htmlFor="toggle-autohint">
            <div>
              <div className="toggle-title">Auto-Hint After 2 Mistakes (Practice Mode)</div>
              <div className="toggle-desc">
                Automatically show a golden move arrow in Practice mode if you miss the same move twice.
              </div>
            </div>
            <input
              id="toggle-autohint"
              type="checkbox"
              className="switch-input"
              checked={settings.autoHintOnMistakes}
              onChange={(e) => onUpdateSettings({ autoHintOnMistakes: e.target.checked })}
            />
          </label>
        </div>

        {!user && (
          <div className="settings-sync-footer">
            <span>Sign in with Google to remember these preferences across devices.</span>
            <button
              id="btn-save-settings-signin"
              type="button"
              className="btn-primary"
              onClick={() => onUpdateSettings({}, true)}
            >
              <ShieldCheck size={15} />
              <span>Save Preferences to Account</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
