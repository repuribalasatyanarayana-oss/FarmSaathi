import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { saveFarmerCase } from '../services/caseApi.js';
import { getLocalizedApiError } from '../utils/caseHelpers.js';

const SAVE_TIMEOUT_MS = 15_000;

function SaveAdviceSection({ advisory, authStatus, onCaseSaved, saveHandler = saveFarmerCase }) {
  const { t } = useTranslation();
  const checkboxId = useId();
  const [consentChecked, setConsentChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  const isMountedRef = useRef(true);
  const controllerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  if (!advisory) {
    return null;
  }

  const isAuthenticated = authStatus === 'authenticated';
  const canSave = consentChecked && !saving && !saved && isAuthenticated;

  const handleSave = async () => {
    if (!canSave) {
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SAVE_TIMEOUT_MS);

    setSaving(true);
    setSaveError('');

    try {
      const savedCase = await saveHandler({
        crop: advisory.crop,
        location: advisory.location,
        question: advisory.question,
        answer: advisory.answer,
        language: advisory.language,
        consent: true,
        signal: controller.signal,
      });

      if (isMountedRef.current && !controller.signal.aborted) {
        setSaved(true);
        onCaseSaved?.(savedCase);
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err?.name === 'AbortError') {
        if (timedOut) {
          setSaveError(t('agentRequestTimeout'));
        }
      } else {
        setSaveError(getLocalizedApiError(err, t));
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      if (isMountedRef.current) {
        setSaving(false);
      }
    }
  };

  return (
    <div className="save-advice-box" aria-label={t('saveAdviceTitle')}>
      <div className="save-advice-head">
        <h3>{t('saveAdviceTitle')}</h3>
        <p className="save-explanation">{t('consentExplanation')}</p>
      </div>

      <label className="consent-row" htmlFor={checkboxId}>
        <input
          id={checkboxId}
          type="checkbox"
          checked={consentChecked}
          onChange={(e) => {
            setConsentChecked(e.target.checked);
            setSaveError('');
          }}
          disabled={saving || saved || !isAuthenticated}
        />
        <span>{t('consentLabel')}</span>
      </label>

      {!isAuthenticated && (
        <p className="muted" role="status">
          {t('authRequired')}
        </p>
      )}

      <div className="save-actions">
        <button
          type="button"
          className="primary-btn"
          disabled={!canSave}
          onClick={handleSave}
        >
          {saving ? t('savingCase') : t('saveToHistory')}
        </button>
      </div>

      {saved && (
        <p className="success-banner" role="status">
          {t('savedSuccess')}
        </p>
      )}

      {saveError && (
        <p className="error-banner" role="alert">
          {saveError}
        </p>
      )}
    </div>
  );
}

export default SaveAdviceSection;
