/* @pcd/pod's dependencies reach for a global `Buffer`, which browsers do
   not have. esbuild's --inject rewrites those free references to this
   export, so the polyfill is bundled once rather than assumed to exist. */
import { Buffer as NodeBuffer } from 'buffer';
export { NodeBuffer as Buffer };
