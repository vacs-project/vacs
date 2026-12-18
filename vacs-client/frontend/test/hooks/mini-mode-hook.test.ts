import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, renderHook, waitFor} from "@testing-library/preact";

const {invoke, listen, transport} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
    transport: {isTauri: true},
}));

vi.mock("../../src/transport", () => ({
    invoke,
    listen,
    get isTauri() {
        return transport.isTauri;
    },
    isRemote: () => !transport.isTauri,
}));

import {
    enterMiniMode,
    setupMiniModeListener,
    useLeaveMiniModeOnOverlay,
} from "../../src/hooks/mini-mode-hook.ts";
import {useMiniModeStore} from "../../src/stores/mini-mode-store.ts";
import {useErrorOverlayStore} from "../../src/stores/error-overlay-store.ts";
import {useConnectionStore} from "../../src/stores/connection-store.ts";
import {useUpdateStore} from "../../src/stores/update-store.ts";
import {PositionId} from "../../src/types/generic.ts";

const leaveCalls = () =>
    invoke.mock.calls.filter(
        ([cmd, args]) => cmd === "app_set_mini_mode_enabled" && args?.enabled === false,
    );

beforeEach(() => {
    transport.isTauri = true;
    useUpdateStore.getState().actions.closeOverlay();
});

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

describe("enterMiniMode", () => {
    it("renders the mini layout before the window shrinks", () => {
        let enabledWhenInvoked: boolean | undefined;
        invoke.mockImplementationOnce(async () => {
            enabledWhenInvoked = useMiniModeStore.getState().enabled;
        });

        enterMiniMode();

        expect(enabledWhenInvoked).toBe(true);
    });
});

describe("setupMiniModeListener", () => {
    const toggle = () => {
        const call = listen.mock.calls.find(
            (c: unknown[]) => c[0] === "app:toggle-mini-mode",
        ) as unknown as [string, () => void] | undefined;
        if (call === undefined) throw new Error("app:toggle-mini-mode was never registered");
        call[1]();
    };
    const calls = (enabled: boolean) =>
        invoke.mock.calls.filter(
            ([cmd, args]) => cmd === "app_set_mini_mode_enabled" && args?.enabled === enabled,
        );

    it("enters mini mode on the first toggle and leaves it on the second", async () => {
        setupMiniModeListener();

        toggle();
        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(true));
        expect(calls(true)).toHaveLength(1);

        toggle();
        await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
        expect(calls(false)).toHaveLength(1);
    });

    it("ignores the toggle while an error overlay is open", async () => {
        useErrorOverlayStore
            .getState()
            .open({title: "Call failed", detail: "", isNonCritical: false});
        setupMiniModeListener();

        toggle();
        await Promise.resolve();

        expect(useMiniModeStore.getState().enabled).toBe(false);
        expect(invoke.mock.calls.map(c => c[0])).not.toContain("app_set_mini_mode_enabled");
    });

    it("ignores the toggle while the update overlay is open", async () => {
        useUpdateStore.getState().actions.openMandatoryDialog();
        setupMiniModeListener();

        toggle();
        await Promise.resolve();

        expect(useMiniModeStore.getState().enabled).toBe(false);
        expect(invoke.mock.calls.map(c => c[0])).not.toContain("app_set_mini_mode_enabled");
    });

    it("does not listen for the toggle outside the desktop client", () => {
        transport.isTauri = false;

        setupMiniModeListener();

        expect(listen).not.toHaveBeenCalled();
    });
});
