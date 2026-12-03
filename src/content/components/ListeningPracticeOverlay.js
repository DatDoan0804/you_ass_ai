/**
 * @fileoverview Listening dictation exercise overlay.
 * Keeps the caption answer hidden until the learner submits a transcription.
 */

import { html, useSafeState } from './render-helper.js';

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
  onPlayWindow = async () => true,
  onStopPlayback = () => {},
  onEvaluateAnswer = async () => ({}),
  onContinue = () => {},
  onPickAnother = () => {},
  onRetry = () => {}
}) {
  const [answer, setAnswer] = useSafeState('');
  const [isPlaying, setIsPlaying] = useSafeState(false);
  const [hasListened, setHasListened] = useSafeState(false);
  const [isGrading, setIsGrading] = useSafeState(false);
  const [evaluation, setEvaluation] = useSafeState(null);
  const [error, setError] = useSafeState(initialError);

  const playWindow = async () => {
    if (!exercise || isPlaying) return;
    setError('');
    setIsPlaying(true);
    try {
      const completed = await onPlayWindow(exercise);
      if (completed) setHasListened(true);
    } catch (err) {
      setError(err?.message || 'The audio clip could not be played. Try again.');
    } finally {
      setIsPlaying(false);
    }
  };

  const stopPlayback = () => {
    onStopPlayback();
    setIsPlaying(false);
  };

  const submit = async () => {
    if (!hasListened || !answer.trim() || isGrading) return;
    setError('');
    setIsGrading(true);
    try {
      const result = await onEvaluateAnswer(exercise, answer.trim());
      setEvaluation(result);
    } catch (err) {
      setError(err?.message || 'Could not grade your transcription. Your answer is still here; please try again.');
    } finally {
      setIsGrading(false);
    }
  };

  return html`
    <div class="yt-learn-overlay-backdrop yt-learn-listening-backdrop" onClick=${(e) => e.stopPropagation()}>
      <section class="yt-learn-card yt-learn-listening-card" role="dialog" aria-modal="false" aria-labelledby="yt-learn-listening-title">
        <header class="yt-learn-card-header">
          <div>
            <div class="yt-learn-badge-row">
              <span class="yt-learn-badge">🎧 Listening Practice</span>
              ${exercise ? html`<span class="yt-learn-badge difficulty">${Math.round(exercise.duration)} sec</span>` : ''}
            </div>
            <h2 id="yt-learn-listening-title" class="yt-learn-concept-title" style="margin-top:8px;">Listen and write what you hear</h2>
          </div>
          <button class="yt-learn-btn-icon" type="button" title="Close listening practice" onClick=${onContinue}>✕</button>
        </header>

        <div class="yt-learn-card-body">
          ${isSelecting
            ? html`
                <div class="yt-learn-loading-banner">
                  <div class="yt-learn-spinner"></div>
                  <span>AI is choosing a short passage from this video's captions…</span>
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
                </div>
                <p class="yt-learn-listening-instruction">
                  Listen to the video audio, then type the words you hear. The captions stay hidden until you submit.
                </p>
                ${exercise.reason ? html`<p class="yt-learn-listening-reason">AI picked this passage: ${exercise.reason}</p>` : ''}

                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" disabled=${isPlaying || isGrading} onClick=${playWindow}>
                    ${isPlaying ? `▶ Playing ${Math.round(exercise.duration)}-second clip…` : hasListened ? '↻ Listen again' : `▶ Play ${Math.round(exercise.duration)}-second clip`}
                  </button>
                  ${isPlaying
                    ? html`<button class="yt-learn-btn yt-learn-btn-ghost" type="button" onClick=${stopPlayback}>Stop</button>`
                    : ''}
                </div>

                <label class="yt-learn-listening-label" for="yt-learn-listening-answer">Your transcription</label>
                <textarea
                  class="yt-learn-textarea yt-learn-listening-answer"
                  id="yt-learn-listening-answer"
                  rows="5"
                  placeholder=${hasListened ? 'Write what the speaker said…' : 'Play the clip once to unlock your answer'}
                  disabled=${!hasListened || isGrading}
                  value=${answer}
                  onInput=${(e) => {
                    setAnswer(e.target.value);
                    setError('');
                  }}
                ></textarea>

                ${error ? html`<div class="yt-learn-error-banner">${error}</div>` : ''}

                <div class="yt-learn-listening-actions">
                  <button class="yt-learn-btn yt-learn-btn-primary" type="button" disabled=${!hasListened || !answer.trim() || isGrading} onClick=${submit}>
                    ${isGrading ? 'AI is grading your transcription…' : 'Check my answer'}
                  </button>
                </div>
                ${isGrading
                  ? html`<div class="yt-learn-loading-banner"><div class="yt-learn-spinner"></div><span>Comparing your words with the caption transcript…</span></div>`
                  : ''}
              `
            : ''}

          ${evaluation
            ? html`
                <div class="yt-learn-listening-score">
                  <span class="yt-learn-listening-score-number">${evaluation.score}%</span>
                  <span>transcription accuracy</span>
                </div>
                <p class="yt-learn-listening-feedback">${evaluation.feedback}</p>
                ${evaluation.heardCorrectly?.length
                  ? html`<div class="yt-learn-listening-review"><h3>Words you heard correctly</h3><p>${evaluation.heardCorrectly.join(' · ')}</p></div>`
                  : ''}
                ${evaluation.missedOrMisheard?.length
                  ? html`<div class="yt-learn-listening-review is-missed"><h3>Review these words</h3><p>${evaluation.missedOrMisheard.join(' · ')}</p></div>`
                  : ''}
                <div class="yt-learn-listening-transcript">
                  <h3>Caption transcript</h3>
                  <p>${evaluation.correctedTranscript}</p>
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
