import { clerkMiddleware } from "@clerk/nextjs/server";

// proxy.ts is the Next 16 name for middleware. It only attaches the Clerk
// session to the request. It does not decide who may see what: every
// dashboard page calls auth.protect() and every API route calls requireUser()
// (src/lib/api/guards.ts), so each protected resource carries its own check.
// Why not a path matcher here: Clerk deprecated createRouteMatcher because a
// path pattern can diverge from how Next.js routes a request and leave a
// protected resource reachable.
export default clerkMiddleware();

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/api(.*)"],
};
