import { useCallback, useContext } from "react";
import { UNSAFE_DataRouterContext, useSearchParams, type SetURLSearchParams } from "react-router";

/** Compose URL edits even before React has rendered the preceding navigation. */
export function useLatestSearchParams(): ReturnType<typeof useSearchParams> {
  const context = useContext(UNSAFE_DataRouterContext);
  const [params, setParams] = useSearchParams();
  if (!context) throw new Error("URL filters require a data router");
  const { router } = context;
  const setLatestParams = useCallback<SetURLSearchParams>((next, options) => {
    // A loader may still be resolving the preceding edit. Both pending and
    // committed locations are newer than a closure's rendered search params.
    const location = router.state.navigation.location ?? router.state.location;
    setParams(typeof next === "function" ? next(new URLSearchParams(location.search)) : next, options);
  }, [router, setParams]);
  return [params, setLatestParams];
}
