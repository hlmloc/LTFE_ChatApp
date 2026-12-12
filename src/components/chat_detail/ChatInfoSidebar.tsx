import { useEffect, useRef, useState } from "react";
import {
    ArrowLeft,
    Ban,
    ChevronDown,
    ChevronRight,
    Copy,
    ExternalLink,
    FileText,
    Image as ImageIcon,
    Link2,
    LogOut,
    WandSparkles,
    Pencil,
    Pin,
    Search,
    Trash2,
    UserPen,
    UserPlus,
    Users,
    X,
} from "lucide-react";
import "./ChatInfoSidebar.css";

export type SidebarMemberItem = {
    id: string;
    name: string;
    role?: "admin" | "member";
    online?: boolean;
    avatarUrl?: string;
};

export type SidebarMediaItem = {
    id: string;
    url: string;
    sender?: string;
};

export type SidebarFileItem = {
    id: string;
    name: string;
    size?: string;
    date?: string;
    url?: string;
};

export type SidebarLinkItem = {
    id: string;
    title?: string;
    url: string;
    date?: string;
};

type ChatInfoSidebarProps = {
    name: string;
    type: "direct" | "group";
    online?: boolean;
    onClose: () => void;
    onOpenSearch: () => void;
    pinned?: boolean;
    onPinToggle?: (pinned: boolean) => void;
    onOpenTheme?: () => void;
    onOpenNickname?: () => void;
    onBlockMessages?: () => void;
    members?: SidebarMemberItem[] | null;
    onAddMember?: () => void;
    onCopyRoomName?: () => void;
    onLeaveRoom?: () => void;
    canLeaveRoom?: boolean;
    leavingRoom?: boolean;
    mediaItems?: SidebarMediaItem[];
    fileItems?: SidebarFileItem[];
    linkItems?: SidebarLinkItem[];
    onDeleteConversation?: () => void;
};

type SectionKey = "members" | "management" | "customize" | "media" | "files" | "links" | "privacy";
type ArchiveTab = "media" | "files" | "links";

export default function ChatInfoSidebar({
                                            name,
                                            type,
                                            online,
                                            onClose,
                                            onOpenSearch,
                                            pinned: controlledPinned,
                                            onPinToggle,
                                            onOpenTheme,
                                            onOpenNickname,
                                            onBlockMessages,
                                            members,
                                            onAddMember,
                                            onCopyRoomName,
                                            onLeaveRoom,
                                            canLeaveRoom = false,
                                            leavingRoom = false,
                                            mediaItems = [],
                                            fileItems = [],
                                            linkItems = [],
                                            onDeleteConversation,
                                        }: ChatInfoSidebarProps) {
    const [localPinned, setLocalPinned] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [confirmLeave, setConfirmLeave] = useState(false);
    const leaveDialog = useRef<HTMLDialogElement>(null);
    const [membersViewOpen, setMembersViewOpen] = useState(false);
    const [archiveTab, setArchiveTab] = useState<ArchiveTab | null>(null);
    const [previewImage, setPreviewImage] = useState<string | null>(null);

    const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
        members: true,
        management: true,
        customize: true,
        media: true,
        files: true,
        links: true,
        privacy: true,
    });

    const isPinned = controlledPinned ?? localPinned;
    const isMembersSubView = type === "group" && membersViewOpen;
    const hasSubView = Boolean(archiveTab) || isMembersSubView;
    const initials = name.trim().slice(0, 2).toUpperCase() || "?";
    const memberLabel = members === undefined ? "Đang tải thành viên..." :
        members === null ? "Chưa có thông tin thành viên" : `${members.length} thành viên`;
    const ownerName = members?.find(member => member.role === "admin")?.name;

    useEffect(() => {
        const dialog = leaveDialog.current;
        if (!dialog) return;
        if (confirmLeave && !dialog.open) dialog.showModal();
        if (!confirmLeave && dialog.open) dialog.close();
        return () => {
            if (dialog.open) dialog.close();
        };
    }, [confirmLeave]);

    function toggleSection(key: SectionKey) {
        setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));
    }

    function handleTogglePin() {
        const next = !isPinned;
        setLocalPinned(next);
        onPinToggle?.(next);
    }

    function handleBackFromSubView() {
        setArchiveTab(null);
        setMembersViewOpen(false);
    }

    return (
        <aside className="chat-info-sidebar" aria-label="Thông tin hội thoại">
            <div className="chat-info-sidebar__header">
                {hasSubView && (
                    <button
                        type="button"
                        className="chat-info-sidebar__icon-btn chat-info-sidebar__icon-btn--left"
                        aria-label="Quay lại"
                        onClick={handleBackFromSubView}
                    >
                        <ArrowLeft size={18} />
                    </button>
                )}

                <h3 className="chat-info-sidebar__title">
                    {isMembersSubView
                        ? members ? `Thành viên (${members.length})` : "Thành viên nhóm"
                        : archiveTab
                            ? "Kho lưu trữ"
                            : type === "group"
                                ? "Thông tin nhóm"
                                : "Thông tin hội thoại"}
                </h3>

                <button
                    type="button"
                    className="chat-info-sidebar__icon-btn chat-info-sidebar__icon-btn--right"
                    aria-label="Đóng thông tin hội thoại"
                    title="Đóng"
                    onClick={onClose}
                >
                    <X size={18} />
                </button>
            </div>

            {isMembersSubView ? (
                <div className="chat-info-sidebar__scroll">
                    <div className="chat-info-members-top">
                        <button
                            type="button"
                            className="chat-info-add-member-btn"
                            onClick={onAddMember}
                        >
                            <UserPlus size={16} />
                            <span>Thêm thành viên</span>
                        </button>
                    </div>

                    {!members || members.length === 0 ? (
                        <div className="chat-info-empty chat-info-empty--large">
                            <Users size={28} />
                            <span>{members ? "Chưa có thành viên" : memberLabel}</span>
                        </div>
                    ) : (
                        <div className="chat-info-list">
                            {members.map(member => {
                                const memberInitials = member.name.trim().slice(0, 2).toUpperCase() || "?";
                                return (
                                    <div key={member.id} className="chat-info-member-row">
                                        <div className="chat-info-member-row__avatar">
                                            {member.avatarUrl ? (
                                                <img src={member.avatarUrl} alt={member.name} />
                                            ) : (
                                                <span>{memberInitials}</span>
                                            )}
                                            {member.online && (
                                                <span className="chat-info-member-row__online" />
                                            )}
                                        </div>

                                        <div className="chat-info-member-row__body">
                                            <span className="chat-info-member-row__name">{member.name}</span>
                                            <span className="chat-info-member-row__role">
                                                {member.role === "admin" ? "Trưởng nhóm" : "Thành viên"}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : archiveTab ? (
                <div className="chat-info-archive">
                    <div className="chat-info-archive__tabs" role="tablist">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={archiveTab === "media"}
                            className={`chat-info-archive__tab${archiveTab === "media" ? " is-active" : ""}`}
                            onClick={() => setArchiveTab("media")}
                        >
                            Ảnh/Video
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={archiveTab === "files"}
                            className={`chat-info-archive__tab${archiveTab === "files" ? " is-active" : ""}`}
                            onClick={() => setArchiveTab("files")}
                        >
                            File
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={archiveTab === "links"}
                            className={`chat-info-archive__tab${archiveTab === "links" ? " is-active" : ""}`}
                            onClick={() => setArchiveTab("links")}
                        >
                            Link
                        </button>
                    </div>

                    <div className="chat-info-sidebar__scroll">
                        {archiveTab === "media" && (
                            mediaItems.length === 0 ? (
                                <div className="chat-info-empty chat-info-empty--large">
                                    <ImageIcon size={28} />
                                    <span>Chưa có Ảnh/Video nào được chia sẻ</span>
                                </div>
                            ) : (
                                <div className="chat-info-media-grid chat-info-media-grid--full">
                                    {mediaItems.map(item => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className="chat-info-media-tile"
                                            onClick={() => setPreviewImage(item.url)}
                                        >
                                            <img src={item.url} alt="Ảnh chia sẻ" loading="lazy" />
                                        </button>
                                    ))}
                                </div>
                            )
                        )}

                        {archiveTab === "files" && (
                            fileItems.length === 0 ? (
                                <div className="chat-info-empty chat-info-empty--large">
                                    <FileText size={28} />
                                    <span>Chưa có File nào được chia sẻ</span>
                                </div>
                            ) : (
                                <div className="chat-info-list">
                                    {fileItems.map(file => (
                                        <a
                                            key={file.id}
                                            href={file.url ?? "#"}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="chat-info-file-row"
                                        >
                                            <span className="chat-info-file-row__badge">
                                                <FileText size={18} />
                                            </span>
                                            <span className="chat-info-file-row__body">
                                                <span className="chat-info-file-row__name">{file.name}</span>
                                                <span className="chat-info-file-row__meta">
                                                    {[file.size, file.date].filter(Boolean).join(" · ") || "Tệp đính kèm"}
                                                </span>
                                            </span>
                                        </a>
                                    ))}
                                </div>
                            )
                        )}

                        {archiveTab === "links" && (
                            linkItems.length === 0 ? (
                                <div className="chat-info-empty chat-info-empty--large">
                                    <Link2 size={28} />
                                    <span>Chưa có Link nào được chia sẻ</span>
                                </div>
                            ) : (
                                <div className="chat-info-list">
                                    {linkItems.map(link => (
                                        <a
                                            key={link.id}
                                            href={link.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="chat-info-file-row"
                                        >
                                            <span className="chat-info-file-row__badge chat-info-file-row__badge--link">
                                                <Link2 size={17} />
                                            </span>
                                            <span className="chat-info-file-row__body">
                                                <span className="chat-info-file-row__name">
                                                    {link.title || link.url}
                                                </span>
                                                <span className="chat-info-file-row__meta">{link.url}</span>
                                            </span>
                                            <ExternalLink size={14} className="chat-info-file-row__ext" />
                                        </a>
                                    ))}
                                </div>
                            )
                        )}
                    </div>
                </div>
            ) : (
                <div className="chat-info-sidebar__scroll">
                    <div className="chat-info-profile">
                        <div className={`chat-info-profile__avatar${type === "group" ? " is-group" : ""}`}>
                            <span>{initials}</span>
                            {type === "direct" && online && (
                                <span className="chat-info-profile__online" />
                            )}
                        </div>

                        <div className="chat-info-profile__name-row">
                            <span className="chat-info-profile__name">{name}</span>
                            {onOpenNickname && (
                                <button
                                    type="button"
                                    className="chat-info-profile__edit"
                                    title="Đổi biệt danh"
                                    aria-label="Đổi biệt danh"
                                    onClick={onOpenNickname}
                                >
                                    <Pencil size={13} />
                                </button>
                            )}
                        </div>

                        {type === "group" ? (
                            <span className="chat-info-profile__sub">
                                {memberLabel}
                            </span>
                        ) : (
                            online !== undefined && (
                                <span className="chat-info-profile__sub">
                                    {online ? "Đang trực tuyến" : "Ngoại tuyến"}
                                </span>
                            )
                        )}

                        <div className="chat-info-actions">
                            <button
                                type="button"
                                className={`chat-info-action${isPinned ? " is-active" : ""}`}
                                aria-pressed={isPinned}
                                onClick={handleTogglePin}
                            >
                                <span className="chat-info-action__circle">
                                    <Pin size={18} />
                                </span>
                                <span>{isPinned ? "Bỏ ghim" : "Ghim hội thoại"}</span>
                            </button>

                            <button
                                type="button"
                                className="chat-info-action"
                                onClick={onOpenTheme}
                            >
                                <span className="chat-info-action__circle">
                                    <WandSparkles size={18} />
                                </span>
                                <span>Đổi chủ đề</span>
                            </button>

                            <button
                                type="button"
                                className="chat-info-action"
                                onClick={onOpenSearch}
                            >
                                <span className="chat-info-action__circle">
                                    <Search size={18} />
                                </span>
                                <span>Tìm tin nhắn</span>
                            </button>
                        </div>
                    </div>

                    {type === "group" && (
                        <div className="chat-info-block">
                            <button
                                type="button"
                                className="chat-info-block__header"
                                aria-expanded={openSections.members}
                                onClick={() => toggleSection("members")}
                            >
                                <span>Thành viên nhóm</span>
                                <ChevronDown
                                    size={17}
                                    className={`chat-info-chevron${openSections.members ? " is-open" : ""}`}
                                />
                            </button>

                            {openSections.members && (
                                <div className="chat-info-block__body">
                                    <button
                                        type="button"
                                        className="chat-info-row chat-info-row--between"
                                        onClick={() => setMembersViewOpen(true)}
                                    >
                                        <span className="chat-info-row__left">
                                            <span className="chat-info-row__icon">
                                                <Users size={16} />
                                            </span>
                                            <span className="chat-info-row__text">
                                                {memberLabel}
                                            </span>
                                        </span>
                                        <ChevronRight size={16} className="chat-info-row__arrow" />
                                    </button>

                                    {ownerName && (
                                        <div className="chat-info-group-owner">Trưởng nhóm: {ownerName}</div>
                                    )}

                                    {onAddMember && <button
                                        type="button"
                                        className="chat-info-row"
                                        onClick={onAddMember}
                                    >
                                        <span className="chat-info-row__icon chat-info-row__icon--accent">
                                            <UserPlus size={16} />
                                        </span>
                                        <span className="chat-info-row__text">Thêm thành viên</span>
                                    </button>}
                                </div>
                            )}
                        </div>
                    )}

                    {type === "group" && (
                        <div className="chat-info-block">
                            <button
                                type="button"
                                className="chat-info-block__header"
                                aria-expanded={openSections.management}
                                onClick={() => toggleSection("management")}
                            >
                                <span>Quản lý nhóm</span>
                                <ChevronDown
                                    size={17}
                                    className={`chat-info-chevron${openSections.management ? " is-open" : ""}`}
                                />
                            </button>

                            {openSections.management && (
                                <div className="chat-info-block__body">
                                    <button type="button" className="chat-info-row" onClick={onCopyRoomName}>
                                        <span className="chat-info-row__icon"><Copy size={16} /></span>
                                        <span className="chat-info-row__text">Sao chép tên phòng</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="chat-info-row chat-info-row--danger"
                                        disabled={!canLeaveRoom}
                                        onClick={() => setConfirmLeave(true)}
                                    >
                                        <span className="chat-info-row__icon"><LogOut size={16} /></span>
                                        <span className="chat-info-row__text">{leavingRoom ? "Đang rời phòng..." : "Rời phòng"}</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="chat-info-block">
                        <button
                            type="button"
                            className="chat-info-block__header"
                            aria-expanded={openSections.customize}
                            onClick={() => toggleSection("customize")}
                        >
                            <span>Tùy chỉnh đoạn chat</span>
                            <ChevronDown
                                size={17}
                                className={`chat-info-chevron${openSections.customize ? " is-open" : ""}`}
                            />
                        </button>

                        {openSections.customize && (
                            <div className="chat-info-block__body">
                                <button
                                    type="button"
                                    className="chat-info-row"
                                    onClick={onOpenTheme}
                                >
                                    <span className="chat-info-row__icon chat-info-row__icon--accent">
                                        <WandSparkles size={16} />
                                    </span>
                                    <span className="chat-info-row__text">Đổi chủ đề</span>
                                </button>

                                {onOpenNickname && (
                                    <button
                                        type="button"
                                        className="chat-info-row"
                                        onClick={onOpenNickname}
                                    >
                                        <span className="chat-info-row__icon chat-info-row__icon--accent">
                                            <UserPen size={16} />
                                        </span>
                                        <span className="chat-info-row__text">Đổi biệt danh</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="chat-info-block">
                        <button
                            type="button"
                            className="chat-info-block__header"
                            aria-expanded={openSections.media}
                            onClick={() => toggleSection("media")}
                        >
                            <span>Ảnh/Video</span>
                            <ChevronDown
                                size={17}
                                className={`chat-info-chevron${openSections.media ? " is-open" : ""}`}
                            />
                        </button>

                        {openSections.media && (
                            <div className="chat-info-block__body">
                                {mediaItems.length === 0 ? (
                                    <div className="chat-info-empty">
                                        <ImageIcon size={20} />
                                        <span>Chưa có Ảnh/Video được chia sẻ trong hội thoại này</span>
                                    </div>
                                ) : (
                                    <div className="chat-info-media-grid">
                                        {mediaItems.slice(0, 6).map(item => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                className="chat-info-media-tile"
                                                onClick={() => setPreviewImage(item.url)}
                                            >
                                                <img src={item.url} alt="Ảnh chia sẻ" loading="lazy" />
                                            </button>
                                        ))}
                                    </div>
                                )}

                                <button
                                    type="button"
                                    className="chat-info-view-all"
                                    onClick={() => setArchiveTab("media")}
                                >
                                    Xem tất cả
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="chat-info-block">
                        <button
                            type="button"
                            className="chat-info-block__header"
                            aria-expanded={openSections.files}
                            onClick={() => toggleSection("files")}
                        >
                            <span>File</span>
                            <ChevronDown
                                size={17}
                                className={`chat-info-chevron${openSections.files ? " is-open" : ""}`}
                            />
                        </button>

                        {openSections.files && (
                            <div className="chat-info-block__body">
                                {fileItems.length === 0 ? (
                                    <div className="chat-info-empty">
                                        <FileText size={20} />
                                        <span>Chưa có File được chia sẻ trong hội thoại này</span>
                                    </div>
                                ) : (
                                    fileItems.slice(0, 3).map(file => (
                                        <a
                                            key={file.id}
                                            href={file.url ?? "#"}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="chat-info-file-row"
                                        >
                                            <span className="chat-info-file-row__badge">
                                                <FileText size={18} />
                                            </span>
                                            <span className="chat-info-file-row__body">
                                                <span className="chat-info-file-row__name">{file.name}</span>
                                                <span className="chat-info-file-row__meta">
                                                    {[file.size, file.date].filter(Boolean).join(" · ") || "Tệp đính kèm"}
                                                </span>
                                            </span>
                                        </a>
                                    ))
                                )}

                                {fileItems.length > 0 && (
                                    <button
                                        type="button"
                                        className="chat-info-view-all"
                                        onClick={() => setArchiveTab("files")}
                                    >
                                        Xem tất cả
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="chat-info-block">
                        <button
                            type="button"
                            className="chat-info-block__header"
                            aria-expanded={openSections.links}
                            onClick={() => toggleSection("links")}
                        >
                            <span>Link</span>
                            <ChevronDown
                                size={17}
                                className={`chat-info-chevron${openSections.links ? " is-open" : ""}`}
                            />
                        </button>

                        {openSections.links && (
                            <div className="chat-info-block__body">
                                {linkItems.length === 0 ? (
                                    <div className="chat-info-empty">
                                        <Link2 size={20} />
                                        <span>Chưa có Link được chia sẻ trong hội thoại này</span>
                                    </div>
                                ) : (
                                    linkItems.slice(0, 3).map(link => (
                                        <a
                                            key={link.id}
                                            href={link.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="chat-info-file-row"
                                        >
                                            <span className="chat-info-file-row__badge chat-info-file-row__badge--link">
                                                <Link2 size={17} />
                                            </span>
                                            <span className="chat-info-file-row__body">
                                                <span className="chat-info-file-row__name">
                                                    {link.title || link.url}
                                                </span>
                                                <span className="chat-info-file-row__meta">{link.url}</span>
                                            </span>
                                            <ExternalLink size={14} className="chat-info-file-row__ext" />
                                        </a>
                                    ))
                                )}

                                {linkItems.length > 0 && (
                                    <button
                                        type="button"
                                        className="chat-info-view-all"
                                        onClick={() => setArchiveTab("links")}
                                    >
                                        Xem tất cả
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="chat-info-block">
                        <button
                            type="button"
                            className="chat-info-block__header"
                            aria-expanded={openSections.privacy}
                            onClick={() => toggleSection("privacy")}
                        >
                            <span>Thiết lập bảo mật</span>
                            <ChevronDown
                                size={17}
                                className={`chat-info-chevron${openSections.privacy ? " is-open" : ""}`}
                            />
                        </button>

                        {openSections.privacy && (
                            <div className="chat-info-block__body">
                                {onBlockMessages && (
                                    <button
                                        type="button"
                                        className="chat-info-row chat-info-row--danger"
                                        onClick={onBlockMessages}
                                    >
                                        <span className="chat-info-row__icon">
                                            <Ban size={16} aria-hidden="true" />
                                        </span>
                                        <span className="chat-info-row__text">Chặn tin nhắn</span>
                                    </button>
                                )}
                                {!confirmDelete ? (
                                    <button
                                        type="button"
                                        className="chat-info-row chat-info-row--danger"
                                        onClick={() => setConfirmDelete(true)}
                                    >
                                        <span className="chat-info-row__icon">
                                            <Trash2 size={16} />
                                        </span>
                                        <span className="chat-info-row__text">Xóa cuộc hội thoại</span>
                                    </button>
                                ) : (
                                    <div className="chat-info-confirm-box">
                                        <p>Xóa tất cả tin nhắn ở phía bạn?</p>
                                        <div className="chat-info-confirm-box__btns">
                                            <button
                                                type="button"
                                                className="chat-info-btn"
                                                onClick={() => setConfirmDelete(false)}
                                            >
                                                Hủy
                                            </button>
                                            <button
                                                type="button"
                                                className="chat-info-btn chat-info-btn--danger"
                                                onClick={() => {
                                                    setConfirmDelete(false);
                                                    onDeleteConversation?.();
                                                }}
                                            >
                                                Xóa
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            <dialog
                ref={leaveDialog}
                className="chat-info-leave-dialog"
                aria-labelledby="chat-info-leave-title"
                onClose={() => setConfirmLeave(false)}
            >
                <h3 id="chat-info-leave-title">Rời phòng?</h3>
                <p>Bạn sẽ rời khỏi “{name}”.</p>
                <div className="chat-info-leave-dialog__actions">
                    <button type="button" onClick={() => setConfirmLeave(false)}>Hủy</button>
                    <button
                        type="button"
                        className="chat-info-leave-dialog__confirm"
                        onClick={() => {
                            setConfirmLeave(false);
                            onLeaveRoom?.();
                        }}
                    >
                        Rời phòng
                    </button>
                </div>
            </dialog>

            {previewImage && (
                <div
                    className="chat-info-lightbox"
                    role="dialog"
                    aria-modal="true"
                    onClick={() => setPreviewImage(null)}
                >
                    <button
                        type="button"
                        className="chat-info-lightbox__close"
                        aria-label="Đóng ảnh"
                        onClick={() => setPreviewImage(null)}
                    >
                        <X size={20} />
                    </button>
                    <img
                        src={previewImage}
                        alt="Xem ảnh phóng to"
                        onClick={e => e.stopPropagation()}
                    />
                </div>
            )}
        </aside>
    );
}
