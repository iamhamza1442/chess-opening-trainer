import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  type AuthSignInResult,
} from '../firebase';
import { ALL_VARIATIONS } from '../data/openings';
import type {
  MasteryStatus,
  PendingCompletion,
  PracticeSession,
  UserSettings,
  VariationProgress,
} from '../types';

export const DEFAULT_SETTINGS: Omit<UserSettings, 'ownerId' | 'updatedAt'> = {
  boardTheme: 'green',
  soundEnabled: true,
  showCoordinates: true,
  autoHintOnMistakes: true,
};

function computeNextReviewIso(status: VariationProgress['status'], streak: number): string {
  const now = Date.now();
  const hours =
    status === 'mastered'
      ? Math.min(24 * 14, 24 * Math.max(2, streak * 2))
      : status === 'practicing'
        ? 24
        : 6;
  return new Date(now + hours * 60 * 60 * 1000).toISOString();
}

export function evaluateProgressUpdate(
  existing: VariationProgress | undefined,
  ownerId: string,
  completion: Omit<PendingCompletion, 'earnedMastery'>
): { record: VariationProgress; earnedMastery: boolean } {
  const nowIso = new Date().toISOString();
  const prevAttempts = existing?.attempts ?? 0;
  const prevCleanRuns = existing?.cleanRuns ?? 0;
  const prevBest = existing?.bestAccuracy ?? 0;
  const prevStreak = existing?.streak ?? 0;
  const prevMistakes = existing?.mistakesTotal ?? 0;
  const prevLearn = existing?.learnCompleted ?? false;
  const prevStatus = existing?.status;
  const prevMasteredAt = existing?.masteredAt ?? '';

  if (completion.mode === 'learn') {
    const status: VariationProgress['status'] = prevStatus ?? 'learning';
    return {
      earnedMastery: false,
      record: {
        ownerId,
        openingId: completion.openingId,
        variationId: completion.variationId,
        status,
        learnCompleted: true,
        attempts: prevAttempts,
        cleanRuns: prevCleanRuns,
        bestAccuracy: prevBest,
        lastAccuracy: existing?.lastAccuracy ?? 100,
        streak: prevStreak,
        mistakesTotal: prevMistakes,
        lastPracticedAt: nowIso,
        masteredAt: prevMasteredAt,
        nextReviewAt: existing?.nextReviewAt || computeNextReviewIso(status, prevStreak),
      },
    };
  }

  const isCleanDrill =
    completion.mode === 'drill' && completion.accuracy >= 90 && completion.hintsUsed === 0;
  const isFlawlessDrill =
    completion.mode === 'drill' && completion.accuracy === 100 && completion.hintsUsed === 0;

  const attempts = prevAttempts + 1;
  const cleanRuns = isCleanDrill ? prevCleanRuns + 1 : prevCleanRuns;
  const bestAccuracy = Math.max(prevBest, completion.accuracy);
  const streak = isCleanDrill || (completion.mode === 'practice' && completion.accuracy >= 85)
    ? prevStreak + 1
    : 0;
  const mistakesTotal = prevMistakes + completion.mistakes;

  let status: VariationProgress['status'] = prevStatus ?? 'learning';
  let masteredAt = prevMasteredAt;
  let earnedMastery = false;

  if (prevStatus === 'mastered' || isFlawlessDrill || cleanRuns >= 2) {
    status = 'mastered';
    if (!masteredAt) {
      masteredAt = nowIso;
      earnedMastery = true;
    }
  } else if (completion.accuracy >= 75 || prevStatus === 'practicing') {
    status = 'practicing';
  } else {
    status = 'learning';
  }

  return {
    earnedMastery,
    record: {
      ownerId,
      openingId: completion.openingId,
      variationId: completion.variationId,
      status,
      learnCompleted: prevLearn || completion.accuracy >= 80,
      attempts,
      cleanRuns,
      bestAccuracy,
      lastAccuracy: completion.accuracy,
      streak,
      mistakesTotal,
      lastPracticedAt: nowIso,
      masteredAt,
      nextReviewAt: computeNextReviewIso(status, streak),
    },
  };
}

export function useChessProgress() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, VariationProgress>>({});
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [settings, setSettings] = useState<Omit<UserSettings, 'ownerId' | 'updatedAt'>>(
    DEFAULT_SETTINGS
  );
  const [authNotice, setAuthNotice] = useState<{
    message: string;
    standaloneUrl?: string;
  } | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let unsubProgress: Unsubscribe | null = null;
    let unsubSessions: Unsubscribe | null = null;
    let unsubSettings: Unsubscribe | null = null;

    const cleanupListeners = () => {
      unsubProgress?.();
      unsubSessions?.();
      unsubSettings?.();
      unsubProgress = null;
      unsubSessions = null;
      unsubSettings = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      cleanupListeners();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setProgressMap({});
        setSessions([]);
        setSettings(DEFAULT_SETTINGS);
        return;
      }

      setAuthNotice(null);
      setSyncError(null);

      const progressQuery = query(
        collection(db, 'variationProgress'),
        where('ownerId', '==', nextUser.uid)
      );
      unsubProgress = onSnapshot(
        progressQuery,
        (snapshot) => {
          const nextMap: Record<string, VariationProgress> = {};
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as VariationProgress;
            if (data.variationId) {
              nextMap[data.variationId] = data;
            }
          });
          setProgressMap(nextMap);
        },
        (err) => {
          setSyncError('Unable to load saved opening progress.');
          handleFirestoreError(err, OperationType.LIST, 'variationProgress');
        }
      );

      const sessionsQuery = query(
        collection(db, 'practiceSessions'),
        where('ownerId', '==', nextUser.uid)
      );
      unsubSessions = onSnapshot(
        sessionsQuery,
        (snapshot) => {
          const list: PracticeSession[] = [];
          snapshot.forEach((docSnap) => {
            list.push({ id: docSnap.id, ...(docSnap.data() as PracticeSession) });
          });
          list.sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
          setSessions(list.slice(0, 40));
        },
        (err) => {
          setSyncError('Unable to load practice history.');
          handleFirestoreError(err, OperationType.LIST, 'practiceSessions');
        }
      );

      const settingsRef = doc(db, 'userSettings', nextUser.uid);
      unsubSettings = onSnapshot(
        settingsRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as UserSettings;
            setSettings({
              boardTheme: data.boardTheme ?? DEFAULT_SETTINGS.boardTheme,
              soundEnabled: data.soundEnabled ?? DEFAULT_SETTINGS.soundEnabled,
              showCoordinates: data.showCoordinates ?? DEFAULT_SETTINGS.showCoordinates,
              autoHintOnMistakes: data.autoHintOnMistakes ?? DEFAULT_SETTINGS.autoHintOnMistakes,
            });
          }
        },
        (err) => {
          setSyncError('Unable to load user preferences.');
          handleFirestoreError(err, OperationType.GET, `userSettings/${nextUser.uid}`);
        }
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const handleSignIn = useCallback(async (): Promise<AuthSignInResult> => {
    setAuthNotice(null);
    const result = await signInWithGoogle();
    if (!result.user && result.errorMessage) {
      setAuthNotice({
        message: result.errorMessage,
        standaloneUrl: result.needsStandaloneTab ? result.standaloneUrl : undefined,
      });
    }
    return result;
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthNotice(null);
    await signOutUser();
  }, []);

  const persistCompletion = useCallback(
    async (
      completion: Omit<PendingCompletion, 'earnedMastery'>,
      explicitUser?: User
    ): Promise<{ saved: boolean; earnedMastery: boolean }> => {
      const activeUser = explicitUser ?? auth.currentUser;
      if (!activeUser) {
        return { saved: false, earnedMastery: false };
      }

      setIsSaving(true);
      setSyncError(null);
      try {
        const existing = progressMap[completion.variationId];
        const { record, earnedMastery } = evaluateProgressUpdate(
          existing,
          activeUser.uid,
          completion
        );

        const progressDocId = `${activeUser.uid}__${completion.variationId}`;
        const progressRef = doc(db, 'variationProgress', progressDocId);
        await setDoc(progressRef, record);

        const sessionDoc: PracticeSession = {
          ownerId: activeUser.uid,
          openingId: completion.openingId,
          variationId: completion.variationId,
          mode: completion.mode,
          accuracy: completion.accuracy,
          mistakes: completion.mistakes,
          hintsUsed: completion.hintsUsed,
          passed: completion.passed,
          completedAt: new Date().toISOString(),
        };
        await addDoc(collection(db, 'practiceSessions'), sessionDoc);

        return { saved: true, earnedMastery };
      } catch (err) {
        setSyncError('Could not save your session right now. Please try again.');
        handleFirestoreError(err, OperationType.WRITE, 'variationProgress');
      } finally {
        setIsSaving(false);
      }
    },
    [progressMap]
  );

  const signInAndSaveCompletion = useCallback(
    async (
      completion: Omit<PendingCompletion, 'earnedMastery'>
    ): Promise<{ saved: boolean; earnedMastery: boolean }> => {
      if (auth.currentUser) {
        return persistCompletion(completion, auth.currentUser);
      }
      const res = await handleSignIn();
      if (!res.user) {
        return { saved: false, earnedMastery: false };
      }
      return persistCompletion(completion, res.user);
    },
    [handleSignIn, persistCompletion]
  );

  const updateSettings = useCallback(
    async (
      patch: Partial<Omit<UserSettings, 'ownerId' | 'updatedAt'>>,
      promptSignInIfNeeded = false
    ) => {
      const next = { ...settings, ...patch };
      setSettings(next);

      let activeUser = auth.currentUser;
      if (!activeUser && promptSignInIfNeeded) {
        const res = await handleSignIn();
        activeUser = res.user;
      }
      if (!activeUser) return;

      const settingsPayload: UserSettings = {
        ownerId: activeUser.uid,
        boardTheme: next.boardTheme,
        soundEnabled: next.soundEnabled,
        showCoordinates: next.showCoordinates,
        autoHintOnMistakes: next.autoHintOnMistakes,
        updatedAt: new Date().toISOString(),
      };
      try {
        await setDoc(doc(db, 'userSettings', activeUser.uid), settingsPayload);
      } catch (err) {
        setSyncError('Could not save settings.');
        handleFirestoreError(err, OperationType.WRITE, `userSettings/${activeUser.uid}`);
      }
    },
    [handleSignIn, settings]
  );

  const getVariationStatus = useCallback(
    (variationId: string): MasteryStatus => {
      return progressMap[variationId]?.status ?? 'unstarted';
    },
    [progressMap]
  );

  const summaryStats = useMemo(() => {
    const totalVariations = ALL_VARIATIONS.length;
    let masteredCount = 0;
    let practicingCount = 0;
    let learningCount = 0;
    let dueForReviewCount = 0;
    const nowIso = new Date().toISOString();

    for (const variation of ALL_VARIATIONS) {
      const rec = progressMap[variation.id];
      if (!rec) continue;
      if (rec.status === 'mastered') masteredCount += 1;
      else if (rec.status === 'practicing') practicingCount += 1;
      else learningCount += 1;

      if (rec.nextReviewAt && rec.nextReviewAt <= nowIso) {
        dueForReviewCount += 1;
      }
    }

    const drillAndPractice = sessions.filter((s) => s.mode !== 'learn');
    const avgAccuracy =
      drillAndPractice.length > 0
        ? Math.round(
            drillAndPractice.reduce((sum, s) => sum + s.accuracy, 0) / drillAndPractice.length
          )
        : 0;

    return {
      totalVariations,
      masteredCount,
      practicingCount,
      learningCount,
      dueForReviewCount,
      avgAccuracy,
      totalSessions: sessions.length,
    };
  }, [progressMap, sessions]);

  const recommendedNextVariationId = useMemo(() => {
    const nowIso = new Date().toISOString();
    // 1. Prioritize variations that are practicing/learning and due for review or lowest accuracy
    const inProgress = ALL_VARIATIONS.filter((v) => {
      const p = progressMap[v.id];
      return p && p.status !== 'mastered';
    }).sort((a, b) => (progressMap[a.id]?.bestAccuracy ?? 0) - (progressMap[b.id]?.bestAccuracy ?? 0));

    if (inProgress.length > 0) return inProgress[0].id;

    // 2. Next unstarted variation
    const unstarted = ALL_VARIATIONS.find((v) => !progressMap[v.id]);
    if (unstarted) return unstarted.id;

    // 3. Mastered variation due for spaced-repetition review
    const due = ALL_VARIATIONS.find((v) => {
      const p = progressMap[v.id];
      return p?.nextReviewAt && p.nextReviewAt <= nowIso;
    });
    return due?.id ?? ALL_VARIATIONS[0].id;
  }, [progressMap]);

  return {
    user,
    authReady,
    progressMap,
    sessions,
    settings,
    authNotice,
    syncError,
    isSaving,
    summaryStats,
    recommendedNextVariationId,
    getVariationStatus,
    handleSignIn,
    handleSignOut,
    persistCompletion,
    signInAndSaveCompletion,
    updateSettings,
    clearAuthNotice: () => setAuthNotice(null),
  };
}
