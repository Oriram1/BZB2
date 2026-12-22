import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash, UserCircle } from "@phosphor-icons/react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

const CONFIRM_PHRASE = "מחק את החשבון";

export function DeleteAccountCard() {
  const navigate = useNavigate();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== CONFIRM_PHRASE) return;
    setDeleting(true);
    try {
      const { error } = await supabase.functions.invoke("admin-manage-users", {
        body: { action: "delete_self" },
      });
      if (error) {
        toast.error("לא הצלחנו למחוק את החשבון. אפשר לנסות שוב או לפנות אלינו ב-privacy@bzb.co.il");
        setDeleting(false);
        return;
      }
      await supabase.auth.signOut();
      toast.success("החשבון נמחק. נתראה 👋");
      navigate("/", { replace: true });
    } catch {
      toast.error("שגיאה במחיקת החשבון");
      setDeleting(false);
    }
  };

  return (
    <><Card className="rounded-[10px] border-[1.2px] border-[#E6E6E8] shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
      <CardContent className="p-[14px]">
        <div className="flex items-center gap-2.5">
          <UserCircle size={20} className="shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold leading-6 text-foreground">מחיקת חשבון</p>
            <p className="mt-0.5 text-xs leading-[18px] text-[#565658]/65 max-w-[190px] [text-wrap:wrap] sm:max-w-none">מחיקה לצמיתות של כל המידע שלך מהמערכת</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowDeleteDialog(true)}
            className="h-9 w-[98px] shrink-0 gap-1.5 rounded-full bg-card px-[14px] text-xs font-medium text-[#D93336]/80 border-[#D93336]/25 hover:bg-[#FCEFEF] hover:text-[#D93336] [&_svg]:size-3.5"
          >
            <Trash size={14} aria-hidden="true" />
            מחיקה
          </Button>
        </div>
      </CardContent>
    </Card>

    <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
      <DialogContent className="max-w-md rounded-3xl" dir="rtl">
        <DialogHeader>
          <div className="mx-auto mb-2 w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-destructive" />
          </div>
          <DialogTitle className="text-center text-xl font-extrabold">מחיקת חשבון</DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground pt-2">
            הפעולה הזו <strong className="text-foreground">בלתי הפיכה</strong>. כל המידע שלך — פרופיל, מטלות, מועמדויות, שיחות והיסטוריה — יימחק לצמיתות ולא ניתן יהיה לשחזר אותו.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2">
          <Label htmlFor="delete-confirm" className="text-sm font-semibold">יש להקליד &laquo;מחק את החשבון&raquo; לאישור:</Label>
          <Input
            id="delete-confirm"
            dir="rtl"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="מחק את החשבון"
            className="mt-2 rounded-xl"
          />
        </div>
        <DialogFooter className="flex flex-col sm:flex-col gap-2 mt-4">
          <Button
            variant="destructive"
            disabled={deleteConfirmText !== CONFIRM_PHRASE || deleting}
            onClick={() => void handleDeleteAccount()}
            className="w-full rounded-xl font-bold"
          >
            {deleting ? "מוחק..." : "מחיקה לצמיתות"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => { setShowDeleteDialog(false); setDeleteConfirmText(""); }}
            className="w-full rounded-xl font-bold"
          >
            ביטול
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog></>
  );
}
