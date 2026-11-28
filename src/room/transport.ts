export interface PeerInfo {
  id: string;
  name: string;
  connected: boolean;
}

export type PresenceEvent = { kind: "up"; peerId: string } | { kind: "down"; peerId: string } | { kind: "dropped" };

export interface RoomLink {
  readonly peerId: string;
  send(to: string, payload: unknown): void;
  onData(handler: (from: string, payload: unknown) => void): void;
  onPresence(handler: (event: PresenceEvent) => void): void;
  close(): void;
}

export interface RoomTransport {
  host(code: string): Promise<RoomLink>;
  join(code: string): Promise<RoomLink>;
}
