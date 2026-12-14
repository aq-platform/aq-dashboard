// Compile-time opt-in; unset builds retain the legacy graph and inspector.
export const scopedPlaybooks = import.meta.env.VITE_SCOPED_PLAYBOOKS === "true";
