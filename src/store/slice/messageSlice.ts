import { createAction, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Message } from "../../types/message";

interface MessageState {
    messages: Message[];
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    currentChatName: string | null;
    page: number;
    hasMore: boolean;
}

const initialState: MessageState = {
    messages: [],
    loading: false,
    loadingMore: false,
    error: null,
    currentChatName: null,
    page: 1,
    hasMore: true,
};

const messageSlice = createSlice({
    name: "messages",
    initialState,
    reducers: {
        setMessages: (
            state,
            action: PayloadAction<{
                chatName: string;
                messages: Message[];
            }>
        ) => {
            const history = action.payload.messages;
            const ids = new Set(history.map(message => message.id).filter(id => id > 0));
            const live = state.loading
                ? state.messages.filter(message => !ids.has(message.id))
                : [];
            state.messages = [...history, ...live];
            state.currentChatName = action.payload.chatName;
            state.loading = false;
            state.loadingMore = false;
            state.error = null;
            state.page = 1;
            state.hasMore = history.length > 0;
        },

        prependMessages: (
            state,
            action: PayloadAction<{
                chatName: string;
                messages: Message[];
                page: number;
            }>
        ) => {
            if (state.currentChatName !== action.payload.chatName) {
                return;
            }

            const existingIds = new Set(
                state.messages.map(message => message.id).filter(id => id > 0)
            );
            const older = action.payload.messages.filter(
                message => !(message.id > 0 && existingIds.has(message.id))
            );

            state.messages = [...older, ...state.messages];
            state.page = action.payload.page;
            state.hasMore = older.length > 0;
            state.loadingMore = false;
        },

        setMessagesLoading: (state, action: PayloadAction<boolean>) => {
            state.loading = action.payload;
        },

        setMessagesLoadingMore: (state, action: PayloadAction<boolean>) => {
            state.loadingMore = action.payload;
        },

        setMessagesError: (state, action: PayloadAction<string>) => {
            state.error = action.payload;
            state.loading = false;
            state.loadingMore = false;
        },

        clearMessages: (state) => {
            state.messages = [];
            state.loading = false;
            state.loadingMore = false;
            state.error = null;
            state.currentChatName = null;
            state.page = 1;
            state.hasMore = true;
        },

        addMessage: (state, action: PayloadAction<Message>) => {
            state.messages.push(action.payload);
        },
    },
});

export const {
    setMessages,
    prependMessages,
    setMessagesLoading,
    setMessagesLoadingMore,
    setMessagesError,
    clearMessages,
    addMessage,
} = messageSlice.actions;

export const callRecordSent = createAction<Message>("messages/callRecordSent");

export default messageSlice.reducer;
