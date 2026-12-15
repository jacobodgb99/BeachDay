// The Account button's action for the forecast and info pages. Loaded lazily, on a tap: a visitor who never taps Account never
// loads the sign-in code, and the forecast makes no Supabase request at launch. Not imported by the auth landing page or the console.
export function openAccount(opener: HTMLButtonElement): void {
  void import("./auth/account-sheet.ts").then((m) => m.openAccountSheet(opener));
}
