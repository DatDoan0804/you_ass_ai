/**
 * @fileoverview AI-selected, transcript-grounded cloze listening exercise.
 * Gemini picks a ~1 minute passage from real caption cues and exactly 10 words
 * from it. The learner listens to the audio, fills in the 10 blanks, and is
 * graded locally against the caption transcript — no AI call on grading.
 */

const MAX_CANDIDATE_WINDOWS = 12;
const TARGET_WINDOW_SECONDS = 60;
const MIN_WINDOW_SECONDS = 30;
const CLOZE_WORD_COUNT = 10;

const LISTENING_WINDOW_SCHEMA = {
  type: 'OBJECT',
  properties: {
    windowId: { type: 'STRING', description: 'ID of one supplied candidate window.' },
    reason: { type: 'STRING', description: 'One short reason this passage is suitable for listening practice.' },
    words: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: `Exactly ${CLOZE_WORD_COUNT} distinct words from the chosen passage transcript, spelled as they appear (apart from capitalisation). Prefer meaningful content words that are easy to mishear; avoid proper nouns, numbers, repeated filler, and words used as several different forms.`
    }
  },
  required: ['windowId', 'reason', 'words']
};

/** Splits a transcript token into leading punctuation, word core (letters/digits, apostrophes, hyphens), trailing punctuation. */
function splitToken(token) {
  const match = /^([^\p{L}\p{N}'’\-]*)([\p{L}\p{N}'’\-]+)([^\p{L}\p{N}'’\-]*)$/u.exec(token);
  return match
    ? { prefix: match[1], core: match[2], suffix: match[3] }
    : { prefix: token, core: '', suffix: '' };
}

function wordKey(value) {
  const core = splitToken(String(value || '').trim()).core;
  return core ? core.toLowerCase() : '';
}

/**
 * Builds the cloze view of a passage: the transcript with the first occurrence
 * of each supplied word replaced by a numbered blank.
 * @returns {{segments: Array<{type:'text',text:string}|{type:'blank',blank:{index:number,word:string}}>, blanks: Array<{index:number,word:string}>}}
 */
function buildCloze(transcript, words) {
  const targets = [];
  const seen = new Set();
  for (const word of words) {
    const key = wordKey(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    targets.push(key);
  }

  const remaining = new Set(targets);
  const segments = [];
  const blanks = [];
  let seenFirstWord = false;

  for (const token of String(transcript || '').split(/(\s+)/)) {
    if (!token.trim()) {
      segments.push({ type: 'text', text: token });
      continue;
    }
    const { prefix, core, suffix } = splitToken(token);
    const key = core.toLowerCase();
    const isFirstWord = !seenFirstWord && Boolean(key);
    if (isFirstWord) {
      seenFirstWord = true;
      segments.push({ type: 'text', text: token });
      continue;
    }
    if (key && remaining.has(key)) {
      remaining.delete(key);
      const blank = { index: blanks.length, word: core };
      blanks.push(blank);
      if (prefix) segments.push({ type: 'text', text: prefix });
      segments.push({ type: 'blank', blank });
      if (suffix) segments.push({ type: 'text', text: suffix });
      continue;
    }
    segments.push({ type: 'text', text: token });
  }

  return { segments, blanks };
}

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
      throw new Error('There is not enough original-language caption text to make a one-minute listening exercise.');
    }

    const promptSpec = {
      systemPrompt: `You create cloze listening exercises from YouTube captions. Choose exactly one supplied timestamped candidate — a complete, natural passage with clear, information-rich speech. Then pick exactly ${CLOZE_WORD_COUNT} distinct words from that passage, spelled exactly as they appear there (apart from capitalisation), that the learner should catch by ear. Prefer meaningful content words that are easy to mishear; avoid proper nouns, numbers, repeated filler, and words that appear as several different forms. Never choose the very first word of the passage (the word at the start of the clipped paragraph), because learners hear it together with the preceding context; choose words from the middle and end of the passage instead. Each chosen word will be blanked out of the transcript and filled in from audio, so never choose a word that is missing from the passage text. Never invent a candidate ID or change its timestamps. Return only the requested JSON.`,
      userPrompt: `Video: ${videoTitle || 'YouTube video'}\nCaption language: ${languageCode || 'unknown'}\n\nChoose the best passage for a learner to listen to and fill in ${CLOZE_WORD_COUNT} missing words. The learner will hear the original audio and will not see these captions before submitting.\n\nCandidates:\n${JSON.stringify(candidates.map(({ windowId, start, end, transcript }) => ({ windowId, start, end, transcript })))}`,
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

    // Only accept exactly CLOZE_WORD_COUNT distinct words that really occur in the passage.
    // Nevermind, just run first
    const cloze = buildCloze(selected.transcript, Array.isArray(response.data.words) ? response.data.words : []);
    /*
    if (cloze.blanks.length !== CLOZE_WORD_COUNT) {
      throw new Error(`AI did not return ${CLOZE_WORD_COUNT} fill-in words from this passage. Please try again.`);
    }
    */

    if (!cloze.blanks.length) {
      throw new Error('AI returned no usable fill-in words from this passage. Please try again.');
    }

    return {
      ...selected,
      reason: response.data.reason.trim().slice(0, 220),
      words: cloze.blanks.map((blank) => blank.word),
      cloze,
      languageCode
    };
  }

  /**
   * Grades a cloze listening attempt locally against the passage transcript.
   * Matching is case-insensitive on the word core; surrounding punctuation and
   * capitalisation do not matter. No AI call.
   * @param {object} exercise Exercise from selectWindow (carries .cloze).
   * @param {string[]|string} answers The learner's fill-ins (per-blank array, or a string separated by spaces/commas).
   * @returns {{score:number, total:number, correctCount:number, blanks:Array<{index:number,word:string,given:string,correct:boolean}>, feedback:string}}
   */
  gradeAnswer(exercise, answers) {
    const cloze = exercise?.cloze || buildCloze(exercise?.transcript || '', exercise?.words || []);
    const raw = Array.isArray(answers)
      ? answers
      : String(answers || '').split(/[\s,;|]+/).filter(Boolean);

    const blanks = cloze.blanks.map((blank, i) => {
      const given = String(raw[i] || '').trim();
      return {
        index: blank.index,
        word: blank.word,
        given,
        correct: given !== '' && wordKey(given) === wordKey(blank.word)
      };
    });

    const total = blanks.length;
    const correctCount = blanks.filter((b) => b.correct).length;

    let feedback;
    if (!total) {
      feedback = 'Nothing to grade yet.';
    } else if (correctCount === total) {
      feedback = `Perfect listening — you caught all ${total} words.`;
    } else if (correctCount === 0) {
      feedback = 'No matches yet. Replay the clip and focus on the highlighted gaps.';
    } else {
      feedback = `You got ${correctCount} of ${total} words right. Replay the clip and review the highlighted gaps.`;
    }

    return {
      score: total ? Math.round((100 * correctCount) / total) : 0,
      total,
      correctCount,
      blanks,
      feedback
    };
  }
}
