import type { ReactNode } from "react";
import type { ActionButton, Panel, Toolbar, DetailList } from "../components/layout/Workspace";
import type { PageHeader } from "../components/layout/PageHeader";
import type { QueryStatus } from "../components/QueryStatus/QueryStatus";
import type { Icon } from "../components/icons";
import type { CountLabel } from "../components/QueryStatus/CountLabel";
export interface HouseComponentsV1 {
    ActionButton: typeof ActionButton;
    Panel: typeof Panel;
    PageHeader: typeof PageHeader;
    Toolbar: typeof Toolbar;
    DetailList: typeof DetailList;
    QueryStatus: typeof QueryStatus;
    Icon: typeof Icon;
    CountLabel: typeof CountLabel;
}
export interface WorkActionContext {
    project: {
        id: string;
        name: string;
    } | null;
    close(): void;
}
export interface PageContext {
    project: {
        id: string;
        name: string;
    } | null;
    subpath: string;
}
export type CommandResult<T> = {
    kind: "outcome";
    outcome: string;
    output: T;
} | {
    kind: "unknown";
} | {
    kind: "error";
    status: number;
    message: string;
};
export type RequestResult<T> = {
    ok: true;
    status: number;
    body: T;
} | {
    ok: false;
    status: number;
    body: unknown;
};
export type HostRoute = {
    to: "work";
    projectId?: string;
    label?: string;
    q?: string;
} | {
    to: "task";
    projectId: string;
    taskId: string;
} | {
    to: "knowledge";
    projectId: string;
    nodeId: string;
} | {
    to: "plugin";
    path: string;
};
export interface HostV1 {
    apiVersion: 1;
    plugin: {
        name: string;
        version: string;
    };
    react: typeof import("react");
    ui: HouseComponentsV1;
    slots: {
        workAction(spec: {
            id: string;
            label: string;
            render: (ctx: WorkActionContext) => ReactNode;
        }): void;
        page(spec: {
            path: string;
            title: string;
            nav?: boolean;
            render: (ctx: PageContext) => ReactNode;
        }): void;
    };
    commands: {
        call<T = unknown>(command: string, input: unknown, opts?: {
            projectId?: string;
            idempotencyKey?: string;
        }): Promise<CommandResult<T>>;
    };
    request<T = unknown>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<RequestResult<T>>;
    navigate(to: HostRoute): void;
}
