import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

/**
 * Redirects signed-out visitors away from app pages. This is a UX guard only:
 * the real authorization happens in every Convex function, which is what
 * protects the data even if someone calls the API directly.
 */
const isAppRoute = createRouteMatcher(["/tools(.*)", "/my(.*)", "/admin(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isAppRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
