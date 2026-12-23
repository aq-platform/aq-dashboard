import { type ReactNode } from "react";
/** The shell supplies its supervisor launcher to the page's existing action row. */
export declare const PageHeaderActionContext: import("react").Context<ReactNode>;
export declare function PageHeader({ title, children, actions }: {
    title: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
}): import("react").JSX.Element;
