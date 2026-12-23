import { type ComponentPropsWithRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
/** Shared presentation only. Feature owners retain data, capability and action policy. */
export declare function Panel({ title, description, actions, children, className, ...props }: Omit<ComponentPropsWithoutRef<"section">, "title"> & {
    title: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
}): import("react").JSX.Element;
export declare function Toolbar({ className, ...props }: ComponentPropsWithoutRef<"div">): import("react").JSX.Element;
export declare function ActionButton({ className, type, ...props }: ComponentPropsWithRef<"button">): import("react").JSX.Element;
export declare function DetailList({ className, ...props }: ComponentPropsWithoutRef<"dl">): import("react").JSX.Element;
