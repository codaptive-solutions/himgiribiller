import { Check, Clock, Package, Truck, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface OrderTimelineProps {
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function OrderTimeline({ status, createdAt, updatedAt }: OrderTimelineProps) {
  const steps = [
    { id: "pending", label: "Order Placed", icon: Clock },
    { id: "processing", label: "Fabrication & Staging", icon: Package },
    { id: "out_for_delivery", label: "Dispatched En Route", icon: Truck },
    { id: "completed", label: "Delivered", icon: Check },
  ];

  const normalized = (status || "").toLowerCase();

  if (normalized === "cancelled") {
    return (
      <div className="flex items-center gap-3 p-3.5 bg-destructive/10 text-destructive rounded-xl">
        <X className="w-5 h-5 shrink-0" />
        <div>
          <p className="text-sm font-bold">Order Cancelled</p>
          <p className="text-xs opacity-80">This order has been cancelled.</p>
        </div>
      </div>
    );
  }

  let activeIndex = 0;
  if (["completed", "delivered"].includes(normalized)) activeIndex = 3;
  else if (["out_for_delivery", "dispatched", "en_route"].includes(normalized)) activeIndex = 2;
  else if (
    ["processing", "assigned", "scheduled", "preparing", "in_production", "packed"].includes(
      normalized
    )
  ) {
    activeIndex = 1;
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {steps.map((step, index) => {
        const isActive = index <= activeIndex;
        const isCurrent = index === activeIndex;
        return (
          <div
            key={step.id}
            className={cn(
              "p-3 rounded-xl border transition-colors",
              isActive
                ? "border-primary/40 bg-primary/5"
                : "border-border bg-muted/20 opacity-60"
            )}
          >
            <div className="flex items-center gap-2">
              <div
                className={cn(
                  "w-7 h-7 rounded-full flex items-center justify-center",
                  isActive ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                )}
              >
                <step.icon className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold leading-tight">{step.label}</span>
            </div>
            {(isCurrent || index === 0) && (
              <p className="text-[10px] text-muted-foreground mt-2 font-mono">
                {new Date(isCurrent ? updatedAt : createdAt).toLocaleString("en-IN")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
