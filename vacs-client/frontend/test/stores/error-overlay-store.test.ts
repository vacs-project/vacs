import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {Error} from "../../src/error.ts";
import {useErrorOverlayStore} from "../../src/stores/error-overlay-store.ts";

const err = (title: string, extra: Partial<Error> = {}): Error => ({
    title,
    detail: `${title} detail`,
    isNonCritical: false,
    ...extra,
});

const state = () => useErrorOverlayStore.getState();
const open = (e: Error) => state().open(e);
const queuedTitles = () => state().queuedErrors.map(e => e.title);

describe("error overlay store", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        state().close();
        useErrorOverlayStore.setState({queuedErrors: []});
        state().close();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("opening", () => {
        it("shows the first error immediately", () => {
            open(err("A", {isNonCritical: true}));

            expect(state().visible).toBe(true);
            expect(state().title).toBe("A");
            expect(state().detail).toBe("A detail");
            expect(state().isNonCritical).toBe(true);
            expect(state().queuedErrors).toEqual([]);
        });

        it("queues errors while one is visible", () => {
            open(err("A"));
            open(err("B"));
            open(err("C"));

            expect(state().title).toBe("A");
            expect(queuedTitles().sort()).toEqual(["B", "C"]);
        });

        it("is dismissable by default and when explicitly true", () => {
            open(err("A"));
            expect(state().dismissable).toBe(true);
            state().close();

            open(err("B", {dismissable: true}));
            expect(state().dismissable).toBe(true);
        });

        it("is not dismissable when dismissable is false", () => {
            open(err("A", {dismissable: false}));
            expect(state().dismissable).toBe(false);
        });
    });

    describe("closing", () => {
        it("closes and resets when the queue is empty", () => {
            open(err("A", {dismissable: false, isNonCritical: true}));
            state().close();

            expect(state().visible).toBe(false);
            expect(state().title).toBe("");
            expect(state().detail).toBe("");
            expect(state().isNonCritical).toBe(false);
            expect(state().dismissable).toBe(true);
            expect(state().timeoutId).toBeUndefined();
        });

        it("shows queued errors in FIFO order", () => {
            open(err("A"));
            open(err("B"));
            open(err("C"));
            open(err("D"));

            const seen = [state().title];
            while (queuedTitles().length > 0) {
                state().close();
                seen.push(state().title);
            }

            expect(seen).toEqual(["A", "B", "C", "D"]);
            state().close();
            expect(state().visible).toBe(false);
        });

        it("keeps the overlay visible while the queue is non-empty", () => {
            open(err("A"));
            open(err("B"));
            state().close();

            expect(state().visible).toBe(true);
            expect(state().title).toBe("B");
            expect(state().queuedErrors).toEqual([]);
        });

        it("takes the next error's flags, not the previous one's", () => {
            open(err("A", {dismissable: false, isNonCritical: true}));
            open(err("B"));
            state().close();

            expect(state().dismissable).toBe(true);
            expect(state().isNonCritical).toBe(false);
        });
    });

    describe("closeIfTitle", () => {
        it("closes when the visible title matches", () => {
            open(err("A"));
            state().closeIfTitle("A");
            expect(state().visible).toBe(false);
        });

        it("ignores a non-matching title", () => {
            open(err("A"));
            state().closeIfTitle("B");
            expect(state().title).toBe("A");
        });

        it("ignores a title that is only queued", () => {
            open(err("A"));
            open(err("B"));
            state().closeIfTitle("B");

            expect(state().title).toBe("A");
            expect(queuedTitles()).toEqual(["B"]);
        });

        it("advances to the next queued error on match", () => {
            open(err("A"));
            open(err("B"));
            state().closeIfTitle("A");
            expect(state().title).toBe("B");
        });

        it("does nothing when closed", () => {
            state().closeIfTitle("");
            expect(state().visible).toBe(false);
        });
    });

    describe("timeouts", () => {
        it("auto-closes after timeoutMs", () => {
            open(err("A", {timeoutMs: 1000}));

            vi.advanceTimersByTime(999);
            expect(state().visible).toBe(true);
            vi.advanceTimersByTime(1);
            expect(state().visible).toBe(false);
        });

        it("never auto-closes without a timeout", () => {
            open(err("A"));
            vi.advanceTimersByTime(24 * 60 * 60 * 1000);
            expect(state().visible).toBe(true);
        });

        it("advances to the next queued error on timeout", () => {
            open(err("A", {timeoutMs: 1000}));
            open(err("B"));

            vi.advanceTimersByTime(1000);
            expect(state().title).toBe("B");
            expect(state().visible).toBe(true);
        });

        it("walks through a queue of timed errors in order", () => {
            open(err("A", {timeoutMs: 1000}));
            open(err("B", {timeoutMs: 2000}));
            open(err("C", {timeoutMs: 3000}));

            vi.advanceTimersByTime(1000);
            expect(state().title).toBe("B");
            vi.advanceTimersByTime(1999);
            expect(state().title).toBe("B");
            vi.advanceTimersByTime(1);
            expect(state().title).toBe("C");
            vi.advanceTimersByTime(3000);
            expect(state().visible).toBe(false);
        });

        it("starts the timer of a queued error only when it is displayed", () => {
            open(err("A"));
            open(err("B", {timeoutMs: 1000}));

            vi.advanceTimersByTime(5000);
            expect(state().title).toBe("A");

            state().close();
            expect(state().title).toBe("B");
            vi.advanceTimersByTime(1000);
            expect(state().visible).toBe(false);
        });

        it("manual close cancels the pending timeout", () => {
            open(err("A", {timeoutMs: 1000}));
            state().close();
            open(err("B"));

            vi.advanceTimersByTime(5000);
            expect(state().title).toBe("B");
            expect(state().visible).toBe(true);
        });

        it("a stale timeout does not skip the next error after manual close", () => {
            open(err("A", {timeoutMs: 1000}));
            open(err("B"));
            open(err("C"));

            state().close();
            expect(state().title).toBe("B");
            vi.advanceTimersByTime(1000);
            expect(state().title).toBe("B");
            expect(queuedTitles()).toEqual(["C"]);
        });

        it("a timed error replacing a timed error uses only its own timer", () => {
            open(err("A", {timeoutMs: 1000}));
            open(err("B", {timeoutMs: 5000}));

            vi.advanceTimersByTime(1000);
            expect(state().title).toBe("B");
            vi.advanceTimersByTime(4999);
            expect(state().visible).toBe(true);
            vi.advanceTimersByTime(1);
            expect(state().visible).toBe(false);
        });

        it("clears the timer id when closing", () => {
            open(err("A", {timeoutMs: 1000}));
            expect(state().timeoutId).toBeDefined();
            state().close();
            expect(state().timeoutId).toBeUndefined();
        });
    });

    describe("non-dismissable errors", () => {
        it("stays visible without a timeout until closed by the app", () => {
            open(err("A", {dismissable: false}));
            vi.advanceTimersByTime(60_000);

            expect(state().visible).toBe(true);
            expect(state().dismissable).toBe(false);
        });

        it("still honors its timeout", () => {
            open(err("A", {dismissable: false, timeoutMs: 1000}));
            vi.advanceTimersByTime(1000);
            expect(state().visible).toBe(false);
        });

        it("can be closed programmatically via closeIfTitle", () => {
            open(err("A", {dismissable: false}));
            state().closeIfTitle("A");
            expect(state().visible).toBe(false);
        });

        it("holds back queued errors until it goes away", () => {
            open(err("A", {dismissable: false}));
            open(err("B"));

            vi.advanceTimersByTime(60_000);
            expect(state().title).toBe("A");
            state().closeIfTitle("A");
            expect(state().title).toBe("B");
            expect(state().dismissable).toBe(true);
        });

        it("a dismissable error following a non-dismissable one is dismissable", () => {
            open(err("A", {dismissable: false}));
            open(err("B", {dismissable: true}));
            state().close();
            expect(state().dismissable).toBe(true);
        });
    });
});
