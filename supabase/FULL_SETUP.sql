-- =============================================================================
-- HIMGIRI BILLER â€” 001 CORE ORGS, AUTH PROFILES, INVITE KEYS & RLS HELPERS
-- 100% Pure Supabase PostgreSQL (No Ubuntu/Express Server)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Organizations (Multi-Tenant Businesses: Himgiri Ladders + B2B Partners)
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  legal_name TEXT,
  gstin TEXT DEFAULT '',
  pan TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT 'Uttar Pradesh',
  state_code TEXT DEFAULT '09',
  pincode TEXT DEFAULT '',
  logo_url TEXT DEFAULT '',
  invoice_prefix TEXT DEFAULT 'INV',
  tax_rate NUMERIC(5,2) DEFAULT 18.00,
  business_type TEXT DEFAULT 'Wholesale Hardware & Ladders',
  bank_name TEXT DEFAULT '',
  account_number TEXT DEFAULT '',
  ifsc TEXT DEFAULT '',
  account_holder TEXT DEFAULT '',
  upi_id TEXT DEFAULT '',
  is_primary_seller BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organizations_gstin ON public.organizations (upper(trim(gstin)));
CREATE INDEX IF NOT EXISTS idx_organizations_phone ON public.organizations (phone);

-- 2. Organization Memberships
CREATE TABLE IF NOT EXISTS public.organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'store_owner' CHECK (
    role IN ('store_owner', 'admin', 'manager', 'accountant', 'b2b_partner')
  ),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, org_id)
);

CREATE INDEX IF NOT EXISTS idx_org_memberships_user ON public.organization_memberships (user_id);
CREATE INDEX IF NOT EXISTS idx_org_memberships_org ON public.organization_memberships (org_id);

-- 3. User Profiles (Partner approval, step rate, contact metadata)
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  phone TEXT,
  email TEXT,
  company_name TEXT,
  gstin TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    approval_status IN ('pending', 'approved', 'rejected')
  ),
  step_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  registration_key_used TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Registration Invite Keys (Adapted from Mart-main)
CREATE TABLE IF NOT EXISTS public.registration_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  key_code TEXT NOT NULL UNIQUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  max_uses INT NOT NULL DEFAULT 1,
  uses_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Store Settings (Branding, Theme, Watermark, Notifications)
CREATE TABLE IF NOT EXISTS public.store_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, setting_key)
);

-- =============================================================================
-- SECURITY DEFINER RLS HELPERS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND m.role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_primary_seller_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND o.is_primary_seller = TRUE
      AND m.role IN ('store_owner', 'admin', 'manager')
  );
$$;

-- Trigger preventing self-escalation of approval_status or step_rate by non-admins
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) IN ('service_role', 'postgres') OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_primary_seller_admin() THEN
    NEW.approval_status := OLD.approval_status;
    NEW.step_rate := OLD.step_rate;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Enable RLS
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

-- Organizations policies
CREATE POLICY "Members view own organizations"
ON public.organizations FOR SELECT TO authenticated
USING (public.is_org_member(id) OR created_by = auth.uid());

CREATE POLICY "Authenticated users can create organizations"
ON public.organizations FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() OR created_by IS NULL);

CREATE POLICY "Owners and admins update organizations"
ON public.organizations FOR UPDATE TO authenticated
USING (public.has_org_role(id, ARRAY['store_owner', 'admin']))
WITH CHECK (public.has_org_role(id, ARRAY['store_owner', 'admin']));

-- Memberships policies
CREATE POLICY "Users view own memberships or org team"
ON public.organization_memberships FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager']));

CREATE POLICY "Creator or org admin inserts memberships"
ON public.organization_memberships FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  OR public.has_org_role(org_id, ARRAY['store_owner', 'admin'])
);

CREATE POLICY "Org admins update memberships"
ON public.organization_memberships FOR UPDATE TO authenticated
USING (public.has_org_role(org_id, ARRAY['store_owner', 'admin']));

-- Profiles policies
CREATE POLICY "Users view own profile or seller admins view all"
ON public.profiles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_primary_seller_admin());

CREATE POLICY "Users insert own profile"
ON public.profiles FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users or seller admins update profiles"
ON public.profiles FOR UPDATE TO authenticated
USING (user_id = auth.uid() OR public.is_primary_seller_admin());

-- Registration keys policies
CREATE POLICY "Seller admins manage registration keys"
ON public.registration_keys FOR ALL TO authenticated
USING (public.is_primary_seller_admin())
WITH CHECK (public.is_primary_seller_admin());

-- Store settings policies
CREATE POLICY "Members read store settings"
ON public.store_settings FOR SELECT TO authenticated
USING (public.is_org_member(org_id));

CREATE POLICY "Managers write store settings"
ON public.store_settings FOR ALL TO authenticated
USING (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager']))
WITH CHECK (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager']));

GRANT EXECUTE ON FUNCTION public.is_org_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_org_role(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_primary_seller_admin() TO authenticated;
-- =============================================================================
-- HIMGIRI BILLER â€” 002 CATALOG, PARTIES & UDHAR KHATA LEDGER
-- =============================================================================

-- 1. Products (Ladder SKUs & B2B Catalog Items)
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT DEFAULT '',
  barcode TEXT DEFAULT '',
  hsn_code TEXT DEFAULT '76169990',
  category TEXT DEFAULT 'Ladders',
  material TEXT DEFAULT '',
  steps INT,
  unit TEXT NOT NULL DEFAULT 'PCS',
  alt_unit TEXT,
  alt_unit_conversion NUMERIC(12,4),
  purchase_price NUMERIC(15,2) NOT NULL DEFAULT 0,
  selling_price NUMERIC(15,2) NOT NULL DEFAULT 0,
  mrp NUMERIC(15,2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  stock_quantity NUMERIC(15,2) NOT NULL DEFAULT 0,
  low_stock_alert NUMERIC(15,2) NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_org ON public.products (org_id);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products (org_id, barcode);

-- 2. Customers
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company_name TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT '',
  state_code TEXT DEFAULT '',
  pincode TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  pan TEXT DEFAULT '',
  credit_limit NUMERIC(15,2) NOT NULL DEFAULT 0,
  opening_balance NUMERIC(15,2) NOT NULL DEFAULT 0,
  balance_type TEXT NOT NULL DEFAULT 'receivable' CHECK (balance_type IN ('receivable', 'payable')),
  linked_org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_org ON public.customers (org_id);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers (org_id, phone);
CREATE INDEX IF NOT EXISTS idx_customers_gstin ON public.customers (org_id, upper(trim(gstin)));

-- 3. Suppliers
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT '',
  state_code TEXT DEFAULT '',
  pincode TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  pan TEXT DEFAULT '',
  opening_balance NUMERIC(15,2) NOT NULL DEFAULT 0,
  balance_type TEXT NOT NULL DEFAULT 'payable' CHECK (balance_type IN ('receivable', 'payable')),
  linked_org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_org ON public.suppliers (org_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_gstin ON public.suppliers (org_id, upper(trim(gstin)));

-- 4. Credit Transactions (Udhar Khata Ledger)
CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
  party_id UUID NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('credit', 'debit', 'payment')),
  amount NUMERIC(15,2) NOT NULL CHECK (amount >= 0),
  payment_mode TEXT DEFAULT 'Cash',
  description TEXT DEFAULT '',
  reference_id TEXT DEFAULT '',
  reference_type TEXT DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_txns_org_party ON public.credit_transactions (org_id, party_type, party_id, created_at DESC);

-- Enable RLS
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Org members manage products"
ON public.products FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Org members manage customers"
ON public.customers FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Org members manage suppliers"
ON public.suppliers FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Org members manage credit transactions"
ON public.credit_transactions FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));
-- =============================================================================
-- HIMGIRI BILLER â€” 003 UNIFIED DOCUMENTS, LINE ITEMS & ATOMIC SEQUENCES
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (
    doc_type IN (
      'sales_invoice',
      'quotation',
      'proforma_invoice',
      'delivery_challan',
      'credit_note',
      'debit_note',
      'sales_return',
      'purchase_invoice',
      'purchase_return',
      'payment_in',
      'payment_out'
    )
  ),
  document_number TEXT NOT NULL,
  reference_number TEXT DEFAULT '',
  original_invoice_number TEXT DEFAULT '',
  original_invoice_date DATE,
  return_reason TEXT DEFAULT '',
  party_id UUID,
  party_type TEXT DEFAULT 'customer' CHECK (party_type IN ('customer', 'supplier')),
  party_name TEXT NOT NULL,
  party_phone TEXT DEFAULT '',
  party_email TEXT DEFAULT '',
  party_gstin TEXT DEFAULT '',
  party_address TEXT DEFAULT '',
  billing_address TEXT DEFAULT '',
  billing_pincode TEXT DEFAULT '',
  place_of_supply TEXT DEFAULT '09-Uttar Pradesh',
  default_tax_type TEXT NOT NULL DEFAULT 'exclusive' CHECK (default_tax_type IN ('exclusive', 'inclusive')),
  doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  payment_terms TEXT DEFAULT 'Due on Receipt',
  payment_method TEXT DEFAULT 'Credit',
  subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  taxable_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  cgst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  sgst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  igst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  tax_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  round_off NUMERIC(15,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  balance_due NUMERIC(15,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (
    status IN ('paid', 'partial', 'unpaid', 'overdue', 'draft', 'cancelled', 'received', 'sent', 'converted')
  ),
  notes TEXT DEFAULT '',
  terms TEXT DEFAULT '',
  transport_details JSONB DEFAULT '{}'::jsonb,
  mart_order_id UUID,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, doc_type, document_number)
);

CREATE INDEX IF NOT EXISTS idx_documents_org_type_date ON public.documents (org_id, doc_type, doc_date DESC);
CREATE INDEX IF NOT EXISTS idx_documents_mart_order ON public.documents (mart_order_id);

CREATE TABLE IF NOT EXISTS public.document_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  barcode TEXT DEFAULT '',
  sku TEXT DEFAULT '',
  hsn_code TEXT DEFAULT '76169990',
  quantity NUMERIC(15,3) NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'PCS',
  alt_unit TEXT,
  alt_qty NUMERIC(15,3),
  alt_unit_conversion NUMERIC(12,4),
  rate NUMERIC(15,2) NOT NULL DEFAULT 0,
  tax_type TEXT NOT NULL DEFAULT 'exclusive' CHECK (tax_type IN ('exclusive', 'inclusive')),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 18,
  taxable_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  sgst_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  igst_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  line_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_document_items_doc ON public.document_items (document_id);

CREATE TABLE IF NOT EXISTS public.invoice_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  sales_prefix TEXT NOT NULL DEFAULT 'INV',
  sales_counter INT NOT NULL DEFAULT 0,
  quotation_prefix TEXT NOT NULL DEFAULT 'QTN',
  quotation_counter INT NOT NULL DEFAULT 0,
  proforma_prefix TEXT NOT NULL DEFAULT 'PIF',
  proforma_counter INT NOT NULL DEFAULT 0,
  challan_prefix TEXT NOT NULL DEFAULT 'DC',
  challan_counter INT NOT NULL DEFAULT 0,
  purchase_prefix TEXT NOT NULL DEFAULT 'PI',
  purchase_counter INT NOT NULL DEFAULT 0,
  return_prefix TEXT NOT NULL DEFAULT 'RET',
  return_counter INT NOT NULL DEFAULT 0,
  payment_prefix TEXT NOT NULL DEFAULT 'PAY',
  payment_counter INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Atomic sequential document numbering RPC
CREATE OR REPLACE FUNCTION public.next_document_number(p_org_id UUID, p_doc_type TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq public.invoice_sequences%ROWTYPE;
  v_year TEXT := to_char(CURRENT_DATE, 'YYYY');
  v_prefix TEXT;
  v_next INT;
BEGIN
  IF NOT public.is_org_member(p_org_id) THEN
    RAISE EXCEPTION 'Unauthorized organization access';
  END IF;

  INSERT INTO public.invoice_sequences (org_id)
  VALUES (p_org_id)
  ON CONFLICT (org_id) DO NOTHING;

  SELECT * INTO v_seq
  FROM public.invoice_sequences
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF p_doc_type = 'sales_invoice' THEN
    v_prefix := v_seq.sales_prefix;
    v_next := v_seq.sales_counter + 1;
    UPDATE public.invoice_sequences SET sales_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSIF p_doc_type = 'quotation' THEN
    v_prefix := v_seq.quotation_prefix;
    v_next := v_seq.quotation_counter + 1;
    UPDATE public.invoice_sequences SET quotation_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSIF p_doc_type = 'proforma_invoice' THEN
    v_prefix := v_seq.proforma_prefix;
    v_next := v_seq.proforma_counter + 1;
    UPDATE public.invoice_sequences SET proforma_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSIF p_doc_type = 'delivery_challan' THEN
    v_prefix := v_seq.challan_prefix;
    v_next := v_seq.challan_counter + 1;
    UPDATE public.invoice_sequences SET challan_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSIF p_doc_type = 'purchase_invoice' THEN
    v_prefix := v_seq.purchase_prefix;
    v_next := v_seq.purchase_counter + 1;
    UPDATE public.invoice_sequences SET purchase_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSIF p_doc_type IN ('sales_return', 'purchase_return', 'credit_note', 'debit_note') THEN
    v_prefix := v_seq.return_prefix;
    v_next := v_seq.return_counter + 1;
    UPDATE public.invoice_sequences SET return_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  ELSE
    v_prefix := v_seq.payment_prefix;
    v_next := v_seq.payment_counter + 1;
    UPDATE public.invoice_sequences SET payment_counter = v_next, updated_at = NOW() WHERE org_id = p_org_id;
  END IF;

  RETURN v_prefix || '-' || v_year || '-' || lpad(v_next::TEXT, 3, '0');
END;
$$;

-- Atomic product stock adjustment RPC
CREATE OR REPLACE FUNCTION public.adjust_product_stock(
  p_org_id UUID,
  p_product_id UUID,
  p_delta NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_stock NUMERIC;
BEGIN
  IF NOT public.is_org_member(p_org_id) THEN
    RAISE EXCEPTION 'Unauthorized organization access';
  END IF;

  UPDATE public.products
  SET stock_quantity = GREATEST(0, COALESCE(stock_quantity, 0) + p_delta),
      updated_at = NOW()
  WHERE id = p_product_id AND org_id = p_org_id
  RETURNING stock_quantity INTO v_new_stock;

  RETURN COALESCE(v_new_stock, 0);
END;
$$;

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Org members manage documents"
ON public.documents FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Org members manage document items"
ON public.document_items FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Org members manage invoice sequences"
ON public.invoice_sequences FOR ALL TO authenticated
USING (public.is_org_member(org_id))
WITH CHECK (public.is_org_member(org_id));

GRANT EXECUTE ON FUNCTION public.next_document_number(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_product_stock(UUID, UUID, NUMERIC) TO authenticated;
-- =============================================================================
-- HIMGIRI BILLER â€” 004 B2B NETWORK INVOICING, AUTO-INWARD & REALTIME CDC
-- Adapted from CredSmart B2B Network for 100% Pure Supabase
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.network_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sender_org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sender_org_name TEXT NOT NULL DEFAULT '',
  sender_org_phone TEXT DEFAULT '',
  sender_org_email TEXT DEFAULT '',
  sender_org_gstin TEXT DEFAULT '',
  sender_org_address TEXT DEFAULT '',
  sender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_user_name TEXT DEFAULT '',
  recipient_org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  recipient_org_name TEXT NOT NULL DEFAULT '',
  recipient_phone TEXT DEFAULT '',
  recipient_email TEXT DEFAULT '',
  recipient_gstin TEXT DEFAULT '',
  recipient_address TEXT DEFAULT '',
  source_document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  mart_order_id UUID,
  invoice_number TEXT NOT NULL DEFAULT '',
  doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  payment_terms TEXT DEFAULT 'Due on Receipt',
  payment_method TEXT DEFAULT 'Credit',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  taxable_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  cgst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  sgst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  igst_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  tax_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  round_off NUMERIC(15,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(15,2) NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  terms TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  purchase_invoice_id UUID,
  purchase_invoice_number TEXT DEFAULT '',
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  CONSTRAINT chk_network_no_self_recipient CHECK (sender_org_id IS DISTINCT FROM recipient_org_id)
);

CREATE INDEX IF NOT EXISTS idx_net_inv_sender ON public.network_invoices (sender_org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_net_inv_recipient ON public.network_invoices (recipient_org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_net_inv_phone ON public.network_invoices (recipient_phone);
CREATE INDEX IF NOT EXISTS idx_net_inv_gstin ON public.network_invoices (upper(trim(recipient_gstin)));

CREATE TABLE IF NOT EXISTS public.network_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recipient_phone TEXT DEFAULT '',
  recipient_gstin TEXT DEFAULT '',
  recipient_org_name TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'sale_invoice_received',
  category TEXT DEFAULT 'inward',
  title TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read')),
  action_status TEXT NOT NULL DEFAULT 'pending' CHECK (action_status IN ('pending', 'approved', 'rejected', 'cancelled')),
  network_invoice_id UUID REFERENCES public.network_invoices(id) ON DELETE CASCADE,
  action_url TEXT DEFAULT '',
  action_label TEXT DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_net_notif_recipient ON public.network_notifications (recipient_org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_net_notif_phone ON public.network_notifications (recipient_phone);

-- Helper: checks if the current user belongs to any org matching phone/GSTIN
CREATE OR REPLACE FUNCTION public.user_matches_network_target(
  p_recipient_org_id UUID,
  p_recipient_phone TEXT,
  p_recipient_gstin TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND (
        o.id = p_recipient_org_id
        OR (
          COALESCE(trim(p_recipient_gstin), '') <> ''
          AND upper(trim(o.gstin)) = upper(trim(p_recipient_gstin))
        )
        OR (
          length(regexp_replace(COALESCE(p_recipient_phone, ''), '[^0-9]', '', 'g')) >= 10
          AND right(regexp_replace(COALESCE(o.phone, ''), '[^0-9]', '', 'g'), 10)
            = right(regexp_replace(COALESCE(p_recipient_phone, ''), '[^0-9]', '', 'g'), 10)
        )
      )
  );
$$;

-- Safe B2B Partner Discovery RPC (bypasses broad organizations RLS without exposing other tenants)
CREATE OR REPLACE FUNCTION public.lookup_network_organization(
  p_query TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_gstin TEXT DEFAULT NULL,
  p_exclude_org_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  phone TEXT,
  email TEXT,
  gstin TEXT,
  address TEXT,
  state_code TEXT,
  business_type TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_phone TEXT := right(regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g'), 10);
  v_clean_gstin TEXT := upper(trim(COALESCE(p_gstin, '')));
  v_clean_query TEXT := lower(trim(COALESCE(p_query, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT o.id, o.name, o.phone, o.email, o.gstin, o.address, o.state_code, o.business_type
  FROM public.organizations o
  WHERE (p_exclude_org_id IS NULL OR o.id <> p_exclude_org_id)
    AND (
      (length(v_clean_gstin) >= 10 AND upper(trim(o.gstin)) = v_clean_gstin)
      OR (length(v_clean_phone) = 10 AND right(regexp_replace(COALESCE(o.phone, ''), '[^0-9]', '', 'g'), 10) = v_clean_phone)
      OR (length(v_clean_query) >= 3 AND lower(o.name) LIKE '%' || v_clean_query || '%')
    )
  LIMIT 10;
END;
$$;

-- Enable RLS
ALTER TABLE public.network_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Sender or matched recipient views network invoices"
ON public.network_invoices FOR SELECT TO authenticated
USING (
  public.is_org_member(sender_org_id)
  OR public.user_matches_network_target(recipient_org_id, recipient_phone, recipient_gstin)
);

CREATE POLICY "Sender org inserts network invoices"
ON public.network_invoices FOR INSERT TO authenticated
WITH CHECK (
  public.is_org_member(sender_org_id)
  AND (recipient_org_id IS NULL OR recipient_org_id <> sender_org_id)
);

CREATE POLICY "Sender or recipient updates network invoices"
ON public.network_invoices FOR UPDATE TO authenticated
USING (
  public.is_org_member(sender_org_id)
  OR public.user_matches_network_target(recipient_org_id, recipient_phone, recipient_gstin)
);

CREATE POLICY "Matched org views network notifications"
ON public.network_notifications FOR SELECT TO authenticated
USING (
  public.is_org_member(org_id)
  OR public.user_matches_network_target(recipient_org_id, recipient_phone, recipient_gstin)
);

CREATE POLICY "Authenticated org members insert network notifications"
ON public.network_notifications FOR INSERT TO authenticated
WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "Matched recipient updates network notifications"
ON public.network_notifications FOR UPDATE TO authenticated
USING (
  public.is_org_member(org_id)
  OR public.user_matches_network_target(recipient_org_id, recipient_phone, recipient_gstin)
);

-- Enable Realtime Postgres CDC on B2B Network tables
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.network_invoices;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.network_notifications;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT EXECUTE ON FUNCTION public.user_matches_network_target(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_network_organization(TEXT, TEXT, TEXT, UUID) TO authenticated;
-- =============================================================================
-- HIMGIRI BILLER â€” 005 LIVE MART-MAIN ORDERS MIRROR & STOCKFLOW STATUS SYNC
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.mart_orders_mirror (
  id UUID PRIMARY KEY,
  order_number TEXT NOT NULL,
  user_id UUID,
  customer_name TEXT NOT NULL DEFAULT 'Wholesale Partner',
  customer_phone TEXT DEFAULT '',
  customer_email TEXT DEFAULT '',
  company_name TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  delivery_address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT '',
  pincode TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
  discount NUMERIC(15,2) NOT NULL DEFAULT 0,
  delivery_charge NUMERIC(15,2) NOT NULL DEFAULT 0,
  total NUMERIC(15,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cod',
  delivery_type TEXT NOT NULL DEFAULT 'freight_doorstep',
  status TEXT NOT NULL DEFAULT 'pending',
  queue_position INT,
  orders_ahead INT NOT NULL DEFAULT 0,
  total_in_queue INT NOT NULL DEFAULT 0,
  estimated_minutes INT,
  assigned_foreman_id UUID,
  assigned_foreman_name TEXT DEFAULT '',
  foreman_remark TEXT DEFAULT '',
  stockflow_synced_at TIMESTAMPTZ,
  mart_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mart_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mart_orders_status ON public.mart_orders_mirror (status, mart_created_at DESC);

CREATE TABLE IF NOT EXISTS public.mart_order_invoice_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mart_order_id UUID NOT NULL REFERENCES public.mart_orders_mirror(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  network_invoice_id UUID REFERENCES public.network_invoices(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mart_order_id, org_id)
);

ALTER TABLE public.mart_orders_mirror ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mart_order_invoice_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Primary seller admins view live mart orders"
ON public.mart_orders_mirror FOR SELECT TO authenticated
USING (public.is_primary_seller_admin());

CREATE POLICY "Primary seller admins manage mart order invoice links"
ON public.mart_order_invoice_links FOR ALL TO authenticated
USING (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager', 'accountant']))
WITH CHECK (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager', 'accountant']));

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mart_orders_mirror;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mart_order_invoice_links;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
-- =============================================================================
-- HIMGIRI BILLER â€” 006 EXPLICIT SCHEMA, TABLE & SEQUENCE GRANTS
-- Required on newer Supabase projects where default privileges omit authenticated
-- RLS policies still enforce strict multi-org tenant isolation.
-- =============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO service_role;

-- =============================================================================
-- HIMGIRI BILLER — 007 REAL-TIME STOCKFLOW FINISHED LADDER INVENTORY SYNC
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stockflow_item_id UUID,
  ADD COLUMN IF NOT EXISTS stockflow_reserved_stock NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stockflow_synced_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_org_stockflow_item
  ON public.products (org_id, stockflow_item_id)
  WHERE stockflow_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_org_sku
  ON public.products (org_id, sku);

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;


-- =============================================================================
-- HIMGIRI BILLER — 008 PER-USER STEP-RATE PRICING & MART PARTNER RATE SYNC
-- =============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS mart_user_id UUID,
  ADD COLUMN IF NOT EXISTS step_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS step_rate_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (step_rate_source IN ('manual', 'mart_sync')),
  ADD COLUMN IF NOT EXISTS step_rate_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS apply_volume_tier_discount BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_org_mart_user
  ON public.customers (org_id, mart_user_id)
  WHERE mart_user_id IS NOT NULL;

ALTER TABLE public.mart_orders_mirror
  ADD COLUMN IF NOT EXISTS customer_step_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.document_items
  ADD COLUMN IF NOT EXISTS steps INT,
  ADD COLUMN IF NOT EXISTS step_rate NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS pricing_mode TEXT NOT NULL DEFAULT 'manual'
    CHECK (pricing_mode IN ('manual', 'step_rate'));

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
