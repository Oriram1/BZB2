/** Text field and label as drawn on the "Self filling" frame. Shared by every form that follows the redesign. */
// On phones index.css keeps typed text at 16px so iOS does not zoom in; the placeholder stays 14px as drawn.
export const FIGMA_FIELD = "rounded-[8px] border-[#F0EFF5] bg-card px-2.5 py-1 text-sm leading-6 text-foreground placeholder:text-sm placeholder:leading-6 aria-[invalid=true]:border-destructive md:text-sm";
export const FIGMA_LABEL = "text-start text-[13px] font-semibold leading-6 text-[#151515]";

/** White card and the two pill buttons from the same frame. */
export const FIGMA_CARD = "rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-[14px] shadow-card";
export const FIGMA_PRIMARY_BUTTON = "h-12 rounded-full border-none bg-primary px-5 text-sm font-medium leading-5 text-primary-foreground hover:bg-primary/90";
export const FIGMA_SECONDARY_BUTTON = "h-12 rounded-full border border-primary bg-card px-5 text-sm font-medium leading-5 text-primary hover:bg-primary-soft hover:text-primary";
/** Dark and underlined: orange text on white is only 3.1:1. */
export const FIGMA_LINK = "rounded font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
