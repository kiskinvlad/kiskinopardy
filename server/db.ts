import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BoardDetail,
  BoardInput,
  BoardSummary,
  Media,
  Question,
  QuestionInput,
  Topic,
  TopicStat,
} from '../shared/types.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'quiz.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  event TEXT NOT NULL DEFAULT '',
  cols INTEGER NOT NULL DEFAULT 5,
  base_points INTEGER NOT NULL DEFAULT 100,
  point_step INTEGER NOT NULL DEFAULT 100,
  negative_points INTEGER NOT NULL DEFAULT 1,
  timer_seconds INTEGER NOT NULL DEFAULT 10,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  col INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL DEFAULT '',
  media TEXT,
  answer_media TEXT,
  UNIQUE(topic_id, col)
);
`);

type Row = Record<string, any>;

const parseMedia = (s: unknown): Media | null => (typeof s === 'string' && s ? JSON.parse(s) : null);
const media = (m: Media | null) => (m ? JSON.stringify(m) : null);

function toSummary(r: Row): BoardSummary {
  return {
    id: r.id,
    name: r.name,
    event: r.event,
    rows: r.rows ?? 0,
    cols: r.cols,
    questionCount: r.question_count ?? 0,
    basePoints: r.base_points,
    pointStep: r.point_step,
    negativePoints: !!r.negative_points,
    timerSeconds: r.timer_seconds,
    updatedAt: r.updated_at,
  };
}

function toQuestion(r: Row): Question {
  return {
    id: r.id,
    topicId: r.topic_id,
    col: r.col,
    text: r.text,
    answer: r.answer,
    media: parseMedia(r.media),
    answerMedia: parseMedia(r.answer_media),
  };
}

export function listBoards(): BoardSummary[] {
  const rows = db
    .prepare(
      `SELECT b.*,
        (SELECT COUNT(*) FROM topics t WHERE t.board_id = b.id) AS rows,
        (SELECT COUNT(*) FROM questions q JOIN topics t ON t.id = q.topic_id
          WHERE t.board_id = b.id AND q.col < b.cols AND q.text <> '') AS question_count
       FROM boards b ORDER BY b.updated_at DESC, b.id DESC`,
    )
    .all() as Row[];
  return rows.map(toSummary);
}

export function getBoard(id: number): BoardDetail | null {
  const b = db.prepare('SELECT * FROM boards WHERE id = ?').get(id) as Row | undefined;
  if (!b) return null;
  const topics = (
    db.prepare('SELECT * FROM topics WHERE board_id = ? ORDER BY position').all(id) as Row[]
  ).map((t): Topic => ({ id: t.id, name: t.name, position: t.position }));
  const questions = (
    db
      .prepare(
        'SELECT q.* FROM questions q JOIN topics t ON t.id = q.topic_id WHERE t.board_id = ?',
      )
      .all(id) as Row[]
  ).map(toQuestion);
  const summary = toSummary({
    ...b,
    rows: topics.length,
    question_count: questions.filter((q) => q.col < b.cols && q.text).length,
  });
  return { ...summary, topics, questions };
}

function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function saveBoard(input: BoardInput, id?: number): BoardDetail {
  const boardId = tx(() => {
    let bid = id;
    const vals = [
      input.name.trim() || 'Untitled',
      input.event.trim(),
      clamp(input.cols, 1, 10),
      input.basePoints,
      input.pointStep,
      input.negativePoints ? 1 : 0,
      clamp(input.timerSeconds, 3, 120),
    ] as const;
    if (bid) {
      db.prepare(
        `UPDATE boards SET name=?, event=?, cols=?, base_points=?, point_step=?, negative_points=?,
         timer_seconds=?, updated_at=datetime('now') WHERE id=?`,
      ).run(...vals, bid);
    } else {
      const r = db
        .prepare(
          `INSERT INTO boards (name, event, cols, base_points, point_step, negative_points, timer_seconds)
           VALUES (?,?,?,?,?,?,?)`,
        )
        .run(...vals);
      bid = Number(r.lastInsertRowid);
    }
    // Sync topics: keep ids that are still present, delete the rest (cascades questions).
    const keep = input.topics.filter((t) => t.id).map((t) => t.id!);
    const existing = (
      db.prepare('SELECT id FROM topics WHERE board_id = ?').all(bid) as Row[]
    ).map((r) => r.id as number);
    for (const tid of existing) {
      if (!keep.includes(tid)) db.prepare('DELETE FROM topics WHERE id = ?').run(tid);
    }
    input.topics.slice(0, 12).forEach((t, i) => {
      const name = t.name.trim() || `Topic ${i + 1}`;
      if (t.id && existing.includes(t.id)) {
        db.prepare('UPDATE topics SET name=?, position=? WHERE id=?').run(name, i, t.id);
      } else {
        db.prepare('INSERT INTO topics (board_id, name, position) VALUES (?,?,?)').run(bid, name, i);
      }
    });
    return bid;
  });
  return getBoard(boardId)!;
}

export function deleteBoard(id: number) {
  db.prepare('DELETE FROM boards WHERE id = ?').run(id);
}

export function duplicateBoard(id: number): BoardDetail | null {
  const src = getBoard(id);
  if (!src) return null;
  const copy = saveBoard({
    ...src,
    name: `${src.name} (copy)`,
    topics: src.topics.map((t) => ({ name: t.name })),
  });
  src.topics.forEach((t, i) => {
    for (const q of src.questions.filter((q) => q.topicId === t.id)) {
      upsertQuestion({ ...q, topicId: copy.topics[i].id });
    }
  });
  return getBoard(copy.id);
}

export function upsertQuestion(q: QuestionInput): Question {
  db.prepare(
    `INSERT INTO questions (topic_id, col, text, answer, media, answer_media) VALUES (?,?,?,?,?,?)
     ON CONFLICT(topic_id, col) DO UPDATE SET text=excluded.text, answer=excluded.answer,
       media=excluded.media, answer_media=excluded.answer_media`,
  ).run(q.topicId, q.col, q.text, q.answer, media(q.media), media(q.answerMedia));
  db.prepare(
    `UPDATE boards SET updated_at = datetime('now') WHERE id = (SELECT board_id FROM topics WHERE id = ?)`,
  ).run(q.topicId);
  const r = db
    .prepare('SELECT * FROM questions WHERE topic_id = ? AND col = ?')
    .get(q.topicId, q.col) as Row;
  return toQuestion(r);
}

export function deleteQuestion(topicId: number, col: number) {
  db.prepare('DELETE FROM questions WHERE topic_id = ? AND col = ?').run(topicId, col);
}

/** Distinct topic names across all boards (case-insensitive), for "play by topic". */
export function listTopicStats(): TopicStat[] {
  const rows = db
    .prepare(
      `SELECT MIN(t.name) AS name, COUNT(q.id) AS cnt FROM topics t
       LEFT JOIN questions q ON q.topic_id = t.id AND q.text <> ''
       GROUP BY LOWER(TRIM(t.name)) HAVING cnt > 0 ORDER BY name`,
    )
    .all() as Row[];
  return rows.map((r) => ({ name: r.name, questionCount: r.cnt }));
}

/** All questions of every topic with this name, with the board's point settings. */
export function questionsForTopic(name: string): (Question & { boardCols: number })[] {
  const rows = db
    .prepare(
      `SELECT q.*, b.cols AS board_cols FROM questions q
       JOIN topics t ON t.id = q.topic_id JOIN boards b ON b.id = t.board_id
       WHERE LOWER(TRIM(t.name)) = LOWER(TRIM(?)) AND q.text <> ''`,
    )
    .all(name) as Row[];
  return rows.map((r) => ({ ...toQuestion(r), boardCols: r.board_cols }));
}

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(Number(n) || min)));
}

// ---------- Seed a template board on first run ----------
if ((db.prepare('SELECT COUNT(*) AS c FROM boards').get() as Row).c === 0) {
  const seed: [string, [string, string][]][] = [
    ['Geography', [
      ['The largest ocean on Earth', 'Pacific Ocean'],
      ['Capital of Ukraine', 'Kyiv'],
      ['The longest river in Europe', 'Volga'],
      ['Country with the most time zones', 'France'],
      ['The driest non-polar desert', 'Atacama'],
    ]],
    ['Science', [
      ['H2O is the formula of…', 'Water'],
      ['The planet closest to the Sun', 'Mercury'],
      ['Speed of light, approx. km/s', '300,000 km/s'],
      ['The hardest natural mineral', 'Diamond'],
      ['Chemical symbol of tungsten', 'W'],
    ]],
    ['History', [
      ['Year the Berlin Wall fell', '1989'],
      ['First person in space', 'Yuri Gagarin'],
      ['Ancient wonder located in Giza', 'The Great Pyramid'],
      ['Year Ukraine declared independence', '1991'],
      ['Empire ruled by Justinian I', 'Byzantine Empire'],
    ]],
    ['Music', [
      ['How many strings on a standard guitar', 'Six'],
      ['Composer of "Shchedryk" (Carol of the Bells)', 'Mykola Leontovych'],
      ['Instrument with 88 keys', 'Piano'],
      ['"Für Elise" composer', 'Ludwig van Beethoven'],
      ['Italian term for "very loud"', 'Fortissimo'],
    ]],
    ['Movies', [
      ['Studio behind "Toy Story"', 'Pixar'],
      ['Wizard school in Harry Potter', 'Hogwarts'],
      ['Director of "Jaws"', 'Steven Spielberg'],
      ['Film that won the first Best Picture Oscar', 'Wings'],
      ['Year "Shadows of Forgotten Ancestors" was released', '1965'],
    ]],
  ];
  const board = saveBoard({
    name: 'Template board',
    event: 'Sample',
    cols: 5,
    basePoints: 100,
    pointStep: 100,
    negativePoints: true,
    timerSeconds: 10,
    topics: seed.map(([name]) => ({ name })),
  });
  seed.forEach(([, qs], i) =>
    qs.forEach(([text, answer], col) =>
      upsertQuestion({ topicId: board.topics[i].id, col, text, answer, media: null, answerMedia: null }),
    ),
  );
}
