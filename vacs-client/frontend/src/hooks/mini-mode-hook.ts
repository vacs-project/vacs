import {useEffect} from "preact/hooks";
import {isTauri} from "../transport";
import {invokeSafe} from "../error.ts";
import {useMiniModeStore} from "../stores/mini-mode-store.ts";
import {useErrorOverlayStore} from "../stores/error-overlay-store.ts";
import {useConnectionStore} from "../stores/connection-store.ts";

/** Restores the main window. Does nothing outside the desktop client or mini mode. */
export async function leaveMiniMode() {
    if (!isTauri || !useMiniModeStore.getState().enabled) return;

    await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
    useMiniModeStore.getState().setEnabled(false);
}

/** Leaves mini mode whenever an overlay opens, since overlays only render in the main window. */
export function useLeaveMiniModeOnOverlay() {
    const enabled = useMiniModeStore(state => state.enabled);
    const errorOverlayVisible = useErrorOverlayStore(state => state.visible);
    const terminateOverlayVisible = useConnectionStore(state => state.terminateOverlayVisible);
    const positionSelectVisible = useConnectionStore(
        state => state.connectionState === "connecting" && state.positionsToSelect.length > 0,
    );
    const overlayVisible = errorOverlayVisible || terminateOverlayVisible || positionSelectVisible;

    useEffect(() => {
        if (enabled && overlayVisible) void leaveMiniMode();
    }, [enabled, overlayVisible]);
}
