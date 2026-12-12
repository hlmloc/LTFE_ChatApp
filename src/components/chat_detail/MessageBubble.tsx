import { type MouseEvent, type SyntheticEvent, useEffect, useRef, useState } from "react";
import { Pause, Play, FileText, Download, Phone, Video } from "lucide-react";
import { parseStickerMessage } from "../../data/stickers";
import type {
    ImageAttachment,
    VoiceAttachment,
    FileAttachment,
    VideoAttachment,
    CallRecord,
} from "../../data/messageProtocol";
import MarkdownMessage from "./MarkdownMessage";
import "./MessageBubble.css";

interface MessageBubbleProps {
    text: string;
    isMine: boolean;
    senderName: string;
    createdAt?: string;
    isGroup: boolean;
    isFirstInGroup: boolean;
    isLastInGroup: boolean;
    avatar?: string;
    attachment?: ImageAttachment | VoiceAttachment | FileAttachment | VideoAttachment;
    call?: CallRecord;
    recalled?: boolean;
    edited?: boolean;
}

const WAVEFORM_BARS = [
    4, 4, 6, 10, 15, 22, 27, 30, 26, 20, 16, 22, 28, 29,
    24, 17, 11, 8, 12, 19, 25, 27, 24, 18, 12, 7, 4, 4,
];

function formatBubbleTime(value?: string): string {
    if (!value?.trim()) return "";
    const date = new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, "$1T$2"));
    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
}

function formatVoiceDuration(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const total = Math.floor(seconds);
    const mins = Math.floor(total / 60);
    const secs = String(total % 60).padStart(2, "0");
    return `${mins}:${secs}`;
}

function formatFileSize(size: number): string {
    if (!Number.isFinite(size) || size < 0) return "";

    if (size < 1024) {
        return `${size} B`;
    }

    if (size < 1024 * 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }

    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function VoiceMessagePlayer({
                                url,
                                isMine,
                                time,
                            }: {
    url: string;
    isMine: boolean;
    time?: string;
}) {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [playing, setPlaying] = useState(false);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);

    useEffect(() => {
        const handleOtherPlay = (event: Event) => {
            const activeAudio = (event as CustomEvent<HTMLAudioElement>).detail;
            if (audioRef.current && activeAudio !== audioRef.current) {
                audioRef.current.pause();
            }
        };

        window.addEventListener("chat-voice-play", handleOtherPlay);
        return () => window.removeEventListener("chat-voice-play", handleOtherPlay);
    }, []);

    const handleLoadedMetadata = (event: SyntheticEvent<HTMLAudioElement>) => {
        const audio = event.currentTarget;
        if (audio.duration === Infinity) {
            audio.currentTime = 1e101;
            audio.ontimeupdate = () => {
                audio.ontimeupdate = null;
                audio.currentTime = 0;
                if (Number.isFinite(audio.duration)) {
                    setDuration(audio.duration);
                }
            };
        } else if (Number.isFinite(audio.duration)) {
            setDuration(audio.duration);
        }
    };

    const togglePlay = () => {
        const audio = audioRef.current;
        if (!audio) return;

        if (audio.paused) {
            window.dispatchEvent(new CustomEvent("chat-voice-play", { detail: audio }));
            void audio.play();
        } else {
            audio.pause();
        }
    };

    const handleSeek = (event: MouseEvent<HTMLDivElement>) => {
        const audio = audioRef.current;
        if (!audio || !Number.isFinite(duration) || duration <= 0) return;

        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
        audio.currentTime = ratio * duration;
        setCurrentTime(audio.currentTime);
    };

    const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;
    const displaySeconds = playing || currentTime > 0 ? Math.max(duration - currentTime, 0) : duration;

    return (
        <div className={`bubble message-voice ${isMine ? "mine" : "other"}`}>
            <audio
                ref={audioRef}
                src={url}
                preload="metadata"
                onLoadedMetadata={handleLoadedMetadata}
                onDurationChange={(e) => {
                    if (Number.isFinite(e.currentTarget.duration)) {
                        setDuration(e.currentTarget.duration);
                    }
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false);
                    setCurrentTime(0);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            />

            <div className="message-voice__controls">
                <button
                    type="button"
                    className="message-voice__play"
                    aria-label={playing ? "Tạm dừng tin nhắn thoại" : "Phát tin nhắn thoại"}
                    onClick={togglePlay}
                >
                    {playing ? (
                        <Pause size={13} fill="currentColor" strokeWidth={0} />
                    ) : (
                        <Play size={13} fill="currentColor" strokeWidth={0} className="message-voice__play-icon" />
                    )}
                </button>

                <div
                    className="message-voice__waveform"
                    role="slider"
                    tabIndex={0}
                    aria-label="Tiến độ phát tin nhắn thoại"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(currentTime)}
                    onClick={handleSeek}
                >
                    {WAVEFORM_BARS.map((height, index) => {
                        const barRatio = (index + 1) / WAVEFORM_BARS.length;
                        const active = progress > 0 && barRatio <= progress;
                        return (
                            <span
                                key={index}
                                className={`message-voice__bar${active ? " is-active" : ""}`}
                                style={{ height: `${height}px` }}
                            />
                        );
                    })}
                </div>

                <span className="message-voice__duration">
                    {formatVoiceDuration(displaySeconds)}
                </span>
            </div>

            {time && (
                <span className={`message-time ${isMine ? "mine" : "other"}`}>{time}</span>
            )}
        </div>
    );
}

export default function MessageBubble({
                                          text,
                                          isMine,
                                          senderName,
                                          createdAt,
                                          isGroup,
                                          isFirstInGroup,
                                          isLastInGroup,
                                          avatar,
                                          attachment,
                                          call,
                                          recalled,
                                          edited,
                                      }: MessageBubbleProps) {
    const sticker = parseStickerMessage(text);
    const time = formatBubbleTime(createdAt);
    const initials = senderName.trim().slice(0, 2).toUpperCase();
    const showSender = isGroup && !isMine && isFirstInGroup;
    const showTopMeta = showSender || Boolean(edited);

    return (
        <div
            className={`message-row ${isMine ? "mine" : "other"}${isFirstInGroup ? " first" : ""}${isLastInGroup ? " last" : ""}${edited ? " edited" : ""}`}
        >
            {!isMine && (
                <div className="bubble-avatar-slot">
                    {isLastInGroup && (
                        avatar ? (
                            <img
                                src={avatar}
                                alt={senderName}
                                className="bubble-avatar"
                            />
                        ) : (
                            <span className="bubble-avatar bubble-avatar--fallback" aria-hidden="true">
                                {initials}
                            </span>
                        )
                    )}
                </div>
            )}

            <div className="message-content">
                {showTopMeta && (
                    <div className="message-meta-top">
                        {showSender && <span className="message-sender">{senderName}</span>}
                        {showSender && edited && <span className="message-meta-dot" aria-hidden="true">·</span>}
                        {edited && <span className="message-edited">Đã chỉnh sửa</span>}
                    </div>
                )}

                {recalled ? (
                    <div className={`bubble ${isMine ? "mine" : "other"} bubble--recalled`}>
                        <MarkdownMessage text={text} />
                        {isLastInGroup && time && (
                            <span className={`message-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                ) : call ? (
                    <div className={`bubble ${isMine ? "mine" : "other"} bubble--call`}>
                        <span className="bubble--call__content">
                            {call.callKind === "audio" ? <Phone size={18} aria-hidden="true" /> : <Video size={18} aria-hidden="true" />}
                            <span>{text}</span>
                        </span>
                        {isLastInGroup && time && (
                            <span className={`message-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                ) : attachment?.kind === "image" ? (
                    <div className="message-media-group">
                        <a
                            className="message-image-link"
                            href={attachment.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Nhấn để xem ảnh đầy đủ"
                        >
                            <img
                                className="message-image"
                                src={attachment.url}
                                alt={attachment.name}
                                loading="lazy"
                            />
                        </a>
                        {isLastInGroup && time && (
                            <span className={`message-media-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                ) : attachment?.kind === "video" ? (
                    <div className="message-media-group">
                        <video
                            className="message-video"
                            src={attachment.url}
                            controls
                            preload="metadata"
                            playsInline
                            aria-label={attachment.name}
                        />
                        {isLastInGroup && time && (
                            <span className={`message-media-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                ) : attachment?.kind === "voice" ? (
                    <VoiceMessagePlayer
                        url={attachment.url}
                        isMine={isMine}
                        time={isLastInGroup && time ? time : undefined}
                    />
                ) : attachment?.kind === "file" ? (
                    <div className="message-media-group">
                        <div className={`message-file ${isMine ? "mine" : "other"}`}>
                            <div className="message-file__icon">
                                <FileText size={26} />
                            </div>

                            <div className="message-file__details">
                                <span
                                    className="message-file__name"
                                    title={attachment.name}
                                >
                                    {attachment.name}
                                </span>

                                <span className="message-file__size">
                                    {formatFileSize(attachment.size)}
                                </span>
                            </div>

                            <a
                                className="message-file__download"
                                href={attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Mở hoặc tải file"
                                aria-label={`Mở hoặc tải file ${attachment.name}`}
                            >
                                <Download size={18} />
                            </a>
                        </div>

                        {isLastInGroup && time && (
                            <span className={`message-media-time ${isMine ? "mine" : "other"}`}>
                                {time}
                            </span>
                        )}
                    </div>
                ) : sticker ? (
                    <div className="message-media-group">
                        <img
                            className="message-sticker"
                            src={sticker.src}
                            alt={`Sticker: ${sticker.label}`}
                            title={sticker.label}
                            draggable={false}
                        />
                        {isLastInGroup && time && (
                            <span className={`message-media-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                ) : (
                    <div className={`bubble ${isMine ? "mine" : "other"}`}>
                        <MarkdownMessage text={text} />
                        {isLastInGroup && time && (
                            <span className={`message-time ${isMine ? "mine" : "other"}`}>{time}</span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}