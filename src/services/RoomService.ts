import { webSocketService } from "./WebSocketService";

export type CreatedRoom = {
    name: string;
};

export type RoomMember = { id: string; name: string; role?: "admin" | "member" };

export function readRoomMembers(value: unknown, owner?: unknown): RoomMember[] | null {
    if (!Array.isArray(value) || !value.every(member =>
        member && typeof member === "object" &&
        (typeof member.id === "string" || Number.isSafeInteger(member.id)) &&
        typeof member.name === "string" && member.name.trim()
    )) return null;
    return value.map(member => ({
        id: String(member.id),
        name: member.name,
        role: typeof owner === "string" && member.name === owner ? "admin" : "member",
    }));
}

class RoomService {
    private creating = false;
    private changingRoom = false;
    private joiningRooms = new Map<string, Promise<RoomMember[] | null>>();

    async createRoom(name: string): Promise<CreatedRoom> {
        const roomName = name.trim();

        if (!roomName) throw new Error("Vui lòng nhập tên nhóm");
        if (this.creating || this.changingRoom) throw new Error("Đang có yêu cầu quản lý phòng");

        this.creating = true;

        try {
            await webSocketService.waitUntilConnected();

            return await new Promise<CreatedRoom>((resolve, reject) => {
                let finished = false;
                let timeoutId: number | undefined;
                const unsubscribers: Array<() => void> = [];

                const finish = (error?: Error, room?: CreatedRoom) => {
                    if (finished) return;
                    finished = true;

                    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
                    unsubscribers.forEach(unsubscribe => unsubscribe());

                    if (error) reject(error);
                    else if (room) resolve(room);
                    else reject(new Error("Không nhận được thông tin phòng"));
                };

                timeoutId = window.setTimeout(() => {
                    finish(new Error("Server không phản hồi yêu cầu tạo nhóm"));
                }, 10000);

                unsubscribers.push(webSocketService.subscribe("CREATE_ROOM", response => {
                    if (response.status !== "success") {
                        finish(new Error(response.mes || "Tạo nhóm thất bại"));
                        return;
                    }

                    const data = response.data;

                    if (typeof data !== "object" || data === null ||
                        !("name" in data) || typeof data.name !== "string" || !data.name.trim()) {
                        finish(new Error("Dữ liệu phòng từ server không hợp lệ"));
                        return;
                    }

                    if (data.name.trim() !== roomName) return;
                    finish(undefined, { name: data.name });
                }));

                unsubscribers.push(webSocketService.subscribe("AUTH", response => {
                    if (response.status === "error") {
                        finish(new Error(response.mes || "Phiên đăng nhập không hợp lệ"));
                    }
                }));

                unsubscribers.push(webSocketService.subscribe("ACTION_NOT_EXIT", response => {
                    finish(new Error(response.mes || "Server không nhận diện được yêu cầu"));
                }));

                unsubscribers.push(webSocketService.subscribeConnection(status => {
                    if (status === "closed") {
                        finish(new Error("Mất kết nối WebSocket"));
                    }
                }));

                try {
                    webSocketService.send("CREATE_ROOM", { name: roomName });
                } catch (error) {
                    finish(error instanceof Error ? error : new Error("Không thể gửi CREATE_ROOM"));
                }
            });
        } finally {
            this.creating = false;
        }
    }

    async joinRoom(name: string): Promise<RoomMember[] | null> {
        const roomName = name.trim();

        const existingRequest = this.joiningRooms.get(roomName);

        if (existingRequest) {
            return existingRequest;
        }

        const request = this.changeRoom("JOIN_ROOM", roomName)
            .finally(() => {
                this.joiningRooms.delete(roomName);
            });

        this.joiningRooms.set(roomName, request);

        return request;
    }

    async outRoom(name: string): Promise<void> {
        await this.changeRoom("OUT_ROOM", name);
    }

    private async changeRoom(event: "JOIN_ROOM" | "OUT_ROOM", name: string): Promise<RoomMember[] | null> {
        const roomName = name.trim();

        if (!roomName) throw new Error("Vui lòng nhập tên phòng");
        if (this.creating || this.changingRoom) throw new Error("Đang có yêu cầu quản lý phòng");

        this.changingRoom = true;

        try {
            await webSocketService.waitUntilConnected();

            return await new Promise<RoomMember[] | null>((resolve, reject) => {
                let finished = false;
                const unsubscribers: Array<() => void> = [];

                const timeout = window.setTimeout(() => {
                    finish(new Error("Server không phản hồi yêu cầu"));
                }, 10000);

                function finish(error?: Error, members: RoomMember[] | null = null) {
                    if (finished) return;
                    finished = true;
                    window.clearTimeout(timeout);
                    unsubscribers.forEach(unsubscribe => unsubscribe());

                    if (error) reject(error);
                    else resolve(members);
                }

                unsubscribers.push(webSocketService.subscribe(event, response => {
                    if (response.status !== "success") {
                        finish(new Error(response.mes || "Thao tác với phòng thất bại"));
                        return;
                    }

                    if (event === "JOIN_ROOM") {
                        const data = response.data;

                        if (!data || typeof data !== "object" ||
                            !("name" in data) || typeof data.name !== "string") {
                            finish(new Error("Dữ liệu phòng từ server không hợp lệ"));
                            return;
                        }

                        if (data.name.trim() !== roomName) return;
                        const users = "userList" in data ? data.userList : "user" in data ? data.user : undefined;
                        finish(undefined, readRoomMembers(users, "own" in data ? data.own : undefined));
                        return;
                    }

                    finish();
                }));

                unsubscribers.push(webSocketService.subscribe("AUTH", response => {
                    if (response.status === "error") {
                        finish(new Error(response.mes || "Phiên đăng nhập không hợp lệ"));
                    }
                }));

                unsubscribers.push(webSocketService.subscribe("ACTION_NOT_EXIT", response => {
                    finish(new Error(response.mes || "Server không nhận diện được yêu cầu"));
                }));

                unsubscribers.push(webSocketService.subscribeConnection(status => {
                    if (status === "closed") finish(new Error("Mất kết nối WebSocket"));
                }));

                try {
                    webSocketService.send(event, { name: roomName });
                } catch (error) {
                    finish(error instanceof Error ? error : new Error("Không thể gửi yêu cầu"));
                }
            });
        } finally {
            this.changingRoom = false;
        }
    }
}

export const roomService = new RoomService();
