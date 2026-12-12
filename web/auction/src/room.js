// One Durable Object per event. Browsers keep a WebSocket open to it; when something
// changes, the Worker posts to /broadcast and every open screen refreshes.
// Uses WebSocket hibernation, so idle rooms cost nothing.
export class EventRoom {
  constructor(state) { this.state = state; }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/broadcast') {
      const msg = await req.text();
      for (const ws of this.state.getWebSockets()) { try { ws.send(msg); } catch {} }
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws, msg) { if (msg === 'ping') ws.send('pong'); }
  webSocketClose(ws, code) { try { ws.close(code, 'bye'); } catch {} }
}
