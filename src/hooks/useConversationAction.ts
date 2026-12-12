import { createContext, useContext } from "react";

export type Action = "delete" | "block" | "unblock";
type RequestAction = (action: Action, peer: string, id: string) => void;
export const ActionContext = createContext<RequestAction | null>(null);

export function useConversationAction() {
    const request = useContext(ActionContext);
    if (!request) throw new Error("Missing ConversationActions");
    return request;
}

