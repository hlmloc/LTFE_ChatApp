import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useSelector, useDispatch } from "react-redux";

import MessageList from "../components/chat_detail/MessageList";
import ChatInput from "../components/chat_detail/ChatInput";
import ChatHeader from "../components/chat_detail/ChatHeader";
import ChatInfoSidebar, {
    type SidebarFileItem,
    type SidebarLinkItem,
    type SidebarMediaItem,
} from "../components/chat_detail/ChatInfoSidebar";
import { conversationService } from "../services/ConversationService";
import { messageService } from "../services/MessageService";
import { roomService } from "../services/RoomService";
import {
    setMessages,
    prependMessages,
    setMessagesLoading,
    setMessagesLoadingMore,
    setMessagesError,
    clearMessages,
    addMessage,
} from "../store/slice/messageSlice";
import { webSocketService } from "../services/WebSocketService";
import type { RootState, AppDispatch } from "../store/Store";
import type { UploadedImage, UploadedVoice , UploadedFile} from "../services/MediaService";
import {
    getEditTargetId,
    resolveMessages,
    type DisplayMessage,
    type ReplyTarget,
} from "../data/messageProtocol";
import { parseStickerMessage } from "../data/stickers";
import { getDraftKey } from "../data/messageDrafts";

import "./ChatDetail.css";

type ChatDetailProps = {
    conversationId: string;
    name: string;
    type: "direct" | "group";
    onBack?: () => void;
    onVideoCall?: () => void;
};

type EditDraft = {
    message: DisplayMessage;
    targetId: string;
    text: string;
    error?: string;
};
const URL_REGEX = /https?:\/\/[^\s<>"']+/gi;

function formatShortDate(value?: string): string {
    if (!value?.trim()) return "";
    const date = new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, "$1T$2"));
    return Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleDateString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
        });
}

function formatFileSize(size?: number | string): string | undefined {
    if (typeof size === "string" && size.trim()) return size;
    if (typeof size !== "number" || Number.isNaN(size) || size <= 0) return undefined;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function extractLinkTitle(rawUrl: string): string {
    try {
        return new URL(rawUrl).hostname.replace(/^www\./, "");
    } catch {
        return rawUrl;
    }
}
export default function ChatDetail({
                                       conversationId,
                                       name,
                                       type,
                                       onBack,
                                       onVideoCall,
                                   }: ChatDetailProps) {
    const dispatch = useDispatch<AppDispatch>();

    const username = useSelector(
        (state: RootState) => state.auth.username
    );
    const {
        messages,
        currentChatName,
        loading,
        loadingMore,
        page,
        hasMore,
    } = useSelector((state: RootState) => state.messages);

    const { mediaItems, fileItems, linkItems } = useMemo(() => {
        const media: SidebarMediaItem[] = [];
        const files: SidebarFileItem[] = [];
        const links: SidebarLinkItem[] = [];

        if (currentChatName !== name) {
            return { mediaItems: media, fileItems: files, linkItems: links };
        }

        const visibleMessages = resolveMessages(messages);

        visibleMessages.forEach((msg, index) => {
            if (msg.recalled) return;

            const baseId = msg.messageId
                ? `${msg.name}:${msg.messageId}`
                : `msg:${msg.id}:${index}`;
            const date = formatShortDate(msg.createAt);

            if (msg.attachment) {
                const attachment = msg.attachment as {
                    kind?: string;
                    url?: string;
                    src?: string;
                    imageUrl?: string;
                    name?: string;
                    fileName?: string;
                    size?: number | string;
                    fileSize?: number | string;
                };

                const fileUrl = attachment.url ?? attachment.src ?? attachment.imageUrl ?? "";

                if (attachment.kind === "image" && fileUrl) {
                    media.push({
                        id: baseId,
                        url: fileUrl,
                        sender: msg.name,
                    });
                    return;
                }

                if ((attachment.kind === "file" || attachment.kind === "voice") && fileUrl) {
                    files.push({
                        id: baseId,
                        name:
                            attachment.fileName ||
                            attachment.name ||
                            (attachment.kind === "voice"
                                ? `Tin nhắn thoại - ${msg.name}`
                                : "Tệp đính kèm"),
                        size: formatFileSize(attachment.size ?? attachment.fileSize),
                        date,
                        url: fileUrl,
                    });
                    return;
                }
            }

            if (!msg.mes || parseStickerMessage(msg.mes)) return;

            const matchedUrls = msg.mes.match(URL_REGEX);
            if (!matchedUrls) return;

            matchedUrls.forEach((rawUrl, urlIdx) => {
                const cleanUrl = rawUrl.replace(/[.,!?;:)\]]+$/, "");
                if (!cleanUrl) return;

                links.push({
                    id: `${baseId}:link:${urlIdx}`,
                    title: extractLinkTitle(cleanUrl),
                    url: cleanUrl,
                    date,
                });
            });
        });

        return {
            mediaItems: media.reverse(),
            fileItems: files.reverse(),
            linkItems: links.reverse(),
        };
    }, [messages, currentChatName, name]);
    const draftKey = getDraftKey(username, type, name);
    const [online, setOnline] = useState<boolean>();
    const [searchOpen, setSearchOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    const [messageQuery, setMessageQuery] = useState("");
    const [replyTo, setReplyTo] = useState<ReplyTarget>();
    const [editDraft, setEditDraft] = useState<EditDraft>();
    const activeChatRef = useRef(`${type}:${name}`);
    activeChatRef.current = `${type}:${name}`;

    function closeSearch() {
        setSearchOpen(false);
        setMessageQuery("");
    }

    const handleSendMessage = async (content: string) => {
        if (!username) {
            throw new Error("Không tìm thấy tài khoản đăng nhập");
        }

        const message =
            type === "direct"
                ? await messageService.sendPeopleMessage(
                    name,
                    content,
                    username,
                    replyTo,
                )
                : await messageService.sendRoomMessage(
                    name,
                    content,
                    username,
                    replyTo,
                );

        dispatch(addMessage(message));
        setReplyTo(current => current === replyTo ? undefined : current);
    };

    const handleSendImage = async (image: UploadedImage) => {
        if (!username) {
            throw new Error("Không tìm thấy tài khoản đăng nhập");
        }

        const message = await messageService.sendImageMessage(
            name,
            image,
            username,
            type === "direct" ? "people" : "room",
            replyTo,
        );

        dispatch(addMessage(message));

        setReplyTo(current => current === replyTo ? undefined : current);
    };

    const handleSendVoice = async (voice: UploadedVoice) => {
        if (!username) {
            throw new Error("Không tìm thấy tài khoản đăng nhập");
        }

        const message = await messageService.sendVoiceMessage(
            name,
            voice,
            username,
            type === "direct" ? "people" : "room",
            replyTo,
        );

        dispatch(addMessage(message));

        setReplyTo(current =>
            current === replyTo ? undefined : current
        );
    };
    const handleSendFile = async (file: UploadedFile) => {
        if (!username) {
            throw new Error("Không tìm thấy tài khoản đăng nhập");
        }

        const message = await messageService.sendFileMessage(
            name,
            file,
            username,
            type === "direct" ? "people" : "room",
            replyTo,
        );

        dispatch(addMessage(message));

        setReplyTo(current =>
            current === replyTo ? undefined : current
        );
    };
    function handleStartEditing(message: DisplayMessage) {
        const targetId = getEditTargetId(message);
        if (!targetId) return;

        setEditDraft(current => current?.targetId === targetId
            ? current
            : { message, targetId, text: message.mes });
    }

    function handleSaveEdit(content: string) {
        if (!editDraft) return;
        const { message, targetId } = editDraft;

        if (!content || content === message.mes.trim()) return;

        try {
            if (!username || message.name !== username || message.recalled || parseStickerMessage(message.mes)) {
                throw new Error("Không thể chỉnh sửa tin nhắn này");
            }

            const editRecord = messageService.sendEdit(
                name,
                type === "direct" ? "people" : "room",
                username,
                targetId,
                content,
            );

            dispatch(addMessage(editRecord));
            setEditDraft(undefined);
        } catch (error) {
            setEditDraft({
                ...editDraft,
                error: error instanceof Error ? error.message : "Không thể lưu chỉnh sửa",
            });
        }
    }

    function handleReplyMessage(message: DisplayMessage) {
        if (message.recalled) return;

        setEditDraft(undefined);
        setReplyTo({
            author: message.name,
            text: message.attachment?.kind === "image"
                ? "Hình ảnh"
                : message.attachment?.kind === "voice"
                    ? "Tin nhắn thoại"
                    : message.attachment?.kind === "file"
                        ? "Tệp đính kèm"
                        : parseStickerMessage(message.mes)
                            ? "Sticker"
                            : message.mes.slice(0, 160),
            messageId: getEditTargetId(message),
        });
    }

    function handleRecallMessage(message: DisplayMessage) {
        const targetId = getEditTargetId(message);

        if (!username || message.name !== username || message.recalled || !targetId) {
            return;
        }

        if (!window.confirm("Gỡ tin nhắn này?")) return;

        try {
            const record = messageService.sendRecall(
                name,
                type === "direct" ? "people" : "room",
                username,
                targetId,
            );

            dispatch(addMessage(record));

            setEditDraft(current =>
                current?.targetId === targetId ? undefined : current
            );
        } catch (error) {
            window.alert(
                error instanceof Error ? error.message : "Không thể gỡ tin nhắn."
            );
        }
    }

    const handleLoadMoreMessages = useCallback(async () => {
        if (loading || loadingMore || !hasMore) return;

        const nextPage = page + 1;
        const requestKey = `${type}:${name}`;
        dispatch(setMessagesLoadingMore(true));

        try {
            const olderMessages =
                type === "direct"
                    ? await messageService.getPeopleChatMessages(name, nextPage)
                    : await messageService.getRoomChatMessages(name, nextPage);

            if (activeChatRef.current !== requestKey) return;

            dispatch(
                prependMessages({
                    chatName: name,
                    messages: [...olderMessages].reverse(),
                    page: nextPage,
                })
            );
        } catch {
            if (activeChatRef.current === requestKey) {
                dispatch(setMessagesLoadingMore(false));
            }
        }
    }, [loading, loadingMore, hasMore, page, type, name, dispatch]);

    useEffect(() => {
        let isActive = true;

        const loadMessages = async () => {
            dispatch(clearMessages());
            dispatch(setMessagesLoading(true));

            try {
                if (type === "group") {
                    await roomService.joinRoom(name);
                    if (!isActive) return;
                }

                const messages = await messageService.getChatHistory(
                    name,
                    type,
                    () => isActive,
                );

                if (!isActive) return;

                dispatch(
                    setMessages({
                        chatName: name,
                        messages,
                    })
                );
            } catch (error) {
                if (!isActive) return;

                dispatch(
                    setMessagesError(
                        error instanceof Error
                            ? error.message
                            : "Không thể tải lịch sử tin nhắn"
                    )
                );
            }
        };

        loadMessages();

        return () => {
            isActive = false;
        };
    }, [name, conversationId, type, dispatch]);

    useEffect(() => {
        if (!username) return;

        const unsubscribe = webSocketService.subscribe(
            "SEND_CHAT",
            (response) => {
                if (response.status !== "success") return;

                if (!response.data || typeof response.data !== "object") {
                    return;
                }

                const data = response.data as {
                    id?: number;
                    name?: string;
                    to?: string;
                    mes?: string;
                    type?: number;
                };

                if (
                    typeof data.name !== "string" ||
                    typeof data.mes !== "string"
                ) {
                    return;
                }

                if (type === "direct") {
                    if (
                        data.type !== 0 ||
                        data.to !== username ||
                        data.name !== name
                    ) {
                        return;
                    }
                }

                if (type === "group") {
                    if (
                        data.type !== 1 ||
                        data.to !== name ||
                        data.name === username
                    ) {
                        return;
                    }
                }

                dispatch(
                    addMessage({
                        id: typeof data.id === "number" ? data.id : -Date.now(),
                        name: data.name,
                        to: data.to!,
                        mes: data.mes,
                        createAt: new Date().toISOString(),
                        type: data.type as 0 | 1,
                    })
                );
            }
        );

        return () => {
            unsubscribe();
        };
    }, [username, name, type, dispatch]);

    useEffect(() => {
        if (type !== "direct") {
            setOnline(undefined);
            return;
        }

        let active = true;
        conversationService.checkUserOnline(name).then(result => {
            if (active) setOnline(result);
        }).catch(() => {
        });

        return () => { active = false; };
    }, [name, type]);

    return (
        <div
            className={`chat-detail-container${infoOpen ? " chat-detail-container--split" : ""}`}
            data-conversation-id={conversationId}
        >
            {/* Cột trái: Toàn bộ khung chat */}
            <div className="chat-detail-main">
                <ChatHeader
                    name={name}
                    isGroup={type === "group"}
                    online={online}
                    onBack={onBack}
                    searchOpen={searchOpen}
                    onSearchToggle={() => searchOpen ? closeSearch() : setSearchOpen(true)}
                    onVideoCall={type === "direct" ? onVideoCall : undefined}
                    infoOpen={infoOpen}
                    onInfoToggle={() => setInfoOpen(prev => !prev)}
                />

                <MessageList
                    peerName={type === "direct" ? name : undefined}
                    searchOpen={searchOpen}
                    searchQuery={messageQuery}
                    onSearchChange={setMessageQuery}
                    onCloseSearch={closeSearch}
                    loadingMore={loadingMore}
                    hasMore={hasMore}
                    onLoadMore={handleLoadMoreMessages}
                    onEdit={handleStartEditing}
                    onReply={handleReplyMessage}
                    onRecall={handleRecallMessage}
                />

                {editDraft && (
                    <div className="edit-draft">
                        <span id="edit-draft-label">Chỉnh sửa tin nhắn</span>
                        <button
                            type="button"
                            aria-label="Hủy chỉnh sửa"
                            title="Hủy chỉnh sửa"
                            onClick={() => setEditDraft(undefined)}
                        >
                            <X size={18} aria-hidden="true" />
                        </button>
                    </div>
                )}

                {!editDraft && replyTo && (
                    <div className="reply-draft">
                        <span>Đang trả lời {replyTo.author} · {replyTo.text}</span>
                        <button
                            type="button"
                            aria-label="Hủy trả lời"
                            title="Hủy trả lời"
                            onClick={() => setReplyTo(undefined)}>
                            <X size={18} aria-hidden="true" />
                        </button>
                    </div>
                )}

                <ChatInput
                    key={draftKey ?? conversationId}
                    draftKey={draftKey}
                    onSend={handleSendMessage}
                    onSendImage={handleSendImage}
                    onSendVoice={handleSendVoice}
                    onSendFile={handleSendFile}
                    edit={editDraft && {
                        targetId: editDraft.targetId,
                        originalText: editDraft.message.mes,
                        text: editDraft.text,
                        error: editDraft.error,
                        onChange: text => setEditDraft({ ...editDraft, text, error: undefined }),
                        onSave: handleSaveEdit,
                        onCancel: () => setEditDraft(undefined),
                    }}
                />
            </div>

            {infoOpen && (
                <ChatInfoSidebar
                    name={name}
                    type={type}
                    online={online}
                    mediaItems={mediaItems}
                    fileItems={fileItems}
                    linkItems={linkItems}
                    onClose={() => setInfoOpen(false)}
                    onOpenSearch={() => setSearchOpen(true)}
                />
            )}
        </div>
    );
}