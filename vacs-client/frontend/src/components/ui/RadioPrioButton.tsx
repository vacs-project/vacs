import Button from "./Button.tsx";
import {useCallStore} from "../../stores/call-store.ts";
import {useAsyncDebounce} from "../../hooks/debounce-hook.ts";
import {invokeSafe} from "../../error.ts";
import {useEffect} from "preact/hooks";
import {useRadioStore} from "../../stores/radio-store.ts";
import {clsx} from "clsx";
import {useProfileType} from "../../stores/profile-store.ts";

function RadioPrioButton() {
    const prio = useRadioStore(state => state.prio);
    const implicitRadioPrio = useRadioStore(state => state.implicitPrio);
    const setPrio = useRadioStore(state => state.setPrio);
    const callDisplayType = useCallStore(state => state.callDisplay?.type);

    const collapsed = useProfileType() === "tabbed";

    const handleOnClick = useAsyncDebounce(async () => {
        if (implicitRadioPrio) return;
        void invokeSafe("audio_set_radio_prio", {prio: !prio});
        setPrio(!prio);
    });

    useEffect(() => {
        if (callDisplayType !== "accepted") {
            setPrio(false);
        }
    }, [callDisplayType, setPrio]);

    return (
        <Button
            color={implicitRadioPrio || prio ? "blue" : "cyan"}
            className={clsx("text-lg transition-[width]", collapsed ? "w-36" : "w-46")}
            disabled={callDisplayType !== "accepted"}
            onClick={handleOnClick}
        >
            <p>
                RADIO
                <br />
                PRIO
            </p>
        </Button>
    );
}

export default RadioPrioButton;
