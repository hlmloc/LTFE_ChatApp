import { useMemo, useSyncExternalStore } from "react";
import { webSocketService } from "../services/WebSocketService";
import type { Message } from "../types/message";
import { createMessageId, decodeMessage, encodeMessage, type BlockPacket } from "./messageProtocol";

export type BlockState = {
    blockedByMe: boolean;
    blockedByOther: boolean;
    blockedByMeAt: number;
    blockedByOtherAt: number;
};

const empty: BlockState = {
    blockedByMe: false,
    blockedByOther: false,
    blockedByMeAt: 0,
    blockedByOtherAt: 0,
};

const listeners = new Set<() => void>();

function subscribe(notify: () => void) {
    listeners.add(notify);
    window.addEventListener("storage", notify);
    return () => {
        listeners.delete(notify);
        window.removeEventListener("storage", notify);
    };
}

function snapshot(username: string | null) {
    try {
        return username ? localStorage.getItem(`blocked-users:${username}`) : null;
    } catch {
        return null;
    }
}

function parseUsers(raw: string | null) {
    const entries = new Map<string, BlockState>();
    try {
        const data = JSON.parse(raw ?? "[]");
        if (!Array.isArray(data)) return entries;
        for (const item of data) {
            if (typeof item === "string") {
                entries.set(item, { ...empty, blockedByMe: true, blockedByMeAt: 1 });
                continue;
            }
            if (!Array.isArray(item) || typeof item[0] !== "string") continue;
            const [peer, state] = item;
            if (Number.isSafeInteger(state) && state > 0) {
                entries.set(peer, { ...empty, blockedByMe: true, blockedByMeAt: state });
            } else if (typeof state?.blockedByMe === "boolean" && typeof state.blockedByOther === "boolean" &&
                Number.isSafeInteger(state.blockedByMeAt) && Number.isSafeInteger(state.blockedByOtherAt)) {
                entries.set(peer, state);
            }
        }
    } catch {
        return entries;
    }
    return entries;
}

export function useBlockedUsers(username: string | null) {
    const raw = useSyncExternalStore(subscribe, () => snapshot(username));
    return useMemo(() => {
        const users = parseUsers(raw);
        for (const [peer, state] of users) {
            if (!state.blockedByMe && !state.blockedByOther) users.delete(peer);
        }
        return users;
    }, [raw]);
}

export function blockTime(state?: BlockState) {
    if (!state?.blockedByMe) return state?.blockedByOther ? state.blockedByOtherAt : 0;
    return state.blockedByOther ? Math.min(state.blockedByMeAt, state.blockedByOtherAt) : state.blockedByMeAt;
}

export function blockedSince(username: string, peer: string) {
    return blockTime(parseUsers(snapshot(username)).get(peer));
}

export function useBlock(username: string, peer: string) {
    return useSyncExternalStore(subscribe, () => parseUsers(snapshot(username)).get(peer)?.blockedByMe ?? false);
}

function save(username: string, users: Map<string, BlockState>) {
    try {
        localStorage.setItem(`blocked-users:${username}`, JSON.stringify([...users]));
        listeners.forEach(notify => notify());
    } catch {
        window.alert("Không lưu được trạng thái chặn. Hãy kiểm tra quyền lưu trữ của trình duyệt.");
    }
}

export function applyBlockEvents(username: string, rows: Message[]) {
    let users: Map<string, BlockState> | undefined;
    let changed = false;
    for (const row of rows) {
        if (row.type !== 0 || (row.name !== username && row.to !== username)) continue;
        const packet = decodeMessage(row.mes);
        if (packet?.kind !== "block") continue;
        const mine = row.name === username;
        const peer = mine ? row.to : row.name;
        users ??= parseUsers(snapshot(username));
        const state = users.get(peer) ?? empty;
        if (packet.version <= (mine ? state.blockedByMeAt : state.blockedByOtherAt)) continue;
        users.set(peer, mine
            ? { ...state, blockedByMe: packet.blocked, blockedByMeAt: packet.version }
            : { ...state, blockedByOther: packet.blocked, blockedByOtherAt: packet.version });
        changed = true;
    }
    if (changed && users) save(username, users);
}

export function setBlocked(username: string, peer: string, block: boolean) {
    const users = parseUsers(snapshot(username));
    const state = users.get(peer) ?? empty;
    if (block === state.blockedByMe) return;
    const packet: BlockPacket = {
        kind: "block",
        eventId: createMessageId(),
        blocked: block,
        version: Math.max(Date.now(), state.blockedByMeAt + 1),
    };
    try {
        webSocketService.send("SEND_CHAT", { type: "people", to: peer, mes: encodeMessage(packet) });
    } catch {
        window.alert("Không gửi được thay đổi. Hãy kiểm tra kết nối và thử lại.");
        return;
    }
    users.set(peer, { ...state, blockedByMe: block, blockedByMeAt: packet.version });
    save(username, users);
}
