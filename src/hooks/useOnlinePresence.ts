import { useEffect, useState } from "react";
import { conversationService } from "../services/ConversationService";

const REFRESH_DELAY_MS = 10_000;
const EMPTY_PRESENCE = new Map<string, boolean>();

export function useOnlinePresence(account: string | null, peers: string[]) {
    // Giữ thứ tự ưu tiên và loại tên trùng.
    // Dùng chuỗi để effect chỉ chạy lại khi danh sách tên thực sự thay đổi.
    const peerKey = JSON.stringify([...new Set(peers)]);

    const [snapshot, setSnapshot] = useState({
        account,
        values: EMPTY_PRESENCE,
    });

    useEffect(() => {
        if (!account) {
            setSnapshot({ account, values: EMPTY_PRESENCE });
            return;
        }

        const names: string[] = JSON.parse(peerKey);
        if (names.length === 0) return;

        let active = true;
        let running = false;
        let timer: number | undefined;

        async function refresh() {
            if (!active || running || document.hidden) return;

            window.clearTimeout(timer);
            running = true;

            for (const name of names) {
                if (!active || document.hidden) break;

                let online: boolean | undefined;

                try {
                    online = await conversationService.checkUserOnline(name);
                } catch {
                    // Chưa xác nhận được trạng thái của người này.
                    online = undefined;
                }

                if (!active) break;

                const result = online;
                setSnapshot(previous => {
                    const values = previous.account === account
                        ? previous.values
                        : EMPTY_PRESENCE;

                    if (previous.account === account && values.get(name) === result) {
                        return previous;
                    }

                    const next = new Map(values);

                    if (result === undefined) {
                        next.delete(name);
                    } else {
                        next.set(name, result);
                    }

                    return { account, values: next };
                });
            }

            running = false;

            if (active && !document.hidden) {
                timer = window.setTimeout(refresh, REFRESH_DELAY_MS);
            }
        }

        void refresh();
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("focus", refresh);

        return () => {
            active = false;
            window.clearTimeout(timer);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("focus", refresh);
        };
    }, [account, peerKey]);

    return account && snapshot.account === account
        ? snapshot.values
        : EMPTY_PRESENCE;
}
