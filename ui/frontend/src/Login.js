import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { ErrorText } from "./parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function Login({ onSubmit, error }) {
    const [token, setToken] = useState("");
    const submit = (event) => {
        event.preventDefault();
        onSubmit(token.trim());
    };
    return (_jsxs("form", { className: "mx-auto my-[20vh] grid max-w-[360px] gap-3 px-4", onSubmit: submit, children: [_jsxs("h1", { className: "flex items-center gap-2 text-lg font-semibold", children: [_jsx("img", { src: "/favicon.svg", alt: "", width: 22, height: 22 }), "Workload"] }), _jsx("p", { className: "text-[15px] text-muted-foreground", children: "Paste the token printed by workload, or open the URL it printed." }), _jsx(Input, { type: "password", value: token, onChange: (e) => setToken(e.target.value), placeholder: "token", autoFocus: true }), _jsx(Button, { type: "submit", variant: "primary", children: "Sign in" }), error && _jsx(ErrorText, { children: error })] }));
}
