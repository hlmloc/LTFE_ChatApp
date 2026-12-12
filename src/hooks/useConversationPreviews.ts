import { unified } from "unified";
import { applySettings } from "../data/chatSettings";
import { localHistory, onHistoryCleared } from "../data/localHistory";
import { applyBlockEvents, blockedSince } from "../data/blockedUsers";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { MessageKind } from "../types/chat";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { decodeMessage, resolveMessages } from "../data/messageProtocol";
import { parseStickerMessage } from "../data/stickers";
import type { ChatListItem } from "../services/ConversationService";
import { messageService } from "../services/MessageService";
import { webSocketService } from "../services/WebSocketService";
import { messageEvents } from "../store/Store";
import { addMessage, callRecordSent } from "../store/slice/messageSlice";
import type { Message } from "../types/message";

export type ConversationPreview = {
    text: string;
    kind: MessageKind;
    sentAt: string;
};

const markdownParser = unified().use(remarkParse).use(remarkGfm);

type PreviewNode = {
    type: string;
    value?: string;
    alt?: string | null;
    children?: PreviewNode[];
};

const spacedNodes = new Set([
    "root", "blockquote", "list", "listItem", "table", "tableRow",
]);

function readMarkdownText(node: PreviewNode): string {
    if (node.type === "break") return " ";
    if (node.type === "html" || node.type === "definition") return "";
    if (node.type === "image" || node.type === "imageReference") {
        return node.alt ?? "";
    }
    if (typeof node.value === "string") return node.value;

    const separator = spacedNodes.has(node.type) ? " " : "";
    return (node.children ?? []).map(readMarkdownText).join(separator);
}

function previewText(
    records: Message[],
    username: string | null
): ConversationPreview | undefined {
    const last = resolveMessages(records).at(-1);
    if (!last) return;

    let kind: MessageKind = "text";
    let text: string;

    if (last.recalled) {
        text = last.mes;
    } else if (last.attachment?.kind === "voice") {
        kind = "voice";
        text = "Tin nhắn thoại";
    } else if (last.attachment?.kind === "image") {
        kind = "image";
        text = "Hình ảnh";
    } else if (last.attachment?.kind === "video") {
        kind = "video";
        text = "Video";
    } else if (last.attachment?.kind === "file") {
        kind = "file";
        text = last.attachment.name
            ? `Tệp: ${last.attachment.name}`
            : "Tệp đính kèm";
    } else if (parseStickerMessage(last.mes)) {
        text = "Sticker";
    } else {
        const plain = readMarkdownText(markdownParser.parse(last.mes));
        text = plain.replace(/\s+/g, " ").trim() || "Tin nhắn";
    }

    return {
        text: last.name === username ? `Bạn: ${text}` : text,
        kind,
        sentAt: last.createAt,
    };
}

function asMessage(value: unknown): Message | undefined {
    if (!value || typeof value !== "object") return;
    const data = value as Partial<Message>;
    if ((data.type !== 0 && data.type !== 1) || typeof data.name !== "string" ||
        typeof data.to !== "string" || typeof data.mes !== "string") return;
    return {
        type: data.type, name: data.name, to: data.to, mes: data.mes,
        id: typeof data.id === "number" ? data.id : -Date.now(),
        createAt: data.createAt ?? new Date().toISOString(),
    };
}

function createCache(username: string | null) {
    let snapshot = new Map<string, ConversationPreview & { order: number }>();
    let lastOrder = 0;
    const listeners = new Set<() => void>();
    const windows = new Map<string, Message[]>();
    const pending = new Map<string, Message[]>();

    function update(id: string, records: Message[], newMessage = false) {
        let start = records.length - 1;
        while (start >= 0) {
            const kind = decodeMessage(records[start].mes)?.kind;
            if (kind !== "friend" && kind !== "block" && kind !== "setting" && kind !== "edit" && kind !== "recall" && kind !== "seen") break;
            start--;
        }
        const window = records.slice(Math.max(0, start));
        windows.set(id, window);
        const preview = previewText(window, username);
        if (!preview) return;

        const previous = snapshot.get(id);
        if (
            !newMessage &&
            previous?.text === preview.text &&
            previous.kind === preview.kind &&
            previous.sentAt === preview.sentAt
        ) return;

        const order = newMessage ? ++lastOrder : previous?.order ?? 0;
        snapshot = new Map(snapshot).set(id, { ...preview, order });
        listeners.forEach(notify => notify());
    }

    return {
        subscribe(notify: () => void) {
            listeners.add(notify);
            return () => { listeners.delete(notify); };
        },
        snapshot: () => snapshot,
        clear(id: string) {
            windows.delete(id);
            pending.delete(id);
            snapshot = new Map(snapshot);
            snapshot.delete(id);
            listeners.forEach(notify => notify());
        },
        live(id: string, message: Message) {
            const kind = decodeMessage(message.mes)?.kind;
            if (kind === "setting") {
                if (username) applySettings(username, [message]);
                return;
            }
            if (kind === "friend" || kind === "seen") return;
            pending.get(id)?.push(message);
            update(id, [...(windows.get(id) ?? []), message], kind !== "edit" && kind !== "recall");
        },
        async load(item: ChatListItem, active: () => boolean) {
            const id = item.type + ":" + item.name;
            const changes: Message[] = [];
            pending.set(id, changes);
            let history: Message[] = [];
            const visited = new Set<number>();
            try {
                for (let page = 1; active(); page++) {
                    const rows = item.type === 1
                        ? await messageService.getRoomChatMessages(item.name, page)
                        : await messageService.getPeopleChatMessages(item.name, page);
                    if (!active() || pending.get(id) !== changes) return;
                    const fresh = rows.filter(row =>
                        !visited.has(row.id) && (item.type !== 0 || !username ||
                            (row.name === username && row.to === item.name) ||
                            (row.name === item.name && row.to === username))
                    );
                    if (!fresh.length) break;
                    if (username && item.type === 0) applyBlockEvents(username, fresh);
                    if (username) applySettings(username, fresh);
                    fresh.forEach(row => visited.add(row.id));
                    const visible = localHistory(username, id, fresh);
                    history = [...visible.reverse(), ...history];
                    if (visible.length < fresh.length || previewText(history, username) !== undefined) break;
                }
                if (active()) {
                    const packets = new Set(history.map(row => JSON.stringify([row.name, row.mes])));
                    const live = changes.filter(row => decodeMessage(row.mes)
                        ? !packets.has(JSON.stringify([row.name, row.mes]))
                        : !visited.has(row.id));
                    update(id, [...history, ...live]);
                }
            } finally {
                if (pending.get(id) === changes) pending.delete(id);
            }
        },
    };
}

export function useConversationPreviews(username: string | null, connected: boolean, items: ChatListItem[]) {
    const cache = useMemo(() => createCache(username), [username, connected]);
    const previews = useSyncExternalStore(cache.subscribe, cache.snapshot);

    useEffect(() => {
        if (username) return onHistoryCleared(username, cache.clear);
    }, [cache, username]);

    useEffect(() => {
        if (!connected || !username) return;
        function receive(record: Message) {
            if (!username) return;
            if (record.type === 0 && (record.name !== username && record.to !== username ||
                record.name === username && record.to === username)) return;
            if (decodeMessage(record.mes)?.kind === "block") {
                applyBlockEvents(username, [record]);
                return;
            }
            const name = record.type === 1 || record.name === username ? record.to : record.name;
            if (record.type === 0 && blockedSince(username, name)) return;
            cache.live(record.type + ":" + name, record);
        }
        const stopLocal = messageEvents.startListening({
            actionCreator: addMessage,
            effect: action => {
                if (action.payload.name === username) receive(action.payload);
            },
        });
        const stopCallRecord = messageEvents.startListening({
            actionCreator: callRecordSent,
            effect: action => {
                if (action.payload.name === username) receive(action.payload);
            },
        });
        const stopRemote = webSocketService.subscribe("SEND_CHAT", response => {
            const record = response.status === "success" ? asMessage(response.data) : undefined;
            if (record && record.name !== username) receive(record);
        });
        return () => { stopLocal(); stopCallRecord(); stopRemote(); };
    }, [cache, connected, username]);

    useEffect(() => {
        if (!connected || !username) return;
        let active = true;
        async function load() {
            for (const item of items) {
                if (!active) break;
                try {
                    await cache.load(item, () => active);
                } catch {
                }
            }
        }
        void load();
        return () => { active = false; };
    }, [cache, connected, items, username]);

    return previews;
}
