import {create} from "zustand/react";
import {Error} from "../error";

type ErrorOverlayState = {
    visible: boolean;
    queuedErrors: Error[];
    title: string;
    detail: string;
    isNonCritical: boolean;
    dismissable: boolean;
    timeoutId?: number;
    open: (err: Error) => void;
    displayError: (err: Error) => void;
    displayNextError: () => void;
    close: () => void;
    closeIfTitle: (title: string) => void;
};

const CLOSED_OVERLAY: Omit<
    ErrorOverlayState,
    "open" | "displayError" | "displayNextError" | "close" | "closeIfTitle"
> = {
    visible: false,
    queuedErrors: [],
    title: "",
    detail: "",
    isNonCritical: false,
    dismissable: true,
    timeoutId: undefined,
};

export const useErrorOverlayStore = create<ErrorOverlayState>()((set, get) => ({
    visible: false,
    queuedErrors: [],
    title: "",
    detail: "",
    isNonCritical: false,
    dismissable: true,
    timeoutId: undefined,
    open: (err: Error) => {
        if (get().visible) {
            set({queuedErrors: [err, ...get().queuedErrors]});
            return;
        }

        get().displayError(err);
    },
    displayError: (err: Error) => {
        const previousTimeoutId = get().timeoutId;
        if (previousTimeoutId !== undefined) {
            clearTimeout(previousTimeoutId);
        }

        const timeout_id =
            err.timeoutMs !== undefined
                ? setTimeout(() => get().displayNextError(), err.timeoutMs)
                : undefined;

        set({
            visible: true,
            title: err.title,
            detail: err.detail,
            isNonCritical: err.isNonCritical,
            dismissable: err.dismissable !== false,
            timeoutId: timeout_id,
        });
    },
    displayNextError: () => {
        let queuedErrors = get().queuedErrors;
        const err = queuedErrors.pop();

        if (err === undefined) {
            set(CLOSED_OVERLAY);
        } else {
            set({queuedErrors});
            get().displayError(err);
        }
    },
    close: () => {
        const timeout_id = get().timeoutId;
        if (timeout_id !== undefined) {
            clearTimeout(timeout_id);
        }
        get().displayNextError();
    },
    closeIfTitle: (title: string) => {
        if (!get().visible || get().title !== title) return;
        get().close();
    },
}));
