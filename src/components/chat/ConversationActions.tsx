import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionContext, type Action } from "../../hooks/useConversationAction";
import { setBlocked } from "../../data/blockedUsers";
import { clearLocalHistory } from "../../data/localHistory";

const actions = {
    delete: { label: "Xóa", title: "Xóa hội thoại với", description: "Chỉ xóa trên trình duyệt này." },
    block: { label: "Chặn", title: "Chặn", description: "Hai bạn sẽ không thể nhắn tin riêng hoặc gọi cho nhau." },
    unblock: { label: "Bỏ chặn", title: "Bỏ chặn", description: "Người này sẽ được gỡ khỏi danh sách bạn đã chặn." },
};

export function ConversationActions({ user, children }: { user: string | null; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [pending, setPending] = useState<{ action: Action; peer: string; id: string } | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        if (pending) dialog.current?.showModal();
    }, [pending]);

    function confirm() {
        if (!pending || !user) return;
        const { action, peer, id } = pending;
        const problem = action === "delete"
            ? clearLocalHistory(user, id)
            : setBlocked(user, peer, action === "block");
        if (problem) setError(problem);
        else dialog.current?.close();
    }

    return (
        <ActionContext.Provider value={(action, peer, id) => {
            setError("");
            setPending({ action, peer, id });
        }}>
            {children}
            <dialog ref={dialog} className="inbox-dialog conversation-confirm"
                    aria-labelledby="conversation-title" aria-describedby="conversation-description"
                    onClose={() => setPending(null)}>
                {pending && <>
                    <h2 id="conversation-title">{actions[pending.action].title} {pending.peer}?</h2>
                    <p id="conversation-description">{actions[pending.action].description}</p>
                    {error && <p role="alert">{error}</p>}
                    <footer>
                        <button type="button" onClick={() => dialog.current?.close()}>Hủy</button>
                        <button type="button" className={pending.action === "unblock" ? "restore" : "danger"}
                                onClick={confirm}>{actions[pending.action].label}</button>
                    </footer>
                </>}
            </dialog>
        </ActionContext.Provider>
    );
}
