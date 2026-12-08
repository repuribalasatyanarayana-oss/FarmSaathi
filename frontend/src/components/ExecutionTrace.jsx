import { useTranslation } from 'react-i18next';

function formatJson(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return JSON.stringify(value, null, 2);
}

function ExecutionTrace({ trace }) {
  const { t } = useTranslation();

  if (!trace) {
    return null;
  }

  return (
    <section id="execution-trace" className="trace-sheet" aria-label={t('traceTitle')}>
      <div className="trace-header">
        <h2>{t('traceTitle')}</h2>
        <div className="trace-meta">
          <span className="badge">
            {t('traceModel')}: {trace.model}
          </span>
          <span className="badge">
            {t('traceIterations')}: {trace.iterationsUsed}/{trace.maxIterations}
          </span>
          <span className="badge">{trace.stoppedReason}</span>
        </div>
      </div>

      {trace.plan && (
        <div className="trace-block">
          <h3>{t('tracePlan')}</h3>
          <p className="trace-goal">
            <strong>{t('traceGoal')}:</strong> {trace.plan.goal}
          </p>
          <ol className="trace-list">
            {trace.plan.steps?.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
          {trace.plan.expectedTools?.length > 0 && (
            <p className="trace-submeta">
              <strong>{t('traceExpectedTools')}:</strong> {trace.plan.expectedTools.join(', ')}
            </p>
          )}
        </div>
      )}

      <div className="trace-block">
        <h3>
          {t('traceToolCalls')} ({trace.toolCalls?.length ?? 0})
        </h3>
        {!trace.toolCalls || trace.toolCalls.length === 0 ? (
          <p className="muted">{t('traceNoTools')}</p>
        ) : (
          <div className="tool-steps">
            {trace.toolCalls.map((step, index) => (
              <div key={index} className={`tool-step ${step.status}`}>
                <div className="tool-step-head">
                  <strong className="tool-step-title">
                    #{step.iteration} · {step.toolName}
                  </strong>
                  <span className={`status-pill ${step.status}`}>
                    {step.status} · {step.durationMs}ms
                  </span>
                </div>

                <div className="trace-json-grid">
                  <div className="trace-json-group">
                    <span className="trace-label">{t('traceToolInput')}</span>
                    <pre className="trace-pre">{formatJson(step.input)}</pre>
                  </div>

                  {step.observation && (
                    <div className="trace-json-group">
                      <span className="trace-label">{t('traceObservation')}</span>
                      <pre className="trace-pre">{formatJson(step.observation)}</pre>
                    </div>
                  )}
                </div>

                {step.error && (
                  <div className="trace-json-group">
                    <span className="trace-label error-text">{t('traceError')}</span>
                    <pre className="trace-pre error-pre">{formatJson(step.error)}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {trace.errors?.length > 0 && (
        <div className="trace-block">
          <h3 className="error-text">{t('traceErrorsSummary')}</h3>
          <ul className="trace-list">
            {trace.errors.map((err, index) => (
              <li key={index}>
                #{err.iteration} {err.toolName}: {err.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="trace-block">
        <h3>{t('traceFinalResponse')}</h3>
        <div className="trace-final-text">{trace.finalResponse}</div>
      </div>
    </section>
  );
}

export default ExecutionTrace;
