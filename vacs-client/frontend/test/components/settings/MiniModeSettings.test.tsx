import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import MiniModeSettings from "../../../src/components/settings/MiniModeSettings.tsx";
import {useSettingsStore} from "../../../src/stores/settings-store.ts";

const DEFAULT_CONFIG = {layout: "IndicatorLeft", marqueeEnabled: true} as const;

afterEach(() => {
    useSettingsStore.setState({miniModeConfig: DEFAULT_CONFIG});
    vi.clearAllMocks();
    cleanup();
});

describe("MiniModeSettings", () => {
    it("persists the layout and updates the store", async () => {
        render(<MiniModeSettings />);

        fireEvent.change(screen.getByRole("combobox"), {target: {value: "IndicatorRight"}});

        const expected = {layout: "IndicatorRight", marqueeEnabled: true};
        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_set_mini_mode_config", {
                miniModeConfig: expected,
            }),
        );
        expect(useSettingsStore.getState().miniModeConfig).toEqual(expected);
    });

    it("persists the marquee toggle and updates the store", async () => {
        render(<MiniModeSettings />);

        fireEvent.click(screen.getByRole("checkbox"));

        const expected = {layout: "IndicatorLeft", marqueeEnabled: false};
        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("app_set_mini_mode_config", {
                miniModeConfig: expected,
            }),
        );
        expect(useSettingsStore.getState().miniModeConfig).toEqual(expected);
    });

    it("disables the marquee toggle when only the indicator is shown", () => {
        useSettingsStore.setState({
            miniModeConfig: {layout: "IndicatorOnly", marqueeEnabled: true},
        });
        render(<MiniModeSettings />);

        expect(screen.getByRole("checkbox")).toHaveProperty("disabled", true);
    });

    it("rolls the store back when persisting fails", async () => {
        invoke.mockImplementation(() => Promise.reject(new Error("write failed")));
        render(<MiniModeSettings />);

        fireEvent.click(screen.getByRole("checkbox"));

        await waitFor(() => expect(invoke).toHaveBeenCalled());
        await waitFor(() =>
            expect(useSettingsStore.getState().miniModeConfig).toEqual(DEFAULT_CONFIG),
        );
    });
});
