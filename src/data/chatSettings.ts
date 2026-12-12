import { useSyncExternalStore } from "react";
import type { Message } from "../types/message";

import {
    encodeMessage,
    decodeMessage,
    type SettingPacket
} from "./messageProtocol";

type Settings = {
    theme?: SettingPacket;
    self?: SettingPacket;
    peer?: SettingPacket;
};

const cache = new Map<string, Settings>();

const subscribers = new Set<() => void>();

function subscribe(fn: () => void) {
    subscribers.add(fn);

    return () => {
        subscribers.delete(fn);
    };
}

function keyOf(user: string, id: string) {
    return "ltfe-settings-v1:" + JSON.stringify([user, id]);
}

function read(key: string) {
    const saved = cache.get(key);

    if (saved) return saved;

    const state: Settings = {};

    try {
        const raw = JSON.parse(
            localStorage.getItem(key) ?? "{}"
        );

        for (
            const field of ["self", "peer", "theme"] as const
        ) {
            if (typeof raw[field] !== "string") {
                continue;
            }

            const packet = decodeMessage(raw[field]);

            if (packet?.kind === "setting" && (field === "theme") === (packet.field === "theme")) {
                state[field] = packet;
            }
        }
    } catch {}

    cache.set(key, state);

    return state;
}

export function useSettings(
    user: string | null,
    id: string
) {
    return useSyncExternalStore(
        subscribe,
        () => read(keyOf(user ?? "", id))
    );
}

export function applySettings(
    user: string,
    rows: Message[]
) {
    const dirty = new Set<string>();

    for (const row of rows) {
        const packet = decodeMessage(row.mes);

        if (packet?.kind !== "setting") {
            continue;
        }

        if (
            row.type === 0 &&
            row.name !== user &&
            row.to !== user
        ) {
            continue;
        }

        const other =
            row.type === 1 || row.name === user
                ? row.to
                : row.name;

        if (
            packet.field === "nickname" &&
            (
                row.type !== 0 ||
                (
                    packet.target !== user &&
                    packet.target !== other
                )
            )
        ) {
            continue;
        }

        const key = keyOf(
            user,
            row.type + ":" + other
        );

        const field =
            packet.field === "theme"
                ? "theme"
                : packet.target === user
                    ? "self"
                    : "peer";

        const state = read(key);

        const old = state[field];

        if (
            old &&
            (
                old.version > packet.version ||
                (
                    old.version === packet.version &&
                    old.eventId >= packet.eventId
                )
            )
        ) {
            continue;
        }

        cache.set(key, {
            ...state,
            [field]: packet
        });

        dirty.add(key);
    }

    for (const key of dirty) {
        try {
            const state = read(key);

            localStorage.setItem(
                key,
                JSON.stringify(
                    Object.fromEntries(
                        Object.entries(state).map(
                            ([k, packet]) => [
                                k,
                                encodeMessage(packet)
                            ]
                        )
                    )
                )
            );
        } catch {}
    }

    if (dirty.size) {
        subscribers.forEach(fn => fn());
    }
}
