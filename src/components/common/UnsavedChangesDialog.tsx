import { useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";

interface UnsavedChangesDialogProps {
  open: boolean;
  onLeave: () => void;
  onStay: () => void;
  variant?: "default" | "warning";
  title?: string;
  subtitle?: string;
  leaveLabel?: string;
  stayLabel?: string;
  enableSpaceLeave?: boolean;
}

export function UnsavedChangesDialog({
  open,
  onLeave,
  onStay,
  variant = "default",
  title = "Are you sure you want to leave this page?",
  subtitle = "All unsaved changes will be lost!",
  leaveLabel,
  stayLabel,
  enableSpaceLeave = true,
}: UnsavedChangesDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (enableSpaceLeave && (e.code === "Space" || e.key === " ")) {
        e.preventDefault();
        e.stopPropagation();
        onLeave();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onStay();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onLeave, onStay, enableSpaceLeave]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onStay()}>
      <DialogContent className="max-w-sm p-6 text-center gap-0 [&>button]:hidden">
        <div className="space-y-2">
          {variant === "warning" && (
            <div className="w-11 h-11 mx-auto rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
          )}
          <h3 className="text-sm font-bold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>

        <div className="mt-5 flex items-center justify-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLeave}
            className="h-9 px-4 text-xs font-medium"
          >
            {leaveLabel ? (
              leaveLabel
            ) : (
              <>
                Leave <span className="ml-1 font-semibold">[SPACE]</span>
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onStay}
            className="h-9 px-4 text-xs font-medium"
          >
            {stayLabel ? (
              stayLabel
            ) : (
              <>
                Stay <span className="ml-1 font-semibold">[ESC]</span>
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
