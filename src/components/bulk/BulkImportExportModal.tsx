import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BulkImportExportPanel } from "@/components/bulk/BulkImportExportPanel";
import {
  BULK_ENTITY_CATALOG,
  type BulkEntityType,
} from "@/utils/bulkImportExport";
import type { BulkImportSummary } from "@/services/bulkOperationsService";
import type { PartyType } from "@/services/partiesService";
import type { DocumentType } from "@/types/documents";
import { ArrowUpDown, ArrowUpRight } from "lucide-react";

interface BulkImportExportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultEntityType: BulkEntityType;
  allowedEntities?: BulkEntityType[];
  initialTab?: "export" | "import";
  defaultPartyType?: PartyType;
  defaultOtherDocType?: DocumentType;
  onImportComplete?: (summary: BulkImportSummary) => void;
}

export function BulkImportExportModal({
  open,
  onOpenChange,
  defaultEntityType,
  allowedEntities,
  initialTab = "export",
  defaultPartyType = "customer",
  defaultOtherDocType = "quotation",
  onImportComplete,
}: BulkImportExportModalProps) {
  const navigate = useNavigate();
  const [entityType, setEntityType] = useState<BulkEntityType>(defaultEntityType);

  useEffect(() => {
    if (open) {
      setEntityType(defaultEntityType);
    }
  }, [open, defaultEntityType]);

  const selectableEntities = allowedEntities
    ? BULK_ENTITY_CATALOG.filter((e) => allowedEntities.includes(e.id))
    : BULK_ENTITY_CATALOG;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                <ArrowUpDown className="w-5 h-5 text-primary" />
                Bulk Import &amp; Export
              </DialogTitle>
              <DialogDescription>
                Download templates, export Excel/PDF/CSV/JSON, or bulk import with live validation.
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {selectableEntities.length > 1 && (
                <Select
                  value={entityType}
                  onValueChange={(v) => setEntityType(v as BulkEntityType)}
                >
                  <SelectTrigger className="h-8 text-xs flex-1 min-w-[150px] sm:flex-none sm:w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {selectableEntities.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.shortTitle}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-primary shrink-0"
                onClick={() => {
                  onOpenChange(false);
                  navigate(`/import-export?entity=${entityType}`);
                }}
              >
                Full Hub
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        <BulkImportExportPanel
          entityType={entityType}
          initialTab={initialTab}
          defaultPartyType={defaultPartyType}
          defaultOtherDocType={defaultOtherDocType}
          onImportComplete={onImportComplete}
          compact
        />
      </DialogContent>
    </Dialog>
  );
}
