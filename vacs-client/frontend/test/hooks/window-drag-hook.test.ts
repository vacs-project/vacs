import {afterEach, describe, expect, it, vi} from "vitest";
import {renderHook} from "@testing-library/preact";

const {startDragging} = vi.hoisted(() => ({
    startDragging: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/window", () => ({getCurrentWindow: () => ({startDragging})}));

import {useWindowDrag} from "../../src/hooks/window-drag-hook.ts";

const mouse = (init: {button?: number; buttons?: number; x: number; y: number}) =>
    ({
        button: init.button ?? 0,
        buttons: init.buttons ?? 1,
        screenX: init.x,
        screenY: init.y,
    }) as MouseEvent;

function setup() {
    const {result} = renderHook(() => useWindowDrag());
    return result.current;
}

afterEach(() => {
    vi.clearAllMocks();
});

describe("useWindowDrag", () => {
    it("does not start dragging after a move of exactly 3 px", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 103, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 100, y: 97}));

        expect(startDragging).not.toHaveBeenCalled();
    });

    it("starts dragging after a move of 4 px on the x axis", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 104, y: 100}));

        expect(startDragging).toHaveBeenCalledOnce();
    });

    it("starts dragging after a move of 4 px on the y axis", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 100, y: 96}));

        expect(startDragging).toHaveBeenCalledOnce();
    });

    it("starts dragging only once while the button stays held", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 110, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 120, y: 100}));

        expect(startDragging).toHaveBeenCalledOnce();
    });

    it("does not drag without the primary button held", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 150, y: 100, buttons: 0}));
        dragHandlers.onMouseMove(mouse({x: 150, y: 100, buttons: 2}));

        expect(startDragging).not.toHaveBeenCalled();
    });

    it("does not drag when moving without a prior press", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseMove(mouse({x: 150, y: 100}));

        expect(startDragging).not.toHaveBeenCalled();
    });

    it("is not armed by a right button press", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100, button: 2, buttons: 2}));
        dragHandlers.onMouseMove(mouse({x: 150, y: 100}));

        expect(startDragging).not.toHaveBeenCalled();
    });

    it("is not disarmed by a right button release", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseUp(mouse({x: 100, y: 100, button: 2, buttons: 1}));
        dragHandlers.onMouseMove(mouse({x: 150, y: 100}));

        expect(startDragging).toHaveBeenCalledOnce();
    });

    it("does not drag after the button was released", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseUp(mouse({x: 100, y: 100, buttons: 0}));
        dragHandlers.onMouseMove(mouse({x: 150, y: 100}));

        expect(startDragging).not.toHaveBeenCalled();
    });

    describe("isClick", () => {
        it("is true within the dead zone", () => {
            const {dragHandlers, isClick} = setup();

            dragHandlers.onMouseDown(mouse({x: 100, y: 100}));

            expect(isClick(mouse({x: 100, y: 100}))).toBe(true);
            expect(isClick(mouse({x: 103, y: 97}))).toBe(true);
        });

        it("is false beyond the dead zone on either axis", () => {
            const {dragHandlers, isClick} = setup();

            dragHandlers.onMouseDown(mouse({x: 100, y: 100}));

            expect(isClick(mouse({x: 104, y: 100}))).toBe(false);
            expect(isClick(mouse({x: 100, y: 96}))).toBe(false);
        });

        it("is true without a recorded press", () => {
            const {isClick} = setup();

            expect(isClick(mouse({x: 500, y: 500}))).toBe(true);
        });
    });

    it("drags again after a swallowed mouseup once the next press re-arms it", () => {
        const {dragHandlers} = setup();

        dragHandlers.onMouseDown(mouse({x: 100, y: 100}));
        dragHandlers.onMouseMove(mouse({x: 120, y: 100}));
        expect(startDragging).toHaveBeenCalledOnce();

        dragHandlers.onMouseDown(mouse({x: 300, y: 300}));
        dragHandlers.onMouseMove(mouse({x: 320, y: 300}));

        expect(startDragging).toHaveBeenCalledTimes(2);
    });
});
