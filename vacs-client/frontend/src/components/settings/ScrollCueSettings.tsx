import {TargetedEvent} from "preact";
import {invokeStrict} from "../../error.ts";
import {useAsyncDebounce} from "../../hooks/debounce-hook.ts";
import {useSettingsStore} from "../../stores/settings-store.ts";
import Checkbox from "../ui/Checkbox.tsx";

function ScrollCueSettings() {
    const enabled = useSettingsStore(state => state.scrollCueArrowsEnabled);
    const setEnabled = useSettingsStore(state => state.setScrollCueArrowsEnabled);

    const handleToggle = useAsyncDebounce(async (e: TargetedEvent<HTMLInputElement>) => {
        const next = e.currentTarget.checked;
        setEnabled(next);
        try {
            await invokeStrict("app_set_scroll_cue_arrows_enabled", {enabled: next});
        } catch {
            setEnabled(!next);
        }
    });

    return (
        <div className="w-full flex justify-between items-center">
            <label htmlFor="scroll-cue-arrows-enabled">Show scroll cue arrows</label>
            <Checkbox name="scroll-cue-arrows-enabled" checked={enabled} onChange={handleToggle} />
        </div>
    );
}

export default ScrollCueSettings;
