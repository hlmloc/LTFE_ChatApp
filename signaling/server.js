import { WebSocket, WebSocketServer } from "ws";

const host = process.env.SIGNALING_HOST || "127.0.0.1";
const port = Number(process.env.SIGNALING_PORT || 3001);
const server = new WebSocketServer({ host, port, maxPayload: 64 * 1024 });
const clients = new Set();

function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
}

function updatePresence() {
    for (const client of clients) {
        send(client, { type: "presence", peers: clients.size });
    }
}

server.on("connection", socket => {
    socket.on("error", error => console.warn("Client error:", error.message));
    if (clients.size >= 2) {
        send(socket, { type: "error", message: "Phòng demo đã đủ hai client." });
        socket.close(1008, "Room full");
        return;
    }

    clients.add(socket);
    updatePresence();
    socket.on("message", (raw, isBinary) => {
        let message;
        try {
            if (isBinary) throw new Error();
            message = JSON.parse(raw.toString());
            if (message?.type !== "signal" || !message.data || typeof message.data !== "object" || Array.isArray(message.data)) {
                throw new Error();
            }
        } catch {
            send(socket, { type: "error", message: "Dữ liệu signaling không hợp lệ." });
            return;
        }
        if (clients.size !== 2) {
            send(socket, { type: "error", message: "Chưa có client thứ hai." });
            return;
        }
        for (const client of clients) {
            if (client !== socket) send(client, { type: "signal", data: message.data });
        }
    });
    socket.on("close", () => {
        clients.delete(socket);
        updatePresence();
    });
});

server.on("listening", () => console.log(`EchoChat signaling: ws://${host}:${port}`));
server.on("error", error => {
    console.error("Signaling server error:", error.message);
    process.exitCode = 1;
});
