import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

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

import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";
import Clock from "../../src/components/Clock.tsx";
import {useMiniModeStore} from "../../src/stores/mini-mode-store.ts";
import {useSettingsStore} from "../../src/stores/settings-store.ts";
import {useUpdateStore} from "../../src/stores/update-store.ts";

const invokedCommands = () => invoke.mock.calls.map(([cmd]) => cmd);

beforeEach(() => {
    transport.isTauri = true;
    useUpdateStore.getState().actions.closeOverlay();
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useMiniModeStore.setState({enabled: false});
    useSettingsStore.setState({clockMode: "Realtime"});
});

describe("Clock", () => {
    describe("on desktop", () => {
        it("enters mini mode when the connection indicator is clicked", async () => {
            render(<Clock />);

            await act(() => {
                fireEvent.click(screen.getByTitle("Toggle mini mode"));
            });

            expect(invoke).toHaveBeenCalledWith("app_set_mini_mode_enabled", {enabled: true});
            expect(useMiniModeStore.getState().enabled).toBe(true);
        });

        it("does not cycle the clock mode when the connection indicator is clicked", async () => {
            render(<Clock />);

            await act(() => {
                fireEvent.click(screen.getByTitle("Toggle mini mode"));
            });

            expect(invokedCommands()).not.toContain("app_set_clock_mode");
            expect(useSettingsStore.getState().clockMode).toBe("Realtime");
        });

        it("does not invoke again while mini mode is already enabled", async () => {
            useMiniModeStore.setState({enabled: true});
            render(<Clock />);

            await act(() => {
                fireEvent.click(screen.getByTitle("Toggle mini mode"));
            });

            expect(invokedCommands()).toEqual([]);
        });

        it("cycles the clock mode when the rest of the clock is clicked", async () => {
            render(<Clock />);

            await act(() => {
                fireEvent.click(screen.getByTitle(/Updates every second/));
            });

            expect(invoke).toHaveBeenCalledWith("app_set_clock_mode", {clockMode: "Relaxed"});
            expect(invokedCommands()).not.toContain("app_set_mini_mode_enabled");
            await waitFor(() => expect(useSettingsStore.getState().clockMode).toBe("Relaxed"));
        });
    });

    describe("in a remote browser", () => {
        beforeEach(() => {
            transport.isTauri = false;
        });

        it("offers no mini mode title on the indicator", () => {
            const {container} = render(<Clock />);

            expect(screen.queryByTitle("Toggle mini mode")).toBeNull();
            expect(container.querySelector(".rounded-full")).not.toBeNull();
        });

        it("ignores indicator clicks and does not cycle the clock mode", async () => {
            const {container} = render(<Clock />);

            await act(() => {
                fireEvent.click(container.querySelector(".rounded-full")!);
            });

            expect(invokedCommands()).toEqual([]);
            expect(useMiniModeStore.getState().enabled).toBe(false);
            expect(useSettingsStore.getState().clockMode).toBe("Realtime");
        });
    });
});
