/**
 * @fileoverview AI-selected, transcript-grounded listening dictation practice.
 * Gemini selects a short passage from real caption cues and grades the learner's
 * transcription against those same cues.
 */

const MAX_CANDIDATE_WINDOWS = 12;
const TARGET_WINDOW_SECONDS = 30;
const MIN_WINDOW_SECONDS = 15;

const LISTENING_WINDOW_SCHEMA = {
  type: 'OBJECT',
  properties: {
    windowId: { type: 'STRING', description: 'ID of one supplied candidate window.' },
    reason: { type: 'STRING', description: 'One short reason this passage is suitable for listening practice.' }
  },
  required: ['windowId', 'reason']
};

const LISTENING_EVALUATION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    score: { type: 'INTEGER', description: 'Word-level transcription accuracy from 0 to 100.' },
    heardCorrectly: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Words or short phrases transcribed correctly.' },
    missedOrMisheard: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Words or short phrases omitted or misheard.' },
    correctedTranscript: { type: 'STRING', description: 'The full reference transcript with normal punctuation.' },
    feedback: { type: 'STRING', description: 'Short, supportive feedback with one useful listening tip.' }
  },
  required: ['score', 'heardCorrectly', 'missedOrMisheard', 'correctedTranscript', 'feedback']
};

export class ListeningPractice {
  constructor(sendBackgroundRequest) {
    this.sendBackgroundRequest = sendBackgroundRequest;
  }

  static buildCandidateWindows(rawCues = [], videoDuration = 0) {
    const cues = (Array.isArray(rawCues) ? rawCues : [])
      .map((cue) => ({
        start: Number(cue?.start),
        end: Number(cue?.end),
        text: String(cue?.text || '').replace(/\s+/g, ' ').trim()
      }))
      .filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start && cue.text)
      .sort((a, b) => a.start - b.start);

    if (!cues.length) return [];

    const firstStart = Math.max(0, cues[0].start);
    const lastEnd = cues[cues.length - 1].end;
    const transcriptSpan = lastEnd - firstStart;
    if (transcriptSpan < MIN_WINDOW_SECONDS) return [];

    const windowLength = Math.min(TARGET_WINDOW_SECONDS, transcriptSpan);
    const latestStart = Math.max(firstStart, lastEnd - windowLength);
    const duration = Number(videoDuration);
    const videoEnd = Number.isFinite(duration) && duration > 0 ? duration : lastEnd;
    const span = latestStart - firstStart;
    const sampleCount = Math.min(
      MAX_CANDIDATE_WINDOWS,
      Math.max(1, Math.ceil(transcriptSpan / 180) + 1)
    );
    const candidates = [];
    const seenStarts = new Set();

    for (let i = 0; i < sampleCount; i += 1) {
      const target = sampleCount === 1 ? firstStart : firstStart + (span * i) / (sampleCount - 1);
      const viableCues = cues.filter((cue) => cue.start <= latestStart);
      const cue = viableCues.reduce((best, current) =>
        Math.abs(current.start - target) < Math.abs(best.start - target) ? current : best
      , viableCues[0]);
      if (!cue) continue;

      const start = Math.max(0, cue.start);
      const end = Math.min(start + windowLength, videoEnd);
      const length = end - start;
      if (length < MIN_WINDOW_SECONDS || seenStarts.has(start.toFixed(1))) continue;

      const transcript = cues
        .filter((item) => item.start < end && item.end > start)
        .map((item) => item.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (transcript.split(/\s+/).filter(Boolean).length < 6) continue;

      seenStarts.add(start.toFixed(1));
      candidates.push({
        windowId: `window_${String(candidates.length + 1).padStart(2, '0')}`,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        duration: Number(length.toFixed(2)),
        transcript
      });
    }

    return candidates;
  }

  async selectWindow({ videoId, sessionEpoch, videoTitle = '', languageCode = '', cues = [], duration = 0 }) {
    const candidates = ListeningPractice.buildCandidateWindows(cues, duration);
    if (!candidates.length) {
      throw new Error('There is not enough original-language caption text to make a 30-second listening exercise.');
    }

    const promptSpec = {
      systemPrompt: `You create short listening dictation exercises from YouTube captions. Choose exactly one supplied timestamped candidate. Prefer a complete, natural passage with clear, information-rich speech and enough variety to make careful listening useful. Avoid candidates that look mostly like repeated words, fragments, or filler. Never invent a candidate ID or change its timestamps. Return only the requested JSON.`,
      userPrompt: `Video: ${videoTitle || 'YouTube video'}\nCaption language: ${languageCode || 'unknown'}\n\nChoose the best passage for a learner to listen to and transcribe. The learner will hear the original audio and will not see these captions before submitting.\n\nCandidates:\n${JSON.stringify(candidates.map(({ windowId, start, end, transcript }) => ({ windowId, start, end, transcript })))}`,
      schema: LISTENING_WINDOW_SCHEMA
    };

    const response = await this.sendBackgroundRequest('AI_SELECT_LISTENING_WINDOW', {
      videoId,
      sessionEpoch,
      promptSpec
    });
    if (!response?.ok || !response.data) {
      throw new Error(response?.error || 'AI could not choose a listening passage. Please try again.');
    }

    const selected = candidates.find((candidate) => candidate.windowId === response.data.windowId);
    if (!selected || typeof response.data.reason !== 'string' || !response.data.reason.trim()) {
      throw new Error('AI returned an incomplete or invalid listening passage. Please try again.');
    }

    return {
      ...selected,
      reason: response.data.reason.trim().slice(0, 220),
      languageCode
    };
  }

  async evaluateAnswer({ videoId, sessionEpoch, videoTitle = '', exercise, userAnswer }) {
    const answer = String(userAnswer || '').trim();
    if (!exercise?.transcript) throw new Error('The reference transcript is unavailable for this listening exercise.');
    if (!answer) throw new Error('Write what you heard before asking for feedback.');

    const promptSpec = {
      systemPrompt: `You are an accurate, encouraging language listening coach grading a dictation attempt against the actual caption transcript.\n\nGrade transcription accuracy, not whether the learner captured the general meaning. Ignore capitalization and punctuation. Do not penalize harmless punctuation differences. Accept clear spelling variants and common contractions when they represent the same spoken words. Count omitted, substituted, and added words as errors. Treat YouTube caption glitches cautiously: do not punish a learner for a clearly malformed caption fragment, and mention uncertainty when the source caption itself looks unreliable.\n\nReturn an integer score from 0 to 100 based mainly on the proportion of spoken words transcribed correctly. Identify some correctly heard words and the most useful missed or misheard words. Provide the complete reference transcript and brief supportive feedback. Do not claim words were correct if they do not match the reference.`,
      userPrompt: `Video: ${videoTitle || 'YouTube video'}\nCaption language: ${exercise.languageCode || 'unknown'}\nPassage time: ${exercise.start}s to ${exercise.end}s\n\nReference caption transcript (the words in the selected audio passage):\n"""\n${exercise.transcript}\n"""\n\nLearner transcription:\n"""\n${answer}\n"""\n\nGrade the transcription against the reference, and return the structured JSON.`,
      schema: LISTENING_EVALUATION_SCHEMA
    };

    const response = await this.sendBackgroundRequest('AI_EVALUATE_LISTENING_ANSWER', {
      videoId,
      sessionEpoch,
      promptSpec
    });
    if (!response?.ok || !response.data) {
      throw new Error(response?.error || 'AI could not grade this transcription. Please try again.');
    }

    const raw = response.data;
    const score = Number(raw.score);
    if (
      !Number.isInteger(score) || score < 0 || score > 100 ||
      !Array.isArray(raw.heardCorrectly) || !Array.isArray(raw.missedOrMisheard) ||
      typeof raw.correctedTranscript !== 'string' || !raw.correctedTranscript.trim() ||
      typeof raw.feedback !== 'string' || !raw.feedback.trim()
    ) {
      throw new Error('AI returned an incomplete grading result. Please try again.');
    }

    const cleanList = (value) => Array.isArray(value)
      ? value.filter((item) => typeof item === 'string' && item.trim()).slice(0, 12)
      : [];

    return {
      score: Math.max(0, Math.min(100, Math.round(score))),
      heardCorrectly: cleanList(raw.heardCorrectly),
      missedOrMisheard: cleanList(raw.missedOrMisheard),
      correctedTranscript: raw.correctedTranscript.trim(),
      feedback: raw.feedback.trim()
    };
  }
}
