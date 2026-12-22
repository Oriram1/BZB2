import { useEffect, useState } from "react";
import { CheckCircle } from "@phosphor-icons/react";
import { ROLE_NOTICE_EVENT } from "@/lib/roleNotice";
import { roleLabel } from "@/lib/roles";
import type { AppRole } from "@/lib/routes";

const VISIBLE_MS = 2500;

/** "עברתם לתפקיד..." frame: the page dims and blurs behind one box at the bottom. A tap or a key closes it early. */
export function RoleSwitchNotice() {
  const [role, setRole] = useState<AppRole | null>(null);

  useEffect(() => {
    const show = (event: Event) => setRole((event as CustomEvent<AppRole>).detail);
    window.addEventListener(ROLE_NOTICE_EVENT, show);
    return () => window.removeEventListener(ROLE_NOTICE_EVENT, show);
  }, []);

  useEffect(() => {
    if (!role) return;
    const close = () => setRole(null);
    const timer = window.setTimeout(close, VISIBLE_MS);
    window.addEventListener("keydown", close);
    window.addEventListener("click", close);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", close);
      window.removeEventListener("click", close);
    };
  }, [role]);

  return (
    <div role="status" className="figma" dir="rtl">
      {role && (
        <div className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[4px] animate-in fade-in-0">
          <div className="absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] mx-auto flex min-h-[55px] max-w-[358px] items-center gap-2 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-[#FCEFEF] px-[14px] py-3 shadow-card">
            <CheckCircle size={24} className="shrink-0 text-[#151515]/80" aria-hidden="true" />
            <p className="text-[13px] font-medium leading-[18px] text-[#151515]">עברתם לתפקיד {roleLabel(role)}</p>
          </div>
        </div>
      )}
    </div>
  );
}
