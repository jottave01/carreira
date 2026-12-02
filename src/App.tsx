/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MotionSettingsProvider } from './motion/MotionContext';
import { MotionStorybook } from './motion/MotionStorybook';
import { createPageSlideVariants } from './motion/tokens';
import { CareerProvider, useCareer } from './store/CareerContext';
import { AppShell } from './components/ui/AppShell';
import { ToastCenter, NotificationsDrawer } from './components/ui/ToastCenter';
import { TutorialModal } from './components/ui/TutorialModal';
import { OfflineIndicator } from './components/ui/PWAInstallButton';
import { EntryScreen } from './components/screens/EntryScreen';
import { LoginScreen } from './components/screens/LoginScreen';
import { CareerWizard } from './components/screens/CareerWizard';
import { LobbyScreen } from './components/screens/LobbyScreen';
import { DashboardScreen } from './components/screens/DashboardScreen';
import { MyClubScreen } from './components/screens/MyClubScreen';
import { MarketScreen } from './components/screens/MarketScreen';
import { SeasonCalendarScreen } from './components/screens/SeasonCalendarScreen';
import { ChampionshipScreen } from './components/screens/ChampionshipScreen';
import { LiveMatchScreen } from './components/screens/LiveMatchScreen';
import { AdminPanelModal } from './components/screens/AdminPanelModal';
import { SettingsModal } from './components/screens/SettingsModal';
import {
  AuthSession,
  getStoredAuthSession,
  restoreAuthSession,
  signOutAuthSession,
} from './services/authService';
import { isOnlineMode } from './services/supabaseClient';

function isMotionLabPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/dev/motion';
}

function hasAutostartQuery(): boolean {
  if (typeof window === 'undefined' || isOnlineMode()) return false;
  return Boolean(new URLSearchParams(window.location.search).get('autostart'));
}

function getInitialRoomCodeFromQuery(): string {
  if (typeof window === 'undefined') return '';
  return (new URLSearchParams(window.location.search).get('sala') ?? '').trim();
}

const CareerRouter: React.FC<{
  onOpenMotionLab: () => void;
  authSession: AuthSession | null;
  onAuthenticated: (session: AuthSession) => void;
  onSignOut: () => void;
  initialRoomCode: string;
  onConsumeInitialRoomCode: () => void;
}> = ({
  onOpenMotionLab,
  authSession,
  onAuthenticated,
  onSignOut,
  initialRoomCode,
  onConsumeInitialRoomCode,
}) => {
  const { state, activeTab, tabDirection, quickStartDemo } = useCareer();

  // Support ?autostart=1 (or ?autostart=palmeiras) ONLY once on initial mount in non-online dev mode
  const autostartHandledRef = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || autostartHandledRef.current) return;
    autostartHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart');
    if (autostart && !isOnlineMode()) {
      if (state.phase === 'entry') {
        const clubId = autostart === '1' || autostart === 'true' ? 'flamengo' : autostart;
        quickStartDemo(clubId);
      }
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [state.phase, quickStartDemo]);

  const renderMainContent = () => {
    if (state.phase === 'entry') {
      if (!authSession && !hasAutostartQuery()) {
        return <LoginScreen onAuthenticated={onAuthenticated} />;
      }
      return (
        <EntryScreen
          onOpenMotionLab={onOpenMotionLab}
          authEmail={authSession?.email}
          authNickname={authSession?.nickname}
          onSignOut={authSession ? onSignOut : undefined}
          initialRoomCode={initialRoomCode}
          onConsumeInitialRoomCode={onConsumeInitialRoomCode}
        />
      );
    }
    if (state.phase === 'wizard') {
      return <CareerWizard />;
    }
    if (state.phase === 'lobby') {
      return <LobbyScreen />;
    }

    const slideVariants = createPageSlideVariants(tabDirection);

    return (
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            variants={slideVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {activeTab === 'home' && <DashboardScreen />}
            {activeTab === 'club' && <MyClubScreen />}
            {activeTab === 'market' && <MarketScreen />}
            {activeTab === 'calendar' && <SeasonCalendarScreen />}
            {activeTab === 'championship' && <ChampionshipScreen />}
            {activeTab === 'match' && <LiveMatchScreen />}
          </motion.div>
        </AnimatePresence>
      </AppShell>
    );
  };

  return (
    <>
      {renderMainContent()}
      <AdminPanelModal />
      <SettingsModal onOpenMotionLab={onOpenMotionLab} />
      <NotificationsDrawer />
      <TutorialModal />
      <ToastCenter />
      <OfflineIndicator />
    </>
  );
};

export default function App() {
  const [showMotionLab, setShowMotionLab] = useState<boolean>(() => isMotionLabPath());
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => getStoredAuthSession());
  const [pendingRoomCode, setPendingRoomCode] = useState<string>(() => getInitialRoomCodeFromQuery());

  useEffect(() => {
    let active = true;
    restoreAuthSession().then((restored) => {
      if (active) setAuthSession(restored);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setShowMotionLab(isMotionLabPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutAuthSession();
    setAuthSession(null);
  }, []);

  const handleConsumeInitialRoomCode = useCallback(() => {
    setPendingRoomCode('');
    if (typeof window !== 'undefined' && window.location.search.includes('sala=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const openMotionLab = useCallback(() => {
    setShowMotionLab(true);
    if (typeof window !== 'undefined' && window.location.pathname !== '/dev/motion') {
      window.history.pushState({}, '', '/dev/motion');
    }
  }, []);

  const closeMotionLab = useCallback(() => {
    setShowMotionLab(false);
    if (typeof window !== 'undefined' && window.location.pathname === '/dev/motion') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  return (
    <MotionSettingsProvider>
      {showMotionLab ? (
        <MotionStorybook onBack={closeMotionLab} />
      ) : (
        <CareerProvider key={authSession?.userId ?? 'anon'} authSession={authSession}>
          <CareerRouter
            onOpenMotionLab={openMotionLab}
            authSession={authSession}
            onAuthenticated={setAuthSession}
            onSignOut={handleSignOut}
            initialRoomCode={pendingRoomCode}
            onConsumeInitialRoomCode={handleConsumeInitialRoomCode}
          />
        </CareerProvider>
      )}
    </MotionSettingsProvider>
  );
}
