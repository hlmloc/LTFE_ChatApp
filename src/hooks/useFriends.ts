import { useCallback, useEffect, useMemo, useState } from "react";
import { registerFriends, transition, type Relationship } from "../data/friends";
import { blockedSince, applyBlockEvents } from "../data/blockedUsers";
import { createMessageId, decodeMessage, encodeMessage, type FriendPacket } from "../data/messageProtocol";
import type { ChatListItem } from "../services/ConversationService";
import { messageService } from "../services/MessageService";
import { webSocketService } from "../services/WebSocketService";
import type { Message } from "../types/message";

type Change = { packet: FriendPacket; mine: boolean };

export function useFriends(user: string | null, connected: boolean, items: ChatListItem[]) {
    const session = useMemo(() => ({
        user, connected,
        checkpoints: new Map<string, { id: number; state?: Relationship }>(),
        entries: new Map<string, Relationship>(),
        pending: new Map<string, Change[]>(),
    }), [user, connected]);
    const [, refresh] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const update = useCallback((peer: string, next?: Relationship) => {
        if (session.entries.get(peer) === next) return;
        if (next) session.entries.set(peer, next);
        else session.entries.delete(peer);
        refresh(n => n + 1);
    }, [session]);

    const live = useCallback((peer: string, change: Change) => {
        session.pending.get(peer)?.push(change);
        update(peer, transition(session.entries.get(peer), change.packet, change.mine));
    }, [session, update]);

    useEffect(() => {
        if (!user || !connected) return;
        const unregister = registerFriends(user, session.entries);
        const stop = webSocketService.subscribe("SEND_CHAT", response => {
            const row = response.data as Partial<Message> | undefined;
            if (response.status !== "success" || row?.type !== 0 || row.to !== user ||
                typeof row.name !== "string" || row.name === user || typeof row.mes !== "string") return;
            const packet = decodeMessage(row.mes);
            if (packet?.kind === "friend") live(row.name, { packet, mine: false });
        });
        return () => { stop(); unregister(); };
    }, [session, user, connected, live]);

    useEffect(() => {
        if (!user || !connected) return;
        let active = true;
        const peers = items.filter(item => item.type === 0 && item.name !== user).map(item => item.name);
        for (const peer of peers) session.pending.set(peer, []);

        async function sync(account: string) {
            setLoading(true);
            setError("");
            for (const peer of peers) {
                if (!active) return;
                const changes: Change[] = [];
                const visited = new Set<number>();
                try {
                    // Replay only changes since the previous sync, newest pages first.
                    const checkpoint = session.checkpoints.get(peer);
                    let newest: number | undefined;
                    let state: Relationship | undefined;
                    pages: for (let page = 1; active; page++) {
                        const rows = await messageService.getPeopleChatMessages(peer, page);
                        if (!active) return;
                        const fresh = rows.filter(row => !visited.has(row.id) && row.type === 0 &&
                            ((row.name === account && row.to === peer) || (row.name === peer && row.to === account)));
                        if (!fresh.length) break;
                        applyBlockEvents(account, fresh);
                        for (const row of fresh) {
                            newest ??= row.id;
                            if (checkpoint && row.id === checkpoint.id) {
                                state = checkpoint.state;
                                break pages;
                            }
                            visited.add(row.id);
                            const packet = decodeMessage(row.mes);
                            if (packet?.kind !== "friend") continue;
                            changes.push({ packet, mine: row.name === account });

                        }
                    }
                    for (const change of changes.reverse()) {
                        state = transition(state, change.packet, change.mine);
                    }
                    if (newest && newest > 0) session.checkpoints.set(peer, { id: newest, state });
                    for (const change of session.pending.get(peer) ?? []) {
                        state = transition(state, change.packet, change.mine);
                    }
                    update(peer, state);
                } catch {
                    if (active) setError("Chưa đồng bộ được một số bạn bè. Hãy tải lại.");
                } finally {
                    if (active) session.pending.delete(peer);
                }
            }
            if (active) setLoading(false);
        }
        void sync(user);
        return () => { active = false; session.pending.clear(); };
    }, [session, connected, user, items, update]);

    function act(peer: string, action: FriendPacket["action"]) {
        if (!connected || !user || peer === user || blockedSince(user, peer)) return;
        const current = session.entries.get(peer);
        if (action === "request" && current) return;
        const packet: FriendPacket = {
            kind: "friend", action, time: Date.now(), requestId: current?.requestId ?? createMessageId(),
        };
        if (transition(current, packet, true) === current) return;
        webSocketService.send("SEND_CHAT", { type: "people", to: peer, mes: encodeMessage(packet) });
        live(peer, { packet, mine: true });
    }

    return { entries: session.entries, act, loading, error };
}
