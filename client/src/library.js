import { blankQuestion } from './questions.js';

const LIBRARY_KEY = 'trivia:library';
const LEGACY_QUESTIONS_KEY = 'trivia:questions';

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export const newQuiz = (name = 'Untitled quiz', questions = [blankQuestion()]) => ({
  id: newId(),
  name,
  questions,
  updatedAt: Date.now(),
});

export function loadLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(LIBRARY_KEY));
    if (Array.isArray(saved)) return saved;
  } catch {}
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_QUESTIONS_KEY));
    if (Array.isArray(legacy) && legacy.some((q) => q.question?.trim())) return [newQuiz('My quiz', legacy)];
  } catch {}
  return [];
}

export function saveLibrary(library) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(library));
}

export function isEmptyQuiz(quiz) {
  return quiz.questions.every((q) => !q.question.trim() && q.options.every((o) => !o.trim()));
}

export function downloadQuiz(quiz) {
  const data = { name: quiz.name, questions: quiz.questions };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${quiz.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'quiz'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}
