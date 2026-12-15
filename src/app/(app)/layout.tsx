import { RequireUser } from "@/components/RequireUser";

/** Every page under (app) needs a signed-in user (proxy.ts redirects, Convex enforces). */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <RequireUser>{children}</RequireUser>;
}
