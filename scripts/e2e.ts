import { io } from 'socket.io-client';
const URL = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const j = async (u: string, m = 'GET', b?: any) => (await fetch(URL + u, { method: m, headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined })).json();
const boards = await j('/api/boards');
const b = boards[0];
const g = await j('/api/games', 'POST', { code: '', source: { kind: 'board', boardId: b.id }, rows: 2, cols: 2, settings: { basePoints: 100, pointStep: 100, negativePoints: true, timerSeconds: 3 } });
console.log('game', g.code);
let last: any = {};
const admin = io(URL); admin.on('state', (s) => (last.admin = s));
await new Promise((r) => admin.emit('admin:join', { code: g.code, token: g.adminToken }, r));
const players: any[] = [];
for (const name of ['A', 'B', 'C']) {
  const s = io(URL);
  const r: any = await new Promise((res) => s.emit('player:join', { code: g.code, locale: 'uk' }, res));
  s.on('state', (st) => (last[name] = st));
  await new Promise((res) => s.emit('player:update', { name }, res));
  players.push({ s, id: r.playerId, name });
}
const P = (n: string) => players.find((p) => p.name === n);
const st = () => last.admin;
const score = () => st().players.map((p: any) => `${p.name}:${p.score}`).join(' ');
admin.emit('admin:setFirst', { playerId: P('A').id });
await new Promise((r) => admin.emit('admin:start', r)); await wait(100);
console.log('1 phase', st().phase, 'current', st().currentPlayerId === P('A').id ? 'A' : '?', 'answer visible to player?', last.B?.active);
// Card 1: A picks, correct
P('B').s.emit('player:pick', { row: 0, col: 0 }); await wait(80); // not B's turn -> ignored
console.log('  B pick ignored:', st().phase);
P('A').s.emit('player:pick', { row: 0, col: 0 }); await wait(80);
console.log('  question; admin sees answer:', st().active.answer, '| player sees:', last.B.active.answer);
admin.emit('admin:shown'); await wait(80); console.log('  phase', st().phase);
admin.emit('admin:judge', { correct: true }); await wait(80);
console.log('  reveal', st().phase, 'B sees answer now:', last.B.active.answer, score());
admin.emit('admin:next'); await wait(80);
// Card 2: B's turn, wrong -> buzz; C buzzes, wrong; A buzzes correct
console.log('2 current is B:', st().currentPlayerId === P('B').id);
P('B').s.emit('player:pick', { row: 0, col: 1 }); await wait(80);
admin.emit('admin:shown'); admin.emit('admin:judge', { correct: false }); await wait(80);
console.log('  after wrong:', st().phase, score());
P('B').s.emit('player:buzz'); await wait(50); console.log('  B buzz ignored:', st().phase);
P('C').s.emit('player:buzz'); P('A').s.emit('player:buzz'); await wait(80);
console.log('  first buzzer is C:', st().answeringPlayerId === P('C').id, st().phase);
admin.emit('admin:judge', { correct: false }); await wait(80);
console.log('  C wrong ->', st().phase, score());
P('A').s.emit('player:buzz'); await wait(80); admin.emit('admin:judge', { correct: true }); await wait(80);
console.log('  A correct ->', st().phase, score());
admin.emit('admin:next'); await wait(80);
// Card 3: C's turn, timeout -> buzz -> nobody -> reveal
console.log('3 current is C:', st().currentPlayerId === P('C').id);
P('C').s.emit('player:pick', { row: 1, col: 0 }); await wait(80); admin.emit('admin:shown');
await wait(3300); console.log('  after timeout:', st().phase, 'C excluded:', st().excludedIds.includes(P('C').id));
await wait(3300); console.log('  after buzz timeout:', st().phase, st().lastResult, score());
admin.emit('admin:next'); await wait(80);
// Card 4: A's turn; reconnect test for B with token
const tokenB: any = await new Promise((res) => { const s2 = io(URL); s2.emit('player:join', { code: g.code, locale: 'en' }, (r: any) => { s2.disconnect(); res(r); }); });
console.log('4 current is A:', st().currentPlayerId === P('A').id, '| extra player joined late:', tokenB.ok);
P('A').s.emit('player:pick', { row: 1, col: 1 }); await wait(80); admin.emit('admin:judge', { correct: true }); await wait(80); admin.emit('admin:next'); await wait(100);
console.log('END', st().phase, score());
process.exit(0);
