import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, LogIn, MessageCircle, RefreshCw, SquarePen, UsersRound, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { useBlockedUsers } from "../data/blockedUsers";

import FriendsPanel from "../components/chat/FriendsPanel";
import { useFriends } from "../hooks/useFriends";
import { historyCutoff, onHistoryCleared } from "../data/localHistory";
import { ConversationActions } from "../components/chat/ConversationActions";
import BottomNavigation from "../components/chat/BottomNavigation";
import ChatSearchBar from "../components/chat/ChatSearchBar";
import ConversationFilters from "../components/chat/ConversationFilters";
import ConversationList from "../components/chat/ConversationList";
import { conversationService, type ChatListItem } from "../services/ConversationService";
import { messageService } from "../services/MessageService";
import { roomService } from "../services/RoomService";
import { store, type AppDispatch, type RootState } from "../store/Store";
import { addMessage, callRecordSent } from "../store/slice/messageSlice";
import type { ChatFilter, Conversation } from "../types/chat";
import ChatDetail from "./ChatDetail";
import VideoCall from "../components/call/VideoCall";
import { useVideoCall } from "../hooks/useVideoCall";
import {
    useConversationPreviews,
    type ConversationPreview,
} from "../hooks/useConversationPreviews";
import "./ChatsPage.css";
import { useOnlinePresence } from "../hooks/useOnlinePresence";
import { useUnreadCounts } from "../hooks/useUnreadCounts";

const chatActions = {
    direct: { title: "Nhắn tin 1-1", label: "Tên người dùng", submit: "Mở chat", icon: MessageCircle },
    join: { title: "Tham gia phòng", label: "Tên phòng", submit: "Tham gia", icon: LogIn },
    create: { title: "Tạo nhóm", label: "Tên nhóm", submit: "Tạo nhóm", icon: UsersRound },
};

type ChatAction = keyof typeof chatActions;
type SelectedChat = Pick<Conversation, "id" | "name"> & { type: "direct" | "group" };

function normalizeText(text: string) {
    return text.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

function formatInboxTime(value: string): string {
    if (!value) return "";

    const date = new Date(
        value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, "$1T$2")
    );
    if (Number.isNaN(date.getTime())) return "";

    const today = new Date();
    if (date.toDateString() === today.toDateString()) {
        return date.toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        });
    }

    return date.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        ...(date.getFullYear() !== today.getFullYear()
            ? { year: "numeric" as const }
            : {}),
    });
}

function toConversation(
    item: ChatListItem,
    preview: ConversationPreview | undefined,
    unreadCount: number,
    isCurrent: boolean,
    online: boolean
): Conversation {
    const group = item.type === 1;

    return {
        id: `${item.type}:${item.name}`,
        isCurrent,
        name: item.name,
        initials: item.name.slice(0, 2).toUpperCase(),
        tone: group ? "violet" : "blue",
        type: group ? "group" : "direct",
        preview: preview?.text ?? (group ? "Nhóm chat" : "Trò chuyện cá nhân"),
        time: formatInboxTime(preview?.sentAt ?? "") || formatInboxTime(item.actionTime),
        messageKind: preview?.kind ?? "text",
        unreadCount,
        pinned: false,
        online,
    };
}

function errorText(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback;
}

export default function ChatsPage() {
    const dispatch = useDispatch<AppDispatch>();
    const { username, isAuthenticated, connectionStatus } = useSelector((state: RootState) => state.auth);
    const connected = isAuthenticated && connectionStatus === "connected";
    const [reload, setReload] = useState(0);
    const [list, setList] = useState({ version: -1, items: [] as ChatListItem[], error: "" });
    const [roomChanges, setRoomChanges] = useState(new Map<string, boolean>());
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<ChatFilter>("all");
    const [selection, setSelected] = useState<SelectedChat | null>(null);
    const [friendsOpen, setFriendsOpen] = useState(false);
    const friends = useFriends(username, connected, list.items);
    const blockedUsers = useBlockedUsers(username);
    const relationships = new Map([...friends.entries].filter(([peer]) => !blockedUsers.has(peer)));
    const invitations = [...relationships.values()].filter(entry => entry.status === "received").length;
    const blockState = selection?.type === "direct" ? blockedUsers.get(selection.name) : undefined;
    const selected = selection?.type === "direct" && !blockState && relationships.get(selection.name)?.status !== "friends"
        ? null : selection;
    useEffect(() => {
        if (username) return onHistoryCleared(username, id => {
            setSelected(current => current?.id === id ? null : current);
        });
    }, [username]);

    const unreadCounts = useUnreadCounts(username, connected, selected?.id ?? null);
    const [notice, setNotice] = useState("");
    const videoCall = useVideoCall(username, (peer, record) => {
        if (!username) return;
        void messageService.sendCallRecord(peer, username, record).then(message => {
            if (selected?.type === "direct" && selected.name === peer && store.getState().messages.currentChatName === peer) {
                dispatch(addMessage(message));
            } else {
                dispatch(callRecordSent(message));
            }
        }).catch(() => setNotice("Không thể lưu lịch sử cuộc gọi."));
    });
    const [leaving, setLeaving] = useState(false);
    const [action, setAction] = useState<ChatAction>("direct");
    const [name, setName] = useState("");
    const [formError, setFormError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const actionInput = useRef<HTMLInputElement>(null);
    const composeMenu = useRef<HTMLDetailsElement>(null);
    const composeButton = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!connected) return;
        let active = true;
        const request = reload ? conversationService.refreshUserList() : conversationService.getUserList();
        request.then(items => {
            if (active) setList({ version: reload, items, error: "" });
        }).catch(error => {
            if (active) setList(current => ({
                ...current,
                version: reload,
                error: errorText(error, "Không thể đồng bộ danh sách chat"),
            }));
        });
        return () => { active = false; };
    }, [connected, reload, username]);

    useEffect(() => {
        function closeOutside(event: PointerEvent) {
            const menu = composeMenu.current;
            if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
                menu.open = false;
            }
        }
        document.addEventListener("pointerdown", closeOutside);
        return () => document.removeEventListener("pointerdown", closeOutside);
    }, []);

    const loading = connected && list.version !== reload;
    const listError = loading ? "" : list.error;
    const chats = new Map(list.items.map(item => [`${item.type}:${item.name}`, item]));
    for (const [roomName, joined] of roomChanges) {
        const id = `1:${roomName}`;
        if (!joined) chats.delete(id);
        else if (!chats.has(id)) chats.set(id, { name: roomName, type: 1, actionTime: "" });
    }
    const previews = useConversationPreviews(username, connected, list.items);
    for (const name of blockedUsers.keys()) {
        const id = `0:${name}`;
        if (!chats.has(id)) chats.set(id, { name, type: 0, actionTime: "" });
    }

    for (const id of previews.keys()) {
        if (chats.has(id)) continue;

        const type = id.startsWith("1:") ? 1 : 0;
        const name = id.slice(2);

        if (type === 1 && roomChanges.get(name) === false) continue;

        chats.set(id, { name, type, actionTime: "" });
    }

    for (const [peer, entry] of relationships) {
        if (entry.status === "friends" && !chats.has("0:" + peer)) {
            chats.set("0:" + peer, { name: peer, type: 0, actionTime: "" });
        }
    }
    for (const [id, chat] of chats) {
        if (chat.type === 0 && !blockedUsers.has(chat.name) && relationships.get(chat.name)?.status !== "friends") {
            chats.delete(id);
        }
    }

    const peers = Array.from(chats.values())
        .filter(item => item.type === 0 && !blockedUsers.has(item.name))
        .map(item => item.name)
        .sort();

    if (selected?.type === "direct" && !blockState) {
        peers.unshift(selected.name);
    }

    const presence = useOnlinePresence(connected ? username : null, peers);

    const all = Array.from(chats, ([id, item]) => {
        const hidden = item.type === 0 ? blockedUsers.get(item.name) : undefined;
        const conversation = toConversation(
            item,
            hidden ? undefined : previews.get(id),
            hidden ? 0 : unreadCounts.get(id) ?? 0,
            selected?.id === id,
            !hidden && item.type === 0 && presence.get(item.name) === true
        );
        if (hidden) conversation.preview = hidden.blockedByMe ? "Bạn đã chặn người này" : "Người này đã chặn bạn";
        return conversation;
    }).filter(chat => previews.has(chat.id) || !historyCutoff(username, chat.id)).sort((a, b) =>
        (previews.get(b.id)?.order ?? 0) - (previews.get(a.id)?.order ?? 0)
    );
    const directCount = all.filter(chat => chat.type === "direct").length;
    const keyword = normalizeText(search.trim());
    const visible = all.filter(chat =>
        (filter === "all" || chat.type === filter) && normalizeText(chat.name).includes(keyword)
    );
    const fields = chatActions[action];

    function openAction(next: ChatAction) {
        setAction(next);
        setName("");
        setFormError("");
        if (composeMenu.current) composeMenu.current.open = false;
        dialog.current?.showModal();
        actionInput.current?.focus();
    }

    function openConversation(id: string) {
        const chat = chats.get(id);
        if (chat) setSelected({ id, name: chat.name, type: chat.type === 1 ? "group" : "direct" });
    }

    async function submitAction(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const value = name.trim();
        if (!value || submitting || !connected) return;
        if (action === "direct" && value === username) {
            setFormError("Hãy nhập tên người dùng khác.");
            return;
        }
        setFormError("");
        setSubmitting(true);
        try {
            if (action === "direct") {
                if (relationships.get(value)?.status !== "friends") {
                    setFormError("Hãy kết bạn trong mục Bạn bè trước khi nhắn tin.");
                    return;
                }
                if (!(await conversationService.checkUserExists(value))) {
                    setFormError(`Không tìm thấy tài khoản "${value}".`);
                    return;
                }
                setSelected({ id: `0:${value}`, name: value, type: "direct" });
            } else {
                let roomName = value;
                if (action === "create") roomName = (await roomService.createRoom(value)).name;
                else await roomService.joinRoom(value);

                setRoomChanges(current => new Map(current).set(roomName, true));
                setFilter("group");
                setSearch("");
                setSelected({ id: `1:${roomName}`, name: roomName, type: "group" });
                setReload(current => current + 1);
                setNotice(action === "create" ? `Đã tạo nhóm "${roomName}".` : `Đã tham gia phòng "${roomName}".`);
            }
            dialog.current?.close();
        } catch (error) {
            setFormError(errorText(error, "Không thể hoàn tất thao tác."));
        } finally {
            setSubmitting(false);
        }
    }

    async function leaveRoom() {
        const room = selected;
        if (room?.type !== "group" || leaving || !connected) return;
        if (!window.confirm(`Rời phòng "${room.name}"?`)) return;
        setLeaving(true);
        try {
            await roomService.outRoom(room.name);
            setRoomChanges(current => new Map(current).set(room.name, false));
            setSelected(current => current?.id === room.id ? null : current);
            setReload(current => current + 1);
            setNotice(`Đã rời phòng "${room.name}".`);
        } catch (error) {
            setNotice(errorText(error, "Không thể rời phòng."));
        } finally {
            setLeaving(false);
        }
    }

    async function copyRoomName(roomName: string) {
        try {
            await navigator.clipboard.writeText(roomName);
            setNotice("Đã sao chép tên phòng.");
        } catch {
            setNotice(`Sao chép tên phòng thủ công: ${roomName}`);
        }
    }

    return (
        <div className={`chats-page${selected ? " chats-page--detail" : ""}`}>
            <ConversationActions user={username}>
            {friendsOpen ? (
                <FriendsPanel username={username} connected={connected} entries={relationships}
                              blocked={blockedUsers} presence={presence} act={friends.act}
                              loading={loading || friends.loading} error={listError || friends.error}
                              retry={() => setReload(current => current + 1)}
                              message={peer => {
                                  setSearch("");
                                  setFilter("all");
                                  openConversation("0:" + peer);
                                  setFriendsOpen(false);
                              }} />
            ) : <main className="chats-layout">
                <aside className="chats-sidebar" aria-label="Hộp thư">
                    <div className="inbox-toolbar" onKeyDown={event => {
                        if (event.key !== "Escape") return;
                        const menu = composeMenu.current;
                        if (menu?.open) {
                            menu.open = false;
                            menu.querySelector("summary")?.focus();
                        }
                    }}>
                        <div className="inbox-account" title={connected ? "Đã kết nối" : "Mất kết nối"}>
                            <span>{username || "Người dùng"}</span>
                        </div>
                        <details name="inbox-menu" ref={composeMenu} className="inbox-menu">
                            <summary ref={composeButton} className="inbox-icon" aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">
                                <SquarePen size={23} aria-hidden="true" />
                            </summary>
                            <div className="inbox-menu__panel inbox-menu__panel--right">
                                {(Object.keys(chatActions) as ChatAction[]).map(key => {
                                    const { title, icon: Icon } = chatActions[key];
                                    return <button key={key} type="button" disabled={!connected} onClick={() => openAction(key)}>
                                        <Icon size={18} aria-hidden="true" />{title}
                                    </button>;
                                })}
                            </div>
                        </details>
                    </div>

                    <ChatSearchBar value={search} onChange={setSearch} />
                    <div className="inbox-list-heading">
                        <h1>Tin nhắn</h1>
                        <button type="button" className="inbox-icon" aria-label="Tải lại" title="Tải lại"
                                disabled={!connected || loading} onClick={() => setReload(current => current + 1)}>
                            <RefreshCw size={17} aria-hidden="true" />
                        </button>
                    </div>
                    <ConversationFilters activeFilter={filter} totalCount={all.length} directCount={directCount}
                                         groupCount={all.length - directCount} onChange={setFilter} />

                    {listError && <p className="inbox-state" role="alert">{listError}</p>}
                    {all.length > 0 ? (
                        <ConversationList conversations={visible} onSelect={openConversation} />
                    ) : !listError && (
                        <p className="inbox-state" role="status">
                            {loading ? "Đang tải hộp thư..." : "Chưa có cuộc trò chuyện nào."}
                        </p>
                    )}
                </aside>

                <section className="chats-main" aria-label="Nội dung chat">
                    {selected ? (
                        <>
                            {selected.type === "group" && (
                                <div className="inbox-room-actions">
                                    <button type="button" onClick={() => void copyRoomName(selected.name)}>
                                        <Copy size={15} aria-hidden="true" /> Sao chép tên phòng
                                    </button>
                                    <button type="button" disabled={leaving || !connected} onClick={leaveRoom}>
                                        {leaving ? "Đang rời phòng..." : "Rời phòng"}
                                    </button>
                                </div>
                            )}
                            <div className="inbox-chat-body">
                                <ChatDetail key={JSON.stringify([selected.id, !!blockState])}
                                            blockState={blockState}
                                            conversationId={selected.id} name={selected.name}
                                            type={selected.type} online={selected.type === "direct" ? presence.get(selected.name) : undefined}
                                            onBack={() => setSelected(null)}
                                            onAudioCall={selected.type === "direct" ? () => videoCall.invite(selected.name, "audio") : undefined}
                                            onVideoCall={selected.type === "direct" ? () => videoCall.invite(selected.name) : undefined} />
                            </div>
                        </>
                    ) : <p className="inbox-placeholder">Chọn một cuộc trò chuyện để xem tin nhắn.</p>}
                </section>
            </main>}
            </ConversationActions>

            <BottomNavigation
                username={username}
                connected={connected}
                onLogoutError={setNotice}
                friendsOpen={friendsOpen}
                invitations={invitations}
                onView={open => {
                    if (open) setSelected(null);
                    setFriendsOpen(open);
                }}
            />
            {(notice || videoCall.notice) && (
                <div className="inbox-toast" role="status">
                    <span>{videoCall.notice || notice}</span>
                    <button type="button" className="inbox-icon" aria-label="Đóng thông báo" onClick={() => { setNotice(""); videoCall.clearNotice(); }}>
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
            )}

            {videoCall.call && (
                <VideoCall key={videoCall.call.id} peerName={videoCall.call.peer} status={videoCall.call.status} kind={videoCall.call.kind}
                           mediaStatus={videoCall.mediaStatus} localStream={videoCall.localStream} remoteStream={videoCall.remoteStream}
                           connectedAt={videoCall.connectedAt} remoteDevices={videoCall.remoteDevices}
                           devices={videoCall.devices} deviceNotice={videoCall.deviceNotice} onToggleDevice={videoCall.toggleDevice}
                           onAccept={videoCall.accept} onClose={videoCall.closeCall} />
            )}

            <dialog ref={dialog} className="inbox-dialog" aria-labelledby="inbox-dialog-title"
                    onCancel={event => { if (submitting) event.preventDefault(); }}
                    onClose={() => composeButton.current?.focus()}>
                <form onSubmit={submitAction}>
                    <div className="inbox-dialog__heading">
                        <h2 id="inbox-dialog-title">{fields.title}</h2>
                        <button type="button" className="inbox-icon" aria-label="Đóng" disabled={submitting}
                                onClick={() => dialog.current?.close()}><X size={21} aria-hidden="true" /></button>
                    </div>
                    <label htmlFor="inbox-action-name">{fields.label}</label>
                    <input ref={actionInput} id="inbox-action-name" value={name} autoComplete="off" required
                           maxLength={action === "direct" ? undefined : 40} disabled={submitting} onChange={event => {
                        setName(event.target.value);
                        setFormError("");
                    }} />
                    {action === "create" && (
                        <p className="inbox-hint">Chia sẻ tên phòng để bạn bè có thể tự tham gia.</p>
                    )}
                    {formError && <p className="inbox-form-error" role="alert">{formError}</p>}
                    <button type="submit" className="inbox-submit" disabled={submitting || !name.trim() || !connected}>
                        {submitting ? "Đang xử lý..." : fields.submit}
                    </button>
                </form>
            </dialog>
        </div>
    );
}
