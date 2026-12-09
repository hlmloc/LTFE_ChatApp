import { useEffect, useRef, useState } from "react";

export type CallStatus = "outgoing" | "incoming" | "accepted";
export type VideoCallSession = {
    id: string;
    peer: string;
    status: CallStatus;
};

type SignalType = "invite" | "accept" | "reject" | "cancel" | "end";
type ConnectionStatus = "idle" | "connecting" | "connected" | "disconnected";

const CALL_TIMEOUT = 30000;

export function useVideoCall(username: string | null) {
    const socketRef = useRef<WebSocket | null>(null);
    const callRef = useRef<VideoCallSession | null>(null);
    const peersRef = useRef<string[]>([]);
    const registered = useRef(false);
    const callTimer = useRef<number | undefined>(undefined);
    const [call, setCall] = useState<VideoCallSession | null>(null);
    const [status, setStatus] = useState<ConnectionStatus>("idle");
    const [peers, setPeers] = useState<string[]>([]);
    const [notice, setNotice] = useState("");
    const [endpoint, setEndpoint] = useState(import.meta.env.VITE_SIGNALING_URL || "ws://localhost:3001");
    const [connectionVersion, setConnectionVersion] = useState(0);

    function updateCall(next: VideoCallSession | null) {
        window.clearTimeout(callTimer.current);
        callRef.current = next;
        setCall(next);
    }

    function send(type: SignalType, session: VideoCallSession) {
        const socket = socketRef.current;
        if (!registered.current || socket?.readyState !== WebSocket.OPEN) return false;
        try {
            socket.send(JSON.stringify({
                type: "signal",
                data: { type, callId: session.id, to: session.peer },
            }));
            return true;
        } catch {
            return false;
        }
    }

    function finish(message = "") {
        updateCall(null);
        if (message) setNotice(message);
    }

    function waitForAnswer(session: VideoCallSession) {
        updateCall(session);
        callTimer.current = window.setTimeout(() => {
            const current = callRef.current;
            if (current?.id !== session.id || current.status === "accepted") return;
            send(current.status === "outgoing" ? "cancel" : "reject", current);
            finish("Cuộc gọi không được trả lời.");
        }, CALL_TIMEOUT);
    }

    useEffect(() => {
        if (!username || !connectionVersion) return;
        let socket: WebSocket;
        let connectionTimer: number | undefined;
        let connectionError = "";
        try {
            const url = new URL(endpoint);
            if (!["ws:", "wss:"].includes(url.protocol)) throw new Error();
            socket = new WebSocket(url);
        } catch {
            setStatus("disconnected");
            setNotice("Địa chỉ kết nối không hợp lệ.");
            return;
        }

        socketRef.current = socket;
        setStatus("connecting");
        connectionTimer = window.setTimeout(() => {
            if (socketRef.current !== socket) return;
            connectionError = "Kết nối quá thời gian chờ.";
            socket.close();
        }, 8000);

        socket.onopen = () => {
            if (socketRef.current !== socket) return;
            socket.send(JSON.stringify({ type: "register", username }));
        };

        socket.onmessage = event => {
            if (socketRef.current !== socket) return;
            try {
                const message = JSON.parse(event.data);
                if (message?.type === "registered") {
                    registered.current = true;
                    window.clearTimeout(connectionTimer);
                    setStatus("connected");
                    return;
                }
                if (message?.type === "error" && typeof message.message === "string") {
                    if (!registered.current) connectionError = message.message;
                    else if (callRef.current?.id === message.callId) finish(message.message);
                    else if (!message.callId) setNotice(message.message);
                    return;
                }
                if (!registered.current) return;
                if (message?.type === "presence" && Array.isArray(message.users)) {
                    const users = message.users.filter((user: unknown): user is string =>
                        typeof user === "string" && user !== username
                    );
                    peersRef.current = users;
                    setPeers(users);
                    if (callRef.current && !users.includes(callRef.current.peer)) {
                        finish("Đối phương đã ngắt kết nối.");
                    }
                    return;
                }
                const data = message?.data;
                if (message?.type !== "signal" || data?.to !== username ||
                    typeof data.from !== "string" || !peersRef.current.includes(data.from) ||
                    typeof data.callId !== "string" || !data.callId) return;

                const current = callRef.current;
                if (data.type === "invite") {
                    if (current) {
                        if (current.id !== data.callId) {
                            send("reject", { id: data.callId, peer: data.from, status: "incoming" });
                        }
                        return;
                    }
                    setNotice("");
                    waitForAnswer({ id: data.callId, peer: data.from, status: "incoming" });
                    return;
                }
                if (!current || current.id !== data.callId || current.peer !== data.from) return;
                if (data.type === "accept" && current.status === "outgoing") {
                    updateCall({ ...current, status: "accepted" });
                } else if (data.type === "reject" && current.status === "outgoing") {
                    finish("Đối phương đã từ chối cuộc gọi.");
                } else if (data.type === "cancel" && current.status !== "outgoing") {
                    finish("Đối phương đã hủy cuộc gọi.");
                } else if (data.type === "end") {
                    finish("Cuộc gọi đã kết thúc.");
                }
            } catch {
                setNotice("Dữ liệu cuộc gọi không hợp lệ.");
            }
        };

        socket.onerror = () => {
            if (socketRef.current === socket) connectionError = "Không thể kết nối gọi video.";
        };

        socket.onclose = () => {
            if (socketRef.current !== socket) return;
            window.clearTimeout(connectionTimer);
            registered.current = false;
            socketRef.current = null;
            peersRef.current = [];
            setPeers([]);
            setStatus("disconnected");
            finish(connectionError || "Mất kết nối gọi video.");
        };

        return () => {
            window.clearTimeout(connectionTimer);
            window.clearTimeout(callTimer.current);
            registered.current = false;
            socketRef.current = null;
            callRef.current = null;
            peersRef.current = [];
            socket.close();
        };
    }, [username, endpoint, connectionVersion]);

    function connect(url: string) {
        if (callRef.current) return;
        setNotice("");
        setPeers([]);
        peersRef.current = [];
        setStatus("connecting");
        setEndpoint(url.trim());
        setConnectionVersion(version => version + 1);
    }

    function disconnect() {
        if (callRef.current) return;
        const socket = socketRef.current;
        socketRef.current = null;
        registered.current = false;
        peersRef.current = [];
        socket?.close();
        setConnectionVersion(0);
        setPeers([]);
        setStatus("disconnected");
        setNotice("");
    }

    function invite(peer: string) {
        if (callRef.current) {
            setNotice("Bạn đang có cuộc gọi.");
            return;
        }
        if (!registered.current) {
            setNotice("Hãy kết nối gọi video trong menu tài khoản.");
            return;
        }
        if (!peersRef.current.includes(peer)) {
            setNotice("Người nhận chưa sẵn sàng gọi video.");
            return;
        }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")).join("");
        const session: VideoCallSession = { id, peer, status: "outgoing" };
        if (!send("invite", session)) {
            setNotice("Không thể gửi cuộc gọi.");
            return;
        }
        setNotice("");
        waitForAnswer(session);
    }

    function accept() {
        const current = callRef.current;
        if (current?.status !== "incoming") return;
        if (send("accept", current)) updateCall({ ...current, status: "accepted" });
        else finish("Không thể chấp nhận cuộc gọi.");
    }

    function closeCall() {
        const current = callRef.current;
        if (!current) return;
        send(current.status === "incoming" ? "reject" : current.status === "outgoing" ? "cancel" : "end", current);
        finish();
    }

    return { call, status, peers, endpoint, notice, clearNotice: () => setNotice(""), connect, disconnect, invite, accept, closeCall };
}
