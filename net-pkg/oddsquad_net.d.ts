/* tslint:disable */
/* eslint-disable */
/**
 * The `ReadableStreamType` enum.
 *
 * *This API requires the following crate features to be activated: `ReadableStreamType`*
 */

export type ReadableStreamType = "bytes";

export class IntoUnderlyingByteSource {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    cancel(): void;
    pull(controller: ReadableByteStreamController): Promise<any>;
    start(controller: ReadableByteStreamController): void;
    readonly autoAllocateChunkSize: number;
    readonly type: ReadableStreamType;
}

export class IntoUnderlyingSink {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    abort(reason: any): Promise<any>;
    close(): Promise<any>;
    write(chunk: any): Promise<any>;
}

export class IntoUnderlyingSource {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    cancel(): void;
    pull(controller: ReadableStreamDefaultController): Promise<any>;
}

export class SquadChannel {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * A ticket others can join with. Includes us as a bootstrap endpoint, so
     * the phone that hands out the ticket is reachable from it.
     */
    ticket(): string;
    /**
     * A `ReadableStream` of `SquadEvent` objects.
     */
    readonly receiver: ReadableStream;
    readonly sender: SquadSender;
}

/**
 * A running iroh endpoint with gossip mounted on it.
 */
export class SquadNode {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Opens a brand new squad channel. This is the host.
     */
    create(): Promise<SquadChannel>;
    endpointId(): string;
    /**
     * Joins an existing squad channel from a ticket string.
     */
    join(ticket: string): Promise<SquadChannel>;
    shutdown(): Promise<void>;
    /**
     * Binds an endpoint and spawns gossip. Relay-only in the browser.
     */
    static spawn(): Promise<SquadNode>;
}

export class SquadSender {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Broadcasts a roster blob to everyone on the topic.
     */
    broadcast(text: string): Promise<void>;
}

export function start(): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_squadchannel_free: (a: number, b: number) => void;
    readonly __wbg_squadnode_free: (a: number, b: number) => void;
    readonly __wbg_squadsender_free: (a: number, b: number) => void;
    readonly squadchannel_receiver: (a: number) => number;
    readonly squadchannel_sender: (a: number) => number;
    readonly squadchannel_ticket: (a: number, b: number) => void;
    readonly squadnode_create: (a: number) => number;
    readonly squadnode_endpointId: (a: number, b: number) => void;
    readonly squadnode_join: (a: number, b: number, c: number) => number;
    readonly squadnode_shutdown: (a: number) => number;
    readonly squadnode_spawn: () => number;
    readonly squadsender_broadcast: (a: number, b: number, c: number) => number;
    readonly start: () => void;
    readonly __wbg_intounderlyingbytesource_free: (a: number, b: number) => void;
    readonly __wbg_intounderlyingsink_free: (a: number, b: number) => void;
    readonly __wbg_intounderlyingsource_free: (a: number, b: number) => void;
    readonly intounderlyingbytesource_autoAllocateChunkSize: (a: number) => number;
    readonly intounderlyingbytesource_cancel: (a: number) => void;
    readonly intounderlyingbytesource_pull: (a: number, b: number) => number;
    readonly intounderlyingbytesource_start: (a: number, b: number) => void;
    readonly intounderlyingbytesource_type: (a: number) => number;
    readonly intounderlyingsink_abort: (a: number, b: number) => number;
    readonly intounderlyingsink_close: (a: number) => number;
    readonly intounderlyingsink_write: (a: number, b: number) => number;
    readonly intounderlyingsource_cancel: (a: number) => void;
    readonly intounderlyingsource_pull: (a: number, b: number) => number;
    readonly ring_core_0_17_14__bn_mul_mont: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly __wasm_bindgen_func_elem_16788: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_16790: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_7765: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_5207: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_9420: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_7564: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_8676: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_8714: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_16643: (a: number, b: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number) => void;
    readonly __wbindgen_export4: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export5: (a: number, b: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
