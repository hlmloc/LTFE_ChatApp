import { useEffect, useRef, useState } from "react";
import type { CallRecord } from "../data/messageProtocol";
import { isFriend } from "../data/friends";
import { blockedSince } from "../data/blockedUsers";

export type CallStatus = "outgoing" | "incoming" | "accepted";
export type CallKind = "audio" | "video";
export type VideoCallSession = {
    id: string;
    peer: string;
    status: CallStatus;
    kind: CallKind;
};

export type MediaStatus = "connecting" | "connected" | "disconnected";

type SignalType = "invite" | "accept" | "reject" | "cancel" | "end" | "missed" | "device" | "offer" | "answer" | "ice";
type MediaSignal = {
    type: "offer" | "answer";
    description: RTCSessionDescriptionInit;
} | {
    type: "ice";
    candidate: RTCIceCandidateInit;
};

type DeviceKind = "audio" | "video";
export type RemoteDevices = Record<DeviceKind, boolean | null>;
export type DeviceStatus = "off" | "loading" | "on";

type PeerSession = {
    callId: string;
    pc: RTCPeerConnection;
    local: MediaStream;
    senders: Partial<Record<DeviceKind, RTCRtpSender>>;
    pending: Set<DeviceKind>;
    remote: MediaStream;
    pendingIce: RTCIceCandidateInit[];
    chain: Promise<void>;
    timeout?: number;
    disconnectTimer?: number;
    initiator: boolean;
};

const CALL_TIMEOUT = 30000;
const MEDIA_TIMEOUT = 60000;
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 15000, 30000];
const ENDPOINT = import.meta.env.VITE_SIGNALING_URL || "ws://127.0.0.1:3001";

function mediaErrorMessage(error: unknown): string {
    if (error instanceof DOMException) {
        if (error.name === "NotAllowedError") return "Bạn chưa cấp quyền truy cập thiết bị gọi.";
        if (error.name === "NotFoundError") return "Không tìm thấy thiết bị gọi.";
        if (error.name === "NotReadableError") return "Không thể truy cập thiết bị gọi.";
    }
    return "Không thể thiết lập cuộc gọi.";
}

export function useVideoCall(username: string | null, onFinished?: (peer: string, record: CallRecord) => void) {
    const socketRef = useRef<WebSocket | null>(null);
    const callRef = useRef<VideoCallSession | null>(null);
    const peersRef = useRef<string[]>([]);
    const registered = useRef(false);
    const callTimer = useRef<number | undefined>(undefined);
    const rtcRef = useRef<PeerSession | null>(null);
    const reconnectRef = useRef<(() => void) | null>(null);
    const [call, setCall] = useState<VideoCallSession | null>(null);
    const [notice, setNotice] = useState("");
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
    const [devices, setDevices] = useState<Record<DeviceKind, DeviceStatus>>({ audio: "off", video: "off" });
    const [remoteDevices, setRemoteDevices] = useState<RemoteDevices>({ audio: null, video: null });
    const [connectedAt, setConnectedAt] = useState<number | null>(null);
    const connectedAtRef = useRef<number | null>(null);
    const onFinishedRef = useRef(onFinished);
    onFinishedRef.current = onFinished;
    const [deviceNotice, setDeviceNotice] = useState("");
    const signalingError = useRef("");
    const [mediaStatus, setMediaStatus] = useState<MediaStatus>("connecting");

    function updateCall(next: VideoCallSession | null) {
        window.clearTimeout(callTimer.current);
        callRef.current = next;
        setCall(next);
    }

    function send(type: SignalType, session: VideoCallSession, payload?: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; kind?: DeviceKind; enabled?: boolean }) {
        const socket = socketRef.current;
        if (!registered.current || socket?.readyState !== WebSocket.OPEN) return false;
        try {
            socket.send(JSON.stringify({
                type: "signal",
                data: { ...payload, type, callId: session.id, to: session.peer, ...(type === "invite" ? { callKind: session.kind } : {}) },
            }));
            return true;
        } catch {
            return false;
        }
    }

    function releaseMedia() {
        const rtc = rtcRef.current;
        rtcRef.current = null;
        if (!rtc) return;
        window.clearTimeout(rtc.timeout);
        window.clearTimeout(rtc.disconnectTimer);
        rtc.pc.onicecandidate = null;
        rtc.pc.ontrack = null;
        rtc.pc.onconnectionstatechange = null;
        rtc.pc.close();
        rtc.local.getTracks().forEach(track => track.stop());
        rtc.remote.getTracks().forEach(track => track.stop());
    }

    function finish(message = "", outcome?: CallRecord["outcome"]) {
        const current = callRef.current;
        const startedAt = connectedAtRef.current;
        if (current && (current.status === "outgoing" || rtcRef.current?.initiator) &&
            (startedAt !== null || outcome)) {
            onFinishedRef.current?.(current.peer, {
                callKind: current.kind,
                outcome: startedAt !== null ? "completed" : outcome!,
                duration: startedAt !== null ? Math.min(86400, Math.max(0, Math.floor((Date.now() - startedAt) / 1000))) : 0,
            });
        }
        releaseMedia();
        setLocalStream(null);
        setRemoteStream(null);
        setMediaStatus("connecting");
        setDevices({ audio: "off", video: "off" });
        setDeviceNotice("");
        setRemoteDevices({ audio: null, video: null });
        setConnectedAt(null);
        connectedAtRef.current = null;
        updateCall(null);
        if (message) setNotice(message);
    }

    function failMedia(rtc: PeerSession, message: string) {
        const current = callRef.current;
        if (rtcRef.current !== rtc || current?.id !== rtc.callId) return;
        send("end", current);
        finish(message);
    }

    function sendMedia(rtc: PeerSession, signal: MediaSignal) {
        const current = callRef.current;
        if (rtcRef.current !== rtc || current?.id !== rtc.callId) return;
        if (!send(signal.type, current, signal)) {
            failMedia(rtc, "Không thể kết nối cuộc gọi.");
        }
    }

    function queueMedia(rtc: PeerSession, task: () => Promise<void>) {
        rtc.chain = rtc.chain.then(async () => {
            if (rtcRef.current === rtc) await task();
        }).catch(error => failMedia(rtc, mediaErrorMessage(error)));
    }

    function publishDevice(rtc: PeerSession, kind: DeviceKind) {
        const current = callRef.current;
        if (rtcRef.current !== rtc || current?.id !== rtc.callId) return;
        send("device", current, {
            kind,
            enabled: rtc.local.getTracks().some(track => track.kind === kind && track.readyState === "live"),
        });
    }

    async function toggleDevice(kind: DeviceKind) {
        const rtc = rtcRef.current;
        const sender = rtc?.senders[kind];
        if (!rtc || !sender || rtc.pending.has(kind)) return;
        rtc.pending.add(kind);
        setDevices(current => ({ ...current, [kind]: "loading" }));
        setDeviceNotice("");
        let acquired: MediaStream | undefined;
        const label = kind === "video" ? "camera" : "microphone";
        try {
            const existing = rtc.local.getTracks().find(track => track.kind === kind);
            if (existing) {
                await sender.replaceTrack(null);
                existing.stop();
                rtc.local.removeTrack(existing);
                if (rtcRef.current === rtc) setDevices(current => ({ ...current, [kind]: "off" }));
            } else {
                acquired = await navigator.mediaDevices.getUserMedia({ audio: kind === "audio", video: kind === "video" });
                if (rtcRef.current !== rtc) return;
                const track = acquired.getTracks().find(item => item.kind === kind);
                if (!track) throw new Error();
                await sender.replaceTrack(track);
                if (rtcRef.current !== rtc) return;
                rtc.local.addTrack(track);
                acquired = undefined;
                track.onended = () => {
                    if (rtcRef.current !== rtc) return;
                    rtc.local.removeTrack(track);
                    setLocalStream(new MediaStream(rtc.local.getTracks()));
                    setDevices(current => ({ ...current, [kind]: "off" }));
                    publishDevice(rtc, kind);
                };
                setDevices(current => ({ ...current, [kind]: "on" }));
            }
        } catch {
            if (rtcRef.current === rtc) {
                const enabled = rtc.local.getTracks().some(track => track.kind === kind);
                setDevices(current => ({ ...current, [kind]: enabled ? "on" : "off" }));
                setDeviceNotice(current => current && !current.includes(label) ? current + " Không thể truy cập " + label + "." : "Không thể truy cập " + label + ".");
            }
        } finally {
            acquired?.getTracks().forEach(track => track.stop());
            rtc.pending.delete(kind);
            if (rtcRef.current === rtc) {
                setLocalStream(new MediaStream(rtc.local.getTracks()));
                publishDevice(rtc, kind);
            }
        }
    }

    function startDevices(rtc: PeerSession) {
        if (rtcRef.current !== rtc) return;
        void toggleDevice("audio");
        if (callRef.current?.kind === "video") void toggleDevice("video");
    }

    function startMedia(session: VideoCallSession, initiator: boolean) {
        updateCall({ ...session, status: "accepted" });
        setMediaStatus("connecting");
        connectedAtRef.current = null;
        setDevices({ audio: "loading", video: session.kind === "video" ? "loading" : "off" });
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
            send("end", session);
            finish("Thiết bị gọi cần localhost hoặc HTTPS.");
            return;
        }

        let pc: RTCPeerConnection;
        try {
            pc = new RTCPeerConnection({ iceServers: [] });
        } catch {
            send("end", session);
            finish("Không thể thiết lập cuộc gọi.");
            return;
        }

        const rtc: PeerSession = {
            callId: session.id,
            pc,
            local: new MediaStream(),
            senders: {},
            pending: new Set(),
            remote: new MediaStream(),
            pendingIce: [],
            chain: Promise.resolve(),
            initiator,
        };
        rtcRef.current = rtc;
        rtc.timeout = window.setTimeout(() => failMedia(rtc, "Kết nối cuộc gọi quá thời gian chờ."), MEDIA_TIMEOUT);

        pc.onicecandidate = event => {
            if (event.candidate) sendMedia(rtc, { type: "ice", candidate: event.candidate.toJSON() });
        };

        pc.ontrack = event => {
            if (rtcRef.current !== rtc) return;
            if (!rtc.remote.getTracks().some(track => track.id === event.track.id)) {
                rtc.remote.addTrack(event.track);
            }
            setRemoteStream(rtc.remote);
        };

        pc.onconnectionstatechange = () => {
            if (rtcRef.current !== rtc) return;
            window.clearTimeout(rtc.disconnectTimer);
            if (pc.connectionState === "connected") {
                window.clearTimeout(rtc.timeout);
                setMediaStatus("connected");
                if (connectedAtRef.current === null) connectedAtRef.current = Date.now();
                setConnectedAt(connectedAtRef.current);
                publishDevice(rtc, "audio");
                if (session.kind === "video") publishDevice(rtc, "video");
            } else if (pc.connectionState === "disconnected") {
                setMediaStatus("disconnected");
                rtc.disconnectTimer = window.setTimeout(() => failMedia(rtc, "Mất kết nối cuộc gọi."), 10000);
            } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
                failMedia(rtc, "Không thể kết nối cuộc gọi.");
            }
        };

        if (initiator) {
            queueMedia(rtc, async () => {
                rtc.senders.audio = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
                if (session.kind === "video") rtc.senders.video = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
                const offer = await pc.createOffer();
                if (rtcRef.current !== rtc) return;
                await pc.setLocalDescription(offer);
                if (pc.localDescription) sendMedia(rtc, { type: "offer", description: pc.localDescription.toJSON() });
                startDevices(rtc);
            });
        }
    }

    function receiveMedia(rtc: PeerSession, signal: MediaSignal) {
        queueMedia(rtc, async () => {
            const { pc } = rtc;
            if (signal.type === "ice") {
                if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate);
                else rtc.pendingIce.push(signal.candidate);
                return;
            }
            if ((signal.type === "offer" && rtc.initiator) || (signal.type === "answer" && !rtc.initiator)) return;
            if (pc.remoteDescription) return;
            await pc.setRemoteDescription(signal.description);
            for (const candidate of rtc.pendingIce.splice(0)) {
                if (rtcRef.current !== rtc) return;
                await pc.addIceCandidate(candidate);
            }
            if (signal.type === "offer" && rtcRef.current === rtc) {
                for (const transceiver of pc.getTransceivers()) {
                    const kind = transceiver.receiver.track.kind;
                    if (kind !== "audio" && kind !== "video") continue;
                    transceiver.direction = "sendrecv";
                    rtc.senders[kind] = transceiver.sender;
                }
                const answer = await pc.createAnswer();
                if (rtcRef.current !== rtc) return;
                await pc.setLocalDescription(answer);
                if (pc.localDescription) sendMedia(rtc, { type: "answer", description: pc.localDescription.toJSON() });
                startDevices(rtc);
            }
        });
    }

    function waitForAnswer(session: VideoCallSession) {
        updateCall(session);
        callTimer.current = window.setTimeout(() => {
            const current = callRef.current;
            if (current?.id !== session.id || current.status === "accepted") return;
            send(current.status === "outgoing" ? "cancel" : "missed", current);
            finish(current.status === "incoming" ? `Cuộc gọi nhỡ từ ${current.peer}.` : "Cuộc gọi không được trả lời.", current.status === "outgoing" ? "missed" : undefined);
        }, CALL_TIMEOUT);
    }

    useEffect(() => {
        if (!username) return;
        let active = true;
        let retryTimer: number | undefined;
        let connectionTimer: number | undefined;
        let attempts = 0;

        function scheduleReconnect() {
            if (!active) return;
            window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(connect, RETRY_DELAYS[Math.min(attempts++, RETRY_DELAYS.length - 1)]);
        }

        function connect() {
            if (!active || socketRef.current) return;
            window.clearTimeout(retryTimer);
            let socket: WebSocket;
            try {
                const url = new URL(ENDPOINT);
                if (!["ws:", "wss:"].includes(url.protocol)) return;
                socket = new WebSocket(url);
            } catch {
                scheduleReconnect();
                return;
            }

            socketRef.current = socket;
            connectionTimer = window.setTimeout(() => {
                if (socketRef.current === socket) socket.close();
            }, 8000);

            socket.onopen = () => {
                if (socketRef.current !== socket) return;
                socket.send(JSON.stringify({ type: "register", username }));
            };

            socket.onmessage = event => {
                if (socketRef.current !== socket) return;
                try {
                    const message = JSON.parse(event.data);
                    if (message?.type === "registered") {
                        registered.current = true;
                        signalingError.current = "";
                        attempts = 0;
                        window.clearTimeout(connectionTimer);
                        return;
                    }
                    if (message?.type === "error" && typeof message.message === "string") {
                        if (callRef.current?.id === message.callId && message.callId) finish(message.message);
                        else if (!registered.current) signalingError.current = message.message;
                        return;
                    }
                    if (!registered.current) return;
                    if (message?.type === "presence" && Array.isArray(message.users)) {
                        const users = message.users.filter((user: unknown): user is string =>
                            typeof user === "string" && user !== username
                        );
                        peersRef.current = users;
                        if (callRef.current && !users.includes(callRef.current.peer)) {
                            finish(callRef.current.status === "incoming" ? `Cuộc gọi nhỡ từ ${callRef.current.peer}.` : "Đối phương đã ngắt kết nối.", callRef.current.status === "outgoing" ? "missed" : undefined);
                        }
                        return;
                    }
                    const data = message?.data;
                    if (!username || message?.type !== "signal" || data?.to !== username ||
                        typeof data.from !== "string" || !peersRef.current.includes(data.from) ||
                        typeof data.callId !== "string" || !data.callId) return;

                    const current = callRef.current;
                    if (data.type === "invite") {
                        if (!isFriend(username, data.from) || blockedSince(username, data.from)) return;
                        if (current) {
                            if (current.id !== data.callId) {
                                send("reject", { id: data.callId, peer: data.from, status: "incoming", kind: data.callKind === "audio" ? "audio" : "video" });
                            }
                            return;
                        }
                        setNotice("");
                        waitForAnswer({ id: data.callId, peer: data.from, status: "incoming", kind: data.callKind === "audio" ? "audio" : "video" });
                        return;
                    }
                    if (!current || current.id !== data.callId || current.peer !== data.from) return;
                    if (data.type === "accept" && current.status === "outgoing") {
                        startMedia(current, true);
                    } else if (data.type === "reject" && current.status === "outgoing") {
                        finish("Đối phương đã từ chối cuộc gọi.", "declined");
                    } else if (data.type === "missed" && current.status === "outgoing") {
                        finish("Cuộc gọi không được trả lời.", "missed");
                    } else if (data.type === "cancel" && current.status !== "outgoing") {
                        finish(current.status === "incoming" ? `Cuộc gọi nhỡ từ ${current.peer}.` : "Đối phương đã hủy cuộc gọi.");
                    } else if (data.type === "end") {
                        finish("Cuộc gọi đã kết thúc.");
                    } else if (current.status === "accepted" && rtcRef.current) {
                        if (data.type === "device" && (data.kind === "audio" || data.kind === "video") && typeof data.enabled === "boolean") {
                            const kind: DeviceKind = data.kind;
                            const enabled: boolean = data.enabled;
                            setRemoteDevices(previous => ({ ...previous, [kind]: enabled }));
                        } else if ((data.type === "offer" || data.type === "answer") &&
                            data.description?.type === data.type && typeof data.description.sdp === "string") {
                            receiveMedia(rtcRef.current, { type: data.type, description: data.description });
                        } else if (data.type === "ice" && typeof data.candidate?.candidate === "string") {
                            receiveMedia(rtcRef.current, { type: "ice", candidate: data.candidate });
                        }
                    }
                } catch {
                    if (callRef.current) {
                        send("end", callRef.current);
                        finish("Không thể thiết lập cuộc gọi.");
                    }
                }
            };

            socket.onerror = () => {
                if (socketRef.current === socket) socket.close();
            };

            socket.onclose = () => {
                if (socketRef.current !== socket) return;
                window.clearTimeout(connectionTimer);
                registered.current = false;
                socketRef.current = null;
                peersRef.current = [];
                if (callRef.current) finish("Mất kết nối cuộc gọi.");
                scheduleReconnect();
            };
        }

        reconnectRef.current = () => {
            if (socketRef.current) return;
            attempts = 0;
            connect();
        };

        const online = () => reconnectRef.current?.();
        window.addEventListener("online", online);
        retryTimer = window.setTimeout(connect, 0);

        return () => {
            active = false;
            window.removeEventListener("online", online);
            window.clearTimeout(retryTimer);
            window.clearTimeout(connectionTimer);
            window.clearTimeout(callTimer.current);
            reconnectRef.current = null;
            const socket = socketRef.current;
            socketRef.current = null;
            registered.current = false;
            peersRef.current = [];
            callRef.current = null;
            releaseMedia();
            socket?.close();
        };
    }, [username]);

    function invite(peer: string, kind: CallKind = "video") {
        if (!username || !isFriend(username, peer) || blockedSince(username, peer)) return;
        if (callRef.current) {
            setNotice("Bạn đang có cuộc gọi.");
            return;
        }
        if (!registered.current) {
            reconnectRef.current?.();
            setNotice(signalingError.current || "Chưa kết nối cuộc gọi. Vui lòng thử lại.");
            return;
        }
        if (!peersRef.current.includes(peer)) {
            setNotice("Người nhận chưa sẵn sàng nhận cuộc gọi.");
            return;
        }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")).join("");
        const session: VideoCallSession = { id, peer, status: "outgoing", kind };
        if (!send("invite", session)) {
            setNotice("Không thể gửi cuộc gọi.");
            return;
        }
        setNotice("");
        waitForAnswer(session);
    }

    function accept() {
        const current = callRef.current;
        if (current?.status !== "incoming") return;
        if (send("accept", current)) startMedia(current, false);
        else finish("Không thể chấp nhận cuộc gọi.");
    }

    function closeCall() {
        const current = callRef.current;
        if (!current) return;
        send(current.status === "incoming" ? "reject" : current.status === "outgoing" ? "cancel" : "end", current);
        finish("", current.status === "outgoing" ? "cancelled" : undefined);
    }

    return { call, mediaStatus, connectedAt, localStream, remoteStream, devices, remoteDevices, deviceNotice, toggleDevice, notice, clearNotice: () => setNotice(""), invite, accept, closeCall };
}
