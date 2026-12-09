import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSaveInvoiceSignature } from "@/hooks/useStoreSettings";
import { toast } from "sonner";

interface SignatureModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  onUploaded?: (dataUrl: string) => void;
}

function resizeSignatureToPngDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const rawResult = String(reader.result || "");
      const img = new Image();
      img.onerror = () => resolve(rawResult);
      img.onload = () => {
        const maxW = 600;
        const maxH = 240;
        let width = img.naturalWidth || maxW;
        let height = img.naturalHeight || maxH;
        const scale = Math.min(1, maxW / width, maxH / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawResult);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = rawResult;
    };
    reader.readAsDataURL(file);
  });
}

export function SignatureModal({
  open,
  onOpenChange,
  orgId,
  onUploaded,
}: SignatureModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveSignature = useSaveInvoiceSignature(orgId);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (PNG, JPG, WebP)");
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await resizeSignatureToPngDataUrl(file);
      await saveSignature.mutateAsync({ dataUrl, fileName: file.name });
      onUploaded?.(dataUrl);
      toast.success("Signature uploaded");
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      toast.error("Failed to upload signature");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[380px] max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border/70 shrink-0">
          <DialogTitle className="text-base font-semibold text-foreground">
            Signature
          </DialogTitle>
        </DialogHeader>

        <div className="p-6 flex items-center justify-center">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={uploading || saveSignature.isPending}
            onClick={() => fileInputRef.current?.click()}
            className="w-48 h-40 rounded-lg border border-border bg-background hover:bg-primary/5 hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-3 px-4 text-center disabled:opacity-60"
          >
            <ImagePlus className="w-8 h-8 text-primary" />
            <span className="text-xs font-medium text-foreground leading-relaxed">
              {uploading ? "Uploading..." : "Upload Signature from Desktop"}
            </span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
