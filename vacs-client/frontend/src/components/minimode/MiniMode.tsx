import {useRef} from "preact/hooks";
import {useMinimodeStore} from "../../stores/minimode-store";
import {isTauri} from "../../transport";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator";
import {invokeSafe} from "../../error";

function MiniMode() {
    const mouseDownPositionRef = useRef<[number, number] | undefined>(undefined);

    return (
        <div
            className="w-full h-full bg-[#c3c8ce] flex justify-center items-center"
            style={{borderRadius: "inherit"}}
            data-tauri-drag-region
            onMouseDown={e => {
                if (e.button != 0) return;
                mouseDownPositionRef.current = [e.screenX, e.screenY];
            }}
            onMouseUp={e => {
                if (e.button != 0) return;
                mouseDownPositionRef.current = undefined;
            }}
        >
            <ConnectionStatusIndicator
                className="scale-[160%] cursor-pointer"
                tauriDragRegion={true}
                onMouseUp={async e => {
                    if (e.button != 0) return;
                    e.stopPropagation();

                    if (
                        mouseDownPositionRef.current !== undefined &&
                        mouseDownPositionRef.current[0] !== e.screenX &&
                        mouseDownPositionRef.current[1] !== e.screenY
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
