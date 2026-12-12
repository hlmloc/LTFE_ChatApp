import { webSocketService } from "./WebSocketService";
import { readRoomMembers, type RoomMember } from "./RoomService";
import type { ChatResponse } from "./WebSocketService";
import type { Message } from "../types/message";
import { encodeMessage, type ReplyTarget , type ImageAttachment, type VoiceAttachment, type FileAttachment, type CallRecord, type VideoAttachment, } from "../data/messageProtocol";

import { createMessageId } from "../data/messageProtocol";
import { isFriend } from "../data/friends";
import { blockedSince } from "../data/blockedUsers";

export { createMessageId };

function sendChat(username: string, type: "people" | "room", to: string, mes: string) {
    if (type === "people" && blockedSince(username, to)) {
        throw new Error("Không thể gửi tin nhắn khi cuộc trò chuyện đang bị chặn.");
    }
    if (type === "people" && !isFriend(username, to)) {
        throw new Error("Bạn cần kết bạn trước khi nhắn tin.");
    }
    webSocketService.send("SEND_CHAT", { type, to, mes });
}

interface PendingRequest {
    key: string;
    name: string;
    page: number;
    resolve: (messages: Message[]) => void;
    reject: (error: Error) => void;
}

class MessageService {
    private requestQueue: PendingRequest[] = [];
    private isProcessing = false;

    private pendingRequests = new Map<string, Promise<Message[]>>();

    getPeopleChatMessages(
        name: string,
        page: number = 1
    ): Promise<Message[]> {
        const key = `${name}-${page}`;

        const existingRequest = this.pendingRequests.get(key);

        if (existingRequest) {
            return existingRequest;
        }

        const request = new Promise<Message[]>((resolve, reject) => {
            this.requestQueue.push({
                key,
                name,
                page,
                resolve,
                reject,
            });
        });

        this.pendingRequests.set(key, request);

        void this.processQueue();

        return request;
    }

    private roomQueues = new Map<string, Promise<Message[]>>();

    getRoomChatMessages(name: string, page = 1, onMembers?: (members: RoomMember[]) => void): Promise<Message[]> {
        const previous = this.roomQueues.get(name);

        const request = previous
            ? previous.catch(() => []).then(() => this.fetchRoomPage(name, page, onMembers))
            : this.fetchRoomPage(name, page, onMembers);

        this.roomQueues.set(name, request);

        const cleanup = () => {
            if (this.roomQueues.get(name) === request) {
                this.roomQueues.delete(name);
            }
        };

        void request.then(cleanup, cleanup);
        return request;
    }

    async getChatHistory(
        name: string,
        type: "direct" | "group",
        isActive: () => boolean,
        onRoomMembers?: (members: RoomMember[]) => void,
    ): Promise<Message[]> {
        const newestFirst: Message[] = [];
        const ids = new Set<number>();
        const pages = new Set<string>();

        for (let page = 1; isActive(); page++) {
            const rows = type === "direct"
                ? await this.getPeopleChatMessages(name, page)
                : await this.getRoomChatMessages(name, page, page === 1 ? onRoomMembers : undefined);

            if (!isActive() || rows.length === 0) break;

            const signature = JSON.stringify(
                rows.map(row =>
                    row.id > 0
                        ? row.id
                        : [row.name, row.to, row.createAt, row.mes]
                )
            );
            if (pages.has(signature)) break;
            pages.add(signature);

            for (const row of rows) {
                if (row.id > 0) {
                    if (ids.has(row.id)) continue;
                    ids.add(row.id);
                }

                newestFirst.push(row);
            }
        }
        return newestFirst.reverse();
    }

    private fetchRoomPage(
        name: string,
        page: number = 1,
        onMembers?: (members: RoomMember[]) => void,
    ): Promise<Message[]> {
        return new Promise((resolve, reject) => {
            let finished = false;
            let unsubscribe = () => {
            };

            const timeout = setTimeout(() => {
                finish(undefined, new Error("Hết thời gian chờ server"));
            }, 15000);

            const finish = (
                messages?: Message[],
                error?: Error
            ) => {
                if (finished) return;
                finished = true;

                unsubscribe();
                clearTimeout(timeout);

                if (error) {
                    reject(error);
                } else {
                    resolve(messages ?? []);
                }
            };

            unsubscribe = webSocketService.subscribe(
                "GET_ROOM_CHAT_MES",
                (response: ChatResponse) => {
                    if (response.status !== "success") {
                        finish(
                            undefined,
                            new Error(response.mes || "Không thể lấy tin nhắn nhóm")
                        );
                        return;
                    }
                    const data = response.data;

                    if (
                        !data ||
                        typeof data !== "object" ||
                        !("name" in data) ||
                        typeof data.name !== "string"
                    ) {
                        finish(
                            undefined,
                            new Error("Dữ liệu phòng từ server không hợp lệ")
                        );
                        return;
                    }

                    if (data.name !== name) {
                        return;
                    }

                    const messages = "chatData" in data && Array.isArray(data.chatData)
                        ? data.chatData
                        : "chatMess" in data ? data.chatMess : undefined;
                    if (!Array.isArray(messages)) {
                        finish(
                            undefined,
                            new Error("Dữ liệu tin nhắn nhóm không hợp lệ")
                        );
                        return;
                    }

                    const users = "userList" in data ? data.userList : "user" in data ? data.user : undefined;
                    const members = readRoomMembers(users, "own" in data ? data.own : undefined);
                    if (page === 1 && members) onMembers?.(members);

                    finish(messages as Message[]);
                }
            );

            webSocketService.waitUntilConnected()
                .then(() => {
                    webSocketService.send("GET_ROOM_CHAT_MES", {
                        name,
                        page,
                    });
                })
                .catch((error) => {
                    finish(
                        undefined,
                        error instanceof Error
                            ? error
                            : new Error("Không thể lấy lịch sử chat nhóm")
                    );
                });
        });
    }

    private async sendMessage(
        to: string,
        mes: string,
        myUsername: string,
        chatType: "people" | "room",
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        const content = mes.trim();

        if (!content) {
            throw new Error("Tin nhắn không được để trống");
        }

        if (!to.trim()) {
            throw new Error("Không tìm thấy người nhận hoặc nhóm");
        }

        const wireMes = encodeMessage({
            kind: "message",
            messageId: createMessageId(),
            format: "text",
            text: content,
            replyTo,
        });

        await webSocketService.waitUntilConnected();
        sendChat(myUsername, chatType, to, wireMes);

        return {
            id: -Date.now(),
            name: myUsername,
            to,
            mes: wireMes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }

    sendPeopleMessage(
        to: string,
        mes: string,
        myUsername: string,
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        return this.sendMessage(to, mes, myUsername, "people", replyTo);
    }

    async sendCallRecord(to: string, username: string, record: CallRecord): Promise<Message> {
        const mes = encodeMessage({ kind: "call", messageId: createMessageId(), ...record });
        await webSocketService.waitUntilConnected();
        sendChat(username, "people", to, mes);
        return {
            id: -Date.now(),
            name: username,
            to,
            mes,
            createAt: new Date().toISOString(),
            type: 0,
        };
    }

    sendRoomMessage(
        to: string,
        mes: string,
        myUsername: string,
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        return this.sendMessage(to, mes, myUsername, "room", replyTo);
    }


    async sendImageMessage(
        to: string,
        image: Omit<ImageAttachment, "kind">,
        myUsername: string,
        chatType: "people" | "room",
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        if (!to.trim()) {
            throw new Error("Không tìm thấy người nhận hoặc nhóm");
        }

        const wireMes = encodeMessage({
            kind: "attachment",
            messageId: createMessageId(),
            attachment: {
                kind: "image",
                ...image,
            },
            replyTo,
        });

        await webSocketService.waitUntilConnected();
        sendChat(myUsername, chatType, to, wireMes);

        return {
            id: -Date.now(),
            name: myUsername,
            to,
            mes: wireMes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }

    async sendVoiceMessage(
        to: string,
        voice: Omit<VoiceAttachment, "kind">,
        myUsername: string,
        chatType: "people" | "room",
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        if (!to.trim()) {
            throw new Error("Không tìm thấy người nhận hoặc nhóm");
        }

        const wireMes = encodeMessage({
            kind: "attachment",
            messageId: createMessageId(),
            attachment: {
                kind: "voice",
                ...voice,
            },
            replyTo,
        });

        await webSocketService.waitUntilConnected();
        sendChat(myUsername, chatType, to, wireMes);

        return {
            id: -Date.now(),
            name: myUsername,
            to,
            mes: wireMes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }
    async sendFileMessage(
        to: string,
        file: Omit<FileAttachment, "kind">,
        myUsername: string,
        chatType: "people" | "room",
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        if (!to.trim()) {
            throw new Error("Không tìm thấy người nhận hoặc nhóm");
        }

        const wireMes = encodeMessage({
            kind: "attachment",
            messageId: createMessageId(),
            attachment: {
                kind: "file",
                ...file,
            },
            replyTo,
        });

        await webSocketService.waitUntilConnected();
        sendChat(myUsername, chatType, to, wireMes);

        return {
            id: -Date.now(),
            name: myUsername,
            to,
            mes: wireMes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }
    async sendVideoMessage(
        to: string,
        video: Omit<VideoAttachment, "kind">,
        myUsername: string,
        chatType: "people" | "room",
        replyTo?: ReplyTarget,
    ): Promise<Message> {
        if (!to.trim()) {
            throw new Error("Không tìm thấy người nhận hoặc nhóm");
        }

        const wireMes = encodeMessage({
            kind: "attachment",
            messageId: createMessageId(),
            attachment: {
                kind: "video",
                ...video,
            },
            replyTo,
        });

        await webSocketService.waitUntilConnected();
        sendChat(myUsername, chatType, to, wireMes);

        return {
            id: -Date.now(),
            name: myUsername,
            to,
            mes: wireMes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }
    sendEdit(
        to: string,
        chatType: "people" | "room",
        username: string,
        targetId: string,
        text: string,
    ): Message {
        return this.sendAction(to, chatType, username, {
            kind: "edit",
            eventId: createMessageId(),
            targetId,
            text,
        });
    }

    sendSeen(to: string, username: string, targetId: string): Message {
        return this.sendAction(to, "people", username, { kind: "seen", targetId });
    }

    sendRecall(
        to: string,
        chatType: "people" | "room",
        username: string,
        targetId: string,
    ): Message {
        return this.sendAction(to, chatType, username, {
            kind: "recall",
            eventId: createMessageId(),
            targetId,
        });
    }

    sendSetting(
        to: string,
        type: "direct" | "group",
        user: string,
        packet: import("../data/messageProtocol").SettingPacket
    ): Message {
        return this.sendAction(
            to,
            type === "direct" ? "people" : "room",
            user,
            packet
        );
    }

    private sendAction(
        to: string,
        chatType: "people" | "room",
        username: string,
        packet: Parameters<typeof encodeMessage>[0],
    ): Message {
        const mes = encodeMessage(packet);
        sendChat(username, chatType, to, mes);

        return {
            id: Date.now(),
            name: username,
            to,
            mes,
            createAt: new Date().toISOString(),
            type: chatType === "people" ? 0 : 1,
        };
    }

    private async processQueue(): Promise<void> {
        if (this.isProcessing || this.requestQueue.length === 0) {
            return;
        }

        this.isProcessing = true;

        const request = this.requestQueue.shift()!;

        let unsubscribe = () => {
        };
        let timeout: ReturnType<typeof setTimeout>;
        let finished = false;

        const finish = (
            messages?: Message[],
            error?: Error
        ) => {
            if (finished) return;
            finished = true;

            unsubscribe();
            clearTimeout(timeout);

            this.pendingRequests.delete(request.key);
            this.isProcessing = false;

            if (error) {
                request.reject(error);
            } else {
                request.resolve(messages ?? []);
            }

            void this.processQueue();
        };

        unsubscribe = webSocketService.subscribe(
            "GET_PEOPLE_CHAT_MES",
            (response: ChatResponse) => {
                if (response.status === "success") {
                    if (Array.isArray(response.data)) {
                        finish(response.data as Message[]);
                    } else {
                        finish(
                            undefined,
                            new Error("Dữ liệu tin nhắn không hợp lệ")
                        );
                    }
                } else {
                    finish(
                        undefined,
                        new Error(response.mes || "Không thể lấy tin nhắn")
                    );
                }
            }
        );

        timeout = setTimeout(() => {
            finish(undefined, new Error("Hết thời gian chờ server"));
        }, 15000);

        try {
            await webSocketService.waitUntilConnected();

            webSocketService.send("GET_PEOPLE_CHAT_MES", {
                name: request.name,
                page: request.page,
            });
        } catch (error) {
            finish(
                undefined,
                error instanceof Error
                    ? error
                    : new Error("Không thể lấy lịch sử tin nhắn")
            );
        }
    }
}

export const messageService = new MessageService();
