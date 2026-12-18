import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import HotkeysConfigPage from "../../../src/components/settings/HotkeysConfigPage.tsx";
import {useCapabilitiesStore} from "../../../src/stores/capabilities-store.ts";
import {useErrorOverlayStore} from "../../../src/stores/error-overlay-store.ts";
import {Capabilities} from "../../../src/types/capabilities.ts";
import {KeybindsConfig} from "../../../src/types/keybinds.ts";

const KEYBINDS_CONFIG: KeybindsConfig = {
    acceptCall: null,
    endCall: null,
    toggleRadioPrio: null,
    sayAgain: null,
    toggleMiniMode: null,
};

const DEFAULT_CAPABILITIES: Capabilities = {
    alwaysOnTop: false,
    keybindListener: false,
    keybindEmitter: false,
    joystick: false,
    playback: false,
    platform: "Unknown",
};

const WAYLAND_WITHOUT_PORTAL: Capabilities = {
    ...DEFAULT_CAPABILITIES,
    joystick: true,
    platform: "LinuxWayland",
};

const HINT = /Keyboard shortcuts are unavailable on this desktop/;

function invokedCommands(): string[] {
    return invoke.mock.calls.map(([cmd]) => cmd);
}

function externalBindingCalls(): unknown[] {
    return invoke.mock.calls
        .filter(([cmd]) => cmd === "keybinds_get_external_binding")
        .map(([, args]) => args);
}

beforeEach(() => {
    invoke.mockImplementation((cmd: string) => {
        switch (cmd) {
            case "keybinds_get_keybinds_config":
                return Promise.resolve(KEYBINDS_CONFIG);
            case "keybinds_get_external_binding":
                return Promise.resolve(null);
            default:
                return Promise.resolve(undefined);
        }
    });
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useCapabilitiesStore.setState(DEFAULT_CAPABILITIES);
    useErrorOverlayStore.getState().close();
    vi.clearAllMocks();
});

describe("HotkeysConfigPage", () => {
    it("enters capture on click, leaves it on an outside click, and cancels it with the X", async () => {
        useCapabilitiesStore.setState({...DEFAULT_CAPABILITIES, keybindListener: true});
        invoke.mockImplementation((cmd: string) =>
            Promise.resolve(
                cmd === "keybinds_get_keybinds_config"
                    ? {...KEYBINDS_CONFIG, acceptCall: "F1"}
                    : undefined,
            ),
        );
        // jsdom has no crypto.randomUUID, which the capture session uses for its id.
        vi.stubGlobal("crypto", {randomUUID: () => "00000000-0000-4000-8000-000000000000"});

        render(<HotkeysConfigPage />);
        await waitFor(() => expect(screen.getAllByText("Not bound")).toHaveLength(2));

        // The bound row: label, then the selection field wrapper holding the field and the X.
        const wrapper = screen.getByText("Accept first call").nextElementSibling!;
        const field = wrapper.firstElementChild!;
        const remove = wrapper.lastElementChild!;
        expect(field.textContent).not.toBe("Not bound");

        fireEvent.click(field);
        expect(screen.getByText("Press your key")).toBeTruthy();

        fireEvent.click(document.body);
        await waitFor(() => expect(screen.queryByText("Press your key")).toBeNull());

        fireEvent.click(field);
        expect(screen.getByText("Press your key")).toBeTruthy();
        fireEvent.click(remove);
        await waitFor(() => expect(screen.queryByText("Press your key")).toBeNull());
        expect(field.textContent).not.toBe("Not bound");
        expect(invokedCommands()).not.toContain("keybinds_set_binding");
    });

    it("cancels the joystick capture when the page closes mid-capture", async () => {
        useCapabilitiesStore.setState({...DEFAULT_CAPABILITIES, joystick: true});
        invoke.mockImplementation((cmd: string) => {
            switch (cmd) {
                case "keybinds_get_keybinds_config":
                    return Promise.resolve(KEYBINDS_CONFIG);
                case "keybinds_capture_joystick_button":
                    return new Promise(() => {});
                default:
                    return Promise.resolve(undefined);
            }
        });
        vi.stubGlobal("crypto", {randomUUID: () => "00000000-0000-4000-8000-000000000000"});

        const {unmount} = render(<HotkeysConfigPage />);
        await waitFor(() => expect(screen.getAllByText("Not bound").length).toBeGreaterThan(0));
        fireEvent.click(screen.getAllByText("Not bound")[0]);
        await waitFor(() =>
            expect(invokedCommands()).toContain("keybinds_capture_joystick_button"),
        );

        await act(() => {
            unmount();
        });

        expect(invoke).toHaveBeenCalledWith("keybinds_cancel_joystick_capture", {
            captureId: "00000000-0000-4000-8000-000000000000",
        });
    });

    it("binds joystick-only without fetching portal shortcuts when the portal has none", async () => {
        useCapabilitiesStore.setState(WAYLAND_WITHOUT_PORTAL);

        render(<HotkeysConfigPage />);

        await waitFor(() => expect(screen.getAllByText("Not bound")).toHaveLength(5));
        expect(invokedCommands()).toContain("keybinds_get_keybinds_config");
        expect(invokedCommands()).not.toContain("keybinds_get_external_binding");
        expect(screen.getByText(HINT)).toBeTruthy();
        expect(useErrorOverlayStore.getState().visible).toBe(false);
    });

    it("fetches the portal shortcut of every field when the portal offers them", async () => {
        useCapabilitiesStore.setState({...WAYLAND_WITHOUT_PORTAL, keybindListener: true});

        render(<HotkeysConfigPage />);

        await waitFor(() => expect(externalBindingCalls()).toHaveLength(5));
        expect(externalBindingCalls()).toEqual([
            {keybind: "AcceptCall"},
            {keybind: "EndCall"},
            {keybind: "ToggleRadioPrio"},
            {keybind: "SayAgain"},
            {keybind: "ToggleMiniMode"},
        ]);
        expect(screen.queryByText(HINT)).toBeNull();
        expect(useErrorOverlayStore.getState().visible).toBe(false);
    });

    it("shows no hint and fetches no portal shortcuts on Windows", async () => {
        useCapabilitiesStore.setState({
            ...DEFAULT_CAPABILITIES,
            keybindListener: true,
            keybindEmitter: true,
            platform: "Windows",
        });

        render(<HotkeysConfigPage />);

        await waitFor(() => expect(screen.getAllByText("Not bound")).toHaveLength(5));
        expect(invokedCommands()).not.toContain("keybinds_get_external_binding");
        expect(screen.queryByText(HINT)).toBeNull();
    });

    it("saves the SAY AGAIN binding under its own keybind", async () => {
        useCapabilitiesStore.setState({...DEFAULT_CAPABILITIES, keybindListener: true});
        vi.stubGlobal("crypto", {randomUUID: () => "00000000-0000-4000-8000-000000000000"});

        render(<HotkeysConfigPage />);
        await waitFor(() => expect(screen.getAllByText("Not bound")).toHaveLength(5));

        const field = screen.getByText("SAY AGAIN").nextElementSibling!.firstElementChild!;
        fireEvent.click(field);
        fireEvent.keyDown(document, {code: "F9", key: "F9"});

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("keybinds_set_binding", {
                keybind: "SayAgain",
                input: "F9",
            }),
        );
        await waitFor(() => expect(screen.queryByText("Press your key")).toBeNull());
    });
});
