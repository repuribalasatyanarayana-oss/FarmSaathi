import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getAgentRequestTimeoutMs, queryFarmingAgent } from '../services/agentApi.js';
import {
  captureVideoFrameAsFile,
  requestRearCameraStream,
  stopMediaStream,
} from '../utils/cameraUtils.js';
import { detectSupportedCrop, getLocalizedApiError } from '../utils/caseHelpers.js';
import {
  compressImageForAgent,
  formatFileSizeKb,
} from '../utils/imageUtils.js';
import {
  cleanLocationTranscript,
  getMatchingNativeVoices,
  getSpeechLocale,
  getSpeechRecognitionConstructor,
  getSpeechSynthesisApi,
  hasNonLatinScript,
  loadVoicesWithWait,
  mergeSpeechTranscript,
  resolveSpeechLanguage,
  selectNativeVoice,
  splitTextForSpeech,
  stripMarkdownForSpeech,
} from '../utils/speechUtils.js';
import ExecutionTrace from './ExecutionTrace.jsx';
import {
  CameraIcon,
  ImageGalleryIcon,
  MicIcon,
  VolumeIcon,
} from './FieldIcons.jsx';
import SafeMarkdown from './SafeMarkdown.jsx';
import SaveAdviceSection from './SaveAdviceSection.jsx';

function AgentAssistant({ authStatus, onCaseSaved }) {
  const { t, i18n } = useTranslation();
  const [question, setQuestion] = useState('');
  const [location, setLocation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [advisory, setAdvisory] = useState(null);

  const [imageAttachment, setImageAttachment] = useState(null);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [imageError, setImageError] = useState('');
  const [captureNotice, setCaptureNotice] = useState('');

  const [cameraOpening, setCameraOpening] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);

  const [listeningTarget, setListeningTarget] = useState(null); // 'question' | 'location' | null
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceInputError, setVoiceInputError] = useState('');
  const [locationVoiceError, setLocationVoiceError] = useState('');

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceOutputError, setVoiceOutputError] = useState('');
  const [availableVoices, setAvailableVoices] = useState(
    () => getSpeechSynthesisApi()?.synthesis.getVoices?.() || [],
  );
  const [selectedVoiceKey, setSelectedVoiceKey] = useState('');

  const isMountedRef = useRef(true);
  const activeControllerRef = useRef(null);
  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const previewUrlRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const cameraRequestIdRef = useRef(0);
  const recognitionRef = useRef(null);
  const speechSessionRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeControllerRef.current?.abort();
      cameraRequestIdRef.current += 1;

      if (cameraStreamRef.current) {
        stopMediaStream(cameraStreamRef.current);
        cameraStreamRef.current = null;
      }

      if (previewUrlRef.current && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }

      try {
        recognitionRef.current?.abort?.();
      } catch {
        // Ignore recognition cleanup errors
      }
      recognitionRef.current = null;

      speechSessionRef.current += 1;
      getSpeechSynthesisApi()?.synthesis.cancel();
    };
  }, []);

  useEffect(() => {
    const speechApi = getSpeechSynthesisApi();
    if (!speechApi) {
      return undefined;
    }

    const { synthesis } = speechApi;
    const handleVoicesChanged = () => {
      if (isMountedRef.current) {
        setAvailableVoices(synthesis.getVoices?.() || []);
      }
    };

    if (typeof synthesis.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', handleVoicesChanged);
      return () => {
        synthesis.removeEventListener('voiceschanged', handleVoicesChanged);
      };
    }

    synthesis.onvoiceschanged = handleVoicesChanged;
    return () => {
      if (synthesis.onvoiceschanged === handleVoicesChanged) {
        synthesis.onvoiceschanged = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof i18n?.on !== 'function') {
      return undefined;
    }

    const handleLanguageChanged = () => {
      speechSessionRef.current += 1;
      getSpeechSynthesisApi()?.synthesis.cancel();
      if (isMountedRef.current) {
        setIsSpeaking(false);
        setVoiceOutputError('');
        setSelectedVoiceKey('');
      }
    };

    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
      i18n.off?.('languageChanged', handleLanguageChanged);
    };
  }, [i18n]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl && cameraStream) {
      videoEl.srcObject = cameraStream;
      videoEl.play?.().catch(() => {});
    }
    return () => {
      if (videoEl) {
        videoEl.srcObject = null;
      }
    };
  }, [cameraStream]);

  const samplePrompts = t('samplePrompts', { returnObjects: true });

  const stopVoiceInput = () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      try {
        recognition.stop?.();
      } catch {
        // Ignore stop errors
      }
    }
    setListeningTarget(null);
    setInterimTranscript('');
  };

  const stopVoiceOutput = () => {
    speechSessionRef.current += 1;
    getSpeechSynthesisApi()?.synthesis.cancel();
    setIsSpeaking(false);
  };

  const revokePreviewUrl = () => {
    if (previewUrlRef.current && typeof URL?.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  const stopCameraStream = () => {
    cameraRequestIdRef.current += 1;
    if (cameraStreamRef.current) {
      stopMediaStream(cameraStreamRef.current);
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpening(false);
    setCameraStream(null);
  };

  const processSelectedImageFile = async (file, { capturedFromCamera = false } = {}) => {
    setImageProcessing(true);
    setImageError('');
    setCaptureNotice('');
    setError('');

    try {
      const compressed = await compressImageForAgent(file);
      if (!isMountedRef.current) {
        if (compressed.previewUrl && typeof URL?.revokeObjectURL === 'function') {
          URL.revokeObjectURL(compressed.previewUrl);
        }
        return;
      }

      revokePreviewUrl();
      previewUrlRef.current = compressed.previewUrl;
      setImageAttachment(compressed);
      if (capturedFromCamera) {
        setCaptureNotice(t('photoCapturedSuccess'));
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err?.code === 'UNSUPPORTED_IMAGE_TYPE') {
        setImageError(t('imageUnsupportedError'));
      } else if (err?.code === 'IMAGE_TOO_LARGE') {
        setImageError(t('imageTooLargeError'));
      } else {
        setImageError(t('imageReadError'));
      }
    } finally {
      if (isMountedRef.current) {
        setImageProcessing(false);
      }
    }
  };

  const handleImageFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    await processSelectedImageFile(file);
  };

  const handleOpenGallery = () => {
    stopCameraStream();
    fileInputRef.current?.click();
  };

  const handleOpenCamera = async () => {
    setImageError('');
    setCaptureNotice('');

    if (cameraStreamRef.current) {
      stopCameraStream();
      return;
    }

    const requestId = cameraRequestIdRef.current + 1;
    cameraRequestIdRef.current = requestId;
    setCameraOpening(true);

    try {
      const stream = await requestRearCameraStream();
      if (!isMountedRef.current || cameraRequestIdRef.current !== requestId) {
        stopMediaStream(stream);
        return;
      }

      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraOpening(false);
    } catch (err) {
      if (!isMountedRef.current || cameraRequestIdRef.current !== requestId) {
        return;
      }
      setCameraOpening(false);
      if (err?.code === 'CAMERA_PERMISSION_DENIED') {
        setImageError(t('cameraPermissionDeniedError'));
      } else {
        setImageError(t('cameraUnavailableError'));
      }
    }
  };

  const handleCaptureCameraPhoto = async () => {
    if (!videoRef.current || !cameraStreamRef.current) {
      return;
    }

    try {
      const capturedFile = await captureVideoFrameAsFile(videoRef.current);
      stopCameraStream();
      await processSelectedImageFile(capturedFile, { capturedFromCamera: true });
    } catch {
      stopCameraStream();
      if (isMountedRef.current) {
        setImageError(t('imageReadError'));
      }
    }
  };

  const handleRemoveImage = () => {
    revokePreviewUrl();
    setImageAttachment(null);
    setImageError('');
    setCaptureNotice('');
  };

  const startVoiceRecognition = (target) => {
    const isLocation = target === 'location';
    const setTargetError = isLocation ? setLocationVoiceError : setVoiceInputError;

    setTargetError('');

    if (listeningTarget === target) {
      stopVoiceInput();
      return;
    }

    if (listeningTarget && listeningTarget !== target) {
      stopVoiceInput();
    }

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      setTargetError(t('voiceInputUnsupported'));
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = getSpeechLocale(i18n.language);
      recognition.interimResults = true;
      recognition.continuous = !isLocation;
      recognition.maxAlternatives = 1;

      recognition.onresult = (evt) => {
        if (!isMountedRef.current || recognitionRef.current !== recognition) {
          return;
        }
        let finalChunk = '';
        let interimChunk = '';

        for (let i = evt.resultIndex; i < evt.results.length; i += 1) {
          const item = evt.results[i];
          const transcript = item?.[0]?.transcript || '';
          if (item.isFinal) {
            finalChunk = `${finalChunk} ${transcript}`.trim();
          } else {
            interimChunk = `${interimChunk} ${transcript}`.trim();
          }
        }

        if (finalChunk) {
          if (isLocation) {
            const cleaned = cleanLocationTranscript(finalChunk);
            if (cleaned) {
              setLocation(cleaned);
            }
          } else {
            setQuestion((prev) => mergeSpeechTranscript(prev, finalChunk));
          }
          setError('');
        }
        setInterimTranscript(interimChunk);
      };

      recognition.onerror = (evt) => {
        if (!isMountedRef.current || recognitionRef.current !== recognition) {
          return;
        }
        const code = evt?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setTargetError(t('voicePermissionDenied'));
        } else if (code !== 'aborted') {
          setTargetError(isLocation ? t('locationVoiceError') : t('voiceInputError'));
        }
        recognitionRef.current = null;
        setListeningTarget(null);
        setInterimTranscript('');
      };

      recognition.onend = () => {
        if (!isMountedRef.current) {
          return;
        }
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
          setListeningTarget(null);
          setInterimTranscript('');
        }
      };

      recognitionRef.current = recognition;
      setListeningTarget(target);
      setInterimTranscript('');
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListeningTarget(null);
      setTargetError(isLocation ? t('locationVoiceError') : t('voiceInputError'));
    }
  };

  const handleToggleVoiceOutput = async () => {
    setVoiceOutputError('');

    if (isSpeaking) {
      stopVoiceOutput();
      return;
    }

    const speechApi = getSpeechSynthesisApi();
    if (!speechApi) {
      setVoiceOutputError(t('voiceOutputUnsupported'));
      return;
    }

    const plainText = stripMarkdownForSpeech(advisory?.answer || result?.answer);
    const chunks = splitTextForSpeech(plainText, 220);
    if (chunks.length === 0) {
      return;
    }

    const sessionId = speechSessionRef.current + 1;
    speechSessionRef.current = sessionId;
    speechApi.synthesis.cancel();

    const targetLanguage = resolveSpeechLanguage(
      plainText,
      advisory?.language || result?.language || i18n.language,
    );
    const targetLocale = getSpeechLocale(targetLanguage);
    const voices = await loadVoicesWithWait(speechApi.synthesis, { timeoutMs: 800 });

    if (!isMountedRef.current || speechSessionRef.current !== sessionId) {
      return;
    }

    if (Array.isArray(voices) && voices.length > 0) {
      setAvailableVoices(voices);
    }

    const chosenVoice = selectNativeVoice(voices, targetLanguage, selectedVoiceKey);

    setIsSpeaking(true);

    const speakChunk = (index) => {
      if (!isMountedRef.current || speechSessionRef.current !== sessionId) {
        return;
      }
      if (index >= chunks.length) {
        setIsSpeaking(false);
        return;
      }

      const utterance = new speechApi.Utterance(chunks[index]);
      utterance.lang = targetLocale;
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onend = () => {
        speakChunk(index + 1);
      };
      utterance.onerror = () => {
        if (isMountedRef.current && speechSessionRef.current === sessionId) {
          setIsSpeaking(false);
        }
      };

      speechApi.synthesis.speak(utterance);
    };

    speakChunk(0);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    stopVoiceInput();
    stopVoiceOutput();
    stopCameraStream();

    const trimmedQuestion = question.trim();
    const effectiveQuestion =
      trimmedQuestion.length >= 2
        ? trimmedQuestion
        : imageAttachment
          ? t('defaultImageQuestion')
          : '';

    if (effectiveQuestion.length < 2) {
      setError(t('questionRequired'));
      return;
    }

    const trimmedLocation = location.trim();
    const requestTimeoutMs = getAgentRequestTimeoutMs(Boolean(imageAttachment));

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, requestTimeoutMs);

    setLoading(true);
    setError('');

    try {
      const response = await queryFarmingAgent({
        question: effectiveQuestion,
        language: i18n.language,
        location: trimmedLocation,
        image: imageAttachment
          ? {
              mimeType: imageAttachment.mimeType,
              data: imageAttachment.data,
            }
          : undefined,
        signal: controller.signal,
      });

      if (isMountedRef.current && !controller.signal.aborted) {
        setResult(response);
        setAdvisory({
          id: `${Date.now()}`,
          question: effectiveQuestion,
          location: trimmedLocation || null,
          crop: detectSupportedCrop({ trace: response.trace, question: effectiveQuestion }),
          answer: response.answer,
          language: response.language || i18n.language,
        });
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err?.name === 'AbortError') {
        if (timedOut) {
          setError(t('agentRequestTimeout'));
        }
      } else {
        setError(getLocalizedApiError(err, t));
      }
    } finally {
      window.clearTimeout(timeoutId);

      const isActiveRequest = activeControllerRef.current === controller;

      if (isActiveRequest) {
        activeControllerRef.current = null;
      }

      if (isMountedRef.current && isActiveRequest) {
        setLoading(false);
      }
    }
  };

  const handleSampleClick = (sample) => {
    setQuestion(sample.question);
    if (sample.location) {
      setLocation(sample.location);
    }
    setError('');
  };

  const isListeningLocation = listeningTarget === 'location';
  const isListeningQuestion = listeningTarget === 'question';

  const detectedCropLabel = advisory?.crop
    ? t(`crops.${advisory.crop}`, { defaultValue: advisory.crop })
    : null;

  const speechLanguage = resolveSpeechLanguage(
    advisory?.answer || result?.answer,
    advisory?.language || result?.language || i18n.language,
  );
  const matchingNativeVoices = getMatchingNativeVoices(availableVoices, speechLanguage);
  const activeVoiceValue =
    matchingNativeVoices.some((v) => (v.voiceURI || v.name) === selectedVoiceKey)
      ? selectedVoiceKey
      : matchingNativeVoices[0]?.voiceURI || matchingNativeVoices[0]?.name || '';

  const hasUnresolvedLocation = Boolean(
    result?.trace?.toolCalls?.some(
      (step) =>
        step.toolName === 'get_weather_intelligence' &&
        step.observation &&
        step.observation.found === false,
    ),
  );

  return (
    <>
      <section
        id="farming-assistant"
        className="assistant-workspace"
        aria-label={t('agentTitle')}
      >
        <div className="workspace-header">
          <div className="workspace-heading-group">
            <h2>{t('agentTitle')}</h2>
            <p className="workspace-intro">{t('agentDescription')}</p>
          </div>
        </div>

        {Array.isArray(samplePrompts) && samplePrompts.length > 0 && (
          <div className="samples-wrap">
            <span className="samples-label">{t('sampleQuestionsLabel')}:</span>
            <div className="samples-list">
              {samplePrompts.map((sample, index) => (
                <button
                  key={index}
                  type="button"
                  className="sample-btn"
                  onClick={() => handleSampleClick(sample)}
                  disabled={loading}
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <form className="agent-form" onSubmit={handleSubmit}>
          <div className="field">
            <div className="question-label-row">
              <label htmlFor="farming-location-input" className="field-label">
                {t('locationLabel')}
              </label>
              <button
                type="button"
                className={isListeningLocation ? 'voice-btn listening' : 'voice-btn'}
                onClick={() => startVoiceRecognition('location')}
                disabled={loading}
                aria-pressed={isListeningLocation}
              >
                <MicIcon />
                <span className="voice-dot" aria-hidden="true" />
                <span>{isListeningLocation ? t('voiceInputStop') : t('locationVoiceStart')}</span>
              </button>
            </div>

            <input
              id="farming-location-input"
              type="text"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setLocationVoiceError('');
              }}
              placeholder={t('locationPlaceholder')}
              maxLength={120}
              disabled={loading}
            />

            {isListeningLocation && (
              <div className="voice-listening-strip" role="status" aria-live="polite">
                <span className="voice-pulse" aria-hidden="true" />
                <span className="voice-listening-text">
                  {t('locationListening')}
                  {interimTranscript ? ` "${interimTranscript}"` : ''}
                </span>
                <button
                  type="button"
                  className="voice-stop-inline-btn"
                  onClick={stopVoiceInput}
                >
                  {t('voiceInputStop')}
                </button>
              </div>
            )}

            {locationVoiceError && (
              <p className="field-error-note" role="status">
                {locationVoiceError}
              </p>
            )}

            {hasNonLatinScript(location) && (
              <p className="field-helper-note">{t('locationNonLatinHint')}</p>
            )}
          </div>

          <div className="field">
            <div className="question-label-row">
              <label htmlFor="farming-question-input" className="field-label">
                {t('questionLabel')}
              </label>
              <button
                type="button"
                className={isListeningQuestion ? 'voice-btn listening' : 'voice-btn'}
                onClick={() => startVoiceRecognition('question')}
                disabled={loading}
                aria-pressed={isListeningQuestion}
              >
                <MicIcon />
                <span className="voice-dot" aria-hidden="true" />
                <span>{isListeningQuestion ? t('voiceInputStop') : t('voiceInputStart')}</span>
              </button>
            </div>

            <textarea
              id="farming-question-input"
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('questionPlaceholder')}
              maxLength={1500}
              disabled={loading}
            />

            {isListeningQuestion && (
              <div className="voice-listening-strip" role="status" aria-live="polite">
                <span className="voice-pulse" aria-hidden="true" />
                <span className="voice-listening-text">
                  {t('voiceListening')}
                  {interimTranscript ? ` "${interimTranscript}"` : ''}
                </span>
                <button
                  type="button"
                  className="voice-stop-inline-btn"
                  onClick={stopVoiceInput}
                >
                  {t('voiceInputStop')}
                </button>
              </div>
            )}

            {voiceInputError && (
              <p className="field-error-note" role="status">
                {voiceInputError}
              </p>
            )}
          </div>

          <div className="photo-upload-block">
            <div className="photo-upload-head">
              <span className="field-label">{t('cropPhotoLabel')}</span>
              <p className="photo-upload-hint">{t('cropPhotoHint')}</p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only-input"
              onChange={handleImageFileChange}
              disabled={loading || imageProcessing}
            />

            {!imageAttachment && !cameraStream && (
              <div className="photo-picker-actions">
                <button
                  type="button"
                  className="secondary-btn icon-btn"
                  onClick={handleOpenGallery}
                  disabled={loading || imageProcessing || cameraOpening}
                >
                  <ImageGalleryIcon />
                  <span>{t('choosePhoto')}</span>
                </button>
                <button
                  type="button"
                  className="secondary-btn icon-btn"
                  onClick={handleOpenCamera}
                  disabled={loading || imageProcessing || cameraOpening}
                >
                  <CameraIcon />
                  <span>{cameraOpening ? t('cameraOpening') : t('takePhoto')}</span>
                </button>
              </div>
            )}

            {cameraStream && (
              <div className="camera-live-panel">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="camera-live-video"
                  aria-label={t('cameraLivePreviewAlt')}
                />
                <div className="camera-live-actions">
                  <button
                    type="button"
                    className="primary-btn icon-btn"
                    onClick={handleCaptureCameraPhoto}
                    disabled={loading || imageProcessing}
                  >
                    <CameraIcon />
                    <span>{t('capturePhoto')}</span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={stopCameraStream}
                    disabled={loading || imageProcessing}
                  >
                    {t('cancelCamera')}
                  </button>
                </div>
              </div>
            )}

            {imageProcessing && (
              <div className="loading-status-strip" role="status" aria-live="polite">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{t('processingImage')}</span>
              </div>
            )}

            {imageAttachment && !cameraStream && (
              <div className="photo-preview-card">
                <img
                  src={imageAttachment.previewUrl}
                  alt={t('imagePreviewAlt')}
                  className="photo-preview-img"
                />
                <div className="photo-preview-details">
                  <p className="photo-preview-status">
                    {captureNotice || t('imageReadyStatus')}
                  </p>
                  <p className="photo-preview-meta">
                    {imageAttachment.fileName} · {formatFileSizeKb(imageAttachment.compressedSizeBytes)} ({imageAttachment.width}×{imageAttachment.height})
                  </p>
                  <p className="photo-privacy-note">{t('imagePrivacyNote')}</p>
                  <div className="photo-preview-actions">
                    <button
                      type="button"
                      className="secondary-btn icon-btn"
                      onClick={handleOpenGallery}
                      disabled={loading || imageProcessing}
                    >
                      <ImageGalleryIcon />
                      <span>{t('replacePhoto')}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn icon-btn"
                      onClick={handleOpenCamera}
                      disabled={loading || imageProcessing || cameraOpening}
                    >
                      <CameraIcon />
                      <span>{t('takePhoto')}</span>
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={handleRemoveImage}
                      disabled={loading || imageProcessing}
                    >
                      {t('removePhoto')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {imageError && (
              <p className="error-banner" role="alert">
                {imageError}
              </p>
            )}
          </div>

          <div className="form-actions">
            <button
              type="submit"
              className="primary-btn submit-cta"
              disabled={loading || imageProcessing}
            >
              {loading ? t('askingAgent') : t('askAgent')}
            </button>

            {loading && (
              <div className="loading-status-strip" role="status" aria-live="polite">
                <span className="loading-spinner" aria-hidden="true" />
                <span>{t('loadingHelperNote')}</span>
              </div>
            )}
          </div>
        </form>

        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
      </section>

      {result && (
        <div className="results-stack">
          <article className="advisory-sheet" aria-label={t('answerTitle')}>
            <header className="advisory-masthead">
              <div className="advisory-masthead-title">
                <h2>{t('answerTitle')}</h2>
                <div className="advisory-meta">
                  {detectedCropLabel && (
                    <span className="meta-tag meta-tag-crop">{detectedCropLabel}</span>
                  )}
                  {advisory?.location && (
                    <span className="meta-tag">{advisory.location}</span>
                  )}
                  <span className="meta-tag meta-tag-lang">
                    {String(advisory?.language || result.language || i18n.language).toUpperCase()}
                  </span>
                </div>
              </div>

              <div className="advisory-audio-controls">
                {matchingNativeVoices.length > 1 && (
                  <select
                    className="voice-select"
                    aria-label={t('selectVoiceLabel')}
                    value={activeVoiceValue}
                    onChange={(e) => setSelectedVoiceKey(e.target.value)}
                    disabled={isSpeaking}
                  >
                    {matchingNativeVoices.map((voice) => {
                      const voiceKey = voice.voiceURI || voice.name;
                      return (
                        <option key={voiceKey} value={voiceKey}>
                          {voice.name} ({voice.lang})
                        </option>
                      );
                    })}
                  </select>
                )}

                <button
                  type="button"
                  className={isSpeaking ? 'secondary-btn icon-btn speaking-active' : 'secondary-btn icon-btn'}
                  onClick={handleToggleVoiceOutput}
                  aria-pressed={isSpeaking}
                >
                  <VolumeIcon />
                  <span>{isSpeaking ? t('stopSpeaking') : t('listenAdvice')}</span>
                </button>
              </div>
            </header>

            {isSpeaking && (
              <div className="advisory-speaking-bar" role="status" aria-live="polite">
                <span className="voice-pulse" aria-hidden="true" />
                <span>{t('speakingAdvice')}</span>
              </div>
            )}

            {voiceOutputError && (
              <p className="voice-output-note" role="status">
                {voiceOutputError}
              </p>
            )}

            {hasUnresolvedLocation && (
              <p className="location-unresolved-note" role="status">
                {t('locationNotResolvedNotice')}
              </p>
            )}

            <div className="advisory-article-body">
              <SafeMarkdown text={result.answer} />
            </div>

            <p className="safety-note">{t('safetyNotice')}</p>

            <SaveAdviceSection
              key={advisory?.id}
              advisory={advisory}
              authStatus={authStatus}
              onCaseSaved={onCaseSaved}
            />
          </article>

          <ExecutionTrace trace={result.trace} />
        </div>
      )}
    </>
  );
}

export default AgentAssistant;
