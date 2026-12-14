import {TargetedEvent} from "preact";
import {invokeStrict} from "../../error.ts";
import {useAsyncDebounce} from "../../hooks/debounce-hook.ts";
import {useSettingsStore} from "../../stores/settings-store.ts";
import {isMiniModeLayout, MiniModeConfig, MiniModeLayout} from "../../types/settings.ts";
import Checkbox from "../ui/Checkbox.tsx";
import Select from "../ui/Select.tsx";

const LAYOUT_OPTIONS: {value: MiniModeLayout; text: string}[] = [
    {value: "IndicatorLeft", text: "Indicator left"},
    {value: "IndicatorRight", text: "Indicator right"},
    {value: "IndicatorOnly", text: "Indicator only"},
];

function MiniModeSettings() {
    const config = useSettingsStore(state => state.miniModeConfig);
    const setConfig = useSettingsStore(state => state.setMiniModeConfig);

    const apply = async (next: MiniModeConfig) => {
        const previous = config;
        setConfig(next);
        try {
            await invokeStrict("app_set_mini_mode_config", {miniModeConfig: next});
        } catch {
            setConfig(previous);
        }
    };

    const handleLayoutChange = useAsyncDebounce(async (value: string) => {
        if (!isMiniModeLayout(value)) return;
        await apply({...config, layout: value});
    });

    const handleMarqueeToggle = useAsyncDebounce(async (e: TargetedEvent<HTMLInputElement>) => {
        await apply({...config, marqueeEnabled: e.currentTarget.checked});
    });

    return (
        <>
            <div className="w-full flex items-center gap-4">
                <label htmlFor="mini-mode-layout" className="shrink-0">
                    Layout
                </label>
                <div className="grow min-w-0">
                    <Select
                        name="mini-mode-layout"
                        options={LAYOUT_OPTIONS}
                        selected={config.layout}
                        onChange={handleLayoutChange}
                    />
                </div>
            </div>
            <div className="w-full flex justify-between items-center">
                <label htmlFor="mini-mode-marquee-enabled">Scroll long labels</label>
                <Checkbox
                    name="mini-mode-marquee-enabled"
                    checked={config.marqueeEnabled}
                    onChange={handleMarqueeToggle}
                    // Without the call queue, there are no labels to scroll.
                    disabled={config.layout === "IndicatorOnly"}
                />
            </div>
        </>
    );
}

export default MiniModeSettings;
