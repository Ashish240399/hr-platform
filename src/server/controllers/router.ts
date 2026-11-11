import { API_CONTRACT, type ResourceName } from "@/api/contract";
import { HttpError } from "../http/http-error";
import type { Action, Controller } from "./controller";
import { ServiceController } from "./service-controller";

export type HttpMethod = "GET" | "POST";

/** Registry of controllers; resolves `{resource}/{action}` + method to an action. */
export class ApiRouter {
  private readonly controllers = new Map<string, Controller>();

  register(controller: Controller): this {
    this.controllers.set(controller.resource, controller);
    return this;
  }

  /** Registers one ServiceController per resource in the API contract. */
  registerServices(): this {
    for (const resource of Object.keys(API_CONTRACT) as ResourceName[]) this.register(new ServiceController(resource));
    return this;
  }

  resolve(resource: string, actionName: string, method: HttpMethod): Action {
    const action = this.controllers.get(resource)?.action(actionName);
    if (!action) throw new HttpError(404, "NOT_FOUND", `No API endpoint ${resource}/${actionName}`);
    const expected: HttpMethod = action.kind === "query" ? "GET" : "POST";
    if (method !== expected) throw new HttpError(405, "METHOD_NOT_ALLOWED", `Use ${expected} for ${resource}/${actionName}`);
    return action;
  }

  /** Every endpoint with its method and path, for GET /api/v1. */
  describe() {
    return [...this.controllers.values()].flatMap((c) =>
      c.endpoints().map((e) => ({
        method: e.kind === "query" ? "GET" : "POST",
        path: e.name === "index" ? `/api/v1/${c.resource}` : `/api/v1/${c.resource}/${e.name}`,
      })),
    );
  }
}
