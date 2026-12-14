import {TargetedMouseEvent} from "preact";
import {useMiniModeStore} from "../../stores/mini-mode-store";
import {isTauri} from "../../transport";
import ConnectionStatusIndicator from "../ui/ConnectionStatusIndicator";
import {invokeSafe} from "../../error";
import MiniModeQueueButton from "./MiniModeQueueButton";
import {useWindowDrag} from "../../hooks/window-drag-hook";
import {useSettingsStore} from "../../stores/settings-store";
import clsx from "clsx";

async function exitMiniMode() {
    if (!isTauri) return;

    await invokeSafe("app_set_mini_mode_enabled", {enabled: false});
    document.body.style.backgroundColor = "";
    document.getElementById("root")!.style.borderRadius = "";
    useMiniModeStore.getState().setEnabled(enabled => !enabled);
}

function MiniMode() {
    const {dragHandlers, isClick} = useWindowDrag();
    const layout = useSettingsStore(state => state.miniModeConfig.layout);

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
