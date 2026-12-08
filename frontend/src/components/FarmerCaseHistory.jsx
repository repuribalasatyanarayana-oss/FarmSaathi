import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteFarmerCase, getFarmerCases } from '../services/caseApi.js';
import {
  getLocalizedApiError,
  historyReducer,
  INITIAL_HISTORY_STATE,
} from '../utils/caseHelpers.js';
import SafeMarkdown from './SafeMarkdown.jsx';

const CASE_REQUEST_TIMEOUT_MS = 15_000;

function formatCaseDate(isoDate, language) {
  if (!isoDate) {
    return '';
  }
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(language || 'en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function FarmerCaseHistory({ authStatus, authSessionKey, latestSavedCase }) {
  const { t, i18n } = useTranslation();
  const [state, dispatch] = useReducer(historyReducer, INITIAL_HISTORY_STATE);

  const isMountedRef = useRef(true);
  const fetchControllerRef = useRef(null);
  const deleteControllerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      fetchControllerRef.current?.abort();
      deleteControllerRef.current?.abort();
    };
  }, []);

  // Clear all user-specific case state whenever authentication changes or signs out
  useEffect(() => {
    fetchControllerRef.current?.abort();
    deleteControllerRef.current?.abort();
    dispatch({ type: 'RESET' });
  }, [authSessionKey]);

  useEffect(() => {
    if (latestSavedCase && state.hasLoaded) {
      dispatch({ type: 'PREPEND_SAVED', savedCase: latestSavedCase });
    }
  }, [latestSavedCase, state.hasLoaded]);

  const isAuthenticated = authStatus === 'authenticated';

  const loadCases = useCallback(async () => {
    if (!isAuthenticated) {
      return;
    }

    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CASE_REQUEST_TIMEOUT_MS);

    dispatch({ type: 'LOAD_START' });

    try {
      const cases = await getFarmerCases({ limit: 10, signal: controller.signal });
      if (isMountedRef.current && !controller.signal.aborted) {
        dispatch({ type: 'LOAD_SUCCESS', cases });
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err?.name === 'AbortError') {
        if (timedOut) {
          dispatch({ type: 'LOAD_ERROR', error: t('agentRequestTimeout') });
        }
      } else {
        dispatch({ type: 'LOAD_ERROR', error: getLocalizedApiError(err, t) });
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (fetchControllerRef.current === controller) {
        fetchControllerRef.current = null;
      }
    }
  }, [isAuthenticated, t]);

  const handleToggleOpen = () => {
    if (!state.isOpen) {
      if (isAuthenticated && !state.hasLoaded && !state.loading) {
        loadCases();
      } else {
        dispatch({ type: 'TOGGLE_OPEN' });
      }
    } else {
      dispatch({ type: 'TOGGLE_OPEN' });
    }
  };

  const handleConfirmDelete = async (caseId) => {
    if (!isAuthenticated || state.deletingId) {
      return;
    }

    deleteControllerRef.current?.abort();
    const controller = new AbortController();
    deleteControllerRef.current = controller;

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CASE_REQUEST_TIMEOUT_MS);

    dispatch({ type: 'DELETE_START', caseId });

    try {
      await deleteFarmerCase({ caseId, signal: controller.signal });
      if (isMountedRef.current && !controller.signal.aborted) {
        dispatch({ type: 'DELETE_SUCCESS', caseId });
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err?.name === 'AbortError') {
        if (timedOut) {
          dispatch({ type: 'DELETE_ERROR', error: t('agentRequestTimeout') });
        }
      } else {
        dispatch({ type: 'DELETE_ERROR', error: getLocalizedApiError(err, t) });
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (deleteControllerRef.current === controller) {
        deleteControllerRef.current = null;
      }
    }
  };

  return (
    <section id="saved-cases" className="history-sheet" aria-label={t('mySavedCases')}>
      <div className="history-header">
        <div className="history-heading-group">
          <h2>{t('mySavedCases')}</h2>
          <p className="history-subtitle">{t('historySubtitle')}</p>
        </div>

        <div className="history-header-actions">
          {state.isOpen && isAuthenticated && (
            <button
              type="button"
              className="secondary-btn"
              onClick={loadCases}
              disabled={state.loading}
            >
              {t('refreshCases')}
            </button>
          )}
          <button
            type="button"
            className="secondary-btn"
            onClick={handleToggleOpen}
            aria-expanded={state.isOpen}
          >
            {state.isOpen ? t('hidePreviousCases') : t('viewPreviousCases')}
          </button>
        </div>
      </div>

      {state.isOpen && (
        <div className="history-body">
          {!isAuthenticated && (
            <p className="muted" role="status">
              {t('authRequired')}
            </p>
          )}

          {isAuthenticated && state.loading && (
            <div className="loading-status-strip" role="status" aria-live="polite">
              <span className="loading-spinner" aria-hidden="true" />
              <span>{t('loadingCases')}</span>
            </div>
          )}

          {isAuthenticated && !state.loading && state.error && (
            <div className="history-error-box" role="alert">
              <p className="error-banner">{state.error}</p>
              <button type="button" className="secondary-btn" onClick={loadCases}>
                {t('retry')}
              </button>
            </div>
          )}

          {isAuthenticated && !state.loading && !state.error && state.cases.length === 0 && (
            <p className="empty-history-state">{t('noSavedCases')}</p>
          )}

          {isAuthenticated && !state.loading && state.cases.length > 0 && (
            <div className="history-list">
              {state.cases.map((item) => {
                const isConfirming = state.confirmDeleteId === item.id;
                const isDeleting = state.deletingId === item.id;
                const cropLabel = item.crop ? t(`crops.${item.crop}`, { defaultValue: item.crop }) : null;
                const formattedDate = formatCaseDate(item.created_at, i18n.language);

                return (
                  <article key={item.id} className="history-record">
                    <header className="history-record-head">
                      <div className="history-item-meta">
                        {cropLabel && <span className="meta-tag meta-tag-crop">{cropLabel}</span>}
                        {item.location && <span className="meta-tag">{item.location}</span>}
                        {item.language && (
                          <span className="meta-tag meta-tag-lang">
                            {String(item.language).toUpperCase()}
                          </span>
                        )}
                      </div>
                      {formattedDate && <time className="history-date">{formattedDate}</time>}
                    </header>

                    <div className="history-field">
                      <span className="history-label">{t('caseQuestionLabel')}</span>
                      <p className="history-question">{item.question}</p>
                    </div>

                    <div className="history-field history-answer-doc">
                      <span className="history-label">{t('caseAnswerLabel')}</span>
                      <SafeMarkdown text={item.answer} />
                    </div>

                    <div className="history-item-actions">
                      {!isConfirming ? (
                        <button
                          type="button"
                          className="danger-btn"
                          onClick={() => dispatch({ type: 'ASK_DELETE', caseId: item.id })}
                          disabled={Boolean(state.deletingId)}
                        >
                          {t('deleteCase')}
                        </button>
                      ) : (
                        <div className="delete-confirm-box" role="alertdialog" aria-label={t('confirmDeletionTitle')}>
                          <p className="delete-confirm-text">{t('confirmDeletionMessage')}</p>
                          <div className="delete-confirm-actions">
                            <button
                              type="button"
                              className="danger-btn danger-btn-solid"
                              onClick={() => handleConfirmDelete(item.id)}
                              disabled={isDeleting}
                            >
                              {isDeleting ? t('deletingCase') : t('confirmDeleteAction')}
                            </button>
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => dispatch({ type: 'CANCEL_DELETE' })}
                              disabled={isDeleting}
                            >
                              {t('cancel')}
                            </button>
                          </div>
                          {state.deleteError && (
                            <p className="error-banner" role="alert">
                              {state.deleteError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default FarmerCaseHistory;
