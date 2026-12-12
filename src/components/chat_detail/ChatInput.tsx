import {
    type FormEvent,
    type KeyboardEvent,
    type ChangeEvent,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import {
    Camera,
    Check,
    Image as ImageIcon,
    Mic,
    Paperclip,
    Send,
    SmilePlus,
    Type,
    Video,
    X,
} from "lucide-react";
import StickerPicker from "../sticker/StickerPicker";
import { createStickerMessage, type StickerId } from "../../data/stickers";
import { readDraft, saveDraft } from "../../data/messageDrafts";
import {
    uploadImage,
    uploadFile,
    uploadVideo,
    type UploadedImage,
    type UploadedVoice,
    type UploadedFile,
    type UploadedVideo,
} from "../../services/MediaService";
import { applyTextFormat, FORMATS, type Format } from "./chatTextFormat";
import VoiceRecorderBar, { type VoiceRecorderHandle } from "./VoiceRecorderBar";
import "./ChatInput.css";

type ChatInputProps = {
    draftKey: string | null;
    onSend: (message: string) => Promise<void>;
    onSendImage: (image: UploadedImage) => Promise<void>;
    onSendVoice: (voice: UploadedVoice) => Promise<void>;
    onSendFile: (file: UploadedFile) => Promise<void>;
    onSendVideo?: (video: UploadedVideo) => Promise<void>;
    edit?: {
        targetId: string;
        originalText: string;
        text: string;
        error?: string;
        onChange: (text: string) => void;
        onSave: (text: string) => void;
        onCancel: () => void;
    };
};

function isVideoFile(file: File): boolean {
    return (
        file.type.startsWith("video/") ||
        /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(file.name)
    );
}

export default function ChatInput({
                                      draftKey,
                                      onSend,
                                      onSendImage,
                                      onSendVoice,
                                      onSendFile,
                                      onSendVideo,
                                      edit,
                                  }: ChatInputProps) {
    const [message, setMessage] = useState(() => readDraft(draftKey));
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const [pickerOpen, setPickerOpen] = useState(false);
    const [toolbarOpen, setToolbarOpen] = useState(false);

    const [showVoiceBar, setShowVoiceBar] = useState(false);
    const [uploadingVoice, setUploadingVoice] = useState(false);

    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadedImage, setUploadedImage] = useState<UploadedImage | null>(null);

    const [uploadingFile, setUploadingFile] = useState(false);
    const [uploadingFileName, setUploadingFileName] = useState("");

    const [uploadingVideo, setUploadingVideo] = useState(false);
    const [uploadingVideoName, setUploadingVideoName] = useState("");

    const sendingRef = useRef(false);
    const pickerAnchorRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const pendingSelection = useRef<[number, number] | null>(null);
    const voiceRecorderRef = useRef<VoiceRecorderHandle>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const mediaInputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const editTargetId = edit?.targetId;
    const text = edit?.text ?? message;
    const updateMessage = (value: string) => {
        setMessage(value);
        saveDraft(draftKey, value);
    };
    const setText = edit?.onChange ?? updateMessage;
    const content = text.trim();
    const isBusy =
        sending ||
        uploadingImage ||
        uploadingFile ||
        uploadingVideo ||
        uploadingVoice;
    const canSubmit = edit
        ? Boolean(content) && content !== edit.originalText.trim() && !sending
        : (Boolean(content) || Boolean(uploadedImage)) && !isBusy;
    const submitLabel = edit ? "Lưu chỉnh sửa" : "Gửi tin nhắn";

    const closePicker = useCallback(() => setPickerOpen(false), []);

    useEffect(() => {
        if (!pickerOpen) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (
                event.target instanceof Node &&
                !pickerAnchorRef.current?.contains(event.target)
            ) {
                closePicker();
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        return () => document.removeEventListener("pointerdown", handlePointerDown);
    }, [pickerOpen, closePicker]);

    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input) return;

        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;

        if (pendingSelection.current) {
            const [start, end] = pendingSelection.current;
            input.focus();
            input.setSelectionRange(start, end);
            pendingSelection.current = null;
        }
    }, [text, showVoiceBar]);

    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input || !editTargetId || sending) return;

        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    }, [editTargetId, sending]);

    const sendContent = async (body: string, clearMessage: boolean) => {
        if (!body || sendingRef.current) return;

        sendingRef.current = true;
        setSending(true);
        setError("");

        try {
            await onSend(body);
            if (clearMessage) {
                setMessage("");
                if (readDraft(draftKey) === message) {
                    saveDraft(draftKey, "");
                }
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Không thể gửi tin nhắn");
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    };

    const handleImageFile = async (file: File) => {
        setError("");
        setUploadedImage(null);
        setUploadingImage(true);

        try {
            const result = await uploadImage(file);
            setUploadedImage(result);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Không thể upload hình ảnh"
            );
        } finally {
            setUploadingImage(false);
        }
    };

    const handleVideoFile = async (file: File) => {
        if (sendingRef.current || !onSendVideo) return;

        sendingRef.current = true;
        setUploadingVideo(true);
        setUploadingVideoName(file.name);
        setError("");

        try {
            const uploadedVideo = await uploadVideo(file);
            await onSendVideo(uploadedVideo);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Không thể gửi video");
        } finally {
            sendingRef.current = false;
            setUploadingVideo(false);
            setUploadingVideoName("");
        }
    };

    const handleImageSelect = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;

        await handleImageFile(file);
    };

    const handleMediaSelect = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;

        if (isVideoFile(file)) {
            await handleVideoFile(file);
            return;
        }

        await handleImageFile(file);
    };

    const handleSendUploadedImage = async () => {
        if (!uploadedImage || uploadingImage || sendingRef.current) return;

        sendingRef.current = true;
        setSending(true);
        setError("");

        try {
            await onSendImage(uploadedImage);
            setUploadedImage(null);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Không thể gửi hình ảnh"
            );
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    };

    const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";

        if (!file || sendingRef.current) return;

        sendingRef.current = true;
        setUploadingFile(true);
        setUploadingFileName(file.name);
        setError("");

        try {
            const uploadedFile = await uploadFile(file);
            await onSendFile(uploadedFile);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Không thể gửi file");
        } finally {
            sendingRef.current = false;
            setUploadingFile(false);
            setUploadingFileName("");
        }
    };

    const handleFormat = (format: Format) => {
        const input = inputRef.current;
        if (!input || sendingRef.current) return;

        const { nextText, nextSelection } = applyTextFormat(
            text,
            input.selectionStart,
            input.selectionEnd,
            format
        );
        pendingSelection.current = nextSelection;
        setText(nextText);
    };

    const submitText = async () => {
        if (!canSubmit) return;

        if (edit) {
            edit.onSave(content);
            return;
        }

        if (uploadedImage) {
            await handleSendUploadedImage();
        }

        if (content) {
            await sendContent(content, true);
        }
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void submitText();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (edit && event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            edit.onCancel();
            return;
        }

        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
            const key = event.key.toLowerCase();
            if (key === "b" || key === "i") {
                event.preventDefault();
                handleFormat(key === "b" ? "bold" : "italic");
                return;
            }
        }

        if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
        ) {
            event.preventDefault();
            void submitText();
        }
    };

    const handleEmojiSelect = (emoji: string) => {
        const input = inputRef.current;
        if (!input || sendingRef.current || edit) return;

        const start = input.selectionStart;
        const end = input.selectionEnd;
        const cursor = start + emoji.length;
        pendingSelection.current = [cursor, cursor];
        setText(text.slice(0, start) + emoji + text.slice(end));
    };

    const handleStickerSelect = (stickerId: StickerId) => {
        closePicker();
        void sendContent(createStickerMessage(stickerId), false);
    };

    return (
        <form
            className={
                edit
                    ? "chat-input-container chat-input-container--editing"
                    : "chat-input-container"
            }
            onSubmit={handleSubmit}
        >
            <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                hidden
                onChange={handleImageSelect}
            />
            <input
                ref={mediaInputRef}
                type="file"
                accept={
                    onSendVideo
                        ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/*"
                        : "image/jpeg,image/png,image/webp,image/gif"
                }
                hidden
                onChange={handleMediaSelect}
            />
            <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z"
                hidden
                onChange={handleFileChange}
            />

            <button
                type="button"
                className="btn-camera"
                aria-label="Gửi hình ảnh"
                title="Gửi hình ảnh"
                disabled={isBusy || Boolean(edit)}
                onClick={() => imageInputRef.current?.click()}
            >
                <Camera size={20} strokeWidth={2.5} />
            </button>

            <div
                className={`input-wrapper${
                    showVoiceBar ? " input-wrapper--voice" : ""
                }`}
            >
                {edit && (
                    <div className="edit-draft-bar" id="edit-draft-label">
                        <span>Đang chỉnh sửa tin nhắn</span>
                        <button
                            type="button"
                            aria-label="Hủy chỉnh sửa"
                            disabled={sending}
                            onClick={edit.onCancel}
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}

                {(error || edit?.error) && (
                    <p className="upload-status" role="alert">
                        {edit?.error || error}
                    </p>
                )}

                {uploadingImage && (
                    <p className="upload-status">Đang tải hình ảnh lên...</p>
                )}

                {uploadedImage && (
                    <div className="uploaded-image-preview">
                        <img
                            src={uploadedImage.url}
                            alt={uploadedImage.name}
                            title={uploadedImage.name}
                        />
                        <button
                            type="button"
                            className="remove-preview-btn"
                            aria-label="Xóa ảnh"
                            disabled={sending}
                            onClick={() => setUploadedImage(null)}
                        >
                            <X size={13} strokeWidth={2.5} />
                        </button>
                    </div>
                )}

                {!showVoiceBar && toolbarOpen && (
                    <div
                        className="format-toolbar"
                        role="toolbar"
                        aria-label="Định dạng tin nhắn"
                    >
                        {FORMATS.map(({ id, label, icon: Icon }) => (
                            <button
                                key={id}
                                type="button"
                                aria-label={label}
                                title={label}
                                disabled={sending}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => handleFormat(id)}
                            >
                                <Icon size={17} strokeWidth={2} />
                            </button>
                        ))}
                    </div>
                )}

                {uploadingVideo && (
                    <div className="file-upload-status">
                        <Video size={16} />
                        <span>Đang tải video: {uploadingVideoName}</span>
                    </div>
                )}

                {uploadingFile && (
                    <div className="file-upload-status">
                        <Paperclip size={16} />
                        <span>Đang gửi: {uploadingFileName}</span>
                    </div>
                )}

                <div
                    className={`input-entry${
                        showVoiceBar ? " input-entry--voice" : ""
                    }`}
                >
                    <VoiceRecorderBar
                        ref={voiceRecorderRef}
                        disabled={isBusy}
                        onSendVoice={onSendVoice}
                        onError={setError}
                        onActiveChange={setShowVoiceBar}
                        onBusyChange={setUploadingVoice}
                    />

                    {!showVoiceBar && (
                        <>
                            <button
                                type="button"
                                className={`format-toggle${
                                    toolbarOpen ? " format-toggle--active" : ""
                                }`}
                                aria-label="Bật hoặc tắt thanh định dạng"
                                aria-pressed={toolbarOpen}
                                title="Định dạng tin nhắn"
                                disabled={sending}
                                onClick={() => {
                                    setToolbarOpen((current) => !current);
                                    closePicker();
                                    inputRef.current?.focus();
                                }}
                            >
                                <Type size={19} />
                            </button>

                            <textarea
                                ref={inputRef}
                                rows={1}
                                placeholder="Nhắn tin..."
                                className="text-input"
                                aria-label={
                                    edit
                                        ? "Nội dung chỉnh sửa"
                                        : "Nội dung tin nhắn"
                                }
                                aria-describedby={
                                    edit ? "edit-draft-label" : undefined
                                }
                                value={text}
                                onChange={(event) => setText(event.target.value)}
                                onKeyDown={handleKeyDown}
                                disabled={sending}
                            />

                            <div className="action-icons">
                                {!edit && (
                                    <>
                                        <button
                                            type="button"
                                            aria-label="Bắt đầu ghi âm"
                                            title="Ghi âm"
                                            disabled={isBusy}
                                            onClick={() =>
                                                void voiceRecorderRef.current?.startRecording()
                                            }
                                        >
                                            <Mic size={22} strokeWidth={1.75} />
                                        </button>

                                        <button
                                            type="button"
                                            aria-label={
                                                onSendVideo
                                                    ? "Chọn ảnh hoặc video"
                                                    : "Chọn hình ảnh"
                                            }
                                            title={
                                                onSendVideo
                                                    ? "Ảnh / Video"
                                                    : "Hình ảnh"
                                            }
                                            disabled={isBusy}
                                            onClick={() =>
                                                mediaInputRef.current?.click()
                                            }
                                        >
                                            <ImageIcon size={22} strokeWidth={1.75} />
                                        </button>

                                        <button
                                            type="button"
                                            aria-label="Đính kèm tệp"
                                            title="Đính kèm tệp"
                                            disabled={isBusy}
                                            onClick={() =>
                                                fileInputRef.current?.click()
                                            }
                                        >
                                            <Paperclip size={21} strokeWidth={1.75} />
                                        </button>

                                        <div
                                            className="sticker-anchor"
                                            ref={pickerAnchorRef}
                                        >
                                            <button
                                                type="button"
                                                className="sticker-trigger"
                                                aria-label="Chọn biểu tượng cảm xúc hoặc sticker"
                                                aria-expanded={pickerOpen}
                                                title="Emoji & Sticker"
                                                disabled={sending}
                                                onClick={() => {
                                                    setPickerOpen((open) => !open);
                                                    setToolbarOpen(false);
                                                }}
                                            >
                                                <SmilePlus size={22} strokeWidth={1.75} />
                                            </button>

                                            {pickerOpen && (
                                                <StickerPicker
                                                    onSelect={handleStickerSelect}
                                                    onEmojiSelect={handleEmojiSelect}
                                                    onClose={closePicker}
                                                    disabled={sending}
                                                />
                                            )}
                                        </div>
                                    </>
                                )}

                                <button
                                    type="submit"
                                    className={
                                        edit
                                            ? "btn-send save-edit-button"
                                            : "btn-send"
                                    }
                                    aria-label={submitLabel}
                                    title={submitLabel}
                                    disabled={!canSubmit}
                                >
                                    {edit ? (
                                        <Check size={20} strokeWidth={2.4} />
                                    ) : (
                                        <Send size={20} strokeWidth={2} />
                                    )}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </form>
    );
}