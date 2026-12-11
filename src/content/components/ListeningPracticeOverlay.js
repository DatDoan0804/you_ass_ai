/**
 * @fileoverview Cloze listening exercise overlay.
 * Shows the passage transcript with 10 AI-chosen words blanked out; the learner
 * listens to the clip, fills the blanks from audio, and gets instant local
 * grading (no AI call).
 */

import { html, useSafeState, useSafeEffect, useSafeRef } from './render-helper.js';

function formatTime(seconds = 0) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remaining = value % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
    : `${minutes}:${String(remaining).padStart(2, '0')}`;
}

export function ListeningPracticeOverlay({
  exercise = null,
  isSelecting = false,
  error: initialError = '',
  isVideoHidden = false,
  onPlayWindow = async () => true,
  onResumeOrPlayWindow = null,
  onPausePlayback = () => {},
  onStopPlayback = () => {},
  onEvaluateAnswer = async () => ({}),
  onContinue = () => {},
  onPickAnother = () => {},
  onRetry = () => {},
  onForward = () => {},
  onRewind = () => {},
  onToggleHideVideo = () => {},
  onExplainWord = () => {},
  onPlayWordAudio = () => {}
}) {
  const [answers, setAnswers] = useSafeState([]);
  const [isPlaying, setIsPlaying] = useSafeState(false);
  const [hasListened, setHasListened] = useSafeState(false);
  const [isGrading, setIsGrading] = useSafeState(false);
  const [evaluation, setEvaluation] = useSafeState(null);
  const [error, setError] = useSafeState(initialError);
  const handlersRef = useSafeRef({});

  const blankCount = exercise?.cloze?.blanks?.length || 0;

  const playWindow = async ({ resumeFromCurrent = false } = {}) => {
    if (!exercise || isPlaying) return;
    setError('');
    setIsPlaying(true);
    setHasListened(true);
    try {
      const fn = resumeFromCurrent && typeof onResumeOrPlayWindow === 'function'
        ? onResumeOrPlayWindow
        : onPlayWindow;
      const completed = await fn(exercise);
      if (completed) setHasListened(true);
    } catch (err) {
      setError(err?.message || 'The audio clip could not be played. Try again.');
    } finally {
      setIsPlaying(false);
    }
  };

  const pausePlayback = () => {
    if (typeof onPausePlayback === 'function') {
      onPausePlayback();
    } else {
      onStopPlayback();
    }
    setIsPlaying(false);
  };

  const togglePlayPause = () => {
    if (!exercise) return;
    if (isPlaying) {
      pausePlayback();
    } else {
      playWindow({ resumeFromCurrent: true });
    }
  };

  handlersRef.current = {
    onForward,
    onRewind,
    playWindow: () => playWindow({ resumeFromCurrent: false }),
    togglePlayPause
  };

  useSafeEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); handlersRef.current.onRewind(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); handlersRef.current.onForward(); return; }
      const lower = e.key ? e.key.toLowerCase() : '';
      if (lower === 'p') { e.preventDefault(); e.stopPropagation(); handlersRef.current.playWindow(); return; }
      if (lower === 's') { e.preventDefault(); e.stopPropagation(); handlersRef.current.togglePlayPause(); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useSafeEffect(() => {
    if (typeof document === 'undefined') return;
    const video = document.querySelector('video');
    if (!video || typeof video.addEventListener !== 'function') return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onPause);
    setIsPlaying(!video.paused);
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onPause);
    };
  }, []);

  const setBlank = (index, value) => {
    setAnswers((prev) => {
      const next = (prev || []).slice();
      next[index] = value;
      return next;
    });
  };

  const submit = async () => {
    if (isGrading) return;
    setError('');
    setIsGrading(true);
    try {
      const result = await onEvaluateAnswer(exercise, answers.slice(0, blankCount));
      setEvaluation(result);
    } catch (err) {
      setError(err?.message || 'Could not grade your answers. They are still here; please try again.');
    } finally {
      setIsGrading(false);
    }
  };

  const renderPassage = (withResults) => {
    const cloze = exercise?.cloze;
    if (!cloze) return null;
    return html`
      <p class="yt-learn-cloze-passage">
        ${cloze.segments.map((segment) => {
          if (segment.type === 'text') return segment.text;
          const blank = segment.blank;
          if (withResults) {
            const item = evaluation?.blanks?.[blank.index];
            const correct = Boolean(item?.correct);
            const given = item?.given || '';
            return html`
              <span
                class="yt-learn-cloze-word ${correct ? 'is-correct' : 'is-wrong'} yt-learn-cloze-revealed"
                title=${correct ? `Correct: ${given}` : `Correct word: ${item?.word || blank.word}`}
                onClick=${() => {
                  const target = item?.word || blank.word;
                  onExplainWord(target);
                }}
              >
                ${correct ? given : `${given || '—'} → ${item?.word || blank.word}`}
              </span>
`;
          }
          const given = String(answers[blank.index] || '');
          return html`
            <input
              key=${`blank-${blank.index}`}
              class="yt-learn-cloze-input"
              style="width:${Math.max(3, Math.min(13, blank.word.length + 2))}ch;"
              value=${given}
              disabled=${isGrading}
              aria-label="Missing word ${blank.index + 1}"
              onInput=${(e) => setBlank(blank.index, e.target.value)}
            />
`;
        })}
      </p>
    `;
  };

  const filledCount = blankCount
    ? answers.slice(0, blankCount).filter((a) => String(a || '').trim()).length
    : 0;

  return html`
    <div class="yt-learn-overlay-backdrop yt-learn-listening-backdrop" onClick=${(e) => e.stopPropagation()}>
      <section class="yt-learn-card yt-learn-listening-card" role="dialog" aria-modal="false" aria-labelledby="yt-learn-listening-title">
        <header class="yt-learn-card-header">
          <div>
            <div class="yt-learn-badge-row">
              <span class="yt-learn-badge">🎧 Listening Practice</span>
              ${exercise ? html`<span class="yt-learn-badge difficulty">${Math.round(exercise.duration)} sec</span>` : ''}
            </div>
            <h2 id="yt-learn-listening-title" class="yt-learn-concept-title" style="margin-top:8px;">Listen and fill in the missing words</h2>
          </div>
          <button
            class="yt-learn-btn-icon ${isVideoHidden ? 'is-active' : ''}"
            type="button"
            title=${isVideoHidden ? 'Show video (Alt+H)' : 'Hide video (Alt+H)'}
            onClick=${onToggleHideVideo}
          >${isVideoHidden ? '👁️' : '🙈'}</button>
          <button class="yt-learn-btn-icon" type="button" title="Close listening practice (Alt+L)" onClick=${onContinue}>✕</button>
        </header>

        <div class="yt-learn-card-body">
          ${isSelecting && !exercise
            ? html`
                <div class="yt-learn-loading-banner">
                  <div class="yt-learn-spinner"></div>
                  <span>AI is choosing a one-minute passage and 10 words to blank out…</span>
                </div>
              `
            : ''}

          ${!isSelecting && initialError
            ? html`
                <div class="yt-learn-error-banner">${initialError}</div>
                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" onClick=${onRetry}>Try again</button>
                  <button class="yt-learn-btn yt-learn-btn-ghost" type="button" onClick=${onContinue}>Close</button>
                </div>
              `
            : ''}

          ${exercise && !evaluation
            ? html`
                <div class="yt-learn-listening-meta">
                  <span>Clip ${formatTime(exercise.start)}–${formatTime(exercise.end)}</span>
                  ${exercise.languageCode ? html`<span>${exercise.languageCode.toUpperCase()}</span>` : ''}
                  <span class="yt-learn-cloze-counter">${filledCount}/${blankCount} filled</span>
                </div>
                <p class="yt-learn-listening-instruction">
                  Listen to the clip, then type the ${blankCount} missing words. The captions stay hidden until you submit.
                </p>
                ${exercise.reason ? html`<p class="yt-learn-listening-reason">AI picked this passage: ${exercise.reason}</p>` : ''}

                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-ghost" type="button" onClick=${onRewind} title="Rewind 5s (Alt+Left)">⏮</button>
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" disabled=${isPlaying || isGrading} onClick=${() => playWindow({ resumeFromCurrent: false })} title="Play from start (Alt+P)">
                    ${isPlaying ? `▶ Playing ${Math.round(exercise.duration)}-second clip…` : hasListened ? '↻ Listen again' : `▶ Play ${Math.round(exercise.duration)}-second clip`}
                  </button>
                  <button
                    class="yt-learn-btn yt-learn-btn-ghost"
                    type="button"
                    disabled=${isGrading}
                    onClick=${togglePlayPause}
                    title=${isPlaying ? 'Pause (Alt+S)' : 'Play / Resume (Alt+S)'}
                  >${isPlaying ? '⏸' : '⏯'}</button>
                  <button class="yt-learn-btn yt-learn-btn-ghost" type="button" onClick=${onForward} title="Forward 5s (Alt+Right)">⏭</button>
                </div>

                ${renderPassage(false)}

                ${error ? html`<div class="yt-learn-error-banner">${error}</div>` : ''}

                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" disabled=${isGrading || filledCount === 0} onClick=${submit}>
                    ${isGrading ? 'Checking your answers…' : 'Check my answers'}
                  </button>
                </div>
              `
            : ''}

          ${evaluation
            ? html`
                <div class="yt-learn-listening-score">
                  <span class="yt-learn-listening-score-number">${evaluation.score}%</span>
                  <span>${evaluation.correctCount}/${evaluation.total} words correct</span>
                </div>
                <p class="yt-learn-listening-feedback">${evaluation.feedback}</p>
                <div class="yt-learn-listening-transcript">
                  <h3>Review</h3>
                  ${renderPassage(true)}
                </div>
                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" onClick=${onContinue}>Continue watching</button>
                  <button class="yt-learn-btn yt-learn-btn-ghost" type="button" onClick=${onPickAnother}>Practice another clip</button>
                </div>
              `
            : ''}
        </div>
      </section>
    </div>
  `;
}