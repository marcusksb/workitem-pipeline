import { jsx as _jsx } from "react/jsx-runtime";
/** Markdown links to other sites open in a new tab; in-page anchors stay in this one. */
export const markdownLinks = {
    a: ({ node, ...props }) => /^https?:\/\//i.test(props.href ?? "") ? _jsx("a", { ...props, target: "_blank", rel: "noreferrer" }) : _jsx("a", { ...props }),
};
