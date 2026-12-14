import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, renderHook, waitFor} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import {useLeaveMiniModeOnOverlay} from "../../src/hooks/mini-mode-hook.ts";
import {useMiniModeStore} from "../../src/stores/mini-mode-store.ts";
import {useErrorOverlayStore} from "../../src/stores/error-overlay-store.ts";
import {useConnectionStore} from "../../src/stores/connection-store.ts";
import {PositionId} from "../../src/types/generic.ts";

const leaveCalls = () =>
    invoke.mock.calls.filter(
        ([cmd, args]) => cmd === "app_set_mini_mode_enabled" && args?.enabled === false,
    );

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useMiniModeStore.setState({enabled: false});
    useErrorOverlayStore.getState().close();
    useConnectionStore.setState({
        connectionState: "disconnected",
        positionsToSelect: [],
        terminateOverlayVisible: false,
    });
});

describe("useLeaveMiniModeOnOverlay", () => {
    it("leaves mini mode when an error overlay opens", async () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useLeaveMiniModeOnOverlay());

        void act(() =>
            useErrorOverlayStore
                .getState()
                .open({title: "Call failed", detail: "", isNonCritical: false}),
        );

        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
        expect(leaveCalls()).toHaveLength(1);
    });

    it("leaves mini mode when the connection terminate overlay opens", async () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useLeaveMiniModeOnOverlay());

        void act(() => useConnectionStore.getState().setTerminateOverlayVisible(true));

        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
    });

    it("leaves mini mode when a position has to be selected", async () => {
        useMiniModeStore.setState({enabled: true});
        renderHook(() => useLeaveMiniModeOnOverlay());

        void act(() =>
            useConnectionStore.setState({
                connectionState: "connecting",
                positionsToSelect: ["LOWW_APP" as PositionId, "LOWW_TWR" as PositionId],
            }),
        );

        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
    });

    it("leaves mini mode when entering it while an overlay is open", async () => {
        void act(() => useConnectionStore.getState().setTerminateOverlayVisible(true));
        renderHook(() => useLeaveMiniModeOnOverlay());

        void act(() => useMiniModeStore.getState().setEnabled(true));

        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
    });

    it("does nothing outside mini mode", async () => {
        renderHook(() => useLeaveMiniModeOnOverlay());

        void act(() => useConnectionStore.getState().setTerminateOverlayVisible(true));

        await Promise.resolve();
        expect(leaveCalls()).toHaveLength(0);
    });
});
