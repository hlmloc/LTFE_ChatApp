import { useEffect, useRef } from "react";
import { Mic, PhoneOff, UserRound, Video, X } from "lucide-react";
import "./VideoCall.css";

type VideoCallProps = {
    peerName: string;
    onClose: () => void;
};

export default function VideoCall({ peerName, onClose }: VideoCallProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (!dialog.open) dialog.showModal();
        return () => {
            if (dialog.open) dialog.close();
        };
    }, []);

    return (
        <dialog
            ref={dialogRef}
            className="video-call"
            aria-label="Chuẩn bị cuộc gọi video"
            onCancel={event => {
                event.preventDefault();
                onClose();
            }}
        >
            <header className="video-call__header">
                <div className="video-call__title">
                    <Video size={20} aria-hidden="true" />
                    <span>Video Call</span>
                </div>
                <button type="button" className="video-call__close" aria-label="Đóng" onClick={onClose}>
                    <X size={22} />
                </button>
            </header>
            <div className="video-call__stage">
                <div className="video-call__avatar"><UserRound size={38} aria-hidden="true" /></div>
                <h2>{peerName}</h2>
                <p>Chuẩn bị cuộc gọi...</p>

            </div>
            <div className="video-call__controls">
                <button type="button" className="video-call__control" disabled aria-label="Microphone chưa khả dụng" title="Microphone chưa khả dụng">
                    <Mic size={22} />
                </button>
                <button type="button" className="video-call__control" disabled aria-label="Camera chưa khả dụng" title="Camera chưa khả dụng">
                    <Video size={22} />
                </button>
                <button type="button" className="video-call__control video-call__end" aria-label="Hủy cuộc gọi" title="Hủy cuộc gọi" onClick={onClose}>
                    <PhoneOff size={22} />
                </button>
            </div>
        </dialog>
    );
}
