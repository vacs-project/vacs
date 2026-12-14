import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, renderHook} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import {useZoomHotkey} from "../../src/hooks/zoom-hotkey-hook.ts";
import {useMiniModeStore} from "../../src/stores/mini-mode-store.ts";

function pressZoomKey(init: KeyboardEventInit) {
    const event = new KeyboardEvent("keydown", {ctrlKey: true, cancelable: true, ...init});
    document.dispatchEvent(event);
    return event;
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useMiniModeStore.setState({enabled: false});
});

describe("useZoomHotkey", () => {
    it("changes the zoom level on Ctrl and plus", () => {
        renderHook(() => useZoomHotkey());

        const event = pressZoomKey({key: "+"});

        expect(invoke).toHaveBeenCalledWith("app_change_zoom_level", {change: "increase"});
        expect(event.defaultPrevented).toBe(true);
    });

    it("ignores Ctrl and plus while mini mode is enabled", () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useZoomHotkey());

        const event = pressZoomKey({key: "+"});

        expect(invoke).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("ignores the reset and decrease keys while mini mode is enabled", () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useZoomHotkey());

        pressZoomKey({key: "0"});
        pressZoomKey({key: "-"});

        expect(invoke).not.toHaveBeenCalled();
    });

    it("zooms again once mini mode is left", () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useZoomHotkey());
        pressZoomKey({key: "+"});

        useMiniModeStore.setState({enabled: false});
        pressZoomKey({key: "-"});

        expect(invoke).toHaveBeenCalledOnce();
        expect(invoke).toHaveBeenCalledWith("app_change_zoom_level", {change: "decrease"});
    });
});
