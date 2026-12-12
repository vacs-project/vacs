import {afterEach, describe, expect, it, vi} from "vitest";

const {invoke, listen} = vi.hoisted(() => ({
    invoke: vi.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(() =>
        Promise.resolve(undefined),
    ),
    listen: vi.fn<
        (event: string, callback: (event: {payload: unknown}) => void) => Promise<() => void>
    >(() => Promise.resolve(() => {})),
}));

vi.mock("../../src/transport", () => ({invoke, listen, isTauri: true, isRemote: () => false}));

import {checkSession} from "../../src/listeners/auth-listener.ts";
import {useAuthStore} from "../../src/stores/auth-store.ts";
import {useErrorOverlayStore} from "../../src/stores/error-overlay-store.ts";

afterEach(() => {
    useAuthStore.setState({cid: undefined, status: "loading"});
    useErrorOverlayStore.getState().close();
    vi.clearAllMocks();
});

describe("checkSession", () => {
    it("shows the session view when the backend reports a session", async () => {
        invoke.mockResolvedValueOnce("10000001");

        await checkSession();

        expect(invoke).toHaveBeenCalledWith("auth_check_session", undefined);
        expect(useAuthStore.getState()).toMatchObject({cid: "10000001", status: "authenticated"});
    });

    it("shows the login page when the backend reports no session", async () => {
        invoke.mockResolvedValueOnce(null);

        await checkSession();

        expect(useAuthStore.getState()).toMatchObject({cid: undefined, status: "unauthenticated"});
    });

    it("shows the login page when the session check fails", async () => {
        invoke.mockRejectedValueOnce({title: "Network error", detail: "unreachable"});

        await checkSession();

        expect(useAuthStore.getState()).toMatchObject({cid: undefined, status: "unauthenticated"});
        expect(useErrorOverlayStore.getState()).toMatchObject({
            visible: true,
            title: "Network error",
        });
    });
});
