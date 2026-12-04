import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, UserRound, Video, VideoOff, X } from "lucide-react";
import SignalingPanel from "./SignalingPanel";
import "./VideoCall.css";

type VideoCallProps = {
    peerName: string;
    onClose: () => void;
};

function mediaErrorMessage(error: unknown): string {
    if (error instanceof DOMException) {
        if (error.name === "NotAllowedError") return "Bạn chưa cấp quyền camera hoặc microphone. Hãy kiểm tra quyền trong trình duyệt.";
        if (error.name === "NotFoundError") return "Không tìm thấy camera hoặc microphone.";
        if (error.name === "NotReadableError") return "Không thể truy cập thiết bị. Hãy kiểm tra ứng dụng khác đang sử dụng camera hoặc microphone.";
    }
    return "Không thể mở camera và microphone. Vui lòng thử lại.";
}

export default function VideoCall({ peerName, onClose }: VideoCallProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const requestVersion = useRef(0);
    const [stream, setStream] = useState<MediaStream | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [micEnabled, setMicEnabled] = useState(true);
    const [cameraEnabled, setCameraEnabled] = useState(true);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
        return () => {
            requestVersion.current += 1;
            streamRef.current?.getTracks().forEach(track => track.stop());
            streamRef.current = null;
            if (dialog?.open) dialog.close();
        };
    }, []);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        return () => { video.srcObject = null; };
    }, [stream]);

    async function startMedia() {
        if (loading || streamRef.current) return;
        setError("");
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
            setError("Camera và microphone cần localhost hoặc HTTPS trên trình duyệt hỗ trợ.");
            return;
        }
        const version = ++requestVersion.current;
        setLoading(true);
        try {
            const localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            if (version !== requestVersion.current) {
                localStream.getTracks().forEach(track => track.stop());
                return;
            }
            streamRef.current = localStream;
            setStream(localStream);
            setMicEnabled(true);
            setCameraEnabled(true);
        } catch (error) {
            if (version === requestVersion.current) setError(mediaErrorMessage(error));
        } finally {
            if (version === requestVersion.current) setLoading(false);
        }
    }

    function toggleMic() {
        if (!streamRef.current) return;
        const enabled = !micEnabled;
        streamRef.current.getAudioTracks().forEach(track => { track.enabled = enabled; });
        setMicEnabled(enabled);
    }

    function toggleCamera() {
        if (!streamRef.current) return;
        const enabled = !cameraEnabled;
        streamRef.current.getVideoTracks().forEach(track => { track.enabled = enabled; });
        setCameraEnabled(enabled);
    }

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
                <h2>{peerName}</h2>
                <p>Chuẩn bị cuộc gọi...</p>
                {stream && (
                    <video ref={videoRef} className="video-call__preview" autoPlay muted playsInline hidden={!cameraEnabled} aria-label="Camera của bạn" />
                )}
                {(!stream || !cameraEnabled) && (
                    <div className="video-call__avatar"><UserRound size={38} aria-hidden="true" /></div>
                )}
                {!stream && (
                    <button type="button" className="video-call__start" disabled={loading} onClick={() => void startMedia()}>
                        {loading ? "Đang chờ quyền thiết bị..." : "Bật camera và microphone"}
                    </button>
                )}
                {error && <p className="video-call__error" role="alert">{error}</p>}
            </div>
            <SignalingPanel />
            <div className="video-call__controls">
                <button type="button" className={`video-call__control${!micEnabled ? " video-call__control--off" : ""}`} disabled={!stream} aria-label={micEnabled ? "Tắt microphone" : "Bật microphone"} title={micEnabled ? "Tắt microphone" : "Bật microphone"} onClick={toggleMic}>
                    {micEnabled ? <Mic size={22} /> : <MicOff size={22} />}
                </button>
                <button type="button" className={`video-call__control${!cameraEnabled ? " video-call__control--off" : ""}`} disabled={!stream} aria-label={cameraEnabled ? "Tắt camera" : "Bật camera"} title={cameraEnabled ? "Tắt camera" : "Bật camera"} onClick={toggleCamera}>
                    {cameraEnabled ? <Video size={22} /> : <VideoOff size={22} />}
                </button>
                <button type="button" className="video-call__control video-call__end" aria-label="Hủy cuộc gọi" title="Hủy cuộc gọi" onClick={onClose}>
                    <PhoneOff size={22} />
                </button>
            </div>
        </dialog>
    );
}
