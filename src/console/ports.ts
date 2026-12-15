// THE ONE PLACE the console imports pieces other owners are still building. When Remy's mountable sign-in view
// (src/ui/auth/**) lands, change the sign-in lines below and nothing else.
//   - Shell: Remy's src/ui/shell.ts (mountShell).
//   - Auth: Juno's src/auth/index.ts, loaded lazily (auth.md §7: the forecast never waits for Supabase).
//   - Sign-in view: PLACEHOLDER ./signin-placeholder.ts until Remy's view exists.
export { mountShell, type Shell } from "../ui/shell.ts";

export type AuthModule = typeof import("../auth/index.ts");
export const loadAuth = (): Promise<AuthModule> => import("../auth/index.ts");

export { mountSignInView, type SignInView, type SignInViewOptions } from "./signin-placeholder.ts";
