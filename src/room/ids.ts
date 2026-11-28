const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type RoomCode = string & { readonly __brand: "RoomCode" };
export type GuestId = string & { readonly __brand: "GuestId" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isRoomCode(value: string): value is RoomCode {
  return value.length === 4 && [...value].every((char) => ALPHABET.includes(char));
}

export function parseRoomCode(value: string): RoomCode | null {
  const code = value.trim().toUpperCase();
  return isRoomCode(code) ? code : null;
}

export function makeRoomCode(rng: () => number = Math.random): RoomCode {
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    const index = Math.floor(Math.min(0.999999, Math.max(0, rng())) * ALPHABET.length);
    code += ALPHABET[index] ?? "A";
  }
  if (!isRoomCode(code)) throw new Error("Room code generator failed.");
  return code;
}

export function isGuestId(value: string): value is GuestId {
  return UUID.test(value);
}

export function makeGuestId(): GuestId {
  const id = crypto.randomUUID();
  if (!isGuestId(id)) throw new Error("Guest id generator failed.");
  return id;
}
