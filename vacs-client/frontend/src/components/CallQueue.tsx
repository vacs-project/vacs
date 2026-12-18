import Button from "./ui/Button.tsx";
import {someConnectionState, useCallStore} from "../stores/call-store.ts";
import unplug from "../assets/unplug.svg";
import volumeMute from "../assets/volume-mute.svg";
import {clsx} from "clsx";
import ButtonLabel from "./ui/ButtonLabel.tsx";
import {useAnswerKeyButtons, useCallDisplayButton} from "../hooks/call-queue-hook.ts";
import {CallLabel} from "../utils/call-label.ts";

function CallQueue() {
    const callDisplay = useCallStore(state => state.callDisplay);
    const callDisplayButton = useCallDisplayButton();
    const answerKeyButtons = useAnswerKeyButtons();

    return (
        <div className="flex flex-col-reverse gap-2.5 pt-3 pr-px overflow-y-auto [&>button]:shrink-0 scrollbar-none">
            {/*Call Display*/}
            {callDisplayButton !== undefined ? (
                <div className="relative">
                    {someConnectionState(callDisplay, "disconnected") && (
                        <img
                            className="absolute top-1 left-1 h-5 w-5"
                            src={unplug}
                            alt="Disconnected"
                        />
                    )}
                    {!someConnectionState(callDisplay, "disconnected") &&
                        someConnectionState(callDisplay, "degraded") && (
                            <img
                                className="absolute top-1 left-1 h-5 w-5"
                                src={volumeMute}
                                alt="No incoming audio"
                            />
                        )}
                    <Button
                        color={callDisplayButton.color}
                        highlight={callDisplayButton.highlight}
                        softDisabled={true}
                        onClick={callDisplayButton.onClick}
                        className={clsx(
                            "h-16 text-sm [&_p]:leading-3.5",
                            callDisplayButton.color === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                        )}
                    >
                        <CallQueueLabel label={callDisplayButton.label} />
                    </Button>
                </div>
            ) : (
                <div className="w-full h-16 shrink-0 border rounded-md"></div>
            )}

            {/*Answer Keys*/}
            {answerKeyButtons.map((button, idx) => (
                <Button
                    key={idx}
                    color={button.color}
                    highlight={button.highlight}
                    className={clsx(
                        "h-16 text-sm [&_p]:leading-3.5",
                        button.color === "gray" ? "p-1.5" : "p-[calc(0.375rem+1px)]",
                    )}
                    onClick={button.onClick}
                >
                    <CallQueueLabel label={button.label} />
                </Button>
            ))}
            {Array.from(Array(Math.max(5 - answerKeyButtons.length, 0)).keys()).map(idx => (
                <div key={idx} className="w-full h-16 shrink-0 border rounded-md"></div>
            ))}
        </div>
    );
}

function CallQueueLabel({label}: {label: CallLabel}) {
    switch (label.kind) {
        case "conference":
            return <>{label.lines.join(" ")}</>;
        case "station":
            return <ButtonLabel label={label.lines} />;
        case "callsign":
            return (
                <>
                    <p className="max-w-full truncate" title={label.callsign}>
                        {label.lines[0]}
                    </p>
                    {label.lines.length > 1 && <p>{label.lines[1]}</p>}
                </>
            );
    }
}

export default CallQueue;
