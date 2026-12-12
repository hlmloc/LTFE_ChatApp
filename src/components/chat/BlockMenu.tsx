import { useId, useRef } from "react";
import { Ban, Ellipsis, Trash2, Unlock } from "lucide-react";

import { setBlocked, useBlock } from "../../data/blockedUsers";
import { clearLocalHistory } from "../../data/localHistory";

type BlockMenuProps = {
    user: string;
    peer: string;
    id: string;
    direct: boolean;
};

export default function BlockMenu({
    user,
    peer,
    id: conversationId,
    direct,
}: BlockMenuProps) {
    const menu = useRef<HTMLDivElement>(null);

    const id = useId();

    const blocked = Boolean(useBlock(user, peer));

    return (
        <>
            <button
                type="button"
                className="block-trigger"
                popoverTarget={id}
                aria-label={`Tùy chọn hội thoại với ${peer}`}
                onClick={e => {
                    const trigger = e.currentTarget;
                    requestAnimationFrame(() => {
                        const pop = menu.current;
                        if (!pop?.matches(":popover-open")) return;
                        const rect = trigger.getBoundingClientRect();
                        const left = Math.min(innerWidth - pop.offsetWidth - 6, rect.right - pop.offsetWidth);
                        const top = rect.bottom + pop.offsetHeight + 10 < innerHeight
                            ? rect.bottom + 5 : rect.top - pop.offsetHeight - 5;
                        pop.style.left = Math.max(6, left) + "px";
                        pop.style.top = Math.max(6, top) + "px";
                    });
                }}
            >
                <Ellipsis size={19} />
            </button>

            <div
                id={id}
                ref={menu}
                popover="auto"
                className="block-pop"
            >
                <button
                    type="button"
                    onClick={() => {
                        menu.current?.hidePopover();

                        if (window.confirm(`Xóa toàn bộ tin nhắn trong cuộc trò chuyện với ${peer} trên trình duyệt này? Những người khác vẫn giữ lịch sử.`)) {
                            clearLocalHistory(user, conversationId);
                        }
                    }}
                >
                    <Trash2 size={17} aria-hidden="true" />
                    Xóa cuộc hội thoại
                </button>
                {direct && (
                    <button type="button" onClick={() => {
                        menu.current?.hidePopover();
                        setBlocked(user, peer, !blocked);
                    }}>
                        {blocked ? <Unlock size={17} /> : <Ban size={17} />}
                        {blocked ? "Bỏ chặn" : "Chặn"}
                    </button>
                )}
            </div>
        </>
    );
}
