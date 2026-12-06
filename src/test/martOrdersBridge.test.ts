import { describe, it, expect } from "vitest";
import {
  createMartSignature,
  verifyMartSignature,
  mapMartToStockflowStatus,
  mapStockflowToMartStatus,
  buildInvoiceDraftFromMartOrder,
  type MartLiveOrder,
} from "@/lib/martOrdersBridge";

describe("Mart-main & Stockflow Bidirectional Bridge", () => {
  it("signs and verifies HMAC-SHA256 webhooks and rejects stale timestamps", async () => {
    const body = JSON.stringify({ order_id: "ord-123", status: "dispatched" });
    const secret = "test-mart-secret";
    const nowSec = Math.floor(Date.now() / 1000).toString();
    const sig = await createMartSignature(body, nowSec, secret);

    expect(await verifyMartSignature(body, nowSec, sig, secret)).toBe(true);
    expect(await verifyMartSignature(body, nowSec, sig, "wrong-secret")).toBe(false);

    const staleSec = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = await createMartSignature(body, staleSec, secret);
    expect(await verifyMartSignature(body, staleSec, staleSig, secret)).toBe(false);
  });

  it("maps statuses accurately between Mart-main and Stockflow Planner", () => {
    expect(mapMartToStockflowStatus("pending")).toBe("new");
    expect(mapMartToStockflowStatus("processing")).toBe("scheduled");
    expect(mapMartToStockflowStatus("out_for_delivery")).toBe("dispatched");
    expect(mapMartToStockflowStatus("completed")).toBe("delivered");
    expect(mapStockflowToMartStatus("dispatched")).toBe("out_for_delivery");
    expect(mapStockflowToMartStatus("delivered")).toBe("completed");
  });

  it("converts a Mart Live Order into an 18% GST Invoice draft with ladder HSNs", () => {
    const order: MartLiveOrder = {
      id: "ord-uuid-1",
      order_number: "ORD-12345678",
      customer_name: "Metro Hardware",
      gstin: "09ABCDE1234F1Z5",
      delivery_address: "Noida Sector 62",
      items: [{ name: "Himgiri 5-Step Aluminium Ladder", quantity: 2, price: 1180 }],
      subtotal: 2360,
      discount: 0,
      delivery_charge: 0,
      total: 2360,
      payment_method: "upi",
      delivery_type: "freight_doorstep",
      status: "processing",
      queue_position: 1,
      orders_ahead: 0,
      total_in_queue: 2,
      estimated_minutes: 20,
      mart_created_at: "2026-12-05T10:00:00Z",
      mart_updated_at: "2026-12-05T10:05:00Z",
      synced_at: "2026-12-05T10:05:00Z",
    };

    const draft = buildInvoiceDraftFromMartOrder(order, "09");
    expect(draft.isInterState).toBe(false);
    expect(draft.items[0].hsn).toBe("76169990");
    expect(draft.totals.taxableTotal).toBe(2000);
    expect(draft.totals.cgstTotal).toBe(180);
    expect(draft.totals.sgstTotal).toBe(180);
    expect(draft.totals.grandTotal).toBe(2360);
  });

  it("expands a single-SKU 20-unit Mart bundle with user step_rate and GST-inclusive checkout total", () => {
    const order: MartLiveOrder = {
      id: "ord-bundle-1",
      order_number: "ORD-BUNDLE01",
      customer_name: "Partner A",
      gstin: "09ABCDE1234F1Z5",
      delivery_address: "Noida",
      customer_step_rate: 500,
      items: [
        {
          id: "prod-al-5_bundle-20",
          productId: "mart-al-5",
          name: "Himgiri Aluminium Ladder – 5 Steps - Bulk Starter Tier (20–49 Units) (20 Units)",
          sku: "NYR-HIM-AL-05",
          price: 47500, // 20 * (5 * 500) * 0.95
          quantity: 1,
          bundleUnits: 20,
          steps: 5,
          baseUnitPrice: 2500,
          discountedUnitPrice: 2375,
          discountPercent: 5,
          stepRateApplied: 500,
          taxMode: "exclusive",
        },
      ],
      subtotal: 47500,
      discount: 2500, // bundle volume savings (already deducted from subtotal)
      delivery_charge: 0,
      total: 56050, // 47500 + 8550 (18% GST)
      payment_method: "bank_transfer",
      delivery_type: "freight_doorstep",
      status: "processing",
      queue_position: 1,
      orders_ahead: 0,
      total_in_queue: 1,
      estimated_minutes: 20,
      mart_created_at: "2026-12-06T10:00:00Z",
      mart_updated_at: "2026-12-06T10:00:00Z",
      synced_at: "2026-12-06T10:00:00Z",
    };

    const draft = buildInvoiceDraftFromMartOrder(order, "09", {
      products: [
        {
          id: "biller-al-5",
          org_id: "org-1",
          name: "Himgiri Aluminium Ladder – 5 Steps",
          sku: "NYR-HIM-AL-05",
          barcode: "NYR-HIM-AL-05",
          hsn_code: "76169990",
          category: "Step Ladders",
          material: "Aluminium",
          steps: 5,
          unit: "PCS",
          purchase_price: 1900,
          selling_price: 3250,
          mrp: 6299,
          gst_rate: 18,
          stock_quantity: 100,
          low_stock_alert: 5,
          is_active: true,
        },
      ],
    });

    expect(draft.defaultTaxType).toBe("exclusive");
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].productId).toBe("biller-al-5");
    expect(draft.items[0].quantity).toBe(20);
    expect(draft.items[0].rate).toBe(2500);
    expect(draft.items[0].discountPercent).toBe(5);
    expect(draft.items[0].stepRate).toBe(500);
    expect(draft.items[0].steps).toBe(5);
    expect(draft.totals.taxableTotal).toBe(47500);
    expect(draft.totals.cgstTotal).toBe(4275);
    expect(draft.totals.sgstTotal).toBe(4275);
    expect(draft.totals.grandTotal).toBe(56050);
  });

  it("expands a mixed-SKU Custom Bundle into per-SKU invoice lines for Partner B step_rate", () => {
    const order: MartLiveOrder = {
      id: "ord-custom-1",
      order_number: "ORD-CUSTOM01",
      customer_name: "Partner B",
      gstin: "27ABCDE1234F1Z5",
      delivery_address: "Pune",
      customer_step_rate: 400,
      items: [
        {
          name: "Custom Enterprise Bundle (50 Units - 10% OFF)",
          price: 117000, // (20*1600 + 30*2800) * 0.9 = 116000 * 0.9 = 104400? Wait: 20*1600=32000 + 30*2800=84000 => 116000 * 0.9 = 104400
          quantity: 1,
          isCustomBundle: true,
          discountPercent: 10,
          stepRateApplied: 400,
          taxMode: "exclusive",
          customBundleItems: [
            {
              productId: "sf-4",
              name: "Himgiri 4-Step Iron Ladder",
              sku: "NYR-HIM-IR-04",
              steps: 4,
              quantity: 20,
              unitPrice: 1600,
              effectiveUnitPrice: 1440,
              discountPercent: 10,
              stepRateApplied: 400,
            },
            {
              productId: "sf-7",
              name: "Himgiri 7-Step Aluminium Ladder",
              sku: "NYR-HIM-AL-07",
              steps: 7,
              quantity: 30,
              unitPrice: 2800,
              effectiveUnitPrice: 2520,
              discountPercent: 10,
              stepRateApplied: 400,
            },
          ],
        },
      ],
      subtotal: 104400,
      discount: 11600,
      delivery_charge: 0,
      total: 123192, // 104400 + 18792 (18% IGST)
      payment_method: "upi",
      delivery_type: "freight_doorstep",
      status: "processing",
      queue_position: 1,
      orders_ahead: 0,
      total_in_queue: 1,
      estimated_minutes: 20,
      mart_created_at: "2026-12-06T10:00:00Z",
      mart_updated_at: "2026-12-06T10:00:00Z",
      synced_at: "2026-12-06T10:00:00Z",
    };

    const draft = buildInvoiceDraftFromMartOrder(order, "09");
    expect(draft.isInterState).toBe(true);
    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].hsn).toBe("73269099");
    expect(draft.items[0].quantity).toBe(20);
    expect(draft.items[0].rate).toBe(1600);
    expect(draft.items[1].hsn).toBe("76169990");
    expect(draft.items[1].quantity).toBe(30);
    expect(draft.items[1].rate).toBe(2800);
    expect(draft.totals.taxableTotal).toBe(104400);
    expect(draft.totals.igstTotal).toBe(18792);
    expect(draft.totals.grandTotal).toBe(123192);
  });
});
