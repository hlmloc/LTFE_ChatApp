import type { Message } from "../types/message";

const PREFIX = "LTFE_CHAT_V1:";

export function createMessageId(): string {
    return Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, "0"),
    ).join("");
}

export type ReplyTarget = {
    author: string;
    text: string;
    messageId?: string;
};
export type ImageAttachment = {
    kind: "image";
    url: string;
    name: string;
    mimeType: string;
    size: number;
};
export type VoiceAttachment = {
    kind: "voice";
    url: string;
    name: string;
    mimeType: string;
    size: number;
};

export type FileAttachment = {
    kind: "file";
    url: string;
    name: string;
    mimeType: string;
    size: number;
};

export type VideoAttachment = {
    kind: "video";
    url: string;
    name: string;
    mimeType: string;
    size: number;
    duration?: number;
};

export type CallRecord = {
    callKind: "audio" | "video";
    outcome: "completed" | "missed" | "declined" | "cancelled";
    duration: number;
};

export function callRecordText(record: CallRecord): string {
    const label = record.callKind === "audio" ? "Cuộc gọi thoại" : "Cuộc gọi video";
    if (record.outcome === "missed") return `${label} nhỡ`;
    if (record.outcome === "declined") return `${label} bị từ chối`;
    if (record.outcome === "cancelled") return `${label} đã hủy`;
    const seconds = Math.max(0, Math.floor(record.duration));
    const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    return `${label} · ${time}`;
}
export const themes = {
    default: "Mặc định",
    ocean: "Đại dương",
    love: "Tình yêu",
    forest: "Rừng xanh",
};

export type SettingPacket = {
    kind: "setting";
    eventId: string;
    version: number;
} & (
    | {
        field: "theme";
        value: keyof typeof themes;
    }
    | {
        field: "nickname";
        target: string;
        value: string;
    }
);

export type BlockPacket = {
    kind: "block";
    eventId: string;
    blocked: boolean;
    version: number;
};

export type FriendPacket = {
    kind: "friend";
    action: "request" | "accept" | "decline" | "cancel" | "remove";
    requestId: string;
    time: number;
};

type Packet =
    | FriendPacket
    | BlockPacket
    | SettingPacket
    | ({ kind: "call"; messageId: string } & CallRecord)
    | {
    kind: "message";
    messageId: string;
    format: "text";
    text: string;
    replyTo?: ReplyTarget;
}
    | {
    kind: "attachment";
    messageId: string;
    attachment: ImageAttachment | VoiceAttachment| FileAttachment| VideoAttachment;
    replyTo?: ReplyTarget;
}
    | { kind: "seen"; targetId: string }
    | { kind: "edit"; eventId: string; targetId: string; text: string }
    | { kind: "recall"; eventId: string; targetId: string };

export type DisplayMessage = Message & {
    messageId?: string;
    seenByRecipient?: boolean;
    edited?: boolean;
    recalled?: boolean;
    replyTo?: ReplyTarget;
    attachment?: ImageAttachment | VoiceAttachment | FileAttachment | VideoAttachment;
    call?: CallRecord;
};

export function getEditTargetId(message: DisplayMessage): string | undefined {
    if (message.messageId) return message.messageId;
    if (Number.isSafeInteger(message.id) && message.id > 0) {
        return `legacy:${message.id}`;
    }
}

export function encodeMessage(packet: Packet): string {
    return PREFIX + JSON.stringify(packet).replace(
        /[\uD800-\uDFFF]/g,
        char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0")
    );
}


export function decodeMessage(mes: string): Packet | null {
    if (!mes.startsWith(PREFIX)) return null;

    try {
        const packet = JSON.parse(mes.slice(PREFIX.length));

        if (packet?.kind === "friend") {
            if (!["request", "accept", "decline", "cancel", "remove"].includes(packet.action) ||
                typeof packet.requestId !== "string" || !/^[a-f0-9]{32}$/.test(packet.requestId) ||
                !Number.isSafeInteger(packet.time) || packet.time <= 0 || packet.time > 8640000000000000) return null;
            return packet;
        }

        if (packet?.kind === "block") {
            if (typeof packet.eventId !== "string" || !packet.eventId || packet.eventId.length > 80 ||
                typeof packet.blocked !== "boolean" || !Number.isSafeInteger(packet.version) ||
                packet.version <= 0) return null;
            return packet;
        }

        if (packet?.kind === "setting") {
            if (
                typeof packet.eventId !== "string" ||
                !packet.eventId ||
                packet.eventId.length > 80 ||
                !Number.isSafeInteger(packet.version) ||
                packet.version <= 0 ||
                typeof packet.value !== "string"
            ) {
                return null;
            }

            if (
                packet.field === "theme" &&
                Object.hasOwn(themes, packet.value)
            ) {
                return packet;
            }

            if (
                packet.field === "nickname" &&
                typeof packet.target === "string" &&
                packet.target &&
                packet.value.length <= 40 &&
                packet.value === packet.value.trim() &&
                !/[\r\n]/.test(packet.value)
            ) {
                return packet;
            }

            return null;
        }

        if (packet?.kind === "seen" && typeof packet.targetId === "string" && packet.targetId) {
            return { kind: "seen", targetId: packet.targetId };
        }

        if (
            packet?.kind === "recall" &&
            typeof packet.eventId === "string" && packet.eventId &&
            typeof packet.targetId === "string" && packet.targetId
        ) {
            return packet;
        }


        if (packet?.kind === "call") {
            if (typeof packet.messageId !== "string" || !packet.messageId || packet.messageId.length > 80 ||
                (packet.callKind !== "audio" && packet.callKind !== "video") ||
                !["completed", "missed", "declined", "cancelled"].includes(packet.outcome) ||
                !Number.isSafeInteger(packet.duration) || packet.duration < 0 || packet.duration > 86400) return null;
            return {
                kind: "call",
                messageId: packet.messageId,
                callKind: packet.callKind,
                outcome: packet.outcome,
                duration: packet.duration,
            };
        }

        if (packet?.kind === "attachment") {
            const attachment = packet.attachment;

            const isValidImage =
                attachment?.kind === "image" &&
                typeof attachment.url === "string" &&
                attachment.url.startsWith("https://") &&
                typeof attachment.name === "string" &&
                typeof attachment.mimeType === "string" &&
                attachment.mimeType.startsWith("image/") &&
                typeof attachment.size === "number" &&
                Number.isFinite(attachment.size) &&
                attachment.size >= 0;

            const isValidVoice =
                attachment?.kind === "voice" &&
                typeof attachment.url === "string" &&
                attachment.url.startsWith("https://") &&
                typeof attachment.name === "string" &&
                typeof attachment.mimeType === "string" &&
                attachment.mimeType.startsWith("audio/") &&
                typeof attachment.size === "number" &&
                Number.isFinite(attachment.size) &&
                attachment.size >= 0;

            const isValidFile =
                attachment?.kind === "file" &&
                typeof attachment.url === "string" &&
                attachment.url.startsWith("https://") &&
                typeof attachment.name === "string" &&
                attachment.name.trim().length > 0 &&
                typeof attachment.mimeType === "string" &&
                typeof attachment.size === "number" &&
                Number.isFinite(attachment.size) &&
                attachment.size >= 0;

            const isValidVideo =
                attachment?.kind === "video" &&
                typeof attachment.url === "string" &&
                attachment.url.startsWith("https://") &&
                typeof attachment.name === "string" &&
                typeof attachment.mimeType === "string" &&
                attachment.mimeType.startsWith("video/") &&
                typeof attachment.size === "number" &&
                Number.isFinite(attachment.size) &&
                attachment.size >= 0 &&
                (attachment.duration === undefined ||
                    (typeof attachment.duration === "number" &&
                        Number.isFinite(attachment.duration) &&
                        attachment.duration >= 0));

            if (
                typeof packet.messageId !== "string" ||
                !packet.messageId ||
                (!isValidImage && !isValidVoice && !isValidFile && !isValidVideo)
            ) {
                return null;
            }

            const reply = packet.replyTo;

            const replyTo =
                typeof reply?.author === "string" &&
                typeof reply.text === "string"
                    ? {
                        author: reply.author,
                        text: reply.text,
                        messageId:
                            typeof reply.messageId === "string"
                                ? reply.messageId
                                : undefined,
                    }
                    : undefined;

            return {
                ...packet,
                attachment,
                replyTo,
            };
        }


        if (typeof packet?.text !== "string") return null;

        if (
            packet.kind === "message" &&
            packet.format === "text" &&
            typeof packet.messageId === "string" &&
            packet.messageId
        ) {
            const reply = packet.replyTo;
            const replyTo =
                typeof reply?.author === "string" &&
                typeof reply.text === "string"
                    ? {
                        author: reply.author,
                        text: reply.text,
                        messageId:
                            typeof reply.messageId === "string"
                                ? reply.messageId
                                : undefined,
                    }
                    : undefined;

            return { ...packet, replyTo };
        }

        if (
            packet.kind === "edit" &&
            typeof packet.eventId === "string" &&
            packet.eventId &&
            typeof packet.targetId === "string" &&
            packet.targetId &&
            packet.text.trim()
        ) {
            return packet;
        }
    } catch {
    }

    return null;
}

export function resolveMessages(records: Message[]): DisplayMessage[] {
    const messages: DisplayMessage[] = [];
    const edits = new Map<string, string>();
    const recalls = new Set<string>();
    const recalledText = "Tin nhắn đã được gỡ";
    const receipts = new Set<string>();
    const processed = new Set<string>();

    for (const record of records) {
        const packet = decodeMessage(record.mes);

        if (!packet) {
            messages.push(record);
            continue;
        }

        if (packet.kind === "setting" || packet.kind === "block" || packet.kind === "friend") continue;

        if (packet.kind === "seen") {
            if (record.type === 0) receipts.add(JSON.stringify([record.to, record.name, packet.targetId]));
            continue;
        }

        const id =
            packet.kind === "edit" || packet.kind === "recall"
                ? packet.eventId
                : packet.messageId;
        const key = JSON.stringify([record.name, packet.kind, id]);

        if (processed.has(key)) continue;
        processed.add(key);

        if (packet.kind === "edit") {
            edits.set(JSON.stringify([record.name, packet.targetId]), packet.text);
        } else if (packet.kind === "recall") {
            recalls.add(JSON.stringify([record.name, packet.targetId]));
        } else if (packet.kind === "attachment") {
            messages.push({
                ...record,
                messageId: packet.messageId,
                attachment: packet.attachment,
                replyTo: packet.replyTo,
            });
        } else if (packet.kind === "call") {
            messages.push({
                ...record,
                messageId: packet.messageId,
                mes: callRecordText(packet),
                call: {
                    callKind: packet.callKind,
                    outcome: packet.outcome,
                    duration: packet.duration,
                },
            });
        } else {
            messages.push({
                ...record,
                messageId: packet.messageId,
                mes: packet.text,
                replyTo: packet.replyTo,
            });
        }
    }

    return messages.map(message => {
        const targetId = getEditTargetId(message);
        if (!targetId) return message;

        if (message.type === 0 && receipts.has(JSON.stringify([message.name, message.to, targetId]))) {
            message = { ...message, seenByRecipient: true };
        }
        const key = JSON.stringify([message.name, targetId]);
        if (recalls.has(key)) {
            return { ...message, mes: recalledText, recalled: true, replyTo: undefined, attachment: undefined, call: undefined };
        }

        const reply = message.replyTo;
        const replyTo = reply?.messageId && recalls.has(JSON.stringify([reply.author, reply.messageId]))
            ? { ...reply, text: recalledText }
            : reply;
        const editedText = edits.get(key);

        return editedText === undefined && replyTo === reply
            ? message
            : { ...message, mes: editedText ?? message.mes, edited: editedText !== undefined, replyTo };
    });
}
