import { readStorage, writeStorage } from "@/lib/storage";

const SEEN_KEY = "bzb-onboarding-seen";

/** The introduction is shown once per device; an account that signed in here does not need it. */
export const onboardingSeen = () => readStorage(SEEN_KEY) === "1";
export const markOnboardingSeen = () => { writeStorage(SEEN_KEY, "1"); };
