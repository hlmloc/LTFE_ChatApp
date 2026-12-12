import { useRef, useState, type FormEvent } from "react";
import { ArrowUpFromLine, Inbox, MessageSquare, Plus, Search, UsersRound, UserMinus } from "lucide-react";
import type { BlockState } from "../../data/blockedUsers";
import { useConversationAction } from "../../hooks/useConversationAction";
import type { Relationship } from "../../data/friends";
import type { FriendPacket } from "../../data/messageProtocol";
import { conversationService } from "../../services/ConversationService";
import "./FriendsPanel.css";

const tabs = {
    friends: { title: "Tất cả bạn bè", icon: UsersRound, empty: "Bạn chưa có bạn bè. Chọn Thêm bạn để gửi lời mời." },
    received: { title: "Lời mời đã nhận", icon: Inbox, empty: "Bạn chưa nhận được lời mời nào." },
    sent: { title: "Lời mời đã gửi", icon: ArrowUpFromLine, empty: "Không có lời mời đang chờ phản hồi." },
    find: { title: "Tìm bạn mới", icon: Search, empty: "Nhập chính xác tên tài khoản để tìm bạn." },
};

type Props = {
    username: string | null;
    connected: boolean;
    entries: Map<string, Relationship>;
    blocked: ReadonlyMap<string, BlockState>;
    presence: Map<string, boolean>;
    act: (peer: string, action: FriendPacket["action"]) => void;
    message: (peer: string) => void;
    loading: boolean;
    error: string;
    retry: () => void;
};

export default function FriendsPanel({ username, connected, entries, blocked, presence, act, message, loading, error, retry }: Props) {
    const requestAction = useConversationAction();
    const [tab, setTab] = useState<keyof typeof tabs>("friends");
    const [query, setQuery] = useState("");
    const [found, setFound] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const sequence = useRef(0);
    const finding = tab === "find";
    const people = [...entries.keys()];
    const received = people.filter(name => entries.get(name)?.status === "received").length;
    const list = people.filter(name => entries.get(name)?.status === tab);
    const rows = finding ? (found && (!blocked.has(found) || blocked.get(found)?.blockedByMe) ? [found] : []) :
        list.filter(name => name.toLowerCase().includes(query.trim().toLowerCase()))
            .sort((a, b) => tab === "friends" ? a.localeCompare(b, "vi") :
                (entries.get(b)?.time ?? 0) - (entries.get(a)?.time ?? 0));

    function reset(value: string) {
        sequence.current++;
        setBusy(false);
        setFound("");
        setNotice("");
        setQuery(value);
    }

    async function search(event: FormEvent) {
        event.preventDefault();
        const value = query.trim();
        if (!finding || !value || busy) return;
        reset(query);
        if (value === username) return setNotice("Hãy nhập tên tài khoản khác.");
        const id = sequence.current;
        setBusy(true);
        try {
            const exists = await conversationService.checkUserExists(value);
            if (id !== sequence.current) return;
            if (exists && (!blocked.has(value) || blocked.get(value)?.blockedByMe)) setFound(value);
            else setNotice("Không tìm thấy tài khoản phù hợp.");
        } catch {
            if (id === sequence.current) setNotice("Không thể tìm tài khoản. Vui lòng thử lại.");
        } finally {
            if (id === sequence.current) setBusy(false);
        }
    }

    function change(name: string, action: FriendPacket["action"]) {
        if (action === "remove" && !window.confirm(`Hủy kết bạn với ${name}? Hai bạn sẽ không thể nhắn tin riêng.`)) return;
        setNotice("");
        try {
            act(name, action);
        } catch {
            setNotice("Không gửi được thay đổi. Hãy kiểm tra kết nối.");
        }
    }

    return <main className="friends">
        <aside>
            <h1>Bạn bè</h1>
            <nav aria-label="Danh mục bạn bè">
                {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key => {
                    const { title, icon: Icon } = tabs[key];
                    return <button key={key} aria-pressed={tab === key} onClick={() => { reset(""); setTab(key); }}>
                        <Icon size={20} />{title}
                        {key === "received" && received > 0 && <span className="friend-count">{received}</span>}
                    </button>;
                })}
            </nav>
        </aside>
        <section>
            <header>
                <h2>{tabs[tab].title}{!finding && ` (${list.length})`}</h2>
                {tab === "friends" && <button className="primary" onClick={() => { reset(""); setTab("find"); }}>
                    <Plus size={19} />Thêm bạn
                </button>}
            </header>
            {(finding || tab === "friends") && <form onSubmit={search}>
                <label><Search size={20} />
                    <input type="search" aria-label={tabs[tab].title} value={query} onChange={e => reset(e.target.value)}
                        placeholder={finding ? "Nhập tên tài khoản" : "Tìm trong danh sách bạn bè"} />
                </label>
                {finding && <button className="primary" disabled={!connected || busy || !query.trim()}>Tìm</button>}
            </form>}
            {!connected ? <p role="status">Đang chờ kết nối…</p> : error && <p role="alert">{error} <button onClick={retry}>Tải lại</button></p>}
            {notice && <p role="status">{notice}</p>}
            {!notice && connected && !error && !rows.length && <p role="status">
                {busy ? "Đang tìm…" : loading && !finding ? "Đang đồng bộ…" : list.length ? "Không có bạn bè phù hợp." : tabs[tab].empty}
            </p>}
            {rows.map(name => {
                const entry = entries.get(name);
                const online = presence.get(name);
                return <article key={name}>
                    <span className="conversation-item__avatar conversation-item__avatar--blue" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
                    <div className="friend-name"><strong>{name}</strong>
                        {entry?.status === "friends" ? <small>
                            <i className={online ? "online" : ""} />
                            {online === undefined ? "Bạn bè" : online ? "Đang hoạt động" : "Ngoại tuyến"}
                        </small> : entry && <small>
                            {entry.status === "sent" ? "Đã gửi" : "Đã nhận"} · {new Date(entry.time).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                        </small>}
                    </div>
                    <fieldset disabled={!connected}>
                        {blocked.get(name)?.blockedByMe && <button onClick={() => requestAction("unblock", name, "0:" + name)}>Bỏ chặn</button>}
                        {!entry && !blocked.has(name) && <button className="primary" disabled={loading || !!error} onClick={() => change(name, "request")}><Plus size={18} />Kết bạn</button>}
                        {entry?.status === "sent" && <button onClick={() => change(name, "cancel")}>Thu hồi</button>}
                        {entry?.status === "received" && <>
                            <button className="primary" onClick={() => change(name, "accept")}>Chấp nhận</button>
                            <button onClick={() => change(name, "decline")}>Từ chối</button>
                        </>}
                        {entry?.status === "friends" && <>
                            <button className="chat" onClick={() => message(name)}><MessageSquare size={18} />Nhắn tin</button>
                            <button title="Hủy kết bạn" aria-label={`Hủy kết bạn với ${name}`} onClick={() => change(name, "remove")}><UserMinus size={17} /></button>
                        </>}
                    </fieldset>
                </article>;
            })}
        </section>
    </main>;
}
