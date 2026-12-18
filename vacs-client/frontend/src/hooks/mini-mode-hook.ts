import {useEffect} from "preact/hooks";
import {isTauri, listen} from "../transport";
import {invokeSafe} from "../error.ts";
import {useMiniModeStore} from "../stores/mini-mode-store.ts";
import {useErrorOverlayStore} from "../stores/error-overlay-store.ts";
import {useConnectionStore} from "../stores/connection-store.ts";
import {useUpdateStore} from "../stores/update-store.ts";

const MINI_MODE_ATTRIBUTE = "data-mini-mode";

type ConnectionState = ReturnType<typeof useConnectionStore.getState>;

const selectPositionSelectVisible = (state: ConnectionState) =>
    state.connectionState === "connecting" && state.positionsToSelect.length > 0;

function selectAutoExitOverlayVisible() {
    const connection = useConnectionStore.getState();
    return (
        useErrorOverlayStore.getState().visible ||
        connection.terminateOverlayVisible ||
        selectPositionSelectVisible(connection)
    );
}

/** Restores the main window. Does nothing outside the desktop client or mini mode. */
export async function leaveMiniMode() {
    if (!isTauri || !useMiniModeStore.getState().enabled) return;

    await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
    useMiniModeStore.getState().setEnabled(false);
    document.body.removeAttribute(MINI_MODE_ATTRIBUTE);
}

/**
 * Shrinks the window to mini mode. Does nothing outside the desktop client, in mini mode, or while
 * an overlay is open.
 */
export function enterMiniMode() {
    if (!isTauri || useMiniModeStore.getState().enabled) return;
    if (selectAutoExitOverlayVisible() || useUpdateStore.getState().overlayVisible) return;

    // The mini layout must render before the window shrinks, or the main layout flashes in it.
    useMiniModeStore.getState().setEnabled(true);
    document.body.setAttribute(MINI_MODE_ATTRIBUTE, "true");
    void invokeSafe("app_set_mini_mode_enabled", {enabled: true});
}

export function toggleMiniMode() {
    return useMiniModeStore.getState().enabled ? leaveMiniMode() : enterMiniMode();
}

export function setupMiniModeListener() {
    const unlisten = isTauri
        ? listen<null>("app:toggle-mini-mode", () => void toggleMiniMode())
        : undefined;

    return () => {
        void unlisten?.then(fn => fn());
    };
}

/** Leaves mini mode whenever an overlay opens, since overlays only render in the main window. */
export function useLeaveMiniModeOnOverlay() {
    const enabled = useMiniModeStore(state => state.enabled);
    const errorOverlayVisible = useErrorOverlayStore(state => state.visible);
    const terminateOverlayVisible = useConnectionStore(state => state.terminateOverlayVisible);
    const positionSelectVisible = useConnectionStore(selectPositionSelectVisible);
    const overlayVisible = errorOverlayVisible || terminateOverlayVisible || positionSelectVisible;

    useEffect(() => {
        if (enabled && overlayVisible) void leaveMiniMode();
    }, [enabled, overlayVisible]);
}
