import { ArrowDown, MoreHorizontal } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import { getEditTargetId, resolveMessages, type DisplayMessage } from "../../data/messageProtocol";
import { parseStickerMessage } from "../../data/stickers";
import type { RootState } from "../../store/Store";
import { addMessage } from "../../store/slice/messageSlice";
import { messageService } from "../../services/MessageService";
import { watchVisibleMessages } from "./watchVisibleMessages";
import MessageBubble from "./MessageBubble";
import MessageSearchBar from "./MessageSearchBar";
import { matchesMessage } from "../../data/messageSearch";
import { useClipboardFeedback } from "../../hooks/useClipboardFeedback";
import "./MessageList.css";

type MessageListProps = {
    searchOpen: boolean;
    searchQuery: string;
    onSearchChange: (value: string) => void;
    onCloseSearch: () => void;
    blocked?: boolean;
    peerName?: string;
    labelFor: (author: string) => string;
    loadingMore?: boolean;
    hasMore?: boolean;
    onLoadMore?: () => void;
    onEdit: (message: DisplayMessage) => void;
    onReply: (message: DisplayMessage) => void;
    onRecall: (message: DisplayMessage) => void;
};

function formatMessageTime(value: string): string {
    if (!value?.trim()) return "";
    const date = new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, "$1T$2"));
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour12: false,
    });
}

function isNearBottom(list: HTMLDivElement) {
    return list.scrollHeight - list.scrollTop - list.clientHeight <= 80;
}

export default function MessageList({
                                        searchOpen,
                                        searchQuery,
                                        onSearchChange,
                                        onCloseSearch,
                                        blocked = false,
                                        peerName,
                                        labelFor,
                                        loadingMore = false,
                                        hasMore = false,
                                        onLoadMore,
                                        onEdit,
                                        onReply,
                                        onRecall,
                                    }: MessageListProps) {
    const dispatch = useDispatch();
    const { copy, feedback } = useClipboardFeedback();
    const chatName = useSelector((state: RootState) => state.messages.currentChatName);
    const messages = useSelector((state: RootState) => state.messages.messages);
    const loading = useSelector((state: RootState) => state.messages.loading);
    const error = useSelector((state: RootState) => state.messages.error);
    const currentUsername = useSelector((state: RootState) => state.auth.username);

    const visibleMessages = useMemo(() => resolveMessages(messages), [messages]);
    const seenMessage = peerName && peerName === chatName
        ? visibleMessages.filter(message =>
            message.name === currentUsername && message.to === peerName && message.seenByRecipient
        ).slice(-1)[0]
        : undefined;

    const readerName = peerName ? labelFor(peerName) : undefined;
    const readerInitials = readerName?.trim().slice(0, 2).toUpperCase();
    const query = searchOpen ? searchQuery.trim() : "";
    const items = useMemo(() => visibleMessages.map((message, index) => ({
        message,
        key: message.messageId
            ? `${message.name}:${message.messageId}`
            : `legacy:${message.id}:${index}`,
    })), [visibleMessages]);
    const results = useMemo(() => query ? items.filter(({ message }) => matchesMessage(message, query)) : [], [items, query]);
    const resultKeys = useMemo(() => new Set(results.map(({ key }) => key)), [results]);
    const [selectedKey, setSelectedKey] = useState<string>();
    const [openActionKey, setOpenActionKey] = useState<string | null>(null);
    const selectedIndex = results.findIndex(({ key }) => key === selectedKey);
    const activeIndex = selectedIndex >= 0 ? selectedIndex : results.length - 1;
    const activeKey = results[activeIndex]?.key;
    const listRef = useRef<HTMLDivElement>(null);
    const activeRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const openActionsRef = useRef<HTMLDivElement>(null);
    const followLatest = useRef(true);
    const scrollSnapshotRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
    const prevItemsLengthRef = useRef(0);
    const [showLatest, setShowLatest] = useState(false);

    const syncScroll = useCallback(() => {
        const list = listRef.current;
        if (!list) return;

        if (loading || error) {
            followLatest.current = true;
            scrollSnapshotRef.current = null;
            setShowLatest(false);
            return;
        }

        if (searchOpen || loadingMore) {
            followLatest.current = false;
            return;
        }

        if (followLatest.current) list.scrollTop = list.scrollHeight;
        followLatest.current = isNearBottom(list);
        setShowLatest(!followLatest.current);
    }, [loading, loadingMore, error, searchOpen]);

    useLayoutEffect(() => {
        const list = listRef.current;

        if (
            list &&
            scrollSnapshotRef.current &&
            !loadingMore &&
            items.length > prevItemsLengthRef.current
        ) {
            const delta = list.scrollHeight - scrollSnapshotRef.current.scrollHeight;
            if (delta > 0) {
                list.scrollTop = scrollSnapshotRef.current.scrollTop + delta;
            }
            scrollSnapshotRef.current = null;
            followLatest.current = isNearBottom(list);
            setShowLatest(!followLatest.current);
            prevItemsLengthRef.current = items.length;
            return;
        }

        prevItemsLengthRef.current = items.length;
        syncScroll();
    }, [items, loadingMore, syncScroll]);

    useLayoutEffect(() => {
        const list = listRef.current;
        const content = contentRef.current;
        if (!list || !content) return;

        const observer = new ResizeObserver(syncScroll);
        observer.observe(list);
        observer.observe(content);
        return () => observer.disconnect();
    }, [syncScroll]);

    useEffect(() => {
        const list = listRef.current;
        if (
            !list ||
            loading ||
            loadingMore ||
            !hasMore ||
            error ||
            searchOpen ||
            !onLoadMore ||
            items.length === 0
        ) {
            return;
        }

        if (list.scrollHeight <= list.clientHeight + 80) {
            scrollSnapshotRef.current = {
                scrollHeight: list.scrollHeight,
                scrollTop: list.scrollTop,
            };
            onLoadMore();
        }
    }, [items.length, loading, loadingMore, hasMore, error, searchOpen, onLoadMore]);

    useEffect(() => {
        if (!openActionKey) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (
                event.target instanceof Node &&
                !openActionsRef.current?.contains(event.target)
            ) {
                setOpenActionKey(null);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setOpenActionKey(null);
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [openActionKey]);

    useLayoutEffect(() => {
        const container = openActionsRef.current;
        const list = listRef.current;
        if (!openActionKey || !container || !list) return;

        const trigger = container.querySelector<HTMLButtonElement>(".message-actions__trigger");
        const panel = container.querySelector<HTMLElement>(".message-actions__panel");
        if (!trigger || !panel) return;

        delete container.dataset.placement;
        delete container.dataset.align;

        const listRect = list.getBoundingClientRect();
        const triggerRect = trigger.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const isMine = container.closest(".message-item")?.classList.contains("mine") ?? false;

        const fitsSide = isMine
            ? triggerRect.left - panelRect.width - 6 >= listRect.left + 8
            : triggerRect.right + panelRect.width + 6 <= listRect.right - 8;

        if (!fitsSide) {
            container.dataset.align = "edge";
        }

        const spaceBelow = listRect.bottom - (fitsSide ? triggerRect.top : triggerRect.bottom) - 8;
        const spaceAbove = (fitsSide ? triggerRect.bottom : triggerRect.top) - listRect.top - 8;

        if (spaceBelow < panelRect.height && spaceAbove > spaceBelow) {
            container.dataset.placement = "up";
        }

        panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [openActionKey]);

    function handleScroll() {
        const list = listRef.current;
        if (!list || loading || error || searchOpen) return;

        if (list.scrollTop <= 80 && hasMore && !loadingMore && onLoadMore) {
            scrollSnapshotRef.current = {
                scrollHeight: list.scrollHeight,
                scrollTop: list.scrollTop,
            };
            onLoadMore();
        }

        followLatest.current = isNearBottom(list);
        setShowLatest(!followLatest.current);
    }

    function scrollToLatest() {
        const list = listRef.current;
        if (!list) return;
        followLatest.current = true;
        list.scrollTop = list.scrollHeight;
        setShowLatest(false);
    }

    useEffect(() => {
        if (!activeKey || loading || error) return;
        const list = listRef.current;
        const target = activeRef.current;
        if (!list || !target) return;

        const listRect = list.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        list.scrollTop += targetRect.top - listRect.top - (list.clientHeight - targetRect.height) / 2;
    }, [activeKey, query, loading, error]);

    useEffect(() => {
        const list = listRef.current;
        if (blocked || !list || loading || error || !currentUsername || !peerName || peerName !== chatName) return;

        let lastRead = -1;
        visibleMessages.forEach((message, index) => {
            if (message.name === peerName && message.to === currentUsername && message.seenByRecipient) {
                lastRead = index;
            }
        });

        return watchVisibleMessages(list, lastRead, index => {
            const targetId = getEditTargetId(visibleMessages[index]);
            if (targetId) dispatch(addMessage(messageService.sendSeen(peerName, currentUsername, targetId)));
        });
    }, [blocked, visibleMessages, currentUsername, peerName, chatName, loading, error, dispatch]);

    function navigate(direction: -1 | 1) {
        if (!results.length) return;
        const nextIndex = (activeIndex + direction + results.length) % results.length;
        setSelectedKey(results[nextIndex].key);
    }

    function changeSearch(value: string) {
        setSelectedKey(undefined);
        onSearchChange(value);
    }

    function closeSearch() {
        setSelectedKey(undefined);
        onCloseSearch();
    }

    return (
        <>
            {searchOpen && (
                <MessageSearchBar
                    value={searchQuery}
                    count={query && !loading && !error ? results.length : undefined}
                    position={activeIndex + 1}
                    onChange={changeSearch}
                    onNavigate={navigate}
                    onClose={closeSearch}
                />
            )}
            <div className="message-list-wrapper">
                <div className="message-list-container" ref={listRef} onScroll={handleScroll}>
                    <div className="message-list-content" ref={contentRef}>
                        {loadingMore && (
                            <p className="message-load-more">Đang tải tin nhắn cũ hơn...</p>
                        )}
                        {loading ? <p>Đang tải tin nhắn...</p> : error ? <p>{error}</p> : items.length === 0 ? (
                            <p>Chưa có tin nhắn nào.</p>
                        ) : items.map(({ message, key }, index) => {
                            const prevMsg = items[index - 1]?.message;
                            const nextMsg = items[index + 1]?.message;

                            const isMine = message.name === currentUsername;
                            const isGroup = message.type === 1 || !peerName;
                            const isFirstInGroup = !prevMsg || prevMsg.name !== message.name || Boolean(message.replyTo);
                            const isLastInGroup = !nextMsg || nextMsg.name !== message.name || Boolean(nextMsg.replyTo);

                            const canManageMessage =
                                isMine && !message.recalled && Boolean(getEditTargetId(message));
                            const canEdit = isMine &&
                                !message.attachment && !message.call &&
                                !message.recalled &&
                                Boolean(getEditTargetId(message)) &&
                                !parseStickerMessage(message.mes);
                            const canCopy = !message.recalled && !message.attachment && !message.call && !parseStickerMessage(message.mes);
                            const sentAt = formatMessageTime(message.createAt);
                            const side = isMine ? "mine" : "other";
                            const matched = resultKeys.has(key);
                            const active = key === activeKey;
                            const menuOpen = openActionKey === key;

                            return (
                                <div
                                    key={key}
                                    data-read-index={peerName && message.name === peerName && message.to === currentUsername && getEditTargetId(message) ? index : undefined}
                                    ref={active ? activeRef : undefined}
                                    className={`message-item ${side}${!isLastInGroup ? " message-item--grouped" : ""}${matched ? " message-item--matched" : ""}${active ? " message-item--active-match" : ""}`}
                                >
                                    {message.replyTo && (
                                        <div className="message-reply">
                                            {labelFor(message.replyTo.author)} · {message.replyTo.text}
                                        </div>
                                    )}

                                    <div className="message-item__line" title={sentAt ? `Đã gửi: ${sentAt}` : undefined}>
                                        <MessageBubble
                                            text={message.mes}
                                            isMine={isMine}
                                            senderName={labelFor(message.name)}
                                            createdAt={message.createAt}
                                            isGroup={isGroup}
                                            isFirstInGroup={isFirstInGroup}
                                            isLastInGroup={isLastInGroup}
                                            attachment={message.attachment}
                                            call={message.call}
                                            recalled={message.recalled}
                                            edited={Boolean(message.edited && !message.recalled)}
                                        />

                                        {!blocked && !message.recalled && (
                                            <div
                                                ref={menuOpen ? openActionsRef : undefined}
                                                className={`message-actions${menuOpen ? " message-actions--open" : ""}`}
                                            >
                                                <button
                                                    type="button"
                                                    className="message-actions__trigger"
                                                    aria-label="Thao tác với tin nhắn"
                                                    aria-haspopup="menu"
                                                    aria-expanded={menuOpen}
                                                    onClick={() => setOpenActionKey(current => current === key ? null : key)}
                                                >
                                                    <MoreHorizontal size={18} aria-hidden="true" />
                                                </button>

                                                {menuOpen && (
                                                    <div className="message-actions__panel" role="menu">
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            onClick={() => {
                                                                setOpenActionKey(null);
                                                                onReply(message);
                                                            }}
                                                        >
                                                            Trả lời
                                                        </button>

                                                        {canCopy && (
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionKey(null);
                                                                    void copy(message.mes);
                                                                }}
                                                            >
                                                                Sao chép
                                                            </button>
                                                        )}

                                                        {canEdit && (
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionKey(null);
                                                                    onEdit(message);
                                                                }}
                                                            >
                                                                Chỉnh sửa
                                                            </button>
                                                        )}

                                                        {canManageMessage && (
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionKey(null);
                                                                    onRecall(message);
                                                                }}
                                                            >
                                                                Gỡ tin nhắn
                                                            </button>
                                                        )}
                                                        {sentAt && <span className="message-actions__time">{sentAt}</span>}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {message === seenMessage && readerInitials && (
                                        <span
                                            className="message-item__seen"
                                            role="img"
                                            aria-label={`${readerName} đã xem`}
                                            title={`${readerName} đã xem`}>
                                            {readerInitials}
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className="message-copy-feedback" role="status">{feedback}</div>
                {showLatest && !searchOpen && !loading && !error && (
                    <button
                        type="button"
                        className="message-scroll-latest"
                        aria-label="Đến tin nhắn mới nhất"
                        title="Đến tin nhắn mới nhất"
                        onClick={scrollToLatest}
                    >
                        <ArrowDown size={20} aria-hidden="true" />
                    </button>
                )}
            </div>
        </>
    );
}
