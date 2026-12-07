export interface HSNRecord {
  code: string;
  description: string;
  category: string;
  gstRate: number;
}

export const COMMON_HSN_CODES: HSNRecord[] = [
  { code: "7616", description: "Aluminium ladders, step ladders, scaffolding & articles of aluminium", category: "Ladders & Hardware", gstRate: 18 },
  { code: "7326", description: "Steel & iron ladders, fabricated metal articles", category: "Ladders & Hardware", gstRate: 18 },
  { code: "3925", description: "FRP / Fibreglass ladders & builders' ware of plastics", category: "Ladders & Hardware", gstRate: 18 },
  { code: "7318", description: "Screws, bolts, nuts, washers, rivets of iron or steel", category: "Hardware", gstRate: 18 },
  { code: "8205", description: "Hand tools, wrenches, spanners, clamps, vises", category: "Hardware", gstRate: 18 },
  { code: "3926", description: "Plastic caps, shoes, grips, containers & fittings", category: "Hardware", gstRate: 18 },
  { code: "7307", description: "Tube or pipe fittings of iron or steel", category: "Hardware", gstRate: 18 },
  { code: "4010", description: "Conveyor or transmission belts, rubber grips & strips", category: "Industrial", gstRate: 18 },
  { code: "4421", description: "Wooden ladders, frames & articles of wood", category: "Woodwork", gstRate: 12 },
  { code: "8471", description: "Computers, laptops & automatic data processing machines", category: "Electronics", gstRate: 18 },
  { code: "8517", description: "Smartphones, telephones & networking equipment", category: "Electronics", gstRate: 18 },
  { code: "8528", description: "Monitors, television receivers & projectors", category: "Electronics", gstRate: 18 },
  { code: "9403", description: "Metal & wooden furniture, desks, racks & chairs", category: "Furniture", gstRate: 18 },
  { code: "4820", description: "Registers, notebooks, paper stationery & binders", category: "Stationery", gstRate: 12 },
  { code: "9608", description: "Ball point pens, markers & writing instruments", category: "Stationery", gstRate: 18 },
  { code: "1905", description: "Biscuits, bread, pastry, cakes & baked goods", category: "Food & Snacks", gstRate: 18 },
  { code: "2106", description: "Food preparations, namkeen & health supplements", category: "Food & Snacks", gstRate: 18 },
  { code: "1006", description: "Rice (Basmati & Non-Basmati, packaged)", category: "Grocery", gstRate: 5 },
  { code: "1101", description: "Wheat or meslin flour (Atta / Maida)", category: "Grocery", gstRate: 5 },
  { code: "2201", description: "Packaged natural mineral drinking water", category: "Beverages", gstRate: 18 },
  { code: "3004", description: "Medicaments & pharmaceutical products", category: "Pharmacy", gstRate: 12 },
  { code: "3401", description: "Soaps & organic surface-active bars", category: "Hygiene", gstRate: 18 },
  { code: "3402", description: "Detergent powders & liquid cleaners", category: "Hygiene", gstRate: 18 },
];

export function searchHSNCodes(query: string): HSNRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return COMMON_HSN_CODES;
  return COMMON_HSN_CODES.filter(
    (item) =>
      item.code.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );
}

export const COMMON_SAC_CODES: HSNRecord[] = [
  { code: "995411", description: "Construction & installation services of industrial/commercial structures", category: "Construction & Installation", gstRate: 18 },
  { code: "998719", description: "Maintenance and repair services of fabricated metal products & equipment", category: "Repair & Maintenance", gstRate: 18 },
  { code: "998713", description: "Maintenance and repair of computers, mobile phones & electronic equipment", category: "Repair & Maintenance", gstRate: 18 },
  { code: "996511", description: "Road transport services of goods & freight", category: "Transport & Logistics", gstRate: 5 },
  { code: "996791", description: "Freight forwarding, loading, unloading & logistics handling services", category: "Transport & Logistics", gstRate: 18 },
  { code: "998314", description: "IT design, software development & technical consulting services", category: "IT & Consulting", gstRate: 18 },
  { code: "998221", description: "Accounting, auditing, bookkeeping & GST tax consultancy services", category: "Professional Services", gstRate: 18 },
  { code: "998599", description: "Other support & business services not elsewhere classified", category: "Business Services", gstRate: 18 },
  { code: "997212", description: "Rental or leasing services involving commercial/industrial property", category: "Rental & Leasing", gstRate: 18 },
  { code: "997319", description: "Leasing or rental of machinery, ladders, scaffolding & equipment", category: "Rental & Leasing", gstRate: 18 },
];

export function searchSACCodes(query: string): HSNRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return COMMON_SAC_CODES.filter(
    (item) =>
      item.code.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );
}
