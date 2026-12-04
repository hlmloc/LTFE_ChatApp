import { useEffect, useRef, useState } from "react";

type Status = "idle" | "connecting" | "connected" | "disconnected";

export default function SignalingPanel() {
    const socketRef = useRef<WebSocket | null>(null);
    const timerRef = useRef<number | undefined>(undefined);
    const [url, setUrl] = useState(import.meta.env.VITE_SIGNALING_URL || "ws://localhost:3001");
    const [status, setStatus] = useState<Status>("idle");
    const [peers, setPeers] = useState(0);
    const [feedback, setFeedback] = useState("");
    const [received, setReceived] = useState(0);

    function disconnect() {
        window.clearTimeout(timerRef.current);
        const socket = socketRef.current;
        socketRef.current = null;
        socket?.close();
        setStatus("disconnected");
        setPeers(0);
        setReceived(0);
    }

    useEffect(() => () => {
        window.clearTimeout(timerRef.current);
        const socket = socketRef.current;
        socketRef.current = null;
        socket?.close();
    }, []);

    function connect() {
        if (socketRef.current) return;
        setFeedback("");
        let socket: WebSocket;
        try {
            const endpoint = new URL(url.trim());
            if (!["ws:", "wss:"].includes(endpoint.protocol)) throw new Error();
            socket = new WebSocket(endpoint);
        } catch {
            setFeedback("Địa chỉ WebSocket không hợp lệ hoặc không được trình duyệt cho phép.");
            return;
        }
        socketRef.current = socket;
        setStatus("connecting");
        setPeers(0);
        setReceived(0);
        timerRef.current = window.setTimeout(() => {
            if (socketRef.current !== socket) return;
            disconnect();
            setFeedback("Kết nối quá thời gian chờ.");
        }, 8000);
        socket.onopen = () => {
            if (socketRef.current !== socket) return;
            window.clearTimeout(timerRef.current);
            setStatus("connected");
        };
        socket.onmessage = event => {
            if (socketRef.current !== socket) return;
            try {
                const message = JSON.parse(event.data);
                if (message?.type === "presence" && [1, 2].includes(message.peers)) {
                    setPeers(message.peers);
                } else if (message?.type === "signal" && message.data?.type === "test") {
                    setReceived(value => value + 1);
                } else if (message?.type === "error" && typeof message.message === "string") {
                    setFeedback(message.message);
                }
            } catch {
                setFeedback("Phản hồi signaling không hợp lệ.");
            }
        };
        socket.onerror = () => {
            if (socketRef.current === socket) setFeedback("Không thể kết nối signaling server.");
        };
        socket.onclose = event => {
            if (socketRef.current !== socket) return;
            window.clearTimeout(timerRef.current);
            socketRef.current = null;
            setStatus("disconnected");
            setPeers(0);
            if (event.code === 1008) setFeedback("Phòng demo đã đủ hai client.");
        };
    }

    function sendTest() {
        const socket = socketRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN || peers !== 2) return;
        try {
            socket.send(JSON.stringify({ type: "signal", data: { type: "test" } }));
            setFeedback("Đã gửi tín hiệu thử.");
        } catch {
            setFeedback("Không thể gửi tín hiệu thử.");
        }
    }

    const active = status === "connecting" || status === "connected";
    return (
        <details className="video-call__signaling">
            <summary>Kiểm tra signaling (LAN demo)</summary>
            <label>
                Địa chỉ signaling server
                <input type="url" value={url} disabled={active} onChange={event => setUrl(event.target.value)} />
            </label>
            <div className="video-call__signaling-actions">
                <button type="button" className="video-call__start" onClick={active ? disconnect : connect}>
                    {active ? "Ngắt kết nối" : "Kết nối thử"}
                </button>
                <button type="button" className="video-call__start" disabled={status !== "connected" || peers !== 2} onClick={sendTest}>Gửi tín hiệu thử</button>
            </div>
            <p role="status">{status === "connected" ? `Đã kết nối signaling · ${peers}/2 client` : status === "connecting" ? "Đang kết nối..." : "Chưa kết nối signaling"}</p>
            <p>Tín hiệu thử đã nhận: {received}</p>
            {feedback && <p role="status">{feedback}</p>}
        </details>
    );
}
