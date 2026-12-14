import {toggleSayAgain, usePlaybackStore} from "../stores/playback-store.ts";
import {useAsyncDebounce} from "./debounce-hook.ts";

export function useSayAgain() {
    const active = usePlaybackStore(state => state.status?.sayAgain === true);
    const handlePress = useAsyncDebounce(toggleSayAgain);

    return {active, handlePress};
}
