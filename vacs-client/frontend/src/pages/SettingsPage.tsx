import {clsx} from "clsx";
import {useEffect, useState} from "preact/hooks";
import AdvancedPage from "../components/settings/AdvancedPage.tsx";
import CallConfigPage from "../components/settings/CallConfigPage.tsx";
import DeviceSelector from "../components/settings/DeviceSelector.tsx";
import HotkeysConfigPage from "../components/settings/HotkeysConfigPage.tsx";
import TransmitModePage from "../components/settings/TransmitModePage.tsx";
import VolumeSettings from "../components/settings/VolumeSettings.tsx";
import Button from "../components/ui/Button.tsx";
import HelpIcon from "../components/ui/HelpIcon.tsx";
import {invokeSafe, invokeStrict} from "../error.ts";
import {useAsyncDebounce} from "../hooks/debounce-hook.ts";
import {useAuthStore} from "../stores/auth-store.ts";
import {useCapabilitiesStore} from "../stores/capabilities-store.ts";
import {useConnectionStore} from "../stores/connection-store.ts";
import {
    closeMenu,
    goToPage,
    Menu,
    openMenu,
    openSettingsSubmenu,
    Submenu,
    useNavigationStore,
} from "../stores/navigation-store.ts";
import {useUpdateStore} from "../stores/update-store.ts";
import {isTauri} from "../transport";
import JoystickDevicesConfigPage from "../components/settings/JoystickDevicesConfigPage.tsx";

function SettingsPage() {
    const submenu = useNavigationStore(state => state.submenu);

    return (
        <>
            <div className="h-full w-full bg-blue-700 border-t-0 px-2 pb-2 flex flex-col rounded-sm">
                <p className="w-full text-white bg-blue-700 font-semibold text-center">Settings</p>
                <div className="w-full grow rounded-b-sm bg-[#B5BBC6] flex flex-col overflow-auto">
                    <div className="w-full grow border-b-2 border-zinc-200 flex flex-row">
                        <VolumeSettings />
                        <div className="h-full grow flex flex-col">
                            <p className="w-full text-center border-b-2 border-zinc-200 uppercase font-semibold">
                                Devices
                            </p>
                            <div className="w-full px-3 py-1.5 flex flex-col">
                                <DeviceSelector deviceType="Output" />
                                <DeviceSelector deviceType="Input" />
                                <DeviceSelector deviceType="Speaker" />
                            </div>
                            <div className="py-0.5 flex flex-col gap-2">
                                <p className="pt-1 text-center font-semibold uppercase border-t-2 border-zinc-200">
                                    Miscellaneous
                                </p>
                                <div className="px-3 pb-2 grid grid-cols-[repeat(3,auto)] justify-center grid-rows-2 gap-4 [&>button]:h-16">
                                    <UpdateButton />
                                    <Button
                                        color="gray"
                                        className="h-full text-sm"
                                        onClick={() =>
                                            invokeSafe("app_open_folder", {folder: "Config"})
                                        }
                                    >
                                        Open
                                        <br />
                                        Config
                                    </Button>
                                    <Button
                                        color="gray"
                                        className="h-full text-sm"
                                        onClick={() =>
                                            invokeSafe("app_open_folder", {folder: "Logs"})
                                        }
                                    >
                                        Open
                                        <br />
                                        Logs
                                    </Button>

                                    <WindowStateButtons />
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="h-20 w-full flex flex-row gap-2 justify-between p-2 [&>button]:px-1 [&>button]:shrink-0">
                        <div className="h-full flex flex-row gap-2 items-center">
                            <Button
                                color="gray"
                                className="w-22 h-full text-sm"
                                onClick={() => openSettingsSubmenu("settings-transmit")}
                            >
                                Transmit
                            </Button>
                            <Button
                                color="gray"
                                className="w-20 h-full text-sm"
                                onClick={() => openSettingsSubmenu("settings-hotkeys")}
                            >
                                Hotkeys
                            </Button>
                            <Button
                                color="gray"
                                className="w-20 h-full text-sm"
                                onClick={() => openSettingsSubmenu("settings-call")}
                            >
                                Call
                            </Button>
                            <Button
                                color="gray"
                                className="w-22 h-full text-sm"
                                onClick={() => openSettingsSubmenu("settings-advanced")}
                            >
                                Advanced
                            </Button>
                        </div>
                        <AppControlButtons />
                    </div>
                </div>
            </div>
            {submenu === "settings-transmit" ? (
                <TransmitModePage />
            ) : submenu === "settings-hotkeys" ? (
                <HotkeysConfigPage />
            ) : submenu === "settings-call" ? (
                <CallConfigPage />
            ) : submenu === "settings-advanced" ? (
                <AdvancedPage />
            ) : submenu === "settings-joystick-devices" ? (
                <JoystickDevicesConfigPage />
            ) : (
                <></>
            )}
        </>
    );
}

function AppControlButtons() {
    const connected = useConnectionStore(state => state.connectionState === "connected");
    const isAuthenticated = useAuthStore(state => state.status === "authenticated");

    const handleLogoutClick = useAsyncDebounce(async () => {
        try {
            await invokeStrict("auth_logout");
            goToPage("phone");
        } catch {}
    });

    const handleDisconnectClick = useAsyncDebounce(async () => {
        try {
            await invokeStrict("signaling_disconnect");
            goToPage("phone");
        } catch {}
    });

    const handleQuitClick = useAsyncDebounce(async () => {
        await invokeSafe("app_quit");
    });

    return (
        <div className="h-full flex flex-row gap-2">
            <Button
                color="salmon"
                className="w-auto px-3 text-sm"
                disabled={!connected}
                onClick={handleDisconnectClick}
            >
                Disconnect
            </Button>
            <Button
                color="salmon"
                className="text-sm"
                disabled={!isAuthenticated}
                onClick={handleLogoutClick}
            >
                Logout
            </Button>
            <Button color="salmon" muted={true} className="text-sm mr-3" onClick={handleQuitClick}>
                Quit
            </Button>
            <CloseButton />
        </div>
    );
}

function UpdateButton() {
    const [noNewVersion, setNoNewVersion] = useState<boolean>(false);
    const newVersion = useUpdateStore(state => state.newVersion);
    const {
        setVersions: setUpdateVersions,
        openMandatoryDialog,
        openDownloadDialog,
        closeOverlay,
    } = useUpdateStore(state => state.actions);

    const handleOnClick = useAsyncDebounce(async () => {
        if (newVersion !== undefined) {
            try {
                openDownloadDialog();
                await invokeStrict("app_update");
            } catch {
                closeOverlay();
            }
        } else {
            const checkUpdateResult = await invokeSafe<{
                currentVersion: string;
                newVersion?: string;
                required: boolean;
            }>("app_check_for_update");
            if (checkUpdateResult === undefined) return;

            setUpdateVersions(checkUpdateResult.currentVersion, checkUpdateResult.newVersion);

            if (checkUpdateResult.required) {
                openMandatoryDialog();
            } else {
                if (checkUpdateResult.newVersion === undefined) {
                    setNoNewVersion(true);
                }
                closeOverlay();
            }
        }
    });

    return (
        <Button
            color={newVersion === undefined ? "gray" : "green"}
            className="w-24 h-full rounded text-sm"
            onClick={handleOnClick}
            disabled={noNewVersion}
        >
            {newVersion === undefined ? (
                noNewVersion ? (
                    <p>
                        No Update
                        <br />
                        available
                    </p>
                ) : (
                    <p>
                        Check for
                        <br />
                        Updates
                    </p>
                )
            ) : (
                <p>
                    Update &<br />
                    Restart
                </p>
            )}
        </Button>
    );
}

export function WindowStateButtons() {
    const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(false);
    const [fullscreen, setFullscreen] = useState<boolean>(false);

    const capAlwaysOnTop = useCapabilitiesStore(state => state.alwaysOnTop);
    const capPlatform = useCapabilitiesStore(state => state.platform);

    const toggleAlwaysOnTop = useAsyncDebounce(async () => {
        const isAlwaysOnTop = await invokeSafe<boolean>("app_set_always_on_top", {
            alwaysOnTop: !alwaysOnTop,
        });
        setAlwaysOnTop(alwaysOnTop => isAlwaysOnTop ?? alwaysOnTop);
    });

    const toggleFullscreen = useAsyncDebounce(async () => {
        const isFullscreen = await invokeSafe<boolean>("app_set_fullscreen", {
            fullscreen: !fullscreen,
        });
        setFullscreen(isFullscreen ?? false);
    });

    const handleResetWindowSizeClick = useAsyncDebounce(async () => {
        try {
            await invokeStrict("app_reset_window_size");
            setFullscreen(false);
        } catch {}
    });

    useEffect(() => {
        if (!isTauri) return;
        const fetchWindowState = async () => {
            const {getCurrentWindow} = await import("@tauri-apps/api/window");
            const isAlwaysOnTop = await invokeSafe<boolean>("app_get_always_on_top");
            setAlwaysOnTop(prev => isAlwaysOnTop ?? prev);
            const isFs = await getCurrentWindow().isFullscreen();
            setFullscreen(isFs);
        };

        void fetchWindowState();
    }, []);

    const needsKwinScript = !capAlwaysOnTop && capPlatform === "LinuxWayland";

    const alwaysOnTopButton = (
        <Button
            color={alwaysOnTop && capAlwaysOnTop ? "blue" : "cyan"}
            className="h-full w-24 rounded text-sm"
            onClick={toggleAlwaysOnTop}
            disabled={!capAlwaysOnTop}
            title={
                needsKwinScript
                    ? "On KDE Plasma, install the vacs window behavior KWin script and restart vacs. Other Wayland desktops are not supported."
                    : !capAlwaysOnTop
                      ? `Unfortunately, always-on-top is not yet supported on ${capPlatform}`
                      : undefined
            }
        >
            <p>
                Always
                <br />
                on Top
            </p>
        </Button>
    );

    return (
        <>
            {needsKwinScript ? (
                <div className="relative h-16">
                    {alwaysOnTopButton}
                    <span className="absolute top-1 right-1" title="How to keep vacs on top">
                        <HelpIcon url="https://docs.vacs.network/known-issues-limitations/wayland#kde-plasma" />
                    </span>
                </div>
            ) : (
                alwaysOnTopButton
            )}
            <Button
                color={fullscreen ? "blue" : "cyan"}
                className="h-full rounded text-sm"
                onClick={toggleFullscreen}
            >
                <p>
                    Full
                    <br />
                    Screen
                </p>
            </Button>
            <Button
                color="gray"
                className="h-full rounded text-sm"
                onClick={handleResetWindowSizeClick}
            >
                <p>Reset Size</p>
            </Button>
        </>
    );
}

export function CloseButton({
    targetMenu,
    targetSubmenu,
    className,
}: {
    targetMenu?: Menu;
    targetSubmenu?: Submenu;
    className?: string;
}) {
    const handleOnClick = () => {
        if (targetMenu === undefined && targetSubmenu === undefined) {
            closeMenu();
        } else if (targetMenu !== undefined) {
            openMenu(targetMenu);
        } else if (targetSubmenu !== undefined) {
            openSettingsSubmenu(targetSubmenu);
        }
    };

    return (
        <Button color="gray" className={clsx(className, "w-18!")} onClick={handleOnClick}>
            <svg
                width="26"
                height="26"
                viewBox="0 0 128 128"
                fill="none"
                className="w-full"
                xmlns="http://www.w3.org/2000/svg"
            >
                <rect x="4" y="4" width="120" height="120" stroke="black" strokeWidth="14" />
                <path d="M98 30L30 98" stroke="black" strokeWidth="12" />
                <path d="M30 30L98 98" stroke="black" strokeWidth="12" />
            </svg>
        </Button>
    );
}

export default SettingsPage;
