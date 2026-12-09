import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, UserRound, Video, VideoOff, X } from "lucide-react";
import type { CallStatus, MediaStatus, DeviceStatus, RemoteDevices } from "../../hooks/useVideoCall";
import "./VideoCall.css";

type VideoCallProps = {
    peerName: string;
    status: CallStatus;
    mediaStatus: MediaStatus;
    connectedAt: number | null;
    remoteDevices: RemoteDevices;
    localStream: MediaStream | null;
    remoteStream: MediaStream | null;
    devices: Record<"audio" | "video", DeviceStatus>;
    deviceNotice: string;
    onToggleDevice: (kind: "audio" | "video") => void;
    onAccept: () => void;
    onClose: () => void;
};

export default function VideoCall({ peerName, status, mediaStatus, connectedAt, remoteDevices, localStream, remoteStream, devices, deviceNotice, onToggleDevice, onAccept, onClose }: VideoCallProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const localRef = useRef<HTMLVideoElement>(null);
    const remoteRef = useRef<HTMLVideoElement>(null);
    const micEnabled = devices.audio === "on";
    const cameraEnabled = devices.video === "on";
    const [playbackBlocked, setPlaybackBlocked] = useState(false);
    const [elapsed, setElapsed] = useState(0);

    useEffect(() => {
        if (connectedAt === null) return;
        const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)));
        update();
        const timer = window.setInterval(update, 1000);
        return () => window.clearInterval(timer);
    }, [connectedAt]);

    const duration = [Math.floor(elapsed / 3600), Math.floor(elapsed / 60) % 60, elapsed % 60]
        .slice(elapsed >= 3600 ? 0 : 1).map(value => String(value).padStart(2, "0")).join(":");
    const remoteCameraOff = remoteDevices.video === false;


    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
        return () => { if (dialog?.open) dialog.close(); };
    }, []);

    useEffect(() => {
        const video = localRef.current;
        if (!video) return;
        video.srcObject = localStream;
        return () => { video.srcObject = null; };
    }, [localStream]);

    useEffect(() => {
        const video = remoteRef.current;
        if (!video) return;
        let active = true;
        video.srcObject = remoteStream;
        if (remoteStream) void video.play().then(() => {
            if (active) setPlaybackBlocked(false);
        }).catch(() => {
            if (active) setPlaybackBlocked(true);
        });
        return () => { active = false; video.srcObject = null; };
    }, [remoteStream]);

    const statusText = status === "incoming" ? "Cuộc gọi đến" : status === "outgoing" ? "Đang gọi..." :
        mediaStatus === "connected" ? "Đã kết nối" : mediaStatus === "disconnected" ? "Đang kết nối lại..." : "Đang kết nối...";

    return (
        <dialog
            ref={dialogRef}
            className="video-call"
            aria-label="Cuộc gọi video"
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
                <div className="video-call__status">
                    <p role="status">{statusText}</p>
                    {connectedAt !== null && <time className="video-call__duration">{duration}</time>}
                </div>
                {deviceNotice && <p role="alert">{deviceNotice}</p>}
                <div className="video-call__media">
                    <video ref={remoteRef} className={`video-call__remote${remoteCameraOff ? " video-call__remote--off" : ""}`} autoPlay playsInline hidden={!remoteStream} aria-label="Camera đối phương" />
                    {(!remoteStream || remoteCameraOff) && <div className="video-call__avatar"><UserRound size={38} aria-hidden="true" /></div>}
                    {status === "accepted" && (remoteDevices.audio !== null || remoteDevices.video !== null) && (
                        <div className="video-call__peer-devices">
                            {remoteDevices.audio !== null && <span aria-label={remoteDevices.audio ? "Đối phương bật microphone" : "Đối phương tắt microphone"} title={remoteDevices.audio ? "Đối phương bật microphone" : "Đối phương tắt microphone"} className={remoteDevices.audio ? "" : "video-call__peer-device--off"}>{remoteDevices.audio ? <Mic size={16} /> : <MicOff size={16} />}</span>}
                            {remoteDevices.video !== null && <span aria-label={remoteDevices.video ? "Đối phương bật camera" : "Đối phương tắt camera"} title={remoteDevices.video ? "Đối phương bật camera" : "Đối phương tắt camera"} className={remoteDevices.video ? "" : "video-call__peer-device--off"}>{remoteDevices.video ? <Video size={16} /> : <VideoOff size={16} />}</span>}
                        </div>
                    )}
                    <div className="video-call__local" hidden={status !== "accepted"}>
                        <video ref={localRef} className="video-call__preview" autoPlay muted playsInline hidden={!cameraEnabled} aria-label="Camera của bạn" />
                        {!cameraEnabled && <VideoOff size={24} aria-hidden="true" />}
                    </div>
                    {remoteStream && playbackBlocked && <button type="button" className="video-call__start" onClick={() => {
                        void remoteRef.current?.play().then(() => setPlaybackBlocked(false)).catch(() => {});
                    }}>Phát âm thanh</button>}
                </div>
            </div>
            <div className="video-call__controls">
                {status !== "incoming" && (
                    <>
                        <button type="button" className={`video-call__control${!micEnabled ? " video-call__control--off" : ""}`} disabled={status !== "accepted" || devices.audio === "loading"} aria-label={micEnabled ? "Tắt microphone" : "Bật microphone"} title={micEnabled ? "Tắt microphone" : "Bật microphone"} onClick={() => onToggleDevice("audio")}>
                            {micEnabled ? <Mic size={22} /> : <MicOff size={22} />}
                        </button>
                        <button type="button" className={`video-call__control${!cameraEnabled ? " video-call__control--off" : ""}`} disabled={status !== "accepted" || devices.video === "loading"} aria-label={cameraEnabled ? "Tắt camera" : "Bật camera"} title={cameraEnabled ? "Tắt camera" : "Bật camera"} onClick={() => onToggleDevice("video")}>
                            {cameraEnabled ? <Video size={22} /> : <VideoOff size={22} />}
                        </button>
                    </>
                )}
                <button type="button" className="video-call__control video-call__end" aria-label={status === "incoming" ? "Từ chối cuộc gọi" : status === "accepted" ? "Kết thúc cuộc gọi" : "Hủy cuộc gọi"} title={status === "incoming" ? "Từ chối cuộc gọi" : status === "accepted" ? "Kết thúc cuộc gọi" : "Hủy cuộc gọi"} onClick={onClose}>
                    <PhoneOff size={22} />
                </button>
                {status === "incoming" && (
                    <button type="button" className="video-call__control video-call__accept" aria-label="Chấp nhận cuộc gọi" title="Chấp nhận cuộc gọi" onClick={onAccept}>
                        <Phone size={22} />
                    </button>
                )}
            </div>
        </dialog>
    );
}
