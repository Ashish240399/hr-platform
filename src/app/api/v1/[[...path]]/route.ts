import { ApiApplication } from "@/server/api-application";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = (req: Request) => ApiApplication.shared().handle(req);

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
