import {toggleSayAgain, usePlaybackStore} from "../stores/playback-store.ts";
import {isTauri, listen, UnlistenFn} from "../transport";

export function setupPlaybackListener() {
    const unlistenFns: Promise<UnlistenFn>[] = [];

    if (isTauri) {
        unlistenFns.push(listen<null>("playback:say-again", () => void toggleSayAgain()));
        // An open playback page owns the progress stream and clears the status itself.
        // Without one, the desktop instance does it here and syncs the result to remotes.
        unlistenFns.push(
            listen<number>("playback:progress", event => {
                if (event.payload < 1) return;
                const {status, openInstanceIds, actions} = usePlaybackStore.getState();
                if (status?.sayAgain !== true || openInstanceIds.length > 0) return;
                actions.setStatus(undefined);
            }),
        );
    }

    return () => {
        unlistenFns.forEach(fn => fn.then(f => f()));
    };
}
