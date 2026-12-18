import { expect, it } from "vitest";
import { loginErrorMessage, newPasswordErrorMessage, resetRequestErrorMessage } from "./authErrors";

const hasLatin = (text: string) => /[A-Za-z]/.test(text);

it("shows wrong credentials in Hebrew", () => {
  expect(loginErrorMessage("Invalid login credentials")).toBe("האימייל או הסיסמה לא נכונים");
});

it("explains an unconfirmed email", () => {
  expect(loginErrorMessage("Email not confirmed")).toContain("אישרתם את כתובת האימייל");
});

it("explains too many attempts", () => {
  expect(loginErrorMessage("Request rate limit reached")).toContain("יותר מדי ניסיונות");
  expect(resetRequestErrorMessage("For security purposes, you can only request this after 30 seconds.")).toContain("יותר מדי ניסיונות");
});

it("never passes an unknown English message through", () => {
  for (const fn of [loginErrorMessage, resetRequestErrorMessage, newPasswordErrorMessage]) {
    expect(hasLatin(fn("Something unexpected happened"))).toBe(false);
    expect(hasLatin(fn(undefined))).toBe(false);
  }
});

it("explains an expired reset link and a reused password", () => {
  expect(newPasswordErrorMessage("Auth session missing!")).toContain("פג תוקף");
  expect(newPasswordErrorMessage("New password should be different from the old password.")).toContain("זהה לסיסמה הקודמת");
});
