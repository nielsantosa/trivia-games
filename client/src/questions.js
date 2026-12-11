export const blankQuestion = () => ({ question: '', options: ['', '', '', ''], answer: null, timeLimit: 20 });

export const TEXT_FORMAT_HELP = `What is the capital of France?
A. Berlin
B. Paris *
C. Rome
D. Madrid

How many legs does a spider have?
A) 6
B) 8
C) 10
D) 12
Answer: B
Time: 15`;

/** Returns a description of the first problem that would stop the quiz from being played, or null. */
export function quizProblem(questions) {
  if (!questions?.length) return 'it has no questions.';
  const i = questions.findIndex(
    (q) => !q.question?.trim() || q.options.some((o) => !o?.trim()) || q.answer === null || q.answer === undefined
  );
  return i === -1 ? null : `question ${i + 1} needs text, 4 options and a correct answer.`;
}

/**
 * Parses a JSON quiz ({ name, questions } or a bare array) or plain-text blocks separated by blank lines.
 * In text blocks, mark the correct option with a trailing "*" or add an "Answer: X" line.
 */
export function parseQuiz(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Nothing to import.');
  if (trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    return { name: typeof data.name === 'string' ? data.name : '', questions: parseQuestions(trimmed) };
  }
  return { name: '', questions: parseQuestions(trimmed) };
}

export function parseQuestions(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Nothing to import.');

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : data.questions;
    if (!Array.isArray(list)) throw new Error('JSON must be an array of questions.');
    return list.map((q, i) => {
      const options = q.options ?? q.choices;
      if (!q.question || !Array.isArray(options) || options.length !== 4) {
        throw new Error(`JSON question ${i + 1} needs "question" and 4 "options".`);
      }
      let answer = q.answer ?? q.correct;
      if (typeof answer === 'string') {
        answer = /^[A-D]$/i.test(answer) ? 'ABCD'.indexOf(answer.toUpperCase()) : options.indexOf(answer);
      }
      return {
        question: String(q.question),
        options: options.map(String),
        answer: Number.isInteger(answer) && answer >= 0 && answer < 4 ? answer : null,
        timeLimit: Number(q.timeLimit ?? q.time) || 20,
      };
    });
  }

  const blocks = trimmed.split(/\n\s*\n/);
  return blocks.map((block, i) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const q = blankQuestion();
    const questionLines = [];
    for (const line of lines) {
      const opt = line.match(/^([A-Da-d])[.):\]]\s*(.+)$/);
      const ans = line.match(/^(answer|correct|ans)\s*[:=]\s*([A-Da-d])\b/i);
      const time = line.match(/^(time|timer|seconds)\s*[:=]\s*(\d+)/i);
      if (ans) q.answer = 'ABCD'.indexOf(ans[2].toUpperCase());
      else if (time) q.timeLimit = Number(time[2]);
      else if (opt) {
        const idx = 'ABCD'.indexOf(opt[1].toUpperCase());
        let value = opt[2].trim();
        if (value.endsWith('*')) {
          value = value.slice(0, -1).trim();
          q.answer = idx;
        }
        q.options[idx] = value;
      } else questionLines.push(line.replace(/^(q?\d+[.)]|q[:.])\s*/i, ''));
    }
    q.question = questionLines.join(' ');
    if (!q.question) throw new Error(`Block ${i + 1} has no question text.`);
    return q;
  });
}
