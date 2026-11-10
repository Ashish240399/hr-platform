import { createContainer } from "@/core/container";
import { DEMO_PASSWORD } from "@/core/seed/seed";

export function setup() {
  const c = createContainer("memory");
  const as = (email: string) => c.auth.login(email, DEMO_PASSWORD);
  return { c, as };
}
