import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { Server } from 'socket.io';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type {
  BoardInput,
  ClientToServer,
  CreateGameInput,
  QuestionInput,
  ServerToClient,
} from '../shared/types.ts';
import * as db from './db.ts';
import { GameManager, type Game } from './game.ts';

const PORT = Number(process.env.PORT ?? 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const CLIENT_DIR = path.resolve('dist/client');
const prod = process.env.NODE_ENV === 'production';

const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 1024 * 1024 });
await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024, files: 1 } });
await app.register(fastifyStatic, { root: db.UPLOAD_DIR, prefix: '/uploads/', decorateReply: false });
if (prod && fs.existsSync(CLIENT_DIR)) {
  await app.register(fastifyStatic, { root: CLIENT_DIR, prefix: '/' });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api') || req.url.startsWith('/uploads')) return reply.code(404).send({ error: 'notFound' });
    return reply.sendFile('index.html');
  });
}

// ---------- helpers ----------

function lanAddresses(): string[] {
  const out: { addr: string; score: number }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal) continue;
      let score = 0;
      if (/^192\.168\./.test(i.address)) score += 3;
      else if (/^10\./.test(i.address)) score += 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score += 1;
      if (/vethernet|virtual|vmware|vbox|wsl|docker|hyper-v|loopback|tailscale/i.test(name)) score -= 5;
      if (/wi-?fi|wlan|wireless|ethernet|^en\d|^eth\d/i.test(name)) score += 1;
      out.push({ addr: i.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).map((o) => o.addr);
}

const requireAdmin = async (req: any, reply: any) => {
  if (ADMIN_PASSWORD && req.headers['x-admin-password'] !== ADMIN_PASSWORD) {
    return reply.code(401).send({ error: 'unauthorized' });
  }
};

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
};

// ---------- REST: info ----------

app.get('/api/info', async () => ({
  lan: lanAddresses(),
  port: PORT,
  passwordRequired: !!ADMIN_PASSWORD,
}));

app.post('/api/login', async (req, reply) => {
  const { password } = (req.body ?? {}) as { password?: string };
  if (ADMIN_PASSWORD && password !== ADMIN_PASSWORD) return reply.code(401).send({ error: 'unauthorized' });
  return { ok: true };
});

// ---------- REST: edit mode ----------

app.register(async (r) => {
  r.addHook('preHandler', requireAdmin);

  r.get('/api/boards', async () => db.listBoards());

  r.get<{ Params: { id: string } }>('/api/boards/:id', async (req, reply) => {
    const b = db.getBoard(Number(req.params.id));
    return b ?? reply.code(404).send({ error: 'notFound' });
  });

  r.post<{ Body: BoardInput }>('/api/boards', async (req) => db.saveBoard(req.body));

  r.put<{ Params: { id: string }; Body: BoardInput }>('/api/boards/:id', async (req, reply) => {
    const bid = Number(req.params.id);
    if (!db.getBoard(bid)) return reply.code(404).send({ error: 'notFound' });
    return db.saveBoard(req.body, bid);
  });

  r.delete<{ Params: { id: string } }>('/api/boards/:id', async (req) => {
    db.deleteBoard(Number(req.params.id));
    return { ok: true };
  });

  r.post<{ Params: { id: string } }>('/api/boards/:id/duplicate', async (req, reply) => {
    return db.duplicateBoard(Number(req.params.id)) ?? reply.code(404).send({ error: 'notFound' });
  });

  r.put<{ Body: QuestionInput }>('/api/questions', async (req) => db.upsertQuestion(req.body));

  r.delete<{ Querystring: { topicId: string; col: string } }>('/api/questions', async (req) => {
    db.deleteQuestion(Number(req.query.topicId), Number(req.query.col));
    return { ok: true };
  });

  r.get('/api/topics', async () => db.listTopicStats());

  r.post('/api/upload', async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'noFile' });
    const ext = MIME_EXT[file.mimetype];
    if (!ext) {
      file.file.resume();
      return reply.code(415).send({ error: 'unsupportedType' });
    }
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    const dest = path.join(db.UPLOAD_DIR, name);
    await pipeline(file.file, fs.createWriteStream(dest));
    if (file.file.truncated) {
      fs.rmSync(dest, { force: true });
      return reply.code(413).send({ error: 'fileTooLarge' });
    }
    return { type: file.mimetype.startsWith('video/') ? 'video' : 'image', url: `/uploads/${name}` };
  });

  r.post<{ Body: CreateGameInput }>('/api/games', async (req, reply) => {
    const { game, error } = games.create(req.body);
    if (!game) return reply.code(400).send({ error });
    return { code: game.code, adminToken: game.adminToken };
  });
});

app.get<{ Params: { code: string } }>('/api/games/:code', async (req, reply) => {
  const g = games.get(req.params.code);
  return g ? { code: g.code, phase: g.phase } : reply.code(404).send({ error: 'gameNotFound' });
});

// ---------- Socket.IO: live game ----------

await app.ready();
const io = new Server<ClientToServer, ServerToClient>(app.server, {
  cors: prod ? undefined : { origin: true },
  pingInterval: 10_000,
  pingTimeout: 8_000,
});
const games = new GameManager(io);

io.on('connection', (socket) => {
  let game: Game | undefined;
  let role: 'screen' | 'admin' | 'player' | null = null;
  let playerId: string | null = null;

  const isAdmin = () => role === 'admin' && !!game;
  const after = (fn: () => void) => {
    if (!game) return;
    try {
      fn();
    } finally {
      game.broadcast();
    }
  };

  socket.on('screen:join', ({ code }, cb) => {
    game = games.get(code);
    if (!game) return cb?.({ ok: false, error: 'gameNotFound' });
    role = 'screen';
    socket.join(`g:${game.code}`);
    cb?.({ ok: true });
    socket.emit('state', game.state(false));
  });

  socket.on('admin:join', ({ code, token }, cb) => {
    const g = games.get(code);
    if (!g) return cb?.({ ok: false, error: 'gameNotFound' });
    if (g.adminToken !== token) return cb?.({ ok: false, error: 'unauthorized' });
    game = g;
    role = 'admin';
    socket.join(g.adminRoom());
    cb?.({ ok: true });
    socket.emit('state', g.state(true));
  });

  socket.on('player:join', ({ code, token, locale }, cb) => {
    const g = games.get(code);
    if (!g) return cb?.({ ok: false, error: 'gameNotFound' });
    const { player, error } = g.join(socket.id, locale === 'uk' ? 'uk' : 'en', token);
    if (!player) return cb?.({ ok: false, error });
    game = g;
    role = 'player';
    playerId = player.id;
    socket.join(`g:${g.code}`);
    cb?.({ ok: true, playerId: player.id, token: player.token });
    g.broadcast();
  });

  socket.on('player:update', ({ name, color }, cb) => {
    if (role !== 'player' || !game || !playerId) return cb?.({ ok: false, error: 'notJoined' });
    const err = game.updatePlayer(playerId, name, color);
    cb?.(err ? { ok: false, error: err } : { ok: true });
    game.broadcast();
  });

  socket.on('player:pick', ({ row, col }) => {
    if (role === 'player' && playerId) after(() => game!.pick(row, col, playerId));
  });
  socket.on('player:buzz', () => {
    if (role === 'player' && playerId) after(() => game!.buzz(playerId!));
  });

  // Admin controls
  socket.on('admin:setFirst', ({ playerId: pid }) => {
    if (isAdmin()) after(() => (game!.firstPlayerId = pid));
  });
  socket.on('admin:start', (cb) => {
    if (!isAdmin()) return cb?.({ ok: false, error: 'unauthorized' });
    let err: string | null = null;
    after(() => (err = game!.start()));
    cb?.(err ? { ok: false, error: err } : { ok: true });
  });
  socket.on('admin:pick', ({ row, col }) => isAdmin() && after(() => game!.pick(row, col, null)));
  socket.on('admin:shown', () => isAdmin() && after(() => game!.shown()));
  socket.on('admin:judge', ({ correct }) => isAdmin() && after(() => game!.judge(!!correct)));
  socket.on('admin:next', () => isAdmin() && after(() => game!.next()));
  socket.on('admin:skipTurn', () => isAdmin() && after(() => game!.skipTurn()));
  socket.on('admin:adjust', ({ playerId: pid, delta }) => isAdmin() && after(() => game!.adjust(pid, delta)));
  socket.on('admin:end', () => isAdmin() && after(() => game!.finish()));
  socket.on('admin:kick', ({ playerId: pid }) => {
    if (!isAdmin()) return;
    const sockets = [...(game!.players.get(pid)?.sockets ?? [])];
    after(() => game!.kick(pid));
    for (const sid of sockets) {
      const s = io.sockets.sockets.get(sid);
      s?.emit('kicked');
      s?.leave(`g:${game!.code}`);
    }
  });

  socket.on('disconnect', () => {
    if (role === 'player' && game) {
      game.disconnect(socket.id);
      game.broadcast();
    }
  });
});

await app.listen({ port: PORT, host: '0.0.0.0' });
const lan = lanAddresses();
const shownPort = prod ? PORT : 5173;
console.log(`\n  Quiz Board server running on port ${PORT}${prod ? '' : ' (API only, open the Vite URL below)'}`);
console.log(`  Local:   http://localhost:${shownPort}`);
for (const a of lan) console.log(`  Network: http://${a}:${shownPort}`);
if (ADMIN_PASSWORD) console.log('  Admin password protection is ON');
console.log('');
