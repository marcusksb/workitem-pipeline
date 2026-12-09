import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
/** Joins class names; later Tailwind classes win over conflicting earlier ones. */
export function cn(...inputs) {
    return twMerge(clsx(inputs));
}
