// Types shared by the server and the client.

export type MediaType = 'image' | 'video';
export type Locale = 'en' | 'uk';

export interface Media {
  type: MediaType;
  url: string;
}

// ---------- Edit mode (REST) ----------

export interface BoardSettings {
  basePoints: number; // first column value, default 100
  pointStep: number; // added per column, default 100
  negativePoints: boolean; // wrong answers subtract the card's points
  timerSeconds: number; // answer / buzzer deadline, default 10
}

export interface BoardSummary extends BoardSettings {
  id: number;
  name: string;
  event: string;
  rows: number;
  cols: number;
  questionCount: number;
  updatedAt: string;
}

export interface Topic {
  id: number;
  name: string;
  position: number;
}

export interface Question {
  id: number;
  topicId: number;
  col: number;
  text: string;
  answer: string;
  media: Media | null;
  answerMedia: Media | null;
}

export interface BoardDetail extends BoardSummary {
  topics: Topic[];
  questions: Question[];
}

export interface BoardInput extends BoardSettings {
  name: string;
  event: string;
  cols: number;
  topics: { id?: number; name: string }[]; // order = row order
}

export interface QuestionInput {
  topicId: number;
  col: number;
  text: string;
  answer: string;
  media: Media | null;
  answerMedia: Media | null;
}

export interface TopicStat {
  name: string;
  questionCount: number;
}

// ---------- Game setup ----------

export type BoardSource =
  | { kind: 'board'; boardId: number }
  | { kind: 'topics'; topics: string[] }
  | { kind: 'random' };

export interface CreateGameInput {
  code?: string; // session number chosen by admin; generated if empty
  source: BoardSource;
  rows: number;
  cols: number;
  settings: BoardSettings;
}

export interface CreateGameResult {
  code: string;
  adminToken: string;
}

// ---------- Live game (Socket.IO) ----------

export type Phase =
  | 'lobby'
  | 'picking' // current player chooses a card
  | 'question' // card open, admin reads it, timer not running yet
  | 'answering' // current player has `timerSeconds` to answer
  | 'buzzing' // everybody else can hit the green button
  | 'buzzAnswer' // the first buzzer answers
  | 'reveal' // correct answer on the big screen
  | 'finished';

export interface PlayerPublic {
  id: string;
  name: string;
  color: string;
  score: number;
  connected: boolean;
}

export interface CardPublic {
  row: number;
  col: number;
  points: number;
  done: boolean;
  empty: boolean; // no question in this cell
}

export interface ActiveCard {
  row: number;
  col: number;
  points: number;
  topic: string;
  text: string;
  media: Media | null;
  answer: string | null; // admins always get it, others only in `reveal`
  answerMedia: Media | null;
}

export interface LastResult {
  playerId: string | null; // null: nobody answered
  correct: boolean;
  delta: number;
}

export interface GameState {
  code: string;
  phase: Phase;
  topics: string[];
  cols: number;
  cards: CardPublic[][]; // [row][col]
  players: PlayerPublic[];
  order: string[]; // player ids in turn order
  firstPlayerId: string | null; // chosen by admin in lobby (null = random)
  currentPlayerId: string | null;
  answeringPlayerId: string | null;
  excludedIds: string[]; // already answered this card wrong
  active: ActiveCard | null;
  deadline: number | null; // server epoch ms
  serverNow: number; // to correct client clock skew
  settings: BoardSettings;
  lastResult: LastResult | null;
  maxPlayers: number;
}

export interface JoinResult {
  ok: boolean;
  error?: string;
  playerId?: string;
  token?: string;
}

export interface Ack {
  ok: boolean;
  error?: string;
}

export interface ClientToServer {
  'screen:join': (p: { code: string }, cb: (r: Ack) => void) => void;
  'admin:join': (p: { code: string; token: string }, cb: (r: Ack) => void) => void;
  'player:join': (
    p: { code: string; token?: string; locale: Locale },
    cb: (r: JoinResult) => void,
  ) => void;
  'player:update': (p: { name?: string; color?: string }, cb: (r: Ack) => void) => void;
  'player:pick': (p: { row: number; col: number }) => void;
  'player:buzz': () => void;
  'admin:setFirst': (p: { playerId: string | null }) => void;
  'admin:start': (cb: (r: Ack) => void) => void;
  'admin:pick': (p: { row: number; col: number }) => void;
  'admin:shown': () => void;
  'admin:judge': (p: { correct: boolean }) => void;
  'admin:next': () => void;
  'admin:adjust': (p: { playerId: string; delta: number }) => void;
  'admin:kick': (p: { playerId: string }) => void;
  'admin:skipTurn': () => void;
  'admin:end': () => void;
}

export interface ServerToClient {
  state: (s: GameState) => void;
  kicked: () => void;
  ended: () => void;
}

export const PLAYER_COLORS = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // yellow
  '#22c55e', // green
  '#14b8a6', // teal
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#a16207', // brown
  '#e5e7eb', // white
] as const;

export const MAX_PLAYERS = 10;

export const DEFAULT_SETTINGS: BoardSettings = {
  basePoints: 100,
  pointStep: 100,
  negativePoints: true,
  timerSeconds: 10,
};
