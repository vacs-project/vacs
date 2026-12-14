import {useCallback, useRef} from "preact/hooks";
import {getCurrentWindow} from "@tauri-apps/api/window";

type ScreenPosition = {x: number; y: number};

const PRIMARY_BUTTON = 0;
const PRIMARY_BUTTON_MASK = 1;
const DEAD_ZONE_PX = 3;

function screenPositionOf(e: MouseEvent): ScreenPosition {
    return {x: e.screenX, y: e.screenY};
}

function hasMovedFrom(start: ScreenPosition, e: MouseEvent): boolean {
    return (
        Math.abs(e.screenX - start.x) > DEAD_ZONE_PX || Math.abs(e.screenY - start.y) > DEAD_ZONE_PX
    );
}

/**
 * Lets the user drag the whole window by holding the primary mouse button on an element.
 *
 * The native window drag only starts once the mouse moves more than a few pixels, so a press and
 * release without that much movement still counts as a click. Use `isClick` in child mouseup
 * handlers to tell the two apart.
 */
export function useWindowDrag() {
    const pressStartRef = useRef<ScreenPosition | undefined>(undefined);
    const isDraggingRef = useRef(false);

    const onMouseDown = useCallback((e: MouseEvent) => {
        if (e.button !== PRIMARY_BUTTON) return;

        pressStartRef.current = screenPositionOf(e);
        // The native drag started by startDragging() swallows the mouseup, so reset here.
        isDraggingRef.current = false;
    }, []);

    const onMouseMove = useCallback((e: MouseEvent) => {
        const pressStart = pressStartRef.current;
        if (pressStart === undefined || isDraggingRef.current) return;

        const isPrimaryButtonHeld = (e.buttons & PRIMARY_BUTTON_MASK) !== 0;
        if (!isPrimaryButtonHeld || !hasMovedFrom(pressStart, e)) return;

        isDraggingRef.current = true;
        void getCurrentWindow().startDragging();
    }, []);

    const onMouseUp = useCallback((e: MouseEvent) => {
        if (e.button !== PRIMARY_BUTTON) return;

        pressStartRef.current = undefined;
        isDraggingRef.current = false;
    }, []);

    /** Whether the mouse was released close to where it was pressed, i.e. the user did not drag. */
    const isClick = useCallback((e: MouseEvent): boolean => {
        const pressStart = pressStartRef.current;
        return pressStart === undefined || !hasMovedFrom(pressStart, e);
    }, []);

    return {dragHandlers: {onMouseDown, onMouseMove, onMouseUp}, isClick};
}
