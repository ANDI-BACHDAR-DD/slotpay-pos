import { getSlots } from "@/lib/booking/public";
import { route } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export const GET = route("public.slots", async (request, { params }: RouteContext<"/api/public/[orgSlug]/slots">) => {
  await rateLimit("slots", clientIp(request.headers), 240, 600);
  const { orgSlug } = await params;
  return getSlots(orgSlug, Object.fromEntries(new URL(request.url).searchParams));
});
