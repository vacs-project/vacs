import {TargetedMouseEvent} from "preact";
import {clsx} from "clsx";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator.tsx";
import MiniModeQueueButton from "./MiniModeQueueButton.tsx";
import {useWindowDrag} from "../../hooks/window-drag-hook.ts";
import {useSettingsStore} from "../../stores/settings-store.ts";
import {useAsyncDebounce} from "../../hooks/debounce-hook.ts";
import {leaveMiniMode} from "../../hooks/mini-mode-hook.ts";

function MiniMode() {
    const {dragHandlers, isClick} = useWindowDrag();
    const layout = useSettingsStore(state => state.miniModeConfig.layout);

    const exitMiniMode = useAsyncDebounce(leaveMiniMode);

    const handleIndicatorMouseUp = async (e: TargetedMouseEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();

        if (isClick(e)) {
            await exitMiniMode();
        }
    };

    return (
        <div
            className={clsx(
                "w-full h-full bg-[#B5BBC6] flex items-center",
                layout === "IndicatorOnly" ? "justify-center" : "px-4.5 justify-between gap-4",
                layout === "IndicatorRight" && "flex-row-reverse",
            )}
            style={{borderRadius: "inherit"}}
            {...dragHandlers}
        >
            <ConnectionStatusIndicator
                className="scale-[160%] cursor-pointer"
                onMouseUp={handleIndicatorMouseUp}
            />
            {layout !== "IndicatorOnly" && (
                <div
                    className={clsx(
                        "h-full w-full flex items-center gap-3",
                        layout === "IndicatorRight" && "flex-row-reverse",
                    )}
                >
                    <MiniModeQueueButton index={0} />
                    <MiniModeQueueButton index={1} />
                </div>
            )}
        </div>
    );
}

export default MiniMode;
