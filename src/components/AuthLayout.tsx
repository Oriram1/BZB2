import type { ReactNode } from "react";
import PageHeader from "@/components/PageHeader";

type AuthLayoutProps = {
  /** Width of the content column, so the title lines up with the form on wide screens. */
  width?: string;
  onBack?: () => void;
  children: ReactNode;
} & (
  | { headerTitle: string; title?: string; subtitle?: string }
  | { headerTitle?: undefined; title?: undefined; subtitle?: undefined }
);

/**
 * Shell of the entrance screens. The welcome screen gets the system header with
 * the logo. Inner screens get the header with a back button. Sign in and new
 * password add a title above the form, as on the task board; a long form (create
 * account) has only the header's title, as on "Self filling".
 */
export default function AuthLayout({ headerTitle, title, subtitle, width = "max-w-lg", onBack, children }: AuthLayoutProps) {
  return (
    <div className="figma relative flex min-h-screen flex-col overflow-x-clip bg-background supports-[height:100dvh]:min-h-[100dvh]" dir="rtl">
      <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />
      {headerTitle === undefined
        ? <PageHeader variant="figma" showBack={false} />
        : <PageHeader variant="figma" centerTitle title={headerTitle} titleIsPageHeading={title === undefined} onBack={onBack} />}
      {title !== undefined && (
        <div className="relative z-10 bg-card px-4 py-4">
          <div className={`mx-auto w-full ${width}`}>
            <h1 className="text-[22px] font-semibold leading-8 text-[#251E18]">{title}</h1>
            {subtitle && <p className="text-sm leading-5 text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
      )}
      <div className="relative z-10 flex flex-1 flex-col px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4">
        <div className={`mx-auto flex w-full flex-1 flex-col ${width}`}>{children}</div>
      </div>
    </div>
  );
}
