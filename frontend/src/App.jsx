import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AgentAssistant from './components/AgentAssistant.jsx';
import FarmerCaseHistory from './components/FarmerCaseHistory.jsx';
import { BrandLeafMark, HeroFieldIllustration } from './components/FieldArtwork.jsx';
import { buildApiUrl } from './services/apiBase.js';
import {
  ensureAnonymousSession,
  subscribeToAuthChanges,
} from './services/supabaseClient.js';
import './App.css';

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'te', label: 'తెలుగు' },
];

const SUPPORTED_CROP_KEYS = ['paddy', 'cotton', 'chilli', 'groundnut', 'maize'];
const THEME_STORAGE_KEY = 'farmsaathi_theme';

function getInitialTheme() {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function App() {
  const { t, i18n } = useTranslation();
  const [backendStatus, setBackendStatus] = useState('checking');
  const [authStatus, setAuthStatus] = useState('loading');
  const [authSessionVersion, setAuthSessionVersion] = useState(0);
  const [latestSavedCase, setLatestSavedCase] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState(getInitialTheme);
  const previousUserIdRef = useRef(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const fetchHealthStatus = useCallback(async () => {
    try {
      const response = await fetch(buildApiUrl('/api/health'));
      if (!response.ok) {
        return 'offline';
      }
      const data = await response.json();
      return data?.status === 'ok' ? 'online' : 'offline';
    } catch {
      return 'offline';
    }
  }, []);

  const handleCheckHealth = async () => {
    setBackendStatus('checking');
    const status = await fetchHealthStatus();
    setBackendStatus(status);
  };

  useEffect(() => {
    let active = true;
    fetchHealthStatus().then((status) => {
      if (active) {
        setBackendStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, [fetchHealthStatus]);

  useEffect(() => {
    let active = true;

    const handleSessionUpdate = (nextUserId) => {
      const prevUserId = previousUserIdRef.current;
      if (prevUserId && prevUserId !== nextUserId) {
        setAuthSessionVersion((v) => v + 1);
        setLatestSavedCase(null);
      }
      if (nextUserId) {
        previousUserIdRef.current = nextUserId;
      } else if (prevUserId) {
        previousUserIdRef.current = null;
      }
    };

    const unsubscribe = subscribeToAuthChanges((session, event) => {
      if (!active) {
        return;
      }
      if (session?.access_token) {
        setAuthStatus('authenticated');
        handleSessionUpdate(session.user?.id ?? 'authenticated');
      } else if (event === 'SIGNED_OUT') {
        setAuthStatus('error');
        handleSessionUpdate(null);
      }
    });

    ensureAnonymousSession().then((result) => {
      if (!active) {
        return;
      }
      setAuthStatus(result.status);
      handleSessionUpdate(result.session?.user?.id ?? null);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const statusText =
    backendStatus === 'checking'
      ? t('backendChecking')
      : backendStatus === 'online'
        ? t('backendOnline')
        : t('backendOffline');

  const authStatusText =
    authStatus === 'loading'
      ? t('authChecking')
      : authStatus === 'authenticated'
        ? t('authReady')
        : authStatus === 'unconfigured'
          ? t('authUnconfigured')
          : t('authError');

  const backendDotState =
    backendStatus === 'online' ? 'ready' : backendStatus === 'checking' ? 'pending' : 'warn';
  const authDotState =
    authStatus === 'authenticated' ? 'ready' : authStatus === 'loading' ? 'pending' : 'warn';

  const cropNames = SUPPORTED_CROP_KEYS.map((cropKey) => t(`crops.${cropKey}`));

  return (
    <div className="page-frame">
      <header className="site-header">
        <div className="header-inner">
          <a href="#top" className="brand-lockup">
            <BrandLeafMark />
            <span className="brand-text">
              <span className="brand-name">{t('title')}</span>
              <span className="brand-subtitle">{t('subtitle')}</span>
            </span>
          </a>

          <div className="header-controls">
            <div className="lang-switcher" role="group" aria-label={t('languageLabel')}>
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  className={i18n.language === lang.code ? 'lang-btn active' : 'lang-btn'}
                  aria-pressed={i18n.language === lang.code}
                  onClick={() => i18n.changeLanguage(lang.code)}
                >
                  {lang.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="theme-toggle-btn"
              aria-pressed={theme === 'dark'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? t('themeToggleToLight') : t('themeToggleToDark')}
            </button>

            <button
              type="button"
              className="nav-toggle-btn"
              aria-expanded={mobileNavOpen}
              aria-controls="primary-navigation"
              aria-label="Toggle navigation"
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <span className="nav-toggle-lines" aria-hidden="true" />
            </button>
          </div>

          <nav
            id="primary-navigation"
            className={mobileNavOpen ? 'site-nav open' : 'site-nav'}
            aria-label="Primary"
          >
            <a href="#farming-assistant" onClick={() => setMobileNavOpen(false)}>
              {t('navAssistant')}
            </a>
            <a href="#saved-cases" onClick={() => setMobileNavOpen(false)}>
              {t('navSavedCases')}
            </a>
            <a href="#system-status" onClick={() => setMobileNavOpen(false)}>
              {t('navStatus')}
            </a>
          </nav>
        </div>
      </header>

      <main id="top" className="app-shell">
        <section className="hero-section" aria-label={t('heroTitle')}>
          <div className="hero-copy">
            <p className="hero-kicker">{t('heroRegionTag')}</p>
            <h1 className="hero-title">{t('heroTitle')}</h1>
            <p className="hero-description">{t('heroDescription')}</p>

            <div className="hero-actions">
              <a href="#farming-assistant" className="hero-cta">
                {t('heroPrimaryCta')}
              </a>
              <a href="#saved-cases" className="hero-secondary-link">
                {t('heroSecondaryCta')}
              </a>
            </div>

            <ul className="hero-highlights">
              <li>{t('heroHighlightWeather')}</li>
              <li>{t('heroHighlightCrops')}</li>
              <li>{t('heroHighlightHistory')}</li>
            </ul>
          </div>

          <HeroFieldIllustration
            caption={t('fieldIllustrationCaption')}
            cropsLabel={t('supportedCropsLabel')}
            cropNames={cropNames}
          />
        </section>

        <AgentAssistant
          key={`agent-${authSessionVersion}`}
          authStatus={authStatus}
          onCaseSaved={(saved) => setLatestSavedCase(saved)}
        />

        <FarmerCaseHistory
          key={`history-${authSessionVersion}`}
          authStatus={authStatus}
          authSessionKey={authSessionVersion}
          latestSavedCase={latestSavedCase}
        />

        <section id="system-status" className="status-strip" aria-label={t('statusTitle')}>
          <div className="status-strip-head">
            <div>
              <h2>{t('statusTitle')}</h2>
              <p className="status-subtitle">{t('statusSubtitle')}</p>
            </div>
            <button type="button" className="secondary-btn" onClick={handleCheckHealth}>
              {t('checkHealth')}
            </button>
          </div>

          <div className="status-grid">
            <div className="status-metric">
              <span className="status-dot ready" aria-hidden="true" />
              <span className="status-item">{t('frontendReady')}</span>
            </div>
            <div className="status-metric">
              <span className={`status-dot ${backendDotState}`} aria-hidden="true" />
              <span className="status-item">{statusText}</span>
            </div>
            <div className="status-metric">
              <span className={`status-dot ${authDotState}`} aria-hidden="true" />
              <span className="status-item">{authStatusText}</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <p>{t('footerNote')}</p>
      </footer>
    </div>
  );
}

export default App;
