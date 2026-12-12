import {
    type FormEvent,
    type KeyboardEvent,
    type ChangeEvent,
    type SyntheticEvent,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState
} from "react";
import {
    Bold,
    Camera,
    Check,
    Code,
    Italic,
    Link,
    List,
    Mic,
    Pause,
    Play,
    Square,
    Image as ImageIcon,
    SmilePlus,
    Plus,
    Send,
    Strikethrough,
    Type,
    Paperclip,
    X
} from "lucide-react";
import StickerPicker from "../sticker/StickerPicker";
import { createStickerMessage, type StickerId } from "../../data/stickers";
import { readDraft, saveDraft } from "../../data/messageDrafts";
import "./ChatInput.css";
import {
    uploadImage,
    uploadVoice,
    uploadFile,
    type UploadedImage,
    type UploadedVoice,
    type UploadedFile,
} from "../../services/MediaService";

type ChatInputProps = {
    draftKey: string | null;
    onSend: (message: string) => Promise<void>;
    onSendImage: (image: UploadedImage) => Promise<void>;
    onSendVoice: (voice: UploadedVoice) => Promise<void>;
    onSendFile: (file: UploadedFile) => Promise<void>;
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

type Format = "bold" | "italic" | "strike" | "code" | "list" | "link";

const formats = [
    { id: "bold", label: "In đậm", icon: Bold },
    { id: "italic", label: "In nghiêng", icon: Italic },
    { id: "strike", label: "Gạch ngang", icon: Strikethrough },
    { id: "code", label: "Code", icon: Code },
    { id: "list", label: "Danh sách", icon: List },
    { id: "link", label: "Liên kết", icon: Link },
] as const;

const MAX_RECORDING_SECONDS = 60;

function formatDuration(totalSeconds: number): string {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
    const safeSeconds = Math.floor(totalSeconds);
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = String(safeSeconds % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
}

export default function ChatInput({
                                      draftKey,
                                      onSend,
                                      onSendImage,
                                      onSendVoice,
                                      onSendFile,
                                      edit
                                  }: ChatInputProps) {
    const [message, setMessage] = useState(() => readDraft(draftKey));
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadedImage, setUploadedImage] = useState<UploadedImage | null>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [toolbarOpen, setToolbarOpen] = useState(false);

    const [isRecording, setIsRecording] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const [recordedVoiceUrl, setRecordedVoiceUrl] = useState("");
    const [recordedVoiceFile, setRecordedVoiceFile] = useState<File | null>(null);
    const [isPlayingPreview, setIsPlayingPreview] = useState(false);
    const [playbackProgress, setPlaybackProgress] = useState(0);
    const [previewDuration, setPreviewDuration] = useState<number | null>(null);
    const [previewCurrentTime, setPreviewCurrentTime] = useState(0);

    const sendingRef = useRef(false);
    const sendAfterStopRef = useRef(false);
    const recordingTimerRef = useRef<number | null>(null);
    const pickerAnchorRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const pendingSelection = useRef<[number, number] | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);
    const previewAudioRef = useRef<HTMLAudioElement | null>(null);
    const [uploadingFile, setUploadingFile] = useState(false);
    const [uploadingFileName, setUploadingFileName] = useState("");

    const fileInputRef = useRef<HTMLInputElement>(null);
    const editTargetId = edit?.targetId;
    const text = edit?.text ?? message;
    const updateMessage = (value: string) => {
        setMessage(value);
        saveDraft(draftKey, value);
    };
    const setText = edit?.onChange ?? updateMessage;
    const content = text.trim();
    const canSubmit = edit
        ? Boolean(content) && content !== edit.originalText.trim() && !sending
        : (Boolean(content) || Boolean(uploadedImage)) &&
        !sending &&
        !uploadingImage &&
        !uploadingFile;
    const submitLabel = edit ? "Lưu chỉnh sửa" : "Gửi tin nhắn";
    const showVoiceBar = isRecording || Boolean(recordedVoiceUrl);

    const closePicker = useCallback(() => setPickerOpen(false), []);

    const clearRecordingTimer = useCallback(() => {
        if (recordingTimerRef.current !== null) {
            window.clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
        }
    }, []);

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

    useEffect(() => {
        return () => {
            clearRecordingTimer();
            const recorder = mediaRecorderRef.current;

            if (recorder && recorder.state !== "inactive") {
                recorder.ondataavailable = null;
                recorder.onstop = null;
                recorder.stop();
            }

            mediaStreamRef.current?.getTracks().forEach((track) => {
                track.stop();
            });
        };
    }, [clearRecordingTimer]);

    useEffect(() => {
        return () => {
            if (recordedVoiceUrl) {
                URL.revokeObjectURL(recordedVoiceUrl);
            }
        };
    }, [recordedVoiceUrl]);

    const stopRecording = useCallback(() => {
        clearRecordingTimer();

        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state === "recording") {
            recorder.stop();
        }

        setIsRecording(false);
    }, [clearRecordingTimer]);

    useEffect(() => {
        if (!isRecording) {
            clearRecordingTimer();
            return;
        }

        recordingTimerRef.current = window.setInterval(() => {
            setRecordingSeconds((seconds) => Math.min(seconds + 1, MAX_RECORDING_SECONDS));
        }, 1000);

        return clearRecordingTimer;
    }, [isRecording, clearRecordingTimer]);

    useEffect(() => {
        if (isRecording && recordingSeconds >= MAX_RECORDING_SECONDS) {
            stopRecording();
        }
    }, [isRecording, recordingSeconds, stopRecording]);

    const sendContent = async (content: string, clearMessage: boolean) => {
        if (!content || sendingRef.current) return;

        sendingRef.current = true;
        setSending(true);
        setError("");

        try {
            await onSend(content);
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

    const handleImageSelect = async (
        event: ChangeEvent<HTMLInputElement>
    ) => {
        const file = event.target.files?.[0];

        if (!file) return;

        setError("");
        setUploadedImage(null);
        setUploadingImage(true);

        try {
            const result = await uploadImage(file);
            setUploadedImage(result);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Không thể upload hình ảnh"
            );
        } finally {
            setUploadingImage(false);
            event.target.value = "";
        }
    };

    const resetVoiceState = useCallback((urlOverride?: string) => {
        clearRecordingTimer();

        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state !== "inactive") {
            recorder.ondataavailable = null;
            recorder.onstop = null;
            recorder.stop();
        }

        mediaStreamRef.current?.getTracks().forEach((track) => {
            track.stop();
        });

        if (previewAudioRef.current) {
            previewAudioRef.current.pause();
            previewAudioRef.current.currentTime = 0;
        }

        mediaStreamRef.current = null;
        audioChunksRef.current = [];
        sendAfterStopRef.current = false;

        setIsRecording(false);
        setIsPlayingPreview(false);
        setPlaybackProgress(0);
        setPreviewDuration(null);
        setPreviewCurrentTime(0);
        setRecordingSeconds(0);
        setRecordedVoiceFile(null);

        const urlToRevoke = urlOverride ?? recordedVoiceUrl;
        if (urlToRevoke) {
            URL.revokeObjectURL(urlToRevoke);
        }
        setRecordedVoiceUrl("");
    }, [clearRecordingTimer, recordedVoiceUrl]);

    const uploadAndSendVoice = useCallback(async (voiceFile: File, urlOverride?: string) => {
        if (sendingRef.current) return;

        sendingRef.current = true;
        setSending(true);
        setError("");

        try {
            const uploadedVoice = await uploadVoice(voiceFile);
            await onSendVoice(uploadedVoice);
            resetVoiceState(urlOverride);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Không thể gửi tin nhắn thoại"
            );
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    }, [onSendVoice, resetVoiceState]);

    const startRecording = async () => {
        try {
            clearRecordingTimer();
            setError("");
            setRecordingSeconds(0);
            setIsPlayingPreview(false);
            setPlaybackProgress(0);
            setPreviewDuration(null);
            setPreviewCurrentTime(0);
            sendAfterStopRef.current = false;

            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
                throw new Error("Trình duyệt không hỗ trợ ghi âm");
            }

            if (recordedVoiceUrl) {
                URL.revokeObjectURL(recordedVoiceUrl);
            }

            setRecordedVoiceUrl("");
            setRecordedVoiceFile(null);
            audioChunksRef.current = [];

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
            });

            mediaStreamRef.current = stream;

            const mimeTypes = [
                "audio/webm;codecs=opus",
                "audio/ogg;codecs=opus",
                "audio/webm",
                "audio/ogg",
            ];

            const supportedType = mimeTypes.find((type) =>
                MediaRecorder.isTypeSupported(type)
            );

            const recorder = supportedType
                ? new MediaRecorder(stream, { mimeType: supportedType })
                : new MediaRecorder(stream);

            mediaRecorderRef.current = recorder;

            recorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            recorder.onstop = () => {
                const blob = new Blob(audioChunksRef.current, {
                    type: recorder.mimeType || "audio/webm",
                });

                const extension = blob.type.includes("ogg") ? "ogg" : "webm";

                const file = new File(
                    [blob],
                    `voice-${Date.now()}.${extension}`,
                    { type: blob.type }
                );

                const url = URL.createObjectURL(blob);

                setRecordedVoiceFile(file);
                setRecordedVoiceUrl(url);
                setPlaybackProgress(0);
                setPreviewCurrentTime(0);

                stream.getTracks().forEach((track) => track.stop());
                mediaStreamRef.current = null;

                if (sendAfterStopRef.current) {
                    sendAfterStopRef.current = false;
                    void uploadAndSendVoice(file, url);
                }
            };

            recorder.start();
            setIsRecording(true);
        } catch (err) {
            clearRecordingTimer();
            mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
            mediaStreamRef.current = null;

            setIsRecording(false);

            setError(
                err instanceof Error
                    ? err.message
                    : "Không thể bắt đầu ghi âm"
            );
        }
    };

    const cancelRecording = () => {
        resetVoiceState();
    };

    const togglePreviewPlayback = () => {
        const audio = previewAudioRef.current;
        if (!audio) return;

        if (audio.paused) {
            void audio.play();
        } else {
            audio.pause();
        }
    };

    const handlePreviewLoadedMetadata = (event: SyntheticEvent<HTMLAudioElement>) => {
        const audio = event.currentTarget;
        if (audio.duration === Infinity) {
            audio.currentTime = 1e101;
            audio.ontimeupdate = () => {
                audio.ontimeupdate = null;
                audio.currentTime = 0;
                if (Number.isFinite(audio.duration)) {
                    setPreviewDuration(audio.duration);
                }
            };
        } else if (Number.isFinite(audio.duration)) {
            setPreviewDuration(audio.duration);
        }
    };

    const handleVoiceAction = async () => {
        if (sendingRef.current) return;

        if (isRecording) {
            sendAfterStopRef.current = true;
            stopRecording();
            return;
        }

        if (!recordedVoiceFile) {
            return;
        }

        await uploadAndSendVoice(recordedVoiceFile);
    };

    const handleSendUploadedImage = async () => {
        if (!uploadedImage || uploadingImage || sendingRef.current) {
            return;
        }

        sendingRef.current = true;
        setSending(true);
        setError("");

        try {
            await onSendImage(uploadedImage);
            setUploadedImage(null);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Không thể gửi hình ảnh"
            );
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    };
    const handleFileChange = async (
        event: ChangeEvent<HTMLInputElement>
    ) => {
        const file = event.target.files?.[0];

        // Cho phép chọn lại cùng một file ở lần tiếp theo
        event.target.value = "";

        if (!file || sendingRef.current) {
            return;
        }

        sendingRef.current = true;
        setUploadingFile(true);
        setUploadingFileName(file.name);
        setError("");

        try {
            const uploadedFile = await uploadFile(file);

            await onSendFile(uploadedFile);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Không thể gửi file"
            );
        } finally {
            sendingRef.current = false;
            setUploadingFile(false);
            setUploadingFileName("");
        }
    };
    const updateSelection = (start: number, end: number, replacement: string, nextStart: number, nextEnd: number) => {
        pendingSelection.current = [nextStart, nextEnd];
        setText(text.slice(0, start) + replacement + text.slice(end));
    };

    const applyFormat = (format: Format) => {
        const input = inputRef.current;
        if (!input || sendingRef.current) return;

        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selected = text.slice(start, end);

        if (format === "list") {
            const lineStart = text.lastIndexOf("\n", start - 1) + 1;
            const nextLine = text.indexOf("\n", end);
            const lineEnd = nextLine === -1 ? text.length : nextLine;
            const source = text.slice(lineStart, lineEnd);
            const formatted = source.split("\n").map(line => line.startsWith("- ") ? line : `- ${line}`).join("\n");
            const offset = formatted.length - source.length;
            const cursor = start + (source.startsWith("- ") ? 0 : 2);
            updateSelection(lineStart, lineEnd, formatted, start === end ? cursor : lineStart, start === end ? cursor : end + offset);
            return;
        }

        if (format === "link") {
            const title = selected || "liên kết";
            const replacement = `[${title}](https://)`;
            const urlStart = start + title.length + 3;
            updateSelection(start, end, replacement, urlStart, urlStart + 8);
            return;
        }

        const codeBlock = selected.includes("\n");
        const markers = {
            bold: ["**", "**", "văn bản"],
            italic: ["*", "*", "văn bản"],
            strike: ["~~", "~~", "văn bản"],
            code: codeBlock
                ? [start === 0 || text[start - 1] === "\n" ? "```\n" : "\n```\n", end === text.length || text[end] === "\n" ? "\n```" : "\n```\n", "code"]
                : ["`", "`", "code"],
        } as const;
        const [before, after, placeholder] = markers[format];
        const content = selected || placeholder;
        updateSelection(start, end, before + content + after, start + before.length, start + before.length + content.length);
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
                applyFormat(key === "b" ? "bold" : "italic");
                return;
            }
        }

        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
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
        updateSelection(start, end, emoji, cursor, cursor);
    };

    const handleStickerSelect = (stickerId: StickerId) => {
        closePicker();
        void sendContent(createStickerMessage(stickerId), false);
    };

    const displayPreviewSeconds = previewDuration !== null
        ? (isPlayingPreview || previewCurrentTime > 0
            ? Math.max(previewDuration - previewCurrentTime, 0)
            : previewDuration)
        : recordingSeconds;

    const recordingTime = formatDuration(
        isRecording ? recordingSeconds : displayPreviewSeconds
    );
    const recordingProgress = Math.min((recordingSeconds / MAX_RECORDING_SECONDS) * 100, 100);
    const progressPercent = isRecording ? recordingProgress : playbackProgress;

    return (
        <form
            className={edit ? "chat-input-container chat-input-container--editing" : "chat-input-container"}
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
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z"
                hidden
                onChange={handleFileChange}
            />
            <button type="button" className="btn-camera">
                <Camera size={20} strokeWidth={2.5} />
            </button>

            <div className={`input-wrapper${showVoiceBar ? " input-wrapper--voice" : ""}`}>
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
                    <div className="format-toolbar" role="toolbar" aria-label="Định dạng tin nhắn">
                        {formats.map(({ id, label, icon: Icon }) => (
                            <button
                                key={id}
                                type="button"
                                aria-label={label}
                                title={label}
                                disabled={sending}
                                onMouseDown={event => event.preventDefault()}
                                onClick={() => applyFormat(id)}
                            >
                                <Icon size={17} strokeWidth={2} />
                            </button>
                        ))}
                    </div>
                )}
                {uploadingFile && (
                    <div className="file-upload-status">
                        <Paperclip size={16} />
                        <span>Đang gửi: {uploadingFileName}</span>
                    </div>
                )}

                <div className={`input-entry${showVoiceBar ? " input-entry--voice" : ""}`}>
                    {showVoiceBar ? (
                        <div className="voice-recording-bar">
                            {recordedVoiceUrl && (
                                <audio
                                    ref={previewAudioRef}
                                    src={recordedVoiceUrl}
                                    preload="metadata"
                                    onLoadedMetadata={handlePreviewLoadedMetadata}
                                    onDurationChange={(event) => {
                                        if (Number.isFinite(event.currentTarget.duration)) {
                                            setPreviewDuration(event.currentTarget.duration);
                                        }
                                    }}
                                    onPlay={() => setIsPlayingPreview(true)}
                                    onPause={() => setIsPlayingPreview(false)}
                                    onEnded={() => {
                                        setIsPlayingPreview(false);
                                        setPlaybackProgress(0);
                                        setPreviewCurrentTime(0);
                                    }}
                                    onTimeUpdate={(event) => {
                                        const audio = event.currentTarget;
                                        if (Number.isFinite(audio.duration) && audio.duration > 0) {
                                            setPreviewCurrentTime(audio.currentTime);
                                            setPlaybackProgress((audio.currentTime / audio.duration) * 100);
                                        }
                                    }}
                                />
                            )}

                            <button
                                type="button"
                                className="voice-recording-cancel"
                                aria-label="Hủy bản ghi âm"
                                title="Hủy bản ghi âm"
                                disabled={sending}
                                onClick={cancelRecording}
                            >
                                <X size={14} strokeWidth={2.75} />
                            </button>

                            <div className="voice-recording-track">
                                <div
                                    className={`voice-recording-progress${isRecording ? " voice-recording-progress--recording" : " voice-recording-progress--playing"}`}
                                    style={{ width: `${progressPercent}%` }}
                                />

                                <button
                                    type="button"
                                    className="voice-recording-stop"
                                    disabled={sending}
                                    aria-label={
                                        isRecording
                                            ? "Dừng ghi âm"
                                            : isPlayingPreview
                                                ? "Tạm dừng nghe thử"
                                                : "Nghe thử bản ghi"
                                    }
                                    title={
                                        isRecording
                                            ? "Dừng ghi âm"
                                            : isPlayingPreview
                                                ? "Tạm dừng"
                                                : "Nghe thử"
                                    }
                                    onClick={isRecording ? stopRecording : togglePreviewPlayback}
                                >
                                    {isRecording ? (
                                        <Square size={10} fill="currentColor" strokeWidth={0} />
                                    ) : isPlayingPreview ? (
                                        <Pause size={12} fill="currentColor" strokeWidth={0} />
                                    ) : (
                                        <Play size={12} fill="currentColor" strokeWidth={0} className="voice-play-icon" />
                                    )}
                                </button>

                                <span className="voice-recording-time">
                                    {recordingTime}
                                </span>
                            </div>

                            <button
                                type="button"
                                className="voice-recording-send"
                                disabled={sending}
                                aria-label="Gửi tin nhắn thoại"
                                title={sending ? "Đang gửi..." : "Gửi tin nhắn thoại"}
                                onClick={() => void handleVoiceAction()}
                            >
                                <Send size={16} strokeWidth={2.2} />
                            </button>
                        </div>
                    ) : (
                        <>
                            <button
                                type="button"
                                className={`format-toggle${toolbarOpen ? " format-toggle--active" : ""}`}
                                aria-label="Bật hoặc tắt thanh định dạng"
                                aria-pressed={toolbarOpen}
                                title="Định dạng tin nhắn"
                                disabled={sending}
                                onClick={() => {
                                    setToolbarOpen(current => !current);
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
                                aria-label={edit ? "Nội dung chỉnh sửa" : "Nội dung tin nhắn"}
                                aria-describedby={edit ? "edit-draft-label" : undefined}
                                value={text}
                                onChange={event => setText(event.target.value)}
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
                                            disabled={sending || uploadingImage}
                                            onClick={() => void startRecording()}
                                        >
                                            <Mic size={22} strokeWidth={1.75} />
                                        </button>

                                        <button
                                            type="button"
                                            aria-label="Gửi hình ảnh"
                                            title="Gửi hình ảnh"
                                            disabled={sending || uploadingImage || uploadingFile}
                                            onClick={() => imageInputRef.current?.click()}
                                        >
                                            <ImageIcon size={22} strokeWidth={1.75} />
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Gửi file"
                                            title="Gửi file"
                                            disabled={sending || uploadingImage || uploadingFile}
                                            onClick={() => fileInputRef.current?.click()}
                                        >
                                            <Paperclip size={22} strokeWidth={1.75} />
                                        </button>
                                        <div className="sticker-anchor" ref={pickerAnchorRef}>
                                            <button
                                                type="button"
                                                className="sticker-trigger"
                                                aria-label="Chọn emoji hoặc sticker"
                                                aria-expanded={pickerOpen}
                                                aria-haspopup="dialog"
                                                title="Emoji và sticker"
                                                disabled={sending || uploadingFile}
                                                onMouseDown={event => event.preventDefault()}
                                                onClick={() => {
                                                    setPickerOpen(current => !current);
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

                                        <button type="button" aria-label="Thêm">
                                            <Plus size={24} strokeWidth={1.75} />
                                        </button>
                                    </>
                                )}

                                <button
                                    type="submit"
                                    className={edit ? "save-edit-button" : "send-button"}
                                    disabled={!canSubmit}
                                    title={submitLabel}
                                    aria-label={submitLabel}
                                >
                                    {edit
                                        ? <Check size={18} aria-hidden="true" />
                                        : <Send size={20} strokeWidth={1.75} />
                                    }
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {(edit?.error || error) && (
                <p className="send-error">{edit?.error || error}</p>
            )}
        </form>
    );
}
