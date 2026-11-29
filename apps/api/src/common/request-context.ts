import { AsyncLocalStorage } from "node:async_hooks";
import type { Principal } from "../authz/principal.js";

export interface RequestContext {
  correlationId: string;
  ip: string | null;
  userAgent: string | null;
  principal?: Principal;
}

const als = new AsyncLocalStorage<RequestContext>();

export const requestContext = {
  run<T>(ctx: RequestContext, fn: () => T): T {
    return als.run(ctx, fn);
  },
  get(): RequestContext | undefined {
    return als.getStore();
  },
};
