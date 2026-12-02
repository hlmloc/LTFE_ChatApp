import { parseStickerMessage } from "../../data/stickers";
import type { ImageAttachment } from "../../data/messageProtocol";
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
    attachment?: ImageAttachment;
    recalled?: boolean;
    edited?: boolean;
}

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