import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyBlockEvents, blockedSince, blockTime, type BlockState } from "../data/blockedUsers";
import { Ban, X } from "lucide-react";
import { useSelector, useDispatch } from "react-redux";

import MessageList from "../components/chat_detail/MessageList";
import ChatInput from "../components/chat_detail/ChatInput";
import ChatHeader from "../components/chat_detail/ChatHeader";
import ChatInfoSidebar, {
    type SidebarMemberItem,
    type SidebarFileItem,
    type SidebarLinkItem,
    type SidebarMediaItem,
} from "../components/chat_detail/ChatInfoSidebar";
import { createMessageId, messageService } from "../services/MessageService";
import { applySettings, useSettings } from "../data/chatSettings";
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
import type {
    UploadedImage,
    UploadedVoice,
    UploadedFile,
    UploadedVideo,
} from "../services/MediaService";
import {
    getEditTargetId,
    decodeMessage,
    resolveMessages,
    themes,
    type SettingPacket,
    type DisplayMessage,
    type ReplyTarget,
} from "../data/messageProtocol";
import { parseStickerMessage } from "../data/stickers";
import { getDraftKey } from "../data/messageDrafts";
import { useConversationAction } from "../hooks/useConversationAction";
import { localHistory, onHistoryCleared } from "../data/localHistory";

import "./ChatDetail.css";

type ChatDetailProps = {
    conversationId: string;
    name: string;
    type: "direct" | "group";
    online?: boolean;
    blockState?: BlockState;
    onBack?: () => void;
    onAudioCall?: () => void;
    onVideoCall?: () => void;
    onCopyRoomName?: () => void;
    onLeaveRoom?: () => void;
    canLeaveRoom?: boolean;
    leavingRoom?: boolean;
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
                                       online,
                                       blockState,
                                       onBack,
                                       onAudioCall,
                                       onVideoCall,
                                       onCopyRoomName,
                                       onLeaveRoom,
                                       canLeaveRoom,
                                       leavingRoom,
                                   }: ChatDetailProps) {
    const requestAction = useConversationAction();
    const since = blockTime(blockState);
    const blocked = Boolean(blockState?.blockedByMe || blockState?.blockedByOther);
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

    const settings = useSettings(username, conversationId);
    const dialog = useRef<HTMLDialogElement>(null);
    const [mode, setMode] = useState<SettingPacket["field"] | null>(null);
    const [self, setSelf] = useState(false);
    const [warning, setWarning] = useState("");
    const nickname = self ? settings.self : settings.peer;
    const displayName = settings.peer?.value || name;

    const labelFor = (author: string) => {
        if (type !== "direct") {
            return author;
        }
        if (author === username) {
            return settings.self?.value || author;
        }
        return author === name
            ? displayName
            : author;
    };

    useEffect(() => {
        if (mode) {
            dialog.current?.showModal();
        }
    }, [mode]);

    function openSetting(next: SettingPacket["field"]) {
        setSelf(false);
        setWarning("");
        setMode(next);
    }

    function saveSetting(form: HTMLFormElement) {
        if (!username || !mode || loading) {
            return;
        }
        const old = mode === "theme" ? settings.theme : nickname;
        const value = String(new FormData(form).get("value") ?? "").trim();
        const meta = {
            kind: "setting" as const,
            eventId: createMessageId(),
            version: Math.max(Date.now(), (old?.version ?? 0) + 1),
        };
        let packet: SettingPacket;
        if (mode === "theme") {
            if (!Object.hasOwn(themes, value)) {
                return;
            }

            packet = {
                ...meta,
                field: "theme",
                value: value as keyof typeof themes,
            };
        } else {
            if (type !== "direct" || value.length > 40) {
                return;
            }

            packet = {
                ...meta,
                field: "nickname",
                target: self ? username : name,
                value,
            };
        }
        try {
            const row = messageService.sendSetting(name, type, username, packet);
            applySettings(username, [row]);
            dialog.current?.close();
        } catch {
            setWarning(
                "Chưa gửi được thay đổi. Hãy kiểm tra kết nối và thử lại."
            );
        }
    }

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

                if ((attachment.kind === "image" || attachment.kind === "video") && fileUrl) {
                    media.push({
                        id: baseId,
                        url: fileUrl,
                        sender: msg.name,
                        type: attachment.kind === "video" ? "video" : "image",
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
    const [searchOpen, setSearchOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    const [roomMembers, setRoomMembers] = useState<SidebarMemberItem[] | null | undefined>(undefined);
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
        setReplyTo(current => current === replyTo ? undefined : current);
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
        setReplyTo(current => current === replyTo ? undefined : current);
    };

    const handleSendVideo = async (video: UploadedVideo) => {
        if (!username) {
            throw new Error("Không tìm thấy tài khoản đăng nhập");
        }

        const message = await messageService.sendVideoMessage(
            name,
            video,
            username,
            type === "direct" ? "people" : "room",
            replyTo,
        );

        dispatch(addMessage(message));
        setReplyTo(current => current === replyTo ? undefined : current);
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
            if (!username || message.name !== username || message.recalled || message.call || parseStickerMessage(message.mes)) {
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
                : message.attachment?.kind === "video"
                    ? "Video"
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
        if (blocked || loading || loadingMore || !hasMore) return;

        const nextPage = page + 1;
        const requestKey = `${type}:${name}`;
        dispatch(setMessagesLoadingMore(true));

        try {
            const olderMessages =
                type === "direct"
                    ? await messageService.getPeopleChatMessages(name, nextPage)
                    : await messageService.getRoomChatMessages(name, nextPage);

            if (activeChatRef.current !== requestKey) return;
            const visibleMessages = type === "direct" && username
                ? olderMessages.filter(message =>
                    (message.name === username && message.to === name) ||
                    (message.name === name && message.to === username)
                )
                : olderMessages;
            if (username) applySettings(username, visibleMessages);

            dispatch(
                prependMessages({
                    chatName: name,
                    messages: localHistory(username, conversationId, [...visibleMessages]).reverse(),
                    page: nextPage,
                })
            );
        } catch {
            if (activeChatRef.current === requestKey) {
                dispatch(setMessagesLoadingMore(false));
            }
        }
    }, [blocked, loading, loadingMore, hasMore, page, type, name, dispatch, username, conversationId]);

    useEffect(() => {
        let isActive = true;
        const stop = username && onHistoryCleared(username, id => {
            if (id !== conversationId) return;
            isActive = false;
            dispatch(clearMessages());
            dispatch(setMessages({ chatName: name, messages: [] }));
            setReplyTo(undefined);
            setEditDraft(undefined);
            setSearchOpen(false);
            setMessageQuery("");
            setInfoOpen(false);
        });

        const loadMessages = async () => {
            setRoomMembers(undefined);
            dispatch(clearMessages());
            dispatch(setMessagesLoading(true));

            try {
                let receivedMembers = false;
                if (type === "group") {
                    const joinedMembers = await roomService.joinRoom(name);
                    if (!isActive) return;
                    if (joinedMembers) {
                        receivedMembers = true;
                        setRoomMembers(joinedMembers);
                    }
                }

                const history = await messageService.getChatHistory(
                    name,
                    type,
                    () => isActive,
                    type === "group" ? members => {
                        if (!isActive) return;
                        receivedMembers = true;
                        setRoomMembers(members);
                    } : undefined,
                );

                if (!isActive) return;
                if (type === "group" && !receivedMembers) setRoomMembers(null);
                const conversation = type === "direct" && username
                    ? history.filter(message =>
                        (message.name === username && message.to === name) ||
                        (message.name === name && message.to === username)
                    )
                    : history;
                if (username && type === "direct") applyBlockEvents(username, conversation);
                const visibleMessages = since
                    ? conversation.filter(row => Date.parse(row.createAt.replace(" ", "T")) <= since)
                    : conversation;
                if (username) applySettings(username, visibleMessages);

                dispatch(
                    setMessages({
                        chatName: name,
                        messages: localHistory(username, conversationId, visibleMessages),
                    })
                );
            } catch (error) {
                if (!isActive) return;
                if (type === "group") setRoomMembers(null);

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
            if (stop) stop();
        };
    }, [since, name, conversationId, type, dispatch, username]);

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
                        ["friend", "block"].includes(decodeMessage(data.mes)?.kind ?? "") ||
                        blockedSince(username, name) ||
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

    return (
        <div
            className={`chat-detail-container${infoOpen ? " chat-detail-container--split" : ""}`}
            data-conversation-id={conversationId}
            data-chat-theme={settings.theme?.value ?? "default"}
        >
            <dialog
                ref={dialog}
                className="inbox-dialog chat-settings"
                aria-labelledby="setting-title"
                onClose={() => setMode(null)}
            >
                {mode && (
                    <form
                        onSubmit={e => {
                            e.preventDefault();
                            saveSetting(e.currentTarget);
                        }}
                    >
                        <div className="inbox-dialog__heading">
                            <h2 id="setting-title">
                                {mode === "theme"
                                    ? "Đổi chủ đề"
                                    : "Đổi biệt danh"}
                            </h2>

                            <button
                                type="button"
                                className="inbox-icon"
                                aria-label="Đóng"
                                onClick={() => dialog.current?.close()}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {mode === "theme" ? (
                            <select
                                aria-label="Chủ đề"
                                name="value"
                                defaultValue={
                                    settings.theme?.value ?? "default"
                                }
                            >
                                {Object.entries(themes).map(
                                    ([key, title]) => (
                                        <option key={key} value={key}>
                                            {title}
                                        </option>
                                    )
                                )}
                            </select>
                        ) : (
                            <>
                                <select
                                    aria-label="Thành viên"
                                    value={self ? "self" : "peer"}
                                    onChange={e =>
                                        setSelf(e.target.value === "self")
                                    }
                                >
                                    <option value="peer">
                                        {name}
                                    </option>

                                    <option value="self">
                                        Bạn ({username})
                                    </option>
                                </select>

                                <input
                                    key={String(self)}
                                    aria-label="Biệt danh"
                                    name="value"
                                    maxLength={40}
                                    placeholder="Để trống để xóa biệt danh"
                                    defaultValue={nickname?.value ?? ""}
                                />
                            </>
                        )}

                        <p className="inbox-hint">
                            {type === "direct"
                                ? "Cả hai bạn"
                                : "Các thành viên nhóm"}
                            {" "}sẽ thấy thay đổi này.
                        </p>

                        {warning && (
                            <p
                                role="alert"
                                className="inbox-form-error"
                            >
                                {warning}
                            </p>
                        )}

                        <button
                            type="submit"
                            className="inbox-submit"
                            disabled={loading || !username}
                        >
                            Lưu
                        </button>
                    </form>
                )}
            </dialog>

            {/* Cột trái: Toàn bộ khung chat */}
            <div className="chat-detail-main">
                <ChatHeader
                    blocked={blocked}
                    name={displayName}
                    isGroup={type === "group"}
                    online={online}
                    onBack={onBack}
                    searchOpen={searchOpen}
                    onSearchToggle={() => searchOpen ? closeSearch() : setSearchOpen(true)}
                    onAudioCall={type === "direct" ? onAudioCall : undefined}
                    onVideoCall={type === "direct" ? onVideoCall : undefined}
                    infoOpen={infoOpen}
                    onInfoToggle={() => setInfoOpen(prev => !prev)}
                />

                <MessageList
                    blocked={blocked}
                    labelFor={labelFor}
                    peerName={type === "direct" ? name : undefined}
                    searchOpen={searchOpen}
                    searchQuery={messageQuery}
                    onSearchChange={setMessageQuery}
                    onCloseSearch={closeSearch}
                    loadingMore={loadingMore}
                    hasMore={!blocked && hasMore}
                    onLoadMore={handleLoadMoreMessages}
                    onEdit={handleStartEditing}
                    onReply={handleReplyMessage}
                    onRecall={handleRecallMessage}
                />

                {blocked ? (
                    <div className="block-footer">
                        <span>
                            <Ban size={18} aria-hidden="true" />
                            {blockState?.blockedByMe ? `Bạn đã chặn ${displayName}` : `${displayName} đã chặn bạn`}
                        </span>
                        {blockState?.blockedByMe && (
                            <button type="button" onClick={() => requestAction("unblock", name, conversationId)}>
                                Bỏ chặn người dùng
                            </button>
                        )}
                    </div>
                ) : (
                    <>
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
                                <span>Đang trả lời {labelFor(replyTo.author)} · {replyTo.text}</span>
                                <button
                                    type="button"
                                    aria-label="Hủy trả lời"
                                    title="Hủy trả lời"
                                    onClick={() => setReplyTo(undefined)}
                                >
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
                            onSendVideo={handleSendVideo}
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
                    </>
                )}
            </div>

            {!blocked && infoOpen && (
                <ChatInfoSidebar
                    name={displayName}
                    type={type}
                    online={online}
                    members={roomMembers}
                    onCopyRoomName={type === "group" ? onCopyRoomName : undefined}
                    onLeaveRoom={type === "group" ? onLeaveRoom : undefined}
                    canLeaveRoom={canLeaveRoom}
                    leavingRoom={leavingRoom}
                    mediaItems={mediaItems}
                    fileItems={fileItems}
                    linkItems={linkItems}
                    onClose={() => setInfoOpen(false)}
                    onOpenSearch={() => setSearchOpen(true)}
                    onOpenTheme={() => openSetting("theme")}
                    onDeleteConversation={() => requestAction("delete", name, conversationId)}
                    onBlockMessages={type === "direct" && username ? () => requestAction("block", name, conversationId) : undefined}
                    onOpenNickname={type === "direct" ? () => openSetting("nickname") : undefined}
                />
            )}
        </div>
    );
}