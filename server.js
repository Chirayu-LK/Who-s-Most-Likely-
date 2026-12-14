const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const rooms = new Map();
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml' };
const code = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const safeName = s => String(s || '').trim().replace(/[<>]/g, '').slice(0, 20);
function player(room, id) { return room.players.find(p => p.id === id); }
function publicRoom(room, id) {
  const me = player(room, id);
  const base = { code: room.code, phase: room.phase, players: room.players.map(p => ({ id: p.id, name: p.name })), capacity: room.capacity, isHost: me?.id === room.hostId, myId: id };
  if (room.phase === 'lobby') return { ...base, ready: room.players.length >= 3 };
  if (room.phase === 'question') return { ...base, round: room.round + 1, roundCount: room.players.length, isMyTurn: room.players[room.turnIndex]?.id === id, question: null, voted: false };
  const round = room.rounds[room.round];
  if (room.phase === 'voting') return { ...base, round: room.round + 1, roundCount: room.players.length, question: round.question, isMyTurn: false, voted: !!round.votes[id], voteCount: Object.keys(round.votes).length };
  if (room.phase === 'result') return { ...base, round: room.round + 1, roundCount: room.players.length, question: round.question, result: round.result, isHost: me?.id === room.hostId };
  return { ...base, round: room.round + 1, roundCount: room.players.length, isHost: me?.id === room.hostId };
}
function send(res, status, body) { res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JSON.stringify(body)); }
function read(req) { return new Promise((resolve, reject) => { let data=''; req.on('data', c => { data += c; if(data.length > 20000) reject(Error('Request too large')); }); req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(Error('Invalid JSON')); } }); req.on('error', reject); }); }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    try {
      if (req.method === 'POST' && url.pathname === '/api/rooms') {
        const body = await read(req), name = safeName(body.name), capacity = Number(body.capacity);
        if (!name || !Number.isInteger(capacity) || capacity < 3 || capacity > 12) return send(res,400,{error:'Enter a name and choose a room size from 3 to 12.'});
        let roomCode; do { roomCode = code(); } while (rooms.has(roomCode));
        const host = { id: crypto.randomUUID(), name };
        const room = { code: roomCode, hostId: host.id, capacity, players: [host], phase: 'lobby', round: 0, turnIndex: 0, rounds: [], created: Date.now() };
        rooms.set(roomCode, room); return send(res,201,{ room: publicRoom(room,host.id), playerId:host.id });
      }
      if (req.method === 'POST' && url.pathname === '/api/join') {
        const body = await read(req), room = rooms.get(String(body.code || '').toUpperCase()), name = safeName(body.name);
        if (!name) return send(res,400,{error:'Enter your name to join.'});
        if (!room) return send(res,404,{error:'That room code was not found.'});
        if (room.phase !== 'lobby') return send(res,409,{error:'This game has already started.'});
        if (room.players.length >= room.capacity) return send(res,409,{error:'This room is full.'});
        if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return send(res,409,{error:'That name is already taken in this room.'});
        const p = { id: crypto.randomUUID(), name }; room.players.push(p); return send(res,200,{room:publicRoom(room,p.id),playerId:p.id});
      }
      const match = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)(?:\/(start|question|vote|next))?$/i);
      if (!match) return send(res,404,{error:'Not found'});
      const room = rooms.get(match[1].toUpperCase()); if (!room) return send(res,404,{error:'Room not found. Check the code and try again.'});
      const action = match[2], id = String(url.searchParams.get('player') || ''), me = player(room,id);
      if (!me) return send(res,403,{error:'You are not a player in this room.'});
      if (req.method === 'GET' && !action) return send(res,200,{room:publicRoom(room,id)});
      if (req.method !== 'POST') return send(res,405,{error:'Method not allowed'});
      const body = await read(req);
      if (action === 'start') {
        if (me.id !== room.hostId) return send(res,403,{error:'Only the host can start the game.'});
        if (room.phase !== 'lobby') return send(res,409,{error:'The game has already started.'});
        if (room.players.length < 3) return send(res,400,{error:'You need at least 3 players to start.'});
        room.phase = 'question'; room.round = 0; room.turnIndex = 0;
      } else if (action === 'question') {
        if (room.phase !== 'question' || room.players[room.turnIndex]?.id !== id) return send(res,409,{error:'It is not your question turn.'});
        const question = String(body.question || '').trim().slice(0,240); if (question.length < 8) return send(res,400,{error:'Write a question with at least 8 characters.'});
        room.rounds[room.round] = { question, votes: {}, result: null }; room.phase = 'voting';
      } else if (action === 'vote') {
        if (room.phase !== 'voting') return send(res,409,{error:'Voting is not open.'});
        const round = room.rounds[room.round], target = String(body.target || '');
        if (!room.players.some(p => p.id === target)) return send(res,400,{error:'Choose someone in the room.'});
        if (round.votes[id]) return send(res,409,{error:'Your vote has already been recorded.'});
        round.votes[id] = target;
        if (Object.keys(round.votes).length === room.players.length) {
          const counts = Object.fromEntries(room.players.map(p => [p.id,0])); Object.values(round.votes).forEach(v => counts[v]++);
          const max = Math.max(...Object.values(counts));
          round.result = { winners: room.players.filter(p => counts[p.id] === max).map(p => ({ id:p.id,name:p.name })), counts: room.players.map(p => ({ id:p.id,name:p.name,count:counts[p.id] })) };
          room.phase = 'result';
        }
      } else if (action === 'next') {
        if (me.id !== room.hostId) return send(res,403,{error:'Only the host can continue.'});
        if (room.phase !== 'result') return send(res,409,{error:'This round is not finished.'});
        if (room.round + 1 >= room.players.length) room.phase = 'complete';
        else { room.round++; room.turnIndex = room.round % room.players.length; room.phase = 'question'; }
      } else return send(res,404,{error:'Unknown action'});
      return send(res,200,{room:publicRoom(room,id)});
    } catch (e) { return send(res,400,{error:e.message || 'Something went wrong.'}); }
  }
  const requested = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(PUBLIC, `.${requested}`);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res,403,{error:'Forbidden'});
  fs.readFile(file,(err,data) => { if(err){res.writeHead(404);res.end('Not found');return;} res.writeHead(200,{'Content-Type':MIME[path.extname(file)] || 'application/octet-stream'});res.end(data); });
});
setInterval(() => { for (const [key,room] of rooms) if (Date.now() - room.created > 12*60*60*1000) rooms.delete(key); }, 60*60*1000).unref();
server.listen(PORT, () => console.log(`After Hours is running at http://localhost:${PORT}`));
