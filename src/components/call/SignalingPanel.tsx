import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import "./VideoCall.css";

type SignalingPanelProps = {
    endpoint: string;
    status: "idle" | "connecting" | "connected" | "disconnected";
    peers: string[];
    notice: string;
    onConnect: (url: string) => void;
    onDisconnect: () => void;
    onClose: () => void;
};

export default function SignalingPanel({ endpoint, status, peers, notice, onConnect, onDisconnect, onClose }: SignalingPanelProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [url, setUrl] = useState(endpoint);
    const active = status === "connecting" || status === "connected";

    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => { if (dialog?.open) dialog.close(); };
    }, []);

    return (
        <dialog ref={dialogRef} className="video-call video-call--settings" aria-label="Kết nối gọi video"
                onCancel={event => { event.preventDefault(); onClose(); }}>
            <header className="video-call__header">
                <span className="video-call__title">Kết nối gọi video</span>
                <button type="button" className="video-call__close" aria-label="Đóng" onClick={onClose}>
                    <X size={22} />
                </button>
            </header>
            <form className="video-call__signaling" onSubmit={event => {
                event.preventDefault();
                if (!active && url.trim()) onConnect(url);
            }}>
                <label>
                    Địa chỉ máy chủ
                    <input value={url} disabled={active} onChange={event => setUrl(event.target.value)} required />
                </label>
                <p role="status">
                    {status === "connected" ? "Đã kết nối" : status === "connecting" ? "Đang kết nối..." : "Chưa kết nối"}
                </p>
                {status === "connected" && (
                    <p>{peers.length ? `Sẵn sàng: ${peers.join(", ")}` : "Chưa có người dùng khác."}</p>
                )}
                {notice && <p className="video-call__error" role="alert">{notice}</p>}
                <div className="video-call__signaling-actions">
                    {active ? (
                        <button type="button" className="video-call__start" onClick={onDisconnect}>Ngắt kết nối</button>
                    ) : (
                        <button type="submit" className="video-call__start" disabled={!url.trim()}>Kết nối</button>
                    )}
                </div>
            </form>
        </dialog>
    );
}
