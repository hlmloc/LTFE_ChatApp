import {
    forwardRef,
    type SyntheticEvent,
    useCallback,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
} from "react";
import { Pause, Play, Send, Square, X } from "lucide-react";
import { uploadVoice, type UploadedVoice } from "../../services/MediaService";

const MAX_RECORDING_SECONDS = 60;

function formatDuration(totalSeconds: number): string {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
    const safeSeconds = Math.floor(totalSeconds);
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = String(safeSeconds % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
}

export type VoiceRecorderHandle = {
    startRecording: () => Promise<void>;
};

type VoiceRecorderBarProps = {
    disabled?: boolean;
    onSendVoice: (voice: UploadedVoice) => Promise<void>;
    onError: (message: string) => void;
    onActiveChange: (active: boolean) => void;
    onBusyChange?: (busy: boolean) => void;
};

const VoiceRecorderBar = forwardRef<VoiceRecorderHandle, VoiceRecorderBarProps>(
    function VoiceRecorderBar(
        { disabled = false, onSendVoice, onError, onActiveChange, onBusyChange },
        ref
    ) {
        const [isRecording, setIsRecording] = useState(false);
        const [recordingSeconds, setRecordingSeconds] = useState(0);
        const [recordedVoiceUrl, setRecordedVoiceUrl] = useState("");
        const [recordedVoiceFile, setRecordedVoiceFile] = useState<File | null>(null);
        const [isPlayingPreview, setIsPlayingPreview] = useState(false);
        const [playbackProgress, setPlaybackProgress] = useState(0);
        const [previewDuration, setPreviewDuration] = useState<number | null>(null);
        const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
        const [sendingVoice, setSendingVoice] = useState(false);

        const sendingRef = useRef(false);
        const sendAfterStopRef = useRef(false);
        const recordingTimerRef = useRef<number | null>(null);
        const mediaRecorderRef = useRef<MediaRecorder | null>(null);
        const mediaStreamRef = useRef<MediaStream | null>(null);
        const audioChunksRef = useRef<Blob[]>([]);
        const previewAudioRef = useRef<HTMLAudioElement | null>(null);

        const isActive = isRecording || Boolean(recordedVoiceUrl);

        useEffect(() => {
            onActiveChange(isActive);
        }, [isActive, onActiveChange]);

        useEffect(() => {
            onBusyChange?.(sendingVoice);
        }, [sendingVoice, onBusyChange]);

        const clearRecordingTimer = useCallback(() => {
            if (recordingTimerRef.current !== null) {
                window.clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }
        }, []);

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
                setRecordingSeconds((seconds) =>
                    Math.min(seconds + 1, MAX_RECORDING_SECONDS)
                );
            }, 1000);

            return clearRecordingTimer;
        }, [isRecording, clearRecordingTimer]);

        useEffect(() => {
            if (isRecording && recordingSeconds >= MAX_RECORDING_SECONDS) {
                stopRecording();
            }
        }, [isRecording, recordingSeconds, stopRecording]);

        const resetVoiceState = useCallback(
            (urlOverride?: string) => {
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
            },
            [clearRecordingTimer, recordedVoiceUrl]
        );

        const uploadAndSendVoice = useCallback(
            async (voiceFile: File, urlOverride?: string) => {
                if (sendingRef.current) return;

                sendingRef.current = true;
                setSendingVoice(true);
                onError("");

                try {
                    const uploadedVoice = await uploadVoice(voiceFile);
                    await onSendVoice(uploadedVoice);
                    resetVoiceState(urlOverride);
                } catch (err) {
                    onError(
                        err instanceof Error
                            ? err.message
                            : "Không thể gửi tin nhắn thoại"
                    );
                } finally {
                    sendingRef.current = false;
                    setSendingVoice(false);
                }
            },
            [onError, onSendVoice, resetVoiceState]
        );

        const startRecording = useCallback(async () => {
            try {
                clearRecordingTimer();
                onError("");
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

                onError(
                    err instanceof Error
                        ? err.message
                        : "Không thể bắt đầu ghi âm"
                );
            }
        }, [clearRecordingTimer, onError, recordedVoiceUrl, uploadAndSendVoice]);

        useImperativeHandle(
            ref,
            () => ({
                startRecording,
            }),
            [startRecording]
        );

        const togglePreviewPlayback = () => {
            const audio = previewAudioRef.current;
            if (!audio) return;

            if (audio.paused) {
                void audio.play();
            } else {
                audio.pause();
            }
        };

        const handlePreviewLoadedMetadata = (
            event: SyntheticEvent<HTMLAudioElement>
        ) => {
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

        if (!isActive) {
            return null;
        }

        const displayPreviewSeconds =
            previewDuration !== null
                ? isPlayingPreview || previewCurrentTime > 0
                    ? Math.max(previewDuration - previewCurrentTime, 0)
                    : previewDuration
                : recordingSeconds;

        const recordingTime = formatDuration(
            isRecording ? recordingSeconds : displayPreviewSeconds
        );
        const recordingProgress = Math.min(
            (recordingSeconds / MAX_RECORDING_SECONDS) * 100,
            100
        );
        const progressPercent = isRecording ? recordingProgress : playbackProgress;
        const isControlsDisabled = disabled || sendingVoice;

        return (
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
                            if (
                                Number.isFinite(audio.duration) &&
                                audio.duration > 0
                            ) {
                                setPreviewCurrentTime(audio.currentTime);
                                setPlaybackProgress(
                                    (audio.currentTime / audio.duration) * 100
                                );
                            }
                        }}
                    />
                )}

                <button
                    type="button"
                    className="voice-recording-cancel"
                    aria-label="Hủy bản ghi âm"
                    title="Hủy bản ghi âm"
                    disabled={isControlsDisabled}
                    onClick={() => resetVoiceState()}
                >
                    <X size={14} strokeWidth={2.75} />
                </button>

                <div className="voice-recording-track">
                    <div
                        className={`voice-recording-progress${
                            isRecording
                                ? " voice-recording-progress--recording"
                                : " voice-recording-progress--playing"
                        }`}
                        style={{ width: `${progressPercent}%` }}
                    />

                    <button
                        type="button"
                        className="voice-recording-stop"
                        disabled={isControlsDisabled}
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
                        onClick={
                            isRecording ? stopRecording : togglePreviewPlayback
                        }
                    >
                        {isRecording ? (
                            <Square size={10} fill="currentColor" strokeWidth={0} />
                        ) : isPlayingPreview ? (
                            <Pause size={12} fill="currentColor" strokeWidth={0} />
                        ) : (
                            <Play
                                size={12}
                                fill="currentColor"
                                strokeWidth={0}
                                className="voice-play-icon"
                            />
                        )}
                    </button>

                    <span className="voice-recording-time">{recordingTime}</span>
                </div>

                <button
                    type="button"
                    className="voice-recording-send"
                    disabled={isControlsDisabled}
                    aria-label="Gửi tin nhắn thoại"
                    title={sendingVoice ? "Đang gửi..." : "Gửi tin nhắn thoại"}
                    onClick={() => void handleVoiceAction()}
                >
                    <Send size={16} strokeWidth={2.2} />
                </button>
            </div>
        );
    }
);

export default VoiceRecorderBar;