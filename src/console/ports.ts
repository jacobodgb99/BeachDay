// THE ONE PLACE the console imports pieces other owners build (review F-01: every module here is deny-listed).
//   - Shell: Remy's src/ui/shell.ts (mountShell). The console passes no onAccount, so the Account sheet stays out of this graph.
//   - Sign-in view and the lazy auth loader: Remy's src/ui/auth/view.ts (mountAuthView, loadAuth). The loader is shared with the
//     view, so the page and the sign-in forms use one Supabase client (Juno's src/auth/index.ts, loaded lazily: auth.md §7).
export { mountShell, type Shell } from "../ui/shell.ts";
export { loadAuth, mountAuthView, type AuthModule, type AuthViewHandle, type AuthViewOptions } from "../ui/auth/view.ts";
