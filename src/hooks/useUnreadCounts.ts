import { useEffect, useMemo, useSyncExternalStore } from "react";
import { decodeMessage } from "../data/messageProtocol";
import { isFriend } from "../data/friends";
import { blockedSince } from "../data/blockedUsers";
import { onHistoryCleared } from "../data/localHistory";
import { webSocketService } from "../services/WebSocketService";

function createUnreadStore(username: string | null) {
    const storageKey = `ltfe:unread:v1:${username ?? ""}`;
    let counts = new Map<string, number>();
    const listeners = new Set<() => void>();

    if (username) {
        try {
            const saved: unknown = JSON.parse(
                localStorage.getItem(storageKey) ?? "{}"
            );

            if (saved && typeof saved === "object") {
                for (const [id, count] of Object.entries(saved)) {
                    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) {
                        counts.set(id, count);
                    }
                }
            }
        } catch {
        }
    }

    function update(id: string, count: number) {
        if ((counts.get(id) ?? 0) === count) return;

        counts = new Map(counts);
        if (count > 0) counts.set(id, count);
        else counts.delete(id);

        try {
            localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(counts)));
        } catch {
            // Giao diện vẫn cập nhật trong phiên hiện tại.
        }

        listeners.forEach(notify => notify());
    }

    return {
        snapshot: () => counts,
        subscribe(notify: () => void) {
            listeners.add(notify);
            return () => { listeners.delete(notify); };
        },
        increment(id: string) {
            update(id, (counts.get(id) ?? 0) + 1);
        },
        markRead(id: string) {
            update(id, 0);
        },
    };
}

export function useUnreadCounts(
    username: string | null,
    connected: boolean,
    selectedId: string | null
) {
    const store = useMemo(() => createUnreadStore(username), [username]);
    const counts = useSyncExternalStore(store.subscribe, store.snapshot);
    const recentMessages = useMemo(() => new Set<string>(), [store]);

    useEffect(() => {
        if (!username) return;

        function isViewingChat(id: string) {
            return id === selectedId
                && document.visibilityState === "visible"
                && document.hasFocus();
        }

        function markOpenChatRead() {
            if (selectedId && isViewingChat(selectedId)) {
                store.markRead(selectedId);
            }
        }

        markOpenChatRead();
        const stop = onHistoryCleared(username, store.markRead);
        window.addEventListener("focus", markOpenChatRead);
        document.addEventListener("visibilitychange", markOpenChatRead);

        const unsubscribe = connected
            ? webSocketService.subscribe("SEND_CHAT", response => {
                if (response.status !== "success") return;

                const data: unknown = response.data;
                if (!data || typeof data !== "object") return;

                const msg = data as Record<string, unknown>;
                if (
                    (msg.type !== 0 && msg.type !== 1) ||
                    typeof msg.name !== "string" ||
                    typeof msg.to !== "string" ||
                    typeof msg.mes !== "string" ||
                    msg.name === username
                ) return;

                if (msg.type === 0 && (msg.to !== username || !isFriend(username, msg.name) || blockedSince(username, msg.name))) return;

                const packet = decodeMessage(msg.mes);
                if (
                    packet?.kind === "friend" ||
                    packet?.kind === "block" ||
                    packet?.kind === "setting" ||
                    packet?.kind === "seen" ||
                    packet?.kind === "edit" ||
                    packet?.kind === "recall"
                ) return;

                const chatId = msg.type === 1 ? `1:${msg.to}` : `0:${msg.name}`;
                const messageId = packet?.messageId ?? (
                    typeof msg.id === "number" && Number.isSafeInteger(msg.id) && msg.id > 0
                        ? msg.id
                        : undefined
                );

                if (messageId !== undefined) {
                    const key = JSON.stringify([chatId, msg.name, messageId]);
                    if (recentMessages.has(key)) return;
                    recentMessages.add(key);

                    if (recentMessages.size > 1000) {
                        const oldest = recentMessages.values().next();
                        if (!oldest.done) recentMessages.delete(oldest.value);
                    }
                }

                if (!isViewingChat(chatId)) store.increment(chatId);
            })
            : undefined;

        return () => {
            unsubscribe?.();
            stop();
            window.removeEventListener("focus", markOpenChatRead);
            document.removeEventListener("visibilitychange", markOpenChatRead);
        };
    }, [username, connected, selectedId, store, recentMessages]);

    return counts;
}
