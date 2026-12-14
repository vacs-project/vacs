import {useRef} from "preact/hooks";
import {useMinimodeStore} from "../../stores/minimode-store";
import {isTauri} from "../../transport";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator";
import {invokeSafe} from "../../error";
import {getCurrentWindow} from "@tauri-apps/api/window";

function MiniMode() {
    const draggingRef = useRef(false);
    const mouseDownPositionRef = useRef<[number, number] | undefined>(undefined);

    return (
        <div
            className="w-full h-full bg-[#c3c8ce] flex justify-center items-center"
            style={{borderRadius: "inherit"}}
            onMouseDown={e => {
                if (e.button !== 0) return;

                mouseDownPositionRef.current = [e.screenX, e.screenY];
            }}
            onMouseMove={e => {
                if (
                    mouseDownPositionRef.current !== undefined &&
                    (mouseDownPositionRef.current[0] === e.screenX ||
                        mouseDownPositionRef.current[1] === e.screenY) &&
                    !draggingRef.current
                ) {
                    draggingRef.current = true;
                    getCurrentWindow().startDragging();
                }
            }}
            onMouseUp={e => {
                if (e.button !== 0) return;
                mouseDownPositionRef.current = undefined;
                draggingRef.current = false;
            }}
        >
            <ConnectionStatusIndicator
                className="scale-[160%] cursor-pointer"
                onMouseUp={async e => {
                    if (e.button != 0) return;
                    e.stopPropagation();

                    if (
                        mouseDownPositionRef.current !== undefined &&
                        (mouseDownPositionRef.current[0] !== e.screenX ||
                            mouseDownPositionRef.current[1] !== e.screenY)
                    ) {
                        return;
                    }

                    mouseDownPositionRef.current = undefined;

                    if (isTauri) {
                        await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
                        document.body.style.backgroundColor = "";
                        document.getElementById("root")!.style.borderRadius = "";
                        useMinimodeStore.getState().setEnabled(enabled => !enabled);
                    }
                }}
            />
        </div>
    );
}

export default MiniMode;
