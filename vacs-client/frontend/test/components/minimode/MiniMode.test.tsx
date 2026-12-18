import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const {invoke, listen, startDragging} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<() => Promise<() => void>>(() => Promise.resolve(() => {})),
    startDragging: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("../../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));
vi.mock("@tauri-apps/api/window", () => ({getCurrentWindow: () => ({startDragging})}));

import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/preact";
import MiniMode from "../../../src/components/minimode/MiniMode.tsx";
import {useMiniModeStore} from "../../../src/stores/mini-mode-store.ts";
import {useSettingsStore} from "../../../src/stores/settings-store.ts";
import type {MiniModeLayout} from "../../../src/types/settings.ts";

const indicator = () => screen.getByTitle("Toggle mini mode");

const press = (x: number, y: number, button = 0) =>
    fireEvent.mouseDown(indicator(), {button, buttons: 1 << button, screenX: x, screenY: y});

const move = (x: number, y: number) =>
    fireEvent.mouseMove(indicator(), {buttons: 1, screenX: x, screenY: y});

const release = (x: number, y: number, button = 0) =>
    fireEvent.mouseUp(indicator(), {button, buttons: 0, screenX: x, screenY: y});

const exitCalls = () =>
    invoke.mock.calls.filter(
        ([cmd, args]) => cmd === "app_set_mini_mode_enabled" && args?.enabled === false,
    );

const setLayout = (layout: MiniModeLayout) =>
    useSettingsStore.setState({miniModeConfig: {layout, marqueeEnabled: true}});

beforeEach(() => {
    useMiniModeStore.setState({enabled: true});
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useMiniModeStore.setState({enabled: false});
    setLayout("IndicatorLeft");
});

describe("MiniMode", () => {
    describe("leaving", () => {
        it("exits on a left click on the indicator", async () => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50);
                release(50, 50);
            });

            expect(invoke).toHaveBeenCalledWith("app_set_mini_mode_enabled", {enabled: false});
            await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
        });

        it.each([
            ["middle", 1],
            ["right", 2],
        ])("ignores a %s button release", async (_name, button) => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50, button);
                release(50, 50, button);
            });

            expect(invoke).not.toHaveBeenCalled();
            expect(useMiniModeStore.getState().enabled).toBe(true);
        });

        it("exits only once on a double click", async () => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50);
                release(50, 50);
                press(50, 50);
                release(50, 50);
            });

            await waitFor(() => expect(useMiniModeStore.getState().enabled).toBe(false));
            expect(exitCalls()).toHaveLength(1);
        });

        it("still counts a move within 3 px as a click", async () => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50);
                move(53, 47);
                release(53, 47);
            });

            expect(startDragging).not.toHaveBeenCalled();
            expect(exitCalls()).toHaveLength(1);
        });

        it("does not exit after a drag beyond 3 px and starts the window drag once", async () => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50);
                move(54, 50);
                move(80, 50);
                release(80, 50);
            });

            expect(startDragging).toHaveBeenCalledOnce();
            expect(invoke).not.toHaveBeenCalled();
            expect(useMiniModeStore.getState().enabled).toBe(true);
        });

        it("exits on a click after an earlier drag", async () => {
            render(<MiniMode />);

            await act(() => {
                press(50, 50);
                move(80, 50);
                release(80, 50);
            });
            await act(() => {
                press(80, 50);
                release(80, 50);
            });

            expect(exitCalls()).toHaveLength(1);
        });
    });

    describe("layouts", () => {
        it("renders two slots next to the indicator on the left", () => {
            setLayout("IndicatorLeft");

            const {container} = render(<MiniMode />);

            expect(container.querySelectorAll(".w-32")).toHaveLength(2);
            expect(container.firstElementChild).not.toHaveClasses("flex-row-reverse");
        });

        it("reverses the row for the indicator on the right", () => {
            setLayout("IndicatorRight");

            const {container} = render(<MiniMode />);

            expect(container.querySelectorAll(".w-32")).toHaveLength(2);
            expect(container.firstElementChild).toHaveClasses("flex-row-reverse");
        });

        it("renders no slots with only the indicator", () => {
            setLayout("IndicatorOnly");

            const {container} = render(<MiniMode />);

            expect(container.querySelectorAll(".w-32")).toHaveLength(0);
            expect(screen.queryAllByRole("button")).toHaveLength(0);
            expect(indicator()).not.toBeNull();
        });
    });
});
