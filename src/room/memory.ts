import type { PresenceEvent, RoomLink, RoomTransport } from "./transport";

interface Endpoint {
  id: string;
  closed: boolean;
  data: (from: string, payload: unknown) => void;
  presence: (event: PresenceEvent) => void;
}

interface Room {
  host: Endpoint | null;
  guests: Map<string, Endpoint>;
}

export interface MemoryTransport extends RoomTransport {
  cut(code: string): void;
}

export function memoryTransport(): MemoryTransport {
  const rooms = new Map<string, Room>();
  let sequence = 0;

  function host(code: string): Promise<RoomLink> {
    if (rooms.has(code)) return Promise.reject(new Error("That room code is already in use."));
    const room: Room = { host: null, guests: new Map() };
    const socket = endpoint("host");
    room.host = socket;
    rooms.set(code, room);
    return Promise.resolve(hostLink(code, room, socket, rooms));
  }

  function join(code: string): Promise<RoomLink> {
    const room = rooms.get(code);
    if (!room?.host || room.host.closed) return Promise.reject(new Error("That room code doesn't have a host."));
    sequence += 1;
    const socket = endpoint(`guest-${sequence}`);
    room.guests.set(socket.id, socket);
    room.host.presence({ kind: "up", peerId: socket.id });
    return Promise.resolve(guestLink(room, socket));
  }

  function cut(code: string): void {
    const room = rooms.get(code);
    if (!room?.host || room.host.closed) return;
    for (const guest of [...room.guests.values()]) {
      guest.closed = true;
      room.guests.delete(guest.id);
      room.host.presence({ kind: "down", peerId: guest.id });
      guest.presence({ kind: "dropped" });
    }
  }

  return { host, join, cut };
}

function hostLink(code: string, room: Room, socket: Endpoint, rooms: Map<string, Room>): RoomLink {
  return {
    peerId: socket.id,
    send(to, payload) {
      const guest = room.guests.get(to);
      if (!guest || guest.closed) return;
      guest.data("host", payload);
    },
    onData(handler) {
      socket.data = (from, payload) => handler(from, payload);
    },
    onPresence(handler) {
      socket.presence = handler;
    },
    close() {
      if (socket.closed) return;
      socket.closed = true;
      rooms.delete(code);
      for (const guest of room.guests.values()) {
        if (guest.closed) continue;
        guest.closed = true;
        guest.presence({ kind: "dropped" });
      }
      room.guests.clear();
    },
  };
}

function guestLink(room: Room, socket: Endpoint): RoomLink {
  return {
    peerId: socket.id,
    send(_to, payload) {
      if (socket.closed) return;
      if (!room.host || room.host.closed) {
        socket.presence({ kind: "dropped" });
        return;
      }
      room.host.data(socket.id, payload);
    },
    onData(handler) {
      socket.data = (_from, payload) => handler("host", payload);
    },
    onPresence(handler) {
      socket.presence = handler;
    },
    close() {
      if (socket.closed) return;
      socket.closed = true;
      room.guests.delete(socket.id);
      if (room.host && !room.host.closed) room.host.presence({ kind: "down", peerId: socket.id });
    },
  };
}

function endpoint(id: string): Endpoint {
  return {
    id,
    closed: false,
    data() {},
    presence() {},
  };
}
