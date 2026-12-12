import { ChevronLeft, Info, Palette, Phone, Search, Video } from "lucide-react";
import "./ChatHeader.css";

type ChatHeaderProps = {
    name?: string;
    isGroup: boolean;
    onBack?: () => void;
    online?: boolean;
    blocked?: boolean;
    searchOpen: boolean;
    onSearchToggle: () => void;
    onAudioCall?: () => void;
    onVideoCall?: () => void;
    infoOpen?: boolean;
    onInfoToggle?: () => void;
};

export default function ChatHeader({
                                       name,
                                       isGroup,
                                       onBack,
                                       online,
                                       blocked = false,
                                       searchOpen,
                                       onSearchToggle,
                                       onAudioCall,
                                       onVideoCall,
                                       infoOpen = false,
                                       onInfoToggle,
                                   }: ChatHeaderProps) {
    return (
        <div className="chat-header-container">
            <div className="header-left">
                <button
                    type="button"
                    className="btn-header-icon"
                    onClick={onBack}
                    aria-label="Quay lại danh sách"
                >
                    <ChevronLeft size={28} />
                </button>

                <span
                    className={`header-avatar header-avatar--${isGroup ? "group" : "direct"}`}
                    aria-hidden="true"
                >
                    {isGroup ? <Palette size={24} /> : name?.slice(0, 2).toUpperCase()}
                    {!blocked && !isGroup && online === true && <span className="header-avatar__online" />}
                </span>

                <div className="header-user-info">
                    <span className="user-name">
                        {name ?? "Cuộc trò chuyện"}
                    </span>
                    {blocked ? (
                        <span className="user-status">Đã chặn</span>
                    ) : online !== undefined && (
                        <span className="user-status">{online ? "Đang trực tuyến" : "Ngoại tuyến"}</span>
                    )}
                </div>
            </div>

            {!blocked && (
                <div className="header-right">
                    <button
                        type="button"
                        className={`btn-header-icon${searchOpen ? " btn-header-icon--active" : ""}`}
                        aria-label="Tìm kiếm tin nhắn"
                        title="Tìm kiếm tin nhắn"
                        aria-expanded={searchOpen}
                        onClick={onSearchToggle}
                    >
                        <Search size={22} />
                    </button>
                    <button
                        type="button"
                        className="btn-header-icon"
                        aria-label="Gọi thoại"
                        title={onAudioCall ? "Gọi thoại" : "Chỉ hỗ trợ gọi thoại cá nhân"}
                        aria-haspopup="dialog"
                        disabled={!onAudioCall}
                        onClick={onAudioCall}
                    >
                        <Phone size={22} />
                    </button>

                    <button
                        type="button"
                        className="btn-header-icon"
                        aria-label="Gọi video"
                        title={onVideoCall ? "Gọi video" : "Chỉ hỗ trợ gọi video cá nhân"}
                        aria-haspopup="dialog"
                        disabled={!onVideoCall}
                        onClick={onVideoCall}
                    >
                        <Video size={24} />
                    </button>

                    {onInfoToggle && (
                        <button
                            type="button"
                            className={`btn-header-icon${infoOpen ? " btn-header-icon--active" : ""}`}
                            aria-label="Thông tin đoạn chat"
                            title="Thông tin đoạn chat"
                            aria-pressed={infoOpen}
                            onClick={onInfoToggle}
                        >
                            <Info size={22} />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
