import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));
vi.mock("@tauri-apps/api/window", () => ({
    getCurrentWindow: () => ({
        isAlwaysOnTop: () => Promise.resolve(false),
        isFullscreen: () => Promise.resolve(false),
    }),
}));

import {WindowStateButtons} from "../../src/pages/SettingsPage.tsx";
import {useCapabilitiesStore} from "../../src/stores/capabilities-store.ts";
import {Capabilities} from "../../src/types/capabilities.ts";

const CAPABILITIES: Capabilities = {
    alwaysOnTop: true,
    keybindListener: true,
    keybindEmitter: false,
    joystick: true,
    playback: true,
    platform: "LinuxWayland",
};

const KWIN_HINT = /install the vacs window behavior KWin script/;

function alwaysOnTopButton(): HTMLButtonElement {
    return screen.getByText(/Always/).closest("button")!;
}

beforeEach(() => {
    invoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
        switch (cmd) {
            case "app_get_always_on_top":
                return Promise.resolve(true);
            case "app_set_always_on_top":
                return Promise.resolve(args?.alwaysOnTop);
            default:
                return Promise.resolve(undefined);
        }
    });
});

afterEach(() => {
    cleanup();
    invoke.mockClear();
});

describe("WindowStateButtons", () => {
    it("takes always on top from the config, not the window state", async () => {
        useCapabilitiesStore.setState(CAPABILITIES);
        render(<WindowStateButtons />);

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_get_always_on_top", undefined),
        );
        await waitFor(() => expect(alwaysOnTopButton().className).toMatch(/blue/));

        fireEvent.click(alwaysOnTopButton());

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_set_always_on_top", {alwaysOnTop: false}),
        );
    });

    it("shows always on top as off where it is unavailable, even when configured", async () => {
        useCapabilitiesStore.setState({...CAPABILITIES, alwaysOnTop: false});
        render(<WindowStateButtons />);

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_get_always_on_top", undefined),
        );
        await Promise.resolve();

        expect(alwaysOnTopButton().className).not.toMatch(/blue/);
    });

    it("points to the KWin script on Wayland without always on top", () => {
        useCapabilitiesStore.setState({...CAPABILITIES, alwaysOnTop: false});
        render(<WindowStateButtons />);

        expect(alwaysOnTopButton().disabled).toBe(true);
        expect(alwaysOnTopButton().title).toMatch(KWIN_HINT);
        expect(screen.getByTitle("How to keep vacs on top")).toBeTruthy();
    });

    it("shows no KWin hint on other platforms without always on top", () => {
        useCapabilitiesStore.setState({...CAPABILITIES, alwaysOnTop: false, platform: "Unknown"});
        render(<WindowStateButtons />);

        expect(alwaysOnTopButton().title).not.toMatch(KWIN_HINT);
        expect(screen.queryByTitle("How to keep vacs on top")).toBeNull();
    });

    it("shows no KWin hint when the script is loaded", () => {
        useCapabilitiesStore.setState(CAPABILITIES);
        render(<WindowStateButtons />);

        expect(alwaysOnTopButton().disabled).toBe(false);
        expect(screen.queryByTitle("How to keep vacs on top")).toBeNull();
    });
});
