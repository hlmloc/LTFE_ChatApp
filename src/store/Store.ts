import { configureStore, createListenerMiddleware } from "@reduxjs/toolkit";
import authReducer from "./authSlice";
import messageReducer from "./slice/messageSlice";

export const messageEvents = createListenerMiddleware();

export const store = configureStore({
    reducer: {
        auth: authReducer,
        messages: messageReducer,
    },
    middleware: getDefault =>
        getDefault().prepend(messageEvents.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
