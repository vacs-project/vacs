import {DirectAccessPage as DirectAccessPageModel} from "../types/profile.ts";
import {CSSProperties} from "preact";
import DirectAccessStationsKey from "./ui/DirectAccessStationsKey.tsx";
import ButtonLabel from "./ui/ButtonLabel.tsx";
import {useProfileStore} from "../stores/profile-store.ts";
import {useCallState} from "../hooks/call-state-hook.ts";
import ClientPage from "./ClientPage.tsx";
import {CustomButtonColor} from "../types/custom-button-colors.ts";
import {useSplitView} from "../hooks/page-hook.ts";
import DirectAccessKeyButton from "./ui/DirectAccessKeyButton.tsx";
import ScrollArea from "./ui/ScrollArea.tsx";
import {scrollHorizontallyOnWheel} from "../utils/wheel.ts";

type DirectAccessPageProps = {
    data: DirectAccessPageModel;
};

function DirectAccessPage({data}: DirectAccessPageProps) {
    const splitView = useSplitView();

    const style: CSSProperties = {
        gridTemplateRows: `repeat(${data.rows}, 1fr)`,
        gap: splitView ? "0.375rem" : "0.5rem",
    };

    return (
        <ScrollArea onWheel={e => scrollHorizontallyOnWheel(e.currentTarget, e)}>
            <div className="w-min min-h-full py-3 px-2 grid grid-flow-col" style={style}>
                {data.keys !== undefined ? (
                    data.keys.map((key, index) =>
                        key.page !== undefined ? (
                            <DirectAccessSubpageKey
                                key={index}
                                label={key.label}
                                page={key.page}
                                color={key.color}
                                parent={data}
                            />
                        ) : (
                            <DirectAccessStationsKey
                                key={index}
                                data={key}
                                className={
                                    data.rows !== undefined && data.rows > 6
                                        ? "leading-4!"
                                        : "leading-4.5!"
                                }
                            />
                        ),
                    )
                ) : data.clientPage !== undefined ? (
                    <ClientPage config={data.clientPage} />
                ) : (
                    <></>
                )}
            </div>
        </ScrollArea>
    );
}

type DirectAccessSubpageKeyProps = {
    label: string[];
    page: DirectAccessPageModel;
    parent: DirectAccessPageModel;
    color: CustomButtonColor | undefined;
    className?: string;
};

function DirectAccessSubpageKey(props: DirectAccessSubpageKeyProps) {
    const {beingCalled, isRejected, color} = useCallState(props.page, props.color);
    const setSubpage = useProfileStore(state => state.setSubpage);

    return (
        <DirectAccessKeyButton
            color={color}
            highlight={beingCalled || isRejected ? "green" : undefined}
            className={props.className}
            onClick={() => setSubpage(props.page, props.parent)}
        >
            <ButtonLabel label={props.label} />
        </DirectAccessKeyButton>
    );
}

export default DirectAccessPage;
