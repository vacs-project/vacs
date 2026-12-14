import {TargetedMouseEvent} from "preact";
import {useMinimodeStore} from "../../stores/minimode-store";
import {isTauri} from "../../transport";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator";
import {invokeSafe} from "../../error";
import MiniModeQueueButton from "./MiniModeQueueButton";
import {useWindowDrag} from "../../hooks/window-drag-hook";

async function exitMiniMode() {
    if (!isTauri) return;

    await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
    document.body.style.backgroundColor = "";
    document.getElementById("root")!.style.borderRadius = "";
    useMinimodeStore.getState().setEnabled(enabled => !enabled);
}

function MiniMode() {
    const {dragHandlers, isClick} = useWindowDrag();

    const handleIndicatorMouseUp = async (e: TargetedMouseEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();

        if (isClick(e)) {
            await exitMiniMode();
        }
    };

    return (
        <div
            className="w-full h-full bg-[#c3c8ce] flex px-4.5 items-center justify-between gap-4"
            style={{borderRadius: "inherit"}}
            {...dragHandlers}
        >
            <ConnectionStatusIndicator
                className="scale-[160%] cursor-pointer"
                onMouseUp={handleIndicatorMouseUp}
            />
            <div className="h-full w-full flex items-center gap-3">
                <MiniModeQueueButton index={0} />
                <MiniModeQueueButton index={1} />
            </div>
        </div>
    );
}

export default MiniMode;
