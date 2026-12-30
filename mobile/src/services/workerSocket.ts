import { session } from './session';
import { getAccessToken } from './authStorage';
import { apiRequest } from './api';

type Handler = (data: any) => void;

// A Worker connection uses a JSON first frame over WSS. Never put a token in a URL.
export class WorkerSocket {
  private owner = session();
  private active?: WebSocket;
  private stopped = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private handlers = new Map<string, Set<Handler>>();
  private seen = new Set<string>();
  connected = false;

  constructor(private origin: string) {
    if (!origin.startsWith('https://')) throw Error('Secure realtime origin required');
    void this.open(false);
  }

  on(event: string, fn: Handler) {
    const set = this.handlers.get(event) ?? new Set<Handler>();
    set.add(fn);
    this.handlers.set(event,set);
  }
  off(event: string, fn?: Handler) {
    if (fn) this.handlers.get(event)?.delete(fn);
    else this.handlers.delete(event);
  }
  private current() { return !this.stopped && this.owner === session(); }
  private retry(refresh: boolean) {
    if (!this.current()) return;
    clearTimeout(this.timer);
    const delay = Math.min(30000,1500 * 2 ** this.attempt++) + Math.random()*500;
    this.timer = setTimeout(()=>void this.open(refresh),delay);
  }
  private async open(refresh: boolean) {
    if (!this.current()) return;
    try {
      // Let HTTP distinguish expiry from revocation before rotating a token.
      if (refresh) await apiRequest('/auth/me');
      const token = await getAccessToken();
      if (!token || !this.current()) return;
      const ws = new WebSocket('wss://' + this.origin.slice(8) + '/realtime');
      this.active = ws;
      this.timer = setTimeout(()=>ws.close(),20000);
      ws.onopen = () => {
        if (!this.current() || ws !== this.active) { ws.close(); return; }
        ws.send(JSON.stringify({ token }));
      };
      ws.onmessage = message => {
        if (!this.current() || ws !== this.active) return;
        let frame;
        try { frame = JSON.parse(message.data); } catch { return; }
        if (!frame || typeof frame.nonce !== 'string' || typeof frame.event !== 'string' ||
            this.seen.has(frame.nonce)) return;
        if (!this.connected && frame.event !== 'sync:required') return;
        this.seen.add(frame.nonce);
        if (this.seen.size > 128) this.seen.delete(this.seen.values().next().value!);
        if (frame.event === 'sync:required') {
          clearTimeout(this.timer);
          this.connected = true;
          this.attempt = 0;
        }
        for (const fn of this.handlers.get(frame.event) ?? []) fn(frame.payload);
      };
      ws.onerror = () => ws.close();
      ws.onclose = ({code}) => {
        if (ws !== this.active) return;
        this.active = undefined;
        this.connected = false;
        this.retry(code === 4001);
      };
    } catch {
      if (this.current() && await getAccessToken()) this.retry(refresh);
    }
  }
  disconnect() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.handlers.clear();
    this.active?.close();
    this.active = undefined;
    this.connected = false;
  }
}
