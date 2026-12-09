import { WebSocket, WebSocketServer } from "ws";

const host = process.env.SIGNALING_HOST || "127.0.0.1";
const port = Number(process.env.SIGNALING_PORT || 3001);
const server = new WebSocketServer({ host, port, maxPayload: 64 * 1024 });
const clients = new Map();
const alive = new Set();
const signalTypes = new Set(["invite", "accept", "reject", "cancel", "end"]);

function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
}

function updatePresence() {
    const users = [...clients.values()].filter(Boolean);
    for (const [client, username] of clients) {
        if (username) send(client, { type: "presence", users });
    }
}

server.on("connection", socket => {
    socket.on("error", error => console.warn("Client error:", error.message));
    if (clients.size >= 2) {
        send(socket, { type: "error", message: "Phòng gọi đã đủ hai người." });
        socket.close(1008, "Room full");
        return;
    }

    clients.set(socket, null);
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    const registrationTimer = setTimeout(() => socket.close(1008, "Registration timeout"), 8000);

    socket.on("message", (raw, isBinary) => {
        let message;
        try {
            if (isBinary) throw new Error();
            message = JSON.parse(raw.toString());
        } catch {
            send(socket, { type: "error", message: "Dữ liệu không hợp lệ." });
            return;
        }

        const username = clients.get(socket);
        if (!username && message?.type === "register") {
            const name = message.username;
            if (typeof name !== "string" || !/^[a-zA-Z0-9_]+$/.test(name) || [...clients.values()].includes(name)) {
                send(socket, { type: "error", message: "Không thể đăng ký tài khoản gọi video." });
                socket.close(1008, "Invalid registration");
                return;
            }
            clearTimeout(registrationTimer);
            clients.set(socket, name);
            send(socket, { type: "registered" });
            updatePresence();
            return;
        }

        const data = message?.data;
        if (!username || message?.type !== "signal" || !data ||
            !signalTypes.has(data.type) || typeof data.callId !== "string" ||
            !data.callId || data.callId.length > 100 ||
            typeof data.to !== "string" || data.to === username) {
            send(socket, { type: "error", message: "Dữ liệu cuộc gọi không hợp lệ." });
            return;
        }

        const target = [...clients].find(([client, name]) =>
            name === data.to && client.readyState === WebSocket.OPEN
        );
        if (!target) {
            send(socket, { type: "error", message: "Người nhận chưa sẵn sàng.", callId: data.callId });
            return;
        }

        send(target[0], {
            type: "signal",
            data: { type: data.type, callId: data.callId, from: username, to: data.to },
        });
    });

    socket.on("close", () => {
        clearTimeout(registrationTimer);
        clients.delete(socket);
        alive.delete(socket);
        updatePresence();
    });
});

const heartbeat = setInterval(() => {
    for (const socket of clients.keys()) {
        if (!alive.delete(socket)) {
            socket.terminate();
        } else if (socket.readyState === WebSocket.OPEN) {
            socket.ping();
        }
    }
}, 15000);

server.on("close", () => clearInterval(heartbeat));
server.on("listening", () => console.log(`EchoChat signaling: ws://${host}:${port}`));
server.on("error", error => {
    console.error("Signaling server error:", error.message);
    process.exitCode = 1;
});
