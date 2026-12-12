import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import ScrollCueSettings from "../../../src/components/settings/ScrollCueSettings.tsx";
import {useSettingsStore} from "../../../src/stores/settings-store.ts";

afterEach(() => {
    useSettingsStore.setState({scrollCueArrowsEnabled: true});
    vi.clearAllMocks();
    cleanup();
});

describe("ScrollCueSettings", () => {
    it("persists the toggle and updates the store", async () => {
        invoke.mockImplementation(() => Promise.resolve(undefined));
        render(<ScrollCueSettings />);

        fireEvent.click(screen.getByRole("checkbox"));

        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_set_scroll_cue_arrows_enabled", {
                enabled: false,
            }),
        );
        expect(useSettingsStore.getState().scrollCueArrowsEnabled).toBe(false);
    });

    it("rolls the store back when persisting fails", async () => {
        invoke.mockImplementation(() => Promise.reject(new Error("write failed")));
        render(<ScrollCueSettings />);

        fireEvent.click(screen.getByRole("checkbox"));

        await waitFor(() => expect(invoke).toHaveBeenCalled());
        await waitFor(() => expect(useSettingsStore.getState().scrollCueArrowsEnabled).toBe(true));
    });
});
