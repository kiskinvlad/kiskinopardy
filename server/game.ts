import crypto from 'node:crypto';
import type { Server } from 'socket.io';
import {
  MAX_PLAYERS,
  PLAYER_COLORS,
  type ActiveCard,
  type BoardSettings,
  type ClientToServer,
  type CreateGameInput,
  type GameState,
  type LastResult,
  type Locale,
  type Media,
  type Phase,
  type PlayerPublic,
  type ServerToClient,
} from '../shared/types.ts';
import { clamp, getBoard, listTopicStats, questionsForTopic } from './db.ts';
import { fancyName } from './names.ts';

type IO = Server<ClientToServer, ServerToClient>;

interface Cell {
  text: string;
  answer: string;
  media: Media | null;
  answerMedia: Media | null;
}

interface Player extends PlayerPublic {
  token: string;
  sockets: Set<string>;
}

const id = () => crypto.randomBytes(6).toString('hex');
const shuffle = <T,>(a: T[]) => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};

export class Game {
  readonly adminToken = crypto.randomBytes(16).toString('hex');
  lastActivity = Date.now();

  phase: Phase = 'lobby';
  players = new Map<string, Player>();
  order: string[] = [];
  firstPlayerId: string | null = null;
  turnIndex = 0;
  private currentRemoved = false;
  answeringPlayerId: string | null = null;
  excluded = new Set<string>();
  done: boolean[][];
  activePos: { row: number; col: number } | null = null;
  deadline: number | null = null;
  lastResult: LastResult | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private io: IO,
    readonly code: string,
    readonly topics: string[],
    readonly cols: number,
    readonly cells: (Cell | null)[][],
    readonly settings: BoardSettings,
  ) {
    this.done = cells.map((r) => r.map(() => false));
  }

  // ---------- helpers ----------

  points(col: number) {
    return this.settings.basePoints + col * this.settings.pointStep;
  }

  get currentPlayerId(): string | null {
    if (this.phase === 'lobby' || this.phase === 'finished' || !this.order.length) return null;
    return this.order[this.turnIndex % this.order.length];
  }

  private publicRoom() {
    return `g:${this.code}`;
  }
  adminRoom() {
    return `a:${this.code}`;
  }

  state(forAdmin: boolean): GameState {
    let active: ActiveCard | null = null;
    if (this.activePos) {
      const { row, col } = this.activePos;
      const c = this.cells[row][col]!;
      const showAnswer = forAdmin || this.phase === 'reveal';
      active = {
        row,
        col,
        points: this.points(col),
        topic: this.topics[row],
        text: c.text,
        media: c.media,
        answer: showAnswer ? c.answer : null,
        answerMedia: showAnswer ? c.answerMedia : null,
      };
    }
    return {
      code: this.code,
      phase: this.phase,
      topics: this.topics,
      cols: this.cols,
      cards: this.cells.map((r, row) =>
        r.map((c, col) => ({ row, col, points: this.points(col), done: this.done[row][col], empty: !c })),
      ),
      players: [...this.players.values()].map(({ id, name, color, score, connected }) => ({
        id,
        name,
        color,
        score,
        connected,
      })),
      order: this.order,
      firstPlayerId: this.firstPlayerId,
      currentPlayerId: this.currentPlayerId,
      answeringPlayerId: this.answeringPlayerId,
      excludedIds: [...this.excluded],
      active,
      deadline: this.deadline,
      serverNow: Date.now(),
      settings: this.settings,
      lastResult: this.lastResult,
      maxPlayers: MAX_PLAYERS,
    };
  }

  broadcast() {
    this.lastActivity = Date.now();
    this.io.to(this.publicRoom()).emit('state', this.state(false));
    this.io.to(this.adminRoom()).emit('state', this.state(true));
  }

  private setTimer(seconds: number, onExpire: () => void) {
    this.clearTimer();
    this.deadline = Date.now() + seconds * 1000;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deadline = null;
      onExpire();
      this.broadcast();
    }, seconds * 1000);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  private remainingCards() {
    return this.cells.reduce(
      (n, r, row) => n + r.filter((c, col) => c && !this.done[row][col]).length,
      0,
    );
  }

  // ---------- players ----------

  join(socketId: string, locale: Locale, token?: string): { player?: Player; error?: string } {
    if (token) {
      const existing = [...this.players.values()].find((p) => p.token === token);
      if (existing) {
        existing.sockets.add(socketId);
        existing.connected = true;
        return { player: existing };
      }
    }
    if (this.phase === 'finished') return { error: 'gameFinished' };
    if (this.players.size >= MAX_PLAYERS) return { error: 'gameFull' };
    const used = new Set([...this.players.values()].map((p) => p.color));
    const player: Player = {
      id: id(),
      token: crypto.randomBytes(16).toString('hex'),
      name: fancyName(locale, [...this.players.values()].map((p) => p.name)),
      color: PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0],
      score: 0,
      connected: true,
      sockets: new Set([socketId]),
    };
    this.players.set(player.id, player);
    this.order.push(player.id);
    return { player };
  }

  disconnect(socketId: string) {
    for (const p of this.players.values()) {
      if (p.sockets.delete(socketId) && p.sockets.size === 0) p.connected = false;
    }
  }

  updatePlayer(playerId: string, name?: string, color?: string): string | null {
    const p = this.players.get(playerId);
    if (!p) return 'notFound';
    if (name !== undefined) {
      const n = name.trim().slice(0, 24);
      if (!n) return 'nameEmpty';
      if ([...this.players.values()].some((o) => o.id !== p.id && o.name.toLowerCase() === n.toLowerCase()))
        return 'nameTaken';
      p.name = n;
    }
    if (color !== undefined) {
      if (!(PLAYER_COLORS as readonly string[]).includes(color)) return 'badColor';
      if ([...this.players.values()].some((o) => o.id !== p.id && o.color === color)) return 'colorTaken';
      p.color = color;
    }
    return null;
  }

  kick(playerId: string) {
    const idx = this.order.indexOf(playerId);
    if (idx < 0) return;
    const wasCurrent = this.currentPlayerId === playerId;
    const curIdx = this.turnIndex % this.order.length;
    this.order.splice(idx, 1);
    this.players.delete(playerId);
    this.excluded.delete(playerId);
    if (this.firstPlayerId === playerId) this.firstPlayerId = null;
    if (idx < curIdx) this.turnIndex = curIdx - 1;
    else if (wasCurrent) {
      this.turnIndex = curIdx;
      this.currentRemoved = true;
    }
    if (!this.order.length) this.turnIndex = 0;
    if (this.answeringPlayerId === playerId) {
      this.answeringPlayerId = null;
      this.startBuzz();
    } else if (wasCurrent && this.phase === 'picking') {
      this.currentRemoved = false;
      if (!this.order.length) this.turnIndex = 0;
    }
  }

  adjust(playerId: string, delta: number) {
    const p = this.players.get(playerId);
    if (p) p.score += Math.round(delta);
  }

  // ---------- flow ----------

  start(): string | null {
    if (this.phase !== 'lobby') return 'alreadyStarted';
    if (!this.order.length) return 'noPlayers';
    const first = this.firstPlayerId && this.order.includes(this.firstPlayerId)
      ? this.firstPlayerId
      : this.order[Math.floor(Math.random() * this.order.length)];
    this.turnIndex = this.order.indexOf(first);
    this.phase = 'picking';
    if (this.remainingCards() === 0) this.finish();
    return null;
  }

  pick(row: number, col: number, byPlayerId: string | null) {
    if (this.phase !== 'picking') return;
    if (byPlayerId && byPlayerId !== this.currentPlayerId) return;
    if (!this.cells[row]?.[col] || this.done[row][col]) return;
    this.activePos = { row, col };
    this.excluded.clear();
    this.lastResult = null;
    this.answeringPlayerId = this.currentPlayerId;
    this.phase = 'question';
  }

  /** Admin finished reading the question: the current player's countdown starts. */
  shown() {
    if (this.phase !== 'question') return;
    this.phase = 'answering';
    this.setTimer(this.settings.timerSeconds, () => {
      // Current player did not answer in time: no penalty, open the buzzer to everyone else.
      if (this.answeringPlayerId) this.excluded.add(this.answeringPlayerId);
      this.answeringPlayerId = null;
      this.startBuzz();
    });
  }

  private startBuzz() {
    this.clearTimer();
    this.answeringPlayerId = null;
    const eligible = [...this.players.values()].filter((p) => p.connected && !this.excluded.has(p.id));
    if (!eligible.length) return this.reveal(null);
    this.phase = 'buzzing';
    this.setTimer(this.settings.timerSeconds, () => this.reveal(null));
  }

  buzz(playerId: string) {
    if (this.phase !== 'buzzing' || this.excluded.has(playerId) || !this.players.has(playerId)) return;
    this.clearTimer();
    this.answeringPlayerId = playerId;
    this.phase = 'buzzAnswer';
  }

  judge(correct: boolean) {
    if (!['question', 'answering', 'buzzAnswer'].includes(this.phase) || !this.activePos) return;
    const pid = this.answeringPlayerId;
    const p = pid ? this.players.get(pid) : undefined;
    if (!p) return this.startBuzz();
    const pts = this.points(this.activePos.col);
    this.clearTimer();
    if (correct) {
      p.score += pts;
      this.lastResult = { playerId: p.id, correct: true, delta: pts };
      this.reveal(p.id);
    } else {
      const delta = this.settings.negativePoints ? -pts : 0;
      p.score += delta;
      this.lastResult = { playerId: p.id, correct: false, delta };
      this.excluded.add(p.id);
      this.startBuzz();
    }
  }

  private reveal(winnerId: string | null) {
    this.clearTimer();
    this.answeringPlayerId = null;
    if (!winnerId && !(this.lastResult && this.lastResult.correct)) {
      // keep the last wrong result visible only while buzzing; at reveal nobody won
      this.lastResult = { playerId: null, correct: false, delta: 0 };
    }
    this.phase = 'reveal';
  }

  /** Close the revealed card and pass the turn to the next player. */
  next() {
    if (this.phase !== 'reveal' || !this.activePos) return;
    this.done[this.activePos.row][this.activePos.col] = true;
    this.activePos = null;
    this.excluded.clear();
    this.lastResult = null;
    if (this.remainingCards() === 0) return this.finish();
    this.advanceTurn();
    this.phase = 'picking';
  }

  skipTurn() {
    if (this.phase === 'picking') this.advanceTurn();
  }

  private advanceTurn() {
    const n = this.order.length;
    if (!n) return;
    let i = this.turnIndex % n;
    if (!this.currentRemoved) i = (i + 1) % n;
    this.currentRemoved = false;
    // Prefer a connected player.
    for (let k = 0; k < n; k++) {
      const cand = (i + k) % n;
      if (this.players.get(this.order[cand])?.connected) {
        i = cand;
        break;
      }
    }
    this.turnIndex = i;
  }

  finish() {
    this.clearTimer();
    this.activePos = null;
    this.answeringPlayerId = null;
    this.phase = 'finished';
  }

  dispose() {
    this.clearTimer();
  }
}

// ---------- registry ----------

export class GameManager {
  games = new Map<string, Game>();

  constructor(private io: IO) {
    setInterval(() => {
      const cutoff = Date.now() - 12 * 3600_000;
      for (const [code, g] of this.games) {
        if (g.lastActivity < cutoff) {
          g.dispose();
          this.games.delete(code);
        }
      }
    }, 600_000).unref();
  }

  get(code: string) {
    return this.games.get(String(code).trim());
  }

  create(input: CreateGameInput): { game?: Game; error?: string } {
    let code = String(input.code ?? '').trim().replace(/\s+/g, '');
    if (code) {
      if (!/^[A-Za-z0-9-]{1,12}$/.test(code)) return { error: 'badCode' };
      const old = this.games.get(code);
      if (old && old.phase !== 'finished') return { error: 'codeInUse' };
      old?.dispose();
    } else {
      do code = String(Math.floor(1000 + Math.random() * 9000));
      while (this.games.has(code));
    }

    const s = input.settings;
    const settings: BoardSettings = {
      basePoints: clamp(s.basePoints, 1, 100000),
      pointStep: clamp(s.pointStep, 0, 100000),
      negativePoints: !!s.negativePoints,
      timerSeconds: clamp(s.timerSeconds, 3, 120),
    };
    const built = buildBoard(input);
    if ('error' in built) return { error: built.error };
    const game = new Game(this.io, code, built.topics, built.cols, built.cells, settings);
    this.games.set(code, game);
    return { game };
  }

  remove(code: string) {
    this.games.get(code)?.dispose();
    this.games.delete(code);
  }
}

function buildBoard(
  input: CreateGameInput,
): { topics: string[]; cols: number; cells: (Cell | null)[][] } | { error: string } {
  const src = input.source;
  if (src.kind === 'board') {
    const b = getBoard(src.boardId);
    if (!b) return { error: 'boardNotFound' };
    const rows = clamp(input.rows, 1, b.topics.length || 1);
    const cols = clamp(input.cols, 1, b.cols);
    const topics = b.topics.slice(0, rows);
    if (!topics.length) return { error: 'boardEmpty' };
    const cells = topics.map((t) =>
      Array.from({ length: cols }, (_, col) => {
        const q = b.questions.find((q) => q.topicId === t.id && q.col === col && q.text.trim());
        return q ? { text: q.text, answer: q.answer, media: q.media, answerMedia: q.answerMedia } : null;
      }),
    );
    return { topics: topics.map((t) => t.name), cols, cells };
  }

  const cols = clamp(input.cols, 1, 10);
  const rows = clamp(input.rows, 1, 12);
  let names: string[];
  if (src.kind === 'topics') {
    names = src.topics.filter(Boolean).slice(0, 12);
  } else {
    names = shuffle(listTopicStats().map((t) => t.name)).slice(0, rows);
  }
  if (!names.length) return { error: 'noTopics' };

  const cells = names.map((name) => {
    const pool = shuffle(questionsForTopic(name));
    const used = new Set<number>();
    const row: (Cell | null)[] = [];
    for (let col = 0; col < cols; col++) {
      // Prefer a question that sat in the same column (similar difficulty), else any unused one,
      // keeping difficulty roughly ascending by relative position on its source board.
      let q = pool.find((q) => !used.has(q.id) && q.col === col);
      q ??= pool
        .filter((q) => !used.has(q.id))
        .sort((a, b) => Math.abs(a.col / a.boardCols - col / cols) - Math.abs(b.col / b.boardCols - col / cols))[0];
      if (q) used.add(q.id);
      row.push(q ? { text: q.text, answer: q.answer, media: q.media, answerMedia: q.answerMedia } : null);
    }
    return row;
  });
  return { topics: names, cols, cells };
}
