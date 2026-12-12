import type { FriendPacket } from "./messageProtocol";

export type Relationship = {
    status: "received" | "sent" | "friends";
    requestId: string;
    time: number;
};

export function transition(current: Relationship | undefined, packet: FriendPacket, mine: boolean): Relationship | undefined {
    const { action, requestId, time } = packet;
    if (action === "request") {
        // Resolve simultaneous requests consistently on both clients.
        if (current && (current.status === "friends" || current.requestId <= requestId)) return current;
        return { status: mine ? "sent" : "received", requestId, time };
    }
    if (!current || current.requestId !== requestId) return current;
    if (current.status === "friends") return action === "remove" ? undefined : current;
    const recipient = mine === (current.status === "received");
    if (recipient && action === "accept") return { ...current, status: "friends" };
    if (recipient ? action === "decline" : action === "cancel") return undefined;
    return current;
}

const sessions = new Map<string, Map<string, Relationship>>();

export function isFriend(user: string, peer: string) {
    return sessions.get(user)?.get(peer)?.status === "friends";
}

export function registerFriends(user: string, entries: Map<string, Relationship>) {
    sessions.set(user, entries);
    return () => { if (sessions.get(user) === entries) sessions.delete(user); };
}
