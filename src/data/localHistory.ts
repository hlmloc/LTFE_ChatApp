import type { Message } from "../types/message";

const listeners = new Set<(user: string, id: string) => void>();

function prefix(user: string) {
    return `ltfe:cleared:${JSON.stringify(user)}:`;
}

export function clearLocalHistory(user: string, id: string) {
    try {
        localStorage.setItem(prefix(user) + id, String(Date.now()));
    } catch {
        return "Không thể xóa lịch sử. Hãy kiểm tra quyền lưu trữ của trình duyệt.";
    }
    listeners.forEach(notify => notify(user, id));
}

export function onHistoryCleared(user: string, notify: (id: string) => void) {
    const key = prefix(user);
    function local(owner: string, id: string) {
        if (user === owner) notify(id);
    }
    function storage(event: StorageEvent) {
        if (event.newValue && event.key?.startsWith(key)) notify(event.key.slice(key.length));
    }
    listeners.add(local);
    window.addEventListener("storage", storage);
    return () => {
        listeners.delete(local);
        window.removeEventListener("storage", storage);
    };
}

export function historyCutoff(user: string | null, id: string) {
    try {
        return user ? Number(localStorage.getItem(prefix(user) + id)) : 0;
    } catch {
        return 0;
    }
}

export function localHistory(user: string | null, id: string, rows: Message[]) {
    const cutoff = historyCutoff(user, id);
    if (!cutoff) return rows;
    return rows.filter(row => Date.parse(row.createAt?.replace(" ", "T")) > cutoff);
}
