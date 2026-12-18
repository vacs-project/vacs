import {clsx} from "clsx";
import Button from "../ui/Button.tsx";
import MarqueeText from "../ui/MarqueeText.tsx";
import {useAnswerKeyButtons, useCallDisplayButton} from "../../hooks/call-queue-hook.ts";
import {useSettingsStore} from "../../stores/settings-store.ts";

function MiniModeQueueButton({index}: {index: number}) {
    const callDisplayButton = useCallDisplayButton();
    const answerKeyButtons = useAnswerKeyButtons();
    const marqueeEnabled = useSettingsStore(state => state.miniModeConfig.marqueeEnabled);

    const isCallDisplay = index === 0 && callDisplayButton !== undefined;
    const button = isCallDisplay
        ? callDisplayButton
        : answerKeyButtons[callDisplayButton !== undefined ? index - 1 : index];

    if (button === undefined) {
        return <div className="w-32 h-9 border rounded-md"></div>;
    }

    return (
        <Button
            color={button.color}
            highlight={button.highlight}
            softDisabled={isCallDisplay}
            onClick={button.onClick}
            className={clsx(
                "w-32 h-9 [&_p]:leading-3.5",
                button.color === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
            )}
        >
            <p className="w-full">
                <MarqueeText enabled={marqueeEnabled}>{button.label.lines.join(" ")}</MarqueeText>
            </p>
        </Button>
    );
}

export default MiniModeQueueButton;
