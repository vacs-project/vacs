import {invoke, InvokeArgs, isTauri, RemoteCommand} from "./transport";
import {useErrorOverlayStore} from "./stores/error-overlay-store.ts";
import {CallId, ClientId} from "./types/generic.ts";
import {CallTarget} from "./types/call.ts";

export type Error = {
    title: string;
    detail: string;
    isNonCritical: boolean;
    timeoutMs?: number;
    dismissable?: boolean;
};

export type CallErrorOrigin =
    {type: "call"} | {type: "client"; value: ClientId} | {type: "targets"; value: CallTarget[]};

export type CallError = {
    callId: CallId;
    origin: CallErrorOrigin;
    reason: string;
    callEnded?: boolean;
};

export async function invokeSafe<T>(cmd: RemoteCommand, args?: InvokeArgs): Promise<T | undefined> {
    try {
        return await invoke<T>(cmd, args);
    } catch (e) {
        openErrorOverlayFromUnknown(e);
    }
}

export async function invokeStrict<T>(cmd: RemoteCommand, args?: InvokeArgs): Promise<T> {
    try {
        return await invoke<T>(cmd, args);
    } catch (e) {
        openErrorOverlayFromUnknown(e);
        throw e;
    }
}

export function openErrorOverlayFromUnknown(e: unknown) {
    const openErrorOverlay = useErrorOverlayStore.getState().open;

    if (isError(e)) {
        openErrorOverlay(e);
    } else {
        logError(JSON.stringify(e));
        openErrorOverlay({
            title: "Unexpected error",
            detail: "An unknown error occurred",
            isNonCritical: false,
        });
    }
}

export function isError(err: unknown): err is Error {
    if (typeof err !== "object" || err === null) {
        return false;
    }

    const maybeError = err as Record<string, unknown>;

    return (
        typeof maybeError.title === "string" &&
        typeof maybeError.detail === "string" &&
        (maybeError.timeout_ms === undefined || typeof maybeError.timeout_ms === "number")
    );
}

export function safeSerialize(value: unknown): unknown {
    try {
        if (value instanceof Error) {
            return {
                name: value.name,
                message: value.message,
                stack: value.stack,
                cause: (value as any).cause /* oxlint-disable @typescript-eslint/no-explicit-any */,
            };
        }
        return JSON.parse(JSON.stringify(value));
    } catch {
        return String(value);
    }
}

export function logError(msg: string) {
    if (isTauri) {
        void import("@tauri-apps/plugin-log").then(mod => void mod.error(msg));
    } else {
        console.error(msg);
    }
}
