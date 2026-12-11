import { useEffect, useState } from 'react';
import { emit, SERVER_URL } from './socket.js';
import { CHOICES } from './shared.jsx';
import { blankQuestion, parseQuiz, quizProblem, TEXT_FORMAT_HELP } from './questions.js';
import { downloadQuiz, isEmptyQuiz, loadLibrary, newQuiz, saveLibrary } from './library.js';

/** Host setup: pick a quiz from the library (or prepared quizzes), edit it, and launch a game. */
export default function HostSetup({ notice, onCreated }) {
  const [library, setLibrary] = useState(loadLibrary);
  const [prepared, setPrepared] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [info, setInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState(null);

  useEffect(() => saveLibrary(library), [library]);

  useEffect(() => {
    fetch(`${SERVER_URL}/api/info`).then((r) => r.json()).then(setInfo).catch(() => {});
    fetch('/quizzes.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setPrepared(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  const upsert = (quiz) =>
    setLibrary((lib) => {
      const updated = { ...quiz, updatedAt: Date.now() };
      return lib.some((q) => q.id === quiz.id) ? lib.map((q) => (q.id === quiz.id ? updated : q)) : [updated, ...lib];
    });

  const addToLibrary = (name, questions, edit = false) => {
    const quiz = newQuiz(name, structuredClone(questions));
    upsert(quiz);
    if (edit) setEditingId(quiz.id);
    return quiz;
  };

  const remove = (quiz) => {
    if (confirm(`Delete "${quiz.name}"? This cannot be undone.`)) {
      setLibrary((lib) => lib.filter((q) => q.id !== quiz.id));
    }
  };

  const closeEditor = () => {
    const quiz = library.find((q) => q.id === editingId);
    if (quiz && isEmptyQuiz(quiz)) setLibrary((lib) => lib.filter((q) => q.id !== quiz.id));
    setEditingId(null);
    setError('');
  };

  const play = async (quiz) => {
    setError('');
    const problem = quizProblem(quiz.questions);
    if (problem) return setError(`"${quiz.name}" can't be played yet: ${problem}`);
    setLaunching(quiz.id ?? quiz.name);
    const res = await emit('host:create', { questions: quiz.questions, password });
    setLaunching(null);
    if (res?.error) return setError(res.error);
    onCreated({ pin: res.pin, hostToken: res.hostToken }, res.view);
  };

  const passwordInput = info?.requiresPassword && (
    <input
      className="password-input"
      type="password"
      placeholder="Host password"
      value={password}
      onChange={(e) => setPassword(e.target.value)}
    />
  );

  const editing = library.find((q) => q.id === editingId);
  if (editing) {
    return (
      <QuizEditor
        quiz={editing}
        onChange={upsert}
        onBack={closeEditor}
        onPlay={() => play(editing)}
        launching={launching === editing.id}
        error={error}
        passwordInput={passwordInput}
        maxPlayers={info?.maxPlayers}
      />
    );
  }

  return (
    <div className="setup">
      <header className="editor-header">
        <h1 className="logo">Trivia Live! <span className="logo-sub">Host</span></h1>
        {passwordInput}
      </header>

      {notice && <p className="notice">{notice}</p>}
      {error && <p className="notice notice-error">{error}</p>}

      <section>
        <div className="section-head">
          <h2>My quizzes</h2>
          <div className="editor-actions">
            <button className="btn btn-light" onClick={() => setImportOpen(true)}>Import file / paste</button>
            <button className="btn btn-green" onClick={() => addToLibrary('Untitled quiz', [blankQuestion()], true)}>
              + New quiz
            </button>
          </div>
        </div>
        {library.length === 0 ? (
          <div className="empty-library">
            No saved quizzes yet. Create one, import a file, or copy one of the prepared quizzes below.
          </div>
        ) : (
          <div className="quiz-grid">
            {library.map((quiz) => (
              <QuizCard
                key={quiz.id}
                quiz={quiz}
                launching={launching === quiz.id}
                onPlay={() => play(quiz)}
                actions={[
                  ['Edit', () => setEditingId(quiz.id)],
                  ['Duplicate', () => addToLibrary(`${quiz.name} (copy)`, quiz.questions)],
                  ['Export', () => downloadQuiz(quiz)],
                  ['Delete', () => remove(quiz), 'danger'],
                ]}
              />
            ))}
          </div>
        )}
      </section>

      {prepared.length > 0 && (
        <section>
          <div className="section-head">
            <h2>Prepared quizzes</h2>
          </div>
          <div className="quiz-grid">
            {prepared.map((quiz, i) => (
              <QuizCard
                key={quiz.id ?? i}
                quiz={quiz}
                launching={launching === (quiz.id ?? quiz.name)}
                onPlay={() => play(quiz)}
                actions={[['Copy & edit', () => addToLibrary(quiz.name, quiz.questions, true)]]}
              />
            ))}
          </div>
        </section>
      )}

      {importOpen && (
        <ImportModal
          withName
          actions={[{ label: 'Save to my quizzes', mode: 'new', primary: true }]}
          onClose={() => setImportOpen(false)}
          onImport={({ name, questions }) => {
            addToLibrary(name || 'Imported quiz', questions);
            setImportOpen(false);
          }}
        />
      )}
    </div>
  );
}

function QuizCard({ quiz, onPlay, launching, actions }) {
  const problem = quizProblem(quiz.questions);
  const seconds = quiz.questions.reduce((sum, q) => sum + (Number(q.timeLimit) || 20), 0);
  return (
    <div className="card quiz-card">
      <div className="quiz-card-name">{quiz.name}</div>
      <div className="quiz-card-meta">
        {quiz.questions.length} question{quiz.questions.length === 1 ? '' : 's'} · ~{Math.max(1, Math.round(seconds / 60))} min
        {quiz.updatedAt && <> · edited {new Date(quiz.updatedAt).toLocaleDateString()}</>}
      </div>
      {problem && <div className="quiz-card-warn">Incomplete: {problem}</div>}
      <div className="quiz-card-actions">
        <button className="btn btn-green" onClick={onPlay} disabled={launching || Boolean(problem)}>
          {launching ? 'Starting…' : '▶ Play'}
        </button>
        {actions.map(([label, fn, variant]) => (
          <button key={label} className={`text-btn ${variant ?? ''}`} onClick={fn}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function QuizEditor({ quiz, onChange, onBack, onPlay, launching, error, passwordInput, maxPlayers }) {
  const [importOpen, setImportOpen] = useState(false);
  const { questions } = quiz;
  const setQuestions = (fn) => onChange({ ...quiz, questions: fn(questions) });

  const update = (i, patch) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const updateOption = (i, oi, value) =>
    setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, options: q.options.map((o, k) => (k === oi ? value : o)) } : q)));
  const move = (i, dir) =>
    setQuestions((qs) => {
      const j = i + dir;
      if (j < 0 || j >= qs.length) return qs;
      const next = [...qs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (i) => setQuestions((qs) => (qs.length === 1 ? [blankQuestion()] : qs.filter((_, j) => j !== i)));

  return (
    <div className="editor">
      <header className="editor-header">
        <button className="btn btn-light" onClick={onBack}>← My quizzes</button>
        <div className="editor-actions">
          <button className="btn btn-light" onClick={() => setImportOpen(true)}>Import / paste</button>
          <button className="btn btn-light" onClick={() => downloadQuiz(quiz)}>Export JSON</button>
        </div>
      </header>

      <input
        className="quiz-name-input"
        value={quiz.name}
        placeholder="Quiz name"
        maxLength={80}
        onChange={(e) => onChange({ ...quiz, name: e.target.value })}
      />
      <p className="muted small">Changes are saved automatically.</p>

      {questions.map((q, i) => (
        <div className="card q-card" key={i}>
          <div className="q-card-head">
            <strong>Question {i + 1}</strong>
            <div className="q-card-tools">
              <label>
                Time{' '}
                <select value={q.timeLimit} onChange={(e) => update(i, { timeLimit: Number(e.target.value) })}>
                  {[5, 10, 15, 20, 30, 45, 60, 90, 120].map((s) => (
                    <option key={s} value={s}>{s}s</option>
                  ))}
                </select>
              </label>
              <button className="icon-btn" onClick={() => move(i, -1)} title="Move up">↑</button>
              <button className="icon-btn" onClick={() => move(i, 1)} title="Move down">↓</button>
              <button className="icon-btn danger" onClick={() => remove(i)} title="Delete">✕</button>
            </div>
          </div>
          <input
            className="q-input"
            placeholder="Type your question"
            value={q.question}
            maxLength={300}
            onChange={(e) => update(i, { question: e.target.value })}
          />
          <div className="option-grid">
            {CHOICES.map((c, oi) => (
              <div key={oi} className={`option-edit bg-${c.color} ${q.answer === oi ? 'is-correct' : ''}`}>
                <span className="opt-shape">{c.shape}</span>
                <input
                  placeholder={`Answer ${c.letter}`}
                  value={q.options[oi]}
                  maxLength={120}
                  onChange={(e) => updateOption(i, oi, e.target.value)}
                />
                <button className="correct-toggle" onClick={() => update(i, { answer: oi })} title="Mark as correct">
                  {q.answer === oi ? '✔' : ''}
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}

      <button className="btn btn-light add-q" onClick={() => setQuestions((qs) => [...qs, blankQuestion()])}>
        + Add question
      </button>

      <div className="card create-bar">
        <span>
          {questions.length} question{questions.length === 1 ? '' : 's'} · up to {maxPlayers ?? 30} players
        </span>
        {passwordInput}
        {error && <span className="error">{error}</span>}
        <button className="btn btn-green" onClick={onPlay} disabled={launching}>
          {launching ? 'Creating…' : '▶ Play this quiz'}
        </button>
      </div>

      {importOpen && (
        <ImportModal
          actions={[
            { label: 'Append', mode: 'append' },
            { label: 'Replace all', mode: 'replace', primary: true },
          ]}
          onClose={() => setImportOpen(false)}
          onImport={({ questions: imported }, mode) => {
            setQuestions((prev) => {
              const keep = prev.filter((q) => q.question.trim());
              return mode === 'append' ? [...keep, ...imported] : imported;
            });
            setImportOpen(false);
          }}
        />
      )}
    </div>
  );
}

function ImportModal({ actions, withName, onClose, onImport }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const doImport = (mode) => {
    try {
      const quiz = parseQuiz(text);
      onImport({ name: name.trim() || quiz.name, questions: quiz.questions }, mode);
    } catch (e) {
      setError(e.message);
    }
  };

  const loadFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setText(content);
    if (withName && !name) {
      let parsedName = '';
      try {
        parsedName = parseQuiz(content).name;
      } catch {}
      setName(parsedName || file.name.replace(/\.[^.]+$/, ''));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <h2>Import questions</h2>
        <p>
          Choose a <code>.json</code> / <code>.txt</code> file or paste below. In plain text, put one question per block
          and mark the correct option with <code>*</code> or an <code>Answer: B</code> line.
        </p>
        <input type="file" accept=".json,.txt" onChange={loadFile} />
        {withName && <input className="modal-name" placeholder="Quiz name" value={name} onChange={(e) => setName(e.target.value)} />}
        <textarea rows={12} placeholder={TEXT_FORMAT_HELP} value={text} onChange={(e) => setText(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <div className="modal-actions">
          <button className="btn btn-light" onClick={onClose}>Cancel</button>
          {actions.map((a) => (
            <button key={a.mode} className={`btn ${a.primary ? 'btn-green' : 'btn-light'}`} onClick={() => doImport(a.mode)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
