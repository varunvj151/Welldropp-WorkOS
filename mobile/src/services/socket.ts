import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { WorkerSocket } from './workerSocket';
import { fixedOrigin, workerOrigin } from '../../endpoints';
import { getAccessToken } from './authStorage';
import { session } from './session';
import { SOCKET_BASE_URL, apiRequest } from './api';

type SocketHandler = (payload: any) => void;

type Transport = Socket | WorkerSocket;
let socket: Transport | null = null;
let socketOwner: ReturnType<typeof session> | undefined;
const listenerRegistry = new Map<string, Set<SocketHandler>>();

function attachHandler(target: Transport, event: string, handler: SocketHandler) {
  target.on(event, handler);
}

function attachAllRegistered(target: Transport) {
  for (const [event, handlers] of listenerRegistry.entries()) {
    for (const handler of handlers) {
      target.off(event, handler);
      attachHandler(target, event, handler);
    }
  }
}

export function subscribeSocketEvent(event: string, handler: SocketHandler): () => void {
  let set = listenerRegistry.get(event);
  if (!set) {
    set = new Set();
    listenerRegistry.set(event, set);
  }
  set.add(handler);
  if (socket) {
    socket.off(event, handler);
    attachHandler(socket, event, handler);
  }
  return () => {
    const currentSet = listenerRegistry.get(event);
    if (currentSet) {
      currentSet.delete(handler);
      if (currentSet.size === 0) listenerRegistry.delete(event);
    }
    socket?.off(event, handler);
  };
}

export function useSocketEvents(events: string[], handler: SocketHandler): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const eventsKey = events.join('|');

  useEffect(() => {
    const stable: SocketHandler = (payload) => handlerRef.current(payload);
    const list = eventsKey.split('|').filter(Boolean);
    list.push('sync:required');
    const unsubs = list.map((ev) => subscribeSocketEvent(ev, stable));
    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [eventsKey]);
}

export async function connectSocket(): Promise<Transport | null> {
  const captured = session();
  const token = await getAccessToken();
  if (!token || captured !== session()) return null;

  if (socket && socketOwner === captured && socket.connected) {
    attachAllRegistered(socket);
    return socket;
  }

  socket?.disconnect();
  socketOwner = captured;
  if (SOCKET_BASE_URL === workerOrigin) {
    socket = new WorkerSocket(workerOrigin);
    attachAllRegistered(socket);
    return socket;
  }
  if (!__DEV__ && (!fixedOrigin || SOCKET_BASE_URL !== fixedOrigin)) throw Error('Unverified realtime transport');
  socket = io(SOCKET_BASE_URL, {
    auth: done => { void getAccessToken().then(current => done({ token: captured === session() ? current : null })); },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
  });

  const client = socket;
  let recovering = false;
  const recover = async () => {
    if (recovering || client !== socket || captured !== session()) return;
    recovering = true;
    try {
      await apiRequest('/auth/me');
      if (client === socket && captured === session()) client.connect();
    } catch {
      if (client === socket && captured === session() && await getAccessToken())
        setTimeout(() => void recover(), 8000);
    } finally { recovering = false; }
  };
  attachAllRegistered(client);
  let connectedOnce = false;
  client.on('connect', () => {
    attachAllRegistered(client);
    if (connectedOnce) {
      for (const fn of listenerRegistry.get('sync:required') || []) fn({});
    }
    connectedOnce = true;
  });
  client.on('connect_error', err => {
    if (['INVALID_TOKEN', 'SESSION_INVALID'].includes(err.message)) void recover();
  });
  client.on('disconnect', reason => {
    if (reason === 'io server disconnect') void recover();
  });

  return socket;
}

export function getSocket(): Transport | null {
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
