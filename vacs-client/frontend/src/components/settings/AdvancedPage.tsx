import {ComponentChildren} from "preact";
import {clsx} from "clsx";
import RemoteControlSettings from "./RemoteControlSettings.tsx";
import PlaybackSettings from "./PlaybackSettings.tsx";
import SettingsSubPage from "./SettingsSubPage.tsx";
import AudioHostSelector from "./AudioHostSelector.tsx";
import CplModeSettings from "./CplModeSettings.tsx";
import ScrollCueSettings from "./ScrollCueSettings.tsx";
import MiniModeSettings from "./MiniModeSettings.tsx";

function AdvancedPage() {
    return (
        <SettingsSubPage
            title="Advanced"
            width="w-[69%]"
            className="grid grid-cols-2 content-start"
        >
            <div className="flex flex-col">
                <Section title="Audio & Radio">
                    {/* Shared label column, so the dropdowns line up. */}
                    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 items-center">
                        <label htmlFor="audio-host">Audio backend</label>
                        <AudioHostSelector />
                        <CplModeSettings />
                    </div>
                    <PlaybackSettings />
                </Section>
            </div>
            <div className="flex flex-col divide-y-2 divide-zinc-200 border-l-2 border-zinc-200">
                <Section title="Mini Mode">
                    <MiniModeSettings />
                </Section>
                <Section title="Interface">
                    <ScrollCueSettings />
                </Section>
            </div>
            <div className="col-span-2 border-t-2 border-zinc-200">
                {/* Split like the columns above, so its controls line up with theirs. */}
                <Section title="Remote Control" className="grid grid-cols-2 gap-x-8">
                    <RemoteControlSettings />
                </Section>
            </div>
        </SettingsSubPage>
    );
}

type SectionProps = {
    title: string;
    className?: string;
    children: ComponentChildren;
};

function Section({title, className, children}: SectionProps) {
    return (
        <div>
            <p className="w-full text-center uppercase pt-1 font-semibold">{title}</p>
            <div className={clsx("w-full py-3 px-4 gap-3", className ?? "flex flex-col")}>
                {children}
            </div>
        </div>
    );
}

export default AdvancedPage;
