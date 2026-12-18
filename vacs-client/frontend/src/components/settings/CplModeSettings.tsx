import {invokeStrict} from "../../error.ts";
import {useAsyncDebounce} from "../../hooks/debounce-hook.ts";
import {useSettingsStore} from "../../stores/settings-store.ts";
import {ALL_CPL_MODES, isCplMode} from "../../types/settings.ts";
import Hint from "../Hint.tsx";
import Select from "../ui/Select.tsx";

const CPL_MODE_OPTIONS = ALL_CPL_MODES.map(mode => ({value: mode, text: mode}));

function CplModeSettings() {
    const cplMode = useSettingsStore(state => state.cplMode);
    const setCplMode = useSettingsStore(state => state.setCplMode);

    const handleOnChange = useAsyncDebounce(async (value: string) => {
        if (!isCplMode(value)) return;
        const previousMode = cplMode;

        setCplMode(value);

        try {
            await invokeStrict("app_set_cpl_mode", {cplMode: value});
        } catch {
            setCplMode(previousMode);
        }
    });

    return (
        <>
            <div className="flex flex-row gap-2 items-center">
                <label htmlFor="cpl-mode">Couple mode</label>
                <Hint>
                    <p>
                        <strong>Original:</strong> Click CPL to enter Couple Mode, click a frequency
                        to couple it, then click CPL again to exit. Double-clicking CPL while
                        outside Couple Mode couples all TX-enabled frequencies at once.
                    </p>
                    <p className="mt-1">
                        <strong>Fast:</strong> Click FAST CPL to immediately couple all TX-enabled
                        frequencies at once.
                    </p>
                </Hint>
            </div>
            <Select
                name="cpl-mode"
                options={CPL_MODE_OPTIONS}
                selected={cplMode}
                onChange={handleOnChange}
            />
        </>
    );
}

export default CplModeSettings;
