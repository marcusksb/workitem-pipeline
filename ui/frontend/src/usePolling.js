import { useEffect, useState } from "react";
import { Unauthorized } from "./api";
/** Calls `load` now and every `ms`; `key` restarts it. Unauthorized is passed to `onUnauthorized`. */
export function usePolling(load, ms, key, onUnauthorized) {
    const [data, setData] = useState();
    const [error, setError] = useState();
    useEffect(() => {
        let stopped = false;
        const tick = () => load().then((value) => {
            if (stopped)
                return;
            setData(value);
            setError(undefined);
        }, (e) => {
            if (stopped)
                return;
            if (e instanceof Unauthorized)
                onUnauthorized();
            else
                setError(e instanceof Error ? e.message : String(e));
        });
        tick();
        const timer = setInterval(tick, ms);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, ms]);
    return { data, error, reload: () => load().then(setData) };
}
