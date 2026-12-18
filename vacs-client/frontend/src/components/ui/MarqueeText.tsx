import {ComponentChildren} from "preact";
import {useLayoutEffect, useMemo, useRef, useState} from "preact/hooks";

const STEP_MS = 690;
const REST_MS = 2000;
const ELLIPSIS = "…";

type MarqueeTextProps = {
    children: ComponentChildren;
    /** When false, text that doesn't fit is cut off with an ellipsis instead of sliding. */
    enabled?: boolean;
};

/**
 * Renders its children on a single line. If they don't fit, a window as many letters wide as fit
 * into the container slides over the text one letter at a time until its end is visible, rests,
 * slides back and rests again. On each side on which the text continues, the window's outermost
 * letter is shown as an ellipsis. Hovering shows the full text as a title. Assumes a monospace
 * font.
 */
function MarqueeText({children, enabled = true}: MarqueeTextProps) {
    const text =
        typeof children === "string" || typeof children === "number" ? String(children) : undefined;

    const containerRef = useRef<HTMLSpanElement>(null);
    const letterRef = useRef<HTMLSpanElement>(null);
    const [capacity, setCapacity] = useState(Infinity);
    const [step, setStep] = useState(0);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const letter = letterRef.current;
        if (container === null || letter === null) return;

        const measure = () =>
            setCapacity(
                Math.floor(
                    container.getBoundingClientRect().width / letter.getBoundingClientRect().width,
                ),
            );
        measure();

        const observer = new ResizeObserver(measure);
        observer.observe(container);
        observer.observe(letter);
        return () => observer.disconnect();
    }, []);

    const frames = useMemo(
        () => (!enabled || text === undefined ? [] : buildFrames(text, capacity)),
        [enabled, text, capacity],
    );

    useLayoutEffect(() => {
        setStep(0);
        const lastStep = frames.length - 1;
        if (lastStep <= 0) return;

        let current = 0;
        let direction = 1;
        let timeout: ReturnType<typeof setTimeout>;

        const advance = () => {
            current += direction;
            setStep(current);

            if (current === 0 || current === lastStep) {
                direction = -direction;
                timeout = setTimeout(advance, REST_MS);
            } else {
                timeout = setTimeout(advance, STEP_MS);
            }
        };
        timeout = setTimeout(advance, REST_MS);

        return () => clearTimeout(timeout);
    }, [frames]);

    return (
        <span ref={containerRef} title={text} className="relative block truncate text-center">
            {frames.length > 0 ? frames[Math.min(step, frames.length - 1)] : children}
            <span ref={letterRef} aria-hidden="true" className="invisible absolute top-0 left-0">
                0
            </span>
        </span>
    );
}

/**
 * Returns what the label shows at each position of a window `capacity` letters wide, sliding over
 * the text one letter at a time, from its start to its end. Empty if the whole text fits.
 */
function buildFrames(text: string, capacity: number): string[] {
    if (text.length <= capacity || capacity < 3) return [];

    const frames: string[] = [];
    for (let start = 0; start <= text.length - capacity; start++) {
        const end = start + capacity;
        const head = start > 0 ? ELLIPSIS : text[start];
        const tail = end < text.length ? ELLIPSIS : text[end - 1];
        frames.push(head + text.slice(start + 1, end - 1) + tail);
    }
    return frames;
}

export default MarqueeText;
