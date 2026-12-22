import { readStorage, writeStorage } from "@/lib/storage";

const SEEN_KEY = "bzb-onboarding-seen";

/** The introduction a new publisher gets before the sign-up form, once per device. */
export const onboardingSeen = () => readStorage(SEEN_KEY) === "1";
export const markOnboardingSeen = () => { writeStorage(SEEN_KEY, "1"); };
